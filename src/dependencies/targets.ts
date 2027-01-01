// Which occurrence a link attaches to: the earliest visible one with that event id, else the event itself.
import type { Duration } from '../date/date';
import { effectiveEnd, type EventDef } from '../events/parse';
import type { Occurrence } from '../events/store';

export function linkTargets(
  occurrences: Occurrence[],
  defs: EventDef[],
  durations: { timed: Duration; allDay: Duration },
): (id: string) => Occurrence | undefined {
  const found = new Map<string, Occurrence>();
  for (const o of occurrences) {
    const best = found.get(o.def.id);
    if (!best || o.start < best.start) found.set(o.def.id, o);
  }
  // Events outside the range. A series without an occurrence in range has no place to attach to.
  for (const def of defs) {
    if (def.recur || found.has(def.id)) continue;
    found.set(def.id, { def, start: def.start, end: effectiveEnd(def, durations.timed, durations.allDay) });
  }
  return (id) => found.get(id);
}
