import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app lives at /Worn/. Automated tests build it at /Worn/test/.
const test = process.env.WORN_TARGET !== 'real';
const base = test ? '/Worn/test/' : '/Worn/';
const name = test ? 'Worn Test' : 'Worn';

const version = process.env.WORN_VERSION ?? new Date().toLocaleString('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short',
});

export default defineConfig({
  root: 'app',
  base,
  define: { __APP_NAME__: JSON.stringify(name), __VERSION__: JSON.stringify(version) },
  build: { outDir: '../dist', emptyOutDir: true },
  preview: { port: 4173, strictPort: true },
  plugins: [
    react(),
    {
      name: 'worn-pwa',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', name),
      closeBundle() {
        writeFileSync('dist/manifest.webmanifest', JSON.stringify({
          id: base, name, short_name: name, start_url: base, scope: base, display: 'standalone',
          background_color: '#ffffff', theme_color: '#ffffff',
          icons: [{ src: `${base}icon.png`, sizes: '512x512', type: 'image/png' }],
        }));
        const files = ['', 'icon.png', 'manifest.webmanifest', ...readdirSync('dist/assets').map((f) => `assets/${f}`)];
        const shell = createHash('sha256').update(readFileSync('dist/index.html')).digest('hex').slice(0, 12);
        writeFileSync('dist/sw.js', readFileSync('app/sw.js', 'utf8')
          .replace('__FILES__', JSON.stringify(files.map((f) => base + f)))
          .replace('__VERSION__', shell).replace('__BASE__', base));
      },
    },
  ],
});
