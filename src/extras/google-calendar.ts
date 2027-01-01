// Optional: a public Google Calendar as an event source, read with an API key.
import type { EventFetcher, EventInput, EventSourceObject, FetchInfo } from '../types';

export interface GoogleCalendarSettings extends Omit<EventSourceObject, 'events' | 'url' | 'format'> {
  calendarId: string;
  /** A browser key restricted to your site and to the Calendar API. It is visible to visitors. */
  apiKey: string;
}

/** Pages of 2500 events read for one range. */
const PAGES = 10;

interface Item {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
}

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Only named fields are copied: what the server sends is untrusted. */
function read(item: Item): EventInput[] {
  const start = text(item.start?.dateTime) ?? text(item.start?.date);
  if (!start || item.status === 'cancelled') return [];
  const link = text(item.htmlLink);
  return [
    {
      id: text(item.id),
      title: text(item.summary) ?? '',
      start,
      end: text(item.end?.dateTime) ?? text(item.end?.date),
      url: link && /^https:\/\//i.test(link) ? link : undefined,
      extendedProps: { description: text(item.description), location: text(item.location) },
    },
  ];
}

export function googleCalendar({ calendarId, apiKey, ...source }: GoogleCalendarSettings): EventSourceObject {
  const events: EventFetcher = async (info: FetchInfo) => {
    const result: EventInput[] = [];
    let page: string | undefined;
    for (let i = 0; i < PAGES; i++) {
      const url = new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`);
      const params: Record<string, string> = {
        singleEvents: 'true', // Google expands recurrences
        orderBy: 'startTime',
        maxResults: '2500',
        timeMin: info.start.toISOString(),
        timeMax: info.end.toISOString(),
        ...(info.timeZone === 'local' ? {} : { timeZone: info.timeZone }),
        ...(page ? { pageToken: page } : {}),
      };
      url.search = String(new URLSearchParams(params));
      // A header keeps the key out of addresses, which end up in logs and in `error.response.url`.
      const response = await fetch(url.href, { headers: { 'X-Goog-Api-Key': apiKey } });
      if (!response.ok) throw Object.assign(new Error(`Kairos: Google Calendar answered ${response.status}`), { response });
      const data: { items?: Item[]; nextPageToken?: string } = await response.json();
      for (const item of data.items ?? []) result.push(...read(item));
      page = data.nextPageToken;
      if (!page) return result;
    }
    console.warn(`Kairos: only the first ${result.length} events of a Google Calendar were read`);
    return result;
  };
  return { ...source, events };
}
