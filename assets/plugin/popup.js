(() => {
  'use strict';

  const GPAWAY_APP_URL = 'https://gpaway.cn/app';
  const GPAWAY_PATTERNS = ['https://gpaway.cn/app*'];
  const frame = document.getElementById('gp-live-ui');
  const uiOrigin = 'https://gpaway.cn'
  // 外层扩展和站内弹窗是两个文档。先使用浏览器语言，收到站点语言后再对齐标题和读屏标签。
  function setPopupLanguage(language) {
    if (!language) return;
    const lang = !/^zh/i.test(language) ? 'en' : /TW|HK|MO|Hant/i.test(language) ? 'zh-Hant' : 'zh';
    const title = { en:'GPAway · Course Sync', zh:'GPAway · 课程同步助手', 'zh-Hant':'GPAway · 課程同步助手' }[lang];
    document.documentElement.lang = lang;
    document.title = title;
    frame.title = title;
  }
  setPopupLanguage(chrome.i18n?.getUILanguage?.());
  frame.src = uiOrigin + '/assets/plugin-ui/popup.html#' + encodeURIComponent(location.origin)
  let gpawayTabId = null;
  let targetAccount, scan;
  let revision = 0;
  let syncing = false;
  function isAppTab(tab) {
    try {
      const url = new URL(tab.url);
      return url.origin === uiOrigin && /^\/app(?:\/|$)/.test(url.pathname);
    } catch { return false; }
  }

  // 只有本次扫描返回的课程可供选择，校准只改变在读与已注册状态。
  function selectedRows(payload) {
    if (!scan || payload?.mode !== scan.data.mode || !Array.isArray(payload.courses) ||
        !payload.courses.length || payload.courses.length > scan.data.courses.length) return null;
    const key = row => JSON.stringify([row.code, row.term, row.title, row.grade]);
    const available = new Map(scan.data.courses.map(row => [key(row), row]));
    const flexible = ['REGISTERED_NOT_STARTED', 'IN_PROGRESS'];
    const rows = [];
    for (const item of payload.courses) {
      if (!item || typeof item.code !== 'string') return null;
      const id = key(item);
      const original = available.get(id);
      if (!original) return null;
      available.delete(id);
      if (item.state !== original.state && !(flexible.includes(item.state) && flexible.includes(original.state))) return null;
      rows.push({...original, state:item.state, isUpdate:item.isUpdate === true});
    }
    return rows;
  }

  // 等待指定时长。
  const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

  // 等待标签页加载完成。
  function waitForTabComplete(tabId, timeoutMs = 8000) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        chrome.tabs.onUpdated.removeListener(onUpd);
        resolve();
      }, timeoutMs);
      // 响应标签页更新。
      function onUpd(id, info) {
        if (id === tabId && info.status === 'complete') {
          if (done) return;
          done = true;
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(onUpd);
          resolve();
        }
      }
      chrome.tabs.onUpdated.addListener(onUpd);
      chrome.tabs.get(tabId).then((t) => {
        if (t && t.status === 'complete' && !done) {
          done = true;
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(onUpd);
          resolve();
        }
      }).catch(() => {});
    });
  }

  // 必要时注入脚本并发送消息。
  async function sendWithInject(tabId, file, message) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, message);
      if (res) return res;
    } catch {}
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
      await sleep(120);
      return await chrome.tabs.sendMessage(tabId, message);
    } catch {
      return null;
    }
  }

  // 响应操作事件。
  async function handleAction(action, payload) {
    if (action === 'CLOSE_POPUP') {
      window.close();
      return { ok: true };
    }
    if (action === 'OPEN_GPAWAY') {
      if (gpawayTabId && isAppTab(await chrome.tabs.get(gpawayTabId).catch(() => null))) {
        try {
          await chrome.tabs.update(gpawayTabId, { active: true });
          window.close();
          return { ok: true };
        } catch {}
      }
      await chrome.tabs.create({ url: GPAWAY_APP_URL, active: true });
      window.close();
      return { ok: true };
    }
    if (action === 'CHECK_AUTH') {
      const version = ++revision;
      targetAccount = null;
      let tabs = [];
      try { tabs = await chrome.tabs.query({ url: GPAWAY_PATTERNS }); } catch {}
      let targetTab = tabs.find(t => t.id === gpawayTabId && isAppTab(t)) || tabs.find(isAppTab);
      if (!targetTab) {
        targetTab = await chrome.tabs.create({ url: GPAWAY_APP_URL, active: false });
        await waitForTabComplete(targetTab.id, 9000);
        targetTab = await chrome.tabs.get(targetTab.id);
      }
      if (version !== revision || !targetTab?.id || !isAppTab(targetTab)) return { ok: true, loggedIn: false };
      gpawayTabId = targetTab.id;
      let authRes = null;
      for (let i = 0; i < 8; i++) {
        authRes = await sendWithInject(targetTab.id, 'content-gpaway.js', { type: 'GPAWAY_CHECK_AUTH' });
        if (version !== revision) return {ok:false, loggedIn:false};
        if (authRes && authRes.loggedIn) break;
        if (authRes && !authRes.bootPending && authRes.ok !== false) break;
        if (i < 7) await sleep(450);
        if (version !== revision) return {ok:false, loggedIn:false};
      }
      targetAccount = authRes?.loggedIn ? authRes.targetAccount : null;
    if (['zh', 'zh-Hant', 'en'].includes(authRes?.language)) setPopupLanguage(authRes.language);
      if (scan?.account !== targetAccount || scan?.tab !== gpawayTabId) scan = null;
      return authRes || { ok: true, loggedIn: false };
    }
    if (action === 'SCAN_ACTIVE_TAB') {
      scan = null;
      if (!targetAccount || !gpawayTabId) return {ok:false, error:'not_logged_in'};
      const version = ++revision;
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab || !activeTab.id) return { ok: false, message: '无法获取当前标签页。', warn: true };
      const url = activeTab.url || '';
      let host
      try {
        const site = new URL(url)
        if (site.protocol === 'https:') host = site.hostname
      } catch {}
      // 判断页面归属。
      const belongs = suffix => host === suffix || host?.endsWith('.' + suffix)
      const isUS = belongs('kean.edu') || belongs('elluciancloud.com')
      const isCN = belongs('wku.edu.cn')
      if (!isUS && !isCN) {
        return { ok: false, message: '请打开 KeanWISE（美方课表/成绩）或温肯中方教务系统（My Class Schedule）后再点开插件。' };
      }
      const res = await sendWithInject(activeTab.id, 'content-keanwise.js', {
        type: 'KEANWISE_EXTRACT',
        rules: payload?.rules || null,
        calibratedTerm: payload?.calibratedTerm || null
      });
      if (!res || !res.ok) return { ok: false, message: '读取失败，请刷新当前教务页面后重试。', warn: true };
      const source = await chrome.tabs.get(activeTab.id);
      if (version !== revision || source.url !== url || res.data?.mode !== (isCN ? 'CHINA' : 'US'))
        return {ok:false, error:'sync_failed'};
      if (res.data.recognized === false) return {ok:true, data:res.data};
      if (!Array.isArray(res.data.courses)) return {ok:false, error:'sync_failed'};
      scan = {account:targetAccount, tab:gpawayTabId, sourceId:activeTab.id, url, data:res.data};
      return { ok: true, data: scan.data };
    }
    if (action === 'SYNC_TO_GPAWAY') {
      if (!scan || !targetAccount || scan.account !== targetAccount || scan.tab !== gpawayTabId) return {ok:false,error:'登录账号已变更，请重新扫描'};
      if (syncing) return {ok:false,error:'sync_failed'};
      const courses = selectedRows(payload);
      if (!courses) return {ok:false,error:'sync_failed'};
      syncing = true;
      try {
        const pending = scan;
        const version = revision;
        const [tab, source] = await Promise.all([chrome.tabs.get(pending.tab), chrome.tabs.get(pending.sourceId)]);
        if (pending !== scan || revision !== version || !isAppTab(tab) || source.url !== pending.url)
          return {ok:false,error:'sync_failed'};
        // 消息可能已写入后才丢失响应，不自动重试写操作。
        const res = await chrome.tabs.sendMessage(pending.tab, {
          type:'GPAWAY_AUTO_SYNC', payload:{mode:pending.data.mode, cohort:payload.cohort, currentTerm:payload.currentTerm, courses, targetAccount}
        });
        return res || {ok:false,error:'sync_failed'};
      } finally { syncing = false; }
    }
    return { ok: false, error: 'unknown_action' };
  }

  window.addEventListener('message', async (e) => {
    if (e.source !== frame.contentWindow || e.origin !== uiOrigin || !e.data || !e.data.type) return;
    if (e.data.type === 'GP_BRIDGE_RESIZE') {
      const h = Math.max(240, Math.min(580, Number(e.data.height) || 260));
      document.documentElement.style.height = h + 'px';
      document.body.style.height = h + 'px';
      return;
    }
    if (e.data.type === 'GP_BRIDGE_REQ' && typeof e.data.reqId === 'string' && e.data.reqId.length <= 96) {
      const result = await handleAction(e.data.action, e.data.payload).catch(() => ({ok:false,error:'sync_failed'}));
      frame.contentWindow?.postMessage({ type: 'GP_BRIDGE_RES', reqId: e.data.reqId, result }, uiOrigin);
    }
  });
})();
