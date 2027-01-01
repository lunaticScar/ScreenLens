'use strict';

const EventEmitter = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const { PIPE_NAME } = require('./constants');
const logger = require('./logger');

const MAX_FRAME_BYTES = 1024 * 1024; // 1 MB safety cap (control messages are < 1 KB)

function encodeFrame(obj) {
  const payload = Buffer.from(JSON.stringify(obj), 'utf8');
  if (payload.length > MAX_FRAME_BYTES) {
    throw new Error('Control message exceeds 1 MB limit.');
  }
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function createFrameDecoder(onMessage, onError) {
  let buffer = Buffer.alloc(0);

  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 4) {
      const length = buffer.readUInt32LE(0);
      if (length === 0 || length > MAX_FRAME_BYTES) {
        onError(new Error(`Invalid frame length: ${length}`));
        buffer = Buffer.alloc(0);
        return;
      }
      if (buffer.length < 4 + length) {
        return;
      }
      const slice = buffer.subarray(4, 4 + length);
      buffer = buffer.subarray(4 + length);
      try {
        const msg = JSON.parse(slice.toString('utf8'));
        onMessage(msg);
      } catch (err) {
        onError(err);
      }
    }
  };
}

class NativeBridgeServer extends EventEmitter {
  constructor() {
    super();
    this.server = null;
    /** @type {Set<net.Socket>} */
    this.clients = new Set();
    /** @type {Map<string, object>} */
    this.pendingJobs = new Map();
    this.extensionInfo = null;
    this.lastSeenAt = null;
  }

  start() {
    if (this.server) return Promise.resolve();

    // Remove stale UNIX domain socket on non-Windows platforms.
    if (process.platform !== 'win32' && fs.existsSync(PIPE_NAME)) {
      try {
        fs.unlinkSync(PIPE_NAME);
      } catch {
        // ignore
      }
    }

    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => this._handleConnection(socket));

      server.on('error', (err) => {
        logger.error('nativeBridge', 'Named pipe server error', err.message);
        reject(err);
      });

      server.listen(PIPE_NAME, () => {
        this.server = server;
        logger.info('nativeBridge', `Listening on pipe ${PIPE_NAME}`);
        resolve();
      });
    });
  }

  _handleConnection(socket) {
    logger.info('nativeBridge', 'Native host shim connected');
    this.clients.add(socket);
    this.lastSeenAt = Date.now();
    this.emit('connection-change', this.getStatus());

    const decode = createFrameDecoder(
      (msg) => this._handleMessage(socket, msg),
      (err) => {
        logger.warn('nativeBridge', 'Malformed frame from shim', err.message);
        socket.destroy();
      }
    );

    socket.on('data', decode);

    socket.on('close', () => {
      this.clients.delete(socket);
      logger.info('nativeBridge', `Native host shim disconnected (active: ${this.clients.size})`);
      this.emit('connection-change', this.getStatus());
    });

    socket.on('error', (err) => {
      logger.warn('nativeBridge', 'Socket error', err.message);
    });
  }

  _handleMessage(socket, msg) {
    if (!msg || typeof msg !== 'object') return;
    this.lastSeenAt = Date.now();

    switch (msg.type) {
      case 'HELLO':
        this.extensionInfo = {
          version: typeof msg.extensionVersion === 'string' ? msg.extensionVersion : 'unknown',
          browser: typeof msg.browser === 'string' ? msg.browser : 'Chrome',
        };
        this._send(socket, { type: 'HELLO_ACK', appVersion: '0.1.0' });
        this.emit('connection-change', this.getStatus());
        break;

      case 'FETCH_PENDING':
        this._flushPending(socket);
        break;

      case 'PONG':
        break;

      case 'UPLOAD_STATUS':
        if (typeof msg.id === 'string') {
          if (msg.state !== 'fetching' && msg.state !== 'uploading') {
            this.pendingJobs.delete(msg.id);
          }
          this.emit('upload-status', msg);
        }
        break;

      case 'LOG':
        if (typeof msg.message === 'string') {
          const level = msg.level === 'error' ? 'error' : msg.level === 'warn' ? 'warn' : 'info';
          logger[level]('extension', msg.message, msg.meta);
        }
        break;

      default:
        logger.warn('nativeBridge', `Unknown message type: ${String(msg.type)}`);
    }
  }

  _send(socket, payload) {
    if (!socket || socket.destroyed) return false;
    try {
      socket.write(encodeFrame(payload));
      return true;
    } catch (err) {
      logger.warn('nativeBridge', 'Failed to send frame', err.message);
      return false;
    }
  }

  _prunePending() {
    const now = Date.now();
    for (const [id, job] of this.pendingJobs.entries()) {
      if (job.expiresAt <= now) {
        this.pendingJobs.delete(id);
      }
    }
  }

  _flushPending(socket) {
    this._prunePending();
    for (const job of this.pendingJobs.values()) {
      this._send(socket, { type: 'CAPTURE_READY', ...job });
    }
  }

  queueAndDispatch(job) {
    this._prunePending();
    this.pendingJobs.set(job.id, job);

    let sent = 0;
    for (const client of this.clients) {
      if (this._send(client, { type: 'CAPTURE_READY', ...job })) {
        sent += 1;
      }
    }
    return sent > 0;
  }

  removePending(id) {
    this.pendingJobs.delete(id);
  }

  isConnected() {
    return this.clients.size > 0;
  }

  getStatus() {
    return {
      connected: this.clients.size > 0,
      clientCount: this.clients.size,
      pipeName: PIPE_NAME,
      extensionInfo: this.extensionInfo,
      lastSeenAt: this.lastSeenAt,
      pendingCount: this.pendingJobs.size,
    };
  }

  ping() {
    for (const client of this.clients) {
      this._send(client, { type: 'PING', ts: Date.now() });
    }
  }

  stop() {
    for (const client of this.clients) {
      try {
        client.destroy();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.pendingJobs.clear();
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}

module.exports = new NativeBridgeServer();
