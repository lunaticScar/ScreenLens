import React, { useEffect, useRef, useState } from 'react';

export default function TextPreviewModal({ result, onSearchLens, onBack, onDone }) {
  const textareaRef = useRef(null);
  const [text, setText] = useState(result?.text || '');
  const [question, setQuestion] = useState('');
  const [copiedLabel, setCopiedLabel] = useState(
    result?.text ? 'All text copied to clipboard' : 'No text detected in this region'
  );

  useEffect(() => {
    setText(result?.text || '');
    setCopiedLabel(
      result?.text ? 'All text copied to clipboard' : 'No text detected in this region'
    );
    if (result?.text && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [result]);

  const handleCopy = async () => {
    const el = textareaRef.current;
    let toCopy = text;
    let label = 'Copied all text';

    if (el && el.selectionStart !== el.selectionEnd) {
      toCopy = text.slice(el.selectionStart, el.selectionEnd);
      label = 'Copied selected text';
    }
    if (!toCopy) return;

    try {
      await window.screenlensOverlay.copyText(toCopy);
      setCopiedLabel(label);
    } catch {
      setCopiedLabel('Could not copy text');
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-6 backdrop-blur-sm"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-700/90 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Select &amp; Copy Text (Offline OCR)</h2>
            <p className="text-[11px] text-slate-400">
              {result?.wordCount
                ? `${result.wordCount} word${result.wordCount === 1 ? '' : 's'} · ${result.lineCount || 1} line${result.lineCount === 1 ? '' : 's'}${result.language ? ` · ${result.language}` : ''}`
                : 'Drag to highlight specific words, or try Google Lens for complex fonts.'}
            </p>
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${
              result?.text
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            {copiedLabel}
          </span>
        </div>

        <div className="space-y-3 p-4">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="No readable text was detected by Windows OCR. You can click 'Search with Lens' to analyze handwriting or stylized text."
            className="h-48 w-full resize-y rounded-xl border border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100 outline-none select-text focus:border-indigo-500"
          />
          <input
            type="text"
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onSearchLens(question.trim());
              } else if (e.key !== 'Escape') {
                e.stopPropagation();
              }
            }}
            placeholder="Optional: ask Google a question about this image..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none select-text focus:border-indigo-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/50 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!text}
              className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Copy Selected / All
            </button>
            <button
              type="button"
              onClick={() => onSearchLens(question.trim())}
              className="cursor-pointer rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-400"
            >
              {question.trim() ? 'Ask Google Lens' : 'Search with Lens'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              Back
            </button>
            <button
              type="button"
              onClick={onDone}
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              Done (Esc)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
