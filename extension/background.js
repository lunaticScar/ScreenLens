'use strict';

const HOST_NAME = 'com.screenlens.host';
const LENS_URL = 'https://lens.google.com/';
const BASE_RECONNECT_MS = 1500;
const MAX_RECONNECT_MS = 15000;

let nativePort = null;
let reconnectAttempt = 0;
let reconnectTimer = null;
let desktopConnected = false;
let lastStatus = 'Connecting to ScreenLens desktop app...';

/** @type {Map<string, object>} */
const uploadPayloads = new Map();
/** @type {Map<string, { tabId: number, payload: object, settled: boolean, timer: number | null }>} */
const activeUploads = new Map();

function savePopupStatus() {
  chrome.storage.local.set({
    desktopConnected,
    lastStatus,
    updatedAt: Date.now(),
  });
}

function sendToHost(message) {
  if (!nativePort) return false;
  try {
    nativePort.postMessage(message);
    return true;
  } catch {
    return false;
  }
}

function logToHost(level, message, meta) {
  sendToHost({
    type: 'LOG',
    level,
    message,
    meta,
  });
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** reconnectAttempt);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectNative();
  }, delay);
}

function connectNative() {
  if (nativePort) return;

  try {
    const port = chrome.runtime.connectNative(HOST_NAME);
    nativePort = port;
    reconnectAttempt = 0;

    port.onMessage.addListener((msg) => {
      handleHostMessage(msg);
    });

    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError ? chrome.runtime.lastError.message : 'Disconnected';
      nativePort = null;
      desktopConnected = false;
      lastStatus = `Disconnected (${err})`;
      savePopupStatus();
      scheduleReconnect();
    });

    // Greet Electron and pull any captures queued while Chrome was launching.
    sendToHost({
      type: 'HELLO',
      extensionVersion: chrome.runtime.getManifest().version,
      browser: 'Chrome',
    });
    sendToHost({ type: 'FETCH_PENDING' });
  } catch (err) {
    nativePort = null;
    desktopConnected = false;
    lastStatus = `Native host error: ${err.message}`;
    savePopupStatus();
    scheduleReconnect();
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

function waitForTabComplete(tabId, timeoutMs = 12000) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (tab) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve(tab);
    };

    const onUpdated = (updatedId, changeInfo, tab) => {
      if (updatedId === tabId && changeInfo.status === 'complete') {
        finish(tab);
      }
    };

    const timer = setTimeout(() => {
      chrome.tabs.get(tabId, (tab) => finish(tab || null));
    }, timeoutMs);

    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

function finishJob(jobId, statusPayload) {
  const active = activeUploads.get(jobId);
  if (active) {
    if (active.settled) return;
    active.settled = true;
    if (active.timer) clearTimeout(active.timer);
    activeUploads.delete(jobId);
  }
  uploadPayloads.delete(jobId);
  sendToHost({ type: 'UPLOAD_STATUS', id: jobId, ...statusPayload });
}

function isReusableBlankUrl(url) {
  if (!url) return false;
  return (
    url === 'about:blank' ||
    url.startsWith('chrome://newtab') ||
    url.startsWith('edge://newtab') ||
    url.startsWith('brave://newtab') ||
    url.startsWith('vivaldi://startpage') ||
    url.startsWith('chrome://new-tab-page')
  );
}

function isLensResultsUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.hostname === 'www.google.com' && u.pathname.startsWith('/search')) {
      return true;
    }
    if (u.hostname === 'lens.google.com' && u.pathname.startsWith('/search')) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Strategy 2 (DOM fallback): navigates an existing tab to lens.google.com
 * and injects lensUploader.js to populate <input type="file"> via DataTransfer.
 */
async function runDomFallback(jobId, tabId, payload, reasonFromPrimary) {
  logToHost('warn', `Primary form-POST unavailable (${reasonFromPrimary}); trying DOM fallback.`);
  lastStatus = 'Trying Google Lens DOM upload fallback...';
  savePopupStatus();

  try {
    await chrome.tabs.update(tabId, { url: LENS_URL, active: true });
    const loadedTab = await waitForTabComplete(tabId, 12000);
    const currentUrl = (loadedTab && loadedTab.url) || '';

    if (currentUrl.includes('consent.google.com')) {
      lastStatus = 'Google consent page detected.';
      savePopupStatus();
      finishJob(jobId, {
        state: 'fallback',
        tabOpened: true,
        message: 'Google asked for consent first — image copied so you can paste after accepting.',
      });
      return;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['lensUploader.js'],
    });

    const uploadResult = await chrome.tabs.sendMessage(tabId, {
      type: 'SCREENLENS_UPLOAD_IMAGE',
      base64Data: payload.base64Data,
      mimeType: payload.mimeType,
      filename: payload.filename,
    });

    if (uploadResult && uploadResult.ok) {
      lastStatus = 'Image uploaded to Google Lens (DOM fallback).';
      savePopupStatus();
      logToHost('info', `DOM fallback uploaded capture ${jobId}`);
      finishJob(jobId, { state: 'opened', strategy: 'dom-fallback' });
    } else {
      const reason = (uploadResult && uploadResult.reason) || 'Upload input not found on Google Lens.';
      lastStatus = reason;
      savePopupStatus();
      logToHost('warn', `DOM fallback failed for ${jobId}: ${reason}`);
      finishJob(jobId, { state: 'fallback', tabOpened: true, message: reason });
    }
  } catch (err) {
    lastStatus = `DOM fallback error: ${err.message}`;
    savePopupStatus();
    logToHost('error', `DOM fallback exception for ${jobId}: ${err.message}`);
    finishJob(jobId, {
      state: 'fallback',
      tabOpened: true,
      message: 'Google Lens page did not accept automated upload.',
    });
  }
}

async function handleCaptureReady(msg) {
  const { id, url, token, mimeType, filename, width, height, query } = msg;
  if (!id || !url || !token) return;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    finishJob(id, { state: 'error', message: 'Invalid transfer URL.' });
    return;
  }
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    finishJob(id, { state: 'error', message: 'Blocked non-loopback URL.' });
    return;
  }

  sendToHost({ type: 'UPLOAD_STATUS', id, state: 'fetching' });
  logToHost('info', `Fetching capture ${id} from ${parsed.origin}`);
  lastStatus = 'Downloading capture from ScreenLens...';
  savePopupStatus();

  let arrayBuffer;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'X-ScreenLens-Token': token },
      cache: 'no-store',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from transfer server`);
    }
    arrayBuffer = await response.arrayBuffer();
  } catch (err) {
    lastStatus = `Transfer failed: ${err.message}`;
    savePopupStatus();
    logToHost('error', `Fetch failed for ${id}: ${err.message}`);
    finishJob(id, {
      state: 'fallback',
      tabOpened: false,
      message: 'Could not read image from desktop transfer server.',
    });
    return;
  }

  const base64Data = arrayBufferToBase64(arrayBuffer);
  const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 500) : '';
  const payload = {
    base64Data,
    mimeType: mimeType || 'image/webp',
    filename: filename || 'screenlens.webp',
    width: Number.isFinite(width) ? width : null,
    height: Number.isFinite(height) ? height : null,
    query: cleanQuery,
  };

  // Immediately extend Electron's timeout window while Chrome opens & submits the form.
  sendToHost({ type: 'UPLOAD_STATUS', id, state: 'uploading', stage: 'form-post' });
  lastStatus = 'Submitting capture to Google Lens...';
  savePopupStatus();

  uploadPayloads.set(id, payload);

  const uploadPageUrl = chrome.runtime.getURL(`upload.html?id=${encodeURIComponent(id)}`);
  let tab;
  try {
    // On cold launch (when the browser only has a single blank/new-tab open),
    // reuse that tab instead of creating an extra window or tab.
    const existingTabs = await chrome.tabs.query({});
    const blankTab =
      existingTabs.length === 1 &&
      isReusableBlankUrl(existingTabs[0].pendingUrl || existingTabs[0].url || '')
        ? existingTabs[0]
        : null;

    if (blankTab && blankTab.id !== undefined) {
      tab = await chrome.tabs.update(blankTab.id, { url: uploadPageUrl, active: true });
    } else {
      tab = await chrome.tabs.create({ url: uploadPageUrl, active: true });
    }
  } catch (err) {
    logToHost('error', `Could not open upload helper tab: ${err.message}`);
    finishJob(id, {
      state: 'fallback',
      tabOpened: false,
      message: 'Could not open Chrome tab for upload.',
    });
    return;
  }

  const timer = setTimeout(() => {
    const active = activeUploads.get(id);
    if (!active || active.settled) return;
    runDomFallback(id, active.tabId, active.payload, 'form-POST timed out');
  }, 10000);

  activeUploads.set(id, {
    tabId: tab.id,
    payload,
    settled: false,
    queryApplied: false,
    timer,
  });

  logToHost('info', `Opened upload helper tab (${tab.id}) for capture ${id} (${arrayBuffer.byteLength} bytes)`);
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  const currentUrl = changeInfo.url || (tab && tab.url) || '';
  if (!currentUrl || currentUrl.startsWith('chrome-extension://')) return;

  for (const [jobId, active] of activeUploads.entries()) {
    if (active.tabId !== tabId || active.settled) continue;

    if (changeInfo.url) {
      logToHost('info', `Upload tab (${tabId}) navigated to: ${currentUrl.slice(0, 120)}`);
    }

    if (currentUrl.includes('consent.google.com')) {
      logToHost('warn', `Capture ${jobId} redirected to Google consent wall`);
      lastStatus = 'Waiting for Google consent confirmation in tab.';
      savePopupStatus();
      finishJob(jobId, {
        state: 'fallback',
        tabOpened: true,
        message: 'Google asked for consent first — image copied so you can paste after accepting.',
      });
      return;
    }

    if (isLensResultsUrl(currentUrl)) {
      const userQuery = active.payload && active.payload.query;
      if (userQuery && !active.queryApplied) {
        try {
          const resultsUrl = new URL(currentUrl);
          if (!resultsUrl.searchParams.get('q')) {
            active.queryApplied = true;
            resultsUrl.searchParams.set('q', userQuery);
            logToHost('info', `Applying question to Google Lens results for ${jobId}`);
            chrome.tabs.update(tabId, { url: resultsUrl.toString() });
            return;
          }
          active.queryApplied = true;
        } catch {
          active.queryApplied = true;
        }
      }

      logToHost('info', `Google Lens results loaded for ${jobId}: ${currentUrl.slice(0, 100)}`);
      lastStatus = userQuery
        ? 'Uploaded image and question to Google Lens.'
        : 'Uploaded to Google Lens.';
      savePopupStatus();
      finishJob(jobId, { state: 'opened', strategy: 'form-post' });
      return;
    }

    // If /v3/upload bounced to a generic non-search page once complete, try DOM fallback.
    if (changeInfo.status === 'complete' && currentUrl.includes('lens.google.com/v3/upload')) {
      runDomFallback(jobId, tabId, active.payload, 'unexpected /v3/upload response');
      return;
    }
  }
});

function handleHostMessage(msg) {
  if (!msg || typeof msg !== 'object') return;

  switch (msg.type) {
    case 'HELLO_ACK':
      desktopConnected = true;
      lastStatus = 'Connected to ScreenLens desktop app';
      savePopupStatus();
      break;

    case 'PING':
      desktopConnected = true;
      sendToHost({ type: 'PONG', ts: Date.now() });
      savePopupStatus();
      break;

    case 'CAPTURE_READY':
      handleCaptureReady(msg);
      break;

    default:
      break;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'POPUP_GET_STATUS') {
    sendResponse({
      connected: desktopConnected,
      hasPort: Boolean(nativePort),
      lastStatus,
      extensionId: chrome.runtime.id,
    });
    return true;
  }

  if (msg.type === 'POPUP_RECONNECT') {
    if (nativePort) {
      try {
        nativePort.disconnect();
      } catch {
        // ignore
      }
      nativePort = null;
    }
    reconnectAttempt = 0;
    connectNative();
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'UPLOAD_PAGE_GET_PAYLOAD') {
    const payload = uploadPayloads.get(msg.jobId);
    if (!payload) {
      sendResponse({ ok: false, reason: 'No pending payload found.' });
      return true;
    }
    // Single-use handover to upload.js (activeUploads retains copy for DOM fallback only).
    uploadPayloads.delete(msg.jobId);
    sendResponse({ ok: true, ...payload });
    return true;
  }

  if (msg.type === 'UPLOAD_PAGE_SUBMITTING') {
    logToHost('info', `Submitting multipart form POST to Google Lens for ${msg.jobId}`);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === 'UPLOAD_PAGE_SUBMIT_ERROR') {
    const active = activeUploads.get(msg.jobId);
    if (active && !active.settled) {
      runDomFallback(msg.jobId, active.tabId, active.payload, msg.reason || 'upload page error');
    }
    sendResponse({ ok: true });
    return true;
  }

  return false;
});

chrome.runtime.onStartup.addListener(() => connectNative());
chrome.runtime.onInstalled.addListener(() => connectNative());

connectNative();
