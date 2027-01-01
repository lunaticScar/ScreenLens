import React, { useCallback, useEffect, useState } from 'react';
import ExtensionStatusCard from './components/ExtensionStatusCard';
import OnboardingBanner from './components/OnboardingBanner';
import ShortcutRecorder from './components/ShortcutRecorder';

function ToggleRow({ label, description, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2.5">
      <div>
        <div className="text-xs font-medium text-slate-100">{label}</div>
        {description && <div className="text-[11px] text-slate-400">{description}</div>}
      </div>
      <input
        type="checkbox"
        checked={Boolean(checked)}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 cursor-pointer accent-indigo-500"
      />
    </label>
  );
}

export default function SettingsApp() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');

  const hasElectronBridge = Boolean(window.screenlensSettings);

  const loadState = useCallback(async () => {
    if (!window.screenlensSettings) return;
    try {
      const data = await window.screenlensSettings.getState();
      setState(data);
      setError('');
    } catch (err) {
      setError(err?.message || 'Failed to load ScreenLens settings.');
    }
  }, []);

  useEffect(() => {
    if (!window.screenlensSettings) return undefined;
    loadState();
    const unsubscribe = window.screenlensSettings.onStatusUpdate((update) => {
      setState((prev) =>
        prev
          ? {
              ...prev,
              shortcutStatus: update.shortcutStatus || prev.shortcutStatus,
              bridgeStatus: update.bridgeStatus || prev.bridgeStatus,
            }
          : prev
      );
    });
    return unsubscribe;
  }, [loadState]);

  const updateConfig = async (patch) => {
    const res = await window.screenlensSettings.updateConfig(patch);
    setState((prev) => (prev ? { ...prev, config: res.config } : prev));
  };

  const handleRebind = async (accelerator) => {
    const res = await window.screenlensSettings.rebindShortcut(accelerator);
    setState((prev) =>
      prev
        ? {
            ...prev,
            config: res.config || prev.config,
            shortcutStatus: res.shortcutStatus || prev.shortcutStatus,
          }
        : prev
    );
    return res;
  };

  const handleCheckStatus = async () => {
    const res = await window.screenlensSettings.checkChromeStatus();
    setState((prev) =>
      prev
        ? { ...prev, bridgeStatus: res.bridgeStatus, nativeHost: res.nativeHost }
        : prev
    );
  };

  const handleRepairHost = async () => {
    const res = await window.screenlensSettings.repairNativeHost();
    setState((prev) => (prev ? { ...prev, nativeHost: res.nativeHost } : prev));
    return res;
  };

  if (!hasElectronBridge) {
    return (
      <div className="flex min-h-full items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 text-center shadow-xl">
          <h1 className="text-base font-bold text-white">ScreenLens runs as a Desktop App</h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            This Vite URL (<code className="text-slate-200">127.0.0.1:5173</code>) is only used
            internally by Electron during development. To use ScreenLens, check the{' '}
            <strong className="text-slate-200">ScreenLens icon in your Windows system tray</strong>{' '}
            (bottom-right near the clock) or press <code className="text-indigo-300">Alt + Space</code>.
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-rose-300">
        {error}
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-slate-400">
        Loading ScreenLens...
      </div>
    );
  }

  const { config, shortcutStatus, shortcutFallbacks, bridgeStatus, nativeHost, availableBrowsers } = state;

  return (
    <div className="min-h-full bg-slate-950 p-6 text-slate-100">
      <header className="mb-5 flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 via-indigo-500 to-purple-500 shadow-lg shadow-indigo-500/20">
            <svg className="h-5 w-5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 8V6a2 2 0 0 1 2-2h2" />
              <path d="M16 4h2a2 2 0 0 1 2 2v2" />
              <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
              <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </div>
          <div>
            <h1 className="text-base font-bold text-white">ScreenLens</h1>
            <p className="text-xs text-slate-400">Local desktop screen-to-Google Lens utility</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.screenlensSettings.triggerCapture()}
          className="cursor-pointer rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
        >
          Capture Now
        </button>
      </header>

      <div className="space-y-4">
        {!config.onboardingDismissed && (
          <OnboardingBanner
            bridgeConnected={bridgeStatus?.connected}
            shortcutRegistered={shortcutStatus?.registered}
            activeShortcut={shortcutStatus?.activeAccelerator || config.shortcut}
            onOpenExtensionFolder={() => window.screenlensSettings.openExtensionFolder()}
            onDismiss={() => updateConfig({ onboardingDismissed: true })}
          />
        )}

        <ShortcutRecorder
          shortcutStatus={shortcutStatus}
          currentShortcut={config.shortcut}
          fallbacks={shortcutFallbacks}
          onSave={handleRebind}
        />

        <ExtensionStatusCard
          bridgeStatus={bridgeStatus}
          nativeHost={nativeHost}
          onCheckStatus={handleCheckStatus}
          onRepairHost={handleRepairHost}
          onOpenFolder={() => window.screenlensSettings.openExtensionFolder()}
        />

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h2 className="mb-2 text-sm font-semibold text-white">Capture &amp; Privacy</h2>
          <div className="divide-y divide-slate-800/80">
            <div className="flex items-center justify-between gap-4 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-100">Default browser</div>
                <div className="text-[11px] text-slate-400">
                  Opens this browser when no browser is running or for fallback.
                </div>
              </div>
              <select
                value={config.preferredBrowser || 'chrome'}
                onChange={(e) => updateConfig({ preferredBrowser: e.target.value })}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-indigo-500"
              >
                {(availableBrowsers && availableBrowsers.length > 0
                  ? availableBrowsers
                  : [
                      { id: 'chrome', name: 'Google Chrome', installed: true },
                      { id: 'edge', name: 'Microsoft Edge', installed: true },
                      { id: 'brave', name: 'Brave', installed: true },
                      { id: 'vivaldi', name: 'Vivaldi', installed: true },
                      { id: 'system', name: 'Windows Default Browser', installed: true },
                    ]
                ).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {!b.installed ? ' (not installed)' : ''}
                  </option>
                ))}
              </select>
            </div>
            <ToggleRow
              label="Confirm before uploading to Google Lens"
              description="Shows a floating toolbar (with question box & Select Text) after selecting a region."
              checked={config.confirmBeforeUpload}
              onChange={(val) => updateConfig({ confirmBeforeUpload: val })}
            />
            <ToggleRow
              label="Launch default browser if not running"
              description="Reuses your existing profile when opening Google Lens."
              checked={config.launchChromeIfClosed}
              onChange={(val) => updateConfig({ launchChromeIfClosed: val })}
            />
            <ToggleRow
              label="Clipboard fallback if extension times out"
              description="Copies the cropped image so you can press Ctrl+V in Google Lens."
              checked={config.clipboardFallbackOnTimeout}
              onChange={(val) => updateConfig({ clipboardFallbackOnTimeout: val })}
            />
            <ToggleRow
              label="Also copy image to clipboard on upload"
              description="Keep a copy ready in your clipboard whenever you search."
              checked={config.autoCopyOnUpload}
              onChange={(val) => updateConfig({ autoCopyOnUpload: val })}
            />
            <ToggleRow
              label="Launch at Windows startup"
              description="Applies to packaged ScreenLens builds."
              checked={config.launchAtStartup}
              onChange={(val) => updateConfig({ launchAtStartup: val })}
            />
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h2 className="mb-3 text-sm font-semibold text-white">Image Processing (Sharp)</h2>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Format</span>
              <select
                value={config.outputFormat}
                onChange={(e) => updateConfig({ outputFormat: e.target.value })}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value="webp">WebP (Recommended)</option>
                <option value="jpeg">JPEG</option>
                <option value="png">PNG (Lossless)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Quality ({config.quality}%)</span>
              <input
                type="range"
                min="60"
                max="100"
                step="2"
                value={config.quality}
                disabled={config.outputFormat === 'png'}
                onChange={(e) => updateConfig({ quality: Number(e.target.value) })}
                className="mt-2 accent-indigo-500 disabled:opacity-40"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Max edge (px)</span>
              <select
                value={config.maxEdgePx}
                onChange={(e) => updateConfig({ maxEdgePx: Number(e.target.value) })}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-slate-100 outline-none focus:border-indigo-500"
              >
                <option value={1280}>1280 px</option>
                <option value={1600}>1600 px</option>
                <option value={2048}>2048 px</option>
                <option value={3840}>3840 px</option>
              </select>
            </label>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500">
            EXIF metadata is automatically stripped before upload. Captures stay in memory only and
            are never stored on disk.
          </p>
        </section>
      </div>
    </div>
  );
}
