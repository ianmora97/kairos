// URL event sources. Whatever a feed sends is untrusted.
import { safeUrl } from '../render/dom';
import type { EventInput, EventSourceObject, FetchInfo, RequestSettings } from '../types';
import { parseICS } from './ics';

const COLORS = [
  'color', 'backgroundColor', 'borderColor', 'textColor', 'contrastColor',
  // Of resources.
  'eventColor', 'eventBackgroundColor', 'eventBorderColor', 'eventTextColor', 'eventContrastColor',
] as const;

/** Drops script URLs and colors that would make the page request something. */
export function clean<T extends EventInput>(input: T): T {
  const out: EventInput = { ...input };
  if (out.url != null) out.url = safeUrl(String(out.url)) ?? '';
  for (const key of COLORS) if (out[key] != null && /url\s*\(|image|\\/i.test(String(out[key]))) delete out[key];
  if (out.overrides != null) out.overrides = (Array.isArray(out.overrides) ? out.overrides : []).filter(isObject).map(clean);
  return out as T;
}

export const isObject = (value: unknown): value is EventInput => typeof value === 'object' && value !== null;

/** The response behind what a URL feed returned, for the success hooks. */
export const responses = new WeakMap<object, Response>();

/** GET adds the parameters to the query; POST sends them as a form. A data URL takes neither. */
export async function request(address: string, { method = 'GET', extraParams, headers }: RequestSettings, params: Record<string, string>) {
  let target = address;
  const init: RequestInit = headers ? { headers } : {};
  if (!/^data:/i.test(address)) {
    const extra = typeof extraParams === 'function' ? extraParams() : extraParams;
    const all = Object.entries({ ...params, ...extra }).map(([k, v]): [string, string] => [k, String(v)]);
    const post = method.toUpperCase() === 'POST';
    if (post) Object.assign(init, { method: 'POST', body: new URLSearchParams(all) });
    if (post || all.length) {
      const full = new URL(address, globalThis.document?.baseURI);
      if (!post) for (const [name, value] of all) full.searchParams.set(name, value);
      target = full.href;
    }
  }
  const response = await (Object.keys(init).length ? fetch(target, init) : fetch(target));
  if (!response.ok) {
    // Queries and credentials often hold tokens, and errors end up in logs.
    const shown = address.replace(/[?#].*/s, '').replace(/\/\/[^/]*@/, '//');
    throw Object.assign(new Error(`Kairos: ${response.status} from ${shown}`), { response });
  }
  return response;
}

export interface ParamNames {
  startParam?: string;
  endParam?: string;
  timeZoneParam?: string;
}

/**
 * Calls a function source, which returns its list or a promise of it, or uses the callbacks it is given.
 * `now` gets an answer given during the call, `later` one given afterwards.
 */
export function callLoader(
  fn: (...args: any[]) => unknown,
  info: FetchInfo,
  now: (value: unknown, failed?: { error: unknown }) => void,
  later: (value: unknown, failed?: { error: unknown }) => void,
): void {
  let answer: [unknown, { error: unknown }?] | undefined;
  let settled = false;
  let waiting = false;
  const settle = (value: unknown, failed?: { error: unknown }) => {
    if (settled) return;
    settled = true;
    if (waiting) later(value, failed);
    else answer = [value, failed];
  };
  let result: unknown;
  try {
    result = fn(info, (value: unknown) => settle(value), (error: unknown) => settle(null, { error }));
  } catch (error) {
    settle(null, { error });
  }
  if (answer) return now(...answer);
  waiting = true;
  if (typeof (result as PromiseLike<unknown> | undefined)?.then === 'function') {
    (result as PromiseLike<unknown>).then(
      (value) => settle(value),
      (error) => settle(null, { error }),
    );
    // A function that takes the callbacks and returns nothing answers later.
  } else if (result !== undefined || fn.length < 2) {
    waiting = false;
    settled = true;
    now(result);
  }
}

export function feed(source: EventSourceObject, defaults: () => ParamNames) {
  const address = source.url!.replace(/^webcal:/i, 'https:');
  const ics = source.format ? source.format === 'ics' : /^data:text\/calendar|\.ics([?#]|$)/i.test(address);

  async function fetcher(info: FetchInfo): Promise<EventInput[]> {
    const names = defaults();
    const params: Record<string, string> = {};
    // A calendar file is complete, so it is not asked for a range.
    if (!ics) {
      params[source.startParam ?? names.startParam ?? 'start'] = info.startStr;
      params[source.endParam ?? names.endParam ?? 'end'] = info.endStr;
      if (info.timeZone !== 'local') params[source.timeZoneParam ?? names.timeZoneParam ?? 'timeZone'] = info.timeZone;
    }
    const response = await request(address, source, params);
    const text = await response.text();
    const data = ics || /^\s*BEGIN:VCALENDAR/i.test(text) ? parseICS(text) : JSON.parse(text);
    if (typeof data === 'object' && data !== null) responses.set(data, response);
    // Checked by the store, after the success hooks had a chance to unwrap it.
    return data as EventInput[];
  }

  return { fetcher, whole: ics, remote: true, format: ics ? ('ics' as const) : ('json' as const) };
}
