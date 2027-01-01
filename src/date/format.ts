import type { DateFormat, DateFormatOptions } from '../types';

const cache = new Map<string, Intl.DateTimeFormat>();

function get(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + JSON.stringify(options);
  let fmt = cache.get(key);
  if (!fmt) {
    // Markers already hold wall-clock time, so they are always formatted as UTC.
    fmt = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    cache.set(key, fmt);
  }
  return fmt;
}

export function format(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  return get(locale, options).format(date);
}

/** A time without "AM"/"PM", for where an axis already tells them apart. */
export function compactTime(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  const parts = get(locale, options).formatToParts(date);
  return parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
}

/** Axis labels: "9am" and "9:30am" in English, the locale's own form elsewhere. */
export function hourLabel(date: Date, locale: string): string {
  const options: Intl.DateTimeFormatOptions = date.getUTCMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' };
  if (!/^en\b/i.test(locale)) return format(date, locale, options);
  return get(locale, options)
    .formatToParts(date)
    .filter((p) => !(p.type === 'literal' && !p.value.trim()))
    .map((p) => (p.type === 'dayPeriod' ? p.value.toLowerCase() : p.value))
    .join('');
}

export function formatRange(start: Date, end: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  return get(locale, options).formatRange(start, end);
}

/** What `formatWith` needs to know besides the dates. */
export interface Formatting {
  locale: string;
  timeZone: string;
  toInstant: (marker: Date) => Date;
  weekOf: (days: Date[]) => number;
  weekShort: string;
  weekLong: string;
}

export function weekText(num: number, style: NonNullable<DateFormatOptions['week']>, f: Formatting): string {
  if (style === 'numeric') return String(num);
  if (style === 'long') return `${f.weekLong} ${num}`;
  return `${f.weekShort}${style === 'short' ? ' ' : ''}${num}`;
}

/** Formats a marker, or the range of two, with a `DateFormat`: Intl options plus a few extras, or a function. */
export function formatWith(fmt: DateFormat, f: Formatting, date: Date, end?: Date): string {
  if (typeof fmt === 'function') return fmt({ date: f.toInstant(date), end: end && f.toInstant(end), locale: f.locale, timeZone: f.timeZone });
  const { omitZeroMinute, omitCommas, meridiem, week, ...options } = fmt;
  if (week) return weekText(f.weekOf([date]), week, f);
  if (!omitZeroMinute && !omitCommas && meridiem === undefined) {
    return end ? formatRange(date, end, f.locale, options) : format(date, f.locale, options);
  }
  const formatter = get(f.locale, options);
  const parts: { type: string; value: string }[] = end ? formatter.formatRangeToParts(date, end) : formatter.formatToParts(date);
  const out: string[] = [];
  /** Drops the separator written before a removed part. */
  const trim = (pattern: RegExp) => {
    if (out.length) out[out.length - 1] = out[out.length - 1].replace(pattern, '');
  };
  for (const { type, value } of parts) {
    if (omitZeroMinute && type === 'minute' && value === '00') trim(/[:.h]\s*$/);
    else if (type === 'dayPeriod' && meridiem !== undefined) {
      trim(/\s+$/);
      const lower = value.toLocaleLowerCase(f.locale);
      if (meridiem) out.push(meridiem === 'lowercase' ? ` ${lower}` : lower.replace(/[.\s]/g, '').slice(0, meridiem === 'narrow' ? 1 : undefined));
    } else out.push(omitCommas && type === 'literal' ? value.replace(/[,\u060c\u3001]/g, '') : value);
  }
  return out.join('').trim();
}
