import type { Occurrence } from './store';

type Compare = (a: Occurrence, b: Occurrence) => number;

/** The first comparison that tells two apart wins. */
export const chain = (all: Compare[]): Compare => (a, b) => {
  for (const compare of all) {
    const result = compare(a, b);
    if (result) return result;
  }
  return 0;
};

export function orderBy(spec: string): (a: Occurrence, b: Occurrence) => number {
  const fields = spec.split(',').map((raw) => {
    const name = raw.trim();
    return name.startsWith('-') ? { name: name.slice(1), sign: -1 } : { name, sign: 1 };
  });
  const value = (o: Occurrence, name: string): any => {
    if (name === 'start') return o.start.getTime();
    if (name === 'duration') return o.end.getTime() - o.start.getTime();
    if (name === 'allDay') return o.def.allDay ? 0 : 1; // all-day first
    if (name === 'title' || name === 'id') return o.def[name];
    return o.def.extendedProps[name];
  };
  return (a, b) => {
    for (const { name, sign } of fields) {
      const x = value(a, name);
      const y = value(b, name);
      if (x === y) continue;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      const result = typeof x === 'string' ? x.localeCompare(String(y)) : x - y;
      if (result) return sign * result;
    }
    return 0;
  };
}
