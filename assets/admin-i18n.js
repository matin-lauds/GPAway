(() => {
  'use strict';

  // Match complete UI messages. Keep names, subjects, notes and other slot values verbatim.
  function createTranslator({ labels, templates }, i18n) {
    const rules = Object.entries(templates).map(([source, english]) => {
      const parts = source.split(/\{\d+\}/).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      // A leading count must not swallow a longer message, e.g. "已选 5 人".
      const countFirst = /^\{0\}(?: |（入)/.test(source);
      const pattern = parts.map((part, i) => {
        if (!i) return part;
        const slot = countFirst && i === 1 ? '([\\d,.—]+)' : '(.+?)';
        return slot + part;
      }).join('');
      return { source, english, pattern: new RegExp('^' + pattern + '$', 'u') };
    });

    function localize(source, english) {
      return i18n.isEn() ? english : i18n.toTraditional?.(source) ?? source;
    }

    function lookup(text) {
      return Object.hasOwn(labels, text) ? localize(text, labels[text]) : text;
    }

    // Only these slots contain more interface labels. Even a subject named "删除" stays intact.
    const labelSlots = /^(?:协议 |跳到章节 |最近使用：|思考|模型服务配置加载失败|套餐：|已将 |将关闭 |将永久删除 |当前显示 |已填写 |仅发送一封|\{0\}(?:尚未|未完成|邮件|：未填写))/;
    function translateMessage(text) {
      if (!/[\u3400-\u9fff]/.test(text)) return text;
      if (Object.hasOwn(labels, text)) return lookup(text);
      if (/^(?:思考|已发 1 天).* · /.test(text)) {
        return text.split(' · ').map(translateMessage).join(' · ');
      }
      for (const { source, english, pattern } of rules) {
        const match = pattern.exec(text);
        if (!match) continue;
        return localize(source, english).replace(/\{(\d+)\}/g, (_, index) => {
          const value = match[Number(index) + 1];
          return labelSlots.test(source) ? lookup(value) : value;
        });
      }
      // Dashboard metadata consists of individually labelled fields.
      if (text.includes(' · ')) return text.split(' · ').map(translateMessage).join(' · ');
      const field = text.indexOf('　');
      if (field > 0) return lookup(text.slice(0, field)) + text.slice(field);
      return text;
    }

    return raw => {
      if (i18n.isZh() || !raw || raw.length > 2048) return raw;
      const key = raw.trim();
      const result = translateMessage(key);
      return result === key ? raw : raw.replace(key, () => result);
    };
  }

  if (typeof module !== 'undefined') module.exports = { createTranslator };
  if (typeof window === 'undefined') return;
  const i18n = window.GPAwayI18n;
  if (!i18n?.getLang || !i18n.toTraditional || !window.GPAwayAdminMessages) {
    document.documentElement.lang = 'zh-CN';
    document.documentElement.dataset.lang = 'zh';
    return;
  }
  const translate = createTranslator(window.GPAwayAdminMessages, i18n);
  window.GPAwayAdminTranslate = translate;

  // Never translate editable values, email templates or the contents of a record.
  const skip = [
    'script', 'style', 'template', 'code', 'pre', 'iframe', '[data-i18n-skip]',
    '[contenteditable="true"]', '.ad-record-body:not(#legal-visual-editor)', '.ad-template-fixed', '.ad-note-chip',
    '#mc-language', '#mc-preview-subject', '#mc-preview-summary', '#mc-contacts b',
    '#mc-rows b', '#mc-recap b', '#mc-recap li', '#legal-document', '#legal-section',
    '#inbox-list .ad-row-sub', '.ad-mail-meta strong', '.ad-secret-code',
    '.cc-heading', '.cc-hit strong', '.auth-device-meta',
    '.aim-table-card .ad-cell-primary', '.aim-table-card .ad-cell-sub'
  ].join(',');
  const attrs = ['aria-label', 'title', 'placeholder', 'alt', 'aria-description', 'data-tooltip'];
  // Reapply the Simplified original on every change, including after async renders.
  // Weak keys let the browser collect records when an admin switches tabs or signs out.
  const originals = new WeakMap();
  function update(node, attr) {
    const current = attr ? node.getAttribute(attr) : node.data;
    const fields = originals.get(node);
    const last = fields?.get(attr);
    const source = last && current === last.output ? last.source : current;
    if (!source) return;
    const output = translate(source);
    if (output === current) return;
    if (!fields) originals.set(node, new Map());
    originals.get(node).set(attr, { source, output });
    if (attr) node.setAttribute(attr, output);
    else node.data = output;
  }

  function visit(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement?.tagName !== 'TEXTAREA') update(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE || node.matches(skip)) return;
    for (const attr of attrs) if (node.hasAttribute(attr)) update(node, attr);
    for (const child of node.childNodes) visit(child);
  }

  const observer = new MutationObserver(records => {
    for (const { type, target, addedNodes, attributeName } of records) {
      if (!target.isConnected) continue;
      const parent = target.nodeType === Node.TEXT_NODE ? target.parentElement : target;
      if (!parent || parent.closest(skip)) continue;
      if (type === 'attributes') update(target, attributeName);
      else if (type === 'characterData') visit(target);
      else for (const node of addedNodes) if (node.isConnected) visit(node);
    }
  });

  const languages = [
    ['zh', '简体中文', '简体', '切换语言'],
    ['zh-Hant', '繁體中文', '繁體', '切換語言'],
    ['en', 'English', 'EN', 'Switch language']
  ];
  const switchers = [...document.querySelectorAll('[data-admin-language]')].map((wrap, index) => {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'gp-lang-switch';
    toggle.id = index ? 'admin-lang-toggle' : 'lang-toggle';
    toggle.setAttribute('aria-haspopup', 'menu');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<svg class="lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5a14.5 14.5 0 0 1 0 19M12 2.5a14.5 14.5 0 0 0 0 19"/></svg>' +
      '<span class="lang-label-full"></span><span class="lang-label-short"></span>' +
      '<svg class="lang-caret" width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>';
    const menu = document.createElement('div');
    menu.className = 'gp-lang-menu';
    menu.id = toggle.id + '-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-labelledby', toggle.id);
    toggle.setAttribute('aria-controls', menu.id);
    menu.hidden = true;
    function close(restore = false) {
      if (menu.hidden) return;
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      if (restore) toggle.focus();
    }
    const items = languages.map(([code, label]) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.lang = code === 'zh' ? 'zh-CN' : code;
      item.className = 'gp-lang-item';
      item.setAttribute('role', 'menuitemradio');
      item.textContent = label;
      item.addEventListener('click', () => {
        close(true);
        i18n.setLang(code);
      });
      menu.append(item);
      return item;
    });
    function open() {
      for (const other of switchers) other.close();
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      menu.querySelector('.is-active').focus();
    }
    toggle.addEventListener('click', () => menu.hidden ? open() : close());
    wrap.addEventListener('keydown', event => {
      if (event.key === 'Escape') return close(true);
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      if (menu.hidden) return open();
      const next = items.indexOf(document.activeElement) + (event.key === 'ArrowUp' ? -1 : 1);
      const pos = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (next + items.length) % items.length;
      items[pos].focus();
    });
    wrap.addEventListener('focusout', event => {
      if (event.relatedTarget && !wrap.contains(event.relatedTarget)) close();
    });
    document.addEventListener('click', event => { if (!wrap.contains(event.target)) close(); });
    wrap.append(toggle, menu);
    wrap.hidden = false;
    return { close, sync() {
      const active = languages.findIndex(([code]) => code === i18n.getLang());
      const [, full, short, title] = languages[active];
      toggle.querySelector('.lang-label-full').textContent = full;
      toggle.querySelector('.lang-label-short').textContent = short;
      toggle.setAttribute('aria-label', title);
      items.forEach((item, i) => {
        item.classList.toggle('is-active', active === i);
        item.setAttribute('aria-checked', String(active === i));
        item.tabIndex = active === i ? 0 : -1;
      });
    } };
  });

  function refresh() {
    observer.disconnect();
    for (const switcher of switchers) switcher.sync();
    visit(document.querySelector('title'));
    visit(document.body);
    observer.observe(document.body, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attrs
    });
  }
  window.addEventListener('gpaway:langchange', refresh);
  refresh();
})();
