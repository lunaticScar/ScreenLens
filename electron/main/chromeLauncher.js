'use strict';

const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { shell } = require('electron');
const { LENS_HOME_URL } = require('./constants');
const logger = require('./logger');

const BROWSERS = Object.freeze([
  {
    id: 'chrome',
    name: 'Google Chrome',
    exeName: 'chrome.exe',
    appPathKey: 'chrome.exe',
    installPaths: [
      () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      () => path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      () => path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ],
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    exeName: 'msedge.exe',
    appPathKey: 'msedge.exe',
    installPaths: [
      () => path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ],
  },
  {
    id: 'brave',
    name: 'Brave',
    exeName: 'brave.exe',
    appPathKey: 'brave.exe',
    installPaths: [
      () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      () => path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      () => path.join(process.env.LOCALAPPDATA || '', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ],
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    exeName: 'vivaldi.exe',
    appPathKey: 'vivaldi.exe',
    installPaths: [
      () => path.join(process.env.LOCALAPPDATA || '', 'Vivaldi', 'Application', 'vivaldi.exe'),
      () => path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Vivaldi', 'Application', 'vivaldi.exe'),
    ],
  },
]);

function execFilePromise(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve({ ok: false, stdout: '' });
        return;
      }
      resolve({ ok: true, stdout: String(stdout || '') });
    });
  });
}

async function queryRegistryAppPath(hive, appPathKey) {
  const res = await execFilePromise('reg', [
    'query',
    `${hive}\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\${appPathKey}`,
    '/ve',
  ]);
  if (!res.ok) return null;
  const match = /REG_(?:EXPAND_)?SZ\s+(.+)/i.exec(res.stdout);
  if (!match) return null;
  const candidate = match[1].trim().replace(/^"|"$/g, '');
  return fs.existsSync(candidate) ? candidate : null;
}

async function findBrowserExecutable(browserId = 'chrome') {
  const spec = BROWSERS.find((b) => b.id === browserId);
  if (!spec) return null;

  if (process.platform === 'win32') {
    const regPaths = [
      await queryRegistryAppPath('HKCU', spec.appPathKey),
      await queryRegistryAppPath('HKLM', spec.appPathKey),
    ];
    for (const p of regPaths) {
      if (p) return p;
    }

    for (const buildPath of spec.installPaths) {
      const p = buildPath();
      if (p && fs.existsSync(p)) return p;
    }
  }
  return null;
}

async function listAvailableBrowsers() {
  const results = [];
  for (const spec of BROWSERS) {
    const executable = await findBrowserExecutable(spec.id);
    results.push({
      id: spec.id,
      name: spec.name,
      installed: Boolean(executable),
      executable: executable || null,
    });
  }
  results.push({
    id: 'system',
    name: 'Windows Default Browser',
    installed: true,
    executable: null,
  });
  return results;
}

async function isBrowserRunning(browserId = 'chrome') {
  if (process.platform !== 'win32') return false;
  if (browserId === 'system') return false;

  const spec = BROWSERS.find((b) => b.id === browserId);
  if (!spec) return false;

  const res = await execFilePromise('tasklist', ['/FI', `IMAGENAME eq ${spec.exeName}`, '/NH']);
  if (!res.ok) return false;
  return res.stdout.toLowerCase().includes(spec.exeName.toLowerCase());
}

/**
 * Launches the preferred browser normally so it reuses the user's default
 * profile & session (never overrides --user-data-dir or opens debug ports).
 */
async function launchBrowser(browserId = 'chrome', targetUrl = LENS_HOME_URL) {
  if (browserId === 'system') {
    try {
      await shell.openExternal(targetUrl || LENS_HOME_URL);
      logger.info('browserLauncher', 'Opened URL in Windows default browser');
      return { ok: true, browserId: 'system' };
    } catch (err) {
      logger.error('browserLauncher', 'Failed to open Windows default browser', err.message);
      return { ok: false, error: err.message };
    }
  }

  let chosenId = browserId;
  let exe = await findBrowserExecutable(chosenId);

  // If the preferred browser isn't installed, fall back to the first installed Chromium browser.
  if (!exe) {
    for (const candidate of BROWSERS) {
      if (candidate.id === chosenId) continue;
      const alt = await findBrowserExecutable(candidate.id);
      if (alt) {
        logger.warn('browserLauncher', `${chosenId} not found; falling back to ${candidate.name}`);
        chosenId = candidate.id;
        exe = alt;
        break;
      }
    }
  }

  if (!exe) {
    logger.warn('browserLauncher', 'No supported Chromium browser found on this system');
    return { ok: false, error: 'No supported browser (Chrome/Edge/Brave/Vivaldi) was found.' };
  }

  try {
    const args = targetUrl ? [targetUrl] : [];
    const child = spawn(exe, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    logger.info('browserLauncher', `Launched ${chosenId}: ${exe}`);
    return { ok: true, browserId: chosenId, executable: exe };
  } catch (err) {
    logger.error('browserLauncher', `Failed to launch ${chosenId}`, err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = {
  BROWSERS,
  findBrowserExecutable,
  listAvailableBrowsers,
  isBrowserRunning,
  launchBrowser,
  // Backwards-compatible aliases
  findChromeExecutable: () => findBrowserExecutable('chrome'),
  isChromeRunning: () => isBrowserRunning('chrome'),
  launchChrome: (url) => launchBrowser('chrome', url),
};
