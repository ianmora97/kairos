import { DAY_MS, startOfDay } from '../date/date';
import { format, formatRange } from '../date/format';
import type { EventDef } from '../events/parse';
import type { Strings } from '../i18n/locales';
import type { Content, EventDetails } from '../types';
import { el, safeUrl, setContent } from './dom';

let ids = 0;

/** "Monday, March 2, 2026, 10:00 – 11:00 AM", or whole days for all-day events (the end is exclusive). */
function when({ start, end, allDay }: EventDef, locale: string): string {
  const options: Intl.DateTimeFormatOptions = allDay ? { dateStyle: 'full' } : { dateStyle: 'full', timeStyle: 'short' };
  let last = end;
  if (allDay && end) last = startOfDay(new Date(+end - 1));
  return last && +last - +start >= (allDay ? DAY_MS : 1) ? formatRange(start, last, locale, options) : format(start, locale, options);
}

/** What an event dialog shows, as text, for Kairos's own dialog and for the host's. */
export function eventDetails(def: EventDef, locale: string, strings: Strings, resources: string[], color?: string): EventDetails {
  const { description } = def.extendedProps;
  return {
    title: def.title,
    when: when(def, locale),
    allDay: def.allDay,
    resources,
    description: typeof description === 'string' ? description : '',
    url: safeUrl(def.url),
    color,
    allDayText: strings.allDay,
    closeText: strings.close,
    openLinkText: strings.openLink,
  };
}

export interface DialogView {
  details: EventDetails;
  /** The result of the host's content hook; nothing keeps the default details. */
  content(close: () => void, body: HTMLElement): Content;
  /** Runs once, before the dialog leaves the page. */
  closed(body: HTMLElement, restoreFocus: boolean): void;
}

/** A modal dialog inside `root`, so that it inherits the theme. Returns a function that closes it. */
export function openDialog(root: HTMLElement, view: DialogView): (restoreFocus?: boolean) => void {
  const { details } = view;
  const id = `kairos-dialog-${++ids}`;
  const closeButton = el('button', { type: 'button', class: 'kairos-dialog-close', 'aria-label': details.closeText });
  const dot = el('span', { class: 'kairos-event-dot', 'aria-hidden': 'true' });
  if (details.color) dot.style.setProperty('--kairos-event-border', details.color);
  const body = el('div', { class: 'kairos-dialog-body' });
  const box = el(
    'dialog',
    { class: 'kairos-dialog', 'aria-labelledby': id },
    el('div', { class: 'kairos-dialog-header' }, dot, el('h2', { class: 'kairos-dialog-title', id }, details.title), closeButton),
    body,
  );

  let open = true;
  const close = (restoreFocus = true) => {
    if (!open) return;
    open = false;
    if (box.open) box.close?.();
    view.closed(body, restoreFocus);
    box.remove();
  };

  setContent(body, view.content(() => close(), body), () => [
    el('div', { class: 'kairos-dialog-when' }, details.when),
    ...(details.allDay ? [el('div', { class: 'kairos-dialog-muted' }, details.allDayText)] : []),
    ...(details.resources.length ? [el('div', { class: 'kairos-dialog-muted' }, details.resources.join(', '))] : []),
    ...(details.description ? [el('p', { class: 'kairos-dialog-description' }, details.description)] : []),
    ...(details.url ? [el('a', { class: 'kairos-dialog-link', href: details.url }, details.openLinkText)] : []),
  ]);

  // The hook may have closed it already.
  if (!open) return close;
  closeButton.addEventListener('click', () => close());
  // A press that starts inside and is released on the backdrop (selecting text) does not close.
  let pressed: EventTarget | null = null;
  box.addEventListener('pointerdown', (e) => (pressed = e.target));
  box.addEventListener('click', (e) => {
    if (e.target === box && (pressed ?? box) === box) close();
  });
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
  // The Android back gesture, and content that closes the <dialog> itself.
  box.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  box.addEventListener('close', () => close());

  root.append(box);
  if (box.showModal) box.showModal();
  else box.setAttribute('open', '');
  closeButton.focus();
  return close;
}
