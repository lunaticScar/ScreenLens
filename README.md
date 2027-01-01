# ScreenLens (V1)

A lightweight, local-first Windows 10/11 desktop utility for:
- **Google Lens Visual Search** — select any screen region, confirm, and upload via your existing Chrome/Edge/Brave/Vivaldi session.
- **Select Text (Offline OCR)** — instant offline text extraction powered by built-in Windows 10/11 OCR (`Windows.Media.Ocr`), with an interactive text preview modal to highlight & copy any subset of words.

- **Stack:** Electron (CommonJS) · React · Vite · Tailwind CSS v4 · Sharp · Zero-console C# Native Messaging Host (`.exe`) · Chrome MV3 Extension
- **Zero cloud backend, zero authentication, zero telemetry.**

---

## Development Setup

```powershell
# 1. Install dependencies
npm.cmd install

# 2. Compile the zero-console native host shim (requires Windows .NET Framework csc.exe)
npm.cmd run build:host

# 3. Generate app, tray, and browser extension icons
npm.cmd run icons

# 4. Start Vite + Electron in dev mode
npm.cmd run dev
```

*(Use `npm.cmd` in Windows PowerShell if `npm.ps1` is blocked by execution policy.)*

## Load the Browser Extension (Dev)

Works on **Google Chrome**, **Microsoft Edge**, **Brave**, and **Vivaldi**.

1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode** and click **Load unpacked** → select the `extension/` folder (or click **Open Extension Folder** in ScreenLens Settings).
3. Verify the extension ID matches `pphkklkclcanichidbjocmiepmhklagm`.
4. Start ScreenLens (`npm.cmd run dev`). It automatically installs the zero-console `screenlens-host.exe` into `%LOCALAPPDATA%\ScreenLens\native-host` and registers `com.screenlens.host` in `HKCU` across Chrome, Edge, Brave, and Vivaldi.

## Packaging for Distribution

```powershell
# Package the MV3 extension zip for Chrome Web Store submission (strips dev "key")
npm.cmd run ext:zip

# Build the Windows NSIS installer (release/)
npm.cmd run dist
```

See [PRIVACY.md](PRIVACY.md) for the store-ready privacy policy template.
*(Before public distribution, sign the Windows installer to prevent SmartScreen warnings, and update `EXTENSION_ID` in `electron/main/constants.js` with your Chrome Web Store ID after publishing.)*
