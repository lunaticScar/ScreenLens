'use strict';

/**
 * Isolated Google Lens DOM upload fallback adapter.
 *
 * Only runs if the primary multipart form-POST helper cannot complete.
 * Returns { ok: false, reason } cleanly when Lens UI markup does not expose
 * a usable file input so Electron falls back to copying the image to clipboard.
 */

if (!window.__screenlensUploaderInjected) {
  window.__screenlensUploaderInjected = true;

  function base64ToFile(base64Data, mimeType, filename) {
    const binary = atob(base64Data);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mimeType });
  }

  function findFileInput() {
    const preferred = document.querySelector('input[type="file"][name="encoded_image"]:not([disabled])');
    if (preferred) return preferred;

    const imageInput = document.querySelector('input[type="file"][accept*="image"]:not([disabled])');
    if (imageInput) return imageInput;

    const inputs = document.querySelectorAll('input[type="file"]');
    for (const input of inputs) {
      if (!input.disabled) return input;
    }
    return null;
  }

  function tryOpenUploadPanel() {
    const keywords = ['search by image', 'upload a file', 'google lens', 'visual search'];
    const candidates = Array.from(document.querySelectorAll('button, a, span, div[role="button"]'));
    for (const el of candidates) {
      const aria = (el.getAttribute('aria-label') || '').trim().toLowerCase();
      const text = (el.textContent || '').trim().toLowerCase();
      const matches = keywords.some((kw) => aria.includes(kw) || text === kw);
      if (matches) {
        try {
          el.click();
          return true;
        } catch {
          // ignore
        }
      }
    }
    return false;
  }

  function waitForFileInput(timeoutMs = 6000) {
    return new Promise((resolve) => {
      const existing = findFileInput();
      if (existing) {
        resolve(existing);
        return;
      }

      tryOpenUploadPanel();

      const started = Date.now();
      let retriedClick = false;
      const interval = setInterval(() => {
        const found = findFileInput();
        if (found) {
          clearInterval(interval);
          resolve(found);
          return;
        }
        if (!retriedClick && Date.now() - started > 1800) {
          retriedClick = true;
          tryOpenUploadPanel();
        }
        if (Date.now() - started > timeoutMs) {
          clearInterval(interval);
          resolve(null);
        }
      }, 250);
    });
  }

  async function uploadImageToLens({ base64Data, mimeType, filename }) {
    const url = window.location.href;
    if (url.includes('consent.google.com')) {
      return { ok: false, reason: 'Google consent page detected.' };
    }

    const input = await waitForFileInput(6000);
    if (!input) {
      return {
        ok: false,
        reason: 'Could not locate Google Lens upload control.',
      };
    }

    try {
      const file = base64ToFile(base64Data, mimeType, filename);
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: `File injection failed: ${err.message}` };
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'SCREENLENS_UPLOAD_IMAGE') {
      uploadImageToLens(msg).then((res) => sendResponse(res));
      return true;
    }
    return false;
  });
}
