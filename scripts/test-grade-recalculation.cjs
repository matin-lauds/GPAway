'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const dashboard = require('../api/_lib/dashboard.cjs')
const { grades } = require('../api/_lib/study-public.json')

const changed = {
  US: grades.US.replace('77-79.9 | 2.3', '77-79.9 | 3'),
  China: grades.China + '\n77-79.9 | 3 | 是'
}
const auto = (grade='78') => ({ grade, score:'78', letterGrade:'C+', gradeMode:'score', credit:0 })
const manual = { grade:'D', score:'78', letterGrade:'D', gradeMode:'letter', credit:0 }
const record = fields => ({ status:2, confirmed:true, visits:0, minutes:0, requirement:'', notes:'', ...fields })
function fixture() {
  return {
    version:1, major:'finance', currentTerm:'0-秋季',
    registrations:{ '0-秋季':['CPS 1032','ECON 1020'] },
    US:{ rules:grades.US, records:{ 'CPS 1032':record(auto()), 'ECON 1020':record(manual) } },
    China:{ rules:grades.China, records:{ critical:record(auto('C+')), society:record(manual) } }
  }
}

function check(profile, system, id, grade, letter, point, needsRetake, term) {
  const {Core, data} = profile
  const info = Core.getRecord(data, system, id, term)
  const result = Core.courseResult(info, Core.parseRules(data[system].rules))
  assert.deepEqual([info.score, info.grade, info.letterGrade, result.point, result.needsRetake],
    ['78', grade, letter, point, needsRetake])
}

test('修改分数线后重新换算中美方成绩、重修资格与累计绩点，保留手选等第和原分数', () => {
  const profile = dashboard(fixture())
  const {Core, data} = profile
  for (const [system, id, override] of [['US','CPS 1032','ECON 1020'], ['China','critical','society']]) {
    const original = system === 'US' ? '78' : 'C+'
    check(profile, system, id, original, 'C+', 2.3, true)
    Core.applyGradeRules(data[system], system, changed[system])
    for (const view of [profile, dashboard(JSON.parse(JSON.stringify(data)))]) {
      check(view, system, id, '78', 'B', 3, false)
      check(view, system, override, 'D', 'D', 1, true)
      assert.equal(view.snapshot().find(item => item.system === system).gpa, 2)
      assert.equal(view.estimate(system, new Map()).value, '2.00')
    }
    Core.applyGradeRules(data[system], system, grades[system])
    check(profile, system, id, original, 'C+', 2.3, true)
  }
})

test('旧备份中的原修和多次重修按各自的录入方式还原，保留学期和同步标记', () => {
  const state = fixture()
  state.US.rules = changed.US
  state.registrations['0-春季'] = ['CPS 1032']
  state.registrations['1-秋季'] = ['CPS 1032']
  state.US.records['CPS 1032'].retakes = [
    { term:'0-春季', ...manual },
    { term:'1-秋季', syncTerm:'1-秋季', ...auto() }
  ]
  const profile = dashboard(state)
  check(profile, 'US', 'CPS 1032', '78', 'B', 3, false, '0-秋季')
  check(profile, 'US', 'CPS 1032', 'D', 'D', 1, true, '0-春季')
  check(profile, 'US', 'CPS 1032', '78', 'B', 3, false)
  const attempts = profile.data.US.records['CPS 1032'].retakes
  assert.deepEqual(attempts.map(a => a.term), ['0-春季','1-秋季'])
  assert.equal(attempts[1].syncTerm, '1-秋季')
  assert.equal(state.US.records['CPS 1032'].letterGrade, 'C+')
})

test('规则未覆盖已有分数时清除旧等第，恢复原规则后仍可换算，非法规则不影响记录', () => {
  const {Core, data} = dashboard(fixture())
  const entry = data.US
  const before = structuredClone(entry)
  assert.throws(() => Core.applyGradeRules(entry, 'US', grades.US + '\nA | 4 | 是'))
  assert.deepEqual(entry, before)
  Core.applyGradeRules(entry, 'US', grades.US.replace('77-79.9 | 2.3 | 是', ''))
  const saved = entry.records['CPS 1032']
  assert.deepEqual([saved.score, saved.grade, saved.letterGrade], ['78','78',''])
  assert.equal(Core.courseResult(saved, Core.parseRules(entry.rules)).unmatched, true)
  Core.applyGradeRules(entry, 'US', grades.US)
  assert.deepEqual(entry, before)
})

test('legacy course records survive missing attendance counters without inventing attendance', () => {
  const input = fixture()
  const course = input.US.records['CPS 1032']
  delete course.visits
  delete course.minutes
  input.China.records.policy = record({grade:'P',credit:1,visits:12})
  delete input.China.records.policy.minutes
  const { data } = dashboard(input)
  const us = data.US.records['CPS 1032']
  assert.deepEqual([us.grade, us.visits, us.minutes], ['78',0,0])
  assert.deepEqual([data.China.records.policy.visits,data.China.records.policy.minutes],[12,0])
  for (const value of [-1, null, '12', 1.2]) {
    course.visits = value
    assert.throws(() => dashboard(input), /课程记录无效/)
  }
})
