import { defineConfig } from 'vite';

export default defineConfig({
  // Works at any address: a project site, a PR preview, or the command line tool's own server.
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rolldownOptions: { input: ['index.html', 'soldier.html', 'help.html'] },
  },
});
