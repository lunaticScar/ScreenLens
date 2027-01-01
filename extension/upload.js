'use strict';

function base64ToFile(base64Data, mimeType, filename) {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], filename, { type: mimeType });
}

function showError(msg) {
  const titleEl = document.getElementById('title');
  const subEl = document.getElementById('subtitle');
  if (titleEl) titleEl.textContent = 'Switching to fallback...';
  if (subEl) subEl.textContent = msg;
}

async function run() {
  const params = new URLSearchParams(window.location.search);
  const jobId = params.get('id');
  if (!jobId) {
    showError('Missing capture job ID.');
    return;
  }

  let payload;
  try {
    payload = await chrome.runtime.sendMessage({
      type: 'UPLOAD_PAGE_GET_PAYLOAD',
      jobId,
    });
  } catch (err) {
    showError(err.message);
    chrome.runtime.sendMessage({
      type: 'UPLOAD_PAGE_SUBMIT_ERROR',
      jobId,
      reason: err.message,
    });
    return;
  }

  if (!payload || !payload.ok || !payload.base64Data) {
    const reason = (payload && payload.reason) || 'Capture payload expired.';
    showError(reason);
    chrome.runtime.sendMessage({
      type: 'UPLOAD_PAGE_SUBMIT_ERROR',
      jobId,
      reason,
    });
    return;
  }

  try {
    const form = document.getElementById('lensForm');
    const fileInput = document.getElementById('fileInput');
    const dimsInput = document.getElementById('dimsInput');
    const queryInput = document.getElementById('queryInput');

    const file = base64ToFile(
      payload.base64Data,
      payload.mimeType || 'image/webp',
      payload.filename || 'screenlens.webp'
    );

    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;

    if (payload.width && payload.height) {
      dimsInput.value = `${payload.width},${payload.height}`;
    } else {
      dimsInput.removeAttribute('name');
    }

    const query = typeof payload.query === 'string' ? payload.query.trim() : '';
    let actionUrl = `https://lens.google.com/v3/upload?ep=gsbubb&re=df&st=${Date.now()}`;
    if (query) {
      actionUrl += `&q=${encodeURIComponent(query)}`;
      if (queryInput) {
        queryInput.value = query;
      }
      const titleEl = document.getElementById('title');
      if (titleEl) titleEl.textContent = 'Asking Google Lens...';
    } else if (queryInput) {
      queryInput.removeAttribute('name');
    }

    form.action = actionUrl;

    await chrome.runtime.sendMessage({
      type: 'UPLOAD_PAGE_SUBMITTING',
      jobId,
    });

    form.submit();
  } catch (err) {
    showError(err.message);
    chrome.runtime.sendMessage({
      type: 'UPLOAD_PAGE_SUBMIT_ERROR',
      jobId,
      reason: `Form submit failed: ${err.message}`,
    });
  }
}

run();
