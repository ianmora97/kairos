// Optional: Moment, Luxon and date-fns style format strings, as functions for the `…Format` options. No library needed.
import { DAY_MS, isoWeek, marker, weekNumber } from '../date/date';
import { fromInstant, toInstant } from '../date/zone';
import type { DateFormat } from '../types';

interface Parts {
  date: Date; // wall clock in the calendar's zone
  instant: Date;
  locale: string;
  zone: string;
}
type Token = (p: Parts) => string | number;

const pad = (n: number, size = 2) => String(n).padStart(size, '0');
const intl = ({ date, locale }: Parts, options: Intl.DateTimeFormatOptions, type: Intl.DateTimeFormatPartTypes) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).formatToParts(date).find((p) => p.type === type)?.value ?? '';

// Names beside a day number take the form the language uses in dates; alone, the dictionary form.
const month = (style: 'short' | 'long' | 'narrow'): Token => (p) => intl(p, { month: style, day: 'numeric' }, 'month');
const alone = (style: 'short' | 'long' | 'narrow'): Token => (p) => intl(p, { month: style }, 'month');
const weekday = (style: 'short' | 'long' | 'narrow'): Token => (p) => intl(p, { weekday: style }, 'weekday');
const Y: Token = (p) => p.date.getUTCFullYear();
const YY: Token = (p) => pad(p.date.getUTCFullYear() % 100);
const M: Token = (p) => p.date.getUTCMonth() + 1;
const MM: Token = (p) => pad(p.date.getUTCMonth() + 1);
const D: Token = (p) => p.date.getUTCDate();
const DD: Token = (p) => pad(p.date.getUTCDate());
// `Intl` has no ordinal words. Suffix after the day number, by language.
const SUFFIXES: Record<string, string> = { de: '.', da: '.', nb: '.', fi: '.', cs: '.', sk: '.', sl: '.', hr: '.', sr: '.', hu: '.', lv: '.', tr: '.', es: '\u00ba', it: '\u00ba', pt: '\u00ba', nl: 'e', ja: '\u65e5', zh: '\u65e5', ko: '\uc77c' };
// shortcut: languages not listed get the bare number; add theirs here.
const ordinal: Token = (p) => {
  const n = p.date.getUTCDate();
  const language = p.locale.split('-')[0].toLowerCase();
  if (language === 'en') return n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? 'th');
  if (language === 'fr') return n === 1 ? '1er' : n;
  if (language === 'sv') return `${n}:${(n % 10 === 1 || n % 10 === 2) && n !== 11 && n !== 12 ? 'a' : 'e'}`;
  return n + (SUFFIXES[language] ?? '');
};
const H: Token = (p) => p.date.getUTCHours();
const HH: Token = (p) => pad(p.date.getUTCHours());
const h: Token = (p) => p.date.getUTCHours() % 12 || 12;
const hh: Token = (p) => pad(p.date.getUTCHours() % 12 || 12);
const m: Token = (p) => p.date.getUTCMinutes();
const mm: Token = (p) => pad(p.date.getUTCMinutes());
const s: Token = (p) => p.date.getUTCSeconds();
const ss: Token = (p) => pad(p.date.getUTCSeconds());
const S: Token = (p) => Math.floor(p.date.getUTCMilliseconds() / 100);
const SS: Token = (p) => pad(Math.floor(p.date.getUTCMilliseconds() / 10));
const SSS: Token = (p) => pad(p.date.getUTCMilliseconds(), 3);
const meridiem: Token = (p) => intl(p, { hour: 'numeric', hour12: true }, 'dayPeriod');
const lower: Token = (p) => String(meridiem(p)).toLocaleLowerCase(p.locale);
const offset = (colon: string): Token => (p) => {
  const minutes = Math.round((+p.date - +toInstant(p.date, p.zone)) / 60000);
  const abs = Math.abs(minutes);
  return `${minutes < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}${colon}${pad(abs % 60)}`;
};
const quarter: Token = (p) => Math.floor(p.date.getUTCMonth() / 3) + 1;
const isoDay: Token = (p) => p.date.getUTCDay() || 7;
const week: Token = (p) => isoWeek(p.date);
const ww: Token = (p) => pad(isoWeek(p.date));
/** The week by the locale's own rule: its first day and how many days the first week needs. */
const localWeek: Token = ({ date, locale }) => {
  // A bare "en" means the United States here, as for the rest of `Intl`.
  const info = new Intl.Locale(locale) as any;
  const week = info.getWeekInfo?.() ?? info.weekInfo;
  return week ? weekNumber(date, week.firstDay % 7, week.minimalDays ?? (week.firstDay === 1 ? 4 : 1)) : isoWeek(date);
};
const localWeekPadded: Token = (p) => pad(Number(localWeek(p)));

/** A preset: `Intl` options. Long zone names need the real instant and zone. */
const preset = (options: Intl.DateTimeFormatOptions): Token => (p) => {
  const zoned = options.timeStyle === 'long' || options.timeStyle === 'full';
  const timeZone = zoned ? (p.zone === 'local' ? undefined : p.zone) : 'UTC';
  return new Intl.DateTimeFormat(p.locale, { ...options, timeZone }).format(zoned ? p.instant : p.date);
};
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const SECONDS: Intl.DateTimeFormatOptions = { ...TIME, second: '2-digit' };
const numeric: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'numeric', day: 'numeric' };
const medium: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' };
const long: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric' };
const padded: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
const STYLES = ['short', 'medium', 'long', 'full'] as const;

const dayOfYear = (p: Parts) => Math.floor((+p.date - +marker(p.date.getUTCFullYear())) / DAY_MS) + 1;

const shared = { M, MM, H, HH, h, hh, m, mm, s, ss, S, SS, SSS };

// `w` is the locale's week and `W` (date-fns: `I`) the ISO week.
const MOMENT: Record<string, Token> = {
  ...shared, YYYY: Y, YY, MMM: month('short'), MMMM: month('long'), D, DD, Do: ordinal, DDD: dayOfYear,
  d: (p) => p.date.getUTCDay(), dd: (p) => String(weekday('short')(p)).slice(0, 2), ddd: weekday('short'), dddd: weekday('long'),
  a: lower, A: meridiem, Z: offset(':'), ZZ: offset(''), Q: quarter, W: week, WW: ww, w: localWeek, ww: localWeekPadded, E: isoDay,
  LT: preset(TIME), LTS: preset(SECONDS), L: preset(padded), l: preset(numeric), LL: preset(long), ll: preset(medium),
  LLL: preset({ ...long, ...TIME }), lll: preset({ ...medium, ...TIME }),
  LLLL: preset({ ...long, weekday: 'long', ...TIME }), llll: preset({ ...medium, weekday: 'short', ...TIME }),
};

const LUXON: Record<string, Token> = {
  ...shared, y: Y, yy: YY, yyyy: Y, MMM: month('short'), MMMM: month('long'), MMMMM: month('narrow'),
  L: M, LL: MM, LLL: alone('short'), LLLL: alone('long'), LLLLL: alone('narrow'), d: D, dd: DD, o: dayOfYear,
  c: isoDay, ccc: weekday('short'), cccc: weekday('long'), ccccc: weekday('narrow'),
  E: isoDay, EEE: weekday('short'), EEEE: weekday('long'), EEEEE: weekday('narrow'),
  a: meridiem, Z: offset(''), ZZ: offset(':'), ZZZ: offset(''), z: (p) => p.zone, q: quarter, W: week, WW: ww, n: localWeek, nn: localWeekPadded,
  D: preset(numeric), DD: preset(medium), DDD: preset(long), DDDD: preset({ ...long, weekday: 'long' }),
  t: preset(TIME), tt: preset(SECONDS), T: preset({ ...TIME, hourCycle: 'h23' }), TT: preset({ ...SECONDS, hourCycle: 'h23' }),
  f: preset({ ...numeric, ...TIME }), ff: preset({ ...medium, ...TIME }), F: preset({ ...numeric, ...SECONDS }), FF: preset({ ...medium, ...SECONDS }),
};

const DATE_FNS: Record<string, Token> = {
  ...shared, y: Y, yy: YY, yyyy: Y, MMM: month('short'), MMMM: month('long'), MMMMM: month('narrow'),
  L: M, LL: MM, LLL: alone('short'), LLLL: alone('long'), LLLLL: alone('narrow'), d: D, dd: DD, do: ordinal, D: dayOfYear,
  E: weekday('short'), EE: weekday('short'), EEE: weekday('short'), EEEE: weekday('long'), EEEEE: weekday('narrow'),
  EEEEEE: (p) => String(weekday('short')(p)).slice(0, 2),
  a: meridiem, aa: meridiem, aaa: lower, aaaaa: (p) => String(lower(p)).slice(0, 1),
  xx: offset(''), xxx: offset(':'), XXX: (p) => (+p.date === +toInstant(p.date, p.zone) ? 'Z' : offset(':')(p)),
  Q: quarter, I: week, II: ww, w: localWeek, ww: localWeekPadded,
  ...Object.fromEntries(
    STYLES.flatMap((style, i) => [
      ['P'.repeat(i + 1), preset({ dateStyle: style })],
      ['p'.repeat(i + 1), preset({ timeStyle: style })],
      ...STYLES.map((time, k) => ['P'.repeat(i + 1) + 'p'.repeat(k + 1), preset({ dateStyle: style, timeStyle: time })]),
    ]),
  ),
};

/** Moment presets and ordinals, date-fns date and time together, a run of one letter, braces or quoted text. */
const SCAN = /\[([^\]]*)\]|'((?:''|[^'])*)'|''|Do|do|LTS|LT|P+p+|([A-Za-z])\3*|[{}]|[^A-Za-z['\]{}]+|./g;

/** `{…}` marks the part of a pattern that is repeated alone when only it differs across a range. */
type Group = Item[];
type Item = { match: RegExpMatchArray } | { group: Group };

function compile(tokens: Record<string, Token>, quoted: RegExp) {
  return (pattern: string, rangeSeparator = ' \u2013 '): Extract<DateFormat, Function> => {
    const root: Group = [];
    const open = [root];
    for (const match of pattern.matchAll(SCAN)) {
      // `LT` and `LTS` are one token only where it means something.
      const parts = /^LTS?$/.test(match[0]) && !tokens.LT ? [...match[0]].map((c) => [c] as unknown as RegExpMatchArray) : [match];
      for (const part of parts) {
        const group = open[open.length - 1];
        if (part[0] === '{') {
          const inner: Group = [];
          group.push({ group: inner });
          open.push(inner);
        } else if (part[0] === '}' && open.length > 1) open.pop();
        else group.push({ match: part });
      }
    }
    return ({ date, end, locale, timeZone = 'local' }) => {
      const at = (instant: Date): Parts => ({ date: fromInstant(instant, timeZone), instant, locale, zone: timeZone });
      const token = ([found, brackets, quote]: RegExpMatchArray, parts: Parts): string => {
        if (brackets !== undefined && quoted.test('[')) return brackets;
        if (quote !== undefined && quoted.test("'")) return quote.replace(/''/g, "'");
        if (found === "''") return "'";
        return tokens[found] ? String(tokens[found](parts)) : found;
      };
      const write = (group: Group, parts: Parts): string =>
        group.map((item) => ('group' in item ? write(item.group, parts) : token(item.match, parts))).join('');
      const from = at(date);
      if (!end) return write(root, from);
      const to = at(end);
      /** A group is written once when what is outside its braces is the same at both ends. */
      const span = (group: Group): string => {
        const differs = group.some((item) => 'match' in item && token(item.match, from) !== token(item.match, to));
        if (differs) return `${write(group, from)}${rangeSeparator}${write(group, to)}`;
        return group.map((item) => ('group' in item ? span(item.group) : token(item.match, from))).join('');
      };
      return span(root);
    };
  };
}

/** `momentFormat('ddd D MMM, h:mm a')`; literal text goes in [brackets]. */
export const momentFormat = compile(MOMENT, /\[/);
/** `luxonFormat('ccc d LLL, h:mm a')`; literal text goes in 'quotes'. */
export const luxonFormat = compile(LUXON, /'/);
/** `dateFnsFormat('EEE d MMM, h:mm a')`; literal text goes in 'quotes'. */
export const dateFnsFormat = compile(DATE_FNS, /'/);
