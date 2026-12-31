'use strict'

const { createHash, createHmac, timingSafeEqual } = require('node:crypto')
const purposeKey = require('./keys')
const uuid = require('./uuid')
const { getAuthenticatedUser, getSupabaseEnv, supabaseRest } = require('./supabase')
const planner = require('../../assets/term-planner-store')
const { calendarDocument, buildCalendar } = require('./calendar-format')
const termsRequired = new Set(['open','extend','pause','resume','auto','remove'])
const idRequired = new Set(['rotate','revoke','pause','resume','auto','remove'])
const revisionRequired = new Set(['open','extend'])

// A signed, random subscription ID is independent of the login ticket, user ID and term.
// The ID must still exist on every fetch, including a conditional request.
function signature(id) {
  return createHmac('sha256', purposeKey('CALENDAR_FEED')).update('calendar/v1/' + id).digest('base64url')
}

function subscriptionId(key) {
  if (typeof key !== 'string' || key.length !== 80) return null
  const [id, mac] = key.split('.')
  if (!uuid.test(id) || !/^[A-Za-z0-9_-]{43}$/.test(mac)) return null
  return timingSafeEqual(Buffer.from(mac), Buffer.from(signature(id))) ? id : null
}

async function rpc(env, name, body) {
  const result = await supabaseRest(env, '/rest/v1/rpc/' + name, { method: 'POST', body })
  if (!result.ok) throw new Error('Calendar unavailable')
  return result.json()
}

// Auto follows current and upcoming terms. A paused term stays paused even if
// a new class is added or the user resets the subscription URL.
function schedules(row, now = Date.now()) {
  const data = { termPlans: planner.sanitizeTermPlans(row.termPlans) }
  const items = []
  const seen = new Set()
  const isoDay = zone => new Intl.DateTimeFormat('sv-SE', { timeZone: zone }).format(now)
  const china = isoDay('Asia/Shanghai'), eastern = isoDay('America/New_York')
  for (const term of planner.listPlannedTerms(data)) {
    const code = planner.canonicalTerm(term.termCode)
    if (!code || seen.has(code)) continue
    const bucket = planner.termBucket(data,term.termCode)
    const plan = planner.getActivePlan(data,term.termCode)
    if (!plan?.sections.length) continue
    seen.add(code)
    const dates = plan.sections.flatMap(s => [s.endDate, ...s.meetings.map(m => planner.withDates(m,s).endDate)]).filter(Boolean)
    const fallback = { WI:'02-28',SP:'06-30',FA:'12-31' }[code.slice(4,6)] || '08-31'
    const end = dates.sort().at(-1) || code.slice(0,4) + '-' + fallback
    const past = end < (code.endsWith('W') ? china : eastern)
    const allowed = row.issuedTier === 'free' ? row.firstTerm === code : ['plus','pro'].includes(row.issuedTier)
    const manual = row.overrides?.[code]
    const removed = manual === 'removed'
    const enabled = allowed && !removed && (typeof manual === 'boolean' ? manual : !past)
    items.push({ code, label: term.termLabel, past, allowed, enabled, removed, manual: typeof manual === 'boolean', bucket, plan })
  }
  return items
}

function reply(state, items = schedules(state)) {
  const {tier,years,id,issuedTier,firstTerm,validUntil,expired,revision} = state
  const result = {
    // Only the revision from this management form may change the subscription.
    // The independent feed ID below stays stable through changes to term overrides.
    ok:true, tier, years, id:state.editVersion, issuedTier, firstTerm, validUntil, expired, revision,
    terms:items.map(({code,label,past,allowed,enabled,removed,manual}) => ({code,label,past,allowed,enabled,removed,manual}))
  }
  if (!expired && id && uuid.test(id)) result.path = '/api/calendar/feed?key=' + id + '.' + signature(id)
  return result
}

function failure(res, code) {
  const status = { conflict:409,no_state:409,expired:410,invalid_term:422,empty:422 }[code] || 400
  return res.status(status).json({ error: code })
}

async function manage(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).end()
  }
  if (!req.headers['x-gpaway-account'] || !req.headers.authorization?.startsWith('Bearer ') ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return failure(res,'account_required')
  const auth = await getAuthenticatedUser(req)
  if (auth.error) return res.status(auth.status).json({ error: auth.status === 409 ? 'conflict' : 'account_required' })
  const { op, term, id, revision } = req.body || {}
  const code = typeof term === 'string' ? planner.canonicalTerm(term) : ''
  if ((!termsRequired.has(op) && !idRequired.has(op) && op !== 'list') ||
      Object.keys(req.body).some(k => !['op','term','id','revision'].includes(k)) ||
      (termsRequired.has(op) && !code) || (idRequired.has(op) && !id) ||
      (id != null && (typeof id !== 'string' || !uuid.test(id))) ||
      (revisionRequired.has(op) && (!Number.isSafeInteger(revision) || revision < 1))) {
    return failure(res,'invalid_request')
  }
  const action = (p_action, params = {}) => rpc(auth.env,'gpaway_manage_calendar',{
    p_user:auth.user.id, p_action, ...params
  })
  if (revisionRequired.has(op)) {
    const current = await action('list')
    if (current.error) return failure(res,current.error)
    if (current.revision !== revision) return failure(res,'conflict')
    const item = schedules(current).find(t => t.code === code)
    // A revoked URL can be reissued while a term is temporarily empty.
    const restoring = op === 'open' && current.issuedTier && !current.expired
    if (!restoring) {
      if (!item) return failure(res,'empty')
      if (!current.years && item.past) return failure(res,'invalid_term')
      const file = buildCalendar(item.bucket,item.plan)
      if (!file.ics.includes('BEGIN:VEVENT')) return failure(res,'empty')
    }
  }
  const params = {}
  if (termsRequired.has(op)) params.p_term = code
  if (revisionRequired.has(op)) params.p_revision = revision
  if (op !== 'list') params.p_expected = id || null
  const state = await action(op,params)
  if (state.error) return failure(res,state.error)
  return res.json(reply(state))
}

async function feed(req, res) {
  if (!['GET','HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD')
    return res.status(405).end()
  }
  // Older browsers can omit Fetch Metadata. Refuse HTML navigation while
  // keeping generic readers and clients explicitly accepting calendar data.
  const accepts = (req.headers.accept || '').toLowerCase().split(',')
    .filter(item => !/;\s*q\s*=\s*0(?:\.0*)?\s*(?:;|$)/.test(item))
    .map(item => item.split(';')[0].trim())
  const page = ['text/html','application/xhtml+xml'].includes(accepts[0]) && !accepts.includes('text/calendar')
  if (page || req.headers['sec-fetch-mode']==='navigate' || ['document','iframe','frame','object','embed'].includes(req.headers['sec-fetch-dest'])) {
    res.setHeader('Content-Type','text/plain; charset=utf-8')
    return res.status(403).end(req.method==='HEAD' ? undefined : '请将此链接粘贴到日历应用的订阅设置中。\nPaste this link into your calendar app to subscribe.')
  }
  const id = subscriptionId(req.query?.key)
  if (!id) return res.status(404).end()
  const env = getSupabaseEnv()
  if (!env) throw new Error('Calendar unavailable')
  const row = await rpc(env, 'gpaway_read_calendar', { p_id: id })
  if (!row || !['free','plus','pro'].includes(row.issuedTier)) return res.status(404).end()
  // A cleared or fully paused schedule must publish an empty calendar.
  const items = schedules(row).filter(item => item.enabled)
  const { ics } = calendarDocument(items,'GPAway',row)
  const etag = '"' + createHash('sha256').update(ics).digest('base64url') + '"'
  res.setHeader('ETag', etag)
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
  res.setHeader('Content-Disposition', 'inline')
  // GET and HEAD use weak ETag comparison. Only compare after rechecking
  // the link, its owner and today's enabled terms, including empty feeds.
  const validators = (req.headers['if-none-match'] || '').trim()
  if (validators === '*' || validators.split(',').some(tag => tag.trim().replace(/^W\//,'') === etag))
    return res.status(304).end()
  res.setHeader('Content-Length', String(Buffer.byteLength(ics)))
  return res.status(200).end(req.method === 'HEAD' ? undefined : ics)
}

async function handle(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  const isFeed = req.query?.action === 'calendar-feed'
  try {
    return await (isFeed ? feed(req, res) : manage(req, res))
  } catch {
    if (isFeed) return res.status(503).end()
    return res.status(503).json({ error: 'unavailable' })
  }
}

module.exports = { handle }
