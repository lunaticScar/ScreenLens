'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_CS = path.join(__dirname, 'ScreenLensHost.cs');
const OUTPUT_EXE = path.join(__dirname, 'screenlens-host.exe');

function findCsc() {
  const winDir = process.env.WINDIR || 'C:\\Windows';
  const candidates = [
    path.join(winDir, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
    path.join(winDir, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function build() {
  if (process.platform !== 'win32') {
    console.log('[build-host] Skipping Windows native host build on non-Windows platform.');
    return;
  }
  const csc = findCsc();
  if (!csc) {
    console.warn('[build-host] csc.exe not found; runtime will fall back to screenlens-host.cmd.');
    return;
  }

  console.log(`[build-host] Compiling ${path.relative(ROOT, SOURCE_CS)} with ${csc}...`);
  execFileSync(
    csc,
    [
      '/nologo',
      '/optimize+',
      '/target:winexe',
      `/out:${OUTPUT_EXE}`,
      SOURCE_CS,
    ],
    { stdio: 'inherit' }
  );
  const stat = fs.statSync(OUTPUT_EXE);
  console.log(`[build-host] Built ${path.relative(ROOT, OUTPUT_EXE)} (${stat.size} bytes, zero-console winexe)`);
}

build();
