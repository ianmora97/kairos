import type { Duration } from './date/date';
import type { EventApi } from './events/api';
import type { ResourceApi } from './resources/store';

export type DateInput = Date | number | string;

export type DurationInput =
  | string // "HH:mm", "HH:mm:ss" or "d.HH:mm"
  | number // milliseconds
  | {
      years?: number;
      months?: number;
      weeks?: number;
      days?: number;
      hours?: number;
      minutes?: number;
      seconds?: number;
      milliseconds?: number;
    };

export interface DateFormatOptions extends Intl.DateTimeFormatOptions {
  /** "5pm" rather than "5:00pm". */
  omitZeroMinute?: boolean;
  omitCommas?: boolean;
  /** AM and PM: left out (`false`), "am" (`short`), "a" (`narrow`) or " am" (`lowercase`). */
  meridiem?: false | 'short' | 'narrow' | 'lowercase';
  /** The week number instead of a date: "6", "W 6", "W6" or "Week 6". */
  week?: 'numeric' | 'short' | 'narrow' | 'long';
}

/** `end` is set for ranges (the last day of a title's range, the end of an event). */
export type DateFormat = DateFormatOptions | ((arg: { date: Date; end?: Date; locale: string; timeZone?: string }) => string);

export type EventDisplay = 'auto' | 'block' | 'list-item' | 'background' | 'inverse-background' | 'none';

export interface ColorProps {
  /** Same as `textColor`. */
  contrastColor?: string;
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  textColor?: string;
}

/** RFC 5545 rule parts, e.g. `{ freq: 'weekly', byday: ['mo', 'we'], count: 10 }`. */
export interface RRuleObject {
  freq: string;
  interval?: number;
  count?: number;
  until?: DateInput;
  byday?: string | string[];
  byweekday?: string | string[];
  bymonthday?: number | number[];
  bymonth?: number | number[];
  bysetpos?: number | number[];
  wkst?: string;
  /** Used when the event has no `start`. */
  dtstart?: DateInput;
}

/** One changed occurrence of a recurring event; `recurrenceId` is its original start. */
export interface EventOverride extends ColorProps {
  recurrenceId?: DateInput;
  title?: string;
  start?: DateInput;
  end?: DateInput | null;
  duration?: DurationInput;
  allDay?: boolean;
  timeZone?: string;
  url?: string;
  resourceId?: string;
  resourceIds?: string[];
  [key: string]: unknown;
}

/** `"businessHours"`, a groupId, hours of the week, or concrete dates. */
export type Constraint = string | BusinessHours | BusinessHours[] | { start?: DateInput; end?: DateInput };

export type EventAllow = (dropInfo: RangeArg, draggedEvent: EventApi) => boolean;

export interface EventInput extends ColorProps {
  id?: string | number;
  groupId?: string | number;
  title?: string;
  start?: DateInput;
  end?: DateInput | null;
  allDay?: boolean;
  display?: EventDisplay;
  url?: string;
  classNames?: string | string[];
  /** The same as `classNames`. */
  className?: string | string[];
  resourceId?: string;
  resourceIds?: string[];
  editable?: boolean;
  startEditable?: boolean;
  durationEditable?: boolean;
  resourceEditable?: boolean;
  overlap?: boolean;
  constraint?: Constraint;
  /** Must pass, as well as the source's and the calendar's, for a drag or resize. */
  allow?: EventAllow;
  /** Focusable with the keyboard (default true). Events with a `url` always are. */
  interactive?: boolean;
  extendedProps?: Record<string, unknown>;
  /** Length, used when `end` is missing. */
  duration?: DurationInput;
  /** Zone for times without an offset, and for the wall clock a recurrence keeps. */
  timeZone?: string;
  rrule?: string | RRuleObject;
  exdate?: DateInput | DateInput[];
  /** Rules whose dates are left out. Without a `dtstart` they start with the event. */
  exrule?: string | RRuleObject | (string | RRuleObject)[];
  overrides?: EventOverride[];
  daysOfWeek?: number[];
  startTime?: DurationInput;
  endTime?: DurationInput;
  startRecur?: DateInput;
  endRecur?: DateInput;
  [key: string]: unknown; // other fields are collected into extendedProps
}

export interface FetchInfo {
  start: Date;
  end: Date;
  startStr: string;
  endStr: string;
  timeZone: string;
}

/** One event's stretch behind a "+N" link. */
export interface MoreSegment {
  event: EventApi;
  start: Date;
  end: Date;
  isStart: boolean;
  isEnd: boolean;
}

export type EventFetcher = (
  info: FetchInfo,
  success: (events: EventInput[]) => void,
  failure: (error: unknown) => void,
) => EventInput[] | Promise<EventInput[]> | void;

/** How a URL feed is requested. */
export interface RequestSettings {
  /** `GET` (default) or `POST`, which sends the parameters as a form. */
  method?: string;
  extraParams?: Record<string, unknown> | (() => Record<string, unknown>);
  headers?: Record<string, string>;
}

export interface FeedHooks {
  /** Gets what arrived (and the response of a URL); a return value replaces it. */
  success?: (data: any, response?: Response) => unknown;
  failure?: (error: any) => void;
}

/** Changes an event input before it is read; `false` drops the event. */
export type EventDataTransform = (input: EventInput) => EventInput | false | null | void;

export interface EventSourceObject extends ColorProps, RequestSettings, FeedHooks {
  eventDataTransform?: EventDataTransform;
  timeZoneParam?: string;
  id?: string;
  events?: EventInput[] | EventFetcher;
  /** A JSON feed or an iCalendar file. */
  url?: string;
  format?: 'json' | 'ics';
  startParam?: string;
  endParam?: string;
  overlap?: boolean;
  constraint?: Constraint;
  display?: EventDisplay;
  classNames?: string | string[];
  /** The same as `classNames`. */
  className?: string | string[];
  defaultAllDay?: boolean;
  editable?: boolean;
  startEditable?: boolean;
  durationEditable?: boolean;
  resourceEditable?: boolean;
  allow?: EventAllow;
}

export type EventSourceInput = EventInput[] | EventFetcher | string | EventSourceObject;

/** Inserted as text, as a DOM node, or (only with `{ html }`) as markup the caller has escaped. */
export type Content = string | Node | { html: string } | null | undefined | void;

export type ClassNames = string | string[] | undefined | void;

export interface ResourceInput extends ColorProps {
  id?: string | number;
  title?: string;
  parentId?: string | number;
  children?: ResourceInput[];
  /** Replaces the calendar's `businessHours` for this resource. */
  businessHours?: BusinessHoursInput;
  extendedProps?: Record<string, unknown>;
  /** Colors of the resource's events. They win over the source's and the calendar's, not the event's. */
  eventColor?: string;
  eventBackgroundColor?: string;
  eventBorderColor?: string;
  eventTextColor?: string;
  /** Same as `eventTextColor`. */
  eventContrastColor?: string;
  /** Added to the classes of the resource's events. */
  eventClass?: string | string[];
  eventEditable?: boolean;
  eventStartEditable?: boolean;
  eventDurationEditable?: boolean;
  eventOverlap?: boolean;
  /** Must hold as well as the event's or calendar's constraint. */
  eventConstraint?: Constraint;
  /** Must pass as well as the calendar's `eventAllow`. */
  eventAllow?: (dropInfo: RangeArg, draggedEvent: EventApi) => boolean;
  [key: string]: unknown; // other fields are collected into extendedProps
}

export interface ResourceFeed extends RequestSettings, FeedHooks {
  url: string;
}

/** An array, a function, or the URL of a JSON array. */
export type ResourceSourceInput =
  | ResourceInput[]
  | string
  | ResourceFeed
  | ((info: FetchInfo, success: (resources: ResourceInput[]) => void, failure: (error: unknown) => void) => ResourceInput[] | Promise<ResourceInput[]> | void);

export interface ResourceColumn {
  /** `title`, `id` or a name in `extendedProps`. */
  field: string;
  headerContent?: Content;
  /** A CSS width; columns share the area equally when omitted. */
  width?: string;
  /** Timelines group rows by this field and merge the cells of a group. Such columns come first. */
  group?: boolean;
  /** Hooks of this column's header and cells. */
  headerClass?: ClassInput<any>;
  headerDidMount?: (arg: any) => void;
  headerWillUnmount?: (arg: any) => void;
  cellClass?: ClassInput<any>;
  cellContent?: (arg: any) => Content;
  cellDidMount?: (arg: any) => void;
  cellWillUnmount?: (arg: any) => void;
}

export interface ViewApi {
  type: string;
  title: string;
  currentStart: Date;
  currentEnd: Date;
  activeStart: Date;
  activeEnd: Date;
}

export interface EventArg {
  event: EventApi;
  view: ViewApi;
  timeText: string;
  isStart: boolean;
  isEnd: boolean;
  /** The copy that follows a drag or shows a selection. */
  isMirror: boolean;
  isPast?: boolean;
  isFuture?: boolean;
  isToday?: boolean;
  /** The resource row or column it is drawn in. */
  resource?: ResourceApi;
}

export interface EventMouseArg {
  event: EventApi;
  el: HTMLElement;
  jsEvent: MouseEvent;
  view: ViewApi;
}

export interface EventDialogContentArg {
  event: EventApi;
  view: ViewApi;
  /** Closes the dialog and returns focus to the event. */
  close: () => void;
}

/** What a function given as `eventDialog` receives, to open the host's own modal. */
export interface EventDialogArg extends EventDialogContentArg {
  /** The clicked element; null after `openEventDialog()`. */
  el: HTMLElement | null;
  jsEvent?: Event;
  /** Returns focus to the event. Call it when your modal closes. */
  close: () => void;
}

/** From `getEventDetails()`: what an event dialog shows. */
export interface EventDetails {
  title: string;
  /** The date and time, or the whole days, in the calendar's language. */
  when: string;
  allDay: boolean;
  resources: string[];
  /** `extendedProps.description`, or empty. */
  description: string;
  /** Null unless the event's `url` is safe to link to. */
  url: string | null;
  color?: string;
  allDayText: string;
  closeText: string;
  openLinkText: string;
}

export interface DayCellArg {
  date: Date;
  dayNumberText: string;
  isToday: boolean;
  isPast: boolean;
  isFuture: boolean;
  isOther: boolean;
  view: ViewApi;
  /** In resource views. */
  resource?: ResourceApi;
}

export interface EventChangeArg {
  event: EventApi;
  /** Other events changed with it: the rest of its `groupId`. */
  relatedEvents: EventApi[];
  oldEvent: EventApi;
  revert: () => void;
}

export interface BusinessHours {
  daysOfWeek?: number[]; // 0 is Sunday; every day when omitted
  startTime?: DurationInput;
  endTime?: DurationInput;
  /** In a constraint: the rule is for events on these resources only. */
  resourceId?: string;
  resourceIds?: string[];
}

export type BusinessHoursInput = boolean | BusinessHours | BusinessHours[];

export interface RangeArg {
  start: Date;
  end: Date;
  startStr: string;
  endStr: string;
  allDay: boolean;
  /** In resource views. */
  resource?: ResourceApi;
}

export interface SelectArg extends RangeArg {
  jsEvent?: Event;
  view: ViewApi;
}

export interface DateClickArg {
  date: Date;
  dateStr: string;
  allDay: boolean;
  dayEl: HTMLElement;
  jsEvent: PointerEvent | KeyboardEvent;
  view: ViewApi;
  resource?: ResourceApi;
}

export interface EventGestureArg {
  event: EventApi;
  el: HTMLElement;
  jsEvent?: Event;
  view: ViewApi;
}

export interface EventDropArg extends EventChangeArg {
  delta: Duration;
  /** Set when the event moved to another resource. */
  oldResource?: ResourceApi;
  newResource?: ResourceApi;
  jsEvent: PointerEvent | KeyboardEvent;
  view: ViewApi;
}

export interface EventResizeArg extends EventChangeArg {
  startDelta: Duration;
  endDelta: Duration;
  jsEvent: PointerEvent | KeyboardEvent;
  view: ViewApi;
}

export type DependencyType = 'finish-to-start' | 'start-to-start' | 'finish-to-finish' | 'start-to-finish';

/** "from blocks to". Events are referred to by id. */
export interface DependencyInput {
  id?: string | number;
  fromId: string | number;
  toId: string | number;
  /** `finish-to-start` when omitted. */
  type?: DependencyType;
}

export interface Dependency {
  id: string;
  fromId: string;
  toId: string;
  type: DependencyType;
}

export type DependencyRejectReason = 'invalid' | 'self' | 'duplicate' | 'unknown-event' | 'cycle';

export interface DependencyChangeArg {
  dependency: Dependency;
  revert: () => void;
}

export interface Callbacks {
  dateClick: (arg: DateClickArg) => void;
  select: (arg: SelectArg) => void;
  unselect: (arg: { jsEvent: Event | null; view: ViewApi }) => void;
  eventDragStart: (arg: EventGestureArg) => void;
  eventDragStop: (arg: EventGestureArg) => void;
  eventDrop: (arg: EventDropArg) => void;
  eventResizeStart: (arg: EventGestureArg) => void;
  eventResizeStop: (arg: EventGestureArg) => void;
  eventResize: (arg: EventResizeArg) => void;
  /** An external element was dropped on the calendar. */
  drop: (arg: { date: Date; dateStr: string; allDay: boolean; draggedEl: HTMLElement; jsEvent: PointerEvent; view: ViewApi; resource?: ResourceApi }) => void;
  eventReceive: (arg: { event: EventApi; relatedEvents: EventApi[]; draggedEl: HTMLElement; revert: () => void; view: ViewApi }) => void;
  /** An event was dropped on another calendar and is about to leave this one. `revert` undoes both sides. */
  eventLeave: (arg: { event: EventApi; relatedEvents: EventApi[]; draggedEl: HTMLElement; revert: () => void; view: ViewApi }) => void;
  eventClick: (arg: EventMouseArg) => void;
  eventMouseEnter: (arg: EventMouseArg) => void;
  eventMouseLeave: (arg: EventMouseArg) => void;
  eventAdd: (arg: { event: EventApi; relatedEvents: EventApi[]; revert: () => void }) => void;
  eventChange: (arg: EventChangeArg) => void;
  eventRemove: (arg: { event: EventApi; relatedEvents: EventApi[]; revert: () => void }) => void;
  datesSet: (arg: { start: Date; end: Date; startStr: string; endStr: string; timeZone: string; view: ViewApi }) => void;
  viewDidMount: (arg: { view: ViewApi; el: HTMLElement }) => void;
  viewWillUnmount: (arg: { view: ViewApi; el: HTMLElement }) => void;
  loading: (isLoading: boolean) => void;
  /** All events, after they are added, changed, removed or loaded. */
  eventsSet: (events: EventApi[]) => void;
  eventSourceFailure: (error: any) => void;
  dependencyAdd: (arg: DependencyChangeArg) => void;
  dependencyRemove: (arg: DependencyChangeArg) => void;
  dependencyReject: (arg: { dependency: Dependency; reason: DependencyRejectReason }) => void;
  dependencyClick: (arg: { dependency: Dependency; el: SVGElement; jsEvent: Event; view: ViewApi }) => void;
  /** Call `jsEvent.preventDefault()` to keep the popover closed. */
  moreLinkClick: (arg: {
    date: Date;
    events: EventApi[];
    allSegs: MoreSegment[];
    hiddenSegs: MoreSegment[];
    jsEvent: MouseEvent;
    view: ViewApi;
    resource?: ResourceApi;
  }) => string | void;
  resourceAdd: (arg: { resource: ResourceApi; revert: () => void }) => void;
  resourceChange: (arg: { resource: ResourceApi; oldResource: ResourceApi; revert: () => void }) => void;
  resourceRemove: (arg: { resource: ResourceApi; revert: () => void }) => void;
  /** All resources, after they are loaded, added, changed or removed. */
  resourcesSet: (resources: ResourceApi[]) => void;
}

export interface ToolbarInput {
  start?: string;
  center?: string;
  end?: string;
  left?: string;
  right?: string;
}

export interface CustomButton {
  text: string;
  hint?: string;
  click?: (jsEvent: MouseEvent, el: HTMLElement) => void;
  icon?: () => Content;
}

export interface ViewOptions extends Partial<Omit<Options, 'views' | 'buttonText'>> {
  /** Base view of a custom view, for example `dayGrid` or `dayGridMonth`. */
  type?: string;
  duration?: DurationInput;
  dayCount?: number;
  buttonText?: string; // the top-level option is a map by button name
  /** Draws a view of your own. May return a cleanup function. */
  render?: CustomViewRender;
}

export interface CustomViewEvent {
  event: EventApi;
  start: Date;
  /** Exclusive; the default duration when the event has no end. */
  end: Date;
  /** The standard event element: colors, hooks, click, dialog and drag. */
  element: () => HTMLElement;
}

export interface CustomViewContext {
  /** Empty element to draw into. Elements with `data-kairos-date="YYYY-MM-DD"` are days for clicks, selection and drops. */
  el: HTMLElement;
  view: ViewApi;
  locale: string;
  /** Visible days of the range, each with its events. */
  days: { date: Date; dateStr: string; events: CustomViewEvent[] }[];
  /** Events of the whole range, in `eventOrder`. */
  events: CustomViewEvent[];
}

export type CustomViewRender = (context: CustomViewContext) => void | (() => void);

export type DateUnit = 'year' | 'month' | 'week' | 'day';

/** What a `resourceOrder` function compares. */
export type ResourceData = import('./resources/tree').Resource;

/** The resource parts, and what each one's hooks receive besides `view`. */
export interface ResourceParts {
  resourceColumnHeader: { field: string; index: number };
  resourceDayHeader: { resource: ResourceApi; date?: Date; text: string };
  resourceGroupHeader: { fieldValue: string };
  resourceGroupLane: { fieldValue: string };
  resourceExpander: { isExpanded: boolean; resource?: ResourceApi };
  resourceLane: { resource: ResourceApi };
  resourceLaneTop: { resource: ResourceApi };
  resourceLaneBottom: { resource: ResourceApi };
  /** A cell of the resource area; group rows have no `resource`. */
  resourceCell: { resource?: ResourceApi; field?: string; fieldValue: unknown; index?: number };
}

export interface DateArg {
  date: Date;
  view: ViewApi;
}

export interface TextArg extends DateArg {
  text: string;
  isToday?: boolean;
  isPast?: boolean;
  isFuture?: boolean;
  /** The header of the "+N more" popover. */
  inPopover?: boolean;
}

export interface WeekNumberArg extends DateArg {
  num: number;
  text: string;
}

export interface MoreLinkArg {
  num: number;
  text: string;
  view: ViewApi;
  resource?: ResourceApi;
}

type EventParts = 'event' | 'blockEvent' | 'rowEvent' | 'columnEvent' | 'listItemEvent' | 'backgroundEvent';
type OwnResourceParts = { [K in keyof ResourceParts]: ResourceParts[K] & { view: ViewApi } };

/** Every element with class and lifecycle hooks, and what they receive. */
export interface HookParts extends Record<EventParts, EventArg>, OwnResourceParts {
  dayCell: DayCellArg & { inPopover?: boolean };
  dayCellTop: DayCellArg;
  dayLane: DayCellArg;
  dayHeader: TextArg;
  listDayHeader: TextArg;
  slotLabel: TextArg;
  /** `level` counts timeline header rows from the bottom. */
  slotHeader: TextArg & { level?: number };
  slotLane: DateArg;
  nowIndicator: DateArg;
  nowIndicatorLine: DateArg;
  nowIndicatorHeader: DateArg;
  moreLink: MoreLinkArg;
  columnMoreLink: MoreLinkArg;
  rowMoreLink: MoreLinkArg;
  noEvents: { view: ViewApi };
  allDay: { text: string; view: ViewApi };
  allDayHeader: { text: string; view: ViewApi };
  weekNumber: WeekNumberArg;
  weekNumberHeader: WeekNumberArg;
  inlineWeekNumber: WeekNumberArg;
  singleMonth: DateArg & { isFirst: boolean; isLast: boolean };
  singleMonthHeader: DateArg;
  resourceLabel: { resource: ResourceApi; field: string; text: string; view: ViewApi };
  popover: DateArg & { resource?: ResourceApi };
}

/** Parts that only take classes. */
type PlainParts =
  | 'view' | 'table' | 'tableHeader' | 'tableBody' | 'dayHeaderRow' | 'dayHeaderDivider' | 'dayRow' | 'allDayDivider'
  | 'slotHeaderRow' | 'slotHeaderDivider' | 'listDays' | 'listDay' | 'listDayBody' | 'highlight' | 'nonBusinessHours'
  | 'resourceRow' | 'resourceHeaderRow' | 'resourceIndent' | 'resourceColumnResizer' | 'resourceColumnDivider';

export type ClassInput<A> = string | string[] | ((arg: A) => ClassNames);

/** `<part>Class` (or `…ClassNames`), `…InnerClass`, `…DidMount` and `…WillUnmount` of every element. */
export type ElementHooks = {
  [K in keyof HookParts as `${K}Class` | `${K}ClassNames` | `${K}InnerClass`]?: ClassInput<HookParts[K]>;
} & {
  [K in keyof HookParts as `${K}DidMount` | `${K}WillUnmount`]?: (arg: HookParts[K] & { el: HTMLElement }) => void;
} & {
  /** The pieces of an event: its title, its time and the elements before and after them. */
  [K in EventParts as `${K}TitleClass` | `${K}TimeClass` | `${K}BeforeClass` | `${K}AfterClass`]?: ClassInput<EventArg>;
} & {
  [K in PlainParts as `${K}Class` | `${K}ClassNames`]?: ClassInput<{ view: ViewApi }>;
} & {
  toolbarClass?: ClassInput<object>;
  headerToolbarClass?: ClassInput<object>;
  footerToolbarClass?: ClassInput<object>;
  toolbarSectionClass?: ClassInput<{ name: string }>;
  toolbarTitleClass?: ClassInput<object>;
  buttonGroupClass?: ClassInput<{ hasSelection: boolean }>;
  buttonClass?: ClassInput<ButtonInfo>;
  popoverCloseClass?: ClassInput<DateArg>;
  nowIndicatorDotClass?: ClassInput<DateArg>;
};

export interface ButtonInfo {
  name: string;
  text: string;
  isPrimary: boolean;
  isSelected: boolean;
  isDisabled: boolean;
  isIconOnly: boolean;
  buttonGroup: { hasSelection: boolean } | null;
}

export interface ButtonState {
  text: string;
  hint: string;
  isDisabled: boolean;
  isSelected: boolean;
}

/** A custom button, or changes to a standard one. */
export interface ButtonOptions {
  text?: string;
  hint?: string;
  click?: (jsEvent: MouseEvent, el: HTMLElement) => void;
  iconContent?: Content | ((arg: ButtonInfo) => Content);
  iconClass?: string;
  display?: 'auto' | 'text' | 'icon' | 'iconAndText' | 'icon-text' | 'text-icon';
  isPrimary?: boolean;
  class?: ClassInput<ButtonInfo>;
  className?: ClassInput<ButtonInfo>;
  didMount?: (arg: ButtonInfo & { el: HTMLElement }) => void;
  willUnmount?: (arg: ButtonInfo & { el: HTMLElement }) => void;
}

export interface Options extends Omit<Partial<Callbacks>, 'moreLinkClick'>, ElementHooks {
  /** A view to go to ("day", "week" or a name), "popover" (the default) or a callback, which may return one of those. */
  moreLinkClick?: Callbacks['moreLinkClick'] | (string & {});
  initialView?: string;
  initialDate?: DateInput;
  views?: Record<string, ViewOptions>;
  headerToolbar?: ToolbarInput | false;
  footerToolbar?: ToolbarInput | false;
  customButtons?: Record<string, CustomButton>;
  buttonText?: Record<string, string>;
  titleFormat?: DateFormat;
  /** Icons of toolbar buttons, by button name; each returns a node, text or `{ html }`. */
  buttonIcons?: Record<string, () => Content>;
  /** What buttons show: `auto` (default: icons for previous and next, text for the rest unless an icon is given). */
  buttonDisplay?: 'auto' | 'text' | 'icon' | 'iconAndText' | 'icon-text' | 'text-icon';
  buttons?: Record<string, ButtonOptions>;
  /** One icon hook for all buttons, used when `buttonDisplay` asks for icons. */
  buttonIconContent?: (arg: ButtonInfo) => Content;
  /** Elements of your own, placed where their name appears in a toolbar. */
  toolbarElements?: Record<string, (() => HTMLElement) | true>;
  /** Draws the elements declared with `true`. */
  toolbarElementContent?: (arg: { name: string }) => Content;
  /** Drives the calendar from outside; see `Kairos.Controller`. */
  controller?: import('./controller').CalendarController;
  /** Milliseconds to wait before redrawing, so that several changes draw once. */
  rerenderDelay?: number | null;
  /** `false` draws asynchronous event sources together once all have arrived. */
  progressiveEventRendering?: boolean;
  /** Like `events` and `resources`, but read only when the calendar is made. */
  initialEvents?: EventInput[] | EventFetcher | string;
  initialResources?: ResourceSourceInput;
  /** Added to the calendar element, which holds its popovers and dragged copies. */
  scopeClass?: string;
  /** Heading level of the title (default 2). */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;

  /** `auto` follows the system. Left alone when omitted. */
  colorScheme?: 'light' | 'dark' | 'auto';
  /** No outer border or rounded corners. */
  borderless?: boolean;
  /** Extra classes of the calendar element. */
  className?: string | string[];
  popoverClassName?: string | string[];

  dayHeaderFormat?: DateFormat;
  /** `false` hides the row of day headers of day and time grids. */
  dayHeaders?: boolean;
  dayCellFormat?: DateFormat;
  /** The first day of a month in a day grid (by default only in year views). */
  monthStartFormat?: DateFormat;
  listDayFormat?: DateFormat | false;
  /** A second text at the end of a list day header. */
  listDayAltFormat?: DateFormat | false;
  singleMonthTitleFormat?: DateFormat;
  popoverFormat?: DateFormat;
  /** Time labels. An array gives timelines one header row each, top to bottom. */
  slotHeaderFormat?: DateFormat | DateFormat[];
  slotHeaderAlign?: 'start' | 'center' | 'end';
  /** Timeline labels stay in sight while scrolling (default true). */
  slotHeaderSticky?: boolean;
  /** Pixels; time grid slots are at least this tall. */
  slotMinHeight?: number;
  weekNumberFormat?: DateFormat;
  weekTextShort?: string;
  weekTextLong?: string;

  /** Day columns narrower than this show one-letter weekdays (by default CSS switches at 5rem). */
  dayNarrowWidth?: number;
  allDayText?: string;
  /** "$0" is the count. */
  moreLinkText?: string;
  noEventsText?: string;
  /** Label of the popover's and the dialog's close button. */
  closeHint?: string;
  /** "$0" is the unit of the view. */
  todayHint?: string;
  /** The label of the all-day row of time grids. */
  allDayContent?: (arg: { text: string; view: ViewApi }) => Content;
  /** Inside the now line. */
  nowIndicatorContent?: (arg: { date: Date; view: ViewApi }) => Content;
  /** "$0" in hints is the unit, button text, day or count. */
  prevHint?: string;
  nextHint?: string;
  viewHint?: string;
  navLinkHint?: string;
  moreLinkHint?: string;

  /** Timed events that end before this time of the next day are not drawn on it, where days are whole. */
  nextDayThreshold?: DurationInput;
  eventMinHeight?: number;
  eventMinWidth?: number;
  /** Time grid events shorter than this many pixels put title and time on one line. */
  eventShortHeight?: number;
  /** Keeps `eventOrder` from top to bottom or start to end, even if less compact. */
  eventOrderStrict?: boolean;
  /** `true` cuts a multi-day event around a "+N more" link instead of hiding all of it. */
  eventSlicing?: boolean;
  /** Touch long press, for events and for selections; `longPressDelay` when omitted. */
  eventLongPressDelay?: number;
  selectLongPressDelay?: number;
  /** Pixels a mouse or pen moves before an event is dragged (default 5). */
  eventDragMinDistance?: number;
  /** Timeline rows grow to fill the height. Time grid slots always do. */
  expandRows?: boolean;
  /** Pixels; day and time grids scroll sideways rather than make days narrower. */
  dayMinWidth?: number;
  /** Most timeline rows printed (default 1000). */
  printMaxRows?: number;
  /** Time grids on paper: positioned (`grid`), a list (`stack`), or `stack` only in Firefox (`auto`, default). */
  eventPrintLayout?: 'auto' | 'stack' | 'grid';
  /** The now line jumps to the start of the slot; `auto` does in timelines with whole-unit slots. */
  nowIndicatorSnap?: boolean | 'auto';
  /** `false` keeps the scroll position when the dates change. */
  scrollTimeReset?: boolean;
  /** Date headers stick to the top while the page scrolls; `auto` (default) when the height is `auto`. */
  tableHeaderSticky?: boolean | 'auto';
  /** A scrollbar stays at the bottom of the window for wide views; `auto` (default) when the height is `auto`. */
  footerScrollbarSticky?: boolean | 'auto';
  multiMonthMaxColumns?: number;
  /** Pixels (304 by default). */
  singleMonthMinWidth?: number;

  /** The area of a time grid slot, behind the events. */
  slotLaneContent?: (arg: { date: Date; view: ViewApi }) => Content;
  popoverDidMount?: (arg: { el: HTMLElement; date: Date; view: ViewApi; resource?: ResourceApi }) => void;
  popoverWillUnmount?: (arg: { el: HTMLElement; date: Date; view: ViewApi; resource?: ResourceApi }) => void;
  popoverCloseContent?: (arg: { date: Date; view: ViewApi }) => Content;
  slotHeaderContent?: (arg: TextArg & { level?: number }) => Content;
  listDayHeaderContent?: (arg: TextArg & { level: number }) => Content;
  allDayHeaderContent?: (arg: { text: string; view: ViewApi }) => Content;
  dayCellTopContent?: (arg: DayCellArg) => Content;
  backgroundEventContent?: (arg: EventArg) => Content;
  rowEventBeforeContent?: (arg: EventArg) => Content;
  rowEventAfterContent?: (arg: EventArg) => Content;
  nowIndicatorLineContent?: (arg: DateArg) => Content;
  nowIndicatorHeaderContent?: (arg: DateArg) => Content;
  weekNumberContent?: (arg: WeekNumberArg) => Content;
  weekNumberHeaderContent?: (arg: WeekNumberArg) => Content;
  inlineWeekNumberContent?: (arg: WeekNumberArg) => Content;
  resourceCellContent?: (arg: ResourceParts['resourceCell'] & { view: ViewApi; text?: string }) => Content;
  toolbarDidMount?: (arg: { el: HTMLElement; position: 'header' | 'footer' }) => void;
  height?: number | string;
  contentHeight?: number | string;
  aspectRatio?: number;

  timeZone?: string;
  locale?: string;
  direction?: 'ltr' | 'rtl';
  /** Replaces interface strings of the locale, which is English unless it is Spanish. */
  strings?: import('./i18n/locales').StringOverrides;
  firstDay?: number;
  weekends?: boolean;
  hiddenDays?: number[];
  weekNumbers?: boolean;
  /** `ISO` (default), `local` (the locale's rule) or a function of the first day of the week. */
  weekNumberCalculation?: 'ISO' | 'local' | ((date: Date) => number);
  /** Shows exactly these days; a function gets the current date. */
  visibleRange?: { start: DateInput; end: DateInput } | ((currentDate: Date) => { start: DateInput; end: DateInput });
  /** How far `prev()` and `next()` go; the view's own length when omitted. */
  dateIncrement?: DurationInput;
  /** Where a view starts: at the start of a year, month, week or day. */
  dateAlignment?: DateUnit;
  /** A function gets the current date. */
  validRange?: { start?: DateInput; end?: DateInput } | ((now: Date) => { start?: DateInput; end?: DateInput });
  now?: DateInput | (() => DateInput);
  /** Events shown per day cell; `true` shows as many as fit its height. */
  dayMaxEvents?: number | boolean;
  /** Rows per day cell, counting the "+N more" link; `true` as many as fit. */
  dayMaxEventRows?: number | boolean;
  /** Most events side by side (time grid) or stacked (timeline) before "+N". */
  eventMaxStack?: number;
  /** Time grid: 3 or more overlapping events narrower than this collapse into "+N" (32 pixels; 0 turns it off). */
  eventStackMinWidth?: number;
  /** Makes day names, day numbers and week numbers links. */
  navLinks?: boolean;
  /** A view name, or a function called instead of changing view. */
  navLinkDayClick?: string | ((date: Date, jsEvent: MouseEvent) => void);
  navLinkWeekClick?: string | ((date: Date, jsEvent: MouseEvent) => void);
  fixedWeekCount?: boolean;
  showNonCurrentDates?: boolean;

  slotDuration?: DurationInput;
  slotLabelInterval?: DurationInput;
  slotMinTime?: DurationInput;
  slotMaxTime?: DurationInput;
  scrollTime?: DurationInput;
  snapDuration?: DurationInput;
  allDaySlot?: boolean;
  slotEventOverlap?: boolean;
  nowIndicator?: boolean;
  /** Narrowest timeline slot, in pixels. */
  slotMinWidth?: number;
  slotLabelContent?: (arg: { date: Date; text: string; view: ViewApi }) => Content;

  editable?: boolean;
  eventStartEditable?: boolean;
  eventDurationEditable?: boolean;
  eventResourceEditable?: boolean;
  /** Events can also be resized at their start (default true). */
  eventResizableFromStart?: boolean;
  /** Events keep their length when dragged between timed and all-day slots. */
  allDayMaintainDuration?: boolean;
  /** Milliseconds a refused drag takes to go back (default 500; 0 turns it off). */
  dragRevertDuration?: number;
  /** Which external elements may be dropped: a CSS selector or a test. */
  dropAccept?: string | ((el: HTMLElement) => boolean);
  /** CSS selector of elements that keep the selection when pressed. */
  unselectCancel?: string;
  /** Pixels a mouse or pen must travel before it selects; 0 lets a click select. */
  selectMinDistance?: number;
  selectable?: boolean;
  selectMirror?: boolean;
  unselectAuto?: boolean;
  droppable?: boolean;
  longPressDelay?: number;
  dragScroll?: boolean;
  businessHours?: BusinessHoursInput;
  eventOverlap?: boolean | ((stillEvent: EventApi, movingEvent: EventApi) => boolean);
  selectOverlap?: boolean | ((event: EventApi) => boolean);
  eventConstraint?: Constraint;
  selectConstraint?: Constraint;
  eventAllow?: EventAllow;
  selectAllow?: (selectInfo: RangeArg) => boolean;

  resources?: ResourceSourceInput;
  resourceGroupField?: string;
  /** Comma separated fields ("title,-id") or a comparator; default "id,title", `''` keeps input order. */
  resourceOrder?: string | ((a: ResourceData, b: ResourceData) => number);
  /** Pixels, or a CSS string such as "30%". */
  resourceAreaWidth?: number | string;
  resourceAreaColumns?: ResourceColumn[];
  resourcesInitiallyExpanded?: boolean;
  filterResourcesWithEvents?: boolean;
  /** Loads function and URL resources again for each new date range, which they receive. */
  refetchResourcesOnNavigate?: boolean;
  /** Vertical resource views: dates over resources instead of resources over dates. */
  datesAboveResources?: boolean;
  resourceLabelContent?: (arg: { resource: ResourceApi; field: string; text: string; view: ViewApi }) => Content;
  resourceColumnHeaderContent?: (arg: { field: string; index: number; view: ViewApi }) => Content;
  /** Resource names above vertical resource views; `resourceLabelContent` when omitted. */
  resourceDayHeaderContent?: (arg: { resource: ResourceApi; date?: Date; text: string; view: ViewApi }) => Content;
  resourceLaneTopContent?: (arg: { resource: ResourceApi; view: ViewApi }) => Content;
  resourceLaneBottomContent?: (arg: { resource: ResourceApi; view: ViewApi }) => Content;
  resourceGroupHeaderContent?: (arg: { fieldValue: string; view: ViewApi }) => Content;
  resourceGroupLaneContent?: (arg: { fieldValue: string; view: ViewApi }) => Content;
  /** Replaces the arrow inside the expand button. */
  resourceExpanderContent?: (arg: { isExpanded: boolean; resource?: ResourceApi; view: ViewApi }) => Content;

  dependencies?: DependencyInput[];
  /** Lets users link timeline bars by dragging from their handles. */
  dependencyCreation?: boolean;
  /** Blocks drags and resizes that would newly violate a link. */
  dependencyConstraint?: boolean;

  /** Names of the parameters sent to URL feeds: `start`, `end`, `timeZone`. */
  startParam?: string;
  endParam?: string;
  timeZoneParam?: string;
  /** Loaded ranges are not loaded again (default true). */
  lazyFetching?: boolean;
  /** Runs after a source's own `success`; a return value replaces the events. */
  eventSourceSuccess?: (data: any, response?: Response) => unknown;
  eventDataTransform?: EventDataTransform;
  events?: EventSourceInput;
  eventSources?: EventSourceInput[];
  defaultAllDay?: boolean;
  defaultTimedEventDuration?: DurationInput;
  defaultAllDayEventDuration?: DurationInput;
  eventColor?: string;
  eventBackgroundColor?: string;
  eventBorderColor?: string;
  eventTextColor?: string;
  /** Same as `eventTextColor`. */
  eventContrastColor?: string;
  /** Overrides each event's `interactive`. */
  eventInteractive?: boolean;
  /** Events without an end report one, from the default durations. */
  forceEventDuration?: boolean;
  eventDisplay?: EventDisplay;
  /** Comma separated fields ("start,-duration,allDay,title") or a comparator. */
  eventOrder?: string | ((a: EventApi, b: EventApi) => number) | (string | ((a: EventApi, b: EventApi) => number))[];
  eventTimeFormat?: DateFormat;
  displayEventTime?: boolean;
  displayEventEnd?: boolean;

  /** Details dialog opened by clicking an event (default true). A function replaces it with the host's own. */
  eventDialog?: boolean | ((arg: EventDialogArg) => void);
  /** Replaces what is under the dialog's title. Return nothing to keep the default details. */
  eventDialogContent?: (arg: EventDialogContentArg) => Content;
  /** Before the dialog leaves the page; `el` holds what `eventDialogContent` returned. */
  eventDialogWillUnmount?: (arg: EventDialogContentArg & { el: HTMLElement }) => void;
  eventContent?: (arg: EventArg) => Content;
  dayCellContent?: (arg: DayCellArg) => Content;
  dayHeaderContent?: (arg: { date: Date; text: string; view: ViewApi }) => Content;
  moreLinkContent?: (arg: { num: number; text: string; view: ViewApi; resource?: ResourceApi }) => Content;
  /** Shown by list views without events. */
  noEventsContent?: (arg: { view: ViewApi }) => Content;
}
