'use strict';

const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const logger = require('./logger');

function resolveOcrScriptPath() {
  const unpacked = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'electron', 'main', 'ocr.ps1');
  if (fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, 'ocr.ps1');
}

/**
 * Runs offline Windows.Media.Ocr against an in-memory PNG buffer.
 * Writes a short-lived temp file strictly for WinRT StorageFile decoding and
 * deletes it immediately in finally so captures never persist on disk.
 */
async function recognizeTextFromBuffer(pngBuffer) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Built-in OCR is currently Windows 10/11 only.' };
  }
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length === 0) {
    return { ok: false, error: 'Empty image buffer.' };
  }

  const scriptPath = resolveOcrScriptPath();
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, error: `OCR script not found at ${scriptPath}` };
  }

  const tmpFile = path.join(os.tmpdir(), `screenlens-ocr-${crypto.randomUUID()}.png`);

  try {
    // Upscale tiny crops so small UI labels recognize reliably with Windows OCR.
    const meta = await sharp(pngBuffer).metadata();
    let pipeline = sharp(pngBuffer).flatten({ background: '#ffffff' });
    if (meta.height && meta.height < 90) {
      const scale = Math.min(3, Math.ceil(120 / meta.height));
      pipeline = pipeline.resize({
        width: Math.round((meta.width || 100) * scale),
        height: Math.round(meta.height * scale),
        kernel: 'lanczos3',
      });
    }
    const prepared = await pipeline.png().toBuffer();
    fs.writeFileSync(tmpFile, prepared);

    const output = await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-ImagePath',
          tmpFile,
        ],
        {
          windowsHide: true,
          timeout: 15000,
          maxBuffer: 4 * 1024 * 1024,
          encoding: 'utf8',
        },
        (err, stdout, stderr) => {
          if (err && !stdout) {
            resolve({ ok: false, error: stderr || err.message });
            return;
          }
          try {
            const trimmed = String(stdout || '').trim();
            const parsed = JSON.parse(trimmed);
            resolve(parsed);
          } catch (parseErr) {
            resolve({ ok: false, error: `Failed to parse OCR response: ${parseErr.message}` });
          }
        }
      );
    });

    return output;
  } catch (err) {
    logger.error('ocr', 'OCR failed', err.message);
    return { ok: false, error: err.message };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

module.exports = {
  recognizeTextFromBuffer,
};
