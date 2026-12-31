'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { gunzipSync } = require('node:zlib')
const { toTraditional } = require('../assets/i18n-zh-hant.js')
const { DICT_EN } = require('../assets/i18n-dict-en.js')
const read = path => fs.readFileSync(path, 'utf8')
const han = /[\u3400-\u9fff]/

// 让真实翻译器完成注册，保持页面尚未启动，避免依赖账号、浏览器和网络。
function translator(lang) {
  const i18n = {
    ...require('../assets/i18n-catalog-en.js'), DICT_EN, toTraditional,
    isEn: () => lang === 'en', getLang: () => lang
  }
  vm.runInNewContext(read('assets/site-i18n.js'), {
    window: { GPAwayI18n: i18n }, document: { readyState: 'loading', addEventListener() {} }
  })
  return i18n.translateText
}

test('重修操作、已安排和已重修在英文中保持不同含义', () => {
  const en = translator('en')
  assert.equal(en('重修'), 'Retake')
  assert.equal(en('形势与政策 · 重修'), 'Situation and Policies · Retake')
  assert.equal(en('我的体育课 · 重修'), '我的体育课 · Retake')
  assert.equal(en('已安排重修 · 大二 · 春季学期'), 'Retake Scheduled · Sophomore · Spring Semester')
  assert.equal(en('已重修 · 大二 · 春季学期'), 'Retaken · Sophomore · Spring Semester')
})

test('三语课程预测标签保留课号、学期、学分和自定义标题', () => {
  const en = translator('en')
  const raw = '辨与思 CNCC 2501 · 3 学分 预设成绩'
  assert.equal(en(raw), 'What-if grade for Arguing and Thinking CNCC 2501 · 3 credits')
  assert.equal(en('CPS 1032 · 3 学分 · 大二 · 春季学期 预设成绩'), 'What-if grade for CPS 1032 · 3 credits · Sophomore · Spring Semester')
  assert.equal(en('待注册 1 学分 预设成绩'), 'What-if grade for Pending Registration 1 credit')
  assert.equal(en('Custom 2.5 学分 预设成绩'), 'What-if grade for Custom 2.5 credits')
  assert.equal(en('至少 18 学分'), 'At least 18 credits')
  assert.equal(en('自由选修（3000/4000级）'), 'Free Elective (3000/4000 level)')
  assert.equal(translator('zh')(raw), raw)
  assert.equal(translator('zh-Hant')(raw), '辨與思 CNCC 2501 · 3 學分 預設成績')
  assert.equal(toTraditional('昵称 委托 抵御 占用 本机设备 平台'), '暱稱 委託 抵禦 佔用 本機裝置 平台')
  assert.equal(toTraditional('王政复辟 舞台战斗 侧栏'), '王政復辟 舞台戰鬥 側欄')
})

test('全部课程搜索结果里的已注册标记兼容无学分、单复数和已经翻译的学分', () => {
  const en = translator('en')
  for (const [raw, expected] of [
    ['3 学分 · 已注册', '3 credits · Registered'],
    ['1 学分 · 已注册', '1 credit · Registered'],
    ['  0.5 学分 · 已注册\n', '  0.5 credits · Registered\n'],
    ['3 credits · 已注册', '3 credits · Registered'],
    [' · 已注册', ' · Registered']
  ]) {
    assert.equal(en(raw), expected)
    assert.equal(en(expected), expected)
  }
  assert.equal(translator('zh')('3 学分 · 已注册'), '3 学分 · 已注册')
  assert.equal(translator('zh-Hant')('3 学分 · 已注册'), '3 學分 · 已註冊')
  assert.equal(en('我的笔记 · 已注册'), '我的笔记 · 已注册')
})

test('备用学业对话只翻译联网和模型控件，保留相同的聊天内容', () => {
  const i18n = { isEn: () => true, DICT_EN }
  // 模拟备用界面的文本节点和读屏属性，不需要真实账号或调用模型。
  const source = read('assets/site-i18n.js').replace('window.GPAwayI18n.translateText = translateText;',
    'window.GPAwayI18n.visit = translateTextNode; window.GPAwayI18n.attrs = translateAttrs;')
  vm.runInNewContext(source, { window: { GPAwayI18n: i18n }, document: { readyState: 'loading', addEventListener() {} } })
  function control(selector, value, attrs = {}) {
    const el = { nodeType: 1, tagName: 'SPAN', closest: () => null,
      matches: list => list.split(/,\s*/).includes(selector),
      getAttribute: key => attrs[key], setAttribute: (key, text) => { attrs[key] = text } }
    const node = { nodeType: 3, nodeValue: value, parentElement: el }
    i18n.visit(node)
    i18n.attrs(el)
    return node.nodeValue
  }
  assert.equal(control('#study-versions button[value="pro"]', 'DeepSeek V4 Pro · 未开放'), 'DeepSeek V4 Pro · Unavailable')

  assert.equal(control('.study-log', 'DeepSeek V4 Pro · 未开放'), 'DeepSeek V4 Pro · 未开放')
})

test('隐私门户与登录提示覆盖空状态、重置、撤回、凭据类型、时间和弹窗关闭标签', () => {
  const en = translator('en')
  for (const msg of [
    '当前状态', '绑定时间：已绑定', '1 个', '管理通行密钥', '确认撤回授权',
    '撤回后将立即停止后续 AI 数据处理，课程管理、绩点计算及数据导出等其他功能不受影响。',
    '尚未绑定动态验证器。绑定后登录时将额外校验 6 位动态口令。',
    '请立即复制并妥善离线保存以上恢复码，关闭弹窗后将无法再次查看。',
    '通行密钥已重置，旧恢复码已失效。', '通行密钥验证失败。', '重修记录与注册学期不符',
    '正在完成第三方登录验证', '请重新登录并完成验证后再试。', '删除后「通行密钥」将永久失效，无法再用于登录。请先验证注册邮箱。'
  ]) assert.doesNotMatch(en(msg), han, msg)
  const close = Array.from(read('index.html').matchAll(/aria-label="(关闭[^"]+)"/g), m => m[1])
  assert.ok(close.length > 10)
  for (const label of close) assert.doesNotMatch(en(label), han, label)
  assert.equal(en('个人数据导出 abcd1234'), 'Personal data export abcd1234')
  assert.equal(en('本机设备 · USB 安全密钥 · 创建时间：2026-10-11 22:00 · 最近使用：2026-10-15 12:00'),
    'This Device · USB Security Key · Created: 2026-10-11 22:00 · Last used: 2026-10-15 12:00')
  assert.equal(en('通行密钥凭据 · 创建时间：已设置'), 'Passkey Credential · Set up')
  assert.match(en('确定删除「我的手机」吗？删除后该验证器将立即失效。'), /我的手机/)
})

// 逐校区验证生产目录的显示结果。直接读源数据，独立运行测试时无需先生成 course-data.json。
test('课程导览保留全部校区的学分翻译，静态课库不再写入先修和同修结论', () => {
  const src = read('assets/guide.js')
  const beforeDom = src.indexOf('const starsNav=')
  assert.ok(beforeDom > 0)
  const { englishCredits } = vm.runInNewContext(
    src.slice(0, beforeDom) + 'return {englishCredits}})()', {})
  const data = JSON.parse(gunzipSync(Buffer.from(read('scripts/course-catalog.json.gz.b64'), 'base64')))
  let records = 0
  for (const course of data) {
    for (const r of [course.w, course.u].filter(Boolean)) {
      records++
      for (const key of ['pre','co','original','review']) assert.equal(Object.hasOwn(r,key),false,course.id)
      assert.doesNotMatch(englishCredits(r.credit, true), han, course.id)
    }
  }
  assert.ok(records >= 5000)
  assert.equal(englishCredits('30（NCLEX 考试认定）', true), '30 credits (awarded for passing the NCLEX)')
})

// 用和构建脚本一样的课号索引检查主辅修。先验课号和学分，再检查显示文案。
test('主修、两校辅修的标题、学分和先修说明都能显示英文，不改课号与学分值', () => {
  const context = vm.createContext({ window: { GPAwayI18n: { isEn: () => true } },
    document: { readyState: 'loading', addEventListener() {} } })
  for (const file of ['major-plans', 'minor-plans', 'i18n-catalog-en', 'i18n-dict-en', 'site-i18n']) {
    vm.runInContext(read('assets/' + file + '.js'), context)
  }
  const i18n = context.window.GPAwayI18n
  const { wku, majors } = vm.runInContext('({ wku: minorPlans, majors: Object.values(GPAwayMajors) })', context)
  const kean = JSON.parse(read('assets/kean-minors.json'))
  const minors = [...wku, ...kean]
  const rows = JSON.parse(gunzipSync(Buffer.from(read('scripts/course-catalog.json.gz.b64'), 'base64')))
  const catalog = rows.map(({id, w, u}) => ({code: id, en: (w || u).en}))
  const overrides = JSON.parse(read('scripts/catalog-overrides.json')).over
  const finance = catalog.find(course => course.code === 'FIN 3311')
  assert.equal(overrides[finance.code][2], finance.en + ' (blanket waiver of ACCT3280 Government and Fund Accounting)')
  const majorRows = majors.flatMap(m => Object.values(m.terms).flat())
  const minorRows = minors.flatMap(m => m.groups.flatMap(g => g.courses || g.rows || []))
  const signature = () => [...majorRows, ...minorRows].map(row => [row[0], row[2]])
  const before = signature()
  assert.ok(minorRows.every(row => !row[4]))
  i18n.applyEnglishCatalog(overrides, catalog, kean)
  i18n.applyEnglishAppPlans()
  assert.deepEqual(signature(), before)
  const check = value => {
    if (typeof value === 'string') assert.doesNotMatch(i18n.translateText(value), han, value)
  }
  for (const m of majors) check(m.name)
  for (const row of majorRows) check(row[1])
  for (const m of minors) {
    for (const key of ['name', 'grade', 'note', 'creditNote', 'credits']) check(m[key])
    for (const g of m.groups) for (const key of ['title', 'note', 'rule']) check(g[key])
  }
  for (const row of minorRows) {
    for (const n of [1, 3, 4]) check(row[n])
    assert.ok(!row[4], row[1])
  }
  for (const label of ['大一 · 入学前课程', '最低成绩要求 C（等级制）', 'Required · 4 门 · 12 学分',
    '包含在四年计划里 · 待选择', '邮箱验证码 · Sample', '移除 2 个凭据', '恢复码 · 编号 00000000-000',
    '更新 Matins 记忆摘要']) check(label)
  assert.equal(i18n.translateText('邮箱密码 · 课程笔记'), 'Email & Password · 课程笔记')
})

test('账号日志使用完成时，登录及设置按钮保留操作提示', () => {
  const i18n = { isEn: () => true, DICT_EN }
  const source = read('assets/site-i18n.js').replace('window.GPAwayI18n.translateText = translateText;',
    'window.GPAwayI18n.visit = translateTextNode;')
  vm.runInNewContext(source, {window: {GPAwayI18n: i18n}, document: {readyState: 'loading', addEventListener() {}}})
  function label(text, log) {
    const el = { tagName: log ? 'STRONG' : 'BUTTON', closest: () => null,
      matches: selector => log && selector === '.log-event-head > strong' }
    const node = {nodeType: 3, nodeValue: text, parentElement: el}
    i18n.visit(node)
    return node.nodeValue
  }
  for (const [raw, button, event] of [
    ['设置通行密钥', 'Set Up Passkey', 'Passkey Set Up'],
    ['绑定动态验证器', 'Link Authenticator', 'Authenticator Linked'],
    ['使用恢复码验证', 'Verify With Recovery Code', 'Recovery Code Verified'],
    ['账号操作', 'Account Actions', 'Account Activity']
  ]) {
    assert.equal(label(raw, false), button)
    assert.equal(label(raw, true), event)
  }
})

test('Matins 只为繁体界面补控件用字，保留会话内容和自定义指令', () => {
  const i18n = { getLang: () => 'zh-Hant', isEn: () => false, toTraditional }
  // 仅向测试环境公开文本处理器，生产页面无需给窗口增加接口。
  const site = read('assets/site-i18n.js').replace('window.GPAwayI18n.translateText = translateText;',
    'window.GPAwayI18n.visit = translateTextNode;')
  vm.runInNewContext(site, { window: { GPAwayI18n: i18n }, document: {readyState: 'loading', addEventListener() {}} })
  const display = (value, cls, quick) => {
    const el = {
      tagName: 'BUTTON', textContent: value, dataset: { quick },
      closest: selector => selector.includes('data-i18n-skip') || selector.includes(cls),
      matches: selector => selector === '[data-quick]' && Boolean(quick)
    }
    const node = { nodeType: 3, nodeValue: value, parentElement: el }
    i18n.visit(node)
    return node.nodeValue
  }
  assert.equal(display('展开或收起侧栏', '.gp-ai-topbar'), '展開或收起側欄')
  assert.equal(display('分析我目前的学业情况。', '.gp-ai-quick-btn', '分析我目前的学业情况。'), '分析我目前的學業情況。')
  assert.equal(display('课程笔记', '.gp-ai-quick-btn', '课程笔记'), '课程笔记')
  for (const cls of ['.gp-ai-msg-user-text', '.gp-ai-prose', '.gp-ai-hist-title', '.gp-ai-attach-strip']) {
    assert.equal(display('课程笔记', cls), '课程笔记')
  }
})

test('退订页优先用链接语言，缺失时读取偏好，禁用存储时使用浏览器语言，打开页面不发请求', () => {
  const html = read('assets/mail-unsubscribe.html')
  for (const tag of ['zh-CN','zh-Hant','en']) assert.ok(html.includes('<p lang="' + tag + '">'))
  const src = read('assets/mail-unsubscribe.js')
  for (const [search, saved, languages, expected] of [
    ['?lang=zh', 'en', ['zh-TW'], 'zh-CN'], ['?lang=zh-Hant', 'en', ['zh-CN'], 'zh-Hant'],
    ['?lang=en', 'zh', ['zh-HK'], 'en'], ['', 'en', ['zh-CN'], 'en'],
    ['', null, ['fr', 'zh-HK'], 'zh-Hant'], ['', null, ['en-CA'], 'en'], ['', null, ['zh-CN'], 'zh-CN']
  ]) {
    const button = { addEventListener() {} }
    const document = { documentElement: {}, querySelector: q => q === 'button' ? button : {}, getElementById: () => ({}) }
    vm.runInNewContext(src, {
      document, URLSearchParams, location: { search, hash: '#00000000-0000-0000-0000-000000000000' },
      localStorage: { getItem() { if (!saved) throw Error('storage blocked'); return saved } },
      navigator: { languages }, fetch: () => assert.fail('Opening a link must not unsubscribe')
    })
    assert.equal(document.documentElement.lang, expected)
    assert.equal(button.disabled, false)
  }
})

test('the recovery code prompt preserves the current email address in English',()=>{
  const en=translator('en')
  assert.equal(en('请为 student+login@example.invalid 输入任一未使用的离线恢复码。'),'Enter an unused recovery code for student+login@example.invalid.')
  assert.equal(en('请输入任一未使用的离线恢复码。'),'Enter an unused recovery code.')
})

test('the sign-up agreement translates both section headings',()=>{
  const en=translator('en')
  assert.equal(en('第一部分：GPAway 服务条款'),'Part 1: GPAway Terms of Service')
  assert.equal(en('第二部分：GPAway 隐私权政策'),'Part 2: GPAway Privacy Policy')
})

test('course sync receipts, status announcements and grade labels translate as complete messages',()=>{
  const en=translator('en')
  assert.equal(en('已同步 1 门美方课程'),'Synced 1 United States course')
  assert.equal(en('已同步 3 门中方课程'),'Synced 3 Chinese-side courses')
  assert.equal(en('已实时同步 2 门美方课程至云端'),'Synced 2 United States courses to the cloud')
  for(const [grade,expected] of [['A-','A-'],['P','P'],['89.5','89.5'],['优秀','Excellent'],['未通过','Fail']])
    assert.equal(en('成绩 '+grade),'Grade '+expected)
})
