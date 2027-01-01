import React, { useCallback, useEffect, useState } from 'react';
import SelectionToolbar from './SelectionToolbar';
import TextPreviewModal from './TextPreviewModal';

const MIN_SELECTION_PX = 10;

function normalizeRect(start, end) {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  return { x, y, width, height };
}

export default function OverlayApp() {
  const [initData, setInitData] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [startPoint, setStartPoint] = useState(null);
  const [currentPoint, setCurrentPoint] = useState(null);
  const [pendingRect, setPendingRect] = useState(null);
  const [busyAction, setBusyAction] = useState(null); // null | 'upload' | 'copy' | 'ocr'
  const [ocrResult, setOcrResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const busy = Boolean(busyAction);

  useEffect(() => {
    const api = window.screenlensOverlay;
    if (!api) return undefined;
    const unsubscribe = api.onInit((data) => {
      setInitData(data);
      setDragging(false);
      setStartPoint(null);
      setCurrentPoint(null);
      setPendingRect(null);
      setBusyAction(null);
      setOcrResult(null);
      setErrorMsg('');
    });
    return unsubscribe;
  }, []);

  const cancel = useCallback(() => {
    window.screenlensOverlay?.cancel();
  }, []);

  const commit = useCallback(
    async (rect, query = '') => {
      if (!initData || !rect || busy) return;
      setBusyAction('upload');
      setErrorMsg('');
      try {
        await window.screenlensOverlay.commitCapture({
          displayId: initData.displayId,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          query: typeof query === 'string' ? query.trim() : '',
        });
      } catch (err) {
        setBusyAction(null);
        setErrorMsg(err?.message || 'Failed to upload selection.');
      }
    },
    [initData, busy]
  );

  const copyOnly = useCallback(
    async (rect) => {
      if (!initData || !rect || busy) return;
      setBusyAction('copy');
      setErrorMsg('');
      try {
        await window.screenlensOverlay.copyOnly({
          displayId: initData.displayId,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
      } catch (err) {
        setBusyAction(null);
        setErrorMsg(err?.message || 'Failed to copy selection.');
      }
    },
    [initData, busy]
  );

  const extractText = useCallback(
    async (rect) => {
      if (!initData || !rect || busy) return;
      setBusyAction('ocr');
      setErrorMsg('');
      try {
        const res = await window.screenlensOverlay.extractText({
          displayId: initData.displayId,
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        });
        setBusyAction(null);
        if (!res || !res.ok) {
          setErrorMsg((res && res.error) || 'Could not extract text from selection.');
          return;
        }
        setOcrResult(res);
      } catch (err) {
        setBusyAction(null);
        setErrorMsg(err?.message || 'Failed to run OCR on selection.');
      }
    },
    [initData, busy]
  );

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        return;
      }

      if (ocrResult) return;

      if (e.key === 'Enter' && pendingRect && !busy) {
        e.preventDefault();
        commit(pendingRect);
      } else if (e.key.toLowerCase() === 't' && pendingRect && !busy) {
        e.preventDefault();
        extractText(pendingRect);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && pendingRect && !busy) {
        e.preventDefault();
        copyOnly(pendingRect);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cancel, commit, copyOnly, extractText, pendingRect, ocrResult, busy]);

  const activeRect =
    dragging && startPoint && currentPoint ? normalizeRect(startPoint, currentPoint) : pendingRect;

  const handleMouseDown = (e) => {
    if (ocrResult) return;
    if (e.button === 2) {
      cancel();
      return;
    }
    if (e.button !== 0 || busy || !initData) return;
    setErrorMsg('');
    setPendingRect(null);
    setStartPoint({ x: e.clientX, y: e.clientY });
    setCurrentPoint({ x: e.clientX, y: e.clientY });
    setDragging(true);
  };

  const handleMouseMove = (e) => {
    if (!dragging) return;
    setCurrentPoint({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = (e) => {
    if (!dragging || !startPoint) return;
    const rect = normalizeRect(startPoint, { x: e.clientX, y: e.clientY });
    setDragging(false);
    setStartPoint(null);
    setCurrentPoint(null);

    if (rect.width < MIN_SELECTION_PX || rect.height < MIN_SELECTION_PX) {
      return;
    }

    if (initData && initData.confirmBeforeUpload === false) {
      commit(rect);
      return;
    }
    setPendingRect(rect);
  };

  if (!initData) {
    return <div className="h-full w-full bg-transparent" />;
  }

  const sf = initData.scaleFactor || 1;
  const viewW = initData.bounds?.width || window.innerWidth;
  const viewH = initData.bounds?.height || window.innerHeight;

  return (
    <div
      className={`relative h-full w-full overflow-hidden ${pendingRect || ocrResult ? 'cursor-default' : 'cursor-crosshair'}`}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onContextMenu={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      {/* Frozen display snapshot */}
      <img
        src={initData.dataUrl}
        alt=""
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-fill"
      />

      {/* Dimmed overlay mask */}
      {!activeRect && <div className="pointer-events-none absolute inset-0 bg-slate-950/45" />}

      {/* Subtle instruction pill when no selection exists */}
      {!activeRect && (
        <div className="pointer-events-none fixed top-6 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-700/80 bg-slate-900/90 px-4 py-2 text-xs font-medium text-slate-100 shadow-2xl backdrop-blur">
          <span className="h-2 w-2 rounded-full bg-indigo-400" />
          <span>Drag to select a region · Esc or Right-Click to cancel</span>
        </div>
      )}

      {/* Selection cutout + glowing border */}
      {activeRect && !ocrResult && (
        <div
          className="pointer-events-none fixed z-10 border-2 border-indigo-400"
          style={{
            left: activeRect.x,
            top: activeRect.y,
            width: activeRect.width,
            height: activeRect.height,
            boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.52)',
          }}
        >
          <span className="absolute -top-0.5 -left-0.5 h-3.5 w-3.5 border-t-2 border-l-2 border-sky-300" />
          <span className="absolute -top-0.5 -right-0.5 h-3.5 w-3.5 border-t-2 border-r-2 border-sky-300" />
          <span className="absolute -bottom-0.5 -left-0.5 h-3.5 w-3.5 border-b-2 border-l-2 border-sky-300" />
          <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 border-b-2 border-r-2 border-sky-300" />

          <div className="absolute -top-7 left-0 rounded bg-slate-900/90 px-2 py-0.5 font-mono text-[11px] font-medium text-sky-200 shadow">
            {Math.round(activeRect.width * sf)} × {Math.round(activeRect.height * sf)} px
          </div>
        </div>
      )}

      {/* Confirmation toolbar */}
      {pendingRect && !ocrResult && (
        <SelectionToolbar
          rect={pendingRect}
          viewportWidth={viewW}
          viewportHeight={viewH}
          busy={busy}
          busyAction={busyAction}
          onConfirmUpload={(query) => commit(pendingRect, query)}
          onExtractText={() => extractText(pendingRect)}
          onCopyOnly={() => copyOnly(pendingRect)}
          onRedraw={() => {
            setPendingRect(null);
            setErrorMsg('');
          }}
          onCancel={cancel}
        />
      )}

      {/* Offline OCR text selection & copy modal */}
      {ocrResult && (
        <TextPreviewModal
          result={ocrResult}
          onSearchLens={(query) => {
            const rect = pendingRect;
            setOcrResult(null);
            commit(rect, query);
          }}
          onBack={() => setOcrResult(null)}
          onDone={cancel}
        />
      )}

      {errorMsg && (
        <div className="fixed bottom-6 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-rose-500/40 bg-rose-950/90 px-4 py-2 text-xs text-rose-200 shadow-lg">
          {errorMsg}
        </div>
      )}
    </div>
  );
}
