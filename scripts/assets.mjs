// The optional files: one per language (dist/locales) and the color themes and adapters (dist/themes).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

/** Kept by terser and the CSS minifier because of the "!". */
export const BANNER = '/*! Kairos | Copyright (c) 2026 Ian Mora | MIT License */';

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

export function buildLocales() {
  mkdirSync('dist/locales', { recursive: true });
  mkdirSync('dist/types', { recursive: true });
  for (const file of readdirSync('src/locales')) {
    const own = json(`src/locales/${file}`);
    const language = own.code.split('-')[0];
    // A regional file starts from its language, so that it works on its own. English is built in.
    const base = own.code !== language && readdirSync('src/locales').includes(`${language}.json`) ? json(`src/locales/${language}.json`) : {};
    const data = JSON.stringify({ ...base, ...own });
    writeFileSync(`dist/locales/${own.code}.js`, `${BANNER}\n(globalThis.KairosLocales||(globalThis.KairosLocales={}))['${own.code}']=${data};\n`);
    writeFileSync(`dist/locales/${own.code}.mjs`, `${BANNER}\nexport default ${data};\n`);
  }
  writeFileSync('dist/types/locale.d.ts', "import type { Locale } from './i18n/locales';\ndeclare const locale: Locale;\nexport default locale;\n");
}

// Each palette is original. Order: primary, on-primary, bg, surface, text, muted, border, now.
const THEMES = {
  harbor: {
    light: ['#0b5c8a', '#ffffff', '#fbfdfe', '#eaf1f5', '#10232e', '#4f6673', '#d3e0e7', '#c2410c'],
    dark: ['#6cc4ee', '#06202f', '#0d1a22', '#15262f', '#e4f0f6', '#94acb9', '#27404d', '#fb923c'],
  },
  orchard: {
    light: ['#2f6b34', '#ffffff', '#fdfdfa', '#eff1e6', '#1d2418', '#5b6550', '#dcdfcd', '#b3261e'],
    dark: ['#9bd17f', '#10240c', '#141811', '#1e2419', '#ecf0e4', '#a5ae99', '#333b2b', '#ff8a7a'],
  },
  iris: {
    light: ['#5b3fb5', '#ffffff', '#fdfcff', '#f1edfa', '#1e1730', '#625a7a', '#ded7ef', '#be185d'],
    dark: ['#b9a4ff', '#1d0f45', '#15121f', '#201b2f', '#ede9f8', '#a59dbd', '#352e4b', '#f472b6'],
  },
  rosewood: {
    light: ['#9d2449', '#ffffff', '#fffcfc', '#f8ecee', '#2a151a', '#745860', '#ecd7dc', '#b45309'],
    dark: ['#ff9db4', '#3f0616', '#1c1214', '#291b1e', '#f6e9ec', '#bb9ca4', '#432c32', '#fbbf24'],
  },
  contrast: {
    light: ['#0031a8', '#ffffff', '#ffffff', '#eeeeee', '#000000', '#2b2b2b', '#5c5c5c', '#a80000'],
    dark: ['#ffd60a', '#000000', '#000000', '#161616', '#ffffff', '#dddddd', '#8f8f8f', '#ff6b6b'],
  },
};
const NAMES = ['primary', 'on-primary', 'bg', 'surface', 'text', 'muted', 'border', 'now'];

// Kairos variables from those of other libraries, which follow their own light and dark switch.
const ADAPTERS = {
  bootstrap: {
    primary: 'var(--bs-primary)', 'on-primary': '#fff', bg: 'var(--bs-body-bg)', surface: 'var(--bs-tertiary-bg)',
    text: 'var(--bs-body-color)', muted: 'var(--bs-secondary-color)', border: 'var(--bs-border-color)', now: 'var(--bs-danger)',
    radius: 'var(--bs-border-radius)', 'card-radius': 'var(--bs-border-radius-lg)',
  },
  mui: {
    primary: 'var(--mui-palette-primary-main)', 'on-primary': 'var(--mui-palette-primary-contrastText)',
    bg: 'var(--mui-palette-background-default)', surface: 'var(--mui-palette-background-paper)',
    text: 'var(--mui-palette-text-primary)', muted: 'var(--mui-palette-text-secondary)', border: 'var(--mui-palette-divider)',
    now: 'var(--mui-palette-error-main)', radius: 'var(--mui-shape-borderRadius)', 'card-radius': 'var(--mui-shape-borderRadius)',
  },
  shadcn: {
    primary: 'var(--primary)', 'on-primary': 'var(--primary-foreground)', bg: 'var(--background)', surface: 'var(--muted)',
    text: 'var(--foreground)', muted: 'var(--muted-foreground)', border: 'var(--border)', now: 'var(--destructive)',
    radius: 'calc(var(--radius) - 2px)', 'card-radius': 'var(--radius)',
  },
};

const DARK = ':is(.kairos-dark, [data-kairos-theme="dark"], .dark)';
const block = (selector, values) => `${selector} {\n${Object.entries(values).map(([k, v]) => `  --kairos-${k}: ${v};`).join('\n')}\n}\n`;
/** The calendar with the class, or inside an element with it. */
const scope = (name) => `.kairos:is(.kairos-theme-${name}, .kairos-theme-${name} *)`;

export function buildThemes() {
  mkdirSync('dist/themes', { recursive: true });
  const named = (colors) => Object.fromEntries(NAMES.map((name, i) => [name, colors[i]]));
  for (const [name, { light, dark }] of Object.entries(THEMES)) {
    const darkSelector = `${scope(name)}:is(${DARK}, ${DARK} *):not([data-kairos-theme="light"], .kairos-printing)`;
    writeFileSync(
      `dist/themes/${name}.css`,
      `${BANNER}\n/* Kairos theme "${name}": add the class kairos-theme-${name} to the calendar or an ancestor. */\n${block(scope(name), named(light))}${block(darkSelector, named(dark))}`,
    );
  }
  for (const [name, values] of Object.entries(ADAPTERS)) {
    // Repeated so that it outranks the built-in dark palette; the other library decides light or dark.
    writeFileSync(`dist/themes/${name}.css`, `${BANNER}\n/* Kairos colors from ${name} variables. */\n${block('.kairos.kairos.kairos.kairos:not(.kairos-printing)', values)}`);
  }
}
