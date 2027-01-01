// Pure window math for virtualized rows and columns. Windows are [first, last) indexes.
export type Window = [first: number, last: number];

/** Cumulative offsets of items with the given sizes; the last entry is the total. */
export function offsetsOf(sizes: number[]): number[] {
  const offsets = [0];
  for (const size of sizes) offsets.push(offsets[offsets.length - 1] + size);
  return offsets;
}

/** The index of the item at position `at`, clamped to the existing items. */
export function indexAt(offsets: number[], at: number): number {
  let low = 0;
  let high = offsets.length - 2;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (offsets[mid] <= at) low = mid;
    else high = mid - 1;
  }
  return Math.max(0, low);
}

export function windowOf(offsets: number[], scroll: number, viewport: number, overscan: number): Window {
  const count = offsets.length - 1;
  if (count <= 0) return [0, 0];
  return [indexAt(offsets, scroll - overscan), indexAt(offsets, scroll + viewport + overscan) + 1];
}

/** `windowOf` for `count` items of one size. */
export function uniformWindow(count: number, size: number, scroll: number, viewport: number, overscan: number): Window {
  const clamp = (i: number) => Math.max(0, Math.min(count, i));
  return [clamp(Math.floor((scroll - overscan) / size)), clamp(Math.ceil((scroll + viewport + overscan) / size))];
}
