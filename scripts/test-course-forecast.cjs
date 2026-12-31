'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const dashboard = require('../api/_lib/dashboard.cjs')
const { grades } = require('../api/_lib/study-public.json')

const record = (grade, extra={}) => ({
  status:2, grade, credit:0, confirmed:true, visits:0, minutes:0, requirement:'', notes:'', ...extra
})
function fixture() {
  const pending = { retakes:[{term:'0-春季',grade:'',credit:0}] }
  return {
    version:1, major:'finance', currentTerm:'0-秋季',
    registrations:{
      '0-秋季':['CPS 1032','ENG 1300','ESL 0303','MATH 1010','ECON 1020','MATH 2400'],
      '0-春季':['MATH 2400']
    },
    US:{rules:grades.US, records:{'ECON 1020':record('B'),'MATH 2400':record('C',pending)}},
    China:{rules:grades.China, records:{critical:record('B'),society:record('C',pending)}}
  }
}

test('规则编辑时拒绝无法从备份重新读取的超长规则', () => {
  const { Core } = dashboard(fixture())
  const source = 'A | 3.' + '0'.repeat(4000) + ' | 是'
  assert.throws(()=>Core.parseRules(source), /4000/)
  assert.doesNotThrow(()=>Core.parseRules(grades.US))
})

test('试算排除非绩点课程，计入计划外注册课，未注册课程只使用明确的计划预设', () => {
  const profile = dashboard(fixture())
  const picks = new Map()
  const forecast = () => profile.estimate('US',picks)
  const set = (code,grade,kind=null) => picks.set(JSON.stringify(['finance',code,code,kind]),grade)
  set('ENG 1300','F')
  set('ESL 0303','F')
  set('GE 1000','F')
  assert.equal(forecast().count,0)
  assert.equal(forecast().value,'2.50')
  assert.ok(!forecast().rows.some(r=>['ENG 1300','ESL 0303','GE 1000'].includes(r.code)))
  set('MATH 1010','A')
  assert.equal(forecast().value,'3.00')
  set('GE 1000','F','planned')
  assert.equal(forecast().count,2)
  assert.equal(forecast().value,'2.70')
})

test('中美两套重修试算替换原绩点，清空预设后保留原成绩和待修学期', () => {
  const profile = dashboard(fixture())
  const before = structuredClone(profile.data)
  for (const system of ['US','China']) {
    const picks = new Map()
    const forecast = () => profile.estimate(system,picks)
    const retry = forecast().rows.find(row=>row.retryTerm==='0-春季')
    assert.ok(retry)
    assert.equal(forecast().value,'2.50')
    picks.set(retry.key,'A')
    assert.equal(forecast().value,'3.50')
    picks.set(retry.key,'F')
    assert.equal(forecast().value,'1.50')
    picks.set(retry.key,'W')
    assert.equal(forecast().count,0)
    assert.equal(forecast().value,'2.50')
    picks.clear()
    assert.equal(forecast().value,'2.50')
  }
  assert.deepEqual(profile.data,before)
})

test('组合通识课按每门课的学分试算，不覆盖已出成绩，也不把零学分实验计成一门预设', () => {
  const state = fixture()
  const french = 'GE Humanities Elective::FREN 1101'
  state.registrations['0-秋季'].push(french, 'GE Humanities Elective::FREN 1102',
    'GE Laboratory Science::CHEM 1030', 'GE Laboratory Science::CHEM 1030L')
  state.US.records[french] = record('A')
  const profile = dashboard(state)
  const picks = new Map()
  const forecast = () => profile.estimate('US',picks)
  const {rows,value} = forecast()
  assert.equal(value,'3.00')
  assert.ok(!rows.some(r=>r.code==='FREN 1101'||r.code==='CHEM 1030L'))
  picks.set(rows.find(r=>r.code==='FREN 1102').key,'C')
  picks.set(rows.find(r=>r.code==='CHEM 1030').key,'A')
  assert.equal(forecast().count,2)
  assert.equal(forecast().value,'3.06')
})
