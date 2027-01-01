'use strict';

const dotEl = document.getElementById('dot');
const statusEl = document.getElementById('status');
const extIdEl = document.getElementById('extId');
const reconnectBtn = document.getElementById('reconnectBtn');

function refresh() {
  chrome.runtime.sendMessage({ type: 'POPUP_GET_STATUS' }, (res) => {
    if (chrome.runtime.lastError || !res) {
      dotEl.className = 'dot off';
      statusEl.textContent = 'Extension background worker unavailable.';
      return;
    }

    dotEl.className = res.connected ? 'dot ok' : 'dot off';
    statusEl.textContent = res.lastStatus || (res.connected ? 'Connected' : 'Disconnected');
    extIdEl.textContent = `ID: ${res.extensionId}`;
  });
}

reconnectBtn.addEventListener('click', () => {
  statusEl.textContent = 'Reconnecting...';
  chrome.runtime.sendMessage({ type: 'POPUP_RECONNECT' }, () => {
    setTimeout(refresh, 400);
  });
});

refresh();
