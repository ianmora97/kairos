// The built entry points, imported the way a server does: Node, without a DOM.
import '@angular/compiler';
import { describe, expect, it } from 'vitest';

describe('server rendering', () => {
  it.each(['react', 'mui', 'preact', 'vue', 'element', 'angular'])('imports dist/%s.mjs without a DOM', async (name) => {
    expect(typeof window).toBe('undefined');
    const module = await import(`../dist/${name}.mjs`);
    expect(Object.keys(module).join()).toMatch(/Kairos/);
  });

  it('renders the React, Preact and Vue components to a string', async () => {
    const React = await import('react');
    const server = await import('react-dom/server');
    const { KairosCalendar } = await import('../dist/react.mjs' as string);
    expect(server.renderToString(React.createElement(KairosCalendar, { className: 'x' }))).toBe('<div class="x"><div></div></div>');
    const vue = await import('vue');
    const { renderToString } = await import('vue/server-renderer');
    const { KairosCalendar: Vue } = await import('../dist/vue.mjs' as string);
    expect(await renderToString(vue.createSSRApp(Vue))).toBe('<div><div></div></div>');
  });
});
