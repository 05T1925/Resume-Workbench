/* ui-assist.js — AI 改写往返、旧简历文本导入、多窗口保护的界面。依赖 app.js / ui-journey.js / assist.js。 */

/* =================== AI 改写 =================== */
const WARN_TONE = { danger: 'red', warn: 'amber', info: 'gray' };
const API_KEY_SESSION = 'resume-studio.apiKey.session';
let aiTimer = 0;
let apiAbort = null;

function openAi(mode, base) {
  state.ai = { mode, base: base || '', checked: new Map(), props: [] };
  const hasJd = !!R().target.jd.trim();
  $('aiTask').innerHTML = Object.entries(AI_TASKS).map(([k, t]) => `<option value="${k}" ${k === 'jd' && !hasJd ? 'disabled' : ''}>${t.label}${k === 'jd' && !hasJd ? '（先在「JD 匹配」粘贴 JD）' : ''}</option>`).join('');
  $('aiTask').value = 'polish';
  $('aiTone').innerHTML = Object.entries(REVIEW_TONES).map(([k, t]) => `<option value="${k}" title="${attr(t.hint)}">${t.label}</option>`).join('');
  $('aiTone').value = (R().target && REVIEW_TONES[R().target.tone]) ? R().target.tone : 'classic';
  $('aiMemo').checked = false;
  $('aiMemoWrap').hidden = mode !== 'bullet';
  // 还原非敏感的 API 地址与模型名；API Key 仅保留在当前会话 sessionStorage
  const api = state.prefs.api || {};
  $('apiUrl').value = api.url || 'https://api.deepseek.com/v1';
  $('apiModel').value = api.model || 'deepseek-chat';
  try { $('apiKey').value = sessionStorage.getItem(API_KEY_SESSION) || ''; } catch (e) { $('apiKey').value = ''; }
  $('apiStatus').textContent = '发送前请确认上方提示词已隐去真实姓名与联系方式；返回结果仍走下方「逐条审阅 + 事实护栏」。';
  $('apiAbortBtn').hidden = true;
  $('apiRunBtn').disabled = false;
  if (mode === 'bullet') {
    const it = getPath(R(), base);
    const m = base.match(/^sections\.(\d+)\.entries\.(\d+)/);
    const e = R().sections[+m[1]].entries[+m[2]];
    $('aiTitle').textContent = `AI 改写这一条：${e.org} · ${it.label || '要点'}`;
    $('aiMemoWrap').title = it.memo.trim() ? '勾选后，这条的面试备注会一起发给 AI，帮它不要写过头' : '这条还没有备注';
    $('aiMemo').disabled = !it.memo.trim();
  } else {
    $('aiTitle').textContent = `AI 改写整份简历：「${activeDoc().name}」`;
  }
  $('aiReply').value = '';
  $('aiReply').placeholder = mode === 'bullet' ? '把 AI 回复的那一行贴到这里，例如：**可靠异步任务**：……' : '把 AI 回复的完整 Markdown 贴到这里（保留 ## 分区、### 经历、- 要点 的格式）';
  refreshAiPrompt();
  renderAiReview();
  $('aiDlg').showModal();
}

function refreshAiPrompt() {
  const ai = state.ai;
  const task = $('aiTask').value;
  const tone = $('aiTone').value;
  $('aiPrompt').value = ai.mode === 'bullet' ? bulletPrompt(R(), ai.base, task, $('aiMemo').checked, tone) : resumePrompt(R(), task, tone);
  $('aiSendHint').textContent = ai.mode === 'bullet'
    ? `发出去的是这一条和所在经历的名称${$('aiMemo').checked ? '，以及这条的面试备注' : '；备注不发送'}${task === 'jd' ? '，以及 JD' : ''}。`
    : `发出去的内容不含姓名（只留姓）、电话、邮箱、城市和照片；隐藏的经历、面试备注不发送${task === 'jd' ? '；会附上 JD' : ''}。`;
}

/** 按当前简历和贴回来的回复重新计算建议（简历在此期间改过也不会错位）。 */
function computeAi() {
  const ai = state.ai;
  const reply = $('aiReply').value;
  ai.error = '';
  ai.props = [];
  if (!reply.trim()) return;
  if (ai.mode === 'bullet') ai.props = proposeBullet(R(), ai.base, reply);
  else {
    const parsed = parseResumeText(replyBody(reply), R().layout); // 去掉代码块外壳、正文后的修改说明
    if (parsed.reason) { ai.error = `没认出简历结构：${parsed.reason}。请让 AI 保留「## 分区」「### 经历」「- **小标题**：内容」的格式再试。`; return; }
    ai.props = proposeChanges(R(), parsed.resume);
  }
  ai.props.forEach((p) => { if (ai.checked.has(p.key)) p.checked = ai.checked.get(p.key); });
}

function renderAiReview() {
  const ai = state.ai;
  const box = $('aiReview');
  const btn = $('aiApplyBtn');
  if (ai.error) { box.innerHTML = `<p class="hint warn-text">${esc(ai.error)}</p>`; btn.disabled = true; $('aiSummary').textContent = ''; return; }
  if (!$('aiReply').value.trim()) { box.innerHTML = ''; btn.disabled = true; $('aiSummary').textContent = ''; return; }
  const notes = ai.props.notes && ai.props.notes.length ? `<div class="note-auto"><b>没对上的 ${ai.props.notes.length} 处</b>（保持原样）：${ai.props.notes.slice(0, 8).map((t) => `<div>${esc(t)}</div>`).join('')}${ai.props.notes.length > 8 ? `<div>……还有 ${ai.props.notes.length - 8} 处</div>` : ''}</div>` : '';
  if (!ai.props.length) { box.innerHTML = `${notes}<div class="empty">AI 的回复和现在的内容一样，或者没对上任何一条。</div>`; btn.disabled = true; $('aiSummary').textContent = ''; return; }
  const risky = ai.props.filter((p) => p.warnings.some((w) => w.level !== 'info')).length;
  box.innerHTML = `<div class="row"><b>③ 逐条审阅</b><span class="muted">有风险的默认不勾选；新增的条目也默认不勾选</span><span class="grow"></span><button class="btn mini" data-ai="all">全选</button><button class="btn mini" data-ai="safe">只选没风险的</button><button class="btn mini" data-ai="none">全不选</button></div>
    ${notes}${ai.props.map((p) => {
      const tag = p.kind === 'add' ? ['新增', 'green'] : ['修改', 'amber'];
      const diff = p.kind === 'add' ? `<ins>${esc(p.after)}</ins>` : textDiff(p.before, p.after).map((x) => (x.t === 'eq' ? esc(x.v) : `<${x.t}>${esc(x.v)}</${x.t}>`)).join('');
      const danger = p.warnings.some((w) => w.level === 'danger');
      return `<label class="prop${danger ? ' danger' : ''}"><input type="checkbox" data-key="${attr(p.key)}" ${p.checked ? 'checked' : ''}>
        <div class="prop-main"><div class="diff-where"><span class="pill tone-${tag[1]}">${tag[0]}</span>${esc(p.where)}</div><div class="diff-body">${diff}</div>
        ${p.warnings.length ? `<div class="chips" style="margin:4px 0 0">${p.warnings.map((w) => `<span class="pill tone-${WARN_TONE[w.level]}">${esc(w.msg)}</span>`).join('')}</div>` : ''}</div></label>`;
    }).join('')}`;
  const n = ai.props.filter((p) => p.checked).length;
  $('aiSummary').textContent = `共 ${ai.props.length} 处建议，${risky} 处有风险；已勾选 ${n} 处`;
  btn.disabled = !n;
  btn.textContent = n ? `采用勾选的 ${n} 处（可撤销）` : '采用勾选的修改';
}

$('aiTask').addEventListener('change', () => { refreshAiPrompt(); });
$('aiTone').addEventListener('change', () => {
  if (!state.readonly) { R().target.tone = $('aiTone').value; changed(false); }
  refreshAiPrompt();
});
$('aiMemo').addEventListener('change', () => { refreshAiPrompt(); });

/* 可选直连 OpenAI / DeepSeek 兼容接口：用户显式触发，发上方已脱敏提示词，返回后仍走事实护栏逐条审阅 */
$('aiDlg').addEventListener('close', () => { if (apiAbort) { apiAbort.abort(); apiAbort = null; } });
$('apiAbortBtn').addEventListener('click', () => {
  if (apiAbort) { apiAbort.abort(); apiAbort = null; }
  $('apiAbortBtn').hidden = true;
  $('apiRunBtn').disabled = false;
  $('apiStatus').textContent = '已中止本次请求。';
});
$('apiRunBtn').addEventListener('click', async () => {
  const rawUrl = $('apiUrl').value.trim().replace(/\/+$/, '');
  const model = $('apiModel').value.trim();
  const key = $('apiKey').value.trim();
  const prompt = $('aiPrompt').value.trim();
  if (!rawUrl || !model || !key) { $('apiStatus').textContent = '请先填好接口地址、模型名和个人 API Key。'; return; }
  let urlObj;
  try { urlObj = new URL(rawUrl); } catch (e) { $('apiStatus').textContent = '接口地址格式不对（需要 https://... 或本机 http://127.0.0.1:...）。'; return; }
  const isLocal = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(urlObj.hostname);
  if (urlObj.protocol !== 'https:' && !(urlObj.protocol === 'http:' && isLocal)) {
    $('apiStatus').textContent = '为保护密钥安全，外部接口必须使用 https://（仅本机代理允许 http://）。';
    return;
  }
  state.prefs.api = { url: rawUrl, model };
  savePrefs();
  try { sessionStorage.setItem(API_KEY_SESSION, key); } catch (e) { /* 隐私模式忽略 */ }
  const endpoint = /\/chat\/completions$/i.test(rawUrl) ? rawUrl : `${rawUrl}/chat/completions`;
  if (apiAbort) apiAbort.abort();
  apiAbort = new AbortController();
  $('apiRunBtn').disabled = true;
  $('apiAbortBtn').hidden = false;
  $('apiStatus').textContent = `正在发送到 ${urlObj.host}（${model}）…`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.3 }),
      signal: apiAbort.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${errText ? `：${errText.slice(0, 120)}` : ''}`);
    }
    const data = await res.json();
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!content || !String(content).trim()) throw new Error('接口返回内容为空');
    $('aiReply').value = String(content).trim();
    computeAi();
    renderAiReview();
    const usage = data.usage && data.usage.total_tokens ? ` · 消耗 ${data.usage.total_tokens} tokens` : '';
    $('apiStatus').textContent = `已收到 ${urlObj.host} 的回复${usage}，请在下方逐条核对并勾选后采用。`;
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    $('apiStatus').textContent = `调用失败（${(err && err.message) || '网络或跨域被拦截'}）：若服务商不支持浏览器直连，可点上方「复制提示词」改用手工粘贴。`;
  } finally {
    apiAbort = null;
    $('apiRunBtn').disabled = false;
    $('apiAbortBtn').hidden = true;
  }
});
$('aiReply').addEventListener('input', () => {
  clearTimeout(aiTimer);
  aiTimer = setTimeout(() => { computeAi(); renderAiReview(); }, 200);
});
$('aiReview').addEventListener('change', (ev) => {
  const el = ev.target;
  if (!el.dataset || !el.dataset.key) return;
  state.ai.checked.set(el.dataset.key, el.checked);
  const p = state.ai.props.find((x) => x.key === el.dataset.key);
  if (p) p.checked = el.checked;
  renderAiReview();
});
$('aiReview').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-ai]');
  if (!b) return;
  ev.preventDefault();
  state.ai.props.forEach((p) => {
    p.checked = b.dataset.ai === 'all' || (b.dataset.ai === 'safe' && p.kind !== 'add' && p.warnings.every((w) => w.level === 'info'));
    state.ai.checked.set(p.key, p.checked);
  });
  renderAiReview();
});

function aiApply() {
  computeAi();
  const chosen = state.ai.props.filter((p) => p.checked);
  if (!chosen.length) { renderAiReview(); return; }
  // 只把还在防抖里的输入先记一步；采用后的那一步由 changed(true) 记。原来用 checkpoint 会多压一个空步，第二次撤销“没反应”
  flushHistory();
  const n = applyProposals(R(), chosen);
  changed(true);
  $('aiDlg').close();
  toast(`已采用 ${n} 处修改（可撤销）。建议再看一遍「体检」和一页占用`);
}

async function aiCopy() {
  if (await copyAndTell($('aiPrompt').value, '已复制提示词：粘贴给 AI，再把它的回复贴回第 ② 步', $('aiPrompt'))) $('aiReply').focus();
}

/* =================== 从文本导入 =================== */
let importTimer = 0;
function openImport() {
  $('importText').value = '';
  state.importPhoto = '';
  showImportPhoto();
  $('importFileInfo').textContent = '';
  renderImportPreview();
  $('importDlg').showModal();
  $('importText').focus();
}

function renderImportPreview() {
  const text = $('importText').value;
  const box = $('importPreview');
  state.importParsed = null;
  $('importBtn').disabled = true;
  if (!text.trim()) { box.innerHTML = ''; return; }
  const p = parseResumeText(cleanPasted(text), R().layout);
  if (p.reason) { box.innerHTML = `<p class="hint warn-text">${esc(p.reason)}。可以在每个分区前单独一行写上「教育经历」「项目经历」等标题。</p>`; return; }
  // Word 里用一串空格对齐的：说明 / 副标题里的大空格当分栏（换成“ · ”），要点里的多空格压成一个
  p.resume.sections.forEach((s) => {
    (s.lines || []).forEach((l) => { l.text = l.text.replace(/ {2,}/g, ' '); });
    (s.entries || []).forEach((e) => {
      e.note = e.note.replace(/\s{2,}/g, ' · ');
      e.subtitle = e.subtitle.replace(/\s{2,}/g, ' · ');
      e.bullets.forEach((b) => { b.text = b.text.replace(/ {2,}/g, ' '); b.label = b.label.replace(/ {2,}/g, ' '); });
    });
  });
  state.importParsed = p.resume;
  $('importBtn').disabled = false;
  const r = p.resume;
  const pf = r.profile;
  const noName = r.sections.reduce((n, s) => n + (s.kind === 'entries' ? s.entries.filter((e) => !e.org).length : 0), 0);
  box.innerHTML = `<div class="sub-title">识别结果：${p.stats.sections} 个分区 · ${p.stats.entries} 段经历 · ${p.stats.bullets} 条要点${p.stats.lines ? ` · ${p.stats.lines} 行` : ''}</div>
    <p class="hint" style="margin-top:0">${esc([pf.name && `姓名 ${pf.name}`, pf.phone && `电话 ${pf.phone}`, pf.email && `邮箱 ${pf.email}`, pf.city && `城市 ${pf.city}`].filter(Boolean).join(' · ') || '没有识别出姓名和联系方式，导入后在「基本信息」里补上')}</p>
    ${r.sections.map((s) => `<div class="imp-sec"><b>${esc(s.title)}</b>${s.kind === 'lines'
      ? `<span class="muted"> · ${s.lines.length} 行</span>${impPeek(s.lines.map((l) => `${l.label ? `${l.label}：` : ''}${l.text}`))}`
      : s.entries.map((e) => `<div class="imp-entry">${esc(e.org || '（没认出名称）')}${e.role ? ` · ${esc(e.role)}` : ''}<span class="muted">${dateText(e) ? ` · ${esc(dateText(e))}` : ' · 没认出时间'}${e.bullets.length ? ` · ${e.bullets.length} 条要点` : ''}</span>${impPeek(e.bullets.length ? e.bullets.map((x) => `${x.label ? `${x.label}：` : ''}${plain(x.text)}`) : [e.note].filter(Boolean))}</div>`).join('')}</div>`).join('')}
    ${noName ? `<p class="hint warn-text">有 ${noName} 段经历没认出名称，导入后请补上。</p>` : ''}
    <p class="hint">识别不对的地方导入后都能改；原文不会丢，所有文字都会进对应的要点或说明里。</p>`;
}

$('importText').addEventListener('input', () => {
  clearTimeout(importTimer);
  importTimer = setTimeout(renderImportPreview, 200);
});

/** 预览里露两条，让人一眼看出“认得对不对”；多于两条给个省略号。 */
function impPeek(items) {
  if (!items.length) return '';
  const rows = items.slice(0, 2).map((t) => `<div class="imp-peek">↳ ${esc(trimTo(String(t), 44))}</div>`).join('');
  return rows + (items.length > 2 ? '<div class="imp-peek muted">↳ …</div>' : '');
}

async function importApply() {
  const r = state.importParsed;
  if (!r) return;
  const name = await askText('新简历的名字', `${r.profile.name || '导入'}的简历`);
  if (!name) return;
  $('importDlg').close();
  if ($('docsDlg').open) $('docsDlg').close();
  const doc = clone(r);
  // Word / PDF 里那张像证件照的图片：用作照片（对话框里取消勾选就不用；导入后在「基本信息」里随时能换）
  if (state.importPhoto && state.importPhotoOn !== false && !doc.profile.photo) doc.profile.photo = state.importPhoto;
  await addDoc(name, doc, true);
  toast('已导入为新的一份。建议先看「体检」，再补照片、图标和面试备注');
}

/* =================== 直接打开 Word 简历（.docx） ===================
 * .docx 是一个 zip：正文在 word/document.xml，图片在 word/media/。浏览器自带解压（DecompressionStream）和 XML 解析，
 * 单文件、离线也能读。读出来的文字放进上面的文本框（看得见、能改），再走同一套识别。
 * 版式里的文本框（WPS / Word 模板常把日期放在文本框里）：短的接到所在那一行末尾；mc:Fallback 是兼容副本，跳过免得重复。
 * .doc（老格式）读不了：提示另存为 .docx，或打开后全选复制粘贴。PDF 的读法在 pdf.js。 */
function zipIndex(buf) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i -= 1) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('这不是 .docx 文件（老的 .doc 请在 Word / WPS 里另存为 .docx）');
  const u8 = new Uint8Array(buf);
  const out = new Map();
  let p = dv.getUint32(eocd + 16, true);
  for (let k = dv.getUint16(eocd + 10, true); k > 0 && dv.getUint32(p, true) === 0x02014b50; k -= 1) {
    const nlen = dv.getUint16(p + 28, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    out.set(name, { method: dv.getUint16(p + 10, true), size: dv.getUint32(p + 20, true), off: dv.getUint32(p + 42, true) });
    p += 46 + nlen + dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
  }
  return out;
}
async function zipRead(buf, ent) {
  const dv = new DataView(buf);
  const start = ent.off + 30 + dv.getUint16(ent.off + 26, true) + dv.getUint16(ent.off + 28, true);
  const data = new Uint8Array(buf, start, ent.size);
  if (ent.method === 0) return data;
  if (ent.method !== 8 || typeof DecompressionStream !== 'function') throw new Error('这个浏览器解不开这个 Word 文件：请打开后全选复制，粘贴到上面');
  return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
function docxText(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const body = [...doc.getElementsByTagName('*')].find((n) => n.localName === 'body');
  if (!body) throw new Error('读不出 Word 正文');
  const lines = [];
  const kids = (n, name) => [...n.childNodes].filter((c) => c.nodeType === 1 && (!name || c.localName === name));
  // 一段里的文字：文本框、兼容副本、删除修订、域代码不算进这一行
  const runText = (n) => {
    let s = '';
    kids(n).forEach((c) => {
      const ln = c.localName;
      if (ln === 't') s += c.textContent;
      else if (ln === 'tab') s += '\t';
      else if (ln === 'br' || ln === 'cr') s += '\n';
      else if (ln === 'noBreakHyphen') s += '-';
      else if (!['txbxContent', 'Fallback', 'del', 'instrText', 'pPr', 'rPr'].includes(ln)) s += runText(c);
    });
    return s;
  };
  const boxes = (n, out) => {
    kids(n).forEach((c) => {
      if (c.localName === 'Fallback') return;
      if (c.localName === 'txbxContent') { kids(c, 'p').forEach((p) => { const t = runText(p).trim(); if (t) out.push(t); }); return; }
      boxes(c, out);
    });
    return out;
  };
  const para = (p) => {
    const list = [...p.getElementsByTagName('*')].some((x) => x.localName === 'numPr');
    const main = runText(p).split('\n').map((x) => x.trim()).filter(Boolean);
    const inBox = boxes(p, []);
    const short = inBox.length && inBox.every((t) => Array.from(t).length <= 30);
    if (short && main.length) main[main.length - 1] += `  ${inBox.join('  ')}`;
    main.forEach((t, i) => lines.push(i === 0 && list && !BULLET_MARK.test(t) ? `• ${t}` : t));
    if (!short || !main.length) inBox.forEach((t) => lines.push(t));
  };
  const block = (n) => kids(n).forEach((c) => {
    if (c.localName === 'p') para(c);
    else if (c.localName === 'tbl') {
      kids(c, 'tr').forEach((tr) => {
        const cells = kids(tr, 'tc').map((tc) => { const keep = lines.length; block(tc); return lines.splice(keep); });
        // 一行里各格都只有一行字（“公司 | 岗位 | 时间”）：并成一行；有格子里是多条要点：按格子顺序摊开
        if (cells.every((c2) => c2.length <= 1)) { const row = cells.map((c2) => c2[0] || '').filter(Boolean).join('\t'); if (row) lines.push(row); }
        else cells.forEach((c2) => lines.push(...c2));
      });
    } else if (c.localName === 'sdt') { const sc = kids(c, 'sdtContent')[0]; if (sc) block(sc); }
    else if (c.localName === 'customXml' || c.localName === 'smartTag') block(c);
  });
  block(body);
  return lines.join('\n');
}
/** Word 里像证件照的那张图（竖的、不太小）：读成照片。没有就返回 ''。 */
async function docxPhoto(buf, idx) {
  for (const [name, ent] of idx) {
    if (!/^word\/media\/.+\.(jpe?g|png)$/i.test(name) || ent.size < 8000) continue;
    const bytes = await zipRead(buf, ent);
    const blob = new Blob([bytes], { type: /png$/i.test(name) ? 'image/png' : 'image/jpeg' });
    const dim = await new Promise((ok) => { const img = new Image(); img.onload = () => ok([img.width, img.height]); img.onerror = () => ok([0, 0]); img.src = URL.createObjectURL(blob); });
    if (dim[1] > dim[0] * 1.1 && dim[1] < dim[0] * 1.8 && dim[0] >= 80) return readImage(blob, 480, 620, 'image/jpeg');
  }
  return '';
}
/** PDF 里取出的照片 → data URL：JPEG 直接用；未压缩的像素画到 canvas 上再转。 */
async function pdfPhotoUrl(p) {
  if (!p) return '';
  let blob;
  if (p.mime) blob = new Blob([p.bytes], { type: p.mime });
  else {
    const c = document.createElement('canvas');
    c.width = p.width;
    c.height = p.height;
    const g = c.getContext('2d');
    const img = g.createImageData(p.width, p.height);
    const d = p.data;
    for (let i = 0, j = 0; i < p.width * p.height; i += 1, j += p.comps) {
      let rgb;
      if (p.comps === 1) rgb = [d[j], d[j], d[j]];
      else if (p.comps === 3) rgb = [d[j], d[j + 1], d[j + 2]];
      else { const k = 1 - d[j + 3] / 255; rgb = [255 * (1 - d[j] / 255) * k, 255 * (1 - d[j + 1] / 255) * k, 255 * (1 - d[j + 2] / 255) * k]; }
      img.data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) return '';
  }
  return readImage(blob, 480, 620, 'image/jpeg');
}

/** 文件里带的证件照：在对话框里露个小图，默认用上；认错了（比如是校徽）取消勾选就不用。 */
function showImportPhoto() {
  const box = $('importPhotoBox');
  state.importPhotoOn = true;
  box.hidden = !state.importPhoto;
  box.innerHTML = state.importPhoto ? `<img src="${state.importPhoto}" alt="文件里的照片"><label class="chk"><input type="checkbox" id="importPhotoOn" checked>用这张作证件照</label><span class="hint" style="margin:0">认错了（比如是校徽）就取消勾选；导入后也能在「基本信息」里换</span>` : '';
  const on = $('importPhotoOn');
  if (on) on.addEventListener('change', () => { state.importPhotoOn = on.checked; });
}

const IMPORT_EXT = /^(docx|pdf|txt|md|markdown|doc)$/i;
async function importFile(file) {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
  state.importPhoto = '';
  showImportPhoto();
  $('importFileInfo').textContent = `正在读「${file.name}」…`;
  try {
    let text;
    let note = '';
    if (/^docx$/i.test(ext)) {
      const buf = await file.arrayBuffer();
      const idx = zipIndex(buf);
      const ent = idx.get('word/document.xml');
      if (!ent) throw new Error('这个 .docx 里没有正文');
      text = docxText(new TextDecoder().decode(await zipRead(buf, ent)));
      state.importPhoto = await docxPhoto(buf, idx).catch(() => '');
    } else if (/^pdf$/i.test(ext)) {
      if (typeof DecompressionStream !== 'function') throw new Error('这个浏览器解不开 PDF：请用新版 Edge / Chrome 打开工作台，或打开 PDF 后全选复制，粘贴到上面');
      const res = await pdfRead(new Uint8Array(await file.arrayBuffer()));
      text = res.text;
      note = `（${res.pages} 页）`;
      state.importPhoto = res.photo ? await pdfPhotoUrl(await pdfPhoto(res.doc, res.photo)).catch(() => '') : '';
    } else if (/^(txt|md|markdown)$/i.test(ext)) text = await file.text();
    else if (/^doc$/i.test(ext)) throw new Error('老的 .doc 读不了：在 Word / WPS 里「另存为」.docx 再选它，或者打开后全选复制粘贴到上面');
    else throw new Error('只认 .docx、.pdf、.txt、.md；别的格式请打开后全选复制，粘贴到上面');
    if (!text.trim()) throw new Error('这个文件里没读到文字（可能整页是图片）：请打开后全选复制，粘贴到上面');
    $('importText').value = text;
    $('importFileInfo').textContent = `已读出「${file.name}」${note}${text.split('\n').length} 行文字${state.importPhoto ? '和一张证件照' : ''}。下面是识别结果，不对的地方可以直接在上面改。`;
    showImportPhoto();
    renderImportPreview();
  } catch (e) {
    // 自己写的提示都是中文、带着怎么办；意料之外的错误（文件坏了之类）也给一句能照做的话
    const msg = String((e && e.message) || e);
    $('importFileInfo').textContent = /[\u4e00-\u9fa5]/.test(msg) ? msg : `读「${file.name}」时出错（${msg}）：文件可能不完整。请打开它全选复制，粘贴到上面`;
  }
}
$('importFileBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) importFile(f); });

/* =================== 投递前检查 PDF ===================
 * 准备投出去的那份 PDF，用招聘方的眼光过一遍：网申系统能不能读出文字（Microsoft Print to PDF 打出来的读不出）、
 * 联系方式认不认得出 / 是不是脱敏版 / 和工作台里的一致吗、页数纸张大小文件名、主页链接能不能点，
 * 以及它是不是工作台里最新的那一版（逐条对比：少了、多了、改过哪几条）。只在本机检查。 */
function openPdfCheck(file) {
  if (!$('pdfCheckDlg').open) { closeAllDialogs(); $('pdfCheckDlg').showModal(); }
  if (file) { runPdfCheck(file); return; }
  $('pdfCheckOut').innerHTML = '';
  $('pdfCheckInfo').textContent = '也可以把 PDF 直接拖进这个窗口';
  $('pdfCheckRecord').hidden = true;
}

/** PDF 读出来的内容和工作台里每一份比：逐条对上、改过（相似）、少了、多了。按对得上的程度排序。 */
function pdfCompare(parsed) {
  const norm = (t) => plain(t || '').replace(/[\s*`]/g, '').replace(/[，,。.；;：:、（）()“”"'‘’]/g, '');
  const items = (r) => r.sections.flatMap((s) => (s.kind === 'lines'
    ? s.lines.filter(shownItem).map((l) => ({ t: norm(`${l.label}${l.text}`), show: `${l.label ? `${l.label}：` : ''}${plain(l.text)}` }))
    : s.entries.filter((e) => !e.hidden).flatMap((e) => e.bullets.filter(shownItem).map((b) => ({ t: norm(`${b.label}${b.text}`), show: `${b.label ? `${b.label}：` : ''}${plain(b.text)}` })))))
    .filter((x) => x.t);
  const grams = (t) => { const g = new Set(); for (let i = 0; i < t.length - 1; i += 1) g.add(t.slice(i, i + 2)); return g; };
  const dice = (a, b) => { const A = grams(a); const B = grams(b); let n = 0; A.forEach((g) => { if (B.has(g)) n += 1; }); return (2 * n) / ((A.size + B.size) || 1); };
  const pdf = items(parsed);
  return lib().docs.map((d) => {
    const used = new Set();
    let same = 0;
    const changed = [];
    const missing = [];
    items(d.resume).forEach((m) => {
      const k = pdf.findIndex((p, i) => !used.has(i) && p.t === m.t);
      if (k >= 0) { used.add(k); same += 1; return; }
      let best = -1;
      let bs = 0;
      pdf.forEach((p, i) => { if (!used.has(i)) { const v = dice(m.t, p.t); if (v > bs) { bs = v; best = i; } } });
      if (best >= 0 && bs >= 0.6) { used.add(best); changed.push({ now: m.show, pdf: pdf[best].show }); } else missing.push(m.show);
    });
    const extra = pdf.filter((_, i) => !used.has(i)).map((p) => p.show);
    return { doc: d, same, changed, missing, extra, score: same + changed.length * 0.5 - (missing.length + extra.length) * 0.2 };
  }).sort((a, b) => b.score - a.score || (b.doc.id === lib().activeId) - (a.doc.id === lib().activeId));
}

/** 两段文字不一样的那一截，前后各带几个字：“…提升至 26686 req/s…” vs “…提升至 27000 req/s…”。 */
function diffSnippet(a, b) {
  const x = Array.from(a);
  const y = Array.from(b);
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p += 1;
  let s = 0;
  while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s += 1;
  const cut = (arr) => { const from = Math.max(0, p - 10); const to = Math.min(arr.length, Math.max(arr.length - s + 8, p + 12)); return `${from ? '…' : ''}${arr.slice(from, to).join('')}${to < arr.length ? '…' : ''}`; };
  return [cut(x), cut(y)];
}

const PC_MARK = { ok: '✓', warn: '!', bad: '✗', info: 'i' };
async function runPdfCheck(file) {
  const out = $('pdfCheckOut');
  $('pdfCheckRecord').hidden = true;
  $('pdfCheckInfo').textContent = `正在检查「${file.name}」…`;
  out.innerHTML = '';
  const items = [];
  const put = (lv, title, text, list) => items.push({ lv, title, text, list });
  let rep;
  try {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error(`「${file.name}」不是 PDF：投递一般用 PDF，Word 在不同电脑上排版会乱`);
    if (typeof DecompressionStream !== 'function') throw new Error('这个浏览器解不开 PDF：请用新版 Edge / Chrome 打开工作台');
    rep = await pdfInspect(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    $('pdfCheckInfo').textContent = '';
    out.innerHTML = `<div class="pc-verdict bad">检查不了</div><p class="hint">${esc(/[\u4e00-\u9fa5]/.test(e.message) ? e.message : `读「${file.name}」时出错（${e.message}），文件可能不完整`)}</p>`;
    return;
  }
  const mb = rep.size / 1048576;
  const tool = rep.info.producer || rep.info.creator;
  $('pdfCheckInfo').textContent = `「${file.name}」· ${rep.pages || '?'} 页 · ${mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(rep.size / 1024))} KB`}${tool ? ` · 生成方式：${/Skia/i.test(tool) ? '浏览器「另存为 PDF」' : tool}` : ''}`;
  // ① 文字层：网申系统解析、HR 搜索复制都靠它
  if (rep.kind === 'text') put('ok', '招聘系统能读出文字', `读出 ${rep.lines} 行：网申系统能自动识别填表，HR 能搜索、复制你的电话和项目名`);
  else put('bad', '招聘系统读不出文字', rep.why);
  let parsed = null;
  if (rep.kind === 'text') {
    parsed = parseResumeText(cleanPasted(rep.text), R().layout).resume;
    const pf = parsed ? parsed.profile : { name: '', phone: '', email: '' };
    const masked = /1\d{2}\*{3,4}\d{4}|[\w.+-]*\*{2,}[\w.+-]*@/.test(rep.text);
    const miss = [!pf.name && '姓名', !pf.phone && '电话', !pf.email && '邮箱'].filter(Boolean);
    if (masked) put('bad', '这是脱敏版', '电话 / 邮箱打了码：HR 联系不上你。关掉「脱敏」再导出一份');
    else if (miss.length) put('bad', `读不出${miss.join('、')}`, '招聘系统按文字识别联系方式：确认这几项写在简历上、是文字不是图片');
    else put('ok', '姓名、电话、邮箱都认得出', `${pf.name} · ${pf.phone} · ${pf.email}`);
  }
  // ② 页数、纸张、大小
  if (rep.pages === 1) put('ok', '一页', '');
  else if (rep.pages === 2) put('warn', `有 ${rep.pages} 页`, '校招简历一般压在一页：工作台「自动一页」会挑字号、间距和页边距；第二页只多出一小截最吃亏');
  else if (rep.pages > 2) put('warn', `有 ${rep.pages} 页`, '校招简历一般一页，最多两页');
  const notA4 = rep.boxes.find(([w, h]) => Math.abs(w - 595.3) > 4 || Math.abs(h - 841.9) > 4);
  if (notA4) put('warn', '纸张不是 A4', `${Math.round((notA4[0] / 72) * 25.4)} × ${Math.round((notA4[1] / 72) * 25.4)} mm：打印窗口里纸张选 A4（Letter 打出来会裁边或留白）`);
  else if (rep.boxes.length) put('ok', '纸张 A4', '');
  if (mb > 5) put('bad', `文件 ${mb.toFixed(1)} MB，太大`, '不少网申系统限 2–5 MB：照片换成小一点的（几百 KB 以内）、用浏览器「另存为 PDF」重新导出');
  else if (mb > 2) put('warn', `文件 ${mb.toFixed(1)} MB`, '有的网申系统限 2 MB：传不上去时，把照片换成小一点的再导出');
  else put('ok', '大小合适', `${Math.max(1, Math.round(rep.size / 1024))} KB`);
  // ③ 对的是哪一份、是不是最新版
  let match = null;
  if (parsed) {
    match = pdfCompare(parsed)[0];
    const d = match && match.doc;
    const diff = match ? match.changed.length + match.missing.length + match.extra.length : 0;
    if (!match || match.same + match.changed.length === 0) put('warn', '工作台里没有对得上的简历', '这份 PDF 不是从工作台导出的，或内容已经大改：确认投的是哪一版');
    else {
      const cur = d.id === lib().activeId;
      const name = cur ? `当前这份「${d.name}」` : `「${d.name}」（不是现在打开的这份）`;
      if (!diff) put('ok', '是工作台里最新的版本', `和${name}逐条一致`);
      else {
        const list = [...match.changed.slice(0, 3).map((x) => { const [was, now] = diffSnippet(x.pdf, x.now); return `改过：PDF 里是「${was}」，现在是「${now}」`; }),
          ...match.missing.slice(0, 2).map((x) => `PDF 里没有：「${trimText(x, 40)}」`), ...match.extra.slice(0, 2).map((x) => `只在 PDF 里：「${trimText(x, 40)}」`)];
        put('warn', '可能是旧版本', `和${name}比：${[match.changed.length && `${match.changed.length} 条改过`, match.missing.length && `少了 ${match.missing.length} 条`, match.extra.length && `多了 ${match.extra.length} 条`].filter(Boolean).join('、')}。确认要投的是哪一版，必要时重新导出`, list);
      }
      const np = (v) => String(v || '').replace(/\D/g, '').replace(/^86(?=1\d{10}$)/, '');
      const pf = parsed.profile;
      if (pf.phone && np(pf.phone) !== np(d.resume.profile.phone)) put('bad', '电话和工作台里不一样', `PDF 里是 ${pf.phone}，工作台里是 ${d.resume.profile.phone}`);
      if (pf.email && d.resume.profile.email && pf.email.toLowerCase() !== d.resume.profile.email.trim().toLowerCase()) put('bad', '邮箱和工作台里不一样', `PDF 里是 ${pf.email}，工作台里是 ${d.resume.profile.email}`);
    }
  }
  // ④' PDF 标题：在浏览器里打开 PDF，标签页显示的是标题，不是文件名
  const title = rep.info.title.trim();
  if (title && rep.kind === 'text') {
    const nm = (parsed && parsed.profile.name) || (match && match.doc.resume.profile.name) || '';
    const dirText = identityDirection((parsed && parsed.profile.identity) || '');
    const gap = roleGap(title, dirText);
    if (/简历工作台|untitled|未命名|^(resume|cv)$/i.test(title) || (nm && !title.includes(nm))) put('warn', 'PDF 标题看不出是谁的', `标题是「${title}」：HR 在浏览器里打开时，标签页上显示的是它，不是文件名。在工作台里导出（打印时标题就是导出文件名），不要从别的网页打印`);
    else if (gap.length) put('warn', 'PDF 标题和简历上的求职方向对不上', `标题是「${title}」，里面的「${gap[0]}」和简历上写的求职方向「${dirText}」不一样——HR 在浏览器里打开时，标签页上显示的就是这个标题，像是给别的岗位准备的。在工作台「JD 匹配」里把投递岗位 / 导出文件名改成和求职方向一致，再导出`);
    else put('ok', 'PDF 标题和求职方向一致', title);
  }
  // ④ 文件名、主页链接
  const who = (match && match.doc.resume.profile.name) || R().profile.name;
  const want = `${match ? exportFileName(match.doc.resume) : fileBase()}.pdf`;
  const base = file.name.replace(/\.pdf$/i, '');
  if (!who || !base.includes(who) || /简历工作台|untitled|未命名|^(resume|cv)$/i.test(base)) put('warn', '文件名看不出是谁的', `「${file.name}」：HR 一次下载几十份，看不出是谁的就容易漏。改成「${want}」`);
  else put('ok', '文件名带着姓名', file.name);
  const home = (match ? match.doc.resume : R()).profile.homepage;
  if (home && rep.kind === 'text') {
    if (rep.uris.length) put('ok', '主页链接能点', rep.uris.slice(0, 2).join('、'));
    else put('warn', '主页链接点不了', '这份 PDF 里的链接点不开，HR 想看得手动敲网址：用浏览器「另存为 PDF」导出会保留链接');
  }
  const bad = items.filter((x) => x.lv === 'bad').length;
  const warn = items.filter((x) => x.lv === 'warn').length;
  const verdict = bad ? `<div class="pc-verdict bad">先别投：${bad} 处必须改</div>` : warn ? `<div class="pc-verdict warn">可以投，有 ${warn} 处建议看一眼</div>` : '<div class="pc-verdict ok">可以投 ✓</div>';
  out.innerHTML = verdict + items.map((x) => `<div class="pc-item pc-${x.lv}"><span class="pc-mark">${PC_MARK[x.lv]}</span><div><b>${esc(x.title)}</b>${x.text ? `<div class="pc-text">${esc(x.text)}</div>` : ''}${x.list ? `<ul class="pc-list">${x.list.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}</div></div>`).join('');
  if (!bad) {
    // 检查过一份能读出文字的 PDF：说明打印机选对了，以后导出就不用每次先提醒
    if (!state.prefs.pdfOk) { state.prefs.pdfOk = 1; savePrefs(); }
    $('pdfCheckRecord').hidden = !!state.mask;
    $('pdfCheckRecord').dataset.doc = match ? match.doc.id : '';
  }
}
$('pdfCheckBtn').addEventListener('click', () => $('pdfCheckFile').click());
$('pdfCheckFile').addEventListener('change', (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) runPdfCheck(f); });
$('pdfCheckRecord').addEventListener('click', async () => {
  const id = $('pdfCheckRecord').dataset.doc;
  $('pdfCheckDlg').close();
  if (id && id !== lib().activeId && lib().docs.some((d) => d.id === id)) await switchDoc(id);
  recordApp();
});

/* =================== 把文件拖进来 ===================
 * 浏览器默认会直接打开拖进来的文件、离开工作台。这里接住：
 * 旧简历（Word / PDF / 文本）→ 打开导入对话框读它；图片 → 换成当前这份的证件照（可撤销）；JSON → 作为新的一份打开。 */
function dropKind(file) {
  const ext = (file.name.match(/\.([a-z0-9]+)$/i) || [])[1] || '';
  if (IMPORT_EXT.test(ext)) return 'resume';
  if (/^image\/(png|jpe?g|webp|gif|bmp)$/i.test(file.type) || /^(png|jpe?g|webp|gif|bmp)$/i.test(ext)) return 'photo';
  if (/^json$/i.test(ext)) return 'json';
  return '';
}
const hasFiles = (ev) => !!ev.dataTransfer && [...(ev.dataTransfer.types || [])].includes('Files');
/** 外层页面和预览 iframe 各绑一份（iframe 里的拖放事件不会冒泡到外层，不接住的话文件会在预览框里打开）。 */
function bindFileDrop(target) {
  let depth = 0;
  target.addEventListener('dragenter', (ev) => { if (!hasFiles(ev)) return; depth += 1; document.body.classList.add('file-over'); });
  target.addEventListener('dragleave', (ev) => { if (!hasFiles(ev)) return; depth = Math.max(0, depth - 1); if (!depth) document.body.classList.remove('file-over'); });
  target.addEventListener('dragover', (ev) => { if (!hasFiles(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
  target.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    depth = 0;
    document.body.classList.remove('file-over');
    if (ev.dataTransfer.files[0]) dropFile(ev.dataTransfer.files[0]);
  });
}
bindFileDrop(window);
async function dropFile(file) {
  const kind = dropKind(file);
  if (kind === 'resume') {
    // PDF 可能是要导入的旧简历，也可能是准备投出去、想先检查的那份：开着哪个窗口就交给哪个，都没开就问一句
    if (/\.pdf$/i.test(file.name) && !$('importDlg').open) {
      const pick = $('pdfCheckDlg').open ? 'check' : await askChoice('这份 PDF 要做什么？', `「${file.name}」`, [['check', '投递前检查', 'primary'], ['import', '导入为新的一份'], ['cancel', '取消']]);
      if (pick === 'check') { openPdfCheck(file); return; }
      if (pick !== 'import') return;
    }
    if (!$('importDlg').open) { closeAllDialogs(); openImport(); }
    importFile(file);
  } else if (kind === 'photo') {
    if (refuseReadonly()) return;
    try {
      R().profile.photo = await readImage(file, 480, 620, 'image/jpeg');
      changed(true);
      toast('已换成这张证件照（Ctrl+Z 可撤销）；大小和位置在右边预览里直接拖');
    } catch (e) { toast(e.message); }
  } else if (kind === 'json') {
    closeAllDialogs();
    await openAs('open', await file.text(), file.name, null);
  } else toast(`认不出「${file.name}」：拖进来的可以是旧简历（Word / PDF / 文本）、证件照图片，或本工具的 JSON`);
}
function closeAllDialogs() { document.querySelectorAll('dialog[open]').forEach((d) => d.close()); }

/* =================== 多窗口保护 =================== */
function showConflict() {
  if (state.newerData) {
    showBanner('本机数据是更新版本的简历工作台保存的。这个旧文件只读打开、不保存，免得把新版本的内容弄丢：请改用最新的简历工作台文件（下载的备份里夹着原始数据）。');
    return;
  }
  if (state.holdRaw) {
    showBanner('本机数据有一部分认不出，而且浏览器空间不够把原文另存一份。为了不覆盖原来的数据，这个窗口不保存修改：请先点「立即下载全部备份」把原始数据存下来，再用最新版工作台打开。');
    return;
  }
  showBanner('简历工作台在另一个窗口里保存了修改。为了不互相覆盖，这个窗口已停止保存：可以先下载备份，再载入最新内容。');
  $('reloadBtn').hidden = false;
}

window.addEventListener('storage', (ev) => {
  if (ev.key !== LIB_KEY || state.readonly) return;
  state.readonly = true;
  state.readonlyDirty = !!state.unsaved || readonlyChanged(); // 还在 300ms 防抖里没存的修改：也算“这个窗口有没存下的东西”
  clearTimeout(saveTimer);
  setSaveState();
  showConflict();
});

try {
  const channel = new BroadcastChannel('resume-studio');
  channel.onmessage = (ev) => {
    if (ev.data === 'hello') channel.postMessage('here');
    if (ev.data === 'hello' || ev.data === 'here') toast('简历工作台已在另一个窗口打开。两边同时编辑会互相覆盖，建议只留一个窗口');
  };
  channel.postMessage('hello');
} catch (e) { /* 不支持就只靠 storage 事件 */ }
