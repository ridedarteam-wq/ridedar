/// <reference types="vitest/config" />
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Runs the RideDar API (server/app.ts: Express + SQLite + WebSocket) inside the Vite dev and preview
 * servers, so `npm run dev` starts the complete system on one port. Production uses server/main.ts.
 */
function rideDarApi(mode: string): Plugin {
  const mount = async (httpServer: import('node:http').Server | null, use: (fn: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => void) => void) => {
    // Load the TypeScript server through tsx (kept out of Vite's config bundle).
    const { tsImport } = await import('tsx/esm/api');
    const file = (f: string) => pathToFileURL(path.resolve(process.cwd(), f)).href;
    const { loadServerConfig } = (await tsImport(file('server/config.ts'), file('vite.config.ts'))) as typeof import('./server/config');
    const { createRideDarServer } = (await tsImport(file('server/app.ts'), file('vite.config.ts'))) as typeof import('./server/app');
    const env = { ...loadEnv(mode, process.cwd(), 'RIDEDAR_'), ...process.env };
    const rd = createRideDarServer(loadServerConfig(env));
    use((req, res, next) => (req.url?.startsWith('/api/') ? rd.app(req as never, res as never, next) : next()));
    if (httpServer) {
      rd.attachWebSockets(httpServer);
      httpServer.once('close', () => rd.close());
    }
  };
  return {
    name: 'ridedar-api',
    async configureServer(server) {
      if (process.env.VITEST) return; // unit tests do not need the API
      await mount(server.httpServer as import('node:http').Server | null, (fn) => server.middlewares.use(fn));
      // Restart the dev server (and therefore the API) when server code or the shared rules change.
      const watched = ['server', 'src/services', 'src/data', 'src/lib', 'src/types'].map((d) => path.resolve(process.cwd(), d));
      server.watcher.add(watched[0]);
      server.watcher.on('change', (f) => {
        if (watched.some((d) => f.startsWith(d)) && f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('api.ts')) void server.restart();
      });
    },
    async configurePreviewServer(server) {
      await mount(server.httpServer as import('node:http').Server | null, (fn) => server.middlewares.use(fn));
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), rideDarApi(mode)],
  server: { watch: { ignored: ['**/server/data/**'] } },
  // Pre-bundle everything up front so the dev server never reloads a page mid-session to optimise a
  // dependency discovered late (e.g. the charts on the lazily-loaded admin pages).
  optimizeDeps: { include: ['react', 'react-dom', 'react-dom/client', 'react-router-dom', 'zustand', 'lucide-react', 'recharts', 'mapbox-gl'] },
  build: {
    chunkSizeWarningLimit: 2500,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
}));
