'use client';

import type { CalendarController } from '@ianmora97/kairos';
import { Button } from '@/components/ui/button';

export interface EventCalendarToolbarProps {
  /** From `useCalendarController()`, and given to the calendar too. */
  controller: CalendarController;
  availableViews: string[];
  className?: string;
}

export function EventCalendarToolbar({ controller, availableViews, className }: EventCalendarToolbarProps) {
  const state = controller.getButtonState();
  const button = (name: 'prev' | 'next' | 'today', content?: string) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={state[name]?.hint}
      disabled={state[name]?.isDisabled}
      onClick={() => controller[name]()}
    >
      {content ?? state[name]?.text}
    </Button>
  );
  return (
    <div className={`flex flex-wrap items-center gap-3 p-3 ${className ?? ''}`}>
      <div className="flex gap-1">
        {button('prev', '\u2039')}
        {button('next', '\u203a')}
      </div>
      {button('today')}
      <h2 aria-live="polite" className="text-foreground grow text-lg font-semibold">
        {controller.view?.title}
      </h2>
      <div className="flex gap-1">
        {availableViews.map((name) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant={state[name]?.isSelected ? 'default' : 'ghost'}
            aria-pressed={!!state[name]?.isSelected}
            onClick={() => controller.changeView(name)}
          >
            {state[name]?.text ?? name}
          </Button>
        ))}
      </div>
    </div>
  );
}
