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
      if (courseCreditNote(course) || !(course.credits > 0)) return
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
    marker: "window.__gpawayReloadFromStorage =",
    target: /(?:window\.__gpawayLeaveNativePage\s*=\s*\(\)\s*=>\s*\{\s*page\s*=\s*''\s*\}\s*)?window\.__gpawayNavigatePage = targetPage => \{/,
    replacement: `window.__gpawayLeaveNativePage = () => { page = '' }
  window.__gpawayReloadFromStorage = () => {
    data = Core.load()
    if (page === 'courses' && !$('courses-page').hidden) renderCourses(false)
  }
  window.__gpawayNavigatePage = targetPage => {`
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
    marker: 'const registeredUsIds = new Set()',
    target: /window\.__gpawayGetExistingSummary = \(\) => \{[\s\S]*?return \{ us, china \}\s*\}/,
    replacement: `window.__gpawayGetExistingSummary = () => {
    const us = {}
    const china = {}
    const registeredUsIds = new Set()
    for (const ids of Object.values(data.registrations || {})) {
      if (!Array.isArray(ids)) continue
      for (const id of ids) {
        registeredUsIds.add(id)
        const k = String(id).toUpperCase().replace(/\\s+/g, ' ').trim()
        if (!us[k]) us[k] = { status: 0, grade: '' }
      }
    }
    for (const [id, rec] of Object.entries(data.US?.records || {})) {
      if (rec && (rec.status > 0 || rec.grade || registeredUsIds.has(id))) {
        us[String(id).toUpperCase().replace(/\\s+/g, ' ').trim()] = { status: rec.status || 0, grade: rec.grade || '', score: rec.gradeMode === 'score' ? rec.score : undefined }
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
  }
]);