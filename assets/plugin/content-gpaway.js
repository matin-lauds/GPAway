(() => {
  'use strict';
  if (location.origin !== 'https://gpaway.cn' || globalThis.__gpawayBridgeReady) return;
  globalThis.__gpawayBridgeReady = true;

  // 通知页面插件已就绪。
  function announceReady() {
    window.postMessage({ type: 'GPAWAY_EXTENSION_READY', version: chrome.runtime.getManifest().version }, location.origin);
  }
  announceReady();
  window.addEventListener('message', (e) => {
    if (e.origin === location.origin && e.source === window && e.data?.type === 'GPAWAY_EXTENSION_PING') announceReady();
  });

  // 向页面发送请求。
  function requestPage(reqType, resType, extra = {}, timeoutMs = 15000) {
    return new Promise((resolve) => {
      const reqId = 'gp_' + crypto.randomUUID();
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, error: 'timeout' });
      }, timeoutMs);
      // 处理插件消息。
      function onMsg(e) {
        if (e.origin !== location.origin || e.source !== window || !e.data || e.data.type !== resType || e.data.reqId !== reqId) return;
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(e.data);
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ type: reqType, reqId, ...extra }, location.origin);
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (_sender?.id !== chrome.runtime.id || !msg?.type || !/^\/app(?:\/|$)/.test(location.pathname)) return;
    if (msg.type === 'GPAWAY_CHECK_AUTH') {
      requestPage('GPAWAY_AUTH_STATUS_REQ', 'GPAWAY_AUTH_STATUS_RES', {}, 4000)
        .then((res) => sendResponse({...res,language:document.documentElement.dataset.lang}))
        .catch((err) => sendResponse({ ok: false, loggedIn: false, error: String(err?.message || err) }));
      return true;
    }
    if (msg.type === 'GPAWAY_AUTO_SYNC' && msg.payload) {
      requestPage('GPAWAY_AUTO_SYNC_REQ', 'GPAWAY_AUTO_SYNC_RES', { payload: msg.payload }, 15000)
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
      return true;
    }
  });
})();
