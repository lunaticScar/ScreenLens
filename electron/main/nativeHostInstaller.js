'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');
const { EXTENSION_ID, NATIVE_HOST_NAME } = require('./constants');
const logger = require('./logger');

const BROWSER_REG_KEYS = Object.freeze([
  {
    id: 'chrome',
    name: 'Google Chrome',
    key: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    key: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
  },
  {
    id: 'brave',
    name: 'Brave',
    key: `HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    key: `HKCU\\Software\\Vivaldi\\NativeMessagingHosts\\${NATIVE_HOST_NAME}`,
  },
]);

function getInstallDir() {
  // Always place Native Messaging host files under %LOCALAPPDATA%\ScreenLens
  // (never inside OneDrive-synced folders).
  const base = process.env.LOCALAPPDATA || app.getPath('userData');
  return path.join(base, 'ScreenLens', 'native-host');
}

function getSourceHostExePath() {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'native-host', 'screenlens-host.exe');
  if (fs.existsSync(unpacked)) return unpacked;
  const devPath = path.resolve(__dirname, '..', '..', 'native-host', 'screenlens-host.exe');
  return fs.existsSync(devPath) ? devPath : null;
}

function getSourceHostScriptPath() {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'native-host', 'host.js');
  if (fs.existsSync(unpacked)) return unpacked;
  return path.resolve(__dirname, '..', '..', 'native-host', 'host.js');
}

function getExtensionDirPath() {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'extension');
  if (fs.existsSync(unpacked)) return unpacked;
  return path.resolve(__dirname, '..', '..', 'extension');
}

function regAddDefault(key, value) {
  return new Promise((resolve, reject) => {
    execFile(
      'reg',
      ['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f'],
      { windowsHide: true },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function regQueryDefault(key) {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/ve'], { windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve(null);
        return;
      }
      const match = /REG_SZ\s+(.+)/i.exec(String(stdout || ''));
      resolve(match ? match[1].trim() : null);
    });
  });
}

/**
 * Installs the zero-console standalone screenlens-host.exe (preferred) or falls
 * back to the V1 ELECTRON_RUN_AS_NODE=1 .cmd shim, and registers it across all
 * supported Chromium browsers in HKCU.
 */
async function installNativeHost() {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Native host auto-registration is currently Windows-only.' };
  }

  try {
    const installDir = getInstallDir();
    fs.mkdirSync(installDir, { recursive: true });

    let hostBinaryPath = null;
    let mode = 'exe';

    const srcExe = getSourceHostExePath();
    if (srcExe) {
      const exeDest = path.join(installDir, 'screenlens-host.exe');
      try {
        fs.copyFileSync(srcExe, exeDest);
      } catch (copyErr) {
        // If Chrome currently holds a lock on the running host.exe, keep existing binary.
        if (!fs.existsSync(exeDest)) throw copyErr;
        logger.warn('nativeHostInstaller', 'screenlens-host.exe in use; keeping existing copy.');
      }
      hostBinaryPath = exeDest;
    } else {
      mode = 'cmd-fallback';
      const sourceHostJs = getSourceHostScriptPath();
      if (!fs.existsSync(sourceHostJs)) {
        throw new Error(`Native host script missing at ${sourceHostJs}`);
      }
      const hostJsDest = path.join(installDir, 'host.js');
      fs.copyFileSync(sourceHostJs, hostJsDest);

      const cmdPath = path.join(installDir, 'screenlens-host.cmd');
      const cmdContent = [
        '@echo off',
        'setlocal',
        'set ELECTRON_RUN_AS_NODE=1',
        `"${process.execPath}" "${hostJsDest}" %*`,
        '',
      ].join('\r\n');
      fs.writeFileSync(cmdPath, cmdContent, 'utf8');
      hostBinaryPath = cmdPath;
    }

    const manifestPath = path.join(installDir, `${NATIVE_HOST_NAME}.json`);
    const manifest = {
      name: NATIVE_HOST_NAME,
      description: 'ScreenLens Native Messaging Host',
      path: hostBinaryPath,
      type: 'stdio',
      allowed_origins: [`chrome-extension://${EXTENSION_ID}/`],
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const browsers = [];
    for (const browser of BROWSER_REG_KEYS) {
      try {
        await regAddDefault(browser.key, manifestPath);
        browsers.push({ id: browser.id, name: browser.name, registered: true });
      } catch (err) {
        logger.warn('nativeHostInstaller', `Could not register for ${browser.name}`, err.message);
        browsers.push({ id: browser.id, name: browser.name, registered: false });
      }
    }

    logger.info('nativeHostInstaller', `Registered native host (${mode}) at ${manifestPath}`);

    return {
      ok: browsers.some((b) => b.registered),
      mode,
      manifestPath,
      hostBinaryPath,
      extensionId: EXTENSION_ID,
      extensionDir: getExtensionDirPath(),
      browsers,
    };
  } catch (err) {
    logger.error('nativeHostInstaller', 'Failed to install native host', err.message);
    return { ok: false, error: err.message };
  }
}

async function getNativeHostStatus() {
  const installDir = getInstallDir();
  const manifestPath = path.join(installDir, `${NATIVE_HOST_NAME}.json`);
  const manifestExists = fs.existsSync(manifestPath);

  let hostMode = 'unknown';
  if (manifestExists) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      hostMode = typeof parsed.path === 'string' && parsed.path.toLowerCase().endsWith('.exe')
        ? 'exe'
        : 'cmd-fallback';
    } catch {
      hostMode = 'unknown';
    }
  }

  const browsers = [];
  if (process.platform === 'win32') {
    for (const browser of BROWSER_REG_KEYS) {
      const val = await regQueryDefault(browser.key);
      browsers.push({
        id: browser.id,
        name: browser.name,
        registered: Boolean(manifestExists && val && val === manifestPath),
      });
    }
  }

  const chromeEntry = browsers.find((b) => b.id === 'chrome');
  return {
    installed: Boolean(manifestExists && (chromeEntry ? chromeEntry.registered : browsers.some((b) => b.registered))),
    hostMode,
    manifestPath,
    extensionId: EXTENSION_ID,
    extensionDir: getExtensionDirPath(),
    browsers,
  };
}

module.exports = {
  installNativeHost,
  getNativeHostStatus,
  getExtensionDirPath,
};
