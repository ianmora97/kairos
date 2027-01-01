import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';
import { rmSync } from 'node:fs';
import { BANNER, buildLocales, buildThemes } from './scripts/assets.mjs';

rmSync('dist', { recursive: true, force: true });

const ts = (options) =>
  typescript({
    filterRoot: '.',
    noEmit: false,
    rootDir: 'src',
    noEmitOnError: true,
    ...options,
  });
const types = { declaration: true, declarationDir: 'dist/types' };

// Wrappers import the core and their framework; neither is bundled into them.
const wrapper = (name, banner) => ({
  input: `src/wrappers/${name}.ts`,
  external: /^(@ianmora97\/kairos(\/react)?|@mui\/material\/.*|react|react-dom|preact|preact\/compat|vue)$/,
  output: { file: `dist/${name}.mjs`, format: 'es', banner: banner ? `${BANNER}\n${banner}` : BANNER },
  // Only the first wrapper build writes the declarations of all of them.
  plugins: [ts({ include: ['src/**/*.ts'], exclude: ['src/wrappers/angular.ts'], ...(name === 'react' ? types : { declaration: false }) })],
});

export default [
  {
    input: 'src/index.ts',
    output: [
      { file: 'dist/kairos.js', format: 'umd', name: 'Kairos', exports: 'default', banner: BANNER, plugins: [terser()] },
      { file: 'dist/kairos.mjs', format: 'es', banner: BANNER },
    ],
    plugins: [
      ts({ include: ['src/**/*.ts'], exclude: ['tests/**', 'src/wrappers/**'], ...types }),
      {
        name: 'kairos-assets',
        writeBundle() {
          buildLocales();
          buildThemes();
        },
      },
    ],
  },
  // Optional extras: a module and a script each.
  ...[['formats', 'KairosFormats'], ['google-calendar', 'KairosGoogle']].map(([file, name]) => ({
    input: `src/extras/${file}.ts`,
    output: [
      { file: `dist/${file}.mjs`, format: 'es', banner: BANNER },
      { file: `dist/${file}.js`, format: 'umd', name, banner: BANNER, plugins: [terser()] },
    ],
    plugins: [ts({ include: ['src/**/*.ts'], exclude: ['src/wrappers/**'], declaration: false })],
  })),
  wrapper('react', "'use client';"),
  wrapper('mui', "'use client';"),
  wrapper('preact'),
  wrapper('vue'),
  wrapper('element'),
  // One script for plain pages: the element with the core inside.
  {
    input: 'src/wrappers/element.ts',
    output: { file: 'dist/kairos-element.js', format: 'iife', name: 'KairosElement', banner: BANNER, plugins: [terser()] },
    plugins: [ts({ include: ['src/**/*.ts'], exclude: ['src/wrappers/angular.ts'], declaration: false })],
  },
];
