// Pure orthogonal routing of a dependency arrow. x grows from the start of the time axis, also right to left.
import type { DependencyType } from '../types';

export interface Point {
  x: number;
  y: number;
}

const STUB = 10;
/** From the middle of a bar to the gap below or above its lane. */
const GAP = 13;

/** Leaves the source side of `from` and always enters `to` along its target side. */
export function routeLink(from: Point, to: Point, type: DependencyType): Point[] {
  const out = type.startsWith('start') ? -1 : 1;
  const into = type.endsWith('start') ? 1 : -1;
  const a = from.x + out * STUB;
  const b = to.x - into * STUB;
  const level = from.y === to.y;
  let points: Point[];
  if (!level && out === into && (b - a) * out >= 0) {
    points = [from, { x: a, y: from.y }, { x: a, y: to.y }, to];
  } else if (!level && out !== into) {
    const x = out < 0 ? Math.min(a, b) : Math.max(a, b);
    points = [from, { x, y: from.y }, { x, y: to.y }, to];
  } else {
    const y = from.y + (to.y < from.y ? -GAP : GAP);
    points = [from, { x: a, y: from.y }, { x: a, y }, { x: b, y }, { x: b, y: to.y }, to];
  }
  return points;
}
