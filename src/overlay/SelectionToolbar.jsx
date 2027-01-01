import React, { useMemo, useRef, useState } from 'react';

export default function SelectionToolbar({
  rect,
  viewportWidth,
  viewportHeight,
  busy,
  busyAction,
  onConfirmUpload,
  onExtractText,
  onCopyOnly,
  onRedraw,
  onCancel,
}) {
  const [question, setQuestion] = useState('');
  const inputRef = useRef(null);

  const position = useMemo(() => {
    const toolbarWidth = 440;
    const toolbarHeight = 92; // action row + ask question row
    const gap = 10;

    let top = rect.y + rect.height + gap;
    if (top + toolbarHeight > viewportHeight - 12) {
      top = rect.y - toolbarHeight - gap;
    }
    if (top < 12) {
      top = Math.min(viewportHeight - toolbarHeight - 12, rect.y + gap);
    }

    let left = rect.x + rect.width - toolbarWidth;
    if (left < 12) left = rect.x;
    if (left + toolbarWidth > viewportWidth - 12) {
      left = Math.max(12, viewportWidth - toolbarWidth - 12);
    }

    return { left, top };
  }, [rect, viewportWidth, viewportHeight]);

  const submitWithQuestion = () => {
    if (busy) return;
    onConfirmUpload(question.trim());
  };

  return (
    <div
      className="fixed z-30 flex w-[440px] max-w-[calc(100vw-24px)] flex-col gap-1.5 rounded-xl border border-slate-700/90 bg-slate-900/95 p-2 shadow-2xl backdrop-blur-md"
      style={{ left: position.left, top: position.top }}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Ask Google a question about this image */}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          submitWithQuestion();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={question}
          maxLength={500}
          disabled={busy}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            // Keep Escape working to cancel the overlay; prevent other keys from firing overlay shortcuts while typing.
            if (e.key !== 'Escape') {
              e.stopPropagation();
            }
          }}
          placeholder="Ask Google about this image (optional)..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-950/90 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 outline-none select-text focus:border-indigo-500 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={busy}
          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
            <path d="M4 8V6a2 2 0 0 1 2-2h2" />
            <path d="M16 4h2a2 2 0 0 1 2 2v2" />
            <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
            <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          <span>
            {busyAction === 'upload'
              ? 'Sending...'
              : question.trim()
                ? 'Ask Lens'
                : 'Search Lens'}
          </span>
        </button>
      </form>

      {/* Secondary actions row */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={onExtractText}
            title="Extract & select text offline (T)"
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span>{busyAction === 'ocr' ? 'Reading...' : 'Select Text'}</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onCopyOnly}
            title="Copy image to clipboard (Ctrl+C)"
            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700 disabled:opacity-60"
          >
            Copy Image
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={onRedraw}
            title="Select a different region"
            className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white disabled:opacity-60"
          >
            Redraw
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            title="Cancel (Esc)"
            className="cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-60"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
