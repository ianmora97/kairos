// @vitest-environment happy-dom
// The ready-made MUI component and the shadcn files, mounted with the real libraries.
import { createTheme, ThemeProvider } from '@mui/material/styles';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { EventCalendar } from '../registry/shadcn/event-calendar';
import type Kairos from '../src/index';
import { KairosMuiCalendar } from '../src/wrappers/mui';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const h = React.createElement;
const base = { timeZone: 'UTC', initialDate: '2026-03-15', now: '2026-03-10T12:00' };
const events = [{ id: 'm', title: 'Review', start: '2026-03-11T10:00', url: 'javascript:alert(1)', extendedProps: { description: 'Quarterly' } }];
const wait = () => React.act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find((n) => (n.getAttribute('aria-label') ?? n.textContent) === name)!;
const click = async (node: Element) => {
  await React.act(async () => (node as HTMLElement).click());
  await wait();
};
const title = () => document.querySelector('h2')!.textContent;

afterEach(() => document.body.replaceChildren());

describe.each([
  ['mui', KairosMuiCalendar],
  ['shadcn', EventCalendar],
])('%s calendar', (_, Calendar: React.ElementType) => {
  async function mount(props: Record<string, unknown> = {}) {
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    const ref = React.createRef<Kairos>();
    await React.act(async () => root.render(h(Calendar, { ...base, events, ref, ...props })));
    await wait();
    return { root, ref };
  }

  it('drives the calendar from its own toolbar', async () => {
    const { root, ref } = await mount();
    expect(document.querySelector('.kairos-toolbar')).toBeNull();
    expect(title()).toBe('March 2026');
    // The third default button reads as in the core toolbar.
    expect(button('List')).toBeDefined();
    await click(button('Next'));
    expect(title()).toBe('April 2026');
    await click(button('Week'));
    expect(ref.current!.view.type).toBe('timeGridWeek');
    await React.act(async () => root.unmount());
  });

  it('shows events in its own dialog, without unsafe links', async () => {
    const { root } = await mount();
    await click(document.querySelector('.kairos-event')!);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Review');
    expect(dialog.textContent).toContain('Quarterly');
    expect(dialog.textContent).toContain('2026');
    expect(dialog.querySelector('a')).toBeNull();
    expect(document.querySelector('dialog.kairos-dialog')).toBeNull();
    await click(button('Close'));
    await React.act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await React.act(async () => root.unmount());
  });

  it('takes the host content and closes from it', async () => {
    const { root } = await mount({
      eventDialogContent: ({ event, close }: any) => h('button', { onClick: close }, `Done with ${event.title}`),
    });
    await click(document.querySelector('.kairos-event')!);
    await click(button('Done with Review'));
    await React.act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await React.act(async () => root.unmount());
  });

  it('turns right to left with the language option', async () => {
    const { root } = await mount({ direction: 'rtl' });
    expect(document.querySelector('[dir="rtl"] h2')).not.toBeNull();
    await React.act(async () => root.unmount());
  });
});

describe('mui theme', () => {
  it.each([false, true])('gives the calendar its palette (CSS variables: %s)', async (cssVariables) => {
    const theme = createTheme({ cssVariables, palette: { primary: { main: '#123456' } } });
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    await React.act(async () => root.render(h(ThemeProvider, { theme }, h(KairosMuiCalendar, base))));
    const css = [...document.querySelectorAll('style')].map((n) => n.textContent).join('');
    expect(css).toMatch(cssVariables ? /--kairos-primary:\s*var\(--mui-palette-primary-main/ : /--kairos-primary:\s*#123456/);
    await React.act(async () => root.unmount());
  });
});
