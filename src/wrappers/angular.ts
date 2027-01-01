import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ContentChild,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  type EmbeddedViewRef,
  type OnChanges,
  type OnDestroy,
} from '@angular/core';
import type Kairos from '@ianmora97/kairos';
import type { Callbacks, Options } from '@ianmora97/kairos';
import { CALLBACKS, createBinding, createSlots, type Slot } from './shared';

type Arg<K extends keyof Callbacks> = Parameters<Callbacks[K]>[0];

/**
 * `[options]` are the calendar options (give a new object to change them), callbacks are outputs, and
 * `<ng-template #eventContent let-arg>` and its siblings draw content. `getApi()` is the instance.
 */
@Component({
  selector: 'kairos-calendar',
  standalone: true,
  template: '<div #host></div><ng-container #outlet></ng-container>',
  styles: ':host { display: block; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class KairosCalendarComponent implements OnChanges, OnDestroy {
  @Input() options: Options = {};

  @ViewChild('host', { static: true }) private host!: ElementRef<HTMLElement>;
  @ViewChild('outlet', { static: true, read: ViewContainerRef }) private outlet!: ViewContainerRef;

  @ContentChild('eventContent') eventContent?: TemplateRef<unknown>;
  @ContentChild('dayCellContent') dayCellContent?: TemplateRef<unknown>;
  @ContentChild('dayHeaderContent') dayHeaderContent?: TemplateRef<unknown>;
  @ContentChild('slotLabelContent') slotLabelContent?: TemplateRef<unknown>;
  @ContentChild('resourceLabelContent') resourceLabelContent?: TemplateRef<unknown>;
  @ContentChild('moreLinkContent') moreLinkContent?: TemplateRef<unknown>;
  @ContentChild('noEventsContent') noEventsContent?: TemplateRef<unknown>;
  @ContentChild('eventDialogContent') eventDialogContent?: TemplateRef<unknown>;
  @ContentChild('resourceColumnHeaderContent') resourceColumnHeaderContent?: TemplateRef<unknown>;
  @ContentChild('resourceDayHeaderContent') resourceDayHeaderContent?: TemplateRef<unknown>;
  @ContentChild('resourceLaneTopContent') resourceLaneTopContent?: TemplateRef<unknown>;
  @ContentChild('resourceLaneBottomContent') resourceLaneBottomContent?: TemplateRef<unknown>;
  @ContentChild('resourceGroupHeaderContent') resourceGroupHeaderContent?: TemplateRef<unknown>;
  @ContentChild('resourceGroupLaneContent') resourceGroupLaneContent?: TemplateRef<unknown>;
  @ContentChild('resourceExpanderContent') resourceExpanderContent?: TemplateRef<unknown>;
  @ContentChild('slotLaneContent') slotLaneContent?: TemplateRef<unknown>;
  @ContentChild('allDayContent') allDayContent?: TemplateRef<unknown>;
  @ContentChild('nowIndicatorContent') nowIndicatorContent?: TemplateRef<unknown>;
  @ContentChild('popoverCloseContent') popoverCloseContent?: TemplateRef<unknown>;
  @ContentChild('slotHeaderContent') slotHeaderContent?: TemplateRef<unknown>;
  @ContentChild('listDayHeaderContent') listDayHeaderContent?: TemplateRef<unknown>;
  @ContentChild('allDayHeaderContent') allDayHeaderContent?: TemplateRef<unknown>;
  @ContentChild('dayCellTopContent') dayCellTopContent?: TemplateRef<unknown>;
  @ContentChild('backgroundEventContent') backgroundEventContent?: TemplateRef<unknown>;
  @ContentChild('rowEventBeforeContent') rowEventBeforeContent?: TemplateRef<unknown>;
  @ContentChild('rowEventAfterContent') rowEventAfterContent?: TemplateRef<unknown>;
  @ContentChild('nowIndicatorLineContent') nowIndicatorLineContent?: TemplateRef<unknown>;
  @ContentChild('nowIndicatorHeaderContent') nowIndicatorHeaderContent?: TemplateRef<unknown>;
  @ContentChild('weekNumberContent') weekNumberContent?: TemplateRef<unknown>;
  @ContentChild('weekNumberHeaderContent') weekNumberHeaderContent?: TemplateRef<unknown>;
  @ContentChild('inlineWeekNumberContent') inlineWeekNumberContent?: TemplateRef<unknown>;
  @ContentChild('resourceCellContent') resourceCellContent?: TemplateRef<unknown>;
  @ContentChild('buttonIconContent') buttonIconContent?: TemplateRef<unknown>;
  @ContentChild('toolbarElementContent') toolbarElementContent?: TemplateRef<unknown>;

  @Output() dateClick = new EventEmitter<Arg<'dateClick'>>();
  @Output() select = new EventEmitter<Arg<'select'>>();
  @Output() unselect = new EventEmitter<Arg<'unselect'>>();
  @Output() eventDragStart = new EventEmitter<Arg<'eventDragStart'>>();
  @Output() eventDragStop = new EventEmitter<Arg<'eventDragStop'>>();
  @Output() eventDrop = new EventEmitter<Arg<'eventDrop'>>();
  @Output() eventResizeStart = new EventEmitter<Arg<'eventResizeStart'>>();
  @Output() eventResizeStop = new EventEmitter<Arg<'eventResizeStop'>>();
  @Output() eventResize = new EventEmitter<Arg<'eventResize'>>();
  @Output() drop = new EventEmitter<Arg<'drop'>>();
  @Output() eventReceive = new EventEmitter<Arg<'eventReceive'>>();
  @Output() eventLeave = new EventEmitter<Arg<'eventLeave'>>();
  @Output() eventClick = new EventEmitter<Arg<'eventClick'>>();
  @Output() eventMouseEnter = new EventEmitter<Arg<'eventMouseEnter'>>();
  @Output() eventMouseLeave = new EventEmitter<Arg<'eventMouseLeave'>>();
  @Output() eventAdd = new EventEmitter<Arg<'eventAdd'>>();
  @Output() eventChange = new EventEmitter<Arg<'eventChange'>>();
  @Output() eventRemove = new EventEmitter<Arg<'eventRemove'>>();
  @Output() datesSet = new EventEmitter<Arg<'datesSet'>>();
  @Output() viewDidMount = new EventEmitter<Arg<'viewDidMount'>>();
  @Output() viewWillUnmount = new EventEmitter<Arg<'viewWillUnmount'>>();
  @Output() loading = new EventEmitter<Arg<'loading'>>();
  @Output() eventsSet = new EventEmitter<Arg<'eventsSet'>>();
  @Output() eventSourceFailure = new EventEmitter<Arg<'eventSourceFailure'>>();
  @Output() dependencyAdd = new EventEmitter<Arg<'dependencyAdd'>>();
  @Output() dependencyRemove = new EventEmitter<Arg<'dependencyRemove'>>();
  @Output() dependencyReject = new EventEmitter<Arg<'dependencyReject'>>();
  @Output() dependencyClick = new EventEmitter<Arg<'dependencyClick'>>();
  @Output() moreLinkClick = new EventEmitter<Arg<'moreLinkClick'>>();
  @Output() resourceAdd = new EventEmitter<Arg<'resourceAdd'>>();
  @Output() resourceChange = new EventEmitter<Arg<'resourceChange'>>();
  @Output() resourceRemove = new EventEmitter<Arg<'resourceRemove'>>();
  @Output() resourcesSet = new EventEmitter<Arg<'resourcesSet'>>();

  private views = new Map<Slot, EmbeddedViewRef<unknown>>();
  private slots = createSlots(
    (slot) => {
      const view = this.outlet.createEmbeddedView(this[slot.hook]!, { $implicit: slot.arg });
      view.detectChanges();
      slot.node.append(...view.rootNodes);
      this.views.set(slot, view);
    },
    (slot) => {
      this.views.get(slot)?.destroy();
      this.views.delete(slot);
    },
  );
  private binding = createBinding({ has: (hook) => !!this[hook], content: (hook, arg) => this.slots.add(hook, arg) });

  constructor() {
    // Browser only, after inputs and templates are there: safe under server rendering.
    afterNextRender(() => {
      this.slots.watch(this.host.nativeElement);
      const calendar = this.binding.mount(this.host.nativeElement, this.options);
      for (const name of CALLBACKS) calendar.on(name, (arg: any) => (this[name] as EventEmitter<unknown>).emit(arg));
      calendar.render();
    });
  }

  getApi(): Kairos | null {
    return this.binding.calendar;
  }

  ngOnChanges(): void {
    this.binding.update(this.options);
  }

  ngOnDestroy(): void {
    this.binding.destroy();
    this.slots.dispose();
  }
}
