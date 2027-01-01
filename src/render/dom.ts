import type { Content } from '../types';

type Attrs = Record<string, string | number | boolean | null | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of children) if (child) node.append(child);
  return node;
}

/** Fills `node` with a hook result; `{ html }` is the only path to innerHTML. */
export function setContent(node: Element, content: Content, fallback: () => (Node | string)[] | string): void {
  if (content === null || content === undefined) {
    const value = fallback();
    node.append(...(typeof value === 'string' ? [value] : value));
  } else if (typeof content === 'string') node.textContent = content;
  else if (content instanceof Node) node.append(content);
  else node.innerHTML = content.html;
}

/** Returns the URL only if it cannot run script when followed. */
export function safeUrl(url: string): string | null {
  if (!url) return null;
  try {
    const { protocol } = new URL(url, 'https://kairos.invalid/');
    return ['http:', 'https:', 'mailto:', 'tel:', 'file:'].includes(protocol) ? url : null;
  } catch {
    return null;
  }
}

/** Where a node lives, its shadow root or the document: ask this for the focused element and for points. */
export const scopeOf = (node: Node) => {
  const root = node.getRootNode() as Document | ShadowRoot;
  return 'elementFromPoint' in root ? root : document;
};

/** The element an event started on; listeners on the document only see the host of a shadow root. */
export const targetOf = (e: Event) => (e.composedPath()[0] ?? e.target) as Element;
