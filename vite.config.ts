import { defineConfig } from 'vite';

// `base: './'` keeps every asset path relative, so the same build works on
// GitHub Pages under /<repository>/ and from a local preview.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
});
