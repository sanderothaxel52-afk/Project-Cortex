'use strict';

const http = require('node:http');

const HOST = '127.0.0.1';
const PORT = Number(process.env.MC_WORKER_PORT || 4101);

let mineflayer = null;
try {
  mineflayer = require('mineflayer');
} catch {
  mineflayer = null;
}

const state = {
  connected: false,
  authorized: false,
  host: null,
  port: null,
  username: null,
  version: null,
  bot: null,
  lastError: null,
  startedAt: new Date().toISOString(),
};

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function disconnectBot() {
  if (state.bot && typeof state.bot.quit === 'function') {
    try {
      state.bot.quit('Project Cortex worker disconnecting');
    } catch {
      // Ignore cleanup errors
    }
  }
  state.bot = null;
  state.connected = false;
}

const server = http.createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0];

  if (req.method === 'GET' && url === '/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'cortex-minecraft-worker',
      mineflayerInstalled: mineflayer !== null,
      connected: state.connected,
      pid: process.pid,
      host: HOST,
      port: PORT,
    });
  }

  if (req.method === 'GET' && url === '/status') {
    return sendJson(res, 200, {
      ok: true,
      mineflayerInstalled: mineflayer !== null,
      connected: state.connected,
      authorized: state.authorized,
      target: state.host ? `${state.host}:${state.port}` : null,
      username: state.username,
      version: state.version,
      lastError: state.lastError,
      startedAt: state.startedAt,
    });
  }

  if (req.method === 'POST' && url === '/connect') {
    const body = await readJson(req);
    if (body.authorized !== true) {
      return sendJson(res, 403, {
        ok: false,
        error: 'Explicit user authorization (authorized: true) is required before connecting to a Minecraft server.',
      });
    }
    if (!mineflayer) {
      return sendJson(res, 503, {
        ok: false,
        error: 'mineflayer dependency is not installed in workers/minecraft/node_modules yet.',
      });
    }
    const mcHost = typeof body.host === 'string' ? body.host.trim() : '';
    const mcPort = Number(body.port || 25565);
    const mcUser = typeof body.username === 'string' ? body.username.trim() : 'CortexBot';
    if (!mcHost) {
      return sendJson(res, 400, { ok: false, error: 'Server host is required.' });
    }
    disconnectBot();
    state.authorized = true;
    state.host = mcHost;
    state.port = mcPort;
    state.username = mcUser;
    state.version = typeof body.version === 'string' ? body.version : undefined;
    try {
      const bot = mineflayer.createBot({
        host: mcHost,
        port: mcPort,
        username: mcUser,
        version: state.version,
        auth: body.auth === 'microsoft' ? 'microsoft' : 'offline',
      });
      state.bot = bot;
      bot.once('spawn', () => {
        state.connected = true;
        state.lastError = null;
      });
      bot.on('error', (err) => {
        state.lastError = err && err.message ? err.message : String(err);
      });
      bot.on('end', () => {
        state.connected = false;
      });
      return sendJson(res, 200, { ok: true, message: 'Connection initiated to authorized Minecraft server.' });
    } catch (err) {
      state.lastError = err && err.message ? err.message : String(err);
      return sendJson(res, 500, { ok: false, error: state.lastError });
    }
  }

  if (req.method === 'POST' && (url === '/disconnect' || url === '/stop')) {
    disconnectBot();
    state.authorized = false;
    return sendJson(res, 200, { ok: true, message: 'Disconnected Minecraft bot cleanly.' });
  }

  return sendJson(res, 404, { ok: false, error: 'Not found' });
});

process.on('SIGTERM', () => {
  disconnectBot();
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => {
  disconnectBot();
  server.close(() => process.exit(0));
});

server.listen(PORT, HOST, () => {
  console.log(`[cortex-minecraft-worker] listening on http://${HOST}:${PORT}`);
});
