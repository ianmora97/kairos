'use client';

import '@ianmora97/kairos/kairos.css';
import '@ianmora97/kairos/themes/shadcn.css';
import type Kairos from '@ianmora97/kairos';
import type { EventDialogArg } from '@ianmora97/kairos';
import { KairosCalendar, useCalendarController, type KairosCalendarProps } from '@ianmora97/kairos/react';
import * as React from 'react';
import { EventCalendarDialog, type ShownEvent } from './event-calendar-dialog';
import { EventCalendarToolbar } from './event-calendar-toolbar';

export type EventCalendarProps = Omit<KairosCalendarProps, 'headerToolbar' | 'footerToolbar' | 'controller'> & {
  /** The views of the toolbar; the first is the initial one. */
  availableViews?: string[];
};

/** `ref` is the Kairos instance. */
export const EventCalendar = React.forwardRef<Kairos, EventCalendarProps>(function EventCalendar(props, ref) {
  const {
    availableViews = ['dayGridMonth', 'timeGridWeek', 'listWeek'],
    className,
    style,
    eventDialog = true,
    eventDialogContent,
    ...options
  } = props;
  const controller = useCalendarController();
  const calendar = React.useRef<Kairos>(null);
  React.useImperativeHandle(ref, () => calendar.current!);

  const [shown, setShown] = React.useState<ShownEvent | null>(null);
  // A stable identity: a new `eventDialog` would redraw the calendar.
  const [show] = React.useState(() => (arg: EventDialogArg) => {
    const details = calendar.current?.getEventDetails(arg.event);
    if (details) setShown({ arg, details, open: true });
  });

  // The core takes its direction from the option or the language; the toolbar follows it.
  const root = React.useRef<HTMLDivElement>(null);
  const [dir, setDir] = React.useState<string>();
  React.useEffect(() => setDir(root.current?.querySelector('.kairos')?.getAttribute('dir') ?? undefined));

  return (
    <div ref={root} dir={dir} style={style} className={`bg-background overflow-clip rounded-lg border ${className ?? ''}`}>
      <EventCalendarToolbar controller={controller} availableViews={availableViews} className="border-b" />
      <KairosCalendar
        initialView={availableViews[0]}
        borderless
        {...options}
        ref={calendar}
        controller={controller}
        headerToolbar={false}
        eventDialog={eventDialog === true ? show : eventDialog}
      />
      <EventCalendarDialog
        shown={shown}
        dir={dir}
        content={eventDialogContent}
        onClose={() => setShown((now) => now && { ...now, open: false })}
      />
    </div>
  );
});
