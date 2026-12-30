/**
 * 构建期幂等补丁脚本（scripts/apply-planner-patches.cjs）
 * 在 build-catalog / build-plugin / CSP 签名之前，将以下改动幂等地应用到主站大文件：
 * 1. assets/ai-workspace.js：Matins 侧栏默认折叠（sidebarOpen: false）。
 * 2. assets/liquid-glass-auth.js：插件同步保留 section/termCode/faculty/meetings/credits 供日历自动排课。
 * 3. index.html：合并侧栏美方课程与中方课程入口、移除中方课程导览、添加桌面端 #us-course-dock 与 #inline-forecast-toggle。
 * 4. assets/core-app.js：删除课程后清理 confirmed/syncTerm 以便重新导入、同步触发日历排课、+添加注册课程直达 KeanWISE 对应学期、计划课程与中方课程内嵌预设成绩模式。
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/**
 * 幂等替换文件内容：若 marker 已存在则跳过，否则按 target -> replacement 替换。
 * @param {string} relPath 相对仓库根目录路径
 * @param {Array<{marker:string, target:string|RegExp, replacement:string}>} ops 替换列表
 */
function patchFile(relPath, ops) {
  const full = path.join(ROOT, relPath);
  let src = fs.readFileSync(full, 'utf8');
  let changed = false;
  for (const op of ops) {
    if (src.includes(op.marker)) continue;
    const next = typeof op.target === 'string'
      ? (src.includes(op.target) ? src.replace(op.target, () => op.replacement) : src)
      : src.replace(op.target, op.replacement);
    if (next !== src) {
      src = next;
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(full, src, 'utf8');
}

// 1. Matins 默认收起侧栏
patchFile('assets/ai-workspace.js', [
  {
    marker: 'sidebarOpen: false,\n',
    target: /sidebarOpen:\s*window\.innerWidth\s*>\s*1080,/g,
    replacement: 'sidebarOpen: false,'
  },
  {
    marker: 'state.sidebarOpen = false\n',
    target: /state\.sidebarOpen\s*=\s*window\.innerWidth\s*>\s*1080/g,
    replacement: 'state.sidebarOpen = false'
  }
]);

// 2. 插件同步保留班级号、学期码、教师与上课时间
patchFile('assets/liquid-glass-auth.js', [
  {
    marker: "section: typeof item.section === 'string'",
    target: 'matched.push({ ...hit, code, grade: item.grade || \'\', term: item.term || \'\', state: item.state, isUpdate: item.isUpdate === true });',
    replacement: `matched.push({
                ...hit,
                code,
                grade: item.grade || '',
                term: item.term || '',
                state: item.state,
                isUpdate: item.isUpdate === true,
                section: typeof item.section === 'string' ? item.section : '',
                termCode: typeof item.termCode === 'string' ? item.termCode : '',
                faculty: Array.isArray(item.faculty) ? item.faculty : [],
                meetings: Array.isArray(item.meetings) ? item.meetings : [],
                credits: Number.isFinite(item.credits) ? item.credits : hit.credits
              });`
  }
]);

// 3. index.html：合并侧栏美方/中方入口、移除中方课程导览、增加美方内嵌 Dock 与内嵌预设成绩按钮
patchFile('index.html', [
  {
    marker: 'data-us-root="1"',
    target: /<div id="course-navigation"[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/,
    replacement: `<div id="course-navigation" class="nav-branch" role="group" aria-labelledby="course-nav-label">
          <div class="nav-branch-label"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 3v18m4-13h4m-4 4h4"/></svg><span id="course-nav-label">课程</span></div>
          <div class="course-navigation">
            <div id="us-navigation" class="course-navigation-views" role="group" aria-label="课程体系">
              <button type="button" data-us-root="1" data-usview="registered">美方课程</button>
              <button type="button" data-system="China">中方课程</button>
            </div>
          </div>
        </div>`
  },
  {
    marker: 'class="us-dock-row"',
    target: /<div class="course-plan-tools">[\s\S]*?(?:<button type="button" class="m-pill" data-m-view="forecast"[^>]*>预设成绩<\/button>\s*<\/div>\s*<\/div>\s*<\/div>\s*<\/div>|<button type="button" class="m-pill" data-m-view="minor"[^>]*>辅修要求<\/button>\s*<\/div>\s*<\/div>\s*<\/div>\s*<\/div>)/,
    replacement: `</header>
      <div class="us-dock-row" id="us-dock-row">
        <nav id="us-course-dock" class="us-course-dock" role="tablist" aria-label="美方课程分类">
          <button type="button" class="us-dock-tab" role="tab" data-usview="registered" aria-selected="true">注册课程</button>
          <button type="button" class="us-dock-tab" role="tab" data-usview="planned" aria-selected="false">计划课程</button>
          <button type="button" class="us-dock-tab" role="tab" data-usview="guide" aria-selected="false">课程导览</button>
          <button type="button" class="us-dock-tab" role="tab" data-usview="minor" aria-selected="false">辅修课程要求</button>
        </nav>
        <div class="course-plan-tools">
          <button type="button" id="inline-forecast-toggle" class="doc-download-pill" aria-pressed="false" hidden>预设成绩</button>
          <button type="button" id="ge-catalog-open" class="doc-download-pill" aria-haspopup="dialog" aria-controls="ge-catalog-dialog" hidden>通识教育课程清单</button>
        </div>
      </div>
      <div id="mobile-courses-nav" class="mobile-courses-nav" aria-label="课程体系与视图切换">
        <div class="m-seg" id="m-system-seg" role="tablist" data-active="US">
          <span class="m-seg-indicator" aria-hidden="true"></span>
          <button type="button" class="m-seg-btn" role="tab" data-m-sys="US" aria-selected="true">美方课程</button>
          <button type="button" class="m-seg-btn" role="tab" data-m-sys="China" aria-selected="false">中方课程</button>
        </div>
        <div id="cg-cn-mobile" role="group" aria-label="中方课程分类" hidden></div><div class="m-subpills-wrap" id="m-us-subpills-wrap">
          <div class="m-subpills-inner">
            <div class="m-subpills" role="tablist" aria-label="美方课程分类">
              <button type="button" class="m-pill" data-m-view="registered" aria-selected="true">注册课程</button>
              <button type="button" class="m-pill" data-m-view="planned" aria-selected="false">计划课程</button>
              <button type="button" class="m-pill" data-m-view="guide" aria-selected="false">课程导览</button>
              <button type="button" class="m-pill" data-m-view="minor" aria-selected="false">辅修要求</button>
            </div>
          </div>
        </div>
      </div>`
  }
]);

// 4. assets/core-app.js：内嵌预设成绩、+添加注册课程直达 KeanWISE、删除后可重新导入、插件自动同步课表
patchFile('assets/core-app.js', [
  {
    marker: 'function applyInlineForecastMode(',
    target: '  const forecasts = { US: new Map(), China: new Map() }\n  let chinaForecast = false',
    replacement: `  const forecasts = { US: new Map(), China: new Map() }
  const inlineForecastMode = { US: false, China: false }
  let chinaForecast = false

  // 在「计划课程」(US) 或「中方课程」(China) 内原地开启预设成绩模式：
  // 已修完课程直接显示真实成绩，未修/在修课程的修读状态全部自动切换为成绩选择框，并实时试算累计绩点。
  function applyInlineForecastMode(list, sys) {
    const forecastGrades = forecasts[sys]
    const rules = parseRules(data[sys].rules)
    const letters = rules.filter(r => !r.range && r.upperExclusive === null && (r.point != null || ['P', 'W'].includes(r.key)))
    const courses = withRegisteredGrades(sys, courseViews(data, sys))
    const byId = new Map(courses.map(c => [String(c.id), c]))
    const baseStats = summarize(courses)
    const current = baseStats.gpaText
    const choices = letters.map(r => '<option value="' + escape(r.key) + '">' + escape(r.key) + '</option>').join('')

    const bar = document.createElement('section')
    bar.className = 'card forecast-total inline-forecast-bar'
    bar.innerHTML = \`
      <div class="inline-forecast-main">
        <div>
          <div class="forecast-label">预计累计绩点</div>
          <div class="forecast-result"><output data-empty="选择字母成绩后即可试算" aria-live="polite" aria-atomic="true"></output><span class="forecast-delta" hidden></span></div>
          <div class="forecast-base">\${current === '—' ? '' : '当前绩点 ' + current + ' · '}<span></span></div>
        </div>
        <div class="inline-forecast-btns">
          <button type="button" class="button secondary" data-inline-fc-reset disabled>清空预设</button>
          <button type="button" class="button primary" data-inline-fc-exit>完成预设</button>
        </div>
      </div>
      <p class="field-hint" style="margin:6px 0 0">已修完课程直接显示当前成绩，未出成绩课程可直接选择预设成绩试算，不影响正式成绩。</p>\`
    list.prepend(bar)

    const tracked = []
    list.querySelectorAll('.course-row[data-course]').forEach(row => {
      const id = row.dataset.course
      const course = byId.get(String(id))
      if (!course) return
      const actions = row.querySelector('.course-actions')
      if (!actions) return
      const completed = course.status === 2 || Boolean(course.grade)
      if (completed) {
        const gradeText = course.grade || course.letterGrade || '已修'
        actions.innerHTML = \`<span class="badge inline-grade-done">\${escape(gradeText)}</span>\`
        const mBadge = row.querySelector('.course-mobile-status .badge')
        if (mBadge) {
          mBadge.className = 'badge inline-grade-done'
          mBadge.textContent = gradeText
        }
        return
      }
      const key = JSON.stringify([data.major, course.id, course.code || course.courseCode || '', null])
      const sel = document.createElement('select')
      sel.className = 'inline-forecast-select'
      sel.setAttribute('aria-label', \`\${course.name || course.id} 预设成绩\`)
      sel.innerHTML = \`<option value="">未预设</option>\${choices}\`
      sel.value = forecastGrades.get(key) || ''
      if (sel.selectedIndex < 0) sel.selectedIndex = 0
      sel.addEventListener('click', e => e.stopPropagation())
      sel.addEventListener('mousedown', e => e.stopPropagation())
      sel.addEventListener('change', e => {
        e.stopPropagation()
        if (sel.value) forecastGrades.set(key, sel.value)
        else forecastGrades.delete(key)
        updateInline()
      })
      actions.replaceChildren(sel)
      tracked.push({ course, original: course.point, key, sel })
    })

    const resetBtn = bar.querySelector('[data-inline-fc-reset]')
    const exitBtn = bar.querySelector('[data-inline-fc-exit]')
    function updateInline() {
      let count = 0
      for (const item of tracked) {
        const selected = letters.find(l => l.key === forecastGrades.get(item.key))
        item.course.point = selected?.point ?? item.original ?? null
        if (selected) count++
      }
      const estimate = summarize(courses)
      displayForecastScore(bar.querySelector('output'), estimate.gpaText)
      const delta = bar.querySelector('.forecast-delta')
      const diff = estimate.gpa == null || baseStats.gpa == null ? NaN : estimate.gpa - baseStats.gpa
      delta.hidden = !Number.isFinite(diff) || Math.abs(diff) < .005
      delta.textContent = delta.hidden ? '' : '较当前 ' + (diff > 0 ? '+' : '') + diff.toFixed(2)
      bar.querySelector('.forecast-base span').textContent = '已预设 ' + count + ' 门'
      bar.querySelector('.forecast-label').textContent = !count && current !== '—' ? '当前累计绩点' : '预计累计绩点'
      bar.querySelector('.forecast-base').hidden = !count
      resetBtn.disabled = !count
    }
    resetBtn.onclick = () => {
      forecastGrades.clear()
      tracked.forEach(item => { item.sel.selectedIndex = 0 })
      updateInline()
    }
    exitBtn.onclick = () => {
      inlineForecastMode[sys] = false
      renderCourses(false)
    }
    updateInline()
  }`
  },
  {
    marker: "const usDock = $('us-course-dock')",
    target: /const showingMinor = system === 'US' && usView === 'minor'[\s\S]*?for\(const b of \$\('cg-cn-mobile'\)\.querySelectorAll\('button'\)\)[^\n]*/,
    replacement: `if (system === 'US' && usView === 'forecast') {
      usView = 'planned'
      inlineForecastMode.US = true
    }
    if (system === 'China' && (chinaForecast || chinaGuide)) {
      if (chinaForecast) inlineForecastMode.China = true
      chinaForecast = false
      chinaGuide = false
    }

    const showingMinor = system === 'US' && usView === 'minor'
    delete list.dataset.keanIndex
    const section = system==='China' ? 'plan'
      : showingMinor ? 'minor' : usView==='guide' ? 'guide' : usView==='planned' ? 'plan' : null
    const en = window.GPAwayI18n?.isEn?.()
    const context = system==='China' ? (en ? 'Chinese curriculum' : '中方课程')
      : section==='plan' ? GPAwayMajors[data.major || 'finance'].name : (en ? 'US curriculum' : '美方课程')
    window.GPAwayReports?.section(section,context)
    const navigation = $('course-navigation')
    for (const button of navigation.querySelectorAll('[data-system="China"], [data-us-root], [data-usview]')) {
      const active = system === 'China'
        ? button.dataset.system === 'China'
        : Boolean(button.dataset.usRoot) || button.dataset.usview === usView
      if (active) button.setAttribute('aria-current', 'page')
      else button.removeAttribute('aria-current')
    }
    const usDock = $('us-course-dock')
    if (usDock) {
      const showUsDock = system === 'US'
      usDock.hidden = !showUsDock
      usDock.style.display = showUsDock ? '' : 'none'
      for (const tab of usDock.querySelectorAll('[data-usview]')) {
        const isAct = showUsDock && tab.dataset.usview === usView
        tab.setAttribute('aria-selected', String(isAct))
        if (isAct) tab.setAttribute('aria-current', 'page')
        else tab.removeAttribute('aria-current')
      }
    }
    const mUsWrap = $('m-us-subpills-wrap')
    if (mUsWrap) {
      mUsWrap.hidden = system !== 'US'
      mUsWrap.classList.toggle('is-collapsed', system !== 'US')
    }
    const viewTitles = { registered: '注册课程', planned: '计划课程', guide: '课程导览', minor: '辅修课程要求' }
    $('courses-title').textContent = system === 'China' ? '中方课程' : (viewTitles[usView] || '美方课程')
    $('ge-catalog-open').hidden = system !== 'US' || usView !== 'planned'
    const fcToggle = $('inline-forecast-toggle')
    if (fcToggle) {
      const canForecast = (system === 'US' && usView === 'planned') || system === 'China'
      fcToggle.hidden = !canForecast
      const isOn = canForecast && Boolean(inlineForecastMode[system])
      fcToggle.setAttribute('aria-pressed', String(isOn))
      fcToggle.classList.toggle('is-active', isOn)
      fcToggle.textContent = isOn ? '退出预设成绩' : '预设成绩'
    }
    $('cg-cn-mobile').hidden = true`
  },
  {
    marker: 'applyInlineForecastMode(list, system)',
    target: `      for (const details of content.querySelectorAll('[data-group]')) {
        details.open = courseDisclosure[system].has(details.dataset.group)
      }
      list.replaceChildren(content)`,
    replacement: `      for (const details of content.querySelectorAll('[data-group]')) {
        details.open = inlineForecastMode[system] ? true : courseDisclosure[system].has(details.dataset.group)
      }
      list.replaceChildren(content)
      if (inlineForecastMode[system] && ((system === 'US' && usView === 'planned') || system === 'China')) {
        applyInlineForecastMode(list, system)
      }`
  },
  {
    marker: "const nextView = b.dataset.usRoot",
    target: /if \(b\.dataset\.usview && \(page !== 'courses' \|\| usView !== b\.dataset\.usview \|\| system !== 'US'\)\) \{[\s\S]*?resetPageScroll\(\)\s*\}\s*\}/,
    replacement: `if (b.id === 'inline-forecast-toggle') {
      inlineForecastMode[system] = !inlineForecastMode[system]
      renderCourses(false)
      return
    }
    if (b.dataset.usview) {
      const nextView = b.dataset.usRoot && page === 'courses' && !$('courses-page').hidden && system === 'US' ? usView : b.dataset.usview
      system = 'US'
      if (nextView === 'minor' && usView !== 'minor') selectedMinor = ''
      usView = nextView
      if (usView === 'planned') courseDisclosure.US = new Set(defaultGroups.US)
      if (page !== 'courses' || $('courses-page').hidden) openPage('courses')
      else {
        renderCourses(true)
        resetPageScroll()
      }
    }`
  },
  {
    marker: "if (action.system) {",
    target: /if \(action\.system && \(page !== 'courses' \|\| action\.system !== system \|\| chinaGuide !== Boolean\(action\.cnGuide\) \|\| chinaForecast !== Boolean\(action\.cnForecast\)\)\) \{[\s\S]*?resetPageScroll\(\)\s*\}\s*\}/,
    replacement: `if (action.system) {
      chinaForecast = false
      chinaGuide = false
      if (page === 'courses') rememberGroups()
      system = action.system
      courseDisclosure[system] = new Set(defaultGroups[system])
      if (page !== 'courses' || $('courses-page').hidden) openPage('courses')
      else {
        renderCourses(true)
        resetPageScroll()
      }
    }`
  },
  {
    marker: "window.__gpawayWriteCoreData =",
    target: /(?:window\.__gpawayLeaveNativePage\s*=\s*\(\)\s*=>\s*\{\s*page\s*=\s*''\s*\}\s*(?:window\.__gpawayReloadFromStorage\s*=\s*\(\)\s*=>\s*\{[\s\S]*?\}\s*)?)?window\.__gpawayNavigatePage = targetPage => \{/,
    replacement: `window.__gpawayLeaveNativePage = () => { page = '' }
  window.__gpawayReadCoreData = () => Core.load()
  window.__gpawayOfficialTitle = code => officialCourseTitle(code) || ''
  window.__gpawayWriteCoreData = (mutator, targetTermKey) => {
    const next = Core.load()
    mutator(next)
    saveData(next)
    if (targetTermKey) registrationTerm = targetTermKey
    if (page === 'courses' && !$('courses-page').hidden) renderCourses(false)
  }
  window.__gpawayReloadFromStorage = () => {
    data = Core.load()
    if (page === 'courses' && !$('courses-page').hidden) renderCourses(false)
  }
  window.__gpawayNavigatePage = targetPage => {`
  },
  {
    marker: "window.__gpawayKwCourseMeta?.[id]",
    target: /(?:    const kwMeta =[^\n]*\n)?    return US\.find\(course => course\.id === id\) \|\|\n      \(former && \{ \.\.\.former, id \}\) \|\| electiveComponent\(id, majorId\) \|\| plan\.minorCourses\.get\(id\) \|\| catalogById\.get\(id\)[^\n]*/,
    replacement: `    return US.find(course => course.id === id) ||
      (former && { ...former, id }) || electiveComponent(id, majorId) || plan.minorCourses.get(id) || catalogById.get(id) ||
      (typeof window !== 'undefined' && window.__gpawayKwCourseMeta?.[id]) || null`
  },
  {
    marker: "restored.kwCourseMeta[normId] =",
    target: `  if (Number.isInteger(data.enrollmentYear)) restored.enrollmentYear = data.enrollmentYear
  if (data.registrations) {
    restored.registrations = {}
    for (const [term, ids] of Object.entries(data.registrations)) {
      if (!/^[0-3]-(春季|秋季|夏季|冬季)$/.test(term) || !Array.isArray(ids) ||
          ids.some(id => typeof id !== 'string' || !findCourse('US', id, majorId))) throw new Error('注册课程备份无效')
      restored.registrations[term] = [...new Set(ids)]
    }
  }`,
    replacement: `  if (Number.isInteger(data.enrollmentYear)) restored.enrollmentYear = data.enrollmentYear
  if (data.kwCourseMeta && typeof data.kwCourseMeta === 'object' && !Array.isArray(data.kwCourseMeta)) {
    restored.kwCourseMeta = data.kwCourseMeta
    if (typeof window !== 'undefined') window.__gpawayKwCourseMeta = data.kwCourseMeta
  }
  if (data.termPlans && typeof data.termPlans === 'object' && !Array.isArray(data.termPlans)) {
    restored.termPlans = data.termPlans
  }
  if (Array.isArray(data.kwStarredSections)) {
    restored.kwStarredSections = data.kwStarredSections
  }
  if (data.registrations) {
    restored.registrations = {}
    for (const [term, ids] of Object.entries(data.registrations)) {
      if (!/^[0-3]-(春季|秋季|夏季|冬季)$/.test(term) || !Array.isArray(ids)) throw new Error('注册课程备份无效')
      const validIds = []
      for (const id of ids) {
        if (typeof id !== 'string') throw new Error('注册课程备份无效')
        if (!findCourse('US', id, majorId)) {
          if (/^[A-Z]{2,6}\\s+\\d{3,4}[A-Z]?$/i.test(id.trim())) {
            const normId = id.trim().toUpperCase().replace(/\\s+/g, ' ')
            if (!restored.kwCourseMeta) restored.kwCourseMeta = {}
            const cnTitle = typeof window !== 'undefined' && typeof window.__gpawayOfficialTitle === 'function' ? window.__gpawayOfficialTitle(normId) : ''
            restored.kwCourseMeta[normId] = {
              id: normId, code: normId, name: cnTitle || normId, credits: 3, system: 'US', category: ''
            }
            if (typeof window !== 'undefined') window.__gpawayKwCourseMeta = restored.kwCourseMeta
            validIds.push(normId)
            repaired = true
            continue
          }
          throw new Error('注册课程备份无效')
        }
        validIds.push(id)
      }
      restored.registrations[term] = [...new Set(validIds)]
    }
  }`
  },
  {
    marker: "// 自动修复 KeanWISE 课号与异常注册学期键",
    target: `  if (data.registrations) {
    restored.registrations = {}
    for (const [term, ids] of Object.entries(data.registrations)) {
      if (!/^[0-3]-(春季|秋季|夏季|冬季)$/.test(term) || !Array.isArray(ids)) throw new Error('注册课程备份无效')
      const validIds = []
      for (const id of ids) {
        if (typeof id !== 'string') throw new Error('注册课程备份无效')
        if (!findCourse('US', id, majorId)) {
          if (/^[A-Z]{2,6}\\s+\\d{3,4}[A-Z]?$/i.test(id.trim())) {
            const normId = id.trim().toUpperCase().replace(/\\s+/g, ' ')
            if (!restored.kwCourseMeta) restored.kwCourseMeta = {}
            const cnTitle = typeof window !== 'undefined' && typeof window.__gpawayOfficialTitle === 'function' ? window.__gpawayOfficialTitle(normId) : ''
            restored.kwCourseMeta[normId] = {
              id: normId, code: normId, name: cnTitle || normId, credits: 3, system: 'US', category: ''
            }
            if (typeof window !== 'undefined') window.__gpawayKwCourseMeta = restored.kwCourseMeta
            validIds.push(normId)
            repaired = true
            continue
          }
          throw new Error('注册课程备份无效')
        }
        validIds.push(id)
      }
      restored.registrations[term] = [...new Set(validIds)]
    }
  }`,
    replacement: `  // 自动修复 KeanWISE 课号与异常注册学期键
  const ensureKwMeta = rawId => {
    const normId = String(rawId || '').trim().toUpperCase().replace(/[\\s*-]+/g, ' ')
    if (!/^[A-Z]{1,6}\\s+\\d{3,4}[A-Z0-9]*$/i.test(normId)) return null
    if (!restored.kwCourseMeta) restored.kwCourseMeta = {}
    if (!restored.kwCourseMeta[normId]) {
      const cnTitle = typeof window !== 'undefined' && typeof window.__gpawayOfficialTitle === 'function' ? window.__gpawayOfficialTitle(normId) : ''
      restored.kwCourseMeta[normId] = {
        id: normId, code: normId, name: cnTitle || normId, credits: 3, system: 'US', category: ''
      }
    }
    if (typeof window !== 'undefined') window.__gpawayKwCourseMeta = restored.kwCourseMeta
    return normId
  }
  if (data.registrations) {
    restored.registrations = {}
    for (const [term, ids] of Object.entries(data.registrations)) {
      if (!/^[0-3]-(春季|秋季|夏季|冬季)$/.test(term) || !Array.isArray(ids)) {
        if (persistRepair) { repaired = true; continue }
        throw new Error('注册课程备份无效')
      }
      const validIds = []
      for (const id of ids) {
        if (typeof id !== 'string') {
          if (persistRepair) { repaired = true; continue }
          throw new Error('注册课程备份无效')
        }
        if (!findCourse('US', id, majorId)) {
          const normId = ensureKwMeta(id)
          if (normId) {
            validIds.push(normId)
            repaired = true
            continue
          }
          if (persistRepair) { repaired = true; continue }
          throw new Error('注册课程备份无效')
        }
        validIds.push(id)
      }
      restored.registrations[term] = [...new Set(validIds)]
    }
  }`
  },
  {
    marker: "// 自动补全 US.records 中的 KeanWISE 课程元数据",
    target: `      const course = findCourse(system, id, majorId)
      if (!course || !recordValid(record)) {
        throw new Error(system + ' 课程记录无效：' + id)
      }`,
    replacement: `      // 自动补全 US.records 中的 KeanWISE 课程元数据
      let course = findCourse(system, id, majorId)
      if (!course && system === 'US') {
        const normId = ensureKwMeta(id)
        if (normId) {
          if (normId !== id) {
            restored.kwCourseMeta[id] = { ...restored.kwCourseMeta[normId], id }
            if (typeof window !== 'undefined') window.__gpawayKwCourseMeta = restored.kwCourseMeta
          }
          course = findCourse(system, id, majorId)
          repaired = true
        }
      }
      if (!course || !recordValid(record)) {
        if (persistRepair) { repaired = true; continue }
        throw new Error(system + ' 课程记录无效：' + id)
      }`
  },
  {
    marker: "if (repaired) { if (restored.kwCourseMeta) data.kwCourseMeta = restored.kwCourseMeta",
    target: `  if (repaired) persistRepair?.(data)`,
    replacement: `  if (repaired) { if (restored.kwCourseMeta) data.kwCourseMeta = restored.kwCourseMeta; if (restored.registrations) data.registrations = restored.registrations; persistRepair?.(data) }`
  },
  {
    marker: "console.warn('[GPAway] decode failed:'",
    target: `      } catch {
        this.readFailed = true`,
    replacement: `      } catch (err) {
        if (typeof console !== 'undefined') console.warn('[GPAway] decode failed:', err?.message || err)
        this.readFailed = true`
  },
  {
    marker: "window.__gpawayKwCourseMeta = loaded.kwCourseMeta",
    target: `function load() {
  return wx.getStorageSync(KEY) || defaults()
}`,
    replacement: `function load() {
  const loaded = wx.getStorageSync(KEY) || defaults()
  if (typeof window !== 'undefined' && loaded?.kwCourseMeta) window.__gpawayKwCourseMeta = loaded.kwCourseMeta
  return loaded
}`
  },
  {
    marker: "// 固定美方课程搜索框：课程导览复用顶部统一搜索框",
    target: `    if(system === 'China' ? chinaGuide : usView === 'guide'){
      $('china-search-wrap').hidden = true
      $('us-search-wrap').hidden = true
      $('course-search-results').hidden = true
      $('course-feedback').textContent = ''
      list.hidden = false
      window.renderCourseGuide(list,system === 'China')
      return
    }`,
    replacement: `    // 固定美方课程搜索框：课程导览复用顶部统一搜索框，不隐藏不移位
    if(system === 'China' ? chinaGuide : usView === 'guide'){
      $('china-search-wrap').hidden = system !== 'China'
      $('us-search-wrap').hidden = system !== 'US'
      $('course-search-results').hidden = true
      $('course-feedback').textContent = ''
      list.hidden = false
      window.renderCourseGuide(list, system === 'China', currentSearch()?.value || '', { hideInnerSearch: true })
      return
    }`
  },
  {
    marker: "if (system === 'US' && usView === 'guide') {",
    target: `    if (system === 'China' ? chinaForecast : usView === 'forecast') return
    const query = normalizeCode(currentSearch().value)`,
    replacement: `    if (system === 'China' ? chinaForecast : usView === 'forecast') return
    if (system === 'US' && usView === 'guide') {
      $('course-search-results').hidden = true
      $('course-list').hidden = false
      $('course-feedback').textContent = ''
      window.renderCourseGuide($('course-list'), false, currentSearch().value, { hideInnerSearch: true })
      return
    }
    const query = normalizeCode(currentSearch().value)`
  },
  {
    marker: 'window.GPAwayKeanwiseCatalog?.openForTerm',
    target: /if \(b\.id === 'add-registration'\) \{[\s\S]*?else showFullPicker\(\)\s*\}/,
    replacement: `if (b.id === 'add-registration') {
      let targetTermCode = ''
      const [yStr, seasonCn] = String(registrationTerm || '').split('-')
      const yIdx = parseInt(yStr, 10)
      if (Number.isInteger(data.enrollmentYear) && Number.isInteger(yIdx) && seasonCn) {
        const map = { '秋季': [0, 'FA'], '冬季': [1, 'WI'], '春季': [1, 'SP'], '夏季': [1, 'SU'] }
        const entry = map[seasonCn]
        if (entry) targetTermCode = \`\${data.enrollmentYear + yIdx + entry[0]}\${entry[1]}W\`
      }
      if (window.GPAwayKeanwiseCatalog?.openForTerm) {
        window.GPAwayKeanwiseCatalog.openForTerm(targetTermCode)
        return
      }
      window.__gpawayNavigatePage?.('keanwise')
      return
    }`
  },
  {
    marker: 'delete record.confirmed',
    target: `        if (recordBefore && removesLastRegistration) {
          const record = next.US.records[id]
          Core.clearCourseGrade(record)`,
    replacement: `        if (recordBefore && removesLastRegistration) {
          const record = next.US.records[id]
          Core.clearCourseGrade(record)
          delete record.confirmed
          delete record.syncTerm
          record.status = 0`
  },
  {
    marker: 'const scheduledUsCodes = new Set()',
    target: /window\.__gpawayGetExistingSummary = \(\) => \{[\s\S]*?return \{ us, china \}\s*\}/,
    replacement: `window.__gpawayGetExistingSummary = () => {
    const us = {}
    const china = {}
    const scheduledUsCodes = new Set()
    for (const bucket of Object.values(data.termPlans || {})) {
      for (const plan of (bucket?.plans || [])) {
        for (const sec of (plan?.sections || [])) {
          if (sec?.courseCode) scheduledUsCodes.add(String(sec.courseCode).toUpperCase().replace(/\\s+/g, ' ').trim())
        }
      }
    }
    const registeredUsIds = new Set()
    for (const ids of Object.values(data.registrations || {})) {
      if (!Array.isArray(ids)) continue
      for (const id of ids) {
        registeredUsIds.add(id)
        const k = String(id).toUpperCase().replace(/\\s+/g, ' ').trim()
        if (!us[k]) us[k] = { status: 0, grade: '', hasSchedule: scheduledUsCodes.has(k) }
      }
    }
    for (const [id, rec] of Object.entries(data.US?.records || {})) {
      if (rec && (rec.status > 0 || rec.grade || registeredUsIds.has(id))) {
        const k = String(id).toUpperCase().replace(/\\s+/g, ' ').trim()
        us[k] = { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined, hasSchedule: scheduledUsCodes.has(k) }
      }
    }
    for (const [id, rec] of Object.entries(data.China?.records || {})) {
      if (rec && (rec.status > 0 || rec.grade)) {
        china[id] = { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined, courseCode: rec.courseCode || '', courseName: rec.courseName || '', notes: rec.notes || '' }
      }
    }
    return { us, china }
  }`
  },
  {
    marker: 'GPAwayCalendarPlanner?.syncFromPluginItems',
    target: `    if (!count) return 0
    saveData(next)
    if (term) registrationTerm = term
    render()
    return count`,
    replacement: `    if (count) {
      saveData(next)
      if (term) registrationTerm = term
      render()
    }
    if (items.some(it => it && it.section)) {
      Promise.resolve().then(() => window.GPAwayCalendarPlanner?.syncFromPluginItems?.(items))
    }
    return count`
  },
  {
    marker: 'const gradeBadge = letterText ?',
    target: `    const content = courseSummary(course, true, false, note)
    const retry = !readOnly && retakeOptions(course).length
      ? '<button type="button" class="badge retake-action" data-retake="' + escape(course.id) + '">重修</button>' : ''
    const label = Core.courseResult(course,parseRules(data[course.system].rules),course).needsRetake ? '重修' : course.statusText
    const status = \`<span class="badge\${badge}">\${label}</span>\`
    const mobile = mobileCourseRow(course, label, badge, note)
    const attributes = \`data-course="\${escape(course.id)}" data-curriculum="\${course.system}"\`
    if (readOnly) {
      return \`<div class="course-button course-row planned-course" \${attributes}>\${mobile}\${content}<span class="course-actions">\${status}</span></div>\`
    }
    if (course.system === 'US') {
      return \`<div class="course-button course-row registered-course" \${attributes}>\${mobile}\${content}
        <div class="course-actions">
          <button class="edit-label" data-course="\${escape(course.id)}" data-curriculum="US">编辑</button>
          \${retry || status}
          <button class="remove-label" data-unregister="\${escape(course.id)}">移除</button>
        </div>
      </div>\`
    }
    if (retry || attempt) {
      const cancel = course.retakeTerm && latest?.term === attempt && !Retakes.graded(latest)
        ? '<button type="button" class="remove-label" data-cancel-retry="' + escape(course.id) + '">取消重修</button>' : ''
      return '<div class="course-button course-row">' + mobile + content + '<div class="course-actions">' + (retry || status) +
        '<button class="edit-label" ' + attributes + ' data-attempt="' + escape(attempt) + '">编辑</button>' + cancel + '</div></div>'
    }
    return \`<button class="course-button course-row" \${attributes}>\${mobile}\${content}<span class="course-actions"><span class="edit-label">编辑</span>\${status}</span></button>\``,
    replacement: `    // 外部课程行一律仅展示等第（不单独展示分数与绩点条），并将等第直接置于修读状态左侧
    const content = courseSummary(course, false, false, note)
    const rulesForRow = parseRules(data[course.system].rules)
    const rawGradeVal = course.grade || ''
    const isNumGrade = /^\\d+(?:\\.\\d+)?$/.test(rawGradeVal)
    const scoreVal = recordedScore(course)
    const convVal = scoreConversion(scoreVal, course.system, rulesForRow)
    const letterText = course.gradeParts
      ? course.gradeParts.map(p => p.letter || p.grade || '').filter(Boolean).join('/')
      : (course.letterGrade ?? (isNumGrade ? convVal.grade : rawGradeVal))
    const gradeBadge = letterText ? \`<span class="badge course-letter-badge">\${escape(letterText)}</span>\` : ''
    const retry = !readOnly && retakeOptions(course).length
      ? '<button type="button" class="badge retake-action" data-retake="' + escape(course.id) + '">重修</button>' : ''
    const label = Core.courseResult(course, rulesForRow, course).needsRetake ? '重修' : course.statusText
    const status = \`<span class="badge\${badge}">\${label}</span>\`
    const mobile = mobileCourseRow(course, label, badge, note)
    const attributes = \`data-course="\${escape(course.id)}" data-curriculum="\${course.system}"\`
    if (readOnly) {
      return \`<div class="course-button course-row planned-course" \${attributes}>\${mobile}\${content}<span class="course-actions">\${gradeBadge}\${status}</span></div>\`
    }
    if (course.system === 'US') {
      return \`<div class="course-button course-row registered-course" \${attributes}>\${mobile}\${content}
        <div class="course-actions">
          <button class="edit-label" data-course="\${escape(course.id)}" data-curriculum="US">编辑</button>
          \${gradeBadge}\${retry || status}
          <button class="remove-label" data-unregister="\${escape(course.id)}">移除</button>
        </div>
      </div>\`
    }
    if (retry || attempt) {
      const cancel = course.retakeTerm && latest?.term === attempt && !Retakes.graded(latest)
        ? '<button type="button" class="remove-label" data-cancel-retry="' + escape(course.id) + '">取消重修</button>' : ''
      return '<div class="course-button course-row">' + mobile + content + '<div class="course-actions">' + gradeBadge + (retry || status) +
        '<button class="edit-label" ' + attributes + ' data-attempt="' + escape(attempt) + '">编辑</button>' + cancel + '</div></div>'
    }
    return \`<button class="course-button course-row" \${attributes}>\${mobile}\${content}<span class="course-actions"><span class="edit-label">编辑</span>\${gradeBadge}\${status}</span></button>\``
  },
  {
    marker: 'const allGraded = rows.length > 0',
    target: `    const extraFee = Math.max(0, credits - cap) * 2030
    list.innerHTML = \`
      <section class="card registration-panel">
        <header class="registration-header">
          <div class="registration-toolbar">
            \${termPicker('registration-term', '注册学期', registrationTerm)}
            <button class="button primary" id="add-registration">＋ 添加注册课程</button>
          </div>
          <div class="registration-stats">
            <span>学分上限 <strong>\${cap}</strong></span>
            <span>本学期已注册学分 <strong>\${credits}</strong></span>
            \${extraFee ? \`<span>需要额外缴纳的费用 <strong>\${extraFee.toLocaleString('zh-CN')} 元</strong></span>\` : ''}
          </div>
        </header>`,
    replacement: `    const extraFee = Math.max(0, credits - cap) * 2030
    const allGraded = rows.length > 0 && rows.every(c => Boolean(c.grade || c.score || c.letterGrade || c.status === 2))
    let termGpaText = '—'
    let totalGpaText = '—'
    if (allGraded) {
      const usRules = parseRules(data.US.rules)
      const termViews = rows.map(c => ({ ...c, point: Core.courseResult(c, usRules, c).point }))
      termGpaText = summarize(termViews).gpaText
      totalGpaText = summarize(withRegisteredGrades('US', courseViews(data, 'US'))).gpaText
    }
    list.innerHTML = \`
      <section class="card registration-panel">
        <header class="registration-header">
          <div class="registration-toolbar">
            \${termPicker('registration-term', '注册学期', registrationTerm)}
            <button class="button primary" id="add-registration">＋ 添加注册课程</button>
          </div>
          <div class="registration-stats">
            <span>学分上限 <strong>\${cap}</strong></span>
            <span>本学期已注册学分 <strong>\${credits}</strong></span>
            \${allGraded ? \`<span>学期绩点 <strong>\${termGpaText}</strong></span><span>总绩点 <strong>\${totalGpaText}</strong></span>\` : ''}
            \${extraFee ? \`<span>需要额外缴纳的费用 <strong>\${extraFee.toLocaleString('zh-CN')} 元</strong></span>\` : ''}
          </div>
        </header>`
  }
]);

// 5. welcome.html：更新主页宣传文案（突出 KeanWISE 全校区选课、可视化周课表日历、插件自动排课与原地预设成绩）
patchFile('welcome.html', [
  {
    marker: '实时浏览 KeanWISE 全校区本科课程',
    target: '<meta name="description" content="在 GPAway 查阅两校课程与主辅修方案、通过浏览器插件自动同步课表与成绩、试算绩点，并使用多模型驱动的 Matins 规划每个学期，最大限度保护个人隐私。">',
    replacement: '<meta name="description" content="在 GPAway 实时浏览 KeanWISE 全校区本科课程、一键生成周课表日历并检测冲突与 19 学分上限，查阅两校培养方案与主辅修要求、自动同步课表成绩、原地试算绩点，并使用多模型驱动的 Matins 规划每个学期。">'
  },
  {
    marker: 'KeanWISE 实时选课、可视化周课表日历',
    target: '<p class="kn" style="--kn-delay:calc(var(--step) * 1)">面向大学生的四年学业规划与 GPA 管理工具<sup class="fn"><a href="#fn-1" aria-label="注释 1">1</a></sup>。把培养方案、两校课程、辅修要求、插件同步、绩点试算与你的学业助手 Matins 放在一处，从选课到毕业掌握每一学分的去向。</p>',
    replacement: '<p class="kn" style="--kn-delay:calc(var(--step) * 1)">面向大学生的四年学业规划与 GPA 管理工具<sup class="fn"><a href="#fn-1" aria-label="注释 1">1</a></sup>。把 KeanWISE 实时选课、可视化周课表日历、培养方案、主辅修要求、插件同步、原地绩点试算与你的学业助手 Matins 放在一处，从选课到毕业掌握每一学分的去向。</p>'
  },
  {
    marker: '02　KeanWISE 选课与日历课表',
    target: `    <span class="eyebrow">02　课程导览</span>
    <h2>下一门金融课，<br>先修什么？</h2>
    <p>用课号或中英文关键词检索课程，核对先修条件、同修课程与历史排课学期。展开一门金融课，看看选课前需要做哪些准备。</p>
    <ul class="feature-list">
      <li><strong>跨校区对照</strong><span>在温州校区与美国校区之间切换同一课号，对比学分、先修要求与排课记录，便于规划交流学期。</span></li>
      <li><strong>中英与分组</strong><span>美方课程按 ESL 与课程级别分组，清晰区分不计入学分的 ESL 课程；中方课程按国情、体育、艺术分类查阅并标注国际学生提示。</span></li>
    </ul>`,
    replacement: `    <span class="eyebrow">02　KeanWISE 选课与日历课表</span>
    <h2>全校区实时查课，<br>一键排进周课表</h2>
    <p>无需反复登录教务系统，在 GPAway 内直接检索温州与美国两校公开本科课程目录。按学期、科目、课号、班级、教师与座位状态级联筛选，收藏心仪班级并一键加入对应学期的注册课程与可视化周课表。</p>
    <ul class="feature-list">
      <li><strong>实时排课与冲突预警</strong><span>加入班级后自动生成周一至周日周课表，实时标出时间冲突与 19 学分上限提醒，支持打印与导出标准 iCal (.ics) 文件。</span></li>
      <li><strong>课程导览与先修对照</strong><span>美方课程导览内置两校对照、学分与先修/同修要求，点击任意班级即可查看完整课程简介，选课前一眼看清准备条件。</span></li>
    </ul>`
  },
  {
    marker: '课表与状态同步',
    target: `    <p>不必手动逐门录入，也无需复制粘贴文本。在主站「设置 → 课程同步」安装通用浏览器插件<sup class="fn"><a href="#fn-5" aria-label="注释 5">5</a></sup>后，打开美方 KeanWISE 或温肯中方教务课表页，点击插件图标即可自动识别新增课程、成绩更新与退课变动，勾选确认后直接同步至 GPAway 与云端。</p>
    <ul class="feature-list">
      <li><strong>状态校准</strong><span>结合你在 GPAway 设置的入学级数与当前学期，自动区分在读、已注册未开课、已出成绩与退课记录，仅展示有变更的课程供勾选。</span></li>
      <li><strong>无需密码</strong><span>同一插件同时支持 Chrome、Edge 与 Firefox，仅在你主动点击时读取当前已打开的教务页面，无需向 GPAway 提供学校账号或密码。</span></li>
    </ul>`,
    replacement: `    <p>不必手动逐门录入，也无需复制粘贴文本。在主站「设置 → 课程同步」安装通用浏览器插件<sup class="fn"><a href="#fn-5" aria-label="注释 5">5</a></sup>后，打开美方 KeanWISE 或温肯中方教务课表页，点击插件图标即可自动识别课程、班级号、上课时间、成绩更新与退课变动，勾选确认后直接同步至注册课程与日历课表。</p>
    <ul class="feature-list">
      <li><strong>课表与状态同步</strong><span>自动识别所在班级与上课时间并生成对应学期日历，同时结合入学级数与当前学期区分在读、已注册未开课、已出成绩与退课记录。</span></li>
      <li><strong>无需密码</strong><span>同一插件同时支持 Chrome、Edge 与 Firefox，仅在你主动点击时读取当前已打开的教务页面，无需向 GPAway 提供学校账号或密码。</span></li>
    </ul>`
  },
  {
    marker: '原地预设成绩',
    target: `        <li><strong>预设成绩模拟</strong><span>主站内置美方与中方「预设成绩」<sup class="fn"><a href="#fn-7" aria-label="注释 7">7</a></sup>，可为在修与计划课程设定假设等第预览累计绩点变化，刷新即清空，不写入正式记录。</span></li>`,
    replacement: `        <li><strong>原地预设成绩</strong><span>在美方「计划课程」与中方「课程记录」内一键开启「预设成绩」<sup class="fn"><a href="#fn-7" aria-label="注释 7">7</a></sup>，已修课程直接展示真实成绩，未修课程原地选择预期等第即可实时预览累计绩点变化，不写入正式记录。</span></li>`
  }
]);
