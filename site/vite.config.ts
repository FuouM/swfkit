// The web player. SITE_BASE is the base path of the site: `/<repo>/` on GitHub Pages, `/` by default.
// The movies are in `site/public/movies/` (tools/pages/pack.ts packs them, the Pages workflow unpacks them).
import { fileURLToPath } from 'node:url';
import { soulwindow } from 'soulwindow/vite';
import { defineConfig } from 'vite';
import { SW_OPTIONS } from './src/sw-options.ts';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: process.env.SITE_BASE ?? '/',
  // three.js alone is about 500 kB
  build: { outDir: fileURLToPath(new URL('../out/site', import.meta.url)), emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 1000 },
  // the worker of the Canvas2D renderer loads the mods of its movie as chunks
  worker: { format: 'es' },
  plugins: [soulwindow(SW_OPTIONS)],
});
