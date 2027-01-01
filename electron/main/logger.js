'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_LOG_BYTES = 1024 * 1024; // 1 MB rotation cap

class Logger {
  constructor() {
    this.logFilePath = null;
  }

  init(userDataDir) {
    const dir = path.join(userDataDir, 'logs');
    try {
      fs.mkdirSync(dir, { recursive: true });
      this.logFilePath = path.join(dir, 'screenlens.log');
    } catch {
      this.logFilePath = null;
    }
  }

  _write(level, scope, message, meta) {
    const ts = new Date().toISOString();
    let line = `[${ts}] [${level}] [${scope}] ${message}`;
    if (meta !== undefined) {
      try {
        line += ` ${typeof meta === 'string' ? meta : JSON.stringify(meta)}`;
      } catch {
        line += ' [unserializable]';
      }
    }

    if (level === 'ERROR') {
      console.error(line);
    } else if (level === 'WARN') {
      console.warn(line);
    } else {
      console.log(line);
    }

    if (!this.logFilePath) return;

    try {
      if (fs.existsSync(this.logFilePath)) {
        const stat = fs.statSync(this.logFilePath);
        if (stat.size > MAX_LOG_BYTES) {
          const prev = `${this.logFilePath}.prev`;
          if (fs.existsSync(prev)) fs.unlinkSync(prev);
          fs.renameSync(this.logFilePath, prev);
        }
      }
      fs.appendFileSync(this.logFilePath, `${line}\n`, 'utf8');
    } catch {
      // Logging must never crash the desktop app.
    }
  }

  info(scope, msg, meta) {
    this._write('INFO', scope, msg, meta);
  }

  warn(scope, msg, meta) {
    this._write('WARN', scope, msg, meta);
  }

  error(scope, msg, meta) {
    this._write('ERROR', scope, msg, meta);
  }
}

module.exports = new Logger();
