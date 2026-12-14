import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const pages = resolve(import.meta.dirname, 'src/pages');

// Extension pages (popup, review, games, options). Content script and
// service worker are built separately by scripts/build.mjs as single files.
export default defineConfig({
  root: pages,
  base: './',
  publicDir: resolve(import.meta.dirname, 'public'),
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome120',
    modulePreload: false,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        popup: resolve(pages, 'popup.html'),
        review: resolve(pages, 'review.html'),
        games: resolve(pages, 'games.html'),
        options: resolve(pages, 'options.html'),
        stats: resolve(pages, 'stats.html'),
      },
    },
  },
});
