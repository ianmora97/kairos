// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const made: Kairos[] = [];
function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, { timeZone: 'UTC', initialDate: '2026-03-15', now: '2026-03-10T12:00', ...options });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}
const q = (root: Element, selector: string) => root.querySelector<HTMLElement>(selector)!;
const dialog = (host: Element) => q(host, 'dialog.kairos-dialog');
const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const meeting = {
  id: 'm',
  title: 'Review',
  start: '2026-03-09T10:00',
  end: '2026-03-09T11:00',
  resourceId: 'a',
  url: 'https://example.com/r',
  extendedProps: { description: '<b>Bring notes</b>' },
};

afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
});

describe('event dialog', () => {
  it('shows the details as text and gives focus back on Escape', () => {
    const { host } = make({ events: [meeting], resources: [{ id: 'a', title: 'Room A' }] });
    const node = q(host, '.kairos-event');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    node.dispatchEvent(click);
    // The link is inside the dialog; the event itself does not navigate.
    expect(click.defaultPrevented).toBe(true);
    const box = dialog(host);
    expect(document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent).toBe('Review');
    expect(q(box, '.kairos-dialog-when').textContent).toMatch(/March 9, 2026.*10:00.*11:00/);
    expect(box.textContent).toContain('Room A');
    expect(q(box, '.kairos-dialog-description').textContent).toBe('<b>Bring notes</b>');
    expect(box.querySelector('b')).toBeNull();
    expect(q(box, '.kairos-dialog-link').getAttribute('href')).toBe('https://example.com/r');
    expect(document.activeElement).toBe(q(box, '.kairos-dialog-close'));
    press('Escape');
    expect(host.querySelector('dialog')).toBeNull();
    expect(document.activeElement).toBe(node);
  });

  it('words all-day ranges by their last day, in the locale, and never links scripts', () => {
    const { host } = make({
      locale: 'es',
      events: [{ title: 'Trip', start: '2026-03-06', end: '2026-03-09', url: 'javascript:alert(1)' }],
    });
    q(host, '.kairos-event').click();
    const text = q(dialog(host), '.kairos-dialog-when').textContent!;
    expect(text).toMatch(/6.*8 de marzo/);
    expect(dialog(host).textContent).toContain('todo el día');
    expect(dialog(host).querySelector('a')).toBeNull();
    expect(q(dialog(host), '.kairos-dialog-close').getAttribute('aria-label')).toBe('Cerrar');
    q(dialog(host), '.kairos-dialog-close').click();
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('closes on a backdrop click but not on a click inside', () => {
    const { host } = make({ events: [meeting] });
    q(host, '.kairos-event').click();
    q(dialog(host), '.kairos-dialog-body').click();
    expect(dialog(host)).not.toBeNull();
    dialog(host).click();
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('can be suppressed by eventClick, turned off, or handed to the host', () => {
    const { host } = make({ events: [meeting], eventClick: ({ jsEvent }) => jsEvent.preventDefault() });
    q(host, '.kairos-event').click();
    expect(host.querySelector('dialog')).toBeNull();

    const off = make({ events: [meeting], eventDialog: false });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    q(off.host, '.kairos-event').dispatchEvent(click);
    expect(off.host.querySelector('dialog')).toBeNull();
    expect(click.defaultPrevented).toBe(false);

    const own = vi.fn();
    const eventClick = vi.fn();
    const custom = make({ events: [meeting], eventDialog: own, eventClick });
    const node = q(custom.host, '.kairos-event');
    node.click();
    expect(custom.host.querySelector('dialog')).toBeNull();
    expect(eventClick).toHaveBeenCalledTimes(1);
    const arg = own.mock.calls[0][0];
    expect([arg.event.title, arg.el, arg.view.type, arg.jsEvent.type]).toEqual(['Review', node, 'dayGridMonth', 'click']);
    custom.calendar.updateSize(); // the clicked element is replaced
    arg.close();
    expect(document.activeElement).toBe(q(custom.host, '.kairos-event'));
  });

  it('lets a hook replace the content and clean it up once', () => {
    const unmount = vi.fn();
    let close!: () => void;
    const { host } = make({
      events: [meeting],
      eventDialogContent: (arg) => {
        close = arg.close;
        const node = document.createElement('form');
        node.textContent = `Edit ${arg.event.title}`;
        return node;
      },
      eventDialogWillUnmount: unmount,
    });
    q(host, '.kairos-event').click();
    const body = q(dialog(host), '.kairos-dialog-body');
    expect(body.textContent).toBe('Edit Review');
    close();
    close();
    expect(host.querySelector('dialog')).toBeNull();
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(unmount.mock.calls[0][0].el).toBe(body);
  });

  it('opens by method and closes when the event, view or calendar goes away', () => {
    const { host, calendar } = make({ events: [meeting], eventDialog: false });
    const open = () => calendar.openEventDialog('m');

    open();
    expect(dialog(host)).not.toBeNull();
    calendar.closeEventDialog();
    expect(host.querySelector('dialog')).toBeNull();

    open();
    calendar.addEvent({ title: 'Other', start: '2026-03-12' }); // an unrelated redraw
    expect(host.querySelectorAll('dialog')).toHaveLength(1);
    calendar.changeView('listMonth');
    expect(host.querySelector('dialog')).toBeNull();

    calendar.openEventDialog(calendar.getEventById('m')!);
    calendar.getEventById('m')!.remove();
    expect(host.querySelector('dialog')).toBeNull();

    calendar.addEvent(meeting);
    open();
    calendar.destroy();
    expect(host.querySelector('dialog')).toBeNull();
    calendar.openEventDialog('m');
    expect(host.querySelector('dialog')).toBeNull();
  });

  it('stays closed when a touch long press ends in a click', () => {
    const { host } = make({ events: [meeting], longPressDelay: 0 });
    const node = q(host, '.kairos-event');
    node.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
    node.dispatchEvent(new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true }));
    expect(host.querySelector('dialog')).toBeNull();
    node.click(); // a keyboard click has no detail
    expect(dialog(host)).not.toBeNull();
  });

  it('shows the clicked occurrence of a series', () => {
    const { host } = make({ events: [{ title: 'Sync', start: '2026-03-02T10:00', rrule: 'FREQ=WEEKLY;COUNT=3' }] });
    [...host.querySelectorAll<HTMLElement>('.kairos-event')][1].click();
    expect(q(dialog(host), '.kairos-dialog-when').textContent).toContain('March 9');
  });
});
