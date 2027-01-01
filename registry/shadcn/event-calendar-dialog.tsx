'use client';

import type { EventDetails, EventDialogArg } from '@ianmora97/kairos';
import type { KairosCalendarProps } from '@ianmora97/kairos/react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface ShownEvent {
  arg: EventDialogArg;
  details: EventDetails;
  open: boolean;
}

export interface EventCalendarDialogProps {
  shown: ShownEvent | null;
  dir?: string;
  /** Replaces what is under the title. */
  content?: KairosCalendarProps['eventDialogContent'];
  onClose: () => void;
}

export function EventCalendarDialog({ shown, dir, content, onClose }: EventCalendarDialogProps) {
  if (!shown) return null;
  const { arg, details, open } = shown;
  const close = () => {
    onClose();
    // After the dialog has restored focus: the core finds the event again if it was redrawn.
    setTimeout(arg.close);
  };
  const own = content?.({ event: arg.event, view: arg.view, close });
  return (
    <Dialog open={open} onOpenChange={(next: boolean) => !next && close()}>
      <DialogContent dir={dir}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            <span aria-hidden="true" className="bg-primary size-3 flex-none rounded-full" style={{ backgroundColor: details.color }} />
            {details.title}
          </DialogTitle>
          <DialogDescription>{details.when}</DialogDescription>
        </DialogHeader>
        {own ?? (
          <div className="grid gap-2 text-sm">
            {details.allDay && <p className="text-muted-foreground">{details.allDayText}</p>}
            {details.resources.length > 0 && <p className="text-muted-foreground">{details.resources.join(', ')}</p>}
            {details.description && <p className="whitespace-pre-line">{details.description}</p>}
            {details.url && (
              <a className="text-primary underline underline-offset-4" href={details.url}>
                {details.openLinkText}
              </a>
            )}
          </div>
        )}
        <Button type="button" variant="outline" className="justify-self-end" onClick={close}>
          {details.closeText}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
