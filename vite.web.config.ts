import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, mergeConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { nimiWebViteConfig } from '@nimiplatform/app-tools/web';
const root = import.meta.dirname;
export const inspectorContent: Plugin = {
  name: 'jev-inspector-content',
  resolveId(id) {
    return id === 'virtual:jev-inspector' ? '\0virtual:jev-inspector' : undefined;
  },
  load(id) {
    if (id !== '\0virtual:jev-inspector') return;
    const template = path.join(root, 'jev_ultrafast/static/index.html');
    this.addWatchFile(template);
    const main = readFileSync(template, 'utf8').match(/<main>([\s\S]*?)<\/main>/);
    if (!main) throw new Error('The Jev inspector main content is missing.');
    return `export default ${JSON.stringify('<main>' + main[1] + '</main>')};`;
  },
};
export default defineConfig(({ command, mode }) =>
  mergeConfig(
    {
      root: path.join(root, 'renderer'),
      base: './',
      cacheDir: path.join(root, '.nimi/local/vite-web'),
      publicDir: false,
      plugins: [
        react(),
        tailwind(),
        {
          name: 'jev-web-page',
          transformIndexHtml: {
            order: 'pre',
            handler: () =>
              `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jev Ultrafast</title></head><body><div id="web-root"></div><script type="module" src="./main.web.tsx"></script></body></html>`,
          },
        },
        inspectorContent,
      ],
      build: { outDir: path.join(root, 'dist-web'), emptyOutDir: true },
    },
    nimiWebViteConfig({
      root,
      env: { ...loadEnv(mode, root, ''), ...process.env },
      serve: command === 'serve',
    }),
  ),
);
