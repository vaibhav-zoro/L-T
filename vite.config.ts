import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2022', assetsInlineLimit: 0, modulePreload: false },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000', '/drawings': 'http://localhost:3000' } },
});
