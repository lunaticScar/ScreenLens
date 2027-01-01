'use strict';

/**
 * ScreenLens Native Messaging Host Shim (V1 Lightweight Relay)
 *
 * Bridges Chrome Native Messaging stdio (4-byte LE uint32 length-prefixed JSON)
 * to Electron's user-scoped Windows Named Pipe.
 *
 * IMPORTANT: Never write logs to stdout! stdout is strictly reserved for
 * Chrome Native Messaging frames.
 */

const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const MAX_FRAME_BYTES = 1024 * 1024;
const PIPE_RECONNECT_MS = 1500;

function getPipeName() {
  const user = (os.userInfo().username || 'user')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\screenlens-ipc-${user}`;
  }
  return path.join(os.tmpdir(), `screenlens-ipc-${user}.sock`);
}

function encodeFrame(bufferOrObj) {
  const payload = Buffer.isBuffer(bufferOrObj)
    ? bufferOrObj
    : Buffer.from(JSON.stringify(bufferOrObj), 'utf8');
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

function writeToChrome(objOrBuf) {
  try {
    process.stdout.write(encodeFrame(objOrBuf));
  } catch {
    process.exit(0);
  }
}

function createFrameDecoder(onPayload) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 4) {
      const len = buf.readUInt32LE(0);
      if (len === 0 || len > MAX_FRAME_BYTES) {
        buf = Buffer.alloc(0);
        return;
      }
      if (buf.length < 4 + len) return;
      const payload = buf.subarray(4, 4 + len);
      buf = buf.subarray(4 + len);
      onPayload(payload);
    }
  };
}

const pipeName = getPipeName();
let pipeSocket = null;
let reconnectTimer = null;
let shuttingDown = false;
/** @type {Buffer[]} */
const pendingFromChrome = [];

function scheduleReconnect() {
  if (shuttingDown || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToElectron();
  }, PIPE_RECONNECT_MS);
}

function connectToElectron() {
  if (shuttingDown) return;

  const socket = net.createConnection(pipeName);
  pipeSocket = socket;

  const decodePipe = createFrameDecoder((payload) => {
    writeToChrome(payload);
  });

  socket.on('connect', () => {
    while (pendingFromChrome.length > 0) {
      const next = pendingFromChrome.shift();
      try {
        socket.write(encodeFrame(next));
      } catch {
        pendingFromChrome.unshift(next);
        break;
      }
    }
  });

  socket.on('data', decodePipe);

  socket.on('error', () => {
    // Electron may not be running yet; retry quietly.
  });

  socket.on('close', () => {
    if (pipeSocket === socket) {
      pipeSocket = null;
    }
    scheduleReconnect();
  });
}

const decodeChrome = createFrameDecoder((payload) => {
  if (pipeSocket && !pipeSocket.destroyed && pipeSocket.writable) {
    try {
      pipeSocket.write(encodeFrame(payload));
      return;
    } catch {
      // fall through to queue
    }
  }
  if (pendingFromChrome.length < 20) {
    pendingFromChrome.push(payload);
  }
});

process.stdin.on('data', decodeChrome);

process.stdin.on('end', () => {
  shuttingDown = true;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (pipeSocket && !pipeSocket.destroyed) pipeSocket.destroy();
  process.exit(0);
});

process.stdin.on('error', () => {
  shuttingDown = true;
  process.exit(0);
});

process.stdin.resume();
connectToElectron();
