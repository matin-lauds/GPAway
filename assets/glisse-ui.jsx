import React, { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Glass, Button, Progress, SegmentedControl } from 'glisse';

// 保持增强控件与原按钮同步。
function SyncedControl({ target, buttons, items, selection, label }) {
  // 获取选中值。
  const activeValue = () => buttons.find(button =>
    button.getAttribute(selection) === (selection === 'aria-current' ? 'page' : 'true')
  )?.dataset.glisseValue ?? items[0].value;
  const [value, setValue] = useState(activeValue);

  useLayoutEffect(() => {
    const observer = new MutationObserver(() => setValue(activeValue()));
    buttons.forEach(button => observer.observe(button, { attributes: true, attributeFilter: [selection] }));
    target.removeAttribute('role');
    target.removeAttribute('aria-label');
    target.dataset.glisseEnhanced = '';
    return () => observer.disconnect();
  }, []);

  return <SegmentedControl size="lg" aria-label={label} items={items} value={value} onValueChange={next => {
    buttons.find(button => button.dataset.glisseValue === next)?.click();
    setValue(activeValue());
  }} />;
}

// 增强指定控件。
function enhance(selector, attribute, selection, label) {
  const target = document.querySelector(selector);
  if (!target) return;
  const buttons = [...target.querySelectorAll(`button[data-${attribute}]`)];
  if (!buttons.length) return;
  const items = buttons.map(button => {
    const value = button.getAttribute(`data-${attribute}`);
    button.dataset.glisseValue = value;
    return {
      value,
      label: button.textContent.trim()
    };
  });
  const host = document.createElement('div');
  host.className = 'gpaway-glisse-host';
  target.append(host);
  createRoot(host).render(<SyncedControl target={target} buttons={buttons}
    items={items} selection={selection} label={label} />);
}

enhance('#auth-tabs', 'auth-mode', 'aria-selected', '账号操作');
enhance('.registration-source', 'registration-source', 'aria-pressed', '选课来源');


const overview = document.getElementById('overview');
const progressRoots = new Map();

// 增强进度条。
function enhanceProgress() {
  for (const [progress, root] of progressRoots) {
    if (!progress.isConnected) {
      root.unmount();
      progressRoots.delete(progress);
    }
  }
  for (const progress of overview.querySelectorAll('progress:not([hidden])')) {
    const host = document.createElement('div');
    host.className = 'gpaway-glisse-progress';
    progress.after(host);
    const root = createRoot(host);
    progressRoots.set(progress, root);
    root.render(<Progress aria-label={progress.getAttribute('aria-label')} max={progress.max} value={progress.value} />);
    progress.hidden = true;
  }
}

new MutationObserver(enhanceProgress).observe(overview, { childList: true });
enhanceProgress();

const toast = document.getElementById('toast');
const toastRoot = createRoot(toast);
// 渲染全局提示。
window.__gpawayRenderToast = (message, undo) => {
  // 确保撤销操作只执行一次。
  const undoOnce = () => {
    const action = undo;
    undo = undefined;
    action?.();
  };
  flushSync(() => toastRoot.render(message ? (
    <Glass className="gpaway-toast" variant="regular">
      <span>{message}</span>
      {undo && <Button size="sm" onClick={undoOnce}>撤销</Button>}
    </Glass>
  ) : null));
};
