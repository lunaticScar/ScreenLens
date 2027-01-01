'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const VITE_URL = 'http://127.0.0.1:5173';
const isWin = process.platform === 'win32';

function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for Vite server at ${url}`));
          return;
        }
        setTimeout(check, 250);
      });
    };
    check();
  });
}

async function main() {
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', '5173'], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  vite.on('exit', (code) => {
    if (code && code !== 0) {
      process.exit(code);
    }
  });

  await waitForServer(VITE_URL);

  const electronBin = require('electron');
  const electron = spawn(electronBin, ['.'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: VITE_URL,
      NODE_ENV: 'development',
    },
  });

  const cleanup = () => {
    if (!vite.killed) vite.kill(isWin ? undefined : 'SIGTERM');
    if (!electron.killed) electron.kill(isWin ? undefined : 'SIGTERM');
  };

  electron.on('exit', () => {
    cleanup();
    process.exit(0);
  });

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error('[dev] Failed to start:', err);
  process.exit(1);
});
