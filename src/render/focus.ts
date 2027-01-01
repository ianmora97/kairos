import { scopeOf } from './dom';

// Rendered nodes are replaced often, so focus follows `data-kairos-key` instead of the node.
const keyed = (root: Element) => [...root.querySelectorAll<HTMLElement>('[data-kairos-key]')];

/** Runs `redraw` and, if it removed the focused node, focuses the node that now stands for the same thing. */
export function keepFocus(root: Element, redraw: () => void): void {
  const active = scopeOf(root).activeElement as HTMLElement | null;
  const key = active && root.contains(active) ? active.getAttribute('data-kairos-key') : null;
  const index = key === null ? 0 : keyed(root).filter((n) => n.dataset.kairosKey === key).indexOf(active!);
  redraw();
  if (key === null || active!.isConnected) return;
  const nodes = keyed(root);
  const same = nodes.filter((n) => n.dataset.kairosKey === key);
  // An event that changed resource keeps the rest of its key.
  const moved = key.startsWith('e:') ? key.slice(0, key.lastIndexOf(':') + 1) : null;
  const node =
    same[index] ??
    same[0] ??
    (moved ? nodes.find((n) => n.dataset.kairosKey!.startsWith(moved)) : undefined) ??
    root.querySelector<HTMLElement>('[data-kairos-cell][tabindex="0"]');
  node?.focus({ preventScroll: true });
}
