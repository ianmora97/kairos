// @vitest-environment happy-dom
// The script-tag build: one classic script that holds the core.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('dist/kairos-element.js defines <kairos-calendar> on its own', () => {
  document.body.innerHTML = '<kairos-calendar initial-date="2026-03-15" events=\'[{"title":"Review","start":"2026-03-11"}]\'></kairos-calendar>';
  new Function(readFileSync('dist/kairos-element.js', 'utf8'))();
  expect(document.querySelector('.kairos-event-title')?.textContent).toBe('Review');
});
