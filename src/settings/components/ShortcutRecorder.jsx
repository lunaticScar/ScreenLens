import React, { useEffect, useState } from 'react';

function keyEventToAccelerator(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('CommandOrControl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');

  const key = e.key;
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) {
    return null;
  }

  let normalized = key;
  if (key === ' ') normalized = 'Space';
  else if (key.length === 1) normalized = key.toUpperCase();
  else if (key === 'Escape') return 'CANCEL';

  if (mods.length === 0) return null;
  return [...mods, normalized].join('+');
}

export default function ShortcutRecorder({
  shortcutStatus,
  currentShortcut,
  fallbacks,
  onSave,
}) {
  const [recording, setRecording] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (!recording) return undefined;

    const onKeyDown = async (e) => {
      e.preventDefault();
      e.stopPropagation();

      const accel = keyEventToAccelerator(e);
      if (accel === 'CANCEL') {
        setRecording(false);
        return;
      }
      if (!accel) return;

      setRecording(false);
      const res = await onSave(accel);
      if (res.ok) {
        setFeedback({ kind: 'ok', text: `Shortcut updated to ${res.activeAccelerator}.` });
      } else {
        setFeedback({ kind: 'error', text: res.error || 'Could not register shortcut.' });
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recording, onSave]);

  const handlePreset = async (preset) => {
    const res = await onSave(preset);
    if (res.ok) {
      setFeedback({ kind: 'ok', text: `Shortcut set to ${res.activeAccelerator}.` });
    } else {
      setFeedback({ kind: 'error', text: res.error || 'Could not register preset.' });
    }
  };

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Global Capture Shortcut</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Note: Windows binds <code className="text-slate-300">Alt+Space</code> to the system
            menu, and launchers like PowerToys Run may claim it first.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFeedback(null);
            setRecording((prev) => !prev);
          }}
          className={`shrink-0 cursor-pointer rounded-lg border px-3.5 py-2 font-mono text-xs font-semibold transition ${
            recording
              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200'
              : 'border-slate-700 bg-slate-800 text-slate-100 hover:border-slate-600'
          }`}
        >
          {recording ? 'Press keys (Esc to cancel)...' : currentShortcut}
        </button>
      </div>

      {!shortcutStatus?.registered && shortcutStatus?.lastError && (
        <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {shortcutStatus.lastError}
        </div>
      )}

      {feedback && (
        <div
          className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-slate-500">Quick presets:</span>
        {(fallbacks || []).map((preset) => {
          const isActive = currentShortcut === preset && shortcutStatus?.registered;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => handlePreset(preset)}
              className={`cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[11px] transition ${
                isActive
                  ? 'border-indigo-500/60 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {preset.replace('CommandOrControl', 'Ctrl')}
            </button>
          );
        })}
      </div>
    </section>
  );
}
