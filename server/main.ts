/**
 * Production entry point: serves the built frontend (dist/) and the API from one Node process.
 *
 *   npm run build
 *   npm start            (requires RIDEDAR_ADMIN_PASSWORD in .env — see .env.example)
 *
 * During development `npm run dev` runs the same API inside the Vite dev server instead.
 */
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { loadEnvFiles } from './env';
import { loadServerConfig } from './config';
import { createRideDarServer } from './app';

loadEnvFiles();
process.env.NODE_ENV ??= 'production';

const config = loadServerConfig();
const rd = createRideDarServer(config);
const dist = path.resolve(process.cwd(), 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('[RideDar] dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

rd.app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
rd.app.use(express.static(dist, { index: false, maxAge: '1h' }));
// Single-page app: every non-API path serves index.html.
rd.app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));

const port = Number(process.env.PORT) || 8080;
const server = http.createServer(rd.app);
rd.attachWebSockets(server);
server.listen(port, () => {
  console.log(`[RideDar] Serving on http://localhost:${port} (database: ${config.databasePath}; evaluation mode: ${config.evaluationMode ? 'on' : 'off'})`);
});

const shutdown = () => {
  server.close();
  rd.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
