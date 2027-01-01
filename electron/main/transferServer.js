'use strict';

const crypto = require('node:crypto');
const http = require('node:http');
const { TRANSFER_TTL_MS } = require('./constants');
const logger = require('./logger');

const TOKEN_BYTES = 32;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function timingSafeMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

class TransferServer {
  constructor() {
    this.server = null;
    this.port = 0;
    /** @type {Map<string, { buffer: Buffer, mimeType: string, filename: string, token: string, expiresAt: number }>} */
    this.items = new Map();
    this.cleanupTimer = null;
  }

  start() {
    if (this.server) return Promise.resolve(this.port);

    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this._handleRequest(req, res));

      server.on('error', (err) => {
        logger.error('transferServer', 'HTTP server error', err.message);
        reject(err);
      });

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        this.server = server;
        this.port = addr && typeof addr === 'object' ? addr.port : 0;
        logger.info('transferServer', `Listening on http://127.0.0.1:${this.port}`);

        this.cleanupTimer = setInterval(() => this._pruneExpired(), 10000);
        if (this.cleanupTimer.unref) this.cleanupTimer.unref();

        resolve(this.port);
      });
    });
  }

  _pruneExpired() {
    const now = Date.now();
    for (const [id, entry] of this.items.entries()) {
      if (entry.expiresAt <= now) {
        this.items.delete(id);
      }
    }
  }

  _handleRequest(req, res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // Mitigate DNS rebinding: only accept Host matching our exact loopback binding.
    const expectedHost = `127.0.0.1:${this.port}`;
    if (req.headers.host !== expectedHost) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden host');
      return;
    }

    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('Method not allowed');
      return;
    }

    let url;
    try {
      url = new URL(req.url || '/', `http://${expectedHost}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Bad request');
      return;
    }

    const match = /^\/capture\/([^/]+)$/.exec(url.pathname);
    if (!match || !UUID_RE.test(match[1])) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const id = match[1];
    const entry = this.items.get(id);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.items.delete(id);
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Expired or not found');
      return;
    }

    const providedToken = req.headers['x-screenlens-token'];
    if (!timingSafeMatch(providedToken, entry.token)) {
      res.writeHead(401, { 'Content-Type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }

    // Single-use token: delete immediately before streaming payload.
    this.items.delete(id);

    res.writeHead(200, {
      'Content-Type': entry.mimeType,
      'Content-Length': entry.buffer.length,
      'Content-Disposition': `inline; filename="${entry.filename}"`,
    });
    res.end(entry.buffer);
    logger.info('transferServer', `Served capture ${id} (${entry.buffer.length} bytes)`);
  }

  register({ buffer, mimeType, extension, ttlMs = TRANSFER_TTL_MS }) {
    if (!this.port) {
      throw new Error('TransferServer has not been started.');
    }
    this._pruneExpired();

    const id = crypto.randomUUID();
    const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');
    const filename = `screenlens-${id.slice(0, 8)}.${extension || 'webp'}`;
    const expiresAt = Date.now() + ttlMs;

    this.items.set(id, { buffer, mimeType, filename, token, expiresAt });

    return {
      id,
      url: `http://127.0.0.1:${this.port}/capture/${id}`,
      token,
      mimeType,
      filename,
      sizeBytes: buffer.length,
      expiresAt,
    };
  }

  revoke(id) {
    this.items.delete(id);
  }

  stop() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    this.items.clear();
    if (this.server) {
      this.server.close();
      this.server = null;
      this.port = 0;
    }
  }
}

module.exports = new TransferServer();
