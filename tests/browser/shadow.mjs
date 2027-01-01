// Real-browser check of a calendar inside a shadow root: `npm run build && npm run test:browser`.
// Needs Microsoft Edge or Chrome (set BROWSER to its path) and Node 22 or later.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const browser = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/microsoft-edge',
  '/usr/bin/google-chrome',
].find((path) => path && existsSync(path));
if (!browser) throw new Error('No browser found; set BROWSER');

const dist = (name) => pathToFileURL(join(import.meta.dirname, '../../dist', name)).href;
const dir = mkdtempSync(join(tmpdir(), 'kairos-shadow-'));
const page = join(dir, 'page.html');
writeFileSync(
  page,
  `<!doctype html><meta charset="utf-8"><body style="margin:0">
<div id="host"></div><p id="outside" style="height:40px">outside</p>
<script src="${dist('kairos.js')}"></script>
<script>
  const root = document.getElementById('host').attachShadow({ mode: 'open' });
  root.innerHTML = '<link rel="stylesheet" href="${dist('kairos.css')}"><div id="chip" style="width:80px;height:24px">Chip</div><div id="cal" style="width:1000px"></div>';
  window.log = [];
  const note = (name) => (arg) => log.push([name, arg?.event?.startStr ?? arg?.dateStr ?? arg?.startStr ?? '']);
  root.querySelector('link').onload = () => {
    window.cal = new Kairos(root.getElementById('cal'), {
      initialView: 'timeGridWeek', initialDate: '2026-03-18', timeZone: 'UTC', height: 620, scrollTime: '08:00',
      editable: true, selectable: true, droppable: true, dragRevertDuration: 0,
      events: [{ id: 'm', title: 'Meeting', start: '2026-03-18T10:00', end: '2026-03-18T11:00' }],
      dateClick: note('dateClick'), select: note('select'), unselect: note('unselect'),
      eventDrop: note('eventDrop'), eventResize: note('eventResize'), eventReceive: note('eventReceive'),
    });
    cal.render();
    Kairos.Draggable(root.getElementById('chip'), { eventData: { title: 'Chip' } });
    window.ready = true;
  };
</script>`,
);

const edge = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', '--window-size=1100,800', 'about:blank']);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failed = 0;
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try {
      port = readFileSync(join(dir, 'profile', 'DevToolsActivePort'), 'utf8').split('\n')[0];
    } catch {}
  }
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  const pending = new Map();
  const errors = [];
  let id = 0;
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)(message);
    else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description);
    else if (message.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(message.params.type))
      errors.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
    return result.result.value;
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: pathToFileURL(page).href });
  for (let i = 0; i < 50 && !(await js('!!window.ready')); i++) await sleep(100);

  const check = (name, ok, extra = '') => {
    if (!ok) failed++;
    console.log(ok ? 'PASS' : 'FAIL', name, extra);
  };
  const $ = (selector) => `document.getElementById('host').shadowRoot.querySelector(${JSON.stringify(selector)})`;
  const box = (selector) => js(`(() => { const r = ${$(selector)}.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const center = async (selector) => {
    const r = await box(selector);
    return [r.x + r.w / 2, r.y + r.h / 2];
  };
  const mouse = (type, [x, y], buttons) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  const drag = async (from, to) => {
    await mouse('mouseMoved', from, 0);
    await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], 1);
    await mouse('mouseMoved', to, 1);
    await mouse('mouseReleased', to, 0);
    await sleep(50);
  };
  const click = async (at) => {
    await mouse('mousePressed', at, 1);
    await mouse('mouseReleased', at, 0);
    await sleep(50);
  };
  const CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowRight: 39, m: 77 };
  const key = async (name) => {
    const text = name === 'Enter' ? '\r' : name.length === 1 ? name : undefined;
    const init = { key: name, windowsVirtualKeyCode: CODES[name] };
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text, ...init });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...init });
    await sleep(50);
  };
  const last = () => js('JSON.stringify(window.log.at(-1) ?? null)');
  const count = (selector) => js(`document.getElementById('host').shadowRoot.querySelectorAll(${JSON.stringify(selector)}).length`);
  const event = '.kairos-timed-event';
  const slot = (await box('.kairos-slot')).h * 2; // one hour
  const column = (await box('.kairos-column')).w;

  check('stylesheet applies inside the shadow root', await js(`getComputedStyle(${$('.kairos-event')}).position === 'absolute'`));

  let [x, y] = await center(event);
  await drag([x, y - 10], [x + column, y - 10 + slot]);
  check('drag moves an event', (await last()) === '["eventDrop","2026-03-19T11:00:00Z"]', await last());

  let r = await box('.kairos-timed-event .kairos-resizer-end');
  await drag([r.x + r.w / 2, r.y + r.h / 2], [r.x + r.w / 2, r.y + r.h / 2 + slot]);
  check('resize', (await js('cal.getEventById("m").endStr')) === '2026-03-19T13:00:00Z', await js('cal.getEventById("m").endStr'));

  [x, y] = await center(event);
  await drag([x - 3 * column, y], [x - 3 * column, y + slot]);
  check('selection', (await count('.kairos-highlight')) > 0);
  await click(await center('.kairos-title'));
  await click([5, 5 + (await box('#chip')).y]);
  check('a click on the host page outside the calendar unselects', (await count('.kairos-highlight')) === 0, await last());
  await drag([x - 3 * column, y], [x - 3 * column, y + slot]);
  await js(`window.log.length = 0`);
  await click(await center('.kairos-title'));
  check('a click inside the calendar outside the grid follows unselectAuto as in the page', (await count('.kairos-highlight')) > 0);
  await js('cal.unselect()');

  // Keyboard: the roving cell, moving an event, and focus kept across redraws.
  await js(`${$('[data-kairos-cell][tabindex="0"]')}.focus()`);
  const focused = () => js(`document.getElementById('host').shadowRoot.activeElement?.dataset.kairosKey ?? ''`);
  const start = await focused();
  await key('ArrowRight');
  check('arrows move the cell cursor', (await focused()) !== start && (await focused()) !== '', await focused());
  await js(`${$(event)}.focus()`);
  const before = await js('cal.getEventById("m").startStr');
  await key('m');
  await key('ArrowDown');
  await key('Enter');
  const after = await js('cal.getEventById("m").startStr');
  check('keyboard move', after !== before && (await last()).startsWith('["eventDrop"'), `${before} -> ${after}`);
  check('focus stays on the moved event', (await focused()).startsWith('e:'), await focused());
  await js('cal.updateSize()');
  check('focus survives a redraw', (await focused()).startsWith('e:'), await focused());

  await key('Enter');
  check('Enter opens the dialog', (await count('dialog[open]')) === 1);
  await key('Escape');
  check('Escape closes it and returns focus', (await count('dialog')) === 0 && (await focused()).startsWith('e:'), await focused());

  await js(`cal.changeView('dayGridMonth'); cal.setOption('dayMaxEvents', 1); cal.addEvent({ title: 'a', start: '2026-03-18' }); cal.addEvent({ title: 'b', start: '2026-03-18' })`);
  await click(await center('.kairos-more'));
  await click(await center('.kairos-popover-header'));
  check('a popover stays open for clicks inside it', (await count('.kairos-popover')) === 1);
  await click(await center('.kairos-title'));
  check('and closes for a click outside it', (await count('.kairos-popover')) === 0);
  await click(await center('.kairos-more'));
  await key('Escape');
  check('and with Escape', (await count('.kairos-popover')) === 0);

  const chip = await center('#chip');
  const cell = await center('[data-date="2026-03-10"]');
  await mouse('mousePressed', chip, 1);
  await mouse('mouseMoved', cell, 1);
  check('the dragged copy stays in the shadow root', (await count('.kairos-drag-ghost')) === 1);
  await mouse('mouseReleased', cell, 0);
  await sleep(50);
  check('external element dropped', (await js('cal.getEvents().some((e) => e.title === "Chip" && e.startStr === "2026-03-10")')) === true);

  await js(`cal.changeView('timelineDay', '2026-03-10'); cal.setOption('dependencyCreation', true); cal.removeAllEvents();
    cal.addEvent({ id: 'one', title: 'One', start: '2026-03-10T09:00', end: '2026-03-10T10:00' }); cal.addEvent({ id: 'two', title: 'Two', start: '2026-03-10T11:00', end: '2026-03-10T12:00' })`);
  const two = (await js(`[...document.getElementById('host').shadowRoot.querySelectorAll('.kairos-bar-event')].map((n) => { const r = n.getBoundingClientRect(); return [r.x + r.width / 4, r.y + r.height / 2]; })`))[1];
  const h = await center('.kairos-link-handle-end');
  // The handle shows while its bar is hovered.
  await mouse('mouseMoved', [h[0] - 20, h[1]], 0);
  await drag(await center('.kairos-link-handle-end'), two);
  check('a dependency is linked by dragging', (await js('cal.getDependencies().length')) === 1);

  check('no console errors or warnings', errors.length === 0, errors.join(' | '));
  socket.close();
} finally {
  edge.kill();
  await sleep(500);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {}
}
process.exit(failed ? 1 : 0);
