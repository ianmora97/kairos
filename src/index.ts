// Only a default value export, so the UMD global is the class itself.
export { Kairos as default } from './kairos';
export type * from './types';
export type { Locale, Strings } from './i18n/locales';
export type { DraggableOptions, ThirdPartyDraggableOptions } from './interaction/draggable';
export type { EventApi, SourceApi } from './events/api';
export type { ResourceApi } from './resources/store';
export type { CalendarController } from './controller';
