'use strict';

const sharp = require('sharp');

const MIME_MAP = {
  webp: 'image/webp',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

const EXT_MAP = {
  webp: 'webp',
  jpeg: 'jpg',
  png: 'png',
};

function clampRect(rect, imageWidth, imageHeight, scaleFactor) {
  const sf = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;

  const rawLeft = Math.round(rect.x * sf);
  const rawTop = Math.round(rect.y * sf);
  const rawRight = Math.round((rect.x + rect.width) * sf);
  const rawBottom = Math.round((rect.y + rect.height) * sf);

  const left = Math.max(0, Math.min(imageWidth - 1, rawLeft));
  const top = Math.max(0, Math.min(imageHeight - 1, rawTop));
  const right = Math.max(left + 1, Math.min(imageWidth, rawRight));
  const bottom = Math.max(top + 1, Math.min(imageHeight, rawBottom));

  return {
    left,
    top,
    width: right - left,
    height: bottom - top,
  };
}

/**
 * Crops a raw PNG buffer using DIP coordinates and display scaleFactor,
 * optimizes the image for Google Lens upload, and also produces a PNG buffer
 * for clipboard fallback compatibility.
 */
async function processCapture({
  sourceBuffer,
  rect,
  scaleFactor,
  outputFormat = 'webp',
  quality = 90,
  maxEdgePx = 2048,
}) {
  if (!Buffer.isBuffer(sourceBuffer) || sourceBuffer.length === 0) {
    throw new Error('Missing capture source buffer.');
  }

  const base = sharp(sourceBuffer);
  const meta = await base.metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Unable to read source screenshot dimensions.');
  }

  const extractRegion = clampRect(rect, meta.width, meta.height, scaleFactor);
  if (extractRegion.width < 8 || extractRegion.height < 8) {
    throw new Error('Selected region is too small (minimum 8×8 px).');
  }

  const cropped = sharp(sourceBuffer).extract(extractRegion);

  // Produce a clipboard-safe PNG buffer before lossy re-encoding.
  const pngBuffer = await cropped.clone().png({ compressionLevel: 6 }).toBuffer();

  const fmt = MIME_MAP[outputFormat] ? outputFormat : 'webp';
  let pipeline = cropped.clone();

  if (Math.max(extractRegion.width, extractRegion.height) > maxEdgePx) {
    pipeline = pipeline.resize({
      width: maxEdgePx,
      height: maxEdgePx,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  if (fmt === 'webp') {
    pipeline = pipeline.webp({ quality, effort: 4 });
  } else if (fmt === 'jpeg') {
    pipeline = pipeline.jpeg({ quality, mozjpeg: true });
  } else {
    pipeline = pipeline.png({ compressionLevel: 6 });
  }

  // Sharp strips EXIF/metadata by default unless .withMetadata() is called.
  const { data: uploadBuffer, info } = await pipeline.toBuffer({ resolveWithObject: true });

  return {
    uploadBuffer,
    pngBuffer,
    mimeType: MIME_MAP[fmt],
    extension: EXT_MAP[fmt],
    width: info.width,
    height: info.height,
    sizeBytes: uploadBuffer.length,
    cropRegion: extractRegion,
  };
}

module.exports = {
  processCapture,
  clampRect,
};
