import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (to: string) => fileURLToPath(new URL(to, import.meta.url));

export default defineConfig({
  // The wrappers import the core by its package name; tests use the sources.
  // `@/` stands for the project a shadcn component is copied into.
  resolve: {
    alias: [
      { find: /^@ianmora97\/kairos$/, replacement: path('src/index.ts') },
      { find: /^@ianmora97\/kairos\/react$/, replacement: path('src/wrappers/react.ts') },
      { find: /^@ianmora97\/kairos\/(.*\.css)$/, replacement: `${path('dist')}/$1` },
      { find: /^@\//, replacement: `${path('tests/shadcn')}/` },
    ],
  },
  test: { include: ['tests/**/*.test.ts'] },
});
