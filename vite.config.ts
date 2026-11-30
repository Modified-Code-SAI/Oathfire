import { defineConfig } from 'vitest/config';

// `base: './'` keeps every asset path relative, so the same build works on
// GitHub Pages under /<repository>/ and from a local preview.
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  server: { host: '127.0.0.1', port: 5173 },
  preview: { host: '127.0.0.1', port: 4173 },
  // Several tests play out whole matches. They take seconds on a fast machine and longer on a busy shared
  // one, so they are given room well past Vitest's five seconds. A test that hangs still fails.
  test: { testTimeout: 30_000 },
});
