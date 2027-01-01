'use strict';

const { desktopCapturer, screen } = require('electron');
const logger = require('./logger');

class CaptureService {
  constructor() {
    /** @type {Map<string, { display: Electron.Display, buffer: Buffer, width: number, height: number }>} */
    this.snapshots = new Map();
  }

  /**
   * Captures every connected display into memory BEFORE overlays open so
   * menus/tooltips stay frozen and overlays never appear in captures.
   */
  async captureAllDisplays() {
    this.clear();

    const displays = screen.getAllDisplays();
    if (!displays.length) {
      throw new Error('No displays detected.');
    }

    // Request maximum physical resolution across connected displays.
    let maxW = 0;
    let maxH = 0;
    for (const d of displays) {
      const sf = d.scaleFactor || 1;
      maxW = Math.max(maxW, Math.round(d.bounds.width * sf));
      maxH = Math.max(maxH, Math.round(d.bounds.height * sf));
    }

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.max(1, maxW), height: Math.max(1, maxH) },
      fetchWindowIcons: false,
    });

    if (!sources.length) {
      throw new Error('desktopCapturer returned no screen sources.');
    }

    const sourceByDisplayId = new Map();
    for (const src of sources) {
      if (src.display_id) {
        sourceByDisplayId.set(String(src.display_id), src);
      }
    }

    const result = [];
    for (let i = 0; i < displays.length; i += 1) {
      const display = displays[i];
      const displayId = String(display.id);
      const source = sourceByDisplayId.get(displayId) || sources[i] || sources[0];

      const size = source.thumbnail.getSize();
      if (!size.width || !size.height) {
        logger.warn('capture', `Empty thumbnail for display ${displayId}`);
        continue;
      }

      const buffer = source.thumbnail.toPNG();
      const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`;

      this.snapshots.set(displayId, {
        display,
        buffer,
        width: size.width,
        height: size.height,
      });

      result.push({
        displayId,
        bounds: display.bounds,
        scaleFactor: display.scaleFactor || 1,
        imageWidth: size.width,
        imageHeight: size.height,
        dataUrl,
      });
    }

    if (!result.length) {
      throw new Error('Failed to capture any display frame.');
    }

    return result;
  }

  getSnapshot(displayId) {
    return this.snapshots.get(String(displayId)) || null;
  }

  clear() {
    this.snapshots.clear();
  }
}

module.exports = new CaptureService();
