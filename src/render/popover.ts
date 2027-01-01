import { el, targetOf } from './dom';

let ids = 0;

/** A small dialog anchored to `anchor`. Returns a function that closes it. */
export function openPopover(
  root: HTMLElement,
  anchor: HTMLElement,
  opener: HTMLElement,
  title: string,
  closeLabel: string,
  items: HTMLElement[],
  onClose: (box: HTMLElement) => void,
  className: string[] = [],
): () => void {
  const id = `kairos-popover-${++ids}`;
  const closeButton = el('button', { type: 'button', class: 'kairos-popover-close', 'aria-label': closeLabel }, '\u00d7');
  const box = el(
    'div',
    { class: ['kairos-popover', ...className].join(' '), role: 'dialog', 'aria-labelledby': id },
    el('div', { class: 'kairos-popover-header' }, el('span', { id }, title), closeButton),
    el('div', { class: 'kairos-popover-body' }, ...items),
  );
  root.append(box);

  const rootRect = root.getBoundingClientRect();
  const rect = anchor.getBoundingClientRect();
  const maxLeft = Math.max(0, rootRect.width - box.offsetWidth);
  box.style.left = `${Math.min(Math.max(0, rect.left - rootRect.left), maxLeft)}px`;
  // Kept inside the calendar when there is room, for links near its bottom.
  box.style.top = `${Math.max(0, Math.min(rect.top - rootRect.top, rootRect.height - box.offsetHeight))}px`;

  const close = (restoreFocus = false) => {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', key, true);
    onClose(box);
    box.remove();
    if (restoreFocus) opener.focus();
  };
  const outside = (e: Event) => {
    // The event dialog opens on top of the popover, which stays to take focus back.
    if (!box.contains(targetOf(e)) && !targetOf(e).closest?.('.kairos-dialog')) close();
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !targetOf(e).closest?.('.kairos-dialog')) close(true);
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', key, true);
  closeButton.addEventListener('click', () => close(true));
  closeButton.focus();
  return () => close();
}
