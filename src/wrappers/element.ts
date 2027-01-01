// <kairos-calendar>: light DOM, so that kairos.css applies.
import type Kairos from '@ianmora97/kairos';
import type { Options } from '@ianmora97/kairos';
import { CALLBACKS, createBinding } from './shared';

const TEXT = ['initial-view', 'initial-date', 'locale', 'time-zone', 'direction', 'first-day', 'height'];
const FLAGS = ['editable', 'selectable', 'droppable', 'weekends', 'week-numbers', 'nav-links', 'day-max-events', 'now-indicator'];
const DATA = ['events', 'resources', 'options'];

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

function fromAttributes(element: Element): Record<string, unknown> {
  const out: Record<string, any> = {};
  for (const name of [...DATA, ...TEXT, ...FLAGS]) {
    const value = element.getAttribute(name);
    if (value === null) continue;
    // `day-max-events` is a flag or a number.
    if (FLAGS.includes(name)) out[camel(name)] = name === 'day-max-events' && /^\d+$/.test(value) ? Number(value) : value !== 'false';
    else if (DATA.includes(name)) {
      // `events` and `resources` may be a URL; anything starting like JSON is JSON.
      let data: any = value;
      if (name === 'options' || /^\s*[[{]/.test(value)) {
        try {
          data = JSON.parse(value);
        } catch {
          console.warn(`Kairos: invalid JSON in "${name}"`);
          continue;
        }
      }
      if (name === 'options') Object.assign(out, data);
      else out[name] = data;
    } else out[camel(name)] = name === 'first-day' || /^\d+$/.test(value) ? Number(value) : value;
  }
  return out;
}

// Importing on a server, without a DOM, must not fail.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/** Callbacks arrive as `kairos:<name>` DOM events, with the argument in `detail`. */
export class KairosCalendarElement extends Base {
  static observedAttributes = [...DATA, ...TEXT, ...FLAGS];

  #options: Options = {};
  #binding = createBinding();

  /** Options that attributes cannot express (functions, objects); these win over attributes. */
  get options(): Options {
    return this.#options;
  }
  set options(options: Options) {
    this.#options = options ?? {};
    this.#binding.update(this.#all());
  }

  /** The Kairos instance while the element is in a document. */
  get calendar(): Kairos | null {
    return this.#binding.calendar;
  }

  connectedCallback(): void {
    // A property set before the element was defined would hide the setter.
    if (Object.prototype.hasOwnProperty.call(this, 'options')) {
      const options = (this as KairosCalendarElement).options;
      delete (this as Partial<KairosCalendarElement>).options;
      this.#options = options;
    }
    if (this.#binding.calendar) return;
    const calendar = this.#binding.mount(this, this.#all());
    for (const name of CALLBACKS) {
      calendar.on(name, (detail: unknown) => this.dispatchEvent(new CustomEvent(`kairos:${name}`, { detail, bubbles: true })));
    }
    calendar.render();
  }

  disconnectedCallback(): void {
    // Moving an element disconnects and reconnects it at once; that keeps the calendar.
    queueMicrotask(() => {
      if (!this.isConnected) this.#binding.destroy();
    });
  }

  attributeChangedCallback(): void {
    this.#binding.update(this.#all());
  }

  #all(): Options {
    return { ...fromAttributes(this), ...this.#options };
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('kairos-calendar')) {
  customElements.define('kairos-calendar', KairosCalendarElement);
}

declare global {
  interface HTMLElementTagNameMap {
    'kairos-calendar': KairosCalendarElement;
  }
}
