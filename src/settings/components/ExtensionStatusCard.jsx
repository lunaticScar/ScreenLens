import React, { useState } from 'react';

export default function ExtensionStatusCard({
  bridgeStatus,
  nativeHost,
  onCheckStatus,
  onRepairHost,
  onOpenFolder,
}) {
  const [message, setMessage] = useState(null);
  const [working, setWorking] = useState(false);

  const handleRepair = async () => {
    setWorking(true);
    setMessage(null);
    const res = await onRepairHost();
    setWorking(false);
    setMessage(
      res.ok
        ? { kind: 'ok', text: `Native Messaging host registered (${res.mode === 'exe' ? 'zero-console .exe' : 'cmd fallback'}).` }
        : { kind: 'error', text: res.error || 'Failed to register native host.' }
    );
  };

  const handleCopyId = async () => {
    if (!nativeHost?.extensionId) return;
    try {
      await navigator.clipboard.writeText(nativeHost.extensionId);
      setMessage({ kind: 'ok', text: 'Extension ID copied to clipboard.' });
    } catch {
      setMessage({ kind: 'error', text: 'Could not copy ID.' });
    }
  };

  const connected = Boolean(bridgeStatus?.connected);
  const browsers = Array.isArray(nativeHost?.browsers) ? nativeHost.browsers : [];

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`}
            />
            <h2 className="text-sm font-semibold text-white">Browser Extension Bridge (MV3)</h2>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {connected
              ? `Connected (${bridgeStatus?.extensionInfo?.browser || 'Chromium'} v${bridgeStatus?.extensionInfo?.version || '0.1.0'})`
              : 'Waiting for extension connection. Works on Chrome, Edge, Brave, and Vivaldi.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCheckStatus}
          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
        >
          Refresh
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Native Messaging Host</span>
          <span className={nativeHost?.installed ? 'text-emerald-300' : 'text-amber-300'}>
            {nativeHost?.installed
              ? `Registered (${nativeHost.hostMode === 'exe' ? 'native .exe' : 'cmd shim'})`
              : 'Not registered'}
          </span>
        </div>

        {browsers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-400">Supported Browsers</span>
            <div className="flex flex-wrap gap-1.5">
              {browsers.map((b) => (
                <span
                  key={b.id}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                    b.registered
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-slate-700 bg-slate-800 text-slate-400'
                  }`}
                >
                  {b.name}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-400">Pinned Extension ID</span>
          <button
            type="button"
            onClick={handleCopyId}
            className="cursor-pointer font-mono text-[11px] text-indigo-300 hover:text-indigo-200"
            title="Click to copy"
          >
            {nativeHost?.extensionId || '—'}
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onOpenFolder}
          className="cursor-pointer rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
        >
          Open Extension Folder
        </button>
        <button
          type="button"
          disabled={working}
          onClick={handleRepair}
          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
        >
          {working ? 'Registering...' : 'Repair Native Host'}
        </button>
      </div>

      {message && (
        <div
          className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
            message.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}
    </section>
  );
}
