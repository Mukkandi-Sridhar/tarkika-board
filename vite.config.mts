import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// Strict Content-Security-Policy for the packaged app (the dev server needs inline scripts for hot reload).
const CSP =
  "default-src 'self'; img-src 'self' tkb: data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; connect-src 'self' tkb:; object-src 'none'; base-uri 'none'";
const csp = (): Plugin => ({
  name: 'tkb-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
});

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), csp()],
  server: { port: 5199, strictPort: true },
  build: { outDir: '../../dist', emptyOutDir: true, target: 'chrome130', sourcemap: true },
});
