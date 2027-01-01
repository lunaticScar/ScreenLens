'use strict';

const { Notification, app, clipboard, nativeImage, session } = require('electron');
const captureService = require('./captureService');
const { isBrowserRunning, launchBrowser } = require('./chromeLauncher');
const configStore = require('./configStore');
const {
  APP_NAME,
  COLD_LAUNCH_WAIT_MS,
  EXTENSION_ACK_TIMEOUT_MS,
  LENS_HOME_URL,
  UPLOAD_COMPLETE_TIMEOUT_MS,
} = require('./constants');
const { processCapture } = require('./imageProcessor');
const { registerIpcHandlers } = require('./ipcHandlers');
const logger = require('./logger');
const nativeBridgeServer = require('./nativeBridgeServer');
const { installNativeHost } = require('./nativeHostInstaller');
const { recognizeTextFromBuffer } = require('./ocrService');
const shortcutManager = require('./shortcutManager');
const transferServer = require('./transferServer');
const tray = require('./tray');
const windowManager = require('./windowManager');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.setAppUserModelId('com.screenlens.desktop');

function showNotification(title, body) {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: false }).show();
    }
  } catch (err) {
    logger.warn('notify', 'Failed to show notification', err.message);
  }
}

function syncTrayAndSettings() {
  const sStatus = shortcutManager.getStatus();
  const bStatus = nativeBridgeServer.getStatus();
  tray.updateMenu({
    shortcut: configStore.get('shortcut'),
    shortcutRegistered: sStatus.registered,
    extensionConnected: bStatus.connected,
  });
  windowManager.notifySettings('status:update', {
    shortcutStatus: sStatus,
    bridgeStatus: bStatus,
  });
}

function applyStartupSetting() {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: Boolean(configStore.get('launchAtStartup')) });
  } catch (err) {
    logger.warn('startup', 'Could not update login item setting', err.message);
  }
}

let isStartingCapture = false;
let lastShortcutAt = 0;
let settingsHiddenForCapture = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function restoreSettingsIfHiddenForCapture() {
  if (settingsHiddenForCapture) {
    settingsHiddenForCapture = false;
    windowManager.showSettingsIfCreated();
  }
}

async function startCaptureFlow() {
  const now = Date.now();
  // Guard against key-repeat or accidental double-trigger destroying an overlay mid-load.
  if (isStartingCapture || now - lastShortcutAt < 350) {
    return;
  }
  lastShortcutAt = now;

  if (windowManager.isOverlayOpen()) {
    windowManager.closeOverlays();
    captureService.clear();
    restoreSettingsIfHiddenForCapture();
    return;
  }

  isStartingCapture = true;
  try {
    // Hide the Settings dashboard before capturing so the user sees the full desktop.
    if (windowManager.hideSettings()) {
      settingsHiddenForCapture = true;
      await sleep(180);
    }

    const captures = await captureService.captureAllDisplays();
    await windowManager.openOverlays(captures, {
      confirmBeforeUpload: configStore.get('confirmBeforeUpload'),
    });
  } catch (err) {
    captureService.clear();
    restoreSettingsIfHiddenForCapture();
    logger.error('captureFlow', 'Failed to start screen capture', err.message);
    showNotification(APP_NAME, `Could not capture screen: ${err.message}`);
  } finally {
    isStartingCapture = false;
  }
}

function cancelCaptureFlow() {
  windowManager.closeOverlays();
  captureService.clear();
  restoreSettingsIfHiddenForCapture();
}

function copyPngToClipboard(pngBuffer) {
  const img = nativeImage.createFromBuffer(pngBuffer);
  if (!img.isEmpty()) {
    clipboard.writeImage(img);
    return true;
  }
  return false;
}

async function cropFromRect(rect) {
  const snapshot = captureService.getSnapshot(rect.displayId);
  if (!snapshot) {
    throw new Error('Display snapshot expired. Please capture again.');
  }

  const processed = await processCapture({
    sourceBuffer: snapshot.buffer,
    rect,
    scaleFactor: snapshot.display.scaleFactor || 1,
    outputFormat: configStore.get('outputFormat'),
    quality: configStore.get('quality'),
    maxEdgePx: configStore.get('maxEdgePx'),
  });

  return processed;
}

async function waitForExtensionAckOrConnect(jobId, initialTimeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;

    const finish = (outcome) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      nativeBridgeServer.removeListener('upload-status', onStatus);
      resolve(outcome);
    };

    const resetTimer = (ms) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        finish({ ok: false, state: 'timeout' });
      }, ms);
    };

    const onStatus = (msg) => {
      if (!msg || msg.id !== jobId) return;

      if (msg.state === 'fetching' || msg.state === 'uploading') {
        // Extension is actively processing this capture; allow full upload window.
        resetTimer(UPLOAD_COMPLETE_TIMEOUT_MS);
        return;
      }

      if (msg.state === 'opened') {
        finish({ ok: true, state: msg.state, strategy: msg.strategy });
      } else if (msg.state === 'error' || msg.state === 'fallback') {
        finish({
          ok: false,
          state: msg.state,
          message: msg.message,
          tabOpened: Boolean(msg.tabOpened),
        });
      }
    };

    resetTimer(initialTimeoutMs);
    nativeBridgeServer.on('upload-status', onStatus);
  });
}

async function handleClipboardFallback(pngBuffer, reason, openLensTab = true) {
  const copied = copyPngToClipboard(pngBuffer);
  if (openLensTab) {
    const preferred = configStore.get('preferredBrowser') || 'chrome';
    await launchBrowser(preferred, LENS_HOME_URL);
  }
  showNotification(
    APP_NAME,
    copied
      ? `${reason} Image copied to clipboard — press Ctrl+V in Google Lens.`
      : `${reason} Could not copy image to clipboard.`
  );
}

async function commitCaptureFlow(rect) {
  // Close overlay immediately so the desktop feels responsive.
  let processed;
  try {
    processed = await cropFromRect(rect);
  } finally {
    windowManager.closeOverlays();
    captureService.clear();
  }

  if (configStore.get('autoCopyOnUpload')) {
    copyPngToClipboard(processed.pngBuffer);
  }

  const job = transferServer.register({
    buffer: processed.uploadBuffer,
    mimeType: processed.mimeType,
    extension: processed.extension,
  });

  const query = typeof rect.query === 'string' ? rect.query.trim().slice(0, 500) : '';
  const controlJob = {
    id: job.id,
    url: job.url,
    token: job.token,
    mimeType: job.mimeType,
    filename: job.filename,
    sizeBytes: job.sizeBytes,
    width: processed.width,
    height: processed.height,
    query,
    expiresAt: job.expiresAt,
  };

  const wasConnected = nativeBridgeServer.isConnected();
  const ackPromise = waitForExtensionAckOrConnect(
    job.id,
    wasConnected ? EXTENSION_ACK_TIMEOUT_MS : COLD_LAUNCH_WAIT_MS
  );

  nativeBridgeServer.queueAndDispatch(controlJob);

  const preferredBrowser = configStore.get('preferredBrowser') || 'chrome';

  if (!wasConnected) {
    const running = await isBrowserRunning(preferredBrowser);
    if (!running && configStore.get('launchChromeIfClosed')) {
      logger.info('captureFlow', `Preferred browser (${preferredBrowser}) is not running; launching it.`);
      // Pass null so we do NOT open a duplicate plain Google Lens window/tab.
      // The browser extension will pull the pending capture on startup and open the results tab.
      const launchRes = await launchBrowser(preferredBrowser, null);
      if (!launchRes.ok && configStore.get('clipboardFallbackOnTimeout')) {
        transferServer.revoke(job.id);
        nativeBridgeServer.removePending(job.id);
        copyPngToClipboard(processed.pngBuffer);
        showNotification(APP_NAME, 'Preferred browser was not found. Image copied to clipboard.');
        return { ok: false, mode: 'clipboard', error: launchRes.error };
      }
    } else if (!running && !configStore.get('launchChromeIfClosed')) {
      transferServer.revoke(job.id);
      nativeBridgeServer.removePending(job.id);
      copyPngToClipboard(processed.pngBuffer);
      showNotification(APP_NAME, 'Browser is closed. Image copied to clipboard.');
      return { ok: false, mode: 'clipboard', error: 'Browser is not running.' };
    }
  }

  // Wait for extension confirmation asynchronously (do not block renderer close).
  ackPromise.then(async (outcome) => {
    if (outcome.ok) {
      settingsHiddenForCapture = false;
      logger.info(
        'captureFlow',
        `Upload handed off to Google Lens (${job.id}, strategy: ${outcome.strategy || 'default'})`
      );
      return;
    }

    transferServer.revoke(job.id);
    nativeBridgeServer.removePending(job.id);
    logger.warn(
      'captureFlow',
      `Extension handoff did not complete (${outcome.state}${outcome.tabOpened ? ', tab already open' : ''})`
    );

    if (configStore.get('clipboardFallbackOnTimeout')) {
      const reason =
        outcome.state === 'timeout'
          ? 'Chrome extension did not respond.'
          : outcome.message || 'Auto-upload could not complete.';
      await handleClipboardFallback(processed.pngBuffer, reason, !outcome.tabOpened);
    } else {
      showNotification(APP_NAME, 'Chrome extension did not respond.');
    }
    settingsHiddenForCapture = false;
  });

  return {
    ok: true,
    mode: wasConnected ? 'extension' : 'extension-waiting',
    width: processed.width,
    height: processed.height,
    sizeBytes: processed.sizeBytes,
  };
}

async function copyOnlyCaptureFlow(rect) {
  let processed;
  try {
    processed = await cropFromRect(rect);
  } finally {
    windowManager.closeOverlays();
    captureService.clear();
  }

  const copied = copyPngToClipboard(processed.pngBuffer);
  restoreSettingsIfHiddenForCapture();
  if (copied) {
    showNotification(APP_NAME, `Copied region (${processed.width}×${processed.height}) to clipboard.`);
  }
  return { ok: copied, mode: 'clipboard' };
}

async function extractTextCaptureFlow(rect) {
  const processed = await cropFromRect(rect);
  const ocr = await recognizeTextFromBuffer(processed.pngBuffer);
  if (!ocr.ok) {
    logger.warn('ocr', 'Text extraction failed', ocr.error);
    return { ok: false, error: ocr.error || 'Could not recognize text.' };
  }

  const text = (ocr.text || '').trim();
  if (text) {
    clipboard.writeText(text);
  }

  const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
  logger.info('ocr', `Extracted ${wordCount} words (${ocr.language || 'unknown'})`);
  return {
    ok: true,
    text,
    language: ocr.language || '',
    wordCount,
    lineCount: Array.isArray(ocr.lines) ? ocr.lines.length : 0,
  };
}

function tightenProductionCsp() {
  if (process.env.VITE_DEV_SERVER_URL) return;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders = { ...details.responseHeaders };
    responseHeaders['Content-Security-Policy'] = [
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self';",
    ];
    callback({ responseHeaders });
  });
}

app.on('second-instance', () => {
  windowManager.openSettings();
});

// Keep running in the tray even when all windows are closed.
app.on('window-all-closed', (event) => {
  event.preventDefault();
});

app.on('before-quit', () => {
  windowManager.setQuitting(true);
  app.isQuiting = true;
  shortcutManager.unregisterAll();
  windowManager.closeOverlays();
  captureService.clear();
  transferServer.stop();
  nativeBridgeServer.stop();
  tray.destroy();
});

app.whenReady().then(async () => {
  const userDataDir = app.getPath('userData');
  logger.init(userDataDir);
  configStore.init(userDataDir);
  tightenProductionCsp();
  applyStartupSetting();

  logger.info('app', 'Starting ScreenLens');

  await transferServer.start();
  await nativeBridgeServer.start();

  // Register lightweight V1 native messaging host shim in HKCU.
  await installNativeHost();

  nativeBridgeServer.on('connection-change', () => syncTrayAndSettings());

  shortcutManager.setHandler(() => {
    startCaptureFlow();
  });

  const configuredShortcut = configStore.get('shortcut');
  const regResult = shortcutManager.register(configuredShortcut);

  registerIpcHandlers({
    onCommitCapture: commitCaptureFlow,
    onCopyCapture: copyOnlyCaptureFlow,
    onExtractText: extractTextCaptureFlow,
    onCancelCapture: cancelCaptureFlow,
    onTriggerCapture: startCaptureFlow,
    onShortcutUpdated: () => {
      applyStartupSetting();
      syncTrayAndSettings();
    },
  });

  tray.create({
    onCapture: () => startCaptureFlow(),
    onOpenSettings: () => windowManager.openSettings(),
    onQuit: () => app.quit(),
  });

  syncTrayAndSettings();

  if (!regResult.ok) {
    showNotification(
      APP_NAME,
      `${regResult.error} Click the tray icon → Settings to pick another shortcut.`
    );
    windowManager.openSettings();
  } else {
    logger.info(
      'app',
      `ScreenLens ready. Running in system tray (press ${regResult.activeAccelerator} to capture). Do not open Vite dev URL in a browser.`
    );
    showNotification(
      APP_NAME,
      `Running in system tray. Press ${regResult.activeAccelerator} to capture.`
    );
    if (process.env.VITE_DEV_SERVER_URL) {
      windowManager.openSettings();
    }
  }
});
