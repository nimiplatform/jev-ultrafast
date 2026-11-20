import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { inspectorContent } from './vite.web.config.js';
import { mobileAccess } from './capacitor.config.js';

const root = import.meta.dirname;
export default defineConfig({
  root: path.join(root, 'renderer'),
  base: './',
  cacheDir: path.join(root, '.nimi/local/vite-mobile'),
  publicDir: false,
  plugins: [react(), tailwind(), {
    name: 'jev-mobile-page',
    transformIndexHtml: { order: 'pre', handler: () =>
      '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Jev Ultrafast</title></head><body><div id="web-root"></div><script type="module" src="./main.mobile.tsx"></script></body></html>' },
  }, inspectorContent],
  define: { __NIMI_APP_MOBILE_CONFIG__: JSON.stringify(mobileAccess) },
  build: { outDir: path.join(root, 'dist-mobile'), emptyOutDir: true },
});
