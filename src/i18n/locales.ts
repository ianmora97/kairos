import type { DependencyRejectReason, DependencyType } from '../types';

export interface Strings {
  firstDay: number;
  today: string;
  prev: string;
  next: string;
  prevYear: string;
  nextYear: string;
  day: string;
  week: string;
  month: string;
  year: string;
  more: string; // {n} is replaced by the count
  close: string;
  goTo: string; // label of a nav link; {name} is the day or week
  /** The link of the event dialog. */
  openLink: string;
  weekShort: string;
  weekLong: string;
  allDay: string;
  /** The list button of the default toolbar. */
  listView: string;
  list: string; // {unit} is replaced by day, week, month or year
  noEvents: string;
  resources: string;
  resizeResources: string;
  dependencies: string;
  dependency: string; // {from}, {to} and {type} are replaced
  violated: string;
  linkTypes: Record<DependencyType, string>;
  // Keyboard announcements. {title}, {type}, {from}, {to} and {reason} are replaced.
  moveStart: string;
  resizeStart: string;
  linkStart: string;
  linkType: string;
  linked: string;
  linkDenied: string;
  linkReasons: Record<DependencyRejectReason, string>;
  saved: string;
  cancelled: string;
  notAllowed: string;
  readOnly: string;
  selected: string;
  direction?: 'rtl';
}

export type StringOverrides = Partial<Omit<Strings, 'linkTypes' | 'linkReasons'>> & {
  linkTypes?: Partial<Strings['linkTypes']>;
  linkReasons?: Partial<Strings['linkReasons']>;
};

const en: Strings = {
  firstDay: 0,
  today: 'Today',
  prev: 'Previous',
  next: 'Next',
  prevYear: 'Previous year',
  nextYear: 'Next year',
  day: 'Day',
  week: 'Week',
  month: 'Month',
  year: 'Year',
  more: '+{n} more',
  close: 'Close',
  goTo: 'Go to {name}',
  openLink: 'Open link',
  weekShort: 'W',
  weekLong: 'Week',
  allDay: 'all-day',
  listView: 'List',
  list: '{unit} list',
  noEvents: 'No events to display',
  resources: 'Resources',
  resizeResources: 'Resize resource area',
  dependencies: 'Dependencies',
  dependency: '{from} blocks {to} ({type})',
  violated: 'violated',
  linkTypes: {
    'finish-to-start': 'finish to start',
    'start-to-start': 'start to start',
    'finish-to-finish': 'finish to finish',
    'start-to-finish': 'start to finish',
  },
  moveStart: 'Moving {title}. Arrow keys move, Enter saves, Escape cancels.',
  resizeStart: 'Resizing {title}. Arrow keys resize, Enter saves, Escape cancels.',
  linkStart: 'Linking from {title}. Focus another event and press Enter. Keys 1 to 4 change the type, Escape cancels.',
  linkType: 'Link type: {type}',
  linked: '{from} now blocks {to}',
  linkDenied: 'Link rejected: {reason}',
  linkReasons: {
    invalid: 'the events cannot be linked',
    self: 'an event cannot block itself',
    duplicate: 'they are already linked',
    'unknown-event': 'the event was not found',
    cycle: 'it would create a cycle',
  },
  saved: 'Saved:',
  cancelled: 'Cancelled',
  notAllowed: 'Not allowed:',
  readOnly: 'This event cannot be changed',
  selected: 'Selected:',
};

const es: Strings = {
  firstDay: 1,
  today: 'Hoy',
  prev: 'Anterior',
  next: 'Siguiente',
  prevYear: 'Año anterior',
  nextYear: 'Año siguiente',
  day: 'Día',
  week: 'Semana',
  month: 'Mes',
  year: 'Año',
  more: '+{n} más',
  close: 'Cerrar',
  goTo: 'Ir a {name}',
  openLink: 'Abrir enlace',
  weekShort: 'S',
  weekLong: 'Semana',
  allDay: 'todo el día',
  listView: 'Lista',
  list: 'Lista ({unit})',
  noEvents: 'No hay eventos',
  resources: 'Recursos',
  resizeResources: 'Cambiar el ancho de los recursos',
  dependencies: 'Dependencias',
  dependency: '{from} bloquea a {to} ({type})',
  violated: 'incumplida',
  linkTypes: {
    'finish-to-start': 'fin a inicio',
    'start-to-start': 'inicio a inicio',
    'finish-to-finish': 'fin a fin',
    'start-to-finish': 'inicio a fin',
  },
  moveStart: 'Moviendo {title}. Las flechas mueven, Intro guarda y Escape cancela.',
  resizeStart: 'Cambiando la duración de {title}. Las flechas ajustan, Intro guarda y Escape cancela.',
  linkStart: 'Enlazando desde {title}. Enfoque otro evento y pulse Intro. Las teclas 1 a 4 cambian el tipo y Escape cancela.',
  linkType: 'Tipo de enlace: {type}',
  linked: '{from} ahora bloquea a {to}',
  linkDenied: 'Enlace rechazado: {reason}',
  linkReasons: {
    invalid: 'los eventos no se pueden enlazar',
    self: 'un evento no puede bloquearse a sí mismo',
    duplicate: 'ya están enlazados',
    'unknown-event': 'no se encontró el evento',
    cycle: 'crearía un ciclo',
  },
  saved: 'Guardado:',
  cancelled: 'Cancelado',
  notAllowed: 'No permitido:',
  readOnly: 'Este evento no se puede cambiar',
  selected: 'Seleccionado:',
};

/** What a file in `dist/locales` holds: a lowercase language code and its strings. */
export type Locale = StringOverrides & { code: string };

const registry = new Map<string, Locale>();

export function addLocale(locale: Locale): void {
  registry.set(locale.code.toLowerCase(), locale);
}

const merge = (base: Strings, over: StringOverrides): Strings => ({
  ...base,
  ...over,
  linkTypes: { ...base.linkTypes, ...over.linkTypes },
  linkReasons: { ...base.linkReasons, ...over.linkReasons },
});

export function stringsFor(locale: string, overrides?: StringOverrides): Strings {
  const code = locale.toLowerCase();
  const language = code.split('-')[0];
  // Locale files loaded as scripts leave themselves here, before or after the core.
  const scripts = (globalThis as { KairosLocales?: Record<string, Locale> }).KairosLocales;
  const find = (key: string) => registry.get(key) ?? scripts?.[key];
  const found = find(code) ?? find(language);
  let base = language === 'es' ? es : en;
  if (found) base = merge(base, found);
  return overrides ? merge(base, overrides) : base;
}
