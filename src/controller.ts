// A headless handle on a calendar, for toolbars and other UI outside it.
import type { Kairos } from './kairos';
import type { ButtonState, DateInput, DurationInput, ViewApi } from './types';

export class CalendarController {
  #calendar: Kairos | null = null;
  #listeners = new Set<() => void>();

  /** Called by the calendar given this controller as its `controller` option. */
  attach(calendar: Kairos | null): void {
    this.#calendar = calendar;
    this.notify();
  }

  notify(): void {
    for (const listener of this.#listeners) listener();
  }

  /** Runs after every redraw; returns what unsubscribes. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  /** Undefined until the calendar has rendered. */
  get view(): ViewApi | undefined {
    return this.#calendar?.view;
  }

  getDate(): Date | undefined {
    return this.#calendar?.getDate();
  }

  getButtonState(): Record<string, ButtonState> {
    return this.#calendar?.getButtonState() ?? {};
  }

  today(): void {
    this.#calendar?.today();
  }

  prev(): void {
    this.#calendar?.prev();
  }

  next(): void {
    this.#calendar?.next();
  }

  prevYear(): void {
    this.#calendar?.prevYear();
  }

  nextYear(): void {
    this.#calendar?.nextYear();
  }

  gotoDate(date: DateInput): void {
    this.#calendar?.gotoDate(date);
  }

  incrementDate(duration: DurationInput): void {
    this.#calendar?.incrementDate(duration);
  }

  changeView(type: string, dateOrRange?: DateInput | { start: DateInput; end: DateInput }): void {
    this.#calendar?.changeView(type, dateOrRange);
  }
}
