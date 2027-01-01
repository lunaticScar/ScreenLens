'use strict';

const { globalShortcut } = require('electron');
const logger = require('./logger');

class ShortcutManager {
  constructor() {
    this.activeAccelerator = null;
    this.lastError = null;
    this.handler = null;
  }

  setHandler(fn) {
    this.handler = fn;
  }

  register(accelerator) {
    const clean = typeof accelerator === 'string' ? accelerator.trim() : '';
    if (!clean) {
      return { ok: false, accelerator: clean, error: 'Shortcut cannot be empty.' };
    }

    const previous = this.activeAccelerator;
    if (previous) {
      try {
        globalShortcut.unregister(previous);
      } catch {
        // ignore
      }
      this.activeAccelerator = null;
    }

    try {
      const ok = globalShortcut.register(clean, () => {
        if (typeof this.handler === 'function') {
          this.handler();
        }
      });

      if (!ok) {
        const msg = `Could not register "${clean}". Another app or Windows may already be using it.`;
        this.lastError = msg;
        logger.warn('shortcut', msg);

        // Attempt to restore previous shortcut if it was different.
        if (previous && previous !== clean) {
          const restored = globalShortcut.register(previous, () => {
            if (typeof this.handler === 'function') {
              this.handler();
            }
          });
          if (restored) {
            this.activeAccelerator = previous;
          }
        }
        return {
          ok: false,
          accelerator: clean,
          activeAccelerator: this.activeAccelerator,
          error: msg,
        };
      }

      this.activeAccelerator = clean;
      this.lastError = null;
      logger.info('shortcut', `Registered global shortcut: ${clean}`);
      return { ok: true, accelerator: clean, activeAccelerator: clean, error: null };
    } catch (err) {
      const msg = `Invalid shortcut "${clean}": ${err.message}`;
      this.lastError = msg;
      logger.warn('shortcut', msg);
      if (previous && previous !== clean) {
        try {
          if (globalShortcut.register(previous, () => this.handler && this.handler())) {
            this.activeAccelerator = previous;
          }
        } catch {
          // ignore
        }
      }
      return {
        ok: false,
        accelerator: clean,
        activeAccelerator: this.activeAccelerator,
        error: msg,
      };
    }
  }

  getStatus() {
    return {
      activeAccelerator: this.activeAccelerator,
      registered: Boolean(this.activeAccelerator),
      lastError: this.lastError,
    };
  }

  unregisterAll() {
    try {
      globalShortcut.unregisterAll();
    } catch {
      // ignore
    }
    this.activeAccelerator = null;
  }
}

module.exports = new ShortcutManager();
