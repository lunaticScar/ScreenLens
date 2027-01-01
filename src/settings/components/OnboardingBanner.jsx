import React from 'react';

export default function OnboardingBanner({
  bridgeConnected,
  shortcutRegistered,
  activeShortcut,
  onOpenExtensionFolder,
  onDismiss,
}) {
  const step1Done = Boolean(bridgeConnected);
  const step2Done = Boolean(shortcutRegistered);

  return (
    <section className="rounded-xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/50 via-slate-900 to-slate-900 p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Quick Setup Checklist</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Finish these two checks to start capturing into Google Lens or copying text offline.
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="cursor-pointer rounded-md px-2 py-1 text-[11px] text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
        >
          Dismiss
        </button>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                step1Done
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {step1Done ? '✓' : '1'}
            </span>
            <div>
              <div className="font-medium text-slate-100">Browser Extension</div>
              <div className="text-[11px] text-slate-400">
                {step1Done ? 'Connected via native bridge' : 'Load in Chrome, Edge, Brave, or Vivaldi'}
              </div>
            </div>
          </div>
          {!step1Done && (
            <button
              type="button"
              onClick={onOpenExtensionFolder}
              className="shrink-0 cursor-pointer rounded bg-indigo-500 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
            >
              Open
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2.5 text-xs">
          <span
            className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
              step2Done
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {step2Done ? '✓' : '2'}
          </span>
          <div>
            <div className="font-medium text-slate-100">Global Shortcut</div>
            <div className="text-[11px] text-slate-400">
              {step2Done ? `Ready (${activeShortcut})` : 'Conflict detected — pick one below'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
