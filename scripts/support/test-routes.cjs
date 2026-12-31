'use strict'

// Simulate only the Supabase HTTP boundary. The server handler, SQL, RLS,
// membership checks, signed calendar links and serialization run unchanged.
function connect(f, custom) {
  const saved = global.fetch
  const env = {
    GPAWAY_SUPABASE_URL:'https://db.example.invalid', GPAWAY_SUPABASE_SERVICE_ROLE_KEY:'local-only',
    GPAWAY_SUPABASE_PUBLISHABLE_KEY:'test-only', GPAWAY_CALENDAR_FEED_KEY:'local-fixture'
  }
  const prior = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env,env)
  let user = f.uid
  const errors = []
  global.fetch = async (url,opts={}) => {
    const parsed = new URL(url)
    const path = parsed.pathname
    if (parsed.origin !== env.GPAWAY_SUPABASE_URL) throw Error('Network disabled for this test')
    if (path === '/auth/v1/user') {
      if (opts.headers.Authorization !== 'Bearer test-token') return new Response(null,{status:401})
      return Response.json({id:user,email:'qa@example.invalid'})
    }
    if (path === '/rest/v1/rpc/gpaway_session_allowed') return Response.json(true)
    if (path === '/rest/v1/gpaway_account_suspensions') {
      return Response.json((await f.db.query('select 1 from gpaway_account_suspensions where user_id=$1 and released_at is null',[user])).rows)
    }
    const override = await custom?.(parsed,opts,user)
    if (override) return override
    if (path.startsWith('/rest/v1/rpc/') && opts.headers.apikey === env.GPAWAY_SUPABASE_SERVICE_ROLE_KEY) {
      try {
        return Response.json(await f.rpc(path.split('/').at(-1),JSON.parse(opts.body)))
      } catch(e) {
        errors.push(e.message)
        throw e
      }
    }
    errors.push(path)
    throw Error('Unexpected test request')
  }
  async function request(handler,options={}) {
    const response = {
      code:200, headers:{},
      status(code){this.code=code;return this},
      setHeader(name,value){this.headers[name.toLowerCase()]=value},
      on(){return this},
      flushHeaders(){this.headersSent=true},
      write(text){this.body=(this.body||'')+text},
      end(body){if(body!==undefined)this.body=body; this.writableEnded=true},
      json(body){this.body=body}
    }
    const headers = {
      origin:'https://gpaway.cn',host:'gpaway.cn',authorization:'Bearer test-token',
      'content-type':'application/json','x-gpaway-account':user, ...options.headers
    }
    await handler({method:'POST',...options,headers},response)
    if (errors.length) throw Error(errors.join('; '))
    return response
  }
  function restore() {
    global.fetch = saved
    for (const [key,value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
  return {request, restore, select: uid => {user = uid}}
}

module.exports = {connect}
