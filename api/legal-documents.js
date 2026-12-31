const sanitize = require('./_lib/legal-sanitizer.cjs');
const defaults = require('./_lib/legal-defaults.json');
const { getSupabaseEnv, supabaseRest } = require('./_lib/supabase');

const table = '/rest/v1/gpaway_legal_documents';
const select = 'doc_key,blocks,revision,updated_at';

/** 保留政策正文所需标签和安全链接，清除脚本、事件、嵌入对象与任意样式。 */
function cleanBlock(html) {
  return sanitize(html, {
    allowedTags: ['h2', 'h3', 'p', 'div', 'span', 'br', 'strong', 'b', 'em', 'i', 'ul', 'ol', 'li',
      'blockquote', 'code', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    allowedAttributes: {
      a: ['href'], div: ['class', 'data-columns'], table: ['class', 'role'],
      tr: ['role'], th: ['scope', 'role'], td: ['role', 'data-label']
    },
    allowedClasses: { div: ['terms-table-wrap'], table: ['terms-table'] },
    allowedSchemes: ['https', 'http', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      // 仅保留允许的链接地址并移除其余属性。
      a(tagName, attrs) {
        const href = attrs.href?.trim();
        return { tagName, attribs: href && /^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i.test(href) ? { href } : {} };
      }
    }
  }).trim();
}

/** 公开读取发布内容，管理员使用现有会话发布。修订号避免覆盖其他人的修改。 */
module.exports = async function legalDocuments(request, response) {
  if (request.query?.action === 'keanwise-catalog') {
    return require('./_lib/keanwise-catalog').handle(request, response);
  }
  response.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST');
    return response.status(405).end();
  }
  const env = getSupabaseEnv();
  // 无服务端凭据的预览只读展示随版本发布的协议快照。
  if (!env && process.env.VERCEL_ENV === 'preview' && request.method === 'GET') {
    return response.json({ documents: defaults });
  }
  if (!env) return response.status(503).json({ error: '协议服务暂不可用。' });

  try {
    if (request.method === 'GET') {
      const result = await supabaseRest(env, table + '?select=' + select);
      if (!result.ok) throw new Error('read failed');
      const documents = { ...defaults };
      for (const row of await result.json()) {
        const pinned = defaults[row.doc_key];
        // An older published revision must not replace the text a new release asks users to accept.
        if (pinned && row.revision >= pinned.revision) documents[row.doc_key] = row;
      }
      return response.json({ documents });
    }

    if (request.headers.host !== 'admin.gpaway.cn' || request.headers.origin !== 'https://admin.gpaway.cn') {
      return response.status(403).json({ error: '请从管理员后台发布协议。' });
    }
    const { getAdminSession } = require('./_lib/admin-auth');
    const session=await getAdminSession(env, request);
    if (!session) {
      return response.status(401).json({ error: '请重新登录管理员后台。' });
    }

    await require('./_lib/access-controls').auditAdmin(env,session.admin_id,'publish-legal');
    const { key, blocks, revision } = request.body || {};
    if (typeof key !== 'string' || !Object.hasOwn(defaults, key) ||
        !Number.isInteger(revision) || revision < 0 || !blocks || typeof blocks !== 'object') {
      return response.status(400).json({ error: '协议内容不完整。' });
    }
    const fields = Object.keys(defaults[key].blocks);
    if (Object.keys(blocks).length !== fields.length ||
        fields.some(id => typeof blocks[id] !== 'string' || blocks[id].length > 28000)) {
      return response.status(400).json({ error: '章节不完整或内容过长。' });
    }
    const cleaned = Object.fromEntries(fields.map(id => [id, cleanBlock(blocks[id])]));
    if (fields.some(id => !cleaned[id] || (id !== 'intro' && !/^<h2>[^<]+<\/h2>/i.test(cleaned[id])))) {
      return response.status(400).json({ error: '每个章节须保留二级标题和正文。' });
    }
    const notice = request.body.emailNotice;
    if (notice != null) {
      const date = notice.effective_date;
      const at = Date.parse(date + 'T00:00:00+08:00');
      if (key !== 'terms' || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
          !(at > Date.now()) || new Date(at + 28800000).toISOString().slice(0,10) !== date ||
          typeof notice.summary !== 'string' || !notice.summary.trim() || notice.summary.length > 300) {
        return response.status(400).json({ error: '请填写未来的生效日期和不超过 300 字的更新摘要。' });
      }
    }
    const row = { email_notice: notice ? { effective_date: notice.effective_date, summary: notice.summary.trim() } : null,
      blocks: cleaned, revision: revision + 1, updated_at: new Date().toISOString() };
    const path = revision === 0 ? table : table + '?doc_key=eq.' + key + '&revision=eq.' + revision;
    const result = await supabaseRest(env, path, {
      method: revision === 0 ? 'POST' : 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: revision === 0 ? { ...row, doc_key: key } : row
    });
    if (result.status === 409) return response.status(409).json({ error: '协议已有新版本，请刷新后重新编辑。' });
    if (!result.ok) throw new Error('publish failed');
    const [document] = await result.json();
    if (!document) return response.status(409).json({ error: '协议已有新版本，请刷新后重新编辑。' });
    return response.json({ document });
  } catch {
    return response.status(503).json({ error: '协议服务暂时无法处理请求，请重试。' });
  }
};
