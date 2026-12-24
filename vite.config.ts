import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
// Yayındaki site yalnızca kendi dosyalarını yükler, başka hiçbir adrese bağlanamaz.
const HEAD = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta name="theme-color" content="#10282b">
<link rel="manifest" href="./manifest.webmanifest"><link rel="apple-touch-icon" href="./apple-touch-icon.png">`;
export default defineConfig(({ mode }) => {
  const tek = mode === 'tek';
  return {
    base: './', publicDir: tek ? false : 'public',
    plugins: [react(), ...(tek ? [viteSingleFile()] : [{ name: 'site', apply: 'build' as const, transformIndexHtml: (h: string) => h.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n${HEAD}`).replace(/\n<meta name="claude:search"[^>]*>/, '') }])],
    build: { outDir: tek ? 'dist-tek' : 'dist', chunkSizeWarningLimit: 4000 },
  };
});
