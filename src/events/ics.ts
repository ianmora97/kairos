// A small iCalendar (RFC 5545) reader: VEVENT only.
import { assertZone, parseDate, toInstant, toISO } from '../date/zone';
import type { EventInput, EventOverride } from '../types';
import { windowsZone } from './windows-zones';

interface Prop {
  params: string;
  value: string;
}
type Component = Map<string, Prop[]>;

const LINE = /^([A-Za-z0-9-]+)((?:;(?:[^;:"]|"[^"]*")*)*):(.*)$/;
const DATE = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)(Z)?)?$/i;
const DURATION = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

const unescapeText = (value: string) => value.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));

function components(text: string): Component[] {
  const found: Component[] = [];
  let current: Component | null = null;
  let nested = 0; // VALARM and other components inside an event
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    const match = LINE.exec(line);
    if (!match) continue;
    const [, rawName, params, value] = match;
    const name = rawName.toUpperCase();
    if (name === 'BEGIN') {
      if (current) nested++;
      else if (value.toUpperCase() === 'VEVENT') current = new Map();
    } else if (name === 'END') {
      if (nested) nested--;
      else if (current && value.toUpperCase() === 'VEVENT') {
        found.push(current);
        current = null;
      }
    } else if (current && !nested) {
      // Appended in place: copying the list for each line is quadratic on a hostile file.
      const list = current.get(name);
      if (list) list.push({ params, value });
      else current.set(name, [{ params, value }]);
    }
  }
  return found;
}

/** The IANA zone of a TZID parameter, if the browser knows it. */
function zoneOf({ params }: Prop): string | undefined {
  const id = /;TZID=(?:"([^"]*)"|([^;:]*))/i.exec(params);
  const name = id?.[1] ?? id?.[2];
  if (!name) return undefined;
  // Some producers prefix a path: /example.org/20260101/Europe/Berlin
  for (const candidate of [windowsZone(name) ?? name, name.split('/').slice(-2).join('/')]) {
    try {
      assertZone(candidate);
      return candidate;
    } catch {
      /* try the next form */
    }
  }
  console.warn(`Kairos: unknown iCalendar time zone "${name}"; its times are read in the calendar's zone`);
  return undefined;
}

/** ISO strings for a date property, written so that they read correctly in `base`. */
function dates(prop: Prop, base: string | undefined): string[] {
  const own = zoneOf(prop);
  return prop.value.split(',').flatMap((item) => {
    const match = DATE.exec(item.trim());
    if (!match) return [];
    const [, y, mo, d, h, mi, s, z] = match;
    if (!h) return [`${y}-${mo}-${d}`];
    const local = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
    if (z) return [`${local}Z`];
    if (!own || own === base) return [local];
    const wall = parseDate(local, 'UTC');
    return wall ? [toISO(toInstant(wall.date, own), 'UTC', false)] : [];
  });
}

/** The zone a VEVENT's own DTSTART is written in; undefined for floating and all-day times. */
const baseZone = (prop: Prop) => (/Z$/i.test(prop.value) ? 'UTC' : zoneOf(prop));

function fields(c: Component): EventOverride | null {
  const first = (name: string) => c.get(name)?.[0];
  const dtstart = first('DTSTART');
  if (!dtstart) return null;
  const timeZone = baseZone(dtstart);
  const start = dates(dtstart, timeZone)[0];
  if (!start) return null;
  const out: EventOverride = { start, allDay: start.length === 10, timeZone, title: unescapeText(first('SUMMARY')?.value ?? '') };
  const dtend = first('DTEND');
  const end = dtend && dates(dtend, timeZone)[0];
  if (end && end !== start) out.end = end;
  const duration = DURATION.exec(first('DURATION')?.value ?? '');
  if (duration && !out.end) {
    const [, weeks = 0, days = 0, hours = 0, minutes = 0, seconds = 0] = duration;
    out.duration = { weeks: +weeks, days: +days, hours: +hours, minutes: +minutes, seconds: +seconds };
  }
  const url = first('URL')?.value;
  if (url) out.url = url;
  for (const name of ['description', 'location']) {
    const prop = first(name.toUpperCase());
    if (prop) out[name] = unescapeText(prop.value);
  }
  return out;
}

export function parseICS(text: string): EventInput[] {
  if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Kairos: not an iCalendar document');
  const all = components(text);
  const cancelled = (c: Component) => c.get('STATUS')?.[0].value.toUpperCase() === 'CANCELLED';
  const uid = (c: Component) => c.get('UID')?.[0].value ?? '';

  const result: EventInput[] = [];
  const series = new Map<string, EventInput>();
  for (const c of all) {
    if (c.has('RECURRENCE-ID') || cancelled(c)) continue;
    const input: EventInput | null = fields(c);
    if (!input) continue;
    const id = uid(c);
    if (id) input.id = id;
    const rule = c.get('RRULE')?.[0].value;
    if (rule) {
      input.rrule = rule;
      input.exdate = (c.get('EXDATE') ?? []).flatMap((p) => dates(p, input.timeZone as string | undefined));
      input.overrides = [];
      // Removed from the standard by RFC 5545, still written by some producers.
      const excluded = c.get('EXRULE')?.map((p) => p.value);
      if (excluded) input.exrule = excluded;
      if (id) series.set(id, input);
    }
    result.push(input);
  }
  for (const c of all) {
    const ref = c.get('RECURRENCE-ID')?.[0];
    if (!ref) continue;
    const master = series.get(uid(c));
    const override = fields(c);
    if (!master) {
      if (override && !cancelled(c)) result.push({ id: uid(c) || undefined, ...override });
      continue;
    }
    const [recurrenceId] = dates(ref, master.timeZone);
    if (!recurrenceId) continue;
    if (cancelled(c)) (master.exdate as string[]).push(recurrenceId);
    else if (override) master.overrides!.push({ ...override, recurrenceId });
  }
  return result;
}
