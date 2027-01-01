import type { ButtonInfo, ButtonOptions, Content, Options, ToolbarInput } from '../types';
import { el, setContent } from './dom';
import { addClasses, classes, hook } from './hooks';
import { toClassNames } from '../events/parse';

export interface ButtonSpec {
  text: string;
  label: string;
  /** The text is a glyph that CSS draws over. */
  icon?: boolean;
  /** An icon of the host's, before the text (which is then optional). */
  content?: () => Content;
  /** Shows the words beside the chevron that CSS draws. */
  labelled?: boolean;
  /** The button's words, even where only an icon shows. */
  words: string;
  name?: string;
  /** The icon follows the text. */
  after?: boolean;
  isPrimary?: boolean;
  own?: ButtonOptions;
  click: (e: MouseEvent, button: HTMLElement) => void;
}

export interface Toolbar {
  el: HTMLElement;
  titles: HTMLElement[];
  buttons: Map<string, HTMLButtonElement[]>;
  specs: Map<HTMLButtonElement, ButtonSpec>;
  groups: HTMLElement[];
}

/** Classes that follow a button's state, to take off before they are worked out again. */
const added = new WeakMap<Element, string[]>();

function infoOf(node: HTMLButtonElement, spec: ButtonSpec): ButtonInfo {
  const group = node.parentElement!;
  return {
    name: spec.name!,
    text: spec.words,
    isPrimary: !!spec.isPrimary,
    isSelected: node.getAttribute('aria-pressed') === 'true',
    isDisabled: node.disabled,
    isIconOnly: !spec.text,
    buttonGroup: group.children.length > 1 ? { hasSelection: !!group.querySelector(':scope > [aria-pressed]') } : null,
  };
}

/** `buttonClass` and a button's own `class`. */
export function dressToolbar({ specs }: Toolbar, options: Options): void {
  for (const [node, spec] of specs) {
    const info = infoOf(node, spec);
    const own = spec.own?.class ?? spec.own?.className;
    const names = [...classes(options, ['button'], '', info), ...toClassNames(typeof own === 'function' ? own(info) : own)];
    node.classList.remove(...(added.get(node) ?? []));
    const fresh = names.filter((name) => !node.classList.contains(name));
    addClasses(node, fresh);
    added.set(node, fresh);
  }
}

/** The class hooks of the toolbar's parts and the buttons' `didMount` and `willUnmount`. */
export function mountToolbar(toolbar: Toolbar, options: Options): void {
  const position = toolbar.el.classList.contains('kairos-toolbar-header') ? 'header' : 'footer';
  hook(options, ['toolbar', `${position}Toolbar`], toolbar.el, {}, false, false);
  [...toolbar.el.children].forEach((section, i) => hook(options, ['toolbarSection'], section, { name: ['start', 'center', 'end'][i] }, false, false));
  for (const title of toolbar.titles) hook(options, ['toolbarTitle'], title, {}, false, false);
  for (const group of toolbar.groups) hook(options, ['buttonGroup'], group, { hasSelection: !!group.querySelector(':scope > [aria-pressed]') }, false, false);
  for (const [node, spec] of toolbar.specs) {
    const { didMount, willUnmount } = spec.own ?? {};
    if (!didMount && !willUnmount) continue;
    const own = { buttonDidMount: didMount, buttonWillUnmount: willUnmount };
    hook(own, ['button'], node, infoOf(node, spec), false);
  }
}

/** Spaces separate groups and commas join buttons, e.g. "today prev,next". */
export function buildToolbar(
  input: ToolbarInput,
  position: string,
  button: (name: string) => ButtonSpec | null,
  level = 2,
  elements: Record<string, () => HTMLElement> = {},
): Toolbar {
  const titles: HTMLElement[] = [];
  const buttons = new Map<string, HTMLButtonElement[]>();
  const specs = new Map<HTMLButtonElement, ButtonSpec>();
  const groups: HTMLElement[] = [];
  const sections = [input.start ?? input.left, input.center, input.end ?? input.right].map((spec, index) => {
    const section = el('div', { class: `kairos-toolbar-section kairos-toolbar-${['start', 'center', 'end'][index]}` });
    for (const group of (spec ?? '').split(' ').filter(Boolean)) {
      const box = el('div', { class: 'kairos-button-group' });
      groups.push(box);
      for (const name of group.split(',')) {
        if (name === 'title') {
          const title = el(`h${level}` as 'h2', { class: 'kairos-title', 'aria-live': 'polite' });
          titles.push(title);
          box.append(title);
          continue;
        }
        if (elements[name]) {
          box.append(elements[name]());
          continue;
        }
        const def = button(name);
        if (!def) continue;
        const node = el(
          'button',
          { type: 'button', class: `kairos-button kairos-button-${name}${def.icon ? ' kairos-button-icon' : ''}${def.labelled ? ' kairos-button-labelled' : ''}`, 'aria-label': def.label, 'data-kairos-key': `b:${name}` },
        );
        if (def.isPrimary) node.classList.add('kairos-button-primary');
        if (def.text) node.append(def.text);
        if (def.content) {
          const icon = el('span', { class: 'kairos-button-glyph', 'aria-hidden': 'true' });
          setContent(icon, def.content(), () => '');
          node[def.after ? 'append' : 'prepend'](icon);
        }
        specs.set(node, def);
        node.addEventListener('click', (e) => def.click(e, node));
        buttons.set(name, [...(buttons.get(name) ?? []), node]);
        box.append(node);
      }
      section.append(box);
    }
    return section;
  });
  return { el: el('div', { class: `kairos-toolbar kairos-toolbar-${position}` }, ...sections), titles, buttons, specs, groups };
}
