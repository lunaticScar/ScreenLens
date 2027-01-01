'use strict';

const { clipboard, ipcMain, shell } = require('electron');
const { listAvailableBrowsers } = require('./chromeLauncher');
const configStore = require('./configStore');
const { SHORTCUT_FALLBACKS } = require('./constants');
const logger = require('./logger');
const nativeBridgeServer = require('./nativeBridgeServer');
const {
  getExtensionDirPath,
  getNativeHostStatus,
  installNativeHost,
} = require('./nativeHostInstaller');
const shortcutManager = require('./shortcutManager');
const windowManager = require('./windowManager');

function assertTrusted(event) {
  if (!windowManager.isTrustedSender(event.sender)) {
    throw new Error('Unauthorized IPC sender.');
  }
}

function validateRectPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid capture payload.');
  }
  const displayId = String(payload.displayId || '');
  const x = Number(payload.x);
  const y = Number(payload.y);
  const width = Number(payload.width);
  const height = Number(payload.height);

  if (!displayId || ![x, y, width, height].every(Number.isFinite)) {
    throw new Error('Capture rectangle contains invalid numbers.');
  }
  if (width < 4 || height < 4) {
    throw new Error('Capture rectangle is too small.');
  }
  const query =
    typeof payload.query === 'string' ? payload.query.trim().slice(0, 500) : '';
  return { displayId, x, y, width, height, query };
}

function registerIpcHandlers({
  onCommitCapture,
  onCopyCapture,
  onExtractText,
  onCancelCapture,
  onTriggerCapture,
  onShortcutUpdated,
}) {
  // --- Overlay IPC ---
  ipcMain.handle('capture:commit', async (event, payload) => {
    assertTrusted(event);
    const rect = validateRectPayload(payload);
    return onCommitCapture(rect);
  });

  ipcMain.handle('capture:copy-only', async (event, payload) => {
    assertTrusted(event);
    const rect = validateRectPayload(payload);
    return onCopyCapture(rect);
  });

  ipcMain.handle('capture:extract-text', async (event, payload) => {
    assertTrusted(event);
    const rect = validateRectPayload(payload);
    return onExtractText(rect);
  });

  ipcMain.handle('clipboard:write-text', (event, text) => {
    assertTrusted(event);
    if (typeof text !== 'string') {
      throw new Error('Invalid text payload.');
    }
    clipboard.writeText(text);
    return { ok: true };
  });

  ipcMain.on('capture:cancel', (event) => {
    try {
      assertTrusted(event);
    } catch {
      return;
    }
    onCancelCapture();
  });

  // --- Settings IPC ---
  ipcMain.handle('settings:get', async (event) => {
    assertTrusted(event);
    const nativeHost = await getNativeHostStatus();
    const availableBrowsers = await listAvailableBrowsers();
    return {
      config: configStore.getAll(),
      shortcutStatus: shortcutManager.getStatus(),
      shortcutFallbacks: SHORTCUT_FALLBACKS,
      bridgeStatus: nativeBridgeServer.getStatus(),
      nativeHost,
      availableBrowsers,
    };
  });

  ipcMain.handle('settings:update', async (event, patch) => {
    assertTrusted(event);
    if (!patch || typeof patch !== 'object') {
      throw new Error('Invalid settings patch.');
    }
    const updated = configStore.update(patch);
    if (onShortcutUpdated) onShortcutUpdated();
    return { config: updated };
  });

  ipcMain.handle('shortcut:rebind', async (event, accelerator) => {
    assertTrusted(event);
    if (typeof accelerator !== 'string' || !accelerator.trim()) {
      return { ok: false, error: 'Shortcut cannot be empty.' };
    }
    const res = shortcutManager.register(accelerator.trim());
    if (res.ok) {
      configStore.update({ shortcut: res.activeAccelerator });
    }
    if (onShortcutUpdated) onShortcutUpdated();
    return {
      ...res,
      config: configStore.getAll(),
      shortcutStatus: shortcutManager.getStatus(),
    };
  });

  ipcMain.handle('chrome:check-status', async (event) => {
    assertTrusted(event);
    nativeBridgeServer.ping();
    const nativeHost = await getNativeHostStatus();
    return {
      bridgeStatus: nativeBridgeServer.getStatus(),
      nativeHost,
    };
  });

  ipcMain.handle('native-host:repair', async (event) => {
    assertTrusted(event);
    const result = await installNativeHost();
    const nativeHost = await getNativeHostStatus();
    return { ...result, nativeHost };
  });

  ipcMain.handle('extension:open-folder', async (event) => {
    assertTrusted(event);
    const extDir = getExtensionDirPath();
    const err = await shell.openPath(extDir);
    if (err) {
      logger.warn('ipc', `Failed to open extension directory: ${err}`);
      return { ok: false, error: err };
    }
    return { ok: true, path: extDir };
  });

  ipcMain.handle('capture:trigger', async (event) => {
    assertTrusted(event);
    if (onTriggerCapture) {
      setTimeout(() => onTriggerCapture(), 20);
    }
    return { ok: true };
  });
}

module.exports = {
  registerIpcHandlers,
};
