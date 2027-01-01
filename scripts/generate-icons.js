'use strict';

const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const RESOURCES_DIR = path.join(ROOT, 'resources');
const EXT_ICONS_DIR = path.join(ROOT, 'extension', 'icons');

const ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="50%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#a855f7"/>
    </linearGradient>
  </defs>
  <rect x="8" y="8" width="240" height="240" rx="56" fill="url(#bg)"/>
  <!-- Viewfinder corners -->
  <path d="M56 96 V72 A16 16 0 0 1 72 56 H96" fill="none" stroke="url(#accent)" stroke-width="14" stroke-linecap="round"/>
  <path d="M160 56 H184 A16 16 0 0 1 200 72 V96" fill="none" stroke="url(#accent)" stroke-width="14" stroke-linecap="round"/>
  <path d="M200 160 V184 A16 16 0 0 1 184 200 H160" fill="none" stroke="url(#accent)" stroke-width="14" stroke-linecap="round"/>
  <path d="M96 200 H72 A16 16 0 0 1 56 184 V160" fill="none" stroke="url(#accent)" stroke-width="14" stroke-linecap="round"/>
  <!-- Lens ring -->
  <circle cx="128" cy="128" r="36" fill="none" stroke="#f8fafc" stroke-width="12"/>
  <circle cx="128" cy="128" r="14" fill="#38bdf8"/>
  <circle cx="170" cy="86" r="8" fill="#a855f7"/>
</svg>
`;

async function generate() {
  fs.mkdirSync(RESOURCES_DIR, { recursive: true });
  fs.mkdirSync(EXT_ICONS_DIR, { recursive: true });

  const svgBuffer = Buffer.from(ICON_SVG);

  await sharp(svgBuffer).resize(256, 256).png().toFile(path.join(RESOURCES_DIR, 'icon.png'));
  await sharp(svgBuffer).resize(32, 32).png().toFile(path.join(RESOURCES_DIR, 'tray-icon.png'));

  for (const size of [16, 32, 48, 128]) {
    await sharp(svgBuffer)
      .resize(size, size)
      .png()
      .toFile(path.join(EXT_ICONS_DIR, `icon-${size}.png`));
  }

  console.log('[icons] Generated ScreenLens icons in resources/ and extension/icons/');
}

generate().catch((err) => {
  console.error('[icons] Failed to generate icons:', err);
  process.exit(1);
});
