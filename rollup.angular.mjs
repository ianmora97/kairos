// Bundles what ngc compiled (partial Ivy); the declarations stay where ngc wrote them.
import { globSync, rmSync } from 'node:fs';
import { BANNER } from './scripts/assets.mjs';

export default {
  input: 'dist/types/angular/wrappers/angular.js',
  external: /^(@angular\/core|@ianmora97\/kairos)$/,
  output: { file: 'dist/angular.mjs', format: 'es', banner: BANNER },
  plugins: [
    {
      name: 'clean-ngc-js',
      writeBundle() {
        for (const file of globSync('dist/types/angular/**/*.js')) rmSync(file);
      },
    },
  ],
};
