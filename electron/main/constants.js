'use strict';

const os = require('node:os');
const path = require('node:path');

const APP_NAME = 'ScreenLens';
const NATIVE_HOST_NAME = 'com.screenlens.host';
const EXTENSION_ID = 'pphkklkclcanichidbjocmiepmhklagm';
const LENS_HOME_URL = 'https://lens.google.com/';
const LENS_UPLOAD_URL = 'https://lens.google.com/v3/upload';

function getSafePipeName() {
  const user = (os.userInfo().username || 'user')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 32);
  if (process.platform === 'win32') {
    return `\\\\.\\pipe\\screenlens-ipc-${user}`;
  }
  return path.join(os.tmpdir(), `screenlens-ipc-${user}.sock`);
}

const DEFAULT_CONFIG = Object.freeze({
  shortcut: 'Alt+Space',
  confirmBeforeUpload: true,
  preferredBrowser: 'chrome', // 'chrome' | 'edge' | 'brave' | 'vivaldi' | 'system'
  outputFormat: 'webp', // 'webp' | 'jpeg' | 'png'
  quality: 90,
  maxEdgePx: 2048,
  launchChromeIfClosed: true,
  clipboardFallbackOnTimeout: true,
  autoCopyOnUpload: false,
  launchAtStartup: false,
  onboardingDismissed: false,
});

const SHORTCUT_FALLBACKS = Object.freeze([
  'Alt+Space',
  'Alt+Shift+S',
  'CommandOrControl+Shift+L',
  'CommandOrControl+Alt+S',
]);

module.exports = {
  APP_NAME,
  NATIVE_HOST_NAME,
  EXTENSION_ID,
  LENS_HOME_URL,
  LENS_UPLOAD_URL,
  PIPE_NAME: getSafePipeName(),
  DEFAULT_CONFIG,
  SHORTCUT_FALLBACKS,
  TRANSFER_TTL_MS: 60 * 1000,
  EXTENSION_ACK_TIMEOUT_MS: 5000,
  UPLOAD_COMPLETE_TIMEOUT_MS: 18000,
  COLD_LAUNCH_WAIT_MS: 15000,
};
