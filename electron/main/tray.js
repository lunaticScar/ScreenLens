'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { Menu, Tray, nativeImage } = require('electron');

function loadTrayImage() {
  const candidates = [
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'resources', 'tray-icon.png'),
    path.resolve(__dirname, '..', '..', 'resources', 'tray-icon.png'),
    path.resolve(__dirname, '..', '..', 'resources', 'icon.png'),
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    }
  }
  return nativeImage.createEmpty();
}

class TrayController {
  constructor() {
    this.tray = null;
  }

  create({ onCapture, onOpenSettings, onQuit }) {
    this.onCapture = onCapture;
    this.onOpenSettings = onOpenSettings;
    this.onQuit = onQuit;

    const icon = loadTrayImage();
    this.tray = new Tray(icon);
    this.tray.setToolTip('ScreenLens');
    this.tray.on('click', () => {
      if (this.onCapture) this.onCapture();
    });

    this.updateMenu({
      shortcut: 'Alt+Space',
      shortcutRegistered: false,
      extensionConnected: false,
    });
  }

  updateMenu({ shortcut, shortcutRegistered, extensionConnected }) {
    if (!this.tray) return;

    const shortcutLabel = shortcutRegistered ? shortcut : `${shortcut} (unavailable)`;
    const extLabel = extensionConnected ? 'Chrome Extension: Connected' : 'Chrome Extension: Disconnected';

    const menu = Menu.buildFromTemplate([
      {
        label: `Capture Screen (${shortcutLabel})`,
        click: () => this.onCapture && this.onCapture(),
      },
      { type: 'separator' },
      {
        label: extLabel,
        enabled: false,
      },
      {
        label: 'Settings...',
        click: () => this.onOpenSettings && this.onOpenSettings(),
      },
      { type: 'separator' },
      {
        label: 'Quit ScreenLens',
        click: () => this.onQuit && this.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
    this.tray.setToolTip(
      `ScreenLens — ${shortcutRegistered ? shortcut : 'shortcut conflict'} | ${
        extensionConnected ? 'Chrome ready' : 'Extension offline'
      }`
    );
  }

  destroy() {
    if (this.tray) {
      this.tray.destroy();
      this.tray = null;
    }
  }
}

module.exports = new TrayController();
