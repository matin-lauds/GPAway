const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')

const DASH_RE = /[\u2013\u2014]/
const CJK_RE = /[\u4e00-\u9fff]/

test('i18n-core supports zh, zh-Hant, and en normalization, browser auto-detect, and cleanEnTitle', () => {
  const core = require('../assets/i18n-core.js')
  assert.equal(core.normalizeLang('zh'), 'zh')
  assert.equal(core.normalizeLang('zh-CN'), 'zh')
  assert.equal(core.normalizeLang('zh-Hans'), 'zh')
  assert.equal(core.normalizeLang('zh-Hant'), 'zh-Hant')
  assert.equal(core.normalizeLang('zh-TW'), 'zh-Hant')
  assert.equal(core.normalizeLang('zh-HK'), 'zh-Hant')
  assert.equal(core.normalizeLang('tc'), 'zh-Hant')
  assert.equal(core.normalizeLang('en'), 'en')
  assert.equal(core.normalizeLang('en-US'), 'en')
  assert.equal(core.detectBrowserLang(['zh-CN']), 'zh')
  assert.equal(core.detectBrowserLang(['zh-TW', 'en-US']), 'zh-Hant')
  assert.equal(core.detectBrowserLang(['zh-HK']), 'zh-Hant')
  assert.equal(core.detectBrowserLang(['en-US', 'zh-CN']), 'en')
  assert.equal(core.detectBrowserLang(['ja-JP', 'en-US']), 'en')
  assert.equal(core.detectBrowserLang(['fr-FR']), 'en')
  assert.equal(core.detectBrowserLang([]), 'zh')
  assert.equal(core.cleanEnTitle('PRINCIPLES OF ACCOUNTING I'), 'Principles of Accounting I')
  assert.equal(core.cleanEnTitle('FINANCIAL INSTITUTIONS AND MARKETS'), 'Financial Institutions and Markets')
  assert.equal(core.cleanEnTitle('Corporate Finance I'), 'Corporate Finance I')
  assert.equal(core.cleanEnTitle('Accounting Information System （blan ket waiver of ACCT2232'), 'Accounting Information System')
  assert.equal(core.cleanEnTitle('PRECALCULUS FOR BUSINESS'), 'Precalculus for Business')
})

test('i18n-zh-hant disambiguates 1-to-many Simplified to Traditional phrases accurately', () => {
  const { toTraditional } = require('../assets/i18n-zh-hant.js')
  const cases = [
    ['以后', '以後'],
    ['页面', '頁面'],
    ['联系', '聯繫'],
    ['系统', '系統'],
    ['发送', '發送'],
    ['复核', '複核'],
    ['恢复', '恢復'],
    ['回复', '回覆'],
    ['隐私', '隱私'],
    ['云端', '雲端'],
    ['账号登录', '帳號登入'],
    ['退出登录', '登出'],
    ['注销', '註銷'],
    ['注释', '註釋'],
    ['注册', '註冊'],
    ['注意', '注意'],
    ['计划', '計劃'],
    ['规划', '規劃'],
    ['批准', '批准'],
    ['标准', '標準'],
    ['日历', '日曆'],
    ['历史', '歷史'],
    ['公里', '公里'],
    ['这里', '這裡'],
    ['皇后', '皇后'],
    ['头发', '頭髮'],
    ['面包', '麵包'],
    ['尽量', '儘量'],
    ['冲突', '衝突'],
    ['游泳', '游泳'],
    ['旅游', '旅遊'],
    ['制作', '製作'],
    ['制度', '制度'],
    ['只限', '僅限'],
    ['范围', '範圍'],
    ['轻松', '輕鬆'],
    ['干燥', '乾燥'],
    ['台湾', '臺灣'],
    ['平台', '平台'],
    ['后台', '後台'],
    ['汇总', '彙總'],
    ['汇率', '匯率'],
    ['必须', '必須'],
    ['验证', '驗證'],
    ['设置', '設定'],
    ['默认', '預設'],
    ['导出', '匯出'],
    ['缓存', '快取'],
    ['存储', '儲存'],
    ['隐私门户', '隱私門戶'],
    ['看见成绩之外', '看見成績之外'],
    ['四年课程、绩点与申研规划', '四年課程、績點與申研規劃'],
    ['登录失败，请检查网络。', '登入失敗，請檢查網路。'],
    ['万与儿够头婴愿断栖滚脚蛎践聋颤', '萬與兒夠頭嬰願斷棲滾腳蠣踐聾顫'],
    ['数学辅修、线性代数、数理先修、紧急标红、支撑、外壳、别喷喽、珐琅、灯笼', '數學輔修、線性代數、數理先修、緊急標紅、支撐、外殼、別噴嘍、琺琅、燈籠']
  ]
  for (const [src, exp] of cases) {
    assert.equal(toTraditional(src), exp, `zh-Hant mismatch for ${src}`)
  }
})

test('i18n-legal-en covers every block of legal-defaults.json with zero CJK and zero dashes', () => {
  const defaults = JSON.parse(fs.readFileSync('api/_lib/legal-defaults.json', 'utf8'))
  const { LEGAL_EN } = require('../assets/i18n-legal-en.js')

  for (const [docKey, defDoc] of Object.entries(defaults)) {
    assert.ok(LEGAL_EN[docKey]?.blocks, `Missing LEGAL_EN.${docKey}.blocks`)
    const expectedIds = Object.keys(defDoc.blocks)
    const actualIds = Object.keys(LEGAL_EN[docKey].blocks)
    assert.deepEqual(actualIds.sort(), expectedIds.sort(), `Block ID mismatch in LEGAL_EN.${docKey}`)
    for (const id of expectedIds) {
      const html = LEGAL_EN[docKey].blocks[id]
      assert.ok(html && html.length > 40, `Empty or short English legal block: ${docKey}.${id}`)
      assert.ok(!CJK_RE.test(html), `Stray CJK character in LEGAL_EN.${docKey}.${id}`)
      assert.ok(!DASH_RE.test(html), `Found em/en dash in LEGAL_EN.${docKey}.${id}`)
    }
  }
})

test('i18n-dict-en, site-i18n, and welcome-i18n contain zero dashes and cover full-label, topbar, and profile language controls', () => {
  const { DICT_EN } = require('../assets/i18n-dict-en.js')
  for (const [zh, en] of Object.entries(DICT_EN.EXACT)) {
    assert.ok(!DASH_RE.test(en), `Dash in DICT_EN.EXACT[${zh}]: ${en}`)
  }
  for (const [zh, en] of DICT_EN.FRAGMENTS) {
    assert.ok(!DASH_RE.test(en), `Dash in DICT_EN.FRAGMENTS[${zh}]: ${en}`)
  }
  for (const [, rep] of DICT_EN.PATTERNS) {
    if (typeof rep === 'string') {
      assert.ok(!DASH_RE.test(rep), `Dash in DICT_EN.PATTERNS replacement: ${rep}`)
    }
  }

  const welcomeSrc = fs.readFileSync('assets/welcome-i18n.js', 'utf8')
  assert.ok(!DASH_RE.test(welcomeSrc), 'welcome-i18n.js must not contain em-dashes or en-dashes')
  assert.ok(welcomeSrc.includes('zh-Hant') && welcomeSrc.includes('繁體中文') && welcomeSrc.includes('简体中文'))
  assert.ok(welcomeSrc.includes('lang-globe') && welcomeSrc.includes('lang-label-full') && welcomeSrc.includes('lang-caret'))

  const siteSrc = fs.readFileSync('assets/site-i18n.js', 'utf8')
  assert.ok(!DASH_RE.test(siteSrc), 'site-i18n.js must not contain em-dashes or en-dashes')
  assert.ok(siteSrc.includes('返回 GPAway'))
  assert.ok(siteSrc.includes('Service and '))
  assert.ok(siteSrc.includes('gp-lang-menu'))
  assert.ok(siteSrc.includes('繁體中文') && siteSrc.includes('简体中文') && siteSrc.includes('English'))
  assert.ok(siteSrc.includes('lang-globe') && siteSrc.includes('lang-label-full') && siteSrc.includes('lang-caret'))
  assert.ok(siteSrc.includes('gp-auth-lang') && siteSrc.includes('header.auth-topbar'))
  assert.ok(siteSrc.includes('header.terms-topbar') && siteSrc.includes('gp-topbar-lang') && siteSrc.includes('terms-topbar-actions'))
  assert.ok(siteSrc.includes('profile-lang-row') && siteSrc.includes('profile-lang-group') && siteSrc.includes('profile-lang-opt'))
  assert.ok(siteSrc.includes('syncFloatingPillVisibility'))
})

test('i18n-en.css enforces Times New Roman universally, unifies header height, and styles topbar & profile controls', () => {
  const css = fs.readFileSync('assets/i18n-en.css', 'utf8')
  assert.match(css, /html\[data-lang="en"\][\s\S]*"Times New Roman"/)
  assert.match(css, /html\[data-lang="en"\] body \*:not\(svg\)[\s\S]*"Times New Roman"[\s\S]*!important/)
  assert.match(css, /html\[data-lang="zh-Hant"\][\s\S]*"Noto Serif TC"/)
  assert.match(css, /html\[data-lang="zh"\][\s\S]*"Times New Roman"/)
  assert.ok(css.includes('height: 38px'))
  assert.ok(css.includes('.lang-globe'))
  assert.ok(css.includes('.lang-caret'))
  assert.ok(css.includes('.gp-auth-lang'))
  assert.ok(css.includes('.terms-topbar-actions'))
  assert.ok(css.includes('.gp-topbar-lang'))
  assert.ok(css.includes('.profile-lang-group'))
  assert.ok(css.includes('.profile-lang-opt'))
})

test('core-bundle restores internal campus/category keys and supports zh-Hant', () => {
  const bundle = fs.readFileSync('assets/core-bundle.js', 'utf8')
  assert.ok(bundle.includes('applyEnglishCatalog'))
  assert.ok(bundle.includes('_campus'))
  assert.ok(bundle.includes('_cats'))
  assert.ok(bundle.includes('isZhHant'))
  assert.ok(bundle.includes('toTraditional'))
})

test('Built HTML pages wire 3-language i18n, exclude admin.html, keep calligraphy, and include auth/route fixes', () => {
  const nonAdmin = ['welcome.html', 'index.html', 'privacy.html', 'terms.html', 'suspended.html', 'appeal.html']
  for (const file of nonAdmin) {
    const html = fs.readFileSync(file, 'utf8')
    assert.match(html, /\/assets\/i18n-core\.js\?v=[0-9a-f]{12}/, `${file} missing i18n-core.js`)
    assert.match(html, /\/assets\/i18n-zh-hant\.js\?v=[0-9a-f]{12}/, `${file} missing i18n-zh-hant.js`)
    assert.match(html, /\/assets\/i18n-en\.css\?v=[0-9a-f]{12}/, `${file} missing i18n-en.css`)
    assert.match(html, /<link rel="canonical" href="https:\/\//, `${file} missing canonical link`)
    const cssIdx = html.lastIndexOf('/assets/i18n-en.css')
    const headEnd = html.indexOf('</head>')
    assert.ok(cssIdx > 0 && cssIdx < headEnd, `${file} i18n-en.css must be inside <head>`)
    assert.ok(!/assets\/(?:styles|public-terms|subpages|privacy-portal|compliance-overrides)\.css/.test(html.slice(cssIdx, headEnd)), `${file} i18n-en.css must load after base stylesheets`)
  }

  const adminHtml = fs.readFileSync('admin.html', 'utf8')
  for (const forbidden of ['i18n-core.js', 'i18n-zh-hant.js', 'site-i18n.js', 'i18n-en.css', 'i18n-dict-en.js', 'i18n-legal-en.js']) {
    assert.ok(!adminHtml.includes(forbidden), `admin.html must NOT load ${forbidden}`)
  }

  const welcomeHtml = fs.readFileSync('welcome.html', 'utf8')
  assert.ok(welcomeHtml.includes('id="lang-toggle"'))
  assert.match(welcomeHtml, /id="lang-toggle"[^>]*>简体中文</, 'welcome.html #lang-toggle fallback should be 简体中文')
  assert.match(welcomeHtml, /\/assets\/welcome-i18n\.js\?v=[0-9a-f]{12}/)
  assert.ok(welcomeHtml.includes('/assets/see-beyond-cn.svg'))

  const appealHtml = fs.readFileSync('appeal.html', 'utf8')
  assert.ok(appealHtml.includes('dataset.backSuspended'), 'appeal.html must track back-to-suspended via dataset')

  const privacyHtml = fs.readFileSync('privacy.html', 'utf8')
  const oauth = fs.readFileSync('assets/oauth-request.js','utf8')
  assert.ok(privacyHtml.includes('gpawayTakeLoginReturn') && privacyHtml.includes('/assets/oauth-request.js') &&
    oauth.includes('gpaway_portal_pkce'), 'portal callback uses the shared encrypted state fallback')

  const cloudJs = fs.readFileSync('assets/cloud-account.js', 'utf8')
  assert.ok(cloudJs.includes('__gpawayCloudReady'), 'cloud-account.js must expose __gpawayCloudReady')
  assert.ok(cloudJs.includes('gpaway_oauth_req'), 'cloud-account.js must persist gpaway_oauth_req cookie fallback')

  const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'))
  assert.ok(vercel.routes.some(r => r.src === '^/(?:en|zh|zh-hant|tc)?$'), 'vercel.json must route /zh-hant and /tc')
})
