import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {
  parseAppManifestV2,
  projectShellBootstrapFromManifest,
} from '@nimiplatform/app-tools/vite';
import { inspectorContent } from './vite.web.config.js';
import { mobileAccess } from './capacitor.config.js';

const root = import.meta.dirname;
const manifest = parseAppManifestV2(readFileSync(path.join(root, 'nimi.app.yaml'), 'utf8'));
const mobileShellBootstrap = projectShellBootstrapFromManifest(manifest, {
  carrier: 'mobile',
});
export default defineConfig({
  root: path.join(root, 'renderer'),
  base: './',
  cacheDir: path.join(root, '.nimi/local/vite-mobile'),
  publicDir: false,
  plugins: [
    react(),
    {
      name: 'jev-mobile-page',
      transformIndexHtml: {
        order: 'pre',
        handler: () =>
          '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Jev Ultrafast</title></head><body><div id="web-root"></div><script type="module" src="./main.mobile.tsx"></script></body></html>',
      },
    },
    inspectorContent,
  ],
  define: {
    __NIMI_APP_MOBILE_CONFIG__: JSON.stringify(mobileAccess),
    __NIMI_APP_SHELL_BOOTSTRAP__: JSON.stringify(mobileShellBootstrap),
  },
  build: { outDir: path.join(root, 'dist-mobile'), emptyOutDir: true },
});
