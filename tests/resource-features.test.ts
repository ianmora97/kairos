// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import Kairos from '../src/index';
import type { Options } from '../src/types';

const made: Kairos[] = [];
afterEach(() => {
  for (const calendar of made.splice(0)) calendar.destroy();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function make(options: Options = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const calendar = new Kairos(host, {
    timeZone: 'UTC',
    initialDate: '2026-03-09',
    initialView: 'resourceTimelineDay',
    scrollTime: '00:00',
    resources: [
      { id: 'b', title: 'Room B' },
      { id: 'a', title: 'Room A' },
    ],
    ...options,
  });
  calendar.render();
  made.push(calendar);
  return { host, calendar };
}

const all = (host: Element, selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const names = (host: Element) => all(host, '.kairos-tl-area .kairos-resource-title').map((n) => n.textContent);
const meeting = { id: 'm', title: 'Meeting', resourceId: 'a', start: '2026-03-09T01:00', end: '2026-03-09T02:00' };
const ids = (list: { id: string }[]) => list.map((r) => r.id);

describe('resource editing', () => {
  it('sets properties, removes subtrees, reports and reverts', () => {
    const log: any[] = [];
    const { host, calendar } = make({
      events: [meeting],
      resourceAdd: (arg) => log.push(['add', arg]),
      resourceChange: (arg) => log.push(['change', arg]),
      resourceRemove: (arg) => log.push(['remove', arg]),
      resourcesSet: (resources) => log.push(['set', ids(resources)]),
    });
    expect(log.splice(0)).toEqual([['set', ['b', 'a']]]);
    expect(names(host)).toEqual(['Room A', 'Room B']); // default order is id, title

    const a = calendar.getResourceById('a')!;
    a.setProp('title', 'Attic');
    const change = log.find(([kind]) => kind === 'change')[1];
    expect([change.oldResource.title, change.resource.title, names(host)[0]]).toEqual(['Room A', 'Attic', 'Attic']);
    change.revert();
    expect(names(host)[0]).toBe('Room A');
    a.setExtendedProp('floor', 2);
    expect(a.extendedProps.floor).toBe(2);
    expect(ids(a.getEvents() as any)).toEqual(['m']);

    log.length = 0;
    const child = calendar.addResource({ id: 'a1', title: 'Shelf', parentId: 'a' })!;
    expect(ids(calendar.getTopLevelResources())).toEqual(['b', 'a']);
    expect(() => a.setProp('parentId', child.id)).toThrow();
    expect(() => a.setProp('id' as any, 'z')).toThrow();
    a.remove();
    expect(ids(calendar.getResources())).toEqual(['b']);
    log.find(([kind]) => kind === 'remove')[1].revert();
    expect(ids(calendar.getResources())).toEqual(['b', 'a', 'a1']);
    log.find(([kind]) => kind === 'add')[1].revert();
    expect(ids(calendar.getResources())).toEqual(['b', 'a']);
  });

  it('moves event dates and resources from the API', () => {
    const { calendar } = make({ events: [meeting, { ...meeting, id: 'n', groupId: 'g' }, { ...meeting, id: 'o', groupId: 'g' }] });
    const event = calendar.getEventById('m')!;
    event.moveStart('00:30');
    expect([event.startStr, event.endStr]).toEqual(['2026-03-09T01:30:00Z', '2026-03-09T02:00:00Z']);
    event.moveEnd({ hours: 1 });
    event.moveDates({ days: 1 });
    expect([event.startStr, event.endStr]).toEqual(['2026-03-10T01:30:00Z', '2026-03-10T03:00:00Z']);
    calendar.getEventById('n')!.moveDates({ hours: 1 });
    expect(calendar.getEventById('o')!.startStr).toBe('2026-03-09T02:00:00Z');
    event.setResources([calendar.getResourceById('b')!, 'a']);
    expect(ids(event.getResources())).toEqual(['b', 'a']);
  });
});

describe('resource settings for events', () => {
  it('ranks colors and classes: event, resource, source, calendar', () => {
    const { calendar } = make({
      eventColor: 'black',
      resources: [{ id: 'a', eventColor: 'red', eventContrastColor: 'white', eventClass: 'of-room' }],
      eventSources: [{ color: 'blue', events: [meeting, { ...meeting, id: 'own', color: 'green' }] }],
    });
    expect(calendar.getEventById('m')!.backgroundColor).toBe('red');
    expect(calendar.getEventById('m')!.textColor).toBe('white');
    expect(calendar.getEventById('own')!.backgroundColor).toBe('green');
    expect(document.querySelectorAll('.kairos-event.of-room')).toHaveLength(2);
  });
});

describe('resource feeds, order and hooks', () => {
  it('asks a function and a URL again per range with refetchResourcesOnNavigate', async () => {
    const source = vi.fn(() => [{ id: 'a', title: 'A', eventColor: 'url(x)' }]);
    const { calendar } = make({ resources: source });
    calendar.next();
    expect(source).toHaveBeenCalledTimes(1);
    calendar.setOption('refetchResourcesOnNavigate', true);
    calendar.next();
    expect(source).toHaveBeenCalledTimes(3);

    const fetched = vi.fn(async (_: string) => new Response('[{"id":"u","title":"U","eventColor":"url(https://x)"}]'));
    vi.stubGlobal('fetch', fetched);
    calendar.setOption('resources', { url: 'https://example.test/rooms', extraParams: { team: 1 } });
    await vi.waitFor(() => expect(ids(calendar.getResources())).toEqual(['u']));
    const url = new URL(fetched.mock.calls[0][0]);
    expect([url.searchParams.get('start'), url.searchParams.get('team'), url.searchParams.get('timeZone')]).toEqual([
      '2026-03-11T00:00:00Z', '1', 'UTC',
    ]);
    // Colors from a feed cannot make the page request anything.
    expect(calendar.getResourceById('u')!.toPlainObject().eventColor).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('merges group cells, orders group columns first and draws the hooks', () => {
    const { host } = make({
      resources: [
        { id: '1', title: 'One', site: 'North', children: [{ id: '1a', title: 'Child' }] },
        { id: '2', title: 'Two', site: 'South' },
        { id: '3', title: 'Three', site: 'North' },
      ],
      resourceAreaColumns: [{ field: 'title' }, { field: 'site', group: true }],
      resourceColumnHeaderContent: ({ field }) => `head ${field}`,
      resourceLaneTopContent: ({ resource }) => `top ${resource.id}`,
      resourceExpanderContent: ({ isExpanded }) => (isExpanded ? '-' : '+'),
    });
    expect(all(host, '.kairos-tl-corner [role="columnheader"]').map((n) => n.textContent)).toEqual(['head site', 'head title']);
    const cells = all(host, '.kairos-tl-area > :first-child');
    expect(cells.map((c) => c.textContent)).toEqual(['North', 'North', 'North', 'South']);
    expect(cells.map((c) => c.classList.contains('kairos-tl-merged'))).toEqual([false, true, true, false]);
    expect(cells.map((c) => c.classList.contains('kairos-tl-merge-down'))).toEqual([true, true, false, false]);
    expect(names(host)).toEqual(['North', 'One', 'North', 'Child', 'North', 'Three', 'South', 'Two']);
    expect(all(host, '.kairos-tl-extra-top').map((n) => n.textContent)).toEqual(['top 1', 'top 1a', 'top 3', 'top 2']);
    expect(host.querySelector('.kairos-expander')!.textContent).toBe('-');
  });

  it('draws group header and group lane content', () => {
    const { host } = make({
      resources: [{ id: '1', title: 'One', site: 'North' }],
      resourceGroupField: 'site',
      resourceGroupHeaderContent: ({ fieldValue }) => `Site ${fieldValue}`,
      resourceGroupLaneContent: ({ fieldValue }) => `about ${fieldValue}`,
    });
    const group = host.querySelector('.kairos-tl-group')!;
    expect(group.textContent).toBe('Site Northabout North');
  });

  it('resizes the resource area from the keyboard', () => {
    const { host } = make({ resourceAreaWidth: 200 });
    const width = () => host.querySelector<HTMLElement>('.kairos-timeline')!.style.getPropertyValue('--kairos-area-width');
    host.querySelector('.kairos-tl-resizer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(width()).toBe('216px');
  });

  it('puts dates above resources, splitting events by day', () => {
    const { host } = make({
      initialView: 'resourceDayGridWeek',
      datesAboveResources: true,
      resourceDayHeaderContent: ({ resource }) => resource.id,
      events: [{ title: 'Two days', resourceId: 'a', start: '2026-03-09', end: '2026-03-11' }],
      dayCellClassNames: ({ resource }) => `of-${resource!.id}`,
    });
    const headers = all(host, '.kairos-day-header');
    expect(headers[0].querySelector<HTMLElement>('[role="columnheader"]')!.style.gridColumn).toBe('span 2');
    expect(all(headers[1], '[data-resource-id]').slice(0, 4).map((n) => n.textContent)).toEqual(['a', 'b', 'a', 'b']);
    expect(all(host, '.kairos-week .kairos-day').slice(0, 3).map((n) => n.dataset.resourceId)).toEqual(['a', 'b', 'a']);
    expect(host.querySelector('.kairos-day.of-a')).not.toBeNull();
    // One piece per day, each in the column of resource "a".
    const pieces = all(host, '.kairos-week-events .kairos-event');
    expect(pieces).toHaveLength(2);
    // Monday is the second day of the week, so columns 3 and 5 of 14.
    expect(pieces.map((n) => n.style.gridColumn.split(' ')[0]).sort()).toEqual(['3', '5']);
  });
});
