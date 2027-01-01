<h1><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ianmora97/kairos/HEAD/assets/logo/logo-dark.svg"><img src="https://raw.githubusercontent.com/ianmora97/kairos/HEAD/assets/logo/logo.svg" alt="Kairos" width="224" height="64"></picture></h1>

A dependency-free JavaScript event calendar. Package `@ianmora97/kairos` (not yet published).

Day grid, time grid, list, multi-month, timeline and resource views; recurring events and URL feeds; Gantt-style dependencies; drag, resize, selection and external drop with mouse, touch or keyboard; time zones, languages, right to left, light, dark and custom themes, and printing.

## Build

```sh
npm ci
npm run build   # dist/kairos.js, dist/kairos.mjs, dist/kairos.css, dist/formats.js, dist/google-calendar.js, dist/locales/, dist/themes/, dist/types/
npm run check   # types, build, tests, Angular ahead-of-time compile of the built package
```

`npm test` reads the built files in `dist/`, so run `npm run build` first. `npm run test:browser` checks a calendar inside a shadow root in headless Edge or Chrome (set `BROWSER` if it is elsewhere).

Then open `demo/index.html` in a browser (it works from disk).

## Usage

With plain tags:

```html
<link rel="stylesheet" href="kairos.css">
<div id="calendar"></div>
<script src="kairos.js"></script>
<script>
  new Kairos(document.getElementById('calendar'), {
    events: [{ title: 'Launch', start: '2027-01-15' }],
  }).render();
</script>
```

As a module:

```js
import Kairos from '@ianmora97/kairos';
import '@ianmora97/kairos/kairos.css';
```

## Install in another project

The package is not yet published. Until it is, pack it here and install the tarball in your project:

```sh
npm ci && npm pack                                 # in this repository (builds first): ianmora97-kairos-0.1.0.tgz
npm install ./vendor/ianmora97-kairos-0.1.0.tgz   # in your project, after copying the file to vendor/
```

To update, build and pack again, replace the file and run the same `npm install` line. Avoid `npm install ../kairos`: it links the folder, and the React wrapper then loads a second copy of React from this repository.

## Event data

Only `start` is required (a recurring event may use `rrule` or `daysOfWeek` instead). Ends are exclusive.

| Field | Type |
| --- | --- |
| `id`, `groupId` | string or number |
| `title` | string |
| `start`, `end` | `Date`, epoch milliseconds or ISO 8601 string |
| `allDay` | boolean; inferred from date-only strings |
| `duration` | used when `end` is missing (defaults: 1 hour, or 1 day for all-day) |
| `display` | `auto`, `block`, `list-item`, `background`, `inverse-background`, `none` |
| `color`, `backgroundColor`, `borderColor`, `textColor` | CSS color |
| `url`, `classNames` | string (`classNames` also takes an array) |
| `resourceId`, `resourceIds` | string, string array |
| `editable`, `startEditable`, `durationEditable`, `resourceEditable`, `overlap` | boolean |
| `extendedProps` | object; unknown fields are collected here too |

Recurrence, constraints and the other fields are described in [docs/api.md](docs/api.md).

## Tailwind CSS

With Tailwind 4, import the stylesheet into a layer so that utility classes on events and cells can override it:

```css
@import "tailwindcss";
@import "@ianmora97/kairos/kairos.css" layer(components);

.kairos { --kairos-primary: var(--color-emerald-600); }
```

Pass classes with `eventClassNames` (or an event's `classNames`) and `dayCellClassNames`. Set the `--kairos-*` variables on `.kairos`, not `:root`. A `.dark` ancestor turns the dark theme on.

## Shadow DOM

The calendar works inside a shadow root. Load `kairos.css` inside that root:

```js
const root = host.attachShadow({ mode: 'open' });
root.innerHTML = '<link rel="stylesheet" href="kairos.css"><div></div>';
new Kairos(root.querySelector('div')).render();
```

## Behaviour notes

Defaults and behaviour worth knowing before you use it.

| Topic | Kairos |
| --- | --- |
| Look | Its own default theme, sizes, time texts and list headers; `eventMinWidth` and `eventMinHeight` have their own defaults |
| Touch | A long press is 500 ms by default |
| Clicking an event | Opens a details dialog; a `url` is a link inside it (`eventDialog: false` navigates). Events are focusable unless set otherwise |
| Async sources | `progressiveEventRendering` is `true` by default |
| `lazyFetching: false` | Loads again on every new date range, not on a view change that keeps the range |
| Recurring events | A drag, resize or setter changes that occurrence only, also with a `groupId`. Rules are built in (no rrule library) |
| Dropping from outside | External elements also need `droppable`; a calendar receiving another's events does not need `editable` |
| Colors | A resource ranks above an event source in every view |
| Toolbar | A toolbar of your own (`headerToolbar`) names list views by their period ("Week list"); the default one and the MUI and shadcn toolbars say "List" |
| Custom views | Give `duration` or `dayCount` inside a `views` entry, not as a top-level option |
| Values | Dates are real instants in named zones; duration objects such as `delta` are `{years, months, days, ms}`; event objects have `classNames` |

## Frameworks

Each wrapper is a separate entry point. The frameworks are optional peer dependencies and the core still has no runtime dependencies. Wrapper entry points are ES modules. All of them need the stylesheet (`import '@ianmora97/kairos/kairos.css'`).

Common behaviour:

- Changed options are applied with `setOption` inside one `batch()`; the calendar is not remounted. Arrays and plain objects are compared by value, functions by identity. Callbacks, `eventDidMount`, `eventWillUnmount` and `eventDialogWillUnmount` never cause a redraw.
- Keep other functions (`events` as a function, `eventClassNames`, `eventAllow`, `views` with functions inside) stable between renders. A new identity is applied as a change: the calendar redraws (cancelling a drag in progress) and a new `events` function is fetched again.
- `initialView` and `initialDate` are read once; use `changeView()` and `gotoDate()` afterwards.
- The content hooks are `slotLaneContent`, the resource hooks, `eventContent`, `dayCellContent`, `dayHeaderContent`, `slotLabelContent`, `resourceLabelContent`, `moreLinkContent`, `noEventsContent` and `eventDialogContent`. Framework content is unmounted when its place leaves the calendar.
- The calendar is destroyed on unmount, and nothing touches the DOM during server rendering.

### React (18 or later)

```jsx
import { useRef } from 'react';
import { KairosCalendar } from '@ianmora97/kairos/react';

function Planner({ events, save }) {
  const calendar = useRef(null); // the Kairos instance
  return (
    <KairosCalendar
      ref={calendar}
      initialView="timeGridWeek"
      events={events}
      editable
      eventDrop={({ event, revert }) => save(event).catch(revert)}
      eventContent={({ event }) => <strong>{event.title}</strong>}
      eventDialogContent={({ event, close }) => <button onClick={() => { event.remove(); close(); }}>Delete</button>}
    />
  );
}
```

Every option is a prop; `className` and `style` go on a wrapping `div`. Content hooks return React nodes, rendered through portals, so context and state work. Return `undefined`, `null` or `false` to keep the default content. The hooks are plain functions, not components: do not call React hooks directly inside them. Content appears one commit after its place; with `dayMaxEvents: true` or `dayMaxEventRows: true` the calendar measures again once it has.

### Material UI

A calendar with a Material UI toolbar and event dialog that takes its colors, font, corners and light or dark mode from your theme. Needs `@mui/material` 7 or later (an optional peer dependency).

```sh
npm install ./vendor/ianmora97-kairos-0.1.0.tgz   # see "Install in another project"
npm install @mui/material @emotion/react @emotion/styled
```

```jsx
import { KairosMuiCalendar } from '@ianmora97/kairos/mui';
import '@ianmora97/kairos/kairos.css';

<KairosMuiCalendar availableViews={['dayGridMonth', 'timeGridWeek', 'listWeek']} events={events} editable />
```

Takes every prop of `KairosCalendar` except `headerToolbar`, `footerToolbar` and `controller`; `ref` is the Kairos instance, `className` and `style` go on the surrounding `Paper`. `eventDialogContent` replaces what is under the dialog's title; `eventDialog={false}` or a function works as usual. To lay it out yourself, use `KairosMuiToolbar` with `useCalendarController()` and a `KairosCalendar` with `headerToolbar={false}` (colors then come from `themes/mui.css`, which needs `cssVariables: true`).

### shadcn/ui

As usual with shadcn, these are source files that you copy into your project and edit: `registry/shadcn/` in the repository and in the installed package. `event-calendar.tsx` uses the toolbar and dialog beside it, your `button` and `dialog` components, and Tailwind.

```sh
npm install ./vendor/ianmora97-kairos-0.1.0.tgz   # see "Install in another project"
npx shadcn@latest add button dialog
cp node_modules/@ianmora97/kairos/registry/shadcn/*.tsx src/components/   # your components directory
```

```jsx
import { EventCalendar } from '@/components/event-calendar';

<EventCalendar availableViews={['dayGridMonth', 'timeGridWeek', 'listWeek']} events={events} editable />
```

It imports the Kairos stylesheet and the shadcn color adapter itself, and follows your `.dark` class. Props are those of `KairosMuiCalendar` above. `registry/shadcn/registry.json` is the source for `npx shadcn build`, if you want to serve the component from a registry of your own.

### Preact

```jsx
import { KairosCalendar } from '@ianmora97/kairos/preact';
```

The same component and rules as React, built on `preact/compat` (which is part of `preact`).

### Vue 3

```vue
<script setup>
import { ref } from 'vue';
import { KairosCalendar } from '@ianmora97/kairos/vue';

const calendar = ref(); // calendar.value.getApi() is the Kairos instance
const options = ref({ initialView: 'dayGridMonth', events: [] });
const open = ({ event }) => console.log(event.title);
</script>

<template>
  <KairosCalendar ref="calendar" :options="options" @event-click="open">
    <template #eventContent="{ event }"><strong>{{ event.title }}</strong></template>
  </KairosCalendar>
</template>
```

`options` may be changed in place or replaced. Every callback is an event. Slots are named like the content hooks; a slot that is present always replaces the default content.

### Angular (20 or later)

```ts
import { Component } from '@angular/core';
import { KairosCalendarComponent } from '@ianmora97/kairos/angular';

@Component({
  selector: 'app-planner',
  standalone: true,
  imports: [KairosCalendarComponent],
  template: `
    <kairos-calendar [options]="options" (eventClick)="open($event)">
      <ng-template #eventContent let-arg><strong>{{ arg.event.title }}</strong></ng-template>
    </kairos-calendar>
  `,
})
export class PlannerComponent {
  options = { initialView: 'timeGridWeek', events: [] };
  open({ event }) { console.log(event.title); }
}
```

A standalone component, compiled with partial Ivy. Give `options` a new object to change them. Every callback is an output (`select` and `drop` share their names with native DOM events). Templates are named like the content hooks and get the hook argument as `let-arg`; a template that is present always replaces the default content, and templates are looked up when the calendar is created and on option changes. Reach the instance with `@ViewChild(KairosCalendarComponent)` and `getApi()`.

### Web Component

Plain HTML, with one stylesheet and one script that includes the core:

```html
<link rel="stylesheet" href="kairos.css">
<kairos-calendar initial-view="timeGridWeek" locale="es" editable events="/api/events"></kairos-calendar>
<script src="kairos-element.js"></script>
<script>
  const element = document.querySelector('kairos-calendar');
  element.options = { eventContent: ({ event }) => event.title.toUpperCase() };
  element.addEventListener('kairos:eventClick', (e) => console.log(e.detail.event.title));
  element.calendar; // the Kairos instance
</script>
```

With a bundler: `import '@ianmora97/kairos/element';`.

- Attributes: `initial-view`, `initial-date`, `locale`, `time-zone`, `direction`, `first-day`, `height`; flags `editable`, `selectable`, `droppable`, `weekends`, `week-numbers`, `nav-links`, `now-indicator`, `day-max-events` (`="false"` turns one off; `day-max-events` also takes a number); `events` and `resources` (a URL or JSON); `options` (JSON).
- The `options` property takes anything, including functions, and wins over attributes.
- Callbacks are bubbling DOM events named `kairos:<callback>`, with the argument in `detail`.
- It renders in light DOM, so the stylesheet and your theme variables apply.

## API

The full contract, with callback payloads, is in [docs/api.md](docs/api.md).

```js
calendar.render(); calendar.destroy(); calendar.updateSize();
calendar.changeView('timeGridWeek', '2027-01-05'); calendar.view; calendar.getDate();
calendar.prev(); calendar.next(); calendar.prevYear(); calendar.nextYear(); calendar.today();
calendar.gotoDate(date); calendar.incrementDate({ weeks: 2 }); calendar.scrollToTime('13:00');
calendar.getOption(name); calendar.setOption(name, value); calendar.batch(() => { /* one render */ });
calendar.addEvent(input); calendar.getEvents(); calendar.getEventById(id); calendar.removeAllEvents();
calendar.addEventSource(source); calendar.getEventSources(); calendar.getEventSourceById(id);
calendar.removeAllEventSources(); calendar.refetchEvents();
calendar.select(start, end, resourceId); calendar.unselect();
calendar.openEventDialog(eventOrId); calendar.closeEventDialog();
calendar.addResource(input, scrollTo); calendar.getResources(); calendar.getTopLevelResources();
calendar.getResourceById(id); calendar.refetchResources();
calendar.addDependency(input); calendar.getDependencies(); calendar.removeDependency(id); calendar.validateDependency(input);
calendar.on('eventClick', handler); calendar.off('eventClick', handler);
```

Event objects have `setProp`, `setExtendedProp`, `setStart`, `setEnd`, `setDates`, `setAllDay`, `moveStart`, `moveEnd`, `moveDates`, `getResources`, `setResources`, `remove` and `toPlainObject`. Resource objects have `setProp`, `setExtendedProp`, `remove`, `getEvents`, `getParent`, `getChildren` and `toPlainObject`.

## Options

| Group | Options (default) |
| --- | --- |
| View | `initialView` (`dayGridMonth`), `initialDate` (today), `views`, `headerToolbar` (today, previous, next, title; Week, Month, List), `footerToolbar` (none), `customButtons`, `buttonText`, `titleFormat`, `height`, `contentHeight`, `aspectRatio` |
| Dates and language | `timeZone` (`local`), `locale` (`en`), `strings`, `direction` (inherited from the page), `firstDay` (from the locale strings), `weekends`, `hiddenDays`, `weekNumbers`, `weekNumberCalculation` (`ISO`), `visibleRange`, `dateIncrement`, `dateAlignment`, `validRange`, `now`, `nowIndicator` (on), `navLinks`, `dayMaxEvents`, `dayMaxEventRows`, `eventMaxStack`, `eventStackMinWidth` (32), `fixedWeekCount` (on), `showNonCurrentDates` (on) |
| Time axis | `slotDuration`, `slotLabelInterval`, `slotMinTime` (`00:00`), `slotMaxTime` (`24:00`), `scrollTime` (`06:00`), `snapDuration`, `allDaySlot` (on), `slotEventOverlap` (on), `slotMinWidth` |
| Event dialog | `eventDialog` (on), `eventDialogContent`, `eventDialogWillUnmount` |
| Events | `events`, `eventSources`, `defaultAllDay`, `defaultTimedEventDuration` (`01:00`), `defaultAllDayEventDuration` (1 day), `eventColor`, `eventBackgroundColor`, `eventBorderColor`, `eventTextColor` (or `eventContrastColor`), `eventInteractive`, `forceEventDuration`, `eventDisplay`, `eventOrder`, `eventTimeFormat`, `displayEventTime`, `displayEventEnd` |
| Interaction | `editable`, `eventStartEditable`, `eventDurationEditable`, `eventResourceEditable`, `selectable`, `selectMirror`, `unselectAuto` (on), `droppable`, `longPressDelay` (500), `dragScroll` (on), `businessHours`, `eventOverlap`, `selectOverlap`, `eventConstraint`, `selectConstraint`, `eventAllow`, `selectAllow`, `eventResizableFromStart` (on), `allDayMaintainDuration`, `dragRevertDuration` (500), `dropAccept`, `unselectCancel`, `selectMinDistance` |
| Resources | `resources`, `resourceGroupField`, `resourceOrder`, `resourceAreaWidth` (`30%`), `resourceAreaColumns`, `resourcesInitiallyExpanded` (on), `filterResourcesWithEvents`, `refetchResourcesOnNavigate`, `datesAboveResources` |
| Dependencies | `dependencies`, `dependencyCreation`, `dependencyConstraint` |
| Element hooks | every element, see "Element hooks" |
| Redraws and data | `rerenderDelay`, `progressiveEventRendering` (on), `initialEvents`, `initialResources`, `controller`, `scopeClass`, `buttons` |
| Render hooks | `eventContent`, `eventClassNames`, `eventDidMount`, `eventWillUnmount`, `dayCellContent` and `dayCellClassNames` (day grid cells and time grid columns), `dayHeaderContent` (day, list and timeline headers), `slotLabelContent`, `resourceLabelContent`, `resourceColumnHeaderContent`, `resourceDayHeaderContent`, `resourceLaneTopContent`, `resourceLaneBottomContent`, `resourceGroupHeaderContent`, `resourceGroupLaneContent`, `resourceExpanderContent`, `moreLinkContent`, `noEventsContent` |

Callbacks: `dateClick`, `select`, `unselect`, `eventClick`, `eventMouseEnter`, `eventMouseLeave`, `eventDragStart`, `eventDragStop`, `eventDrop`, `eventResizeStart`, `eventResizeStop`, `eventResize`, `drop`, `eventReceive`, `eventLeave`, `eventAdd`, `eventChange`, `eventRemove`, `datesSet`, `viewDidMount`, `viewWillUnmount`, `loading`, `moreLinkClick`, `eventsSet`, `eventSourceFailure`, `dependencyAdd`, `dependencyRemove`, `dependencyReject`, `dependencyClick`, `resourceAdd`, `resourceChange`, `resourceRemove`, `resourcesSet`.

`views.<name>` overrides view options, render hooks and callbacks for one view. `timeZone`, toolbars and event sources are calendar wide.

Notes:

- Views: `dayGridDay`, `dayGridWeek`, `dayGridMonth` (default), `dayGridYear`, `timeGridDay`, `timeGridWeek`, `listDay`, `listWeek`, `listMonth`, `listYear`, `multiMonthYear`, `timelineDay|Week|Month|Year`, `resourceTimelineDay|Week|Month|Year`, `resourceTimeGridDay|Week`, `resourceDayGridDay|Week|Month`.
- Custom views take `type` (`dayGrid`, `timeGrid`, `list`, `multiMonth`, `timeline`, `resourceTimeline`, `resourceTimeGrid`, `resourceDayGrid` or any view above), `duration` or `dayCount`, and `buttonText`: `views: { quarter: { type: 'multiMonth', duration: { months: 3 } } }`.
- Event sources are arrays, sync/async functions or URLs (see below).
- Ends are exclusive. Strings without an offset are read in `timeZone` (default `local`).
- `dayMaxEvents` and `dayMaxEventRows` take a number or `true` (see "Crowded days"). Call `jsEvent.preventDefault()` in `moreLinkClick` to keep the popover closed.
- Render hooks return a string (inserted as text), a DOM node, or `{ html }`. You must escape anything you put in `{ html }`.

## Element hooks

Each element takes `<part>Class` (a string, a list or a function; `…ClassNames` is the same), `<part>DidMount` and `<part>WillUnmount`, and most take `<part>InnerClass`:

```js
new Kairos(element, {
  blockEventClass: 'shadow',
  dayCellClass: ({ isPast }) => (isPast ? 'faded' : ''),
  listDayHeaderDidMount: ({ el, date }) => el.title = date.toDateString(),
  buttons: { today: { text: 'Now', class: 'strong' } },
});
```

The parts are listed in the API contract under "Element hooks".

## Your own toolbar

```js
const controller = new Kairos.Controller();
new Kairos(element, { controller, headerToolbar: false }).render();
controller.subscribe(() => draw(controller.view.title, controller.getButtonState()));
controller.next();
```

For a dialog of your own, `calendar.getEventDetails(event)` returns the localized title, date text, resources, description and safe link that the built-in dialog shows.

In React and Preact, `const controller = useCalendarController()` redraws your component when the calendar changes; pass it as `<KairosCalendar controller={controller} />`.

## Crowded days and nav links

```js
new Kairos(element, {
  dayMaxEvents: true,   // as many as the day cell has room for; or a number
  dayMaxEventRows: 3,   // rows, counting the "+N more" link
  eventMaxStack: 3,     // time grid columns and timeline rows, then "+N"
  navLinks: true,       // day and week labels lead to timeGridDay / timeGridWeek
  navLinkDayClick: (date) => router.open(date), // or a view name
});
```

In narrow time grid columns, such as on phones, three or more overlapping events that would be thinner than `eventStackMinWidth` (32 pixels, `0` to turn off) collapse into "+N" too. The popover's events open the event dialog and can be dragged back onto the grid.

## Event dialog

Clicking or tapping an event opens a dialog with its title, date and time, resources, link and `extendedProps.description`: a bottom sheet on phones, a centered card on wide screens. Override it at three levels:

```js
// 1. Keep the dialog, replace what is under the title.
new Kairos(element, {
  eventDialogContent: ({ event, close }) => {
    const button = document.createElement('button');
    button.textContent = `Delete ${event.title}`;
    button.onclick = () => { event.remove(); close(); };
    return button; // a string, a node or { html }
  },
  eventDialogWillUnmount: ({ el }) => { /* unmount what a framework rendered in el */ },
});

// 2. Turn it off (events with a url are then plain links).
new Kairos(element, { eventDialog: false });

// 3. Open your own modal (React, Bootstrap, a <dialog>, ...).
new Kairos(element, {
  eventDialog: ({ event, close }) => {
    myModal.open({ title: event.title, start: event.start, onClose: close }); // close() refocuses the event
  },
});
```

Calling `jsEvent.preventDefault()` in `eventClick` skips the dialog for that click. Events with a `url` open the dialog, which holds the link, instead of navigating. `calendar.openEventDialog(eventOrId)` and `calendar.closeEventDialog()` control it from code.

## Lists and multi-month

Lists group events by day and repeat multi-day events on each of their days; `noEventsContent` replaces the empty message. List items can be clicked but not dragged. Multi-month views show one mini month per month of the range, with neighboring days left blank.

## Recurring events

```js
// RFC 5545 rule, as a string or an object. `start` is the first occurrence.
{ title: 'Review', start: '2027-01-05T10:00', end: '2027-01-05T11:00',
  rrule: 'FREQ=WEEKLY;BYDAY=TU;COUNT=10',          // or { freq: 'weekly', byday: ['tu'], count: 10 }
  exdate: ['2027-01-19'],
  overrides: [{ recurrenceId: '2027-01-26T10:00', start: '2027-01-27T14:00', title: 'Moved review' }] }

// Simple form
{ title: 'Gym', daysOfWeek: [1, 3], startTime: '07:00', endTime: '08:00', startRecur: '2027-01-01', endRecur: '2027-07-01' }
```

- Supported parts: `FREQ` (secondly to yearly; the sub-daily ones also take `BYHOUR`, `BYMINUTE`, `BYSECOND`; one range holds at most 5,000 instances of any rule), `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` with ordinals, `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`, `WKST`. Any other part is rejected with a warning and the event is shown once.
- As in RFC 5545, `start` is always an occurrence of an `rrule`, even if the rule does not match it. The simple form only yields matching days; `endRecur` is exclusive.
- Occurrences keep their wall-clock time across daylight saving changes, in the event's `timeZone` (default: the calendar's).
- **Dragging or resizing one occurrence** (or calling a setter on it) creates an override for that occurrence only; `revert()` removes it. `event.recurrenceId` is the original start, to save as `overrides[].recurrenceId`. `event.remove()` on an occurrence adds an exception date.
- `getEventById()` and `getEvents()` return the series. Changing it applies to all occurrences; moving it shifts exceptions and overrides along. A series keeps its rule, so moving a `BYDAY=MO` series to another weekday does not change the days it repeats on.

## Feeds

```js
events: '/api/events',                                   // JSON array; receives ?start=…&end=…&timeZone=…
eventSources: [{ url: 'https://example.com/team.ics', color: '#0f766e' }],
```

- JSON feeds are fetched again when the view leaves the loaded range. `startParam`, `endParam` and `format` (`'json'` or `'ics'`) can be set on the source. `timeZone` is only sent when it is not `local`.
- `.ics` files are loaded once (use `refetch()` to reload). Read: `VEVENT` with `DTSTART`, `DTEND`/`DURATION`, `TZID` (IANA and Windows names), all-day dates, `RRULE`, `EXRULE`, `EXDATE`, `RECURRENCE-ID`, `SUMMARY`, `DESCRIPTION`, `LOCATION`, `URL`. Not read: `RDATE`, `RANGE=THISANDFUTURE`, `VTIMEZONE` definitions.
- The server must allow the request (CORS); browsers do not fetch from `file:` pages.
- Feed text is shown as text; script URLs are removed.

```js
new Kairos(element, {
  eventSources: [{
    url: '/api/events',
    method: 'POST',
    headers: { Authorization: token },
    extraParams: () => ({ room: select.value }),
    success: (data) => data.items,                 // unwrap or replace the response
    failure: (error) => toast(error.message),      // error.response on HTTP errors
    eventDataTransform: (e) => ({ ...e, title: e.name }), // false drops the event
  }],
  resources: { url: '/api/rooms', extraParams: { site: 'x' }, success: (data) => data.rooms },
  eventsSet: (events) => badge.textContent = events.length,
});
```

Calendar-wide: `startParam`, `endParam`, `timeZoneParam`, `lazyFetching` (on), `eventSourceSuccess`, `eventSourceFailure`, `eventDataTransform`, `eventsSet`.

## Google Calendar

```js
import { googleCalendar } from '@ianmora97/kairos/google-calendar'; // or dist/google-calendar.js: KairosGoogle

new Kairos(element, {
  eventSources: [googleCalendar({ calendarId: 'team@group.calendar.google.com', apiKey, color: '#0f766e' })],
}).render();
```

The calendar must be public. The API key is visible to visitors: restrict it to your site and to the Calendar API.

## Format strings

```js
import { momentFormat, luxonFormat, dateFnsFormat } from '@ianmora97/kairos/formats'; // or dist/formats.js: KairosFormats

new Kairos(element, {
  titleFormat: momentFormat('D MMM YYYY'),
  eventTimeFormat: dateFnsFormat('HH:mm'),
  slotHeaderFormat: luxonFormat('h a'),
});
```

No date library is needed. Presets work as in each library (`LT`, `LLLL`; `DDD`, `TT`; `PPP`, `PPpp`), written by `Intl`; `w` is the locale's week and `W` (date-fns `I`) the ISO week. Braces mark what repeats alone in a range: `momentFormat('{MMMM {D}}, YYYY')` gives "January 5 – 7, 2026".

## Time grid

Options: `slotDuration` (`00:30`), `slotLabelInterval` (1 hour), `slotMinTime`, `slotMaxTime`, `scrollTime` (`06:00`), `snapDuration` (the slot), `allDaySlot`, `slotEventOverlap`, `nowIndicator` (on), `businessHours`, `slotLabelContent`. `scrollToTime('13:00')` scrolls the body. The body scrolls when the height is bounded; use `height: 'auto'` to show every slot.

## Timelines and resources

```js
new Kairos(element, {
  initialView: 'resourceTimelineWeek',
  resources: [
    { id: 'a', title: 'Room A', color: '#0f766e', businessHours: { startTime: '09:00', endTime: '18:00' } },
    { id: 'floor', title: 'Floor 2', children: [{ id: 'b', title: 'Room B' }] },
  ],
  events: [{ title: 'Sync', resourceId: 'a', start: '2027-01-05T10:00' }], // or resourceIds: ['a', 'b']
}).render();
```

- `resources` is an array, a sync/async function or the URL of a JSON array. Nest with `children` or `parentId`. Other fields become `extendedProps`.
- A URL feed may be `{url, method, extraParams, headers, success, failure}`. With `refetchResourcesOnNavigate`, functions and URLs are asked again for each range.
- Resources are edited with `setProp`, `setExtendedProp` and `remove` (which takes the children too; events keep their resource ids). `addResource` scrolls to the new resource unless the second argument is `false`. `resourceAdd`, `resourceChange` and `resourceRemove` come with `revert()`; `resourcesSet` lists all resources after any change.
- A resource may set `eventColor`, `eventBackgroundColor`, `eventBorderColor`, `eventTextColor` (or `eventContrastColor`), `eventClass`, `eventEditable`, `eventStartEditable`, `eventDurationEditable`, `eventOverlap`, `eventConstraint` and `eventAllow` for its events. The event's own settings win over the resource's, which win over the source's and the calendar's; classes add up, and a resource's constraint and allow must hold as well as the others.
- Timeline options: `slotDuration` (30 minutes for a day, 1 hour for a week, 1 day for a month, 1 month for a year), `slotLabelInterval`, `slotMinTime`, `slotMaxTime`, `slotMinWidth` (pixels), `scrollTime`, `snapDuration`. Slots of a day or longer snap to whole days.
- Resource options: `resourceGroupField`, `resourceOrder`, `resourceAreaWidth` (`'30%'` or pixels; users can drag the edge of the area, or focus it and use the arrows), `resourceAreaColumns` (`{field, headerContent, width, group}`; `group: true` merges the cells of rows with the same value and replaces `resourceGroupField`), `datesAboveResources`, `resourcesInitiallyExpanded`, `filterResourcesWithEvents`, `resourceLabelContent`, `eventResourceEditable`.
- Resources are ordered by `resourceOrder`, `'id,title'` by default; `''` keeps the input order.
- Events without a resource are not shown in resource views (background events without one cover every row). Resource colors apply to events without their own.
- Dragging to another row or column fires `eventDrop` with `oldResource` and `newResource`. `select`, `dateClick` and `drop` report `resource`; `calendar.select(start, end, resourceId)` selects on one.
- `eventOverlap`, `selectOverlap` and constraints are judged per resource, and a resource's `businessHours` replace the calendar's.
- Timelines render only the rows and columns in view; `height: 'auto'` renders every row. Resource time grid and day grid views render only the resource columns in view once there are more than 40 columns.

## Dependencies

```js
new Kairos(element, {
  initialView: 'resourceTimelineMonth',
  resources: [{ id: '1', title: 'Design' }, { id: '2', title: 'Build' }],
  events: [
    { id: 'design', title: 'Design', resourceId: '1', start: '2027-01-04', end: '2027-01-08' },
    { id: 'build', title: 'Build', resourceId: '2', start: '2027-01-11', end: '2027-01-20' },
  ],
  dependencies: [{ fromId: 'design', toId: 'build' }], // Design blocks Build
  dependencyCreation: true,   // drag from a bar handle to another bar
  dependencyConstraint: true, // refuse moves that would break a link
  dependencyReject: ({ reason }) => console.log(reason), // e.g. 'cycle'
}).render();
```

Link types, methods, callbacks and the behaviour for removed, recurring and collapsed events are in the API contract under "Dependencies". Keyboard users link events with `L` (see below) and remove a focused arrow with Delete.

## Interaction

```js
const calendar = new Kairos(element, {
  initialView: 'timeGridWeek',
  editable: true,    // drag and resize; also per source and per event
  selectable: true,
  droppable: true,   // accept Kairos.Draggable elements
  eventDrop: ({ event, revert }) => save(event).catch(revert),
});
calendar.render();

Kairos.Draggable(document.getElementById('task'), { eventData: { title: 'Task', duration: '01:00' } });
```

- Mouse drags start after a few pixels; touch needs a long press (`longPressDelay`, 500 ms). Escape cancels.
- Rules: `validRange`, `eventOverlap`, `selectOverlap`, `eventConstraint`, `selectConstraint` (`'businessHours'`, a `groupId`, or business hours objects), `eventAllow`, `selectAllow`. A blocked change is not applied and fires no change callback.
- `businessHours: true` means Monday to Friday, 09:00 to 17:00.
- Events and sources take their own `overlap: false` and `constraint`. An event's `constraint` replaces `eventConstraint`.
- Events with the same `groupId` move and resize together. Recurring events are not linked this way.
- Any re-render during a gesture (for example a finished event source request) cancels it.
- `eventOverlap: false` compares time ranges, so an all-day event blocks timed events on its days.

### Between calendars and from other libraries

Drag an event onto another calendar that has `droppable: true`. It keeps its instant across time zones and takes its group with it. The source fires `eventLeave`, the target `eventReceive`; `revert()` on either puts everything back.

`Kairos.Draggable` also takes a container with `itemSelector`, plus `minDistance`, `appendTo` and `longPressDelay`. In `eventData`, `startTime` sets the time on a whole-day drop and `create: false` only fires `drop`. If Dragula, SortableJS (with `forceFallback`) or another pointer based library moves the element, use `Kairos.ThirdPartyDraggable(container, { itemSelector, mirrorSelector, eventData })`. `dropAccept` filters which elements are accepted.

## Custom views

```js
new Kairos(element, {
  initialView: 'board',
  views: {
    board: {
      duration: { days: 3 },
      buttonText: 'Board',
      render({ el, days }) {
        for (const day of days) {
          const column = el.appendChild(document.createElement('section'));
          column.dataset.kairosDate = day.dateStr; // takes clicks, selections and drops
          column.append(...day.events.map((e) => e.element()));
        }
      },
    },
  },
});
```

`render` runs on every redraw and may return a cleanup function. Layout is yours; keyboard cursor over its days is not provided.

## Keyboard and screen readers

| Where | Keys |
| --- | --- |
| Toolbar, events, arrows | Tab and Shift+Tab. Exactly one day or slot cell is in the tab order |
| Day and slot cells | Arrows move; Home and End go to the ends of the row, PageUp and PageDown to the ends of the column; Shift+arrows select (confirmed when Shift is released); Enter or Space is a date click; Escape clears the selection |
| Event | Enter or Space is `eventClick` and opens the dialog; `M` moves, `R` resizes the end, `Shift+R` the start |
| While moving or resizing | Arrows change, Enter saves, Escape (or Tab) cancels |
| Timeline bar with `dependencyCreation` | `L` starts a link; focus another bar and press Enter. Keys 1 to 4 pick finish-to-start, start-to-start, finish-to-finish or start-to-finish |

Keyboard changes follow the same rules and fire the same callbacks as pointer changes (`jsEvent` is then a `KeyboardEvent`). Slots, changes and rejections are announced in a live region, and focus stays on the same event or cell when the calendar redraws.

## Time zones and languages

- `timeZone` is `local`, `UTC` or an IANA name. `setOption('timeZone', …)` keeps the instant of timed events and the calendar date on screen. Strings without an offset in feeds and function sources are read in the new zone when fetched again.
- A time that daylight saving skips moves forward.
- `locale` formats dates with `Intl`. Interface strings are built in for English and Spanish; other languages are optional files in `dist/locales`:

```html
<script src="kairos.js"></script>
<script src="locales/fr.js"></script> <!-- then { locale: 'fr' } -->
```

```js
import fr from '@ianmora97/kairos/locales/fr';
Kairos.addLocale(fr);
```

- Replace any string with `strings` (keys of `Strings` in `src/i18n/locales.ts`) or with `allDayText`, `noEventsText`, `moreLinkText` and the hint options. Translations are in `src/locales`; corrections are welcome, as no native speaker has reviewed them.
- `direction: 'rtl'` mirrors every view, including pointer and arrow key directions.

## Printing

While the page prints, the calendar renders everything (all rows and columns, collapsed "+N more" events, the whole time range), 720 pixels wide and in light colors, and restores itself afterwards. It listens to `beforeprint` and `afterprint`. Limits: content still wider than the page is scaled down, so a long timeline or hundreds of resource columns become very small; timeline bars show the title only, cut with an ellipsis when the bar is short.

## Performance

500 resources with 5,000 events render for the first time in under 100 ms in headless Edge on the development PC, with fewer than 40 resource rows or columns in the page. Gzipped, `kairos.js` is about 62 kB and `kairos.css` about 7 kB.

## Theming

Block events without a `textColor` use white or black text, whichever reads better on their color.

Override the custom properties on `.kairos`:

```css
.kairos {
  --kairos-primary: #0f766e;
}
```

Other variables: `--kairos-on-primary`, `--kairos-bg`, `--kairos-surface`, `--kairos-text`, `--kairos-muted`, `--kairos-border`, `--kairos-today`, `--kairos-radius`, `--kairos-now`, `--kairos-non-business`, `--kairos-slot-height`, `--kairos-axis-width`, `--kairos-card-radius`, `--kairos-ratio` (the default height to width ratio of a view; phones set it to 0.7). For the dark theme add the class `kairos-dark` (or `data-kairos-theme="dark"`) to the calendar element or any ancestor. A Tailwind-style `.dark` class on the element or an ancestor works too; `data-kairos-theme="light"` on the element opts out of it.

The default toolbar is `{ start: 'today prev,next title', end: 'timeGridWeek,dayGridMonth,listWeek' }`; the list button uses the `listView` string. In time grids, event times are shown without AM/PM ("10:00 – 11:00") unless `eventTimeFormat` is set; `timeText` in hooks and accessible names keep the full time. Week views are titled by month ("Dec 2026 – Jan 2027") unless `titleFormat` is set. Day headers hold `.kairos-weekday-narrow`, `.kairos-weekday` and, in time grids, `.kairos-day-header-number`.

## Themes, formats and more options

```html
<link rel="stylesheet" href="kairos.css">
<link rel="stylesheet" href="themes/harbor.css">
```

```js
new Kairos(element, { className: 'kairos-theme-harbor', colorScheme: 'auto' }).render();
```

Themes: `harbor`, `orchard`, `iris`, `rosewood`, `contrast`, each light and dark. In a Bootstrap 5, MUI or shadcn page load `themes/bootstrap.css`, `mui.css` or `shadcn.css` instead, and the calendar takes that library's colors.

Date formats (`dayHeaderFormat`, `slotHeaderFormat`, ...), text and toolbar options, sizes, sticky headers, print layout and the new render hooks are listed with their defaults in [docs/api.md](docs/api.md) under "Formats", "Texts and toolbar" and "Look and layout".

## License

MIT, see [LICENSE](LICENSE). Third-party data is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
