'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const EXT_DIR = path.join(ROOT, 'extension');
const RELEASE_DIR = path.join(ROOT, 'release');

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const zipName = `screenlens-extension-v${pkg.version}.zip`;
  const zipPath = path.join(RELEASE_DIR, zipName);

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'screenlens-ext-stage-'));

  try {
    fs.cpSync(EXT_DIR, stageDir, { recursive: true });

    // Chrome Web Store rejects a pinned "key" on new uploads; strip it only in
    // the release staging copy while keeping it in extension/manifest.json for dev.
    const manifestPath = path.join(stageDir, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    delete manifest.key;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    if (fs.existsSync(zipPath)) {
      fs.unlinkSync(zipPath);
    }

    if (process.platform === 'win32') {
      const psScript = [
        'Add-Type -AssemblyName System.IO.Compression.FileSystem',
        `[System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}')`,
      ].join('; ');
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { stdio: 'inherit' }
      );
    } else {
      execFileSync('zip', ['-r', zipPath, '.'], { cwd: stageDir, stdio: 'inherit' });
    }

    const stat = fs.statSync(zipPath);
    console.log(`[ext:zip] Created ${path.relative(ROOT, zipPath)} (${stat.size} bytes)`);
    console.log('[ext:zip] Note: After first Chrome Web Store upload, update EXTENSION_ID in electron/main/constants.js to your store-assigned ID.');
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

main();
