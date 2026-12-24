/* ui-files.js — 多版本简历库、跨版本经历导入、单文件同步、本地读写句柄与 PDF 导出前防错门禁。依赖 app.js / ui-assistant.js。 */

/* =================== 多份简历 =================== */
/** 若当前在 Markdown 模式且有未应用草稿，在切文档/保存/导出前自动安全同步，避免丢稿或导出旧版。 */
async function ensureMdSynced(askUser) {
  if (state.editorMode !== 'md' || state.mdDraft == null) return true;
  if (state.mdDraft.trim() === resumeMarkdown(R()).trim()) return true;
  if (askUser) {
    const ok = await askConfirm('Markdown 草稿有未同步的改动，要先同步到当前简历再继续吗？（选取消将放弃未同步草稿）', '同步并继续');
    if (!ok) { state.mdDraft = null; return true; }
  }
  return !!applyMarkdownEditor();
}

async function switchDoc(id) {
  if (id === state.library.activeId && activeDoc()) return;
  if (activeDoc()) {
    if (!(await ensureMdSynced(true))) return;
    persist();
    await flushFile();
  }
  state.library.activeId = id;
  state.openEntries = new Set();
  state.openMemos = new Set();
  state.mdDraft = null;
  state.checkedIssues = new Set();
  state.applyCopied = new Set();
  state.freeSelected.clear();
  state.freeOrigLoc = '';
  state.fileHandle = await recallHandle(id, false);
  state.fileDirty = false;
  resetHistory();
  renderAll();
  persist();
  ensureBaseline(id);
}

async function forkResumeForJd() {
  if (refuseReadonly()) return;
  const r = R();
  const baseName = [r.target.company, r.target.role].filter(Boolean).join('-') || `${activeDoc().name}-JD定制`;
  const name = await askText('基于当前 JD 派生专属简历版本（原主简历保持不动）', baseName);
  if (!name) return;
  const copy = clone(r);
  const focus = jdFocus(copy, copy.target.jd);
  let moved = 0;
  if (focus.length) {
    copy.sections.forEach((sec) => {
      if (sec.kind !== 'entries') return;
      sec.entries.forEach((e) => {
        const rows = e.bullets.map((b, k) => ({ b, k, n: /简介/.test(b.label) ? 99 : jdHits(b, focus).length }));
        const sorted = rows.slice().sort((x, y) => y.n - x.n || x.k - y.k);
        if (sorted.some((x, i) => x.k !== i)) { e.bullets = sorted.map((x) => x.b); moved += 1; }
      });
    });
  }
  await addDoc(name, copy, true);
  toast(`已派生专属版本「${activeDoc().name}」${moved ? `，并按 JD 重排了 ${moved} 段经历的要点顺序` : ''}（原版本未改动）`);
}

function openEntryImport(targetPath) {
  if (refuseReadonly()) return;
  state.entryImportTarget = targetPath;
  const others = lib().docs.filter((d) => d.id !== lib().activeId);
  const rows = [];
  others.forEach((d) => {
    (d.resume.sections || []).forEach((s, si) => {
      if (s.kind !== 'entries') return;
      (s.entries || []).forEach((e, ei) => {
        rows.push({ docId: d.id, docName: d.name, secTitle: s.title, si, ei, e });
      });
    });
  });
  $('entryImportBody').innerHTML = rows.length
    ? `<p class="hint" style="margin-top:0">选择任意一段其他简历里的经历导入当前分区（完整保留要点与面试备注，导入后可 Ctrl+Z 撤销）：</p>`
      + rows.map((x, idx) => `<div class="entry-pick-row"><div class="grow"><b>${esc(x.e.org || '未命名')}${x.e.role ? ` · ${esc(x.e.role)}` : ''}</b> <span class="tag">${esc(x.docName)} · ${esc(x.secTitle)}</span><small>${esc(dateText(x.e) || '无日期')} · ${x.e.bullets.length} 条要点${x.e.bullets.some((b) => b.memo.trim()) || x.e.memo.trim() ? ' · 含面试备注' : ''}</small></div><button class="btn mini primary" type="button" data-pick-entry="${idx}">导入此段</button></div>`).join('')
    : '<div class="empty">其他简历里还没有可导入的经历段落。</div>';
  state._importEntries = rows;
  $('entryImportDlg').showModal();
}
$('entryImportBody').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-pick-entry]');
  if (!b || refuseReadonly()) return;
  const item = (state._importEntries || [])[Number(b.dataset.pickEntry)];
  if (!item || !state.entryImportTarget) return;
  const copy = clone(item.e);
  copy.id = uid('e');
  copy.hidden = false;
  copy.bullets = (copy.bullets || []).map((x) => Object.assign({}, x, { id: uid('b') }));
  const arr = getPath(R(), state.entryImportTarget);
  if (!Array.isArray(arr)) return;
  arr.push(copy);
  state.openEntries.add(copy.id);
  $('entryImportDlg').close();
  changed(true);
  toast(`已从「${item.docName}」导入「${copy.org || '该段经历'}」（可撤销）`, { label: '撤销', run: () => commands.undo() });
});

function renderDocs() {
  const q = str(state.docsQuery).trim().toLowerCase();
  const mode = state.docsView === 'matrix' ? 'matrix' : 'list';
  if ($('docsViewSeg')) $('docsViewSeg').querySelectorAll('[data-docs-view]').forEach((b) => b.classList.toggle('on', b.dataset.docsView === mode));
  if ($('docsSearch') && document.activeElement !== $('docsSearch')) $('docsSearch').value = state.docsQuery || '';
  if (mode === 'matrix') {
    const mx = buildVersionMatrix(state.library);
    const rows = q ? mx.rows.filter((r) => `${r.org} ${r.role} ${r.secTitle}`.toLowerCase().includes(q)) : mx.rows;
    state._docsMatrix = rows;
    if (!rows.length) {
      $('docsBody').innerHTML = '<div class="empty">没有匹配的经历条目。</div>';
      return;
    }
    const ths = mx.docs.map((d) => `<th class="${d.active ? 'mx-cur' : ''}" title="${attr(d.name)}">${esc(trimText(d.name, 12))}${d.active ? '<div style="font-size:10px;font-weight:500">当前</div>' : ''}</th>`).join('');
    const trs = rows.map((r, ri) => {
      const tds = r.cells.map((c) => {
        const lbl = c.status === 'shown' ? '✓ 显示' : c.status === 'hidden' ? '隐 隐藏' : '＋ 导入';
        const tip = c.status === 'shown' ? '点击在此版本中隐藏该经历' : c.status === 'hidden' ? '点击在此版本中重新显示' : '点击将该经历（含要点与备注）复制导入此版本';
        return `<td><button type="button" class="mx-cell ${c.status}" data-mx-row="${ri}" data-mx-doc="${attr(c.docId)}" title="${tip}">${lbl}</button></td>`;
      }).join('');
      return `<tr><td class="mx-exp"><b>${esc(r.org)}</b><small>${esc(r.secTitle)}${r.role ? ` · ${esc(r.role)}` : ''}${r.bulletsN ? ` · ${r.bulletsN} 条` : ''}</small></td>${tds}</tr>`;
    }).join('');
    $('docsBody').innerHTML = `<div class="mx-wrap"><table class="mx-tbl"><thead><tr><th class="mx-exp">经历（${rows.length} 段）</th>${ths}</tr></thead><tbody>${trs}</tbody></table></div><p class="hint">点击任意格即可在该版本中切换显隐，或把其他版本的经历一键导入；所有改动实时保存。</p>`;
    return;
  }
  const appsByDoc = new Map();
  (lib().apps || []).forEach((a) => { if (a.docId) appsByDoc.set(a.docId, (appsByDoc.get(a.docId) || 0) + 1); });
  const list = state.library.docs.filter((d) => {
    if (!q) return true;
    const t = d.resume && d.resume.target ? `${d.resume.target.company} ${d.resume.target.role}` : '';
    return `${d.name} ${t}`.toLowerCase().includes(q);
  });
  $('docsBody').innerHTML = list.length ? list.map((d) => {
    const res = d.resume || {};
    const t = res.target ? [res.target.company, res.target.role].filter(Boolean).join(' · ') : '';
    const appN = appsByDoc.get(d.id) || 0;
    const chars = resumeMetrics(res).totalChars;
    const entryN = (res.sections || []).reduce((n, s) => n + (s.kind === 'entries' ? s.entries.filter((e) => !e.hidden).length : 0), 0);
    const tplLbl = (TEMPLATES[res.layout && res.layout.template] || TEMPLATES.asu).label;
    const hLbl = (HEADER_STYLES[resolveHeaderStyle(res.layout)] || HEADER_STYLES.standard).label;
    return `<div class="doc-row">
    <div class="doc-info">
      <span class="doc-name">${esc(d.name)}${d.id === state.library.activeId ? ' <span class="tag">当前</span>' : ''}${t ? ` <span class="tag" title="目标公司 / 岗位">${esc(trimText(t, 18))}</span>` : ''}${appN ? ` <span class="tag">投递 ${appN}</span>` : ''}</span>
      <span class="doc-meta">${chars} 字 · ${entryN} 段经历 · ${esc(tplLbl)} · ${esc(hLbl)}</span>
    </div>
    <span class="doc-time">${fmtTime(d.updatedAt)}</span>
    <button class="btn mini" data-doc="open" data-id="${attr(d.id)}" ${d.id === state.library.activeId ? 'disabled' : ''}>打开</button>
    <button class="btn mini" data-doc="diff" data-id="${attr(d.id)}" ${d.id === state.library.activeId ? 'disabled' : ''} title="看这一份和当前这份打印出来有什么不同">对比</button>
    <button class="btn mini" data-doc="copy" data-id="${attr(d.id)}">复制</button>
    <button class="btn mini" data-doc="rename" data-id="${attr(d.id)}">改名</button>
    <button class="btn mini danger" data-doc="delete" data-id="${attr(d.id)}" ${state.library.docs.length < 2 ? 'disabled' : ''}>删除</button>
  </div>`;
  }).join('') : '<p class="hint">没有匹配的简历版本。</p>';
}
$('docsSearch').addEventListener('input', (ev) => { state.docsQuery = ev.target.value; renderDocs(); });
if ($('docsViewSeg')) {
  $('docsViewSeg').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-docs-view]');
    if (!b) return;
    state.docsView = b.dataset.docsView;
    renderDocs();
  });
}

function addDoc(name, resume, activate, keepId) {
  const doc = newDoc(uniqueName(state.library, name), resume);
  // 恢复删掉的简历时沿用原来的 id：投递记录靠它找到“投递时用的那一份”
  const keep = safeId(keepId);
  if (keep && !state.library.docs.some((d) => d.id === keep)) doc.id = keep;
  state.library.docs.push(doc);
  if (activate) return switchDoc(doc.id).then(() => doc);
  persist();
  return Promise.resolve(doc);
}

$('docsBody').addEventListener('click', async (ev) => {
  const mxBtn = ev.target.closest('[data-mx-row]');
  if (mxBtn) {
    if (refuseReadonly()) return;
    const row = (state._docsMatrix || [])[Number(mxBtn.dataset.mxRow)];
    const docId = mxBtn.dataset.mxDoc;
    if (!row || !docId) return;
    const res = toggleMatrixCell(state.library, row, docId);
    if (res.action === 'none') return;
    if (docId === state.library.activeId) changed(true);
    else persist();
    renderDocs();
    const msg = res.action === 'copied'
      ? `已将「${row.org}」导入「${res.docName}」（${res.secTitle}）`
      : res.action === 'hidden'
        ? `已在「${res.docName}」隐藏「${row.org}」`
        : `已在「${res.docName}」重新显示「${row.org}」`;
    toast(msg);
    return;
  }
  const b = ev.target.closest('[data-doc]');
  if (!b || b.disabled) return;
  const doc = state.library.docs.find((d) => d.id === b.dataset.id);
  if (!doc) return;
  const act = b.dataset.doc;
  if (act === 'open') { await switchDoc(doc.id); $('docsDlg').close(); toast(`已切换到「${doc.name}」`); return; }
  if (act === 'diff') { showDiff(doc.resume, R(), `「${doc.name}」`, `当前「${activeDoc().name}」`); return; }
  if (act === 'copy') {
    const name = await askText('新简历的名字（如：字节-后端版）', `${doc.name}（副本）`);
    if (!name) return;
    await addDoc(name, clone(doc.resume), true);
    toast('已复制并切换到新的一份');
  } else if (act === 'rename') {
    const name = await askText('改名为', doc.name);
    if (!name) return;
    doc.name = uniqueName({ docs: state.library.docs.filter((d) => d !== doc) }, name);
    persist();
    syncToolbar();
  } else if (act === 'delete') {
    if (!(await askConfirm(`删除「${doc.name}」？会移到「最近删除」，可以在「文件 → 历史版本与最近删除」里恢复。`, '删除'))) return;
    try { await moveToTrash(doc); } catch (e) { if (!(await askConfirm('这个浏览器存不了“最近删除”，删除后无法恢复。仍然删除？', '仍然删除'))) return; }
    state.library.docs = state.library.docs.filter((d) => d !== doc);
    forgetHandle(doc.id);
    if (doc.id === state.library.activeId) {
      state.library.activeId = '';
      await switchDoc(state.library.docs[0].id);
    } else { persist(); renderEditor(); }
  }
  renderDocs();
});

function blankResume(keepProfile = true, tpl = '') {
  const cur = R();
  const empty = { name: '', phone: '', email: '', city: '', homepage: '', photo: '' };
  const profile = Object.assign(clone(cur.profile), keepProfile ? {} : empty, { identity: '', focus: '' });
  if (tpl && RESUME_TEMPLATES[tpl]) return templateResume(tpl, profile, clone(cur.layout));
  return normalize({
    schema: 1,
    layout: clone(cur.layout),
    profile,
    target: {},
    sections: [
      { kind: 'entries', title: '教育经历', entries: [{ org: '', role: '', bullets: [] }] },
      { kind: 'entries', title: '实习经历', entries: [] },
      { kind: 'entries', title: '项目经历', entries: [] },
      { kind: 'lines', title: '专业技能', lines: [{ label: '', text: '' }] },
    ],
  }).value;
}

/* =================== 文件 =================== */
/**
 * 要用户输入一个名字时用这个，不用 prompt()：WorkBuddy 这类 Electron 应用里 prompt() 根本不弹（直接返回空），
 * 「复制当前这份」「＋ 分区」点了就没反应。返回去掉首尾空格的文字；取消、Esc、空着返回 null。
 */
function askText(title, value) {
  return new Promise((resolve) => {
    const dlg = $('askDlg');
    const input = $('askInput');
    $('askTitle').textContent = title;
    input.value = value || '';
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.removeEventListener('close', onClose);
      if (dlg.open) dlg.close();
      resolve(v);
    };
    const onClose = () => { if (!dlg.open) finish(null); }; // 同 askChoice：前一个框排队的 close 事件不算取消
    dlg.addEventListener('close', onClose);
    $('askOk').onclick = () => { const v = input.value.trim(); if (v) finish(v); else input.focus(); };
    $('askCancel').onclick = () => finish(null);
    input.onkeydown = (ev) => { if (ev.key === 'Enter' && !composing(ev)) { ev.preventDefault(); $('askOk').click(); } };
    dlg.showModal();
    input.focus();
    input.select();
  });
}

/* 嵌在别的网页里（跨域子框架）时，浏览器不让弹“选择文件 / 保存到”的窗口：直接走下载 / 普通选文件 */
const framedCross = (() => { try { return window.top !== window.self && !window.top.location.href; } catch (e) { return true; } })();
const canPick = (name) => !!window[name] && !framedCross;
const blockedPick = (e) => !!e && (e.name === 'SecurityError' || e.name === 'NotAllowedError');

/** 新加一个分区：先问标题（经历类：校园经历、竞赛；列表类：荣誉、证书）。 */
async function addSection(kind) {
  const title = await askText(kind === 'entries' ? '新分区的标题（经历类，如：校园经历、竞赛经历）' : '新分区的标题（列表类，如：荣誉奖项、证书）', kind === 'entries' ? '校园经历' : '荣誉奖项');
  if (!title) return;
  const r = R();
  const s = normSection(kind === 'entries'
    ? { kind, title, entries: [{ org: '新经历', bullets: [{ label: '', text: '' }] }] }
    : { kind, title, lines: [{ label: '', text: '' }] });
  if (kind === 'entries') state.openEntries.add(s.entries[0].id);
  r.sections.push(s);
  changed(true);
  locate(kind === 'entries' ? `sections.${r.sections.length - 1}.entries.0.org` : `sections.${r.sections.length - 1}.lines.0.label`);
  if (kind === 'entries') selectAll(`sections.${r.sections.length - 1}.entries.0.org`);
  // 列表类分区一开始是空的，空分区不打印、右边也不画：说一声，免得以为没加上
  if (kind !== 'entries') toast(`已加「${title}」分区：在左边写第一条，右边就会出现（空的分区不打印）`);
}

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
// 文件名里的日期按本地时间：toISOString 是 UTC，北京时间 0–8 点会写成前一天
const today = () => localDay(Date.now()).replace(/-/g, '');
const pickerTypes = [{ description: '简历数据', accept: { 'application/json': ['.json'] } }];

async function writeHandle(handle) {
  // 先定下要写的内容和是哪一份，再去等文件句柄：等待期间切到别的简历，也不会把那一份写进这个文件
  const text = fileJson();
  const docId = state.library.activeId;
  const w = await handle.createWritable();
  await w.write(text);
  await w.close();
  if (state.library.activeId === docId && state.fileHandle === handle) { state.fileDirty = false; setSaveState(); }
}

let syncTimer = 0;
function syncFileQuietly() {
  const h = state.fileHandle;
  if (!h || !h.queryPermission || state.readonly) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try { if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted' && h === state.fileHandle) await writeHandle(h); } catch (e) { /* 等用户点保存时再提示 */ }
  }, 1200);
}

/**
 * 立刻把还没写进文件的修改写进去（不等 1.2 秒的防抖）。切换到另一份简历之前调用：
 * 否则防抖回调触发时文件句柄已经换成另一份的，会直接跳过——这份文件就少了最后几秒的修改，
 * 切回来时还显示“已写入”。只在已授权时写，不弹权限框。
 */
async function flushFile() {
  const h = state.fileHandle;
  if (!h || !state.fileDirty || !h.queryPermission || state.readonly) return;
  clearTimeout(syncTimer);
  try { if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted' && h === state.fileHandle) await writeHandle(h); } catch (e) { /* 写不进去就算了：本机存储里是完整的，下次点保存会提示 */ }
}

/* =================== 同步全部内容到一个文件 ===================
 * 本机存储按“协议 + 主机 + 端口”分开：在 WorkBuddy 预览面板里，每次重启端口都会变，上次存的就看不到了。
 * 绑定一个文件，所有简历、投递记录、面试轮次、故事、练习记录都随修改写进去；下次在任何地方「接回同步过的文件」就回来了。
 * 写之前先看文件有没有在别处被改过（另一个窗口、另一台电脑、上次会话之后又接回过）：改过就暂停，让人决定，绝不悄悄覆盖。 */
const WS_KEY = 'wsHandle';
const WS_META = 'wsMeta';
// 用去重后的存储格式：同一张照片在多份简历、投递版里只存一份；「恢复备份」「接回」都认这个格式
const workspaceText = () => packLibrary(state.library);

async function fileStamp(h) {
  const f = await h.getFile();
  return { lastModified: f.lastModified, size: f.size, file: f };
}
function rememberWorkspace(h) {
  idbRun('readwrite', (s) => s.put(h, WS_KEY)).catch(() => {});
  idbRun('readwrite', (s) => s.put(state.wsMeta || null, WS_META)).catch(() => {});
}

/** 写进同步文件。force=false 时先确认文件没在别处被改过；改过就暂停同步、亮出提示，返回 false。 */
async function writeWorkspace(h, force) {
  if (!force && h.getFile) {
    try {
      const now = await fileStamp(h);
      const known = state.wsMeta;
      let changedElsewhere = known ? now.lastModified !== known.lastModified : false;
      // 不知道上次写的是什么（刚启动、旧版本没记）：文件里有内容、又和现在不一样，就当作别处改过
      if (!known && now.size > 0) {
        const text = await now.file.text();
        changedElsewhere = libSig(text) !== libSig(workspaceText());
      }
      if (changedElsewhere) {
        state.wsConflict = { at: now.lastModified };
        setSaveState();
        renderTempBar();
        return false;
      }
    } catch (e) { /* 读不了文件就照常写（例如测试替身没有 getFile） */ }
  }
  const text = workspaceText();
  const w = await h.createWritable();
  await w.write(text);
  await w.close();
  if (state.wsHandle !== h) return true;
  state.wsSig = libSig(text);
  state.wsDirty = false;
  state.wsConflict = null;
  state.wsNeedGrant = false;
  try { const st = await fileStamp(h); state.wsMeta = { lastModified: st.lastModified, size: st.size, sig: state.wsSig }; } catch (e) { state.wsMeta = null; }
  idbRun('readwrite', (s) => s.put(state.wsMeta, WS_META)).catch(() => {});
  state.prefs.lastBackupAt = Date.now(); // 同步文件就是一份随时更新的备份：不再提醒“很久没备份”
  savePrefs();
  setSaveState();
  renderTempBar();
  return true;
}

let wsTimer = 0;
function syncWorkspaceQuietly() {
  const h = state.wsHandle;
  if (!h || !h.queryPermission || state.readonly || state.wsConflict) return;
  clearTimeout(wsTimer);
  wsTimer = setTimeout(flushWorkspace, 800);
}

/** 立刻写（页面切到后台、关面板之前）。只在已授权、内容真变了、文件没在别处改过时写；不弹权限框。 */
async function flushWorkspace() {
  const h = state.wsHandle;
  if (!h || !state.wsDirty || !h.queryPermission || state.readonly || state.wsConflict) return;
  clearTimeout(wsTimer);
  try {
    if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
      // 重新打开后浏览器会收回写权限：要用户点一下才能再要回来，先亮出来，别让人以为还在同步
      if (!state.wsNeedGrant) { state.wsNeedGrant = true; setSaveState(); renderTempBar(); }
      return;
    }
    if (h === state.wsHandle) await writeWorkspace(h);
  } catch (e) { /* 下次修改再试；右上角显示“待同步” */ }
}

/** 选一个文件，把全部内容写进去并绑定。选中的文件里已经有内容（多半是上次同步的）：先问接回、覆盖还是取消。 */
async function bindWorkspace() {
  if (refuseReadonly()) return;
  persist();
  const fallback = (why) => {
    commands.backup();
    toast(`${why}：已改为下载全部备份。下次打开工作台后，用「文件 → 接回同步过的文件」选它`);
  };
  if (!canPick('showSaveFilePicker')) { fallback('这个窗口不支持直接写文件'); return; }
  let h;
  try {
    h = await window.showSaveFilePicker({ suggestedName: '简历工作台-全部内容.json', types: pickerTypes });
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    fallback(blockedPick(e) ? '这个窗口不允许直接写文件' : '写入文件失败');
    return;
  }
  try {
    const st = h.getFile ? await fileStamp(h) : null;
    const text = st && st.size ? await st.file.text() : '';
    const parsed = text ? parseImport(text, h.name) : null;
    if (parsed && parsed.docs.length && libSig(text) !== libSig(workspaceText())) {
      const pick = await askChoice('这个文件里已经有内容', `「${h.name}」里有 ${parsed.docs.length} 份简历${parsed.journey.apps.length ? `、${parsed.journey.apps.length} 条投递记录` : ''}（文件更新于 ${fmtTime(st.lastModified)}），多半是你上次同步的。`, [
        ['restore', '接回文件里的内容', 'primary'], ['overwrite', '用现在的内容覆盖它', 'danger'], ['cancel', '取消']]);
      if (pick === 'restore') { await restoreWorkspace(text, h.name, h); return; }
      if (pick !== 'overwrite') return;
    }
    state.wsHandle = h;
    state.wsMeta = null;
    await writeWorkspace(h, true);
    rememberWorkspace(h);
    toast(`已把全部内容同步到 ${h.name}：之后的修改都会自动写进去`);
  } catch (e) {
    fallback(blockedPick(e) ? '这个窗口不允许直接写文件' : '写入文件失败');
  }
}

/** 选同步过的文件（或任何全部备份）接回来；能拿到文件句柄就顺便绑定，之后的修改继续写回它。 */
async function openWorkspace() {
  if (refuseReadonly()) return;
  if (canPick('showOpenFilePicker')) {
    try {
      const [h] = await window.showOpenFilePicker({ types: pickerTypes });
      const f = await h.getFile();
      await restoreWorkspace(await f.text(), f.name, h);
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      if (!blockedPick(e)) { toast('打开失败'); return; }
    }
  }
  $('wsInput').click();
}

/**
 * 接回：没动过的初始内容直接换成文件里的；已经有内容时问替换、合并还是取消。
 * 替换前把现在的全部内容（简历、投递、故事、练习）完整留一份，可以在「历史版本与最近删除」里合并回来；留不住就不替换。
 */
async function restoreWorkspace(text, fileName, handle, title = '接回同步过的文件') {
  const parsed = parseImport(text, (fileName || '').replace(/\.json$/i, ''));
  if (!parsed.docs.length) { await notice(`打开失败：${parsed.reason}`); return; }
  if (!parsed.backup) { await importText(text, fileName, handle); return; } // 单份简历：照“打开 JSON”处理
  const pristine = isPristine(state.library, SEED);
  let mode = 'replace';
  if (!pristine) {
    const L = state.library;
    mode = await askChoice(title, `「${fileName}」里有 ${parsed.docs.length} 份简历、${parsed.journey.apps.length} 条投递记录；现在这里有 ${L.docs.length} 份简历、${L.apps.length} 条投递记录。`, [
      ['merge', '合并（两边都留，同一条投递合到一起）', 'primary'], ['replace', '换成文件里的（现在的先完整留一份）'], ['cancel', '取消']]);
    if (!mode || mode === 'cancel') return;
  }
  if (mode === 'merge') {
    await importText(text, fileName, null);
  } else {
    const lib = libraryFromBackup(parsed);
    if (!lib) { await notice('打开失败：文件里没有可识别的简历'); return; }
    if (!pristine) {
      try { await saveLibBackup(state.library, `接回「${fileName}」之前`); } catch (e) { await notice('现在的内容留存不下来（浏览器数据库不可用），为了不丢东西，这次不替换。可以先「下载全部备份」，或改用合并。'); return; }
    }
    await flushFile();
    clearTimeout(wsTimer);
    state.library = lib;
    state.openEntries = new Set();
    state.openMemos = new Set();
    // 文件里的简历可能是旧版本：不接着往各份简历以前绑定的单独文件里写，免得旧内容盖掉那些文件
    state.fileHandle = null;
    state.fileDirty = false;
    resetHistory();
    persist();
    renderAll();
    renderApps();
    renderAssistant();
    ensureBaseline(lib.activeId);
  }
  // 从备份替换（不是接回同步文件）：原来绑定的同步文件里是替换前的内容，不能被悄悄改写成备份——断开，让用户自己决定
  let detached = '';
  if (!handle && mode !== 'merge' && state.wsHandle) {
    detached = state.wsHandle.name;
    state.wsHandle = null;
    state.wsMeta = null;
    state.wsDirty = false;
    idbRun('readwrite', (s) => s.delete(WS_KEY)).catch(() => {});
    renderTempBar();
  }
  if (handle) {
    state.wsHandle = handle;
    state.wsConflict = null;
    state.wsSig = libSig(text);
    try { const st = await fileStamp(handle); state.wsMeta = { lastModified: st.lastModified, size: st.size, sig: state.wsSig }; } catch (e) { state.wsMeta = null; }
    state.wsDirty = libSig(workspaceText()) !== state.wsSig; // 合并后多出的内容要写回去；直接换成文件的不用
    rememberWorkspace(handle);
    const granted = handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied')) === 'granted';
    state.wsNeedGrant = !granted;
    if (granted && state.wsDirty) await flushWorkspace();
    setSaveState();
    renderTempBar();
    const what = `已接回 ${state.library.docs.length} 份简历${state.library.apps.length ? `、${state.library.apps.length} 条投递记录` : ''}`;
    if (granted) toast(`${what}；之后的修改会自动写回 ${handle.name}`);
    else toast(`${what}。允许写回这个文件后，之后的修改会自动同步进去`, { label: '允许写回', run: grantWorkspace });
  } else {
    // 从备份恢复（没有可写回的文件）：说清恢复了什么；断开了同步的，说清那个文件没动
    setSaveState();
    const what = `${state.library.docs.length} 份简历${state.library.apps.length ? `、${state.library.apps.length} 条投递记录` : ''}`;
    if (detached) toast(`已换成备份里的 ${what}；和「${detached}」的同步已断开（那个文件还是替换前的内容）。需要的话重新「把全部内容同步到一个文件」`);
    else if (title === '恢复备份') toast(`已恢复 ${what}`);
    else toast(`已接回 ${what}。这个窗口不能直接写文件，改完记得「下载全部备份」`);
  }
}

/** 要回写权限（必须由点击触发），要到了就把没写的写进去（照样先确认文件没在别处改过）。 */
async function grantWorkspace() {
  const h = state.wsHandle;
  if (!h || !h.requestPermission) return;
  try {
    if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted') { toast('没有写入权限：改完记得「下载全部备份」'); return; }
    state.wsNeedGrant = false;
    if (libSig(workspaceText()) !== state.wsSig) state.wsDirty = true;
    if (state.wsDirty) await writeWorkspace(h);
    setSaveState();
    renderTempBar();
    if (!state.wsConflict) toast(`之后的修改会自动写回 ${h.name}`);
  } catch (e) { toast('没有写入权限：改完记得「下载全部备份」'); }
}

/** 文件在别处改过、用户看过后决定还是用现在的内容覆盖它。 */
async function overwriteWorkspace() {
  const h = state.wsHandle;
  if (!h) return;
  const ok = await askChoice('用现在的内容覆盖同步文件？', `「${h.name}」在别处更新过（${state.wsConflict ? fmtTime(state.wsConflict.at) : '时间不详'}）。覆盖后，那边新改的内容就没了；拿不准就先点「接回同步过的文件」选「合并」。`, [['overwrite', '覆盖', 'danger'], ['cancel', '取消']]);
  if (ok !== 'overwrite') return;
  try {
    if (h.requestPermission && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') { toast('没有写入权限'); return; }
    await writeWorkspace(h, true);
    toast(`已用现在的内容覆盖 ${h.name}`);
  } catch (e) { toast('写入失败'); }
}

/** 顶部提示条：临时地址（预览面板）里说明数据会丢、给同步 / 接回入口；同步文件需要授权、或在别处改过时也在这里说。 */
function renderTempBar() {
  const bar = $('tempBar');
  const kind = tempOrigin(location);
  const h = state.wsHandle;
  const trouble = h && (state.wsConflict || state.wsNeedGrant);
  if ((!kind && !trouble) || (state.tempBarHidden && !trouble)) { bar.classList.remove('show'); return; }
  const where = kind === 'panel' ? '你在 WorkBuddy 的预览面板里用工作台' : kind ? '你通过一个临时的本机地址打开工作台' : '';
  let text;
  if (h && state.wsConflict) text = `同步文件「${h.name}」在别处更新过（${fmtTime(state.wsConflict.at)}），为了不把那边的修改盖掉，已暂停同步：先点「接回同步过的文件」选它合并；确认不要那边的修改，再点「用现在的覆盖」。`;
  else if (h && state.wsNeedGrant) text = `全部内容同步到「${h.name}」需要你再允许一次写入（浏览器重新打开后会收回权限）。允许之前，修改只存在这个窗口里。`;
  else if (h) text = `${where}：全部内容正同步到 ${h.name}${state.wsDirty ? '（待写入）' : ''}。下次换了地址打开，点「接回同步过的文件」选它就回来了。`;
  else if (state.freshOrigin) text = `${where}。这里的地址每次重启都会变，上次在这里写的内容不会自动带过来——之前同步过文件或下载过备份，点「接回同步过的文件」；新写的内容也请同步到一个文件，或者点「改用浏览器打开…」换个固定的地方用。`;
  else text = `${where}。这里的地址每次重启都会变，自动保存的内容下次就看不到了：请把全部内容同步到一个文件（之后每次修改自动写进去），或改用 Edge / Chrome 直接打开这个 html 文件（点「改用浏览器打开…」看怎么带过去）。`;
  $('tempText').textContent = text;
  $('tempMove').hidden = !kind || !!trouble;
  $('tempBind').hidden = !!h;
  $('tempGrant').hidden = !(h && state.wsNeedGrant && !state.wsConflict);
  $('tempOverwrite').hidden = !(h && state.wsConflict);
  bar.classList.toggle('alert', !!trouble);
  bar.classList.add('show');
}
$('tempClose').addEventListener('click', () => { state.tempBarHidden = true; renderTempBar(); });
$('wsInput').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (f) await restoreWorkspace(await f.text(), f.name, null);
});
// 切到别的面板、收起窗口时：把还没写进同步文件的修改立刻写进去
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { persist(); flushWorkspace(); } });

/**
 * 页面里的多选一弹窗（替换 / 合并 / 取消这类）：confirm 只有两个按钮，“取消”被迫等于其中一个选项。
 * choices: [[key, 文字, 'primary' | 'danger' | 无]]。返回选中的 key；Esc / 关掉返回 null。
 */
/**
 * 代替 confirm() / alert()：WorkBuddy 预览面板（webview 的 disableDialogs）这类环境里，原生弹窗不弹、confirm() 直接当“取消”，
 * 删除、导入这些要确认的操作点了没有任何反应。页面里自己的对话框在哪儿都一样。“取消”在前、默认聚焦，回车不会误删。
 */
async function askConfirm(message, ok = '确定', danger = true) {
  return (await askChoice('请确认', message, [['cancel', '取消'], ['ok', ok, danger ? 'danger' : 'primary']])) === 'ok';
}
async function notice(message, title = '提示') { await askChoice(title, message, [['ok', '知道了', 'primary']]); }

function askChoice(title, message, choices) {
  return new Promise((resolve) => {
    const dlg = $('choiceDlg');
    $('choiceTitle').textContent = title;
    $('choiceText').textContent = message;
    $('choiceBtns').innerHTML = choices.map(([k, label, kind]) => `<button class="btn${kind ? ` ${kind}` : ''}" data-choice="${attr(k)}" type="button">${esc(label)}</button>`).join('');
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      dlg.removeEventListener('close', onClose);
      $('choiceBtns').onclick = null;
      if (dlg.open) dlg.close();
      resolve(v);
    };
    // 上一个确认框关掉时排队的 close 事件，可能在这个框刚打开后才派发：那时框是开着的，不算“用户关掉了”
    const onClose = () => { if (!dlg.open) finish(null); };
    dlg.addEventListener('close', onClose);
    $('choiceBtns').onclick = (ev) => { const b = ev.target.closest('[data-choice]'); if (b) finish(b.dataset.choice); };
    dlg.showModal();
    const first = $('choiceBtns').querySelector('.primary') || $('choiceBtns').querySelector('button');
    if (first) first.focus();
  });
}

/** 另一个窗口保存过之后，这个窗口的内容可能是旧的：不往文件里写，免得盖掉另一个窗口刚写进去的新内容。 */
function refuseReadonly() {
  if (!state.readonly) return false;
  showConflict();
  toast(state.holdRaw ? '这个窗口不保存（本机数据有认不出的部分）。先下载全部备份' : '这个窗口已停止保存（另一个窗口改过）。先下载全部备份，再载入最新内容');
  return true;
}

async function save() {
  if (refuseReadonly()) return;
  if (!(await ensureMdSynced(false))) return;
  persist();
  if (!state.fileHandle) return saveAs();
  try {
    if (state.fileHandle.requestPermission && (await state.fileHandle.requestPermission({ mode: 'readwrite' })) !== 'granted') { toast('没有写入权限'); return; }
    await writeHandle(state.fileHandle);
    toast(`已保存到 ${state.fileHandle.name}`);
  } catch (e) {
    toast('写入失败，改为下载一份');
    download(`${exportFileName(R())}.json`, fileJson(), 'application/json');
  }
}

async function saveAs() {
  if (refuseReadonly()) return;
  persist();
  if (!canPick('showSaveFilePicker')) {
    download(`${exportFileName(R())}.json`, fileJson(), 'application/json');
    toast('已下载 JSON（这个窗口不支持直接写文件）');
    return;
  }
  try {
    const h = await window.showSaveFilePicker({ suggestedName: `${exportFileName(R())}.json`, types: pickerTypes });
    state.fileHandle = h;
    await writeHandle(h);
    rememberHandle(state.library.activeId, h);
    toast(`已保存到 ${h.name}，之后的修改会自动同步到这个文件`);
  } catch (e) {
    if (blockedPick(e)) { download(`${exportFileName(R())}.json`, fileJson(), 'application/json'); toast('这个窗口不允许直接写文件：已改为下载 JSON'); return; }
    if (e && e.name !== 'AbortError') toast('保存失败');
  }
}

async function importText(text, fileName, handle) {
  const { docs, journey, reason, backup } = parseImport(text, (fileName || '').replace(/\.json$/i, ''));
  if (!docs.length) { await notice(`打开失败：${reason}`); return; }
  let firstId = '';
  let same = 0;
  const idMap = {}; // 备份里的简历 id → 库里实际的 id（同内容的那份 / 新给的 id）：投递记录跟着改，不断线
  for (const d of docs) {
    // 同一份备份再恢复一次：库里已经有内容一模一样的简历，就不再多出一份（按内容比，不按 id：上次恢复的那份拿的是新 id）
    const ctext = contentText(d.resume);
    const have = state.library.docs.find((x) => contentText(x.resume) === ctext);
    if (have) { same += 1; if (d.id) idMap[d.id] = have.id; if (!firstId) firstId = have.id; continue; }
    const doc = newDoc(uniqueName(state.library, d.name), d.resume);
    // 备份里带着原来的 id：没有冲突就沿用，投递记录才能找回“投递时用的那一份”
    if (d.id && !state.library.docs.some((x) => x.id === d.id)) doc.id = d.id;
    if (d.id) idMap[d.id] = doc.id;
    state.library.docs.push(doc);
    if (!firstId) firstId = doc.id;
  }
  journey.apps.forEach((a) => { if (a.docId && idMap[a.docId]) a.docId = idMap[a.docId]; });
  const apps = mergeJourney(state.library, journey);
  if (!firstId) return;
  await switchDoc(firstId);
  // 只有单份简历文件才绑定成“保存到文件”的目标；全部备份绑上去，下次保存会把它改写成单份，投递记录就没了
  if (handle && docs.length === 1 && !backup) { state.fileHandle = handle; rememberHandle(firstId, handle); state.fileDirty = false; setSaveState(); }
  if (same === docs.length && !apps) { toast('文件里的简历都已经在了，没有新内容'); return; }
  toast(docs.length > 1 || apps ? `已恢复 ${docs.length - same} 份简历${apps ? `和 ${apps} 条投递记录` : ''}${same ? `（另有 ${same} 份已经在了）` : ''}，原有内容保持不变` : `已作为新的一份打开：${activeDoc().name}`);
}

// 「恢复备份」：这里还是没动过的初始内容（换了电脑 / 浏览器）就直接换成备份（当前打开的也是备份里那份）；有内容才问合并还是替换
const openAs = (mode, text, name, h) => (mode === 'restore' ? restoreWorkspace(text, name, null, '恢复备份') : importText(text, name, mode === 'open' ? h : null));
async function openFile(mode) {
  state.openMode = mode;
  if (canPick('showOpenFilePicker')) {
    try {
      const [h] = await window.showOpenFilePicker({ types: pickerTypes });
      const f = await h.getFile();
      await openAs(mode, await f.text(), f.name, h);
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      if (!blockedPick(e)) { toast('打开失败'); return; }
    }
  }
  $('fileInput').click();
}
$('fileInput').addEventListener('change', async (ev) => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (f) await openAs(state.openMode, await f.text(), f.name, null);
});

/* =================== 导出 =================== */
/**
 * WorkBuddy 的预览面板（内置浏览器）把网页的打印窗口关掉了（webview 的 disableDialogs）：print() 点了什么都不发生，
 * 重新加载预览也一样。在面板里导出前先说清楚、给出去浏览器的路；用户坚持也可以“仍然试一下”。返回 true 表示别再打印。
 */
async function printBlockedHere() {
  if (tempOrigin(location) !== 'panel') return false;
  const path = typeof BUILT_PATH === 'string' && !/^__/.test(BUILT_PATH) ? BUILT_PATH : '';
  const pick = await askChoice('预览面板里导不出 PDF', [
    'WorkBuddy 的预览面板关掉了网页的打印窗口，「导出 PDF」在这里点了不会有反应，重新加载预览也一样——不是简历的问题。',
    '用 Edge 或 Chrome 打开工作台再导出：',
    '1. 在这里写过的内容，先点「下载全部备份」带过去（一直在浏览器里用的可以跳过）；',
    `2. ${path ? `点「复制文件位置」，粘贴到 Edge / Chrome 的地址栏回车：\n    ${path}` : '在文件资源管理器里右键 简历工作台.html → 打开方式 → Microsoft Edge 或 Google Chrome；'}`,
    '3. 需要的话「文件 → 恢复备份…」，再点「导出 PDF」：打印窗口里目标选“另存为 PDF”、纸张 A4，点保存时选放在哪个文件夹。',
  ].join('\n'), [...(path ? [['copy', '复制文件位置', 'primary']] : []), ['backup', '下载全部备份'], ['try', '仍然试一下'], ['close', '知道了']]);
  if (pick === 'copy') await copyAndTell(path, '已复制：粘贴到 Edge / Chrome 的地址栏回车就能打开');
  else if (pick === 'backup') commands.backup();
  return pick !== 'try';
}

async function exportPdf() {
  if (await printBlockedHere()) return;
  if (!(await ensureMdSynced(false))) return;
  if (!reviewIssues().length && !state.mask) { printNow(); return; }
  renderReview(true);
  $('reviewDlg').showModal();
}
const reviewIssues = () => lintResume(R(), { fill: state.fill, mask: state.mask, geom: state.geom }).filter((i) => i.level !== 'info');
/** 导出前检查的列表：顶部附带本次导出防错摘要（文件名/占用/脱敏/版式），在里面点「改」之后重画。 */
function renderReview(force) {
  if (!force && !$('reviewDlg').open) return;
  const r = R();
  const l = r.layout;
  const issues = reviewIssues();
  const ratio = state.fill || 0;
  const pct = Math.round(ratio * 100);
  const fillDesc = ratio > 1 ? `超出一页 ${Math.ceil((ratio - 1) * printableMm(l))}mm（${pct}%）` : `第 1 页 · 占用 ${pct}%`;
  const tplLbl = (TEMPLATES[l.template] || TEMPLATES.asu).label;
  const hdrLbl = (HEADER_STYLES[resolveHeaderStyle(l)] || HEADER_STYLES.standard).label;
  const preflight = `<div class="preflight-bar">
    <div class="pf-item"><span class="pf-k">导出文件</span><span class="pf-v" title="${attr(`${fileBase()}.pdf`)}">${esc(fileBase())}.pdf</span></div>
    <div class="pf-item"><span class="pf-k">纸面占用</span><span class="pf-v${ratio > 1 ? ' warn' : ''}">${esc(fillDesc)}</span></div>
    <div class="pf-item"><span class="pf-k">隐私状态</span><span class="pf-v${state.mask ? ' warn' : ''}">${state.mask ? '⚠ 脱敏中（已打码，正式投递请先关闭）' : '正式实名版'}</span></div>
    <div class="pf-item"><span class="pf-k">当前版式</span><span class="pf-v">${esc(tplLbl)} · ${esc(hdrLbl)}</span></div>
  </div>`;
  const maskWarn = state.mask ? '<div class="issue"><span class="lv error">必改</span><span class="grow">当前处于「脱敏中」状态，导出 PDF 会隐去真实姓名、电话、邮箱与证件照。如用于正式投递，请先关闭脱敏。</span><button class="btn mini primary" type="button" data-cmd="mask">立即关闭脱敏</button></div>' : '';
  $('reviewBody').innerHTML = `${preflight}${maskWarn}${issues.length ? issueList(issues) : (state.mask ? '' : '<p class="hint">体检项已全部通过，核对上方文件名与版式后即可导出 PDF。</p>')}`;
}
$('reviewBody').addEventListener('click', (ev) => {
  if (ev.target.closest('[data-cmd]')) return;
  const fx = ev.target.closest('[data-fix]');
  if (fx) { applyLintFix(fx.dataset.fix); return; }
  const mo = ev.target.closest('[data-memo-open]');
  if (mo) { $('reviewDlg').close(); openMemoAt(mo.dataset.memoOpen); return; }
  const me = ev.target.closest('[data-memo-edit]');
  if (me) { $('reviewDlg').close(); editPhraseAt(me.dataset.memoEdit, me.dataset.sel); return; }
  const ak = ev.target.closest('[data-memo-ack]');
  if (ak) { ackMemoAt(ak.dataset.memoAck); return; }
  const it = ev.target.closest('.issue');
  if (!it) return;
  $('reviewDlg').close();
  locate(it.dataset.loc);
  if (it.dataset.tail) selectTail(it.dataset.loc, Number(it.dataset.tail));
});

/**
 * 打印前先说清打印窗口里怎么选。最要紧的一条：目标打印机选「另存为 PDF」，别选「Microsoft Print to PDF」——
 * 后者把文字全变成图形，网申系统读不出、HR 复制不了电话（真出过这事）。浏览器会记住上次选的打印机，选错一次以后每次都错，
 * 所以在「检查过一份能读出文字的 PDF」或用户说“以后不提示”之前，每次导出都先说。
 */
async function printTips() {
  if (state.prefs.pdfOk || state.prefs.printTipOff) return true;
  const pick = await askChoice('导出 PDF：打印窗口里这样选', [
    '① 「目标打印机」选「另存为 PDF」。不要选「Microsoft Print to PDF」——它会把文字全变成图形：看着一样，但网申系统读不出一个字，HR 也复制不了你的电话。',
    '② 纸张 A4、边距「默认」、缩放 100%；色条会自动打印，不用勾「背景图形」。',
    `③ 默认文件名是「${fileBase()}」。存好后把 PDF 拖进这个窗口（或「文件 → 检查要投递的 PDF」）查一遍：招聘系统能不能读出文字、是不是最新版。`,
  ].join('\n'), [['go', '开始导出', 'primary'], ['off', '知道了，以后不提示'], ['cancel', '取消']]);
  if (pick === 'off') { state.prefs.printTipOff = 1; savePrefs(); }
  return pick === 'go' || pick === 'off';
}

async function printNow() {
  persist();
  if (!state.previewReady) { toast('预览还没载入，导出不了：点「文件 → 重新加载预览」，或用浏览器直接打开这个 html 文件'); return; }
  if (!(await printTips())) return;
  const doc = iframe.contentDocument;
  const name = fileBase();
  doc.title = name;
  highlightPreview('', false);
  toast('打印窗口：目标打印机选「另存为 PDF」（不要选 Microsoft Print to PDF）、纸张 A4、边距默认');
  setTimeout(() => {
    // 打印任务名、“另存为 PDF”的默认文件名、PDF 里的标题都取外层页面的标题：打印时换成导出文件名，打完换回来
    const keep = document.title;
    document.title = name;
    iframe.contentWindow.focus();
    try { iframe.contentWindow.print(); } finally { document.title = keep; }
    // 还没确认过打印机选对：打完先检查 PDF；确认过之后（刚从这一份导出的不会是旧版本）回到记一笔投递
    if (state.mask) return;
    if (!state.prefs.pdfOk) toast('存好了？把 PDF 拖进窗口检查一遍：招聘系统能不能读出文字、是不是最新版；没问题就能记下这次投递', { label: '检查 PDF', run: () => openPdfCheck() });
    else toast('投出去了吗？记一笔，面试前就能看到对方手里是哪一版', { label: '记录这次投递', run: recordApp });
  }, 300);
}

/** 导出用的文件名主体：脱敏时不带姓名（PDF 默认文件名、HTML 标题、打印页眉都会出现它）。 */
function fileBase() {
  return state.mask ? maskedFileName(R()) : exportFileName(R());
}

function exportName(ext) {
  return `${fileBase()}.${ext}`;
}

