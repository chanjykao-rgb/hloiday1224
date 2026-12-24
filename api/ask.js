// POST /api/ask  ——  員工提問。向量搜尋 → 生成答案 → 寫入紀錄。
const crypto = require('crypto');
const { db, insertLog } = require('./_db');
const ai = require('./_ai');

const PER_DOC = Number(process.env.CHUNKS_PER_DOC) || 3;
const RATE = Number(process.env.RATE_LIMIT_PER_10MIN) || 20;

async function search(sql, p, qv) {
  const col = p === 'openai' ? 'emb_openai' : 'emb_gemini'; // 白名單，不接受外部輸入
  const r = await sql.query(
    `SELECT * FROM (
       SELECT c.id, c.page, c.label, c.text, d.name AS doc_name, d.authority,
              1 - (c.${col} <=> $1::vector) AS score,
              ROW_NUMBER() OVER (PARTITION BY c.doc_id ORDER BY c.${col} <=> $1::vector) AS rn
       FROM chunks c JOIN docs d ON d.id = c.doc_id
       WHERE d.status = 'ready' AND c.${col} IS NOT NULL
     ) t
     WHERE rn <= $2 OR label = '文件標題'
     ORDER BY score DESC`,
    ['[' + qv.join(',') + ']', PER_DOC]
  );
  return r;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const code = process.env.EMPLOYEE_CODE;
  if (code && req.headers['x-employee-code'] !== code) return res.status(401).json({ error: '存取碼不正確', needCode: true });

  const q = String((req.body && req.body.question) || '').trim();
  if (!q) return res.status(400).json({ error: '請輸入問題' });
  if (q.length > 500) return res.status(400).json({ error: '問題請控制在 500 字以內' });

  let sql;
  try { sql = await db(); } catch (e) {
    console.error('[ask] db error', e.message);
    return res.status(503).json({ error: e.message === 'NO_DB' ? '系統尚未連接資料庫，請聯絡管理員。' : '資料庫暫時無法使用，請稍後再試。' });
  }

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const client = crypto.createHash('sha256').update(ip + (process.env.ADMIN_TOKEN || 'salt')).digest('hex').slice(0, 12);

  try {
    const c = await sql.query(`SELECT count(*)::int AS n FROM logs WHERE client = $1 AND source = 'employee' AND ts > now() - interval '10 minutes'`, [client]);
    if (c[0].n >= RATE) return res.status(429).json({ error: `提問太頻繁了，請稍候幾分鐘再試（每 10 分鐘最多 ${RATE} 次）。` });
  } catch (e) { console.error('[ask] rate check failed', e.message); }

  const primary = process.env.PRIMARY_PROVIDER === 'gemini' ? 'gemini' : 'openai';
  const order = [primary, primary === 'openai' ? 'gemini' : 'openai'].filter(ai.hasKey);
  if (!order.length) return res.status(503).json({ error: '系統尚未設定 AI 金鑰，請聯絡管理員。' });

  const t0 = Date.now();
  const fallbacks = [];
  let out = null;
  for (const p of order) {
    try {
      const qv = await ai.embedQuery(p, q);
      const rows = await search(sql, p, qv);
      if (!rows.length) throw new Error(`知識庫沒有可用的 ${p} 向量（尚未發佈文件，或發佈時沒有這家的金鑰）`);
      const answer = await ai.chat(p, ai.buildPrompt(q, rows));
      out = {
        answer, provider: p, model: ai.chatModel(p),
        sources: rows.map((r) => ({ doc: r.doc_name, label: r.label, page: r.page, score: Math.round(r.score * 1000) / 1000, authority: r.authority })),
      };
      break;
    } catch (e) { fallbacks.push({ provider: p, error: String(e.message || e).slice(0, 300) }); }
  }
  const latencyMs = Date.now() - t0;

  try {
    await insertLog(sql, out
      ? { source: 'employee', client, question: q, answer: out.answer, status: 'ok', provider: out.provider, model: out.model, latencyMs, sources: out.sources, fallbacks }
      : { source: 'employee', client, question: q, answer: '', status: 'error', latencyMs, fallbacks });
  } catch (e) { console.error('[ask] log failed', e.message); }

  if (!out) {
    console.error('[ask] all providers failed', JSON.stringify(fallbacks));
    return res.status(502).json({ error: '系統暫時忙碌，請稍後再試一次。' });
  }
  return res.status(200).json({ answer: out.answer, sources: out.sources, usedFallback: fallbacks.length > 0 });
};
