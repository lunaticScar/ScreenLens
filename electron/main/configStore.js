'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_CONFIG } = require('./constants');
const logger = require('./logger');

const ALLOWED_FORMATS = new Set(['webp', 'jpeg', 'png']);
const ALLOWED_BROWSERS = new Set(['chrome', 'edge', 'brave', 'vivaldi', 'system']);

function sanitizeConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  const shortcut =
    typeof src.shortcut === 'string' && src.shortcut.trim().length > 0 && src.shortcut.length <= 64
      ? src.shortcut.trim()
      : DEFAULT_CONFIG.shortcut;

  const preferredBrowser = ALLOWED_BROWSERS.has(src.preferredBrowser)
    ? src.preferredBrowser
    : DEFAULT_CONFIG.preferredBrowser;

  const outputFormat = ALLOWED_FORMATS.has(src.outputFormat)
    ? src.outputFormat
    : DEFAULT_CONFIG.outputFormat;

  const rawQuality = Number(src.quality);
  const quality = Number.isFinite(rawQuality)
    ? Math.min(100, Math.max(50, Math.round(rawQuality)))
    : DEFAULT_CONFIG.quality;

  const rawMaxEdge = Number(src.maxEdgePx);
  const maxEdgePx = Number.isFinite(rawMaxEdge)
    ? Math.min(4096, Math.max(640, Math.round(rawMaxEdge)))
    : DEFAULT_CONFIG.maxEdgePx;

  return {
    shortcut,
    confirmBeforeUpload:
      typeof src.confirmBeforeUpload === 'boolean'
        ? src.confirmBeforeUpload
        : DEFAULT_CONFIG.confirmBeforeUpload,
    preferredBrowser,
    outputFormat,
    quality,
    maxEdgePx,
    launchChromeIfClosed:
      typeof src.launchChromeIfClosed === 'boolean'
        ? src.launchChromeIfClosed
        : DEFAULT_CONFIG.launchChromeIfClosed,
    clipboardFallbackOnTimeout:
      typeof src.clipboardFallbackOnTimeout === 'boolean'
        ? src.clipboardFallbackOnTimeout
        : DEFAULT_CONFIG.clipboardFallbackOnTimeout,
    autoCopyOnUpload:
      typeof src.autoCopyOnUpload === 'boolean'
        ? src.autoCopyOnUpload
        : DEFAULT_CONFIG.autoCopyOnUpload,
    launchAtStartup:
      typeof src.launchAtStartup === 'boolean'
        ? src.launchAtStartup
        : DEFAULT_CONFIG.launchAtStartup,
    onboardingDismissed:
      typeof src.onboardingDismissed === 'boolean'
        ? src.onboardingDismissed
        : DEFAULT_CONFIG.onboardingDismissed,
  };
}

class ConfigStore {
  constructor() {
    this.filePath = null;
    this.data = { ...DEFAULT_CONFIG };
  }

  init(userDataDir) {
    fs.mkdirSync(userDataDir, { recursive: true });
    this.filePath = path.join(userDataDir, 'config.json');
    this.load();
  }

  load() {
    if (!this.filePath || !fs.existsSync(this.filePath)) {
      this.data = { ...DEFAULT_CONFIG };
      return this.getAll();
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = sanitizeConfig(parsed);
    } catch (err) {
      logger.warn('config', 'Failed to parse config.json, reverting to defaults', err.message);
      this.data = { ...DEFAULT_CONFIG };
    }
    return this.getAll();
  }

  save() {
    if (!this.filePath) return;
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    const content = JSON.stringify(this.data, null, 2);
    try {
      fs.writeFileSync(tmpPath, content, 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch (err) {
      logger.error('config', 'Failed to persist config atomically', err.message);
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
    }
  }

  getAll() {
    return { ...this.data };
  }

  get(key) {
    return this.data[key];
  }

  update(patch) {
    if (!patch || typeof patch !== 'object') {
      return this.getAll();
    }
    const allowedPatch = {};
    for (const key of Object.keys(DEFAULT_CONFIG)) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        allowedPatch[key] = patch[key];
      }
    }
    this.data = sanitizeConfig({ ...this.data, ...allowedPatch });
    this.save();
    return this.getAll();
  }
}

module.exports = new ConfigStore();
