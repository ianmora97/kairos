// Pure timeline math: the time axis made of equally wide slots, and lane stacking.
import { addDays, addDuration, DAY_MS, startOfDay, type Duration, type Range } from '../date/date';

export interface AxisSettings {
  slot: Duration;
  /** Visible part of each day, for slots shorter than a day. */
  min: number;
  max: number;
  hidden: Set<number>;
}

/** Positions are in slot units: 2.5 is the middle of the third slot. */
export interface Axis {
  slots: Range[];
  position(time: Date): number;
  time(units: number): Date;
}

export const isTimeSlot = (slot: Duration) => !slot.years && !slot.months && !slot.days && slot.ms < DAY_MS;

export function buildAxis(range: Range, { slot, min, max, hidden }: AxisSettings): Axis {
  const slots: Range[] = [];
  const timed = isTimeSlot(slot);
  const step = slot.days * DAY_MS + slot.ms;
  if (!(timed ? step > 0 && max > min : step > 0 || slot.months > 0 || slot.years > 0)) {
    throw new Error('Kairos: invalid slot settings');
  }
  if (timed) {
    for (let day = startOfDay(range.start); day < range.end; day = addDays(day, 1)) {
      if (hidden.has(day.getUTCDay())) continue;
      for (let t = min; t < max; t += step) {
        slots.push({ start: new Date(+day + t), end: new Date(+day + Math.min(t + step, max)) });
      }
    }
  } else {
    const daily = !slot.years && !slot.months && step === DAY_MS;
    for (let i = 0, start = range.start; start < range.end; i++) {
      // Multiplied from the range start, so that month slots never drift after a short month.
      const end = addDuration(range.start, slot, i + 1);
      if (!daily || !hidden.has(start.getUTCDay())) slots.push({ start, end: end < range.end ? end : range.end });
      start = end;
    }
  }

  return {
    slots,
    // shortcut: slotMaxTime past 24:00 makes days overlap on the axis; give each day its own offset if that is needed.
    position(time) {
      let low = 0;
      let high = slots.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (slots[mid].start <= time) low = mid;
        else high = mid - 1;
      }
      const s = slots[low];
      if (!s) return 0;
      return low + Math.max(0, Math.min(1, (+time - +s.start) / (+s.end - +s.start)));
    },
    time(units) {
      const i = Math.max(0, Math.min(slots.length - 1, Math.floor(units)));
      const s = slots[i];
      return new Date(+s.start + Math.max(0, Math.min(1, units - i)) * (+s.end - +s.start));
    },
  };
}

/** The lane of each [left, right) bar: the first one free, filling from the left. Ties keep input order. */
export function stackLanes(bars: { left: number; right: number }[], strict = false): { lanes: number[]; count: number } {
  const lanes = new Array<number>(bars.length);
  const ends: number[] = [];
  // Strict: in input order, each bar under all earlier ones that it overlaps.
  if (strict) {
    bars.forEach((bar, i) => {
      lanes[i] = bars.slice(0, i).reduce((lane, o, j) => (o.left < bar.right && o.right > bar.left ? Math.max(lane, lanes[j] + 1) : lane), 0);
    });
    return { lanes, count: Math.max(0, ...lanes.map((l) => l + 1)) };
  }
  for (const i of bars.map((_, i) => i).sort((a, b) => bars[a].left - bars[b].left || a - b)) {
    let lane = ends.findIndex((end) => end <= bars[i].left);
    if (lane < 0) lane = ends.length;
    ends[lane] = bars[i].right;
    lanes[i] = lane;
  }
  return { lanes, count: ends.length };
}
