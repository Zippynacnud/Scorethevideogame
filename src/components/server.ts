import compression from 'compression';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { RoomManager } from './server/gameRoom.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const HEARTBEAT_MS = 30_000;

// Last-resort safety net: log instead of letting one stray error kill every room.
process.on('uncaughtException', (err) => console.error('Uncaught exception:', err));
process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));

/** Best-effort client address, used only for abuse limits. */
function clientIp(req: http.IncomingMessage): string {
  if (process.env.TRUST_PROXY) {
    const fwd = req.headers['x-forwarded-for'];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress || 'unknown';
}

// Vite fingerprints everything it emits under /assets/ (name-HASH.ext), so those never change.
const HASHED_ASSET = /\/assets\/.+-[\w-]{8,}\.(?:js|css|woff2?|png|jpe?g|webp|svg)$/;

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const roomManager = new RoomManager();

  app.disable('x-powered-by');
  // Behind a reverse proxy (Render, Fly, nginx...) set TRUST_PROXY=1 so client IPs come from X-Forwarded-For.
  if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
  app.use(compression());
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Heartbeat: drop dead sockets so proxies/idle timeouts don't leave ghost players.
  const alive = new WeakSet<WebSocket>();
  wss.on('connection', (ws, req) => {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', (err) => console.error('WebSocket error:', err));
    roomManager.handleConnection(ws, clientIp(req));
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  wss.on('close', () => clearInterval(heartbeat));

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const p = filePath.replace(/\\/g, '/');
          if (HASHED_ASSET.test(p)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (/\/(?:index\.html|sw\.js|manifest\.webmanifest)$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
          else res.setHeader('Cache-Control', 'public, max-age=86400');
        },
      })
    );
    // SPA fallback for page navigations only: a missing /assets/x.js must 404, not return HTML.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (path.extname(req.path)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Score server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });

  const shutdown = () => {
    clearInterval(heartbeat);
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
