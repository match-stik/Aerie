// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {cpSync, createReadStream, existsSync, statSync} from 'fs';
import {defineConfig, loadEnv} from 'vite';

const excalidrawFontsDir = path.resolve(__dirname, '../../node_modules/@excalidraw/excalidraw/dist/prod/fonts');

// Excalidraw loads language/font subsets dynamically. Keep them out of the
// initial Phone bundle, serve them on demand in dev, and copy them beside the
// production build. This follows the package's self-hosting contract without
// committing 14 MB of generated dependency assets into Aerie's source tree.
function excalidrawAssets() {
  let outDir = path.resolve(__dirname, 'dist');
  return {
    name: 'aerie-excalidraw-assets',
    configureServer(server: any) {
      server.middlewares.use('/excalidraw-assets', (req: any, res: any, next: () => void) => {
        try {
          const relative = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '').replace(/^fonts\//, '');
          const candidate = path.resolve(excalidrawFontsDir, relative);
          if (!candidate.startsWith(`${excalidrawFontsDir}${path.sep}`) || !existsSync(candidate) || !statSync(candidate).isFile()) {
            next();
            return;
          }
          res.setHeader('Content-Type', candidate.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          createReadStream(candidate).pipe(res);
        } catch {
          next();
        }
      });
    },
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      if (!existsSync(excalidrawFontsDir)) return;
      // Into whichever folder this build writes (dist.next for the safe build), never straight into the live app.
      // Excalidraw 0.18 asks for <asset path>/fonts/<family>/<file>, so the fonts go under fonts/. They
      // used to sit one level up, every request missed and got the app's own page back, and the
      // fallback to esm.sh is refused by the house's font rule, so text never had its hand-drawn font
      //.
      cpSync(excalidrawFontsDir, path.join(outDir, 'excalidraw-assets', 'fonts'), {recursive: true});
    },
  };
}

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  // Aerie backend — the phone proxies /api and /ws to it in dev so the
  // page and the WebSocket share an origin (satisfies the backend's Origin
  // allowlist). Default 3002 matches the backend config.ts default.
  const backendPort = env.VITE_BACKEND_PORT || '3002';
  const httpTarget = `http://localhost:${backendPort}`;
  const wsTarget = `ws://localhost:${backendPort}`;
  return {
    plugins: [react(), tailwindcss(), excalidrawAssets()],
    define: {
      'process.env.VITE_WORKER_URL': JSON.stringify(env.VITE_WORKER_URL),
      'process.env.IS_PREACT': JSON.stringify(false),
    },
    resolve: {
      // Excalidraw is lazy-loaded, but it still needs to share the Phone's
      // single React runtime when Vite resolves the workspace dependency tree.
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 5174,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      hmr: process.env.DISABLE_HMR !== 'true',
      proxy: {
        '/api': httpTarget,
        '/emojis': httpTarget,
        '/stickers': httpTarget,
        '/ws': {target: wsTarget, ws: true},
      },
    },
  };
});
