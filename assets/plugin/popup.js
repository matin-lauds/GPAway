(() => {
  'use strict';

  const GPAWAY_APP_URL = 'https://gpaway.cn/app';
  const GPAWAY_PATTERNS = ['https://gpaway.cn/app*'];
  const frame = document.getElementById('gp-live-ui');
  const uiOrigin = location.origin
  // 外层扩展和内置弹窗是两个文档。先使用浏览器语言，收到站点语言后再对齐标题和读屏标签。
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
      return url.origin === new URL(GPAWAY_APP_URL).origin && /^\/app(?:\/|$)/.test(url.pathname);
    } catch { return false; }
  }

  const rowKey = row => JSON.stringify([row.code, row.term, row.title, row.grade, row.termCode, row.section]);

  // 教务页面可在不改变网址的情况下切换学期、用户或班级。只复核已勾选的原始行。
  async function stillDisplayed(pending, courses) {
    const result = await chrome.tabs.sendMessage(pending.sourceId, {
      type:'KEANWISE_EXTRACT', calibratedTerm:pending.calibratedTerm
    });
    const fresh = result?.data;
    if (!result?.ok || fresh?.mode !== pending.data.mode || !Array.isArray(fresh.courses)) return false;
    const selected = new Set(courses.map(rowKey));
    const current = new Map(fresh.courses.map(row => [rowKey(row), row]));
    return pending.data.courses.every(row => !selected.has(rowKey(row)) ||
      JSON.stringify(current.get(rowKey(row))) === JSON.stringify(row));
  }

  // 只有本次扫描返回的课程可供选择，校准只改变在读与已注册状态。
  function selectedRows(payload) {
    if (!scan || payload?.mode !== scan.data.mode || !Array.isArray(payload.courses) ||
        !payload.courses.length || payload.courses.length > scan.data.courses.length) return null;
    const available = new Map(scan.data.courses.map(row => [rowKey(row), row]));
    const flexible = ['REGISTERED_NOT_STARTED', 'IN_PROGRESS'];
    const rows = [];
    for (const item of payload.courses) {
      if (!item || typeof item.code !== 'string') return null;
      const id = rowKey(item);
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

  // Runs in the top frame only while this action popup is open. The school does
  // not have a persistent content script. Never click a control by text, screen
  // position or a URL taken from a page.
  function inspectKeanwiseView(expected, step) {
    if (window !== window.top || location.href !== expected || location.protocol !== 'https:' ||
        !['kean-ss.colleague.elluciancloud.com','selfservice.kean.edu'].includes(location.hostname) ||
        location.port || location.username || location.password || document.hidden ||
        !/^\/Student(?:\/|$)/i.test(location.pathname)) return 'blocked';
    const visible = el => !!el?.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    if (document.readyState === 'loading') return 'loading';
    if (/\/(?:login|signin|signout|logout|account|auth|payment|checkout|consent)(?:\/|$)/i.test(location.pathname) ||
        [...document.querySelectorAll('input[type="password"], [aria-modal="true"], [role="dialog"], [role="alertdialog"], dialog[open]')].some(visible)) return 'blocked';
    const path = location.pathname.replace(/\/$/,'').toLowerCase();
    if (path === '/student/student/grades') return 'grades';
    const degree = path === '/student/planning/degreeplans';
    const timeline = degree && document.querySelectorAll('a#schedplan-timeline-tablink[role="tab"]');
    if (degree && timeline.length === 1 && timeline[0].getAttribute('aria-expanded') === 'true') {
      const panel = document.getElementById('schedplan-dp');
      if (!visible(panel) || timeline[0].getAttribute('href') !== '#schedplan-dp') return 'loading';
      const cards = panel.querySelectorAll('li.dp-termouter div.dp-coursebubble');
      const terms = panel.querySelectorAll('li.dp-termouter');
      if (!terms.length || !cards.length || panel.getAttribute('aria-busy') === 'true') return 'loading';
      return 'timeline:' + terms.length + ':' + cards.length;
    }
    if (step === 'wait') return 'loading';
    // Never leave an edit unfinished. Also guard against controls inside a form
    // whose containing dialog has not yet been marked as modal.
    for (const el of document.querySelectorAll('input, select, textarea, [contenteditable="true"]')) {
      if (!visible(el) || el.disabled || el.readOnly || ['submit','button','reset','hidden'].includes(el.type)) continue;
      if (el.isContentEditable || el.type === 'file' && el.files?.length) return 'blocked';
      if (el.tagName === 'SELECT') {
        if (Array.from(el.options).some(option => option.selected !== option.defaultSelected) &&
            (el.selectedIndex > 0 || Array.from(el.options).some(option => option.defaultSelected))) return 'blocked';
      } else if (['checkbox','radio'].includes(el.type) ? el.checked !== el.defaultChecked : el.value !== el.defaultValue) return 'blocked';
    }
    if (!degree) return step === 'start' ? 'navigate' : 'blocked';
    if (!timeline.length) return 'loading';
    const tab = timeline[0], group = tab.closest('[role="tablist"]');
    const panel = document.getElementById('schedplan-dp');
    if (timeline.length !== 1 || !visible(tab) || !group || !panel?.classList.contains('esg-tab__panel') ||
        !tab.classList.contains('esg-tab__link') || tab.getAttribute('data-toggle') !== 'tab' ||
        tab.getAttribute('href') !== '#schedplan-dp' || tab.getAttribute('aria-disabled') === 'true' ||
        tab.hasAttribute('onclick') || tab.hasAttribute('download') || tab.hasAttribute('target') ||
        !group.querySelector('a#schedplan-schedule-tablink[role="tab"][href="#schedplan-schedule"]')) return 'blocked';
    if (step === 'start' || step === 'select') {
      tab.click();
      return 'selected';
    }
    return 'blocked';
  }

  async function openTimeline(tab, version) {
    const first = new URL(tab.url);
    if (!['kean-ss.colleague.elluciancloud.com','selfservice.kean.edu'].includes(first.hostname)) return tab;
    if (first.protocol !== 'https:' || first.port || first.username || first.password) return null;
    const target = new URL('/Student/Planning/DegreePlans', first.origin).href;
    let expected = tab.url, step = 'start', last = '';
    const deadline = Date.now() + 16000;
    while (Date.now() < deadline && version === revision) {
      const current = await chrome.tabs.get(tab.id);
      if (!current.active || current.url !== expected || version !== revision) return null;
      const [check] = await chrome.scripting.executeScript({
        target:{tabId:tab.id}, func:inspectKeanwiseView, args:[expected,step]
      });
      const state = check?.result;
      if (!state || state === 'blocked' || version !== revision) return null;
      if (state === 'grades' || (state.startsWith('timeline:') && last === state)) return current;
      if (state === 'navigate' && step === 'start') {
        const before = await chrome.tabs.get(tab.id);
        if (version !== revision || !before.active || before.url !== expected || before.pendingUrl) return null;
        expected = target;
        step = 'select';
        await chrome.tabs.update(tab.id,{url:target});
        await waitForTabComplete(tab.id,9000);
      } else {
        if (state === 'selected' || state.startsWith('timeline:')) step = 'wait';
        await sleep(240);
      }
      last = state;
    }
    return null;
  }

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
      ++revision;
      scan = null;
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
      if (version !== revision) return {ok:false, loggedIn:false};
      // 首次以最近使用的 GPAway 页面为准。复核时仍绑定扫描所用的页面。
      const apps = tabs.filter(tab => tab.id && isAppTab(tab))
        .sort((a,b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
      let targetTab = apps.find(t => t.id === gpawayTabId) || apps[0];
      if (!targetTab) {
        targetTab = await chrome.tabs.create({ url: GPAWAY_APP_URL, active: false });
        await waitForTabComplete(targetTab.id, 9000);
        targetTab = await chrome.tabs.get(targetTab.id);
      }
      if (version !== revision || !targetTab?.id || !isAppTab(targetTab)) return { ok: true, loggedIn: false };
      const check = tab => sendWithInject(tab.id, 'content-gpaway.js', { type: 'GPAWAY_CHECK_AUTH' });
      let authRes = null;
      for (let i = 0; i < 8; i++) {
        authRes = await check(targetTab);
        if (version !== revision) return {ok:false, loggedIn:false};
        if (authRes?.loggedIn || authRes?.error === 'stale_data') break;
        if (authRes && !authRes.bootPending && authRes.ok !== false) break;
        if (i < 7) await sleep(450);
        if (version !== revision) return {ok:false, loggedIn:false};
      }
      // 清空学期后，旧标签可能仍保留原课表。只接受同一账号的新摘要，否则将原错误交给弹窗。
      if (authRes?.error === 'stale_data' && typeof authRes.targetAccount === 'string' && authRes.targetAccount.trim()) {
        for (const tab of apps) {
          if (tab.id === targetTab.id) continue;
          const candidate = await check(tab);
          if (version !== revision) return {ok:false, loggedIn:false};
          if (!candidate?.ok || !candidate.loggedIn || candidate.bootPending || candidate.error ||
              candidate.targetAccount !== authRes.targetAccount) continue;
          targetTab = tab;
          authRes = candidate;
          break;
        }
      }
      gpawayTabId = targetTab.id;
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
      let url = activeTab.url || '';
      let host
      try {
        const site = new URL(url)
        if (site.protocol === 'https:') host = site.hostname
      } catch {}
      // 判断页面归属。
      const belongs = suffix => host === suffix || host?.endsWith('.' + suffix)
      const isUS = belongs('kean.edu') || host === 'kean-ss.colleague.elluciancloud.com'
      const isCN = host === 'ps.wku.edu.cn'
      if (!isUS && !isCN) {
        return { ok: false, message: '请打开 KeanWISE（美方课表/成绩）或温肯中方教务系统（My Class Schedule）后再点开插件。' };
      }
      if (isUS) {
        const ready = await openTimeline(activeTab,version).catch(()=>null);
        if (!ready) return {ok:false,warn:true,message:'未切换页面。请检查是否已登录或有未完成的操作，再到 Plan & Schedule → Timeline 打开插件。'};
        url = ready.url;
      }
      const res = await sendWithInject(activeTab.id, 'content-keanwise.js', {
        type: 'KEANWISE_EXTRACT',
        calibratedTerm: payload?.calibratedTerm || null
      });
      if (!res || !res.ok) return { ok: false, message: '读取失败，请刷新当前教务页面后重试。', warn: true };
      const source = await chrome.tabs.get(activeTab.id);
      if (version !== revision || source.url !== url || res.data?.mode !== (isCN ? 'CHINA' : 'US'))
        return {ok:false, error:'sync_failed'};
      if (res.data.recognized === false) return {ok:true, data:res.data};
      if (!Array.isArray(res.data.courses)) return {ok:false, error:'sync_failed'};
      scan = {account:targetAccount, tab:gpawayTabId, sourceId:activeTab.id, url, data:res.data,
        calibratedTerm:payload?.calibratedTerm || null};
      return { ok: true, data: scan.data };
    }
    if (action === 'SYNC_TO_GPAWAY') {
      if (!scan || !targetAccount || scan.account !== targetAccount || scan.tab !== gpawayTabId) return {ok:false,error:'登录账号已变更，请重新扫描'};
      if (syncing) return {ok:false,error:'sync_failed'};
      const courses = selectedRows(payload);
      if (!courses) return {ok:false,error:'sync_failed'};
      syncing = true;
      const pending = scan;
      const version = revision;
      let sent = false;
      try {
        const unchanged = await stillDisplayed(pending, courses);
        const [tab, source] = await Promise.all([chrome.tabs.get(pending.tab), chrome.tabs.get(pending.sourceId)]);
        if (pending !== scan || revision !== version) return {ok:false,error:'account_changed'};
        if (!unchanged || !isAppTab(tab) || source.url !== pending.url) {
          scan = null;
          return {ok:false,error:'source_changed'};
        }
        // 消息可能已写入后才丢失响应，不自动重试写操作。
        sent = true;
        const res = await chrome.tabs.sendMessage(pending.tab, {
          type:'GPAWAY_AUTO_SYNC', payload:{mode:pending.data.mode, cohort:payload.cohort, currentTerm:payload.currentTerm, courses, targetAccount}
        });
        if (pending !== scan || revision !== version) return {ok:false,error:'account_changed'};
        if (res?.ok && (!Number.isInteger(res.imported) || res.imported < 0 || res.imported > courses.length)) {
          scan = null;
          return {ok:false,error:'timeout'};
        }
        if (res?.ok && res.imported > 0) {
          // 部分成功也不重放该批。未勾选的课程仍可分批确认。
          const consumed = new Set(courses.map(rowKey));
          pending.data.courses = pending.data.courses.filter(row => !consumed.has(rowKey(row)));
        } else if (!res?.ok && !['invalid_grade','cancelled'].includes(res?.error)) {
          scan = null;
        }
        return res || {ok:false,error:'sync_failed'};
      } catch {
        if (pending === scan) scan = null;
        return {ok:false,error:sent ? 'timeout' : 'source_changed'};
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
