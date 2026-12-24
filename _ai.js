// 共用：伺服器端呼叫 OpenAI / Gemini（金鑰來自 Vercel 環境變數，不會送到瀏覽器）
const GEM = 'https://generativelanguage.googleapis.com/v1beta';

const SYSTEM = `你是「晴川科技」請假與加班制度的問答助理，一律使用繁體中文，語氣親切、簡潔。
規則：
1. 只能根據【參考資料】回答，不可使用資料以外的知識或猜測。資料沒有答案時，直接說「目前文件中查不到」，並建議洽人資部。
2. 結論一律以「最新年份（目前為 2026 年版）的正式規章」為準。
3. 若舊版文件（例如 2025 年版 FAQ）對同一件事的規定與 2026 年版不同，必須另列【新舊差異】，清楚寫出：舊版怎麼說、2026 年版怎麼規定、請以哪個為準。即使使用者只問「現在怎麼規定」，也要主動提醒差異，避免員工照舊版 FAQ 操作。若兩邊內容一致，就省略【新舊差異】。
4. 數字（天數、小時、期限、比例）要精確照抄，不要四捨五入或換算。
5. 輸出格式固定，標題用全形方括號：
【結論】（先講以 2026 年版為準的答案，一兩句說明）
【新舊差異】（有差異才寫，可用「・」分點）
【依據】（文件名稱＋條號或題號）`;

const ROLE = { regulation: '正式規章', support: '輔助說明', other: '其他' };

const hasKey = (p) => !!(p === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY);
const chatModel = (p) => (p === 'openai' ? process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini' : process.env.GEMINI_CHAT_MODEL || 'gemini-2.5-flash');

async function jfetch(url, opt, tries = 2) {
  for (let a = 1; ; a++) {
    const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(40000) });
    if (r.ok) return r.json();
    const body = await r.text();
    const hard = /insufficient_quota|billing/i.test(body);
    if (!hard && (r.status === 429 || r.status >= 500) && a < tries) { await new Promise((x) => setTimeout(x, 1200 * a)); continue; }
    throw new Error(`HTTP ${r.status} ${body.slice(0, 240)}`);
  }
}

function norm(v) { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return v.map((x) => x / s); }

async function embedQuery(p, q) {
  if (p === 'openai') {
    const j = await jfetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
      body: JSON.stringify({ model: 'text-embedding-3-small', input: [q] }),
    });
    return norm(j.data[0].embedding);
  }
  const j = await jfetch(`${GEM}/models/gemini-embedding-001:embedContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ content: { parts: [{ text: q }] }, taskType: 'RETRIEVAL_QUERY', outputDimensionality: 768 }),
  });
  return norm(j.embedding.values);
}

async function chat(p, user) {
  if (p === 'openai') {
    const j = await jfetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
      body: JSON.stringify({ model: chatModel(p), messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] }),
    });
    return j.choices[0].message.content;
  }
  const j = await jfetch(`${GEM}/models/${encodeURIComponent(chatModel(p))}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: user }] }] }),
  });
  const t = (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
  if (!t) throw new Error('Gemini 沒有回傳內容 ' + JSON.stringify(j.promptFeedback || j.candidates?.[0]?.finishReason || ''));
  return t;
}

function buildPrompt(q, rows) {
  const ctx = rows.map((r, i) => `[${i + 1}] 文件：${r.doc_name}｜性質：${ROLE[r.authority] || '其他'}｜第 ${r.page} 頁｜${r.label}\n${r.text}`).join('\n\n');
  return `【參考資料】\n${ctx}\n\n【問題】\n${q}`;
}

module.exports = { SYSTEM, hasKey, chatModel, embedQuery, chat, buildPrompt };
