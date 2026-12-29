'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

test('course favorites displays non-Plus membership state inline without any popup', () => {
  const guideJs = fs.readFileSync('assets/guide.js', 'utf8')
  const guideCss = fs.readFileSync('assets/guide.css', 'utf8')
  assert.equal(/\b(window\.)?alert\s*\(/.test(guideJs), false, 'guide.js must not call browser alert')
  assert.ok(guideJs.includes('function renderFavoritesNotice('))
  assert.ok(guideJs.includes('cg-favorites-gate'))
  assert.ok(guideJs.includes('cg-star-gate'))
  assert.ok(guideJs.includes('function openPlansDialog('))
  assert.ok(guideCss.includes('.cg-favorites-gate'))
  assert.ok(guideCss.includes('.cg-star-gate'))
  assert.ok(guideCss.includes('dialog.gp-app-dialog'))
})

test('cloud sync, subpages, settings notice, and i18n route alerts and confirms to in-app dialogs', () => {
  const cloudJs = fs.readFileSync('assets/cloud-account-entry.js', 'utf8')
  const subpageJs = fs.readFileSync('assets/subpage-auth.js', 'utf8')
  const noticeJs = fs.readFileSync('assets/settings-notice.js', 'utf8')
  const i18nJs = fs.readFileSync('assets/site-i18n.js', 'utf8')
  const subCss = fs.readFileSync('assets/subpages.css', 'utf8')

  assert.equal(/(?:^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/.test(cloudJs), false, 'cloud-account-entry.js must not call native dialogs')
  assert.equal(/(?:^|[^\w.$])(window\.)?(alert|confirm|prompt)\s*\(/.test(subpageJs), false, 'subpage-auth.js must not call native dialogs')
  assert.ok(cloudJs.includes('function confirmInApp('))
  assert.ok(subpageJs.includes('function showSubpageAlert('))
  assert.ok(subCss.includes('dialog.subpage-dialog'))
  assert.ok(noticeJs.includes('window.__gpawayDialog = {'))
  assert.ok(noticeJs.includes('normalizeAlertOptions'))
  assert.ok(i18nJs.includes('showFallbackInAppAlert'))
})

test('subscription dialog resets cached plan state when switching active account', () => {
  const subJs = fs.readFileSync('assets/subscription.js', 'utf8')
  assert.ok(subJs.includes('stateOwner'))
  assert.ok(subJs.includes('if(stateOwner&&stateOwner!==owner)'))
})
