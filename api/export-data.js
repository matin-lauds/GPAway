const getAuthenticatedUser=require('./_lib/portal-user').privacyUser;
const { privacyVerificationRequired } = require('./_lib/privacy-verification');
const { applyCors, getSupabaseEnv, supabaseRest, formatBeijingTime } = require('./_lib/supabase');
const { sendAutomatedEmail } = require('./_lib/email');

const UUID_RE = require('./_lib/uuid');
const BUCKET = 'gpaway-exports';
const EXPORT_TTL_DAYS = 7;



/** 读取导出审核状态，并兼容缺少独立审核字段的旧记录。 */
function approvalStatus(item) {
  if (item.handled_status !== 'processed') return 'pending';
  if (item.handled_note === 'approved' && item.handled_at && item.handled_by) return 'approved';
  return item.handled_note === 'rejected' ? 'rejected' : 'pending';
}

/** 将文件生成状态与管理员审核状态合成为用户可见的下载状态。 */
function downloadStatus(item) {
  if (!item) return 404;
  if (approvalStatus(item) !== 'approved') return 403;
  if (item.status !== 'completed' || !item.storage_path) return 404;
  if (!item.user_id || !item.id || item.storage_path !== item.user_id+'/'+item.id+'.json') return 404;
  const validUntil = Date.parse(item.expires_at);
  return Number.isFinite(validUntil) && validUntil - Date.now() >= 1000 ? 200 : 410;
}

/** 为已生成的导出压缩包向 Supabase Storage 申请 15 分钟有效的签名下载直链。 */
async function createSignedDownloadUrl(env, item) {
  const expiresIn = Math.min(900, Math.floor((Date.parse(item.expires_at) - Date.now()) / 1000));
  if (downloadStatus(item) !== 200 || expiresIn < 1) throw new Error('Export is not downloadable');
  const signRes = await fetch(
    new URL(`/storage/v1/object/sign/${BUCKET}/${item.storage_path}`, env.url),
    {
      redirect: 'error',
      method: 'POST',
      headers: {
        apikey: env.serviceKey,
        Authorization: 'Bearer ' + env.serviceKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ expiresIn, download: `gpaway-export-${item.id.slice(0, 8)}.json` }),
      signal: AbortSignal.timeout(10000)
    }
  );
  if (!signRes.ok) throw new Error('Signed URL failed');
  const signed = await signRes.json();
  const signedUrl = require('./_lib/attachment-path').signedObjectUrl(
    signed?.signedURL, env.url, '/object/sign/' + BUCKET + '/' + item.storage_path
  );
  if (!signedUrl) throw new Error('Missing signedURL');
  return { signedUrl, expiresIn };
}

/** 汇总用户账号信息、学业课程状态、申诉与协议同意记录，生成 JSON 归档并上传至私有存储桶。 */
async function generateExportArchive(env, exportRow, user) {
  const [stateRes, consentsRes, suspensionsRes, appealsRes, courseFeedback] = await Promise.all([
    supabaseRest(env, `/rest/v1/gpaway_account_state?user_id=eq.${encodeURIComponent(user.id)}&limit=1`),
    supabaseRest(env, `/rest/v1/gpaway_agreement_consents?user_id=eq.${encodeURIComponent(user.id)}&order=accepted_at.desc`),
    supabaseRest(env, `/rest/v1/gpaway_account_suspensions?user_id=eq.${encodeURIComponent(user.id)}&order=suspended_at.desc`),
    supabaseRest(env, `/rest/v1/gpaway_appeals?user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc`),
    require('./_lib/course-feedback').archive(env,user.id)
  ]);

  if (![stateRes,consentsRes,suspensionsRes,appealsRes].every(r=>r.ok)) throw Error('Incomplete archive')
  const [stateRows,consentRows,suspensionRows,appealRows] = await Promise.all(
    [stateRes,consentsRes,suspensionsRes,appealsRes].map(r=>r.json()))
  if (![stateRows,consentRows,suspensionRows,appealRows].every(Array.isArray)) throw Error('Invalid archive data')

  const bundle = {
    schema: 'gpaway.export.v3',
    matins: await require('./_lib/ai-lifecycle').archive(env,user.id),
    exportedAt: new Date().toISOString(),
    account: {
      userId: user.id,
      email: user.email,
      createdAt: user.created_at || null
    },
    academicState: stateRows?.[0]?.state || null,
    academicStateRevision: stateRows?.[0]?.revision || null,
    academicStateUpdatedAt: stateRows?.[0]?.updated_at || null,
    agreementConsents: consentRows,
    emailPreferences: await require('./_lib/mail-preferences').archive(env,user),
    courseFeedback,
    suspensions: suspensionRows.map(s => ({
      id: s.id,
      reason: s.reason,
      suspendedAt: s.suspended_at,
      releasedAt: s.released_at
    })),
    appeals: appealRows.map(a => ({
      id: a.id,
      status: a.status,
      reason: a.appeal_reason,
      createdAt: a.created_at,
      decisionReason: a.decision_reason || null
    }))
  };

  const storagePath = `${user.id}/${exportRow.id}.json`;
  const uploadRes = await fetch(new URL(`/storage/v1/object/${BUCKET}/${storagePath}`, env.url), {
    redirect: 'error',
    method: 'POST',
    headers: {
      apikey: env.serviceKey,
      Authorization: 'Bearer ' + env.serviceKey,
      'Content-Type': 'application/json',
      'x-upsert': 'true'
    },
    body: JSON.stringify(bundle, null, 2),
    signal: AbortSignal.timeout(15000)
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => 'Storage upload failed');
    throw new Error('私有存储写入失败: ' + errText.slice(0, 120));
  }

  const completedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + EXPORT_TTL_DAYS * 86400 * 1000).toISOString();

  const complete=await supabaseRest(env, '/rest/v1/gpaway_export_requests?id=eq.'+encodeURIComponent(exportRow.id)+'&status=eq.processing&handled_status=eq.unprocessed', {
    headers:{Prefer:'return=representation'},
    method: 'PATCH',
    body: {
      status: 'completed',
      storage_path: storagePath,
      completed_at: completedAt,
      expires_at: expiresAt,
      error_message: null
    }
  });

  if (!complete.ok || (await complete.json()).length!==1) throw Error('Failed to confirm export')
  return { storagePath, completedAt, expiresAt };
}

/** 数据导出主接口：支持邮件签名直链免密下载（GET）、导出历史查询（GET）与发起新导出请求（POST）。 */
module.exports = async function exportDataHandler(request, response) {
  if (request.query?.action === 'calendar' || request.query?.action === 'calendar-feed') {
    return require('./_lib/calendar-feed').handle(request, response);
  }
  applyCors(request, response, 'GET, POST, OPTIONS');
  if(request.method==='GET' && (request.query?.action==='cleanup' || (process.env.CRON_SECRET && request.headers.authorization==='Bearer '+process.env.CRON_SECRET))){
    if (!process.env.CRON_SECRET || request.headers.authorization!=='Bearer '+process.env.CRON_SECRET) return response.status(401).end()
    try {
      const env=getSupabaseEnv()
      await require('./_lib/ai-lifecycle').cleanup(env)
      const cutoff=encodeURIComponent(new Date().toISOString())
      const table='/rest/v1/gpaway_export_requests'
      for(let batch=0;batch<20;batch++){
        const res=await supabaseRest(env,table+'?select=id,user_id,storage_path&storage_path=not.is.null&expires_at=lt.'+cutoff+'&limit=100')
        if (!res.ok) throw Error()
        const rows=await res.json()
        if (!rows.length) break
        if(rows.some(r=>r.storage_path!==r.user_id+'/'+r.id+'.json')) throw Error()
        const del=await fetch(new URL('/storage/v1/object/'+BUCKET,env.url),{redirect: 'error', method:'DELETE',
          headers:{apikey:env.serviceKey,Authorization:'Bearer '+env.serviceKey,'Content-Type':'application/json'},
          body:JSON.stringify({prefixes:rows.map(r=>r.storage_path)}),signal:AbortSignal.timeout(8000)})
        if(!del.ok) throw Error()
        const mark=await supabaseRest(env,table+'?expires_at=lt.'+cutoff+'&id=in.('+rows.map(r=>r.id).join(',')+')',{
          method:'PATCH',headers:{Prefer:'return=representation'},body:{storage_path:null}})
        if(!mark.ok || (await mark.json()).length!==rows.length) throw Error()
      }
      const purge=await supabaseRest(env,'/rest/v1/gpaway_link_claims?used_at=lt.'+encodeURIComponent(new Date(Date.now()-86400000).toISOString()),{method:'DELETE'})
      if(!purge.ok) throw Error()
      return response.json({ok:true})
    } catch {return response.status(503).json({ok:false})}
  }
  if (request.method === 'OPTIONS') return response.status(204).end();
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST, OPTIONS');
    return response.status(405).end();
  }

  const authResult = await getAuthenticatedUser(request);
  if (authResult.error) return response.status(authResult.status).json({ error: authResult.error });
  const { user, env } = authResult;
  const download=request.query?.action==='download';
  if (download && request.method!=='POST') return response.status(405).end();
  try {
    if (await privacyVerificationRequired(request, authResult)) {
      return response.status(403).json({ code: 'totp_required', error: '请先完成动态验证。' });
    }
    if (request.method==='POST') {
      const verified=await require('./user-totp').consumeExportCode(env,user.id,request.body?.emailCode);
      if (!verified.ok) return response.status(verified.status).json({error:verified.error});
    }
  } catch {
    return response.status(503).json({ error: '动态验证服务暂不可用，请稍后重试。' });
  }


  try {
    if (request.method === 'GET' || download) {
      const action = request.query?.action;
      if (action === 'download') {
        const exportId = request.query?.id;
        if (typeof exportId !== 'string' || !UUID_RE.test(exportId)) {
          return response.status(400).json({ error: '无效的导出记录编号。' });
        }
        const lookup = await supabaseRest(
          env,
          `/rest/v1/gpaway_export_requests?id=eq.${encodeURIComponent(exportId)}&user_id=eq.${encodeURIComponent(user.id)}&limit=1`
        );
        if (!lookup.ok) throw new Error('Lookup failed');
        const rows = await lookup.json();
        const item = rows?.[0];
        const status = downloadStatus(item);
        if (status !== 200) {
          const message = status === 403 ? '该导出请求尚未获得管理员批准。'
            : status === 410 ? '导出文件已过期，请重新申请。' : '导出文件不存在或尚未生成完成。';
          return response.status(status).json({ error: message });
        }
        const { signedUrl, expiresIn } = await createSignedDownloadUrl(env, item);
        await require('./_lib/account-activity').recordAccountActivity(env, request, {
          userId: user.id,
          category: 'privacy',
          action: 'export_download',
          detail: { exportId: item.id.slice(0, 8) }
        }).catch(() => {});
        return response.json({ ok: true, downloadUrl: signedUrl, expiresInSeconds: expiresIn });
      }

      const listRes = await supabaseRest(
        env,
        `/rest/v1/gpaway_export_requests?user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=20`
      );
      if (!listRes.ok) throw new Error('List failed');
      const items = await listRes.json();
      return response.json({
        user: { id: user.id, email: user.email },
        exports: items.map(item => ({
          id: item.id,
          status: item.status,
          approval: approvalStatus(item),
          canDownload: downloadStatus(item) === 200,
          createdAt: item.created_at,
          createdAtFormatted: formatBeijingTime(item.created_at),
          completedAt: approvalStatus(item) === 'approved' ? item.handled_at : null,
          completedAtFormatted: approvalStatus(item) === 'approved' ? formatBeijingTime(item.handled_at) : null,
          expiresAt: approvalStatus(item) === 'approved' ? item.expires_at : null,
          expiresAtFormatted: approvalStatus(item) === 'approved' && item.expires_at ? formatBeijingTime(item.expires_at) : null,
          expired: Boolean(item.expires_at && new Date(item.expires_at).getTime() <= Date.now()),
          errorMessage: item.status==='failed'?'导出文件打包失败':null
        }))
      });
    }

    const recentRes = await supabaseRest(
      env,
      `/rest/v1/gpaway_export_requests?user_id=eq.${encodeURIComponent(user.id)}&order=created_at.desc&limit=1`
    );
    if (recentRes.ok) {
      const recent = await recentRes.json();
      const latest = recent?.[0];
      if (latest && (latest.status === 'pending' || latest.status === 'processing')) {
        return response.status(409).json({ error: '已有正在处理中的导出任务，请稍候。' });
      }
      if (latest && Date.now() - new Date(latest.created_at).getTime() < 60_000) {
        return response.status(429).json({ error: '导出请求过于频繁，请 1 分钟后再试。' });
      }
    }

    const createRes = await supabaseRest(env, '/rest/v1/gpaway_export_requests', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: {
        user_id: user.id,
        email: user.email,
        status: 'processing',
        handled_status: 'unprocessed'
      }
    });
    if (createRes.status === 409) return response.status(409).json({error:'已有待处理的导出申请'})
    if (!createRes.ok) throw new Error('Export request insert failed');
    const createdRows = await createRes.json();
    const exportRow = createdRows?.[0];

    try {
      await generateExportArchive(env, exportRow, user);
      await require('./_lib/account-activity').recordAccountActivity(env, request, {
        userId: user.id,
        category: 'privacy',
        action: 'export_request',
        detail: { exportId: exportRow?.id?.slice(0, 8) || '' }
      }).catch(() => {});
      return response.status(201).json({
        ok: true,
        export: {
          id: exportRow.id,
          status: 'completed',
          approval: 'pending'
        }
      });
    } catch (err) {
      const failedAt = new Date().toISOString();
      const msg = '导出文件打包失败';
      await supabaseRest(env, `/rest/v1/gpaway_export_requests?id=eq.${encodeURIComponent(exportRow.id)}`, {
        method: 'PATCH',
        body: { status: 'failed', error_message: msg.slice(0, 500) }
      }).catch(() => {});

      const notice = await sendAutomatedEmail(env, {
        lang: require('./_lib/mail-locale').requestLang(request),
        eventKey: `export_failed:${exportRow.id}`,
        eventType: 'export_failed',
        to: user.email,
        variables: {
          email: user.email,
          export_id: exportRow.id,
          failed_at: formatBeijingTime(failedAt),
          error_message: ({en:'Unable to package the export file.', 'zh-Hant':'匯出檔案打包失敗。'})[require('./_lib/mail-locale').requestLang(request)] || msg,
          export_url: 'https://privacy.gpaway.cn/portal/export'
        }
      }).catch(() => null);
      if (!notice?.sent) console.warn('export_failed notice unconfirmed');
      return response.status(500).json({
        error: notice?.sent ? '数据导出处理失败，已发送邮件通知，请稍后重试。' : '数据导出处理失败，请稍后重试。'
      });
    }
  } catch {
    return response.status(503).json({ error: '数据导出服务暂不可用，请稍后重试。' });
  }
};