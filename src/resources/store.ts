// Holds the resources, loads them from an array, a function or a JSON URL, and wraps them for the API.
import { toInstant, toISO } from '../date/zone';
import type { Range } from '../date/date';
import type { EventApi } from '../events/api';
import { callLoader, clean, request as send, responses, type ParamNames } from '../events/feeds';
import type { FetchInfo, ResourceFeed, ResourceInput, ResourceSourceInput } from '../types';
import { EVENT_SETTINGS, type Resource } from './tree';

export interface ResourceStoreHost {
  zone(): string;
  loading(isLoading: boolean): void;
  changed(): void;
  /** Set when feeds are asked again for each range (`refetchResourcesOnNavigate`). */
  params(): ParamNames | null;
  change(resource: Resource, mutate: () => void): void;
  remove(resource: Resource): void;
  events(resourceId: string): EventApi[];
}

const PROPS = ['title', 'parentId', 'color', 'backgroundColor', 'borderColor', 'textColor', 'businessHours', ...EVENT_SETTINGS] as const;
const KNOWN = new Set<string>(['id', 'children', 'extendedProps', ...PROPS]);

let ids = 0;

export class ResourceStore {
  list: Resource[] = [];
  /** Set when the resources change, for `resourcesSet`. */
  touched = false;
  /** The range of the last load, when feeds are asked per range. */
  #key = '';
  #source: ResourceSourceInput | undefined;
  #loaded = true;
  #request = 0;

  constructor(readonly host: ResourceStoreHost) {}

  set(source: ResourceSourceInput | undefined): void {
    this.#source = source;
    this.#request++;
    this.touched = Array.isArray(source) || this.list.length > 0;
    this.list = [];
    this.#loaded = true;
    if (Array.isArray(source)) for (const input of source) this.add(input);
    else if (source) this.#loaded = false;
  }

  add(input: ResourceInput, parentId = ''): Resource | null {
    if (typeof input !== 'object' || input === null) {
      console.warn('Kairos: a resource that is not an object was skipped', input);
      return null;
    }
    const id = input.id == null || input.id === '' ? `kairos-resource-${++ids}` : String(input.id);
    if (this.list.some((r) => r.id === id)) {
      console.warn(`Kairos: duplicate resource id "${id}" was skipped`);
      return null;
    }
    const resource: Resource = {
      id,
      title: input.title == null ? '' : String(input.title),
      parentId: input.parentId != null ? String(input.parentId) : parentId,
      color: input.color,
      backgroundColor: input.backgroundColor,
      borderColor: input.borderColor,
      textColor: input.textColor,
      businessHours: input.businessHours,
      ...Object.fromEntries(EVENT_SETTINGS.filter((key) => input[key] !== undefined).map((key) => [key, input[key]])),
      extendedProps: { ...Object.fromEntries(Object.entries(input).filter(([k]) => !KNOWN.has(k))), ...input.extendedProps },
    };
    this.list.push(resource);
    this.touched = true;
    for (const child of input.children ?? []) this.add(child, id);
    return resource;
  }

  /** Removes a resource and its descendants. Returns how to put them back. */
  remove(resource: Resource): () => void {
    const ids = new Set([resource.id]);
    for (let size = 0; size !== ids.size; ) {
      size = ids.size;
      for (const r of this.list) if (ids.has(r.parentId)) ids.add(r.id);
    }
    const removed = this.list.filter((r) => ids.has(r.id));
    const at = this.list.indexOf(removed[0]);
    this.list = this.list.filter((r) => !ids.has(r.id));
    this.touched = true;
    return () => {
      const next = [...this.list];
      next.splice(at, 0, ...removed.filter((r) => !next.some((other) => other.id === r.id)));
      this.list = next;
      this.touched = true;
    };
  }

  invalidate(): void {
    this.#request++;
    if (this.#source && !Array.isArray(this.#source)) this.#loaded = false;
  }

  /** Loads a function or URL source once (or once per range), until invalidated. The old list stays meanwhile. */
  fetch(range: Range): void {
    const source = this.#source;
    if (!source || Array.isArray(source)) return;
    const names = this.host.params();
    const key = names ? `${this.host.zone()} ${+range.start} ${+range.end}` : '';
    if (this.#loaded && key === this.#key) return;
    this.#loaded = true;
    this.#key = key;
    const request = ++this.#request;
    const zone = this.host.zone();
    this.host.loading(true);
    let pending = true;
    const url: ResourceFeed | null =
      typeof source === 'function' ? null : typeof source === 'string' ? { url: source } : source;
    const done = (data: unknown, failed?: { error: unknown }) => {
      this.host.loading(false);
      // A newer request or a new source makes this response stale.
      if (request !== this.#request) return;
      try {
        if (failed) throw failed.error;
        let inputs = data;
        if (url) {
          const response = typeof data === 'object' && data !== null ? responses.get(data) : undefined;
          inputs = url.success?.(data, response) ?? data;
        }
        if (!Array.isArray(inputs)) throw new Error('Kairos: the resources are not a list');
        this.list = [];
        this.touched = true;
        for (const input of inputs) this.add((url ? safe(input) : input) as ResourceInput);
      } catch (error) {
        console.error('Kairos: loading the resources failed', error);
        this.#loaded = false;
        url?.failure?.(error);
        return;
      }
      // A synchronous result is drawn by the render that asked for it.
      if (!pending) this.host.changed();
    };
    const info: FetchInfo = {
      start: toInstant(range.start, zone),
      end: toInstant(range.end, zone),
      startStr: toISO(range.start, zone, false),
      endStr: toISO(range.end, zone, false),
      timeZone: zone,
    };
    const params: Record<string, string> = {};
    if (names) {
      params[names.startParam ?? 'start'] = info.startStr;
      params[names.endParam ?? 'end'] = info.endStr;
      if (zone !== 'local') params[names.timeZoneParam ?? 'timeZone'] = zone;
    }
    const loader = typeof source === 'function' ? source : () => load(url!, params);
    callLoader(loader, info, done, (value, failed) => {
      pending = false;
      done(value, failed);
    });
    // Still unanswered: what comes later asks for a redraw.
    pending = false;
  }
}

async function load(feed: ResourceFeed, params: Record<string, string>): Promise<unknown> {
  const response = await send(feed.url, feed, params);
  const data: unknown = await response.json();
  if (typeof data === 'object' && data !== null) responses.set(data, response);
  return data;
}

/** A JSON feed is untrusted: colors that would make the page request something are dropped. */
function safe(item: ResourceInput): ResourceInput {
  return typeof item === 'object' && item !== null
    ? { ...clean(item as any), children: Array.isArray(item.children) ? item.children.map(safe) : undefined }
    : item;
}

/** A resource object returned by the API and passed to callbacks. */
export class ResourceApi {
  #resource: Resource;
  #store: ResourceStore;

  constructor(resource: Resource, store: ResourceStore) {
    this.#resource = resource;
    this.#store = store;
  }

  get id(): string {
    return this.#resource.id;
  }
  get title(): string {
    return this.#resource.title;
  }
  get extendedProps(): Readonly<Record<string, unknown>> {
    return Object.freeze({ ...this.#resource.extendedProps });
  }
  /** The events assigned to this resource (series, not occurrences). */
  getEvents(): EventApi[] {
    return this.#store.host.events(this.id);
  }
  setProp(name: (typeof PROPS)[number], value: unknown): void {
    if (!PROPS.includes(name)) throw new Error(`Kairos: unknown resource property "${name}"`);
    if (name === 'parentId') {
      const seen = new Set<string>();
      for (let id = String(value ?? ''); id && !seen.has(id); id = this.#store.list.find((r) => r.id === id)?.parentId ?? '') {
        if (id === this.id) throw new Error('Kairos: a resource cannot be inside itself');
        seen.add(id);
      }
    }
    this.#store.host.change(this.#resource, () => {
      const resource = this.#resource as unknown as Record<string, unknown>;
      resource[name] = name === 'title' || name === 'parentId' ? String(value ?? '') : value;
    });
  }
  setExtendedProp(name: string, value: unknown): void {
    this.#store.host.change(this.#resource, () => {
      this.#resource.extendedProps = { ...this.#resource.extendedProps, [name]: value };
    });
  }
  /** Removes the resource and its children. Events keep their resource ids. */
  remove(): void {
    this.#store.host.remove(this.#resource);
  }
  getParent(): ResourceApi | null {
    const parent = this.#store.list.find((r) => r.id === this.#resource.parentId);
    return parent ? new ResourceApi(parent, this.#store) : null;
  }
  getChildren(): ResourceApi[] {
    return this.#store.list.filter((r) => r.parentId === this.id).map((r) => new ResourceApi(r, this.#store));
  }
  toJSON(): Record<string, unknown> {
    return this.toPlainObject();
  }
  toPlainObject({ collapseExtendedProps = false }: { collapseExtendedProps?: boolean } = {}): Record<string, unknown> {
    const { extendedProps, parentId, ...rest } = this.#resource;
    const out: Record<string, unknown> = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    if (parentId) out.parentId = parentId;
    if (collapseExtendedProps) return { ...extendedProps, ...out };
    if (Object.keys(extendedProps).length) out.extendedProps = { ...extendedProps };
    return out;
  }
}
