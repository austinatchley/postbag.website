import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const page = (f) => fileURLToPath(new URL(f, import.meta.url));

export default defineConfig({
  base: './',
  build: {
    target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 800,
    rollupOptions: { input: { main: page('index.html'), press: page('press.html'), rider: page('rider.html') } },
  },
});
