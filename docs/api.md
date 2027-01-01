# Public API

See the [README](../README.md) for installation and usage.

Names are camelCase. Ends are exclusive. `DateInput` is a `Date`, an epoch number, or an ISO 8601 string; strings without an offset are read in the calendar's time zone, and date-only strings mean all-day.

```js
const calendar = new Kairos(element, options);
calendar.render();
```

## Event input
Besides dates, title, colors (`contrastColor` is `textColor`) and flags: `duration`, `timeZone`, `overlap`, `constraint`, `allow(dropInfo, event)`, `interactive`; recurrence with `rrule` (string or object), `exdate`, `exrule` (one rule or several), `overrides: [{recurrenceId, ...changes}]`, or `daysOfWeek`, `startTime`, `endTime`, `startRecur`, `endRecur`.

A change to one occurrence of a recurring event (drag, resize, setter) creates an override for that occurrence; `revert()` undoes it. `remove()` on an occurrence adds an exception date. `event.recurrenceId` is the occurrence's original start. `getEvents()` returns series, not occurrences.

An **event source** is an array, a function, a URL string, or `{events | url, format, startParam, endParam, contrastColor, editable, startEditable, durationEditable, resourceEditable, allow, ...}`. URLs may serve a JSON array or iCalendar.

A function source (and a resource function) gets `(info, success, failure)` and returns a list or a promise, or uses the callbacks. An `rrule` string may carry `DTSTART`, `EXDATE` and `EXRULE` lines. `className` is read like `classNames`. A duration-based custom view given in weeks starts on the week; given in days it starts on the current date.

Rules: `FREQ` from `SECONDLY` to `YEARLY`. The sub-daily ones take `BYHOUR`, `BYMINUTE`, `BYSECOND`, `BYDAY`, `BYMONTHDAY` and `BYMONTH` (not `BYSETPOS`), are refused for all-day events. Any rule yields at most 5,000 instances per range, with a console warning. `.ics` files may use IANA or Windows time zone names, and `EXRULE`.

## Feeds and data hooks
| Source field | Meaning |
| --- | --- |
| `method` | `GET` (default) adds parameters to the query; `POST` sends them as a form |
| `extraParams` | An object, or a function returning one, read on every request |
| `headers` | Request headers |
| `startParam`, `endParam`, `timeZoneParam` | Names of the range parameters (`start`, `end`, `timeZone`); also calendar options. Not sent for `.ics` |
| `success(data, response)` | Gets the parsed response before it is read; a return value replaces it (to unwrap `{items: [...]}`). `response` is undefined for function sources |
| `failure(error)` | The request, its parsing or `success` failed. HTTP errors carry `error.response` |
| `eventDataTransform(input)` | Returns the input to use; `false` or `null` drops the event; nothing keeps it |

Calendar options: `eventSourceSuccess(data, response)` and `eventDataTransform(input)` run for every source (the calendar's transform first, then the source's; it also applies to `addEvent`), `eventSourceFailure(error)` is a callback, and `eventsSet(events)` gets all series after events are added, changed, removed or loaded, once the calendar is rendered. Colors and URLs of URL feeds are sanitized after the transforms. `lazyFetching` (default `true`) keeps loaded ranges; `false` loads again on every new range. Data URLs take no parameters.

A **resource feed** is a URL string or `{url, method, extraParams, headers, success, failure}`. It is loaded once (`refetchResources()` loads again) and receives no range, unless `refetchResourcesOnNavigate` is set: then feeds and functions are asked again for each new range, and feeds get the `start`, `end` and `timeZone` parameters (named like those of event feeds).

## More links
- `dayMaxEvents`: a number of events per day cell, or `true` for as many as fit. `dayMaxEventRows`: the same counting the "+N more" link as a row. "Fit" applies where the height does not come from the events (an aspect ratio or a set height); elsewhere all are shown. In the all-day row of a time grid `true` means five rows.
- `eventMaxStack`: the most events side by side in a time grid, or stacked in a timeline row. The rest collapse into "+N".
- `eventStackMinWidth` (32): in time grids, where three or more overlapping events would each get fewer pixels, only those that fit are shown (at least one). `0` turns it off.
- All of them use `moreLinkClick`, `moreLinkContent` and the same popover.
- `moreLinkClick` gets `{date, events, allSegs, hiddenSegs, jsEvent, view, resource?}`; a segment is `{event, start, end, isStart, isEnd}`. It is a callback, `"popover"`, `"day"`, `"week"` or a view name, and a callback may return one of those names.

## Nav links
`navLinks: true` makes day names, day numbers and week numbers buttons. `navLinkDayClick` and `navLinkWeekClick` are a view name or `(date, jsEvent)`; by default `timeGridDay` and `timeGridWeek` (the `resourceTimeGrid` ones in resource views).

## Methods
| Group | Methods |
| --- | --- |
| Lifecycle | `render()`, `destroy()`, `updateSize()` |
| View and navigation | `changeView(type, dateOrRange?)`, `view` (`{type, title, currentStart, currentEnd, activeStart, activeEnd}`), `prev()`, `next()`, `prevYear()`, `nextYear()`, `today()`, `gotoDate(date)`, `incrementDate(duration)`, `getDate()`, `scrollToTime(time)` |
| Options | `getOption(name)`, `setOption(name, value)`, `batch(fn)` |
| Events | `addEvent(input, source?)`, `getEvents()`, `getEventById(id)`, `removeAllEvents()`, `addEventSource(source)`, `getEventSources()`, `getEventSourceById(id)`, `removeAllEventSources()`, `refetchEvents()` |
| Selection | `select(start, end?, resourceId?)`, `unselect()` |
| Event dialog | `openEventDialog(eventOrId)`, `closeEventDialog()` |
| Resources | `addResource(input, scrollTo = true)`, `getResources()`, `getTopLevelResources()`, `getResourceById(id)`, `refetchResources()` |
| Dependencies | `addDependency(input)`, `getDependencies()`, `removeDependency(id)`, `validateDependency(input)` |
| Listeners | `on(name, handler)`, `off(name, handler)` |
| Controller | `getButtonState()`: `{[name]: {text, hint, isDisabled, isSelected}}` |

An **event object** returned by the API has read-only data properties and `setProp`, `setExtendedProp`, `setStart`, `setEnd`, `setDates`, `setAllDay`, `moveStart(delta)`, `moveEnd(delta)`, `moveDates(delta)`, `getResources()`, `setResources(resourcesOrIds)`, `remove`, `toPlainObject` (and `recurrenceId` on occurrences). Events sharing a `groupId` move together, as with dragging. A **source object** has `id`, `url` (`''` unless a feed), `format` (`'json'`, `'ics'` or `null`), `remove()`, `refetch()`.

`addEvent(input, true)` adds to the first source. `select` also takes `{start, end?, allDay?, resourceId?}`. `setAllDay(allDay, {maintainDuration})`; `toPlainObject({collapseExtendedProps})` on events and resources. `setProp` on an event reaches the rest of its `groupId` (recurring events excepted).

## Resources
A resource is `{id, title, parentId, children, businessHours, color, backgroundColor, borderColor, textColor, extendedProps}` plus settings for its events: `eventColor`, `eventBackgroundColor`, `eventBorderColor`, `eventTextColor` (`eventContrastColor` is the same), `eventClass`, `eventEditable`, `eventStartEditable`, `eventDurationEditable`, `eventOverlap` (a boolean), `eventConstraint`, `eventAllow`.

- Precedence: event, then resource, then source, then calendar options. `eventClass` adds to the other classes. `eventConstraint` and `eventAllow` must hold as well as the calendar's or the event's. `overlap: false` on an event or source still forbids the pair. `eventResourceEditable` is not affected by a resource's flags.
- An event of several resources takes the colors, classes and flags of the resource it is drawn under (the first one in views without resources); drops must satisfy the rules of each.
- Resources apply their settings in every view, so functions and feeds are loaded by all of them.
- A constraint object may carry `resourceId` or `resourceIds`: `{resourceId: 'a'}` keeps events on that resource, and with `daysOfWeek`, `startTime` and `endTime` the hours are per resource.
- A **resource object** has `id`, `title`, `extendedProps`, `getParent()`, `getChildren()`, `getEvents()`, `setProp(name, value)`, `setExtendedProp(name, value)`, `remove()` and `toPlainObject()`. `remove()` takes the descendants too; events keep their resource ids. `id` cannot be changed.
- `resourceOrder` is `'id,title'` by default; `''` keeps the input order.
- Timelines: `resourceAreaColumns` are `{field, headerContent, width, group}`. Group columns come first, order the rows by their field and merge equal cells; `resourceGroupField` is then ignored. The edge of the resource area and the edges between its columns can be dragged, or focused and moved with the arrow keys.
- `datesAboveResources` puts dates over resources in `resourceTimeGrid` and `resourceDayGrid`; multi-day events are then drawn one day at a time.

| Hook | Argument (all with `view`) |
| --- | --- |
| `resourceLabelContent` | `{resource, field, text}`: area cells, and names in vertical views |
| `resourceColumnHeaderContent` | `{field, index}`; a column's `headerContent` wins |
| `resourceDayHeaderContent` | `{resource, date?, text}`; `date` when the column is one day |
| `resourceLaneTopContent`, `resourceLaneBottomContent` | `{resource}`: a strip above or below the bars, at least 20 pixels and as tall as its content |
| `resourceGroupHeaderContent`, `resourceGroupLaneContent` | `{fieldValue}` |
| `resourceExpanderContent` | `{isExpanded, resource?}`: inside the expand button |

Each of `resourceColumnHeader` (`{field, index}`), `resourceDayHeader` (`{resource, date?, text}`), `resourceGroupHeader` and `resourceGroupLane` (`{fieldValue}`), `resourceExpander` (`{isExpanded, resource?}`), `resourceLane`, `resourceLaneTop` and `resourceLaneBottom` (`{resource}`) also has `…ClassNames(arg)` and `…DidMount(arg with el)`.

`dayCellContent`, `dayCellClassNames`, `moreLinkContent` and `moreLinkClick` receive `resource` in resource views.

## Main options
- **View**: `initialView` (`dayGridMonth`), `initialDate`, `views` (per-view overrides and custom views `{type, duration, dayCount, buttonText}`), `headerToolbar`, `footerToolbar`, `customButtons`, `buttonText`, `titleFormat`, `height`, `contentHeight`, `aspectRatio`. Default `headerToolbar`: `{start: 'today prev,next title', end: 'timeGridWeek,dayGridMonth,listWeek'}`. Default week titles name the month or months. Styling hooks: `.kairos-button-icon`, `.kairos-weekday-narrow`, `.kairos-weekday`, `.kairos-day-header-number`, `--kairos-card-radius`, `--kairos-ratio`; dark theme through `.kairos-dark`, `data-kairos-theme="dark"` or a `.dark` ancestor.
- **Ranges**: `visibleRange` (`{start, end}` or `(currentDate) => range`), `dateIncrement`, `dateAlignment` (`year`, `month`, `week`, `day`), `weekNumberCalculation` (`ISO` by default, `local`, or `(date) => number`; set to `ISO` it also starts weeks on Monday).
- **Dates**: `timeZone` (`local`), `locale` (`en`), `strings` (replaces interface strings of the locale), `direction`, `firstDay`, `weekends`, `hiddenDays`, `weekNumbers`, `validRange`, `now`, `nowIndicator`, `navLinks`, `dayMaxEvents`, `dayMaxEventRows`, `eventMaxStack`, `eventStackMinWidth`, `fixedWeekCount`, `showNonCurrentDates`.
- **Time grid and timeline**: `slotDuration`, `slotLabelInterval`, `slotMinTime`, `slotMaxTime`, `scrollTime`, `snapDuration`, `allDaySlot`, `slotEventOverlap`, `slotMinWidth`.
- **Events**: `events`, `eventSources`, `defaultAllDay`, `defaultTimedEventDuration`, `defaultAllDayEventDuration`, `eventColor`, `eventBackgroundColor`, `eventBorderColor`, `eventTextColor`, `eventDisplay`, `eventOrder`, `eventTimeFormat`, `displayEventTime`, `displayEventEnd`, `eventContrastColor`, `eventInteractive` (wins over each event's `interactive`; non-interactive events are not focusable and open no dialog), `forceEventDuration`.
- **Interaction**: `editable`, `eventStartEditable`, `eventDurationEditable`, `eventResourceEditable`, `selectable`, `selectMirror`, `unselectAuto`, `droppable`, `longPressDelay`, `dragScroll`, `businessHours`, `eventOverlap`, `selectOverlap`, `eventConstraint`, `selectConstraint`, `eventAllow`, `selectAllow`, `eventResizableFromStart` (`true`), `allDayMaintainDuration`, `dragRevertDuration` (500), `dropAccept`, `unselectCancel`, `selectMinDistance` (0).
- **Resources**: `resources`, `resourceGroupField`, `resourceOrder`, `resourceAreaWidth`, `resourceAreaColumns`, `resourcesInitiallyExpanded`, `filterResourcesWithEvents`, `refetchResourcesOnNavigate`, `datesAboveResources`.
- **Dependencies**: `dependencies`, `dependencyCreation`, `dependencyConstraint`.
- **Rendering hooks**: `eventContent`, `eventClassNames`, `eventDidMount`, `eventWillUnmount`, `dayCellContent`, `dayCellClassNames`, `dayHeaderContent`, `slotLabelContent`, the resource hooks (see "Resources"), `moreLinkContent`, `noEventsContent`. A hook returns a string (inserted as text), a DOM node, or `{ html }` (the caller is responsible for escaping).

## Callbacks
Each is both an option and an `on()` name.

| Name | Payload |
| --- | --- |
| `dateClick` | `{date, dateStr, allDay, dayEl, jsEvent, view, resource?}` |
| `select` | `{start, end, startStr, endStr, allDay, jsEvent, view, resource?}` |
| `unselect` | `{jsEvent, view}` (`jsEvent` is null from code or navigation) |
| `eventClick` | `{event, el, jsEvent, view}` |
| `eventMouseEnter`, `eventMouseLeave` | `{event, el, jsEvent, view}` |
| `eventDragStart`, `eventDragStop`, `eventResizeStart`, `eventResizeStop` | `{event, el, jsEvent, view}` |
| `eventDrop` | `{event, relatedEvents, oldEvent, delta, oldResource?, newResource?, revert, el, jsEvent, view}` |
| `eventResize` | `{event, relatedEvents, oldEvent, startDelta, endDelta, revert, el, jsEvent, view}` |
| `drop`, `eventReceive` | `{date, allDay, draggedEl, ...}`, `{event, relatedEvents, draggedEl, revert}` |
| `eventLeave` | `{event, relatedEvents, draggedEl, revert, view}` |
| `eventAdd`, `eventChange`, `eventRemove` | `{event, relatedEvents, ...}` |
| `datesSet` | `{start, end, startStr, endStr, timeZone, view}` (strings with time and offset) |
| `viewDidMount`, `viewWillUnmount` | `{view, el}` |
| `loading` | `(isLoading)` |
| `moreLinkClick` | `{date, events, jsEvent, view}` |
| `eventsSet` | `(events)` |
| `resourceAdd`, `resourceRemove` | `{resource, revert}` |
| `resourceChange` | `{resource, oldResource, revert}` |
| `resourcesSet` | `(resources)` |
| `eventSourceFailure` | `(error)` |
| `dependencyAdd`, `dependencyRemove` | `{dependency, revert}` |
| `dependencyReject` | `{dependency, reason}` |
| `dependencyClick` | `{dependency, el, jsEvent, view}` |

## Event dialog
Clicking, tapping or pressing Enter on an event (background events excluded) calls `eventClick` and then opens a dialog with the title, date range (locale, time zone; all-day ends are shown as their last day), resource titles, `url` as a link (script URLs are dropped) and `extendedProps.description` as text.

| Option | Meaning |
| --- | --- |
| `eventDialog` (`true`) | `false`: no dialog. A function `({event, el, view, jsEvent, close})`: called instead of the built-in dialog, to open the host's modal; `close()` returns focus to the event. `el` is `null` and `jsEvent` undefined after `openEventDialog()` |
| `eventDialogContent` | `({event, view, close})` returns a string, node or `{ html }` that replaces what is under the title; nothing keeps the default |
| `eventDialogWillUnmount` | `({event, view, close, el})` before the dialog leaves the page; `el` holds the hook's content, for unmounting framework components |

- `jsEvent.preventDefault()` in `eventClick` keeps the dialog closed (and does not follow the link).
- Events with a `url` open the dialog instead of navigating; the link is inside. With `eventDialog: false` they navigate as plain links. Ctrl, Meta and Shift clicks on them always go to the browser.
- It closes with the close button, Escape or a backdrop click, and focus returns to the event. It also closes when the view or visible range changes, the event is removed, or on `destroy()`.
- `openEventDialog(eventOrId)` opens it for a rendered calendar, even with `eventDialog: false`; `closeEventDialog()` closes the built-in dialog, not a host's modal. The content is drawn when the dialog opens and does not follow later changes.
- Styling hooks: `.kairos-dialog`, `-header`, `-title`, `-close`, `-body`. Link text: the `openLink` string.

## Constraints
`eventConstraint`, and the source's, resource's and event's `constraint`, all have to hold. A constraint is `"businessHours"`, a groupId, business hours, or `{start?, end?}` dates. An external element dropped fires `drop` and `eventReceive`, not `eventAdd`.

## Shadow DOM
The calendar works inside an open or closed shadow root: put the stylesheet inside that root. Ancestor selectors such as `.dark` do not cross the boundary; set `colorScheme` or put the class on an element inside.

## Keyboard
One day or slot cell is tabbable; arrows move it, Home/End and PageUp/PageDown jump to the ends of its row and column, Shift+arrows select, Enter is `dateClick`. On a focused event Enter is `eventClick` (then the event dialog), `m` moves, `r`/`R` resizes the end or start (arrows, Enter, Escape), and `l` links it when `dependencyCreation` is on. Constraints and callbacks are those of pointer changes, with a `KeyboardEvent` as `jsEvent`.

## Dependencies
A dependency is `{id, fromId, toId, type}` and reads "from blocks to". `type` is `finish-to-start` (default), `start-to-start`, `finish-to-finish` or `start-to-finish`. `fromId` and `toId` are event ids; events without an id cannot be linked.

- `addDependency(input)` returns the dependency, or `null` after `dependencyReject`. `validateDependency(input)` returns the reason or `null`. Reasons: `invalid` (missing id or unknown type), `self`, `duplicate` (same id, or same `fromId` and `toId` with any type), `unknown-event`, `cycle`. `removeDependency(id)` returns whether it existed.
- The `dependencies` option is checked for everything but `unknown-event`, because sources may still be loading. A link to a missing event is kept and not drawn.
- `event.remove()` on the last event with an id removes its links (`dependencyRemove`); its `revert()` restores them. Removing one occurrence, `removeAllEvents()` and reloading or removing sources keep links.
- A link on a recurring event attaches to its earliest occurrence in the visible range.
- Arrows are drawn on timeline views. An end in a collapsed resource attaches to the visible ancestor or group row; the link is hidden when both ends are inside the same one, when an event is not in any row (filtered or without resource), or when both events are on the same side outside the range. An end outside the range is clipped at the edge.
- `dependencyCreation: true` adds a handle at both ends of timeline bars. The handle is the source side and the half of the target bar the pointer is released on is the target side. Escape cancels.
- A focused arrow is removed with Delete or Backspace.
- Violated links have the class `kairos-dependency-violated`. With `dependencyConstraint: true` (default `false`) a drag or resize that would violate a link that currently holds is not applied. Setters and `addDependency` are not constrained.

## External elements and other calendars
- `Kairos.Draggable(element, { eventData, itemSelector, longPressDelay, minDistance, appendTo })` returns `{ destroy() }`. `eventData` is an event input or `(el) => input`; `startTime` is the time given to it on a whole day, and `create: false` only fires `drop`.
- `Kairos.ThirdPartyDraggable(element, { eventData, itemSelector, mirrorSelector, longPressDelay })`: for a pointer based drag library that moves the element itself.
- `droppable` accepts both external elements (filtered by `dropAccept`, a selector or `(el) => boolean`) and events from other calendars. An event leaves if its start is editable; the receiving calendar's rules decide. Order: `eventDragStop`, `eventLeave`, `eventRemove`, then on the target `eventAdd`, `drop`, `eventReceive`. The `revert()` of `eventLeave`, `eventAdd` and `eventReceive` undoes both sides. One occurrence of a recurring event arrives as a single event; source settings do not travel.

## Custom views
`views: { board: { duration: { days: 3 }, buttonText: 'Board', render(context) {} } }`. `render` gets `{el, view, locale, days: [{date, dateStr, events}], events}`; each entry is `{event, start, end, element()}`, and `element()` returns the standard event element. It may return a cleanup function. It runs on every render. Elements with `data-kairos-date="YYYY-MM-DD"` are days for `dateClick`, selection and drops, with the class `kairos-drop-day` while previewed; they have no keyboard cursor.

## Languages
English and Spanish are built in. `dist/locales/<code>.js` (script tag, before or after the core) and `<code>.mjs` (`@ianmora97/kairos/locales/<code>`, then `Kairos.addLocale(locale)`) add: ar, bg, ca, cs, da, de, el, en-au, en-gb, en-nz, fa, fi, fr, fr-ca, he, hi, hr, hu, id, it, ja, ko, lt, lv, ms, nb, nl, pl, pt, pt-br, ro, ru, sk, sl, sr, sv, th, tr, uk, vi, zh-cn, zh-tw. `locale: 'de-AT'` falls back to `de`. A locale is `{code, firstDay?, direction?, ...strings}`; `ar`, `fa` and `he` set `direction: 'rtl'`.

## Themes
`dist/themes/harbor.css`, `orchard.css`, `iris.css`, `rosewood.css`, `contrast.css`: load after `kairos.css` and add the class `kairos-theme-<name>` to the calendar (`className`) or an ancestor. Dark follows the same classes as the default theme. `bootstrap.css`, `mui.css` (CSS variables theme) and `shadcn.css` (full color values, as with Tailwind 4) map Kairos variables to those libraries' and apply to every calendar.

## Formats
A `DateFormat` is `Intl.DateTimeFormatOptions` plus `omitZeroMinute`, `omitCommas`, `meridiem` (`false`, `short`, `narrow`, `lowercase`) and `week` (`numeric`, `short`, `narrow`, `long`), or `({date, end?, locale, timeZone}) => string`.

Format strings come from an optional file: `momentFormat`, `luxonFormat` and `dateFnsFormat` `(pattern, rangeSeparator = ' \u2013 ')` return such a function. Import them from `@ianmora97/kairos/formats`, or load `dist/formats.js` (global `KairosFormats`). They cover the usual date, time, weekday, month, week, quarter and offset tokens and the presets `LT`, `LTS`, `L`–`LLLL`, `l`–`llll` (Moment), `D`–`DDDD`, `t`, `T`, `f`, `F` (Luxon) and `P`–`PPPP`, `p`–`pppp` and their pairs (date-fns), written by `Intl`. `w` (Luxon `n`) is the locale's week, `W` (date-fns `I`) the ISO week. `Do` and `do` use a built-in suffix for en, fr, sv, de, es, it, pt, nl, da, nb, fi, cs, sk, sl, hr, sr, hu, lv, tr, ja, zh and ko, and the bare number elsewhere. In a range, `{…}` marks what repeats alone when only it differs: `{MMMM {D}}, YYYY`.

`formatRange` also takes `isExclusive` (the end is the first moment after the range) and `separator`.

## Google Calendar
`googleCalendar({calendarId, apiKey, ...sourceSettings})` from `@ianmora97/kairos/google-calendar` (script: `dist/google-calendar.js`, global `KairosGoogle`) returns an event source for a public calendar. Google expands recurrences; up to 25,000 events per range. The key is sent as the `X-Goog-Api-Key` header; it is visible to visitors, so restrict it to your site and to the Calendar API.

| Option | Default |
| --- | --- |
| `titleFormat`, `eventTimeFormat` | per view |
| `dayHeaderFormat` (`dayHeaders: false` hides the row) | weekday, narrow in narrow columns |
| `dayCellFormat`, `monthStartFormat` | day number; month and day on the 1st in year views |
| `listDayFormat`, `listDayAltFormat` (`false` for none) | full date; none |
| `singleMonthTitleFormat`, `popoverFormat` | month (and year); long date |
| `slotHeaderFormat` | hour; an array gives timelines one header row per entry |
| `weekNumberFormat`, `weekTextShort`, `weekTextLong` | `{week: 'narrow'}`, from the locale |

Methods: `calendar.formatDate(date, format)`, `formatRange(start, end, format)`, `formatIso(date, omitTime)`, `event.formatRange(format)`. Static: `Kairos.formatDate` and `Kairos.formatRange`, whose format may carry `timeZone` and `locale` (week numbers there are ISO).

## Texts and toolbar
- `closeHint`, `todayHint` (`$0` the unit), `allDayText`, `noEventsText`, `moreLinkText` (`$0` is the count), `prevHint`, `nextHint` (`$0` the unit), `viewHint` (`$0` the button text), `navLinkHint` (`$0` the day or week), `moreLinkHint` (`$0` the count), `headingLevel` (2; month and list headings are one below).
- `buttonIcons` (`{name: () => Content}`), `customButtons.<name>.icon`, `buttonDisplay` (`auto`, `text`, `icon`, `iconAndText`), `toolbarElements` (`{name: () => HTMLElement}`, placed by name in a toolbar).

## Look and layout
| Option (default) | Meaning |
| --- | --- |
| `colorScheme` | `light`, `dark` or `auto`; omitted: the classes decide |
| `borderless`, `className`, `popoverClassName` | no outer border; extra classes |
| `dayNarrowWidth` (80) | narrower day columns show one-letter weekdays |
| `dayMinWidth` | day and time grids scroll sideways instead of going narrower |
| `slotMinHeight`, `slotHeaderAlign`, `slotHeaderSticky` (`true`) | time grid slots; timeline and axis labels |
| `eventMinHeight`, `eventMinWidth` | pixels; by default about 18 high in time grids and 4 wide in timelines |
| `eventShortHeight` | shorter events use one line (default: up to a slot and a half) |
| `expandRows` | timeline rows fill the height (time grid slots always do) |
| `nextDayThreshold` (`00:00`) | timed events ending earlier are not drawn on that day where days are whole |
| `eventOrder` | also an array of field strings and comparators |
| `eventOrderStrict`, `eventSlicing` (`false`) | keep the order over compactness; cut long events around "+N" |
| `eventLongPressDelay`, `selectLongPressDelay`, `eventDragMinDistance` (5) | pointer thresholds |
| `tableHeaderSticky`, `footerScrollbarSticky` (`auto`) | `auto`: when `height` or `contentHeight` is `auto`. Resource and `dayMinWidth` views scroll by themselves, so their headers stick inside them only |
| `multiMonthMaxColumns`, `singleMonthMinWidth` (304) | multi-month grid |
| `nowIndicatorSnap` (`false`), `scrollTimeReset` (`true`) | `auto` snaps in timelines with whole-unit slots; `false` keeps the scroll position |
| `validRange` | also `(now) => range` |
| `eventPrintLayout` (`auto`), `printMaxRows` (1000) | time grid on paper: `stack` is a list (`auto`: in Firefox); timeline rows printed |

Further hooks (all with `view` unless noted): `dayHeaderClassNames`, `dayHeaderDidMount`, `dayCellDidMount`, `slotLabelClassNames`, `slotLabelDidMount`, `slotLaneContent`, `slotLaneClassNames`, `slotLaneDidMount` (time grid slots), `resourceLabelClassNames`, `resourceLabelDidMount`, `moreLinkClassNames`, `popoverDidMount`, `popoverWillUnmount` (`{el, date}`), `toolbarDidMount` (`{el, position}`, without `view`).

Also: `allDayContent` (`{text}`), `nowIndicatorContent` (`{date}`), `noEventsDidMount` (`{el}`), `moreLinkDidMount` (`{el, num, text, resource?}`). Day cell arguments carry `isPast` and `isFuture`, event arguments `isMirror`, and event and resource objects serialize with `JSON.stringify`.

## Framework entry points

| Entry point | Export | Options | Callbacks | Content hooks | Instance |
| --- | --- | --- | --- | --- | --- |
| `@ianmora97/kairos/react`, `/preact` | `KairosCalendar` (and default), type `KairosCalendarProps` | One prop per option; `className`, `style` | Props with the callback name | Props returning framework nodes | `ref` |
| `@ianmora97/kairos/vue` | `KairosCalendar` (and default) | `options` | Events with the callback name | Slots with the hook name | `getApi()` |
| `@ianmora97/kairos/angular` | `KairosCalendarComponent`, selector `kairos-calendar` | `[options]` | Outputs with the callback name | `<ng-template #hookName let-arg>` | `getApi()` |
| `@ianmora97/kairos/element` | `KairosCalendarElement`, tag `kairos-calendar` | Attributes and the `options` property | DOM events `kairos:<name>`, argument in `detail` | Core hooks in `options` | `calendar` |

`dist/kairos-element.js` is the element with the core, as a classic script. Behaviour common to all wrappers is in the [README](../README.md#frameworks).

## Element hooks
`<part>Class` and `<part>ClassNames` (same thing) take a string, a list or `(arg) => classes`. `<part>InnerClass` is for the element inside; where Kairos has none, a `.kairos-inner` wrapper (`display: contents`) is added only when asked. `<part>DidMount(arg with el)` runs after the element is filled and `<part>WillUnmount(arg with el)` before it is removed. Dragged copies and highlights take classes only.

| Part | Element | Argument (with `view`) |
| --- | --- | --- |
| `event` | every event | `{event, timeText, isStart, isEnd, isMirror, isPast, isFuture, isToday, resource?}` |
| `blockEvent`, `rowEvent`, `columnEvent`, `listItemEvent`, `backgroundEvent` | events by shape | as `event` |
| `dayCell`, `dayCellTop`, `dayLane` | day cell (and popover body, classes only), its day number, time grid column | day cell argument |
| `dayHeader`, `listDayHeader` | column and list headers (and popover header, classes only) | `{date, text, isToday, isPast, isFuture}` |
| `slotLabel`, `slotHeader` | label text, and the whole header cell (`InnerClass` is the label; `level` counts timeline rows from the bottom) | `{date, text, level?}` |
| `slotLane` | time grid slot rows and timeline columns | `{date}` |
| `nowIndicator`, `nowIndicatorLine`, `nowIndicatorHeader` | the now line, and its mark on the axis (made only when asked) | `{date}` |
| `moreLink`, `columnMoreLink`, `rowMoreLink` | "+N" links | `{num, text, resource?}` |
| `noEvents` | empty list | `{}` |
| `allDay`, `allDayHeader` | the all-day label | `{text}` |
| `weekNumber`, `weekNumberHeader`, `inlineWeekNumber` | week number of day and time grids | `{num, text, date}` |
| `singleMonth`, `singleMonthHeader` | multi-month | `{date, isFirst, isLast}` |
| `resourceLabel`, `resourceCell`, and the resource parts above | resource views | see "Resources"; `resourceCell` gets `{resource?, field, fieldValue, index}` |

Events also take `<part>TitleClass`, `TimeClass`, `BeforeClass` and `AfterClass` (before and after are the resize handles, or empty spans).

Classes only, with `{view}`: `view`, `table`, `tableHeader`, `tableBody`, `dayHeaderRow`, `dayHeaderDivider`, `dayRow`, `allDayDivider`, `slotHeaderRow`, `slotHeaderDivider`, `listDays`, `listDay`, `listDayBody`, `highlight`, `nonBusinessHours`, `resourceRow`, `resourceHeaderRow`, `resourceIndent`, `resourceColumnResizer`, `resourceColumnDivider` (`…Class`; the divider hooks style the element that draws the line). Also `nowIndicatorDotClass`, `popoverClass`, `popoverCloseClass`, `toolbarClass`, `headerToolbarClass`, `footerToolbarClass`, `toolbarSectionClass` (`{name}`), `toolbarTitleClass`, `buttonGroupClass` (`{hasSelection}`), `buttonClass` (`{name, text, isPrimary, isSelected, isDisabled, isIconOnly, buttonGroup}`) and `scopeClass`.

A resource column also takes `headerClass`, `headerDidMount`, `headerWillUnmount`, `cellClass`, `cellContent`, `cellDidMount` and `cellWillUnmount`.

Further content hooks: `slotHeaderContent`, `listDayHeaderContent` (once per side, `level` 0 and 1), `allDayHeaderContent`, `dayCellTopContent`, `backgroundEventContent`, `rowEventBeforeContent`, `rowEventAfterContent`, `nowIndicatorLineContent`, `nowIndicatorHeaderContent`, `weekNumberContent`, `weekNumberHeaderContent`, `inlineWeekNumberContent`, `resourceCellContent`, `popoverCloseContent`, `buttonIconContent`, `toolbarElementContent`.

## Buttons
`buttons.<name>` defines a button or changes a standard one: `{text, hint, click, iconContent, iconClass, display, isPrimary, class, didMount, willUnmount}`. `buttonDisplay` also accepts `icon-text` and `text-icon`. `buttonIconContent` draws all icons where `buttonDisplay` asks for them. `toolbarElements.<name>: true` is drawn by `toolbarElementContent({name})`.

## Redraws, initial data and controller
| Option | Meaning |
| --- | --- |
| `rerenderDelay` | milliseconds to wait before redrawing, so that several changes draw once; `render()` and printing do not wait |
| `progressiveEventRendering` (`true`) | `false`: asynchronous sources are drawn together once all have settled |
| `initialEvents`, `initialResources` | used when `events` or `resources` is not given, and read once |
| `controller` | a `new Kairos.Controller()`: `view`, `getDate()`, `getButtonState()`, `subscribe(fn)`, `today`, `prev`, `next`, `prevYear`, `nextYear`, `gotoDate`, `incrementDate`, `changeView`. React and Preact export `useCalendarController()` |

## Ready-made components
`calendar.getEventDetails(eventOrId)` returns `EventDetails` or null: `title`, `when`, `allDay`, `resources` (titles), `description`, `url` (null unless safe to link to), `color`, and the localized `allDayText`, `closeText`, `openLinkText`.

`@ianmora97/kairos/mui` (peer `@mui/material` >= 7, React): `KairosMuiCalendar` (default export), `KairosMuiToolbar({ controller, availableViews, ...BoxProps })`, `useCalendarController`. `KairosMuiCalendar` takes the `KairosCalendar` props except `headerToolbar`, `footerToolbar` and `controller`, plus `availableViews` (default month, week, week list; the first is initial).

`registry/shadcn/` (source, copied into the host project): `EventCalendar` with the same props, `EventCalendarToolbar`, `EventCalendarDialog`. It expects `@/components/ui/button`, `@/components/ui/dialog` and Tailwind.
