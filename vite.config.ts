import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import preact from '@preact/preset-vite';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Writes the list of built assets into the service worker, so it caches all of them at install and the app,
 * examples included, works offline after one visit. Runs after every file, worker chunks too, is written.
 */
function offlinePrecache(): Plugin {
  const placeholder = "const BUILD = { version: 'dev', assets: [] };";
  let outDir = 'dist';
  return {
    name: 'offline-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const assets = readdirSync(join(outDir, 'assets'))
        .sort()
        .map((name) => `assets/${name}`);
      const version = createHash('sha256').update(assets.join('\n')).digest('hex').slice(0, 12);
      const file = join(outDir, 'sw.js');
      const source = readFileSync(file, 'utf8');
      if (!source.includes(placeholder)) throw new Error('sw.js has no BUILD placeholder to fill');
      writeFileSync(
        file,
        source.replace(placeholder, `const BUILD = ${JSON.stringify({ version, assets })};`),
      );
    },
  };
}

export default defineConfig({
  // Relative, so the same build runs at a domain root and under a project path such as /gene-os/.
  base: './',
  plugins: [preact(), offlinePrecache()],
  worker: { format: 'es' },
  test: {
    globals: true,
    environment: 'node',
    // UI test files opt into a DOM with a `// @vitest-environment jsdom` first line.
    passWithNoTests: true,
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.test.ts'],
  },
});
