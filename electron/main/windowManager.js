'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, app } = require('electron');
const logger = require('./logger');

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || '';

function resolveIconPath() {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'resources', 'icon.png'),
    path.resolve(__dirname, '..', '..', 'resources', 'icon.png'),
  ];
  for (const p of candidates) {
    if (p && fs.existsSync(p)) return p;
  }
  return undefined;
}

function getEntryUrl(htmlFile) {
  if (DEV_SERVER_URL) {
    return `${DEV_SERVER_URL.replace(/\/$/, '')}/${htmlFile}`;
  }
  return null;
}

function getEntryFilePath(htmlFile) {
  return path.resolve(__dirname, '..', '..', 'dist', htmlFile);
}

function applyNavigationGuards(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const allowedDev = DEV_SERVER_URL && targetUrl.startsWith(DEV_SERVER_URL);
    const allowedFile = targetUrl.startsWith('file://');
    if (!allowedDev && !allowedFile) {
      event.preventDefault();
      logger.warn('windowManager', `Blocked navigation to ${targetUrl}`);
    }
  });
}

class WindowManager {
  constructor() {
    /** @type {BrowserWindow[]} */
    this.overlayWindows = [];
    /** @type {BrowserWindow | null} */
    this.settingsWindow = null;
    this.isQuitting = false;
  }

  setQuitting(flag) {
    this.isQuitting = Boolean(flag);
  }

  isOverlayOpen() {
    return this.overlayWindows.length > 0;
  }

  /**
   * Opens one frameless, transparent, always-on-top overlay per display.
   * Each window gets a frozen snapshot of its own display to avoid Windows
   * mixed-DPI multi-monitor coordinate bugs.
   */
  async openOverlays(displayCaptures, options) {
    this.closeOverlays();

    const preloadPath = path.resolve(__dirname, '..', 'preload', 'overlayPreload.js');
    const devUrl = getEntryUrl('overlay.html');
    const prodFile = getEntryFilePath('overlay.html');

    const loadPromises = displayCaptures.map((capture) => {
      const win = new BrowserWindow({
        x: capture.bounds.x,
        y: capture.bounds.y,
        width: capture.bounds.width,
        height: capture.bounds.height,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        closable: true,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        backgroundColor: '#00000000',
        hasShadow: false,
        enableLargerThanScreen: true,
        webPreferences: {
          preload: preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          spellcheck: false,
        },
      });

      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      applyNavigationGuards(win);

      this.overlayWindows.push(win);

      return new Promise((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
          if (errorCode === -3 || win.isDestroyed()) return; // ERR_ABORTED during close
          logger.error(
            'windowManager',
            `Overlay did-fail-load (${errorCode}: ${errorDescription}) for ${validatedURL}`
          );
        });

        win.webContents.on('render-process-gone', (_event, details) => {
          logger.error('windowManager', 'Overlay render process gone', details);
        });

        win.webContents.once('did-finish-load', () => {
          if (!win.isDestroyed()) {
            win.webContents.send('capture:init', {
              displayId: capture.displayId,
              bounds: capture.bounds,
              scaleFactor: capture.scaleFactor,
              imageWidth: capture.imageWidth,
              imageHeight: capture.imageHeight,
              dataUrl: capture.dataUrl,
              confirmBeforeUpload: options.confirmBeforeUpload,
            });
            win.show();
            win.focus();
          }
          done();
        });

        win.once('closed', () => {
          this.overlayWindows = this.overlayWindows.filter((w) => w !== win);
          done();
        });

        const loadFallbackFile = () => {
          if (win.isDestroyed()) {
            done();
            return;
          }
          if (!fs.existsSync(prodFile)) {
            done();
            return;
          }
          logger.warn('windowManager', 'Falling back to built dist/overlay.html');
          win.loadFile(prodFile).catch((fallbackErr) => {
            if (!win.isDestroyed() && fallbackErr.code !== 'ERR_ABORTED') {
              logger.error('windowManager', 'Failed to load fallback overlay file', fallbackErr.message);
            }
            done();
          });
        };

        if (devUrl) {
          win.loadURL(devUrl).catch((err) => {
            if (win.isDestroyed() || err.code === 'ERR_ABORTED') {
              done();
              return;
            }
            logger.error('windowManager', 'Failed to load overlay dev URL', err.message);
            loadFallbackFile();
          });
        } else {
          win.loadFile(prodFile).catch((err) => {
            if (!win.isDestroyed() && err.code !== 'ERR_ABORTED') {
              logger.error('windowManager', 'Failed to load overlay file', err.message);
            }
            done();
          });
        }
      });
    });

    await Promise.all(loadPromises);
  }

  closeOverlays() {
    const existing = [...this.overlayWindows];
    this.overlayWindows = [];
    for (const win of existing) {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }

  isSettingsVisible() {
    return Boolean(
      this.settingsWindow &&
        !this.settingsWindow.isDestroyed() &&
        this.settingsWindow.isVisible()
    );
  }

  hideSettings() {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed() && this.settingsWindow.isVisible()) {
      this.settingsWindow.hide();
      return true;
    }
    return false;
  }

  showSettingsIfCreated() {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.show();
      this.settingsWindow.focus();
    }
  }

  openSettings() {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.show();
      this.settingsWindow.focus();
      return this.settingsWindow;
    }

    const preloadPath = path.resolve(__dirname, '..', 'preload', 'settingsPreload.js');
    const win = new BrowserWindow({
      width: 720,
      height: 600,
      minWidth: 640,
      minHeight: 520,
      show: false,
      title: 'ScreenLens Settings',
      icon: resolveIconPath(),
      backgroundColor: '#020617',
      autoHideMenuBar: true,
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
      },
    });

    applyNavigationGuards(win);

    win.once('ready-to-show', () => {
      win.show();
      win.focus();
    });

    win.on('close', (event) => {
      if (!this.isQuitting && !app.isQuiting) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.settingsWindow = null;
    });

    const devUrl = getEntryUrl('index.html');
    if (devUrl) {
      win.loadURL(devUrl).catch((err) => {
        logger.error('windowManager', 'Failed to load settings dev URL', err.message);
      });
    } else {
      win.loadFile(getEntryFilePath('index.html')).catch((err) => {
        logger.error('windowManager', 'Failed to load settings file', err.message);
      });
    }

    this.settingsWindow = win;
    return win;
  }

  notifySettings(channel, payload) {
    if (this.settingsWindow && !this.settingsWindow.isDestroyed()) {
      this.settingsWindow.webContents.send(channel, payload);
    }
  }

  isTrustedSender(webContents) {
    const url = webContents.getURL() || '';
    if (DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL)) return true;
    if (url.startsWith('file://')) {
      const distDir = path.resolve(__dirname, '..', '..', 'dist').replace(/\\/g, '/').toLowerCase();
      return url.replace(/\\/g, '/').toLowerCase().includes(distDir);
    }
    return false;
  }
}

module.exports = new WindowManager();
