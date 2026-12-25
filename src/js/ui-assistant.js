/* ui-assistant.js — 右侧助手面板：五维体检、A4 空间预算、极速裁切板、HR 扫读、JD 匹配、投递话术与网申辅助。依赖 app.js / ui-preview.js。 */

/* =================== 助手面板 =================== */
function scheduleAssistant() {
  clearTimeout(assistTimer);
  assistTimer = setTimeout(renderAssistant, 250);
}

/** 今天先做（体检页最上面、顶栏“下一件事”、收起的抽屉竖条都用这一份）。 */
function computeNext() {
  state.nextActs = nextActions({ resume: R(), apps: lib().apps, stories: lib().stories, practice: lib().practice, drills: lib().drills, docs: lib().docs, activeId: lib().activeId, today: localDay(Date.now()), lastBackupAt: state.prefs.lastBackupAt });
  return state.nextActs;
}

/** 顶栏常驻的“下一件事”：今天先做里第一条要紧的（红 / 黄），点一下直接去做。没有要紧的就不显示，不拿备份、口径这类事占顶栏。 */
function updateNextChip() {
  const chip = $('nextChip');
  if (!chip) return;
  const acts = state.nextActs || [];
  const a = acts.find((x) => x.level !== 'blue');
  chip.hidden = !a;
  if (a) {
    chip.className = `next-chip lv-${a.level}`;
    chip.querySelector('b').textContent = a.text;
    chip.title = `${a.text}\n${a.sub}\n点一下直接去做`;
    chip.dataset.next = String(acts.indexOf(a));
  }
  if ($('panel').classList.contains('collapsed')) $('panelToggle').textContent = panelToggleText(false);
}

$('nextChip').addEventListener('click', () => runNext(Number($('nextChip').dataset.next)));

function renderAssistant() {
  // 这一次刷新里各处（今天先做、体检、JD 匹配、准备页）要的简历文字只取一次
  textsScope(renderAssistantRaw);
}
function renderAssistantRaw() {
  computeNext();
  updateNextChip();
  const issues = lintResume(R(), { fill: state.fill, mask: state.mask, geom: state.geom });
  state.lastIssues = issues;
  const serious = issues.filter((i) => i.level !== 'info').length;
  const cnt = $('lintCount');
  cnt.textContent = serious;
  cnt.className = `count${serious ? '' : ' zero'}`;
  if (state.tab === 'lint') renderLint(issues);
  else if (state.tab === 'jd') renderJd();
  else if (state.tab === 'prep') renderPrep();
  else if (state.tab === 'apply') renderApply();
  renderApps();
  renderAnnotations();
}

/** 预览原稿右侧叠加体检批注编号，点击可双向联动定位（只在屏幕，打印/导出不带）。 */
function renderAnnotations() {
  let doc = null;
  try { doc = iframe.contentDocument; } catch (e) { doc = null; }
  if (!doc || !doc.body) return;
  doc.querySelectorAll('.pf-ann-pin').forEach((n) => n.remove());
  doc.querySelectorAll('.pf-ann-mark').forEach((n) => n.classList.remove('pf-ann-mark', 'lv-error', 'lv-warn', 'lv-info'));
  if (!state.annotate) return;
  const sheet = doc.querySelector('.sheet');
  if (!sheet) return;
  const sheetRect = sheet.getBoundingClientRect();
  const rank = { error: 0, warn: 1, info: 2 };
  const grouped = new Map();
  (state.lastIssues || []).forEach((it, idx) => {
    if (!it.loc) return;
    const pLoc = previewLocFor(it.loc);
    if (!pLoc) return;
    const g = grouped.get(pLoc) || { loc: it.loc, pLoc, level: it.level, msgs: [], keys: [], num: idx + 1 };
    if (rank[it.level] < rank[g.level]) g.level = it.level;
    g.msgs.push(`${LV[it.level]}：${it.msg}`);
    g.keys.push(`${it.level}|${it.loc}|${it.msg}`);
    grouped.set(pLoc, g);
  });
  let pinNo = 0;
  grouped.forEach((g) => {
    const target = previewTarget(g.pLoc);
    if (!target || target.near) return;
    pinNo += 1;
    const done = g.keys.every((k) => state.checkedIssues.has(k));
    target.el.classList.add('pf-ann-mark', `lv-${g.level}`);
    const r = target.el.getBoundingClientRect();
    const pin = doc.createElement('button');
    pin.type = 'button';
    pin.className = `pf-ann-pin lv-${g.level}${done ? ' done' : ''}`;
    pin.dataset.annLoc = g.loc;
    pin.textContent = g.msgs.length > 1 ? `${pinNo}·${g.msgs.length}` : String(pinNo);
    pin.title = `${g.msgs.join('\n')}\n（点一下定位修改）`;
    pin.style.top = `${Math.max(4, Math.round(r.top - sheetRect.top))}px`;
    sheet.appendChild(pin);
  });
}

const LV = { error: '必改', warn: '建议', info: '提醒' };
/** 打开某条要点 / 技能行 / 整段经历的备注并把光标放进去（体检、导出前检查、口述稿核对里的「看备注」）。
 * loc 可以是正文路径（…bullets.1.text）、备注路径（….memo）或经历本身（sections.2.entries.0）。 */
function openMemoAt(loc) {
  const base = String(loc || '').replace(/\.(text|memo|org)$/, '');
  const item = getPath(R(), base);
  if (!item || !item.id) return;
  const isEntry = Array.isArray(item.bullets);
  if (isEntry && !state.openEntries.has(item.id)) state.openEntries.add(item.id);
  locate(isEntry ? `${base}.org` : `${base}.text`);
  state.openMemos.add(item.id);
  renderEditor();
  const el = editorEl.querySelector(`textarea.memo[data-path="${base}.memo"]`);
  if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
}

/**
 * 「已确认，按口径讲」：把这条要点备注里还没确认的 ⚠ 标成“⚠【已确认】”。投递前检查不再拦，
 * 面试准备 / 练习 / 速览里照样排在最前（面试官还是会问）。可撤销；删掉“【已确认】”就恢复提醒。
 */
function ackMemoAt(textLoc) {
  if (refuseReadonly()) return;
  const base = textLoc.replace(/\.text$/, '');
  const item = getPath(R(), base);
  if (!item) return;
  const next = ackMemoText(item.memo);
  if (next === item.memo) { toast('这条的 ⚠ 都已经确认过了'); return; }
  item.memo = next;
  changed(true);
  renderReview();
  toast('已确认：投递前不再拦这条；面试准备、速览里仍排在最前。想恢复提醒，删掉备注里的“【已确认】”（Ctrl+Z 也可撤销）');
}

function issueList(issues, withCheck) {
  // 机械性的问题（多余空格、英文句号、中英文空格、箭头）带「改」：一点就改好这一段，可撤销；
  // 和备注对不上的带「看备注」：打开那条的备注，口径和 ⚠ 都在里面
  return issues.map((i) => {
    const key = `${i.level}|${i.loc}|${i.msg}`;
    const done = withCheck && state.checkedIssues.has(key);
    const btns = [
      i.sel && `<button class="btn mini fix-btn" type="button" data-memo-edit="${attr(i.loc)}" data-sel="${attr(i.sel)}" title="${attr(`跳到这条，选中「${i.sel}」：直接输入新的写法（可撤销）`)}">改正文</button>`,
      i.memo && `<button class="btn mini fix-btn" type="button" data-memo-open="${attr(i.loc)}">看备注</button>`,
      i.ack && `<button class="btn mini fix-btn" type="button" data-memo-ack="${attr(i.loc)}" title="想清楚了、就按备注里的口径讲：投递前不再拦；面试准备、速览里仍排在最前">已确认，按口径讲</button>`,
      i.fix && `<button class="btn mini fix-btn" type="button" data-fix="${attr(`${i.fix.kind}|${i.fix.loc}`)}" title="${attr(`${i.fix.label}：改完是「${trimText(plain(i.fix.after), 60)}」`)}">改</button>`,
    ].filter(Boolean);
    // 一个按钮放右边；两个以上另起一行放在文字下面（并排会把文字挤成很窄的一列）
    const acts = btns.length > 1 ? `<span class="issue-acts">${btns.join('')}</span>` : btns.join('');
    const chk = withCheck ? `<input class="issue-chk" type="checkbox" data-issue-chk="${attr(key)}" ${done ? 'checked' : ''} title="标记为本次已核对（仅记录阅读进度，不改变检查结果）">` : '';
    return `<div class="issue${btns.length > 1 ? ' wrap' : ''}${done ? ' checked-off' : ''}" data-loc="${attr(i.loc)}"${i.tail ? ` data-tail="${i.tail}"` : ''}>${chk}<span class="lv ${i.level}">${LV[i.level]}</span><span class="grow">${esc(i.msg)}</span>${acts}</div>`;
  }).join('');
}

/** 体检里点「改」：重新检查一遍拿到这一处最新的改法，核对文字还是原样再改（已经改过、或刚手动改了就不动）。 */
function applyLintFix(key) {
  if (refuseReadonly()) return;
  const k = key.indexOf('|');
  const kind = key.slice(0, k);
  const loc = key.slice(k + 1);
  const it = lintResume(R(), { fill: state.fill, mask: state.mask, geom: state.geom }).find((i) => i.fix && i.fix.kind === kind && i.fix.loc === loc);
  if (!it || getPath(R(), loc) !== it.fix.before) { toast('这一处已经改好了'); renderAssistant(); renderReview(); return; }
  setPath(R(), loc, it.fix.after);
  state.focusLoc = previewLocFor(loc);
  state.editLoc = state.focusLoc;
  changed(true);
  renderReview();
  toast(`已${it.fix.label}：「${trimText(plain(it.fix.after), 30)}」。Ctrl+Z 可撤销`);
}

/** “今天先做”：把散在各标签里、错过就没了的事排成一张短清单，放在体检最上面。 */
function todayHtml() {
  const acts = state.nextActs || computeNext();
  if (!acts.length) return '';
  return `<div class="today"><div class="today-title">今天先做</div>${acts.map((a, i) => `<div class="today-item lv-${a.level}" data-next="${i}" role="button" tabindex="0">
      <span class="today-dot"></span><div class="today-main"><b>${esc(a.text)}</b><div class="today-sub">${esc(a.sub)}</div></div><span class="today-go">›</span></div>`).join('')}</div>`;
}

async function runNext(i) {
  const a = (state.nextActs || [])[i];
  if (!a) return;
  const act = a.act;
  if (act.kind === 'brief') openBriefFor(act.appId);
  else if (act.kind === 'note') openQuickNote(act.appId, act.roundId);
  else if (act.kind === 'app') openApp(act.appId, false);
  else if (act.kind === 'loc') {
    // 要补的是那家投递用的那一份：先切过去，口径写进对的那份
    const doc = act.docId && act.docId !== lib().activeId ? lib().docs.find((d) => d.id === act.docId) : null;
    if (doc) { await switchDoc(doc.id); toast(`已切到「${doc.name}」：这家投的是这一份`); }
    locate(act.path);
  }
  else if (act.kind === 'cmd' && commands[act.cmd]) commands[act.cmd]();
  else if (act.kind === 'tab') {
    showHelper();
    setTab(act.tab);
    savePrefs();
    renderAssistant();
  }
}

const SCORE_HIST_KEY = 'resume-studio.scorehist.v1';
function getScoreHistory(docId) {
  try {
    const all = JSON.parse(STORE.getItem(SCORE_HIST_KEY) || '{}') || {};
    return Array.isArray(all[docId]) ? all[docId] : [];
  } catch (e) { return []; }
}
function recordScoreHistory(docId, resume, h) {
  if (!docId || !h) return [];
  const sig = `${h.total}|${h.blockers}|${contentText(resume).length}`;
  try {
    const all = JSON.parse(STORE.getItem(SCORE_HIST_KEY) || '{}') || {};
    const list = Array.isArray(all[docId]) ? all[docId] : [];
    const last = list[list.length - 1];
    if (!last || (last.sig !== sig && Date.now() - last.ts >= 4000)) {
      list.push({ ts: Date.now(), sig, total: h.total });
      if (list.length > 20) list.splice(0, list.length - 20);
      all[docId] = list;
      STORE.setItem(SCORE_HIST_KEY, JSON.stringify(all));
    }
    return list;
  } catch (e) { return []; }
}
function scoreSparklineHtml(list) {
  if (!list || list.length < 2) return '';
  const w = 260;
  const h = 34;
  const pts = list.map((p, idx) => {
    const x = Math.round((idx / (list.length - 1)) * (w - 12) + 6);
    const y = Math.round(h - 6 - (Math.max(0, Math.min(100, p.total)) / 100) * (h - 12));
    return `${x},${y}`;
  }).join(' ');
  const delta = list[list.length - 1].total - list[0].total;
  const sign = delta > 0 ? `+${delta}` : String(delta);
  return `<div class="score-trend"><div class="score-trend-head"><span>迭代趋势（最近 ${list.length} 次）</span><b>${list[0].total} → ${list[list.length - 1].total}（${sign}）</b></div><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="var(--blue)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg></div>`;
}

function batchFixLint() {
  if (refuseReadonly()) return;
  let fixed = 0;
  const r = R();
  // 每轮只对同一路径做一次机械修复，最多迭代 4 轮避免连锁冲突
  for (let pass = 0; pass < 4; pass += 1) {
    const issues = lintResume(r, { fill: state.fill, mask: state.mask, geom: state.geom }).filter((i) => i.fix);
    const touched = new Set();
    let step = 0;
    issues.forEach((it) => {
      if (touched.has(it.fix.loc)) return;
      if (getPath(r, it.fix.loc) !== it.fix.before) return;
      setPath(r, it.fix.loc, it.fix.after);
      touched.add(it.fix.loc);
      step += 1;
      fixed += 1;
    });
    if (!step) break;
  }
  if (!fixed) { toast('没有可自动修复的机械格式问题'); return; }
  changed(true);
  renderReview();
  toast(`已一键修复 ${fixed} 处格式问题（Ctrl+Z 可撤销）`, { label: '撤销', run: () => commands.undo() });
}

function healthCardHtml(issues) {
  const ctx = { fill: state.fill, geom: state.geom, avail: lib().avail };
  const h = resumeHealth(R(), issues, ctx);
  const hist = activeDoc() ? recordScoreHistory(activeDoc().id, R(), h) : [];
  const badges = typeof resumeBadges === 'function' ? resumeBadges(R(), issues, h, ctx) : [];
  const cls = (sc) => (sc == null ? '' : sc >= 80 ? 'ok' : sc >= 60 ? 'warn' : 'bad');
  const circ = 175.93; // 2 * pi * 28
  const offset = (circ * (1 - Math.max(0, Math.min(100, h.total)) / 100)).toFixed(2);
  const statusTitle = h.capped ? `存在 ${h.blockers} 处必改项` : h.total >= 85 ? '可直接投递水准' : h.total >= 70 ? '建议精修后投递' : '建议先逐条修复';
  const statusSub = h.capped ? '总分封顶 65，先修必改项再投' : `本机五维健康度 · 已达成 ${badges.filter((b) => b.earned).length}/${badges.length} 徽章`;
  const rows = h.dims.map((d) => `<div class="health-row" title="${attr(d.hint)}"><span>${esc(d.label)}</span><div class="health-bar"><i class="${cls(d.score)}" style="width:${d.score == null ? 0 : d.score}%"></i></div><span class="health-num">${d.score == null ? '—' : d.score}</span></div>`).join('');
  const badgeHtml = badges.length
    ? `<div class="badge-strip">${badges.map((b) => `<span class="ach-badge${b.earned ? ' earned' : ''}" title="${attr(b.desc)}"><i>${b.earned ? '✓' : '○'}</i>${esc(b.title)}</span>`).join('')}</div>`
    : '';
  return `<div class="health-card"><div class="health-top"><div class="gauge-wrap" title="本地综合健康度：${h.total}/100"><svg viewBox="0 0 66 66"><circle class="gauge-bg" cx="33" cy="33" r="28"/><circle class="gauge-fg ${cls(h.total)}" cx="33" cy="33" r="28" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/></svg><div class="gauge-num">${h.total}<small>健康度</small></div></div><div class="health-meta"><b>${esc(statusTitle)}</b><span class="muted">${esc(statusSub)}</span><div class="health-acts"><button class="btn mini${state.annotate ? ' on' : ''}" type="button" data-cmd="toggleAnnotate" title="在预览原稿右侧标出批注编号">${state.annotate ? '隐藏批注' : '原稿批注'}</button><button class="btn mini" type="button" data-cmd="atsSim" title="查看招聘系统 ATS 抽取的字段与纯文本流">ATS 模拟</button><button class="btn mini" type="button" data-cmd="reportHtml" title="导出独立离线杂志风 HTML 诊断报告">导出报告</button></div></div></div><div class="health-rows">${rows}</div>${scoreSparklineHtml(hist)}${badgeHtml}</div>`;
}

const BUDGET_PALETTE = ['#1f6b5c', '#2d7a9c', '#5b7290', '#9c6c2d', '#7c5c8a', '#3f7d58', '#a35d4b'];
function budgetBarHtml(b) {
  if (!b) return '';
  const segs = [{ label: '页头', loc: 'profile.name', mm: b.headerMm, pct: b.headerPct, col: BUDGET_PALETTE[0] }]
    .concat((b.sections || []).map((s, idx) => ({ label: s.title || `分区${s.si + 1}`, loc: s.loc, mm: s.mm, pct: s.pct, col: BUDGET_PALETTE[(idx + 1) % BUDGET_PALETTE.length] })))
    .filter((x) => x.mm > 0.5);
  const sum = Math.max(1, segs.reduce((acc, x) => acc + x.mm, 0));
  const totalBase = Math.max(b.totalMm || 282, sum);
  return `<div class="budget-bar" role="img" aria-label="A4 纵向空间分配">${segs.map((x) => `<button type="button" class="budget-seg" data-budget-jump="${attr(x.loc)}" style="width:${(x.mm / totalBase * 100).toFixed(2)}%;background:${x.col}" title="${attr(`${x.label}：${x.mm} mm（占一页 ${x.pct}%），点击跳去编辑`)}"></button>`).join('')}</div>
    <div class="budget-legend">${segs.map((x) => `<button type="button" class="budget-leg" data-budget-jump="${attr(x.loc)}" title="跳到「${attr(x.label)}」"><i style="background:${x.col}"></i><span>${esc(x.label)}</span><b>${x.mm}mm</b><span>(${x.pct}%)</span></button>`).join('')}</div>`;
}
function budgetCardHtml() {
  const b = state.geom && state.geom.budget;
  if (!b) return '';
  const r = R();
  const l = r.layout;
  const hStyle = resolveHeaderStyle(l);
  const pct = Math.round((state.fill || 0) * 100);
  const over = b.overMm > 0;
  const acts = [];
  if (hStyle === 'standard' && b.headerMm >= 22) {
    acts.push(`<button class="btn mini" type="button" data-budget-act="header-compact" title="整合页头：约省 ${Math.max(8, Math.round(b.headerMm - 15))}mm">整合页头</button>`);
    acts.push(`<button class="btn mini" type="button" data-budget-act="header-inline" title="单行页头：约省 ${Math.max(12, Math.round(b.headerMm - 9))}mm">单行页头</button>`);
  } else if (hStyle === 'compact' && (over || pct > 94)) {
    acts.push('<button class="btn mini" type="button" data-budget-act="header-inline" title="压至单行页头再省约 6–8mm">切单行页头</button>');
  }
  if (l.density !== 'ultra' && (over || pct > 94)) acts.push('<button class="btn mini" type="button" data-budget-act="density-ultra">开极密间距</button>');
  acts.push('<button class="btn mini" type="button" data-cmd="quickTailor">极速裁切板…</button>');
  if (over) acts.push('<button class="btn mini primary" type="button" data-cmd="autofit">一键压回一页</button>');
  const stat = over
    ? `<span class="badge warn">超出 ${b.overMm} mm</span>`
    : `<span class="badge ${pct < 82 ? 'low' : 'ok'}">${b.usedMm} / ${b.totalMm} mm · ${pct}%</span>`;
  return `<div class="budget-card" id="budgetCard"><div class="budget-head"><b>A4 空间预算</b>${stat}</div>${budgetBarHtml(b)}<div class="budget-acts">${acts.join('')}</div></div>`;
}

function applyBudgetQuickAct(act) {
  if (refuseReadonly()) return;
  const l = R().layout;
  if (act === 'header-compact') { l.headerStyle = 'compact'; changed(false); toast('已切换「页头·整合」压缩页头（Ctrl+Z 可撤销）'); }
  else if (act === 'header-inline') { l.headerStyle = 'inline'; changed(false); toast('已切换「页头·单行」极限页头（Ctrl+Z 可撤销）'); }
  else if (act === 'density-ultra') { l.density = 'ultra'; delete l.lineHeight; changed(false); toast('已开启「极密」间距档（Ctrl+Z 可撤销）'); }
  else if (act === 'tight-margin') { l.marginT = 5; l.marginB = 5.5; l.marginX = 8; changed(false); toast('已将页边距收至安全下限（上 5 / 下 5.5 / 左右 8 mm，Ctrl+Z 可撤销）'); }
  if (state.editorMode === 'free') renderEditor();
}

function tailorPlanHtml(r) {
  const b = state.geom && state.geom.budget;
  if (!b || (b.overMm <= 0 && (state.fill || 0) < 0.94)) return '';
  const plans = planOnePageStrategies(r, state.geom);
  if (!plans.length) return '';
  const heading = b.overMm > 0
    ? `一页达标建议（需再省 ${b.overMm} mm，以下方案均可 Ctrl+Z 撤销）`
    : '版面接近满页，可选轻量省空间方案';
  return `<div class="fit-plan-box"><div class="fit-plan-h"><b>${heading}</b></div>${plans.map((p) => {
    let actAttr = `data-budget-act="${p.id}"`;
    let btnTxt = '一键应用';
    if (p.id === 'widow-first') { actAttr = `data-plan-widow="${attr(p.loc)}" data-plan-tail="${p.tail}"`; btnTxt = '去删孤行'; }
    else if (p.id === 'hide-entry') { actAttr = `data-plan-hide="${p.si}:${p.ei}"`; btnTxt = '隐藏此段'; }
    return `<div class="fit-plan-row"><div class="grow"><b>${esc(p.title)}</b>${p.canSolve ? ' <span class="pill tone-green">一步达标</span>' : ''}<div class="muted">${esc(p.cost)} · 预计省约 <b>${p.saveMm} mm</b></div></div><button type="button" class="btn mini${p.canSolve ? ' primary' : ''}" ${actAttr}>${btnTxt}</button></div>`;
  }).join('')}</div>`;
}

function renderTailorDlg() {
  const body = $('tailorBody');
  if (!body || !state.library) return;
  const r = R();
  const l = r.layout;
  const b = state.geom && state.geom.budget;
  const pct = state.fill != null ? Math.round(state.fill * 100) : 0;
  const over = b && b.overMm > 0;
  const hStyle = resolveHeaderStyle(l);
  const secMap = new Map();
  const entryMap = new Map();
  if (b && b.sections) {
    b.sections.forEach((sb) => {
      secMap.set(sb.si, sb);
      sb.entries.forEach((eb) => entryMap.set(`${sb.si}:${eb.ei}`, eb));
    });
  }
  const bar = `<div class="tailor-bar"><div><b>当前 A4 占用：</b><span class="badge ${over ? 'warn' : pct < 82 ? 'low' : 'ok'}">${over ? `超出一页 ${b.overMm} mm（${pct}%）` : `${pct}%（${b ? `${b.usedMm}/${b.totalMm} mm` : '—'}）`}</span></div><div class="row"><button type="button" class="btn mini${hStyle === 'compact' ? ' on' : ''}" data-budget-act="header-compact">页头·整合</button><button type="button" class="btn mini${hStyle === 'inline' ? ' on' : ''}" data-budget-act="header-inline">页头·单行</button><button type="button" class="btn mini${l.density === 'ultra' ? ' on' : ''}" data-budget-act="density-ultra">极密</button></div></div>${b ? `<div style="margin-bottom:12px">${budgetBarHtml(b)}</div>` : ''}${tailorPlanHtml(r)}`;
  const secs = r.sections.map((s, si) => {
    const sb = secMap.get(si);
    const secStat = sb ? `<span class="tailor-mm">${sb.mm} mm · ${sb.pct}%</span>` : '<span class="tailor-mm">未渲染</span>';
    const moveBtns = `<button type="button" class="btn mini ghost" data-tailor-sec-move="${si}:-1" ${si === 0 ? 'disabled' : ''}>↑</button><button type="button" class="btn mini ghost" data-tailor-sec-move="${si}:1" ${si === r.sections.length - 1 ? 'disabled' : ''}>↓</button>`;
    if (s.kind === 'lines') {
      const shownN = s.lines.filter(shownItem).length;
      return `<div class="tailor-sec"><div class="tailor-sec-h"><span class="grow">${esc(s.title)}</span>${secStat}${moveBtns}</div><div class="tailor-row"><span class="grow muted">共 ${s.lines.length} 行技能 / 清单（当前显示 ${shownN} 行）</span><button type="button" class="btn mini" data-tailor-jump="sections.${si}.title">去编辑</button></div></div>`;
    }
    const rows = s.entries.map((e, ei) => {
      const eb = entryMap.get(`${si}:${ei}`);
      const shownB = e.bullets.filter(shownItem).length;
      const label = [e.org || '未命名', e.role].filter(Boolean).join(' · ');
      const mmTag = e.hidden ? '<span class="tailor-mm">已隐藏（不印）</span>' : eb ? `<span class="tailor-mm">${eb.mm} mm · ${eb.pct}%</span>` : '<span class="tailor-mm">空白</span>';
      return `<label class="tailor-row${e.hidden ? ' is-off' : ''}"><input type="checkbox" class="tailor-chk" data-tailor-entry="${si}:${ei}" ${e.hidden ? '' : 'checked'}><span class="grow"><b>${esc(label)}</b>${e.bullets.length ? ` <span class="muted">(${shownB}/${e.bullets.length} 条要点)</span>` : ''}</span>${mmTag}<button type="button" class="btn mini ghost" data-tailor-jump="sections.${si}.entries.${ei}.org">编辑</button></label>`;
    }).join('');
    return `<div class="tailor-sec"><div class="tailor-sec-h"><span class="grow">${esc(s.title)}</span>${secStat}${moveBtns}</div>${rows || '<div class="tailor-row muted">暂无经历</div>'}</div>`;
  }).join('');
  body.innerHTML = `${bar}${secs}<p class="hint" style="margin-top:4px">勾选取消隐藏只影响本份简历的打印与导出，内容与面试备注会完整保留；所有操作均支持 Ctrl+Z 撤销。</p>`;
}

function renderLint(issues) {
  const n = (lv) => issues.filter((i) => i.level === lv).length;
  const openN = issues.filter((i) => !state.checkedIssues.has(`${i.level}|${i.loc}|${i.msg}`)).length;
  const f = state.lintFilter || 'all';
  const shown = issues.filter((i) => {
    if (f === 'all') return true;
    if (f === 'open') return !state.checkedIssues.has(`${i.level}|${i.loc}|${i.msg}`);
    return i.level === f;
  });
  const fixableN = issues.filter((i) => i.fix).length;
  const widows = (state.fill > 1.0 && state.geom && Array.isArray(state.geom.widows))
    ? state.geom.widows.slice().sort((a, b) => a.chars - b.chars).slice(0, 3) : [];
  const widowBox = widows.length
    ? `<div class="widow-box"><div class="row"><b>一页压行建议（当前超出约 ${Math.ceil((state.fill - 1) * printableMm(R().layout))} mm）</b><span class="grow"></span><button class="btn mini" type="button" data-cmd="autofit">自动一页</button></div><div class="hint" style="margin-top:2px">以下条目最后一行只多出几个字，删掉即可直接省一整行，不必缩字号：</div>${widows.map((w) => `<div class="widow-row"><span class="grow" title="${attr(w.text)}">${esc(widowWhere(R(), w.loc))} · 末尾「${esc(w.text)}」</span><button class="btn mini primary" type="button" data-loc="${attr(w.loc)}" data-tail="${w.chars}">删 ${w.chars} 字省 1 行</button></div>`).join('')}</div>`
    : '';
  const batchBar = fixableN >= 2 ? `<div class="batch-fix"><span>检测到 <b>${fixableN}</b> 处可自动修正的机械格式问题</span><button class="btn mini primary" type="button" data-batch-fix="1">一键修复</button></div>` : '';
  const filters = issues.length ? `<div class="lint-filters" role="group" aria-label="按级别筛选体检项">${[['all', `全部 ${issues.length}`], ['error', `必改 ${n('error')}`], ['warn', `建议 ${n('warn')}`], ['info', `提醒 ${n('info')}`], ['open', `未核对 ${openN}`]].map(([k, lb]) => `<button type="button" class="lf-btn${f === k ? ' on' : ''}" data-lint-filter="${k}">${lb}</button>`).join('')}</div>` : '';
  $('pane-lint').innerHTML = `${todayHtml()}${healthCardHtml(issues)}${budgetCardHtml()}<div class="sub-title" style="margin-top:0">简历体检</div><div class="summary"><span><b>${n('error')}</b>必改</span><span><b>${n('warn')}</b>建议</span><span><b>${n('info')}</b>提醒</span></div>
    ${widowBox}${batchBar}${filters}
    ${shown.length ? issueList(shown, true) : issues.length ? '<p class="hint">当前筛选条件下没有条目，点「全部」查看其余项。</p>' : '<p class="hint">没有发现问题。这里只查格式和明显问题，内容是否真实、能否经得起追问，还要靠你自己和「面试准备」。</p>'}
    ${skimHtml()}
    <p class="hint">点一条问题会跳到对应位置；勾选左侧复选框可记录本次核对进度。规则只在本机运行。</p>`;
  if (typeof syncStudioRail === 'function') syncStudioRail();
}

/* ---------- HR 扫一眼：6 秒里看得到什么 ----------
 * 招聘方第一遍只扫：公司和岗位、加粗的字、小标题。每段经历扫完能记住的那个结果，就是这份简历的“钩子”。
 * 「HR 视角」把预览里没加粗的正文淡掉，自己看一遍就知道 HR 第一眼读到了什么。 */
function skimHtml() {
  const r = R();
  const st = skimStats(r);
  if (st.bulletN < 3) return '';
  const rows = st.entries.map((e) => {
    const res = e.result ? `<span class="sk-res">${esc(e.result)}</span>` : e.unboldResult ? `<span class="sk-miss">有结果没加粗：${esc(e.unboldResult)}</span>` : '<span class="sk-miss">没有能一眼看到的结果</span>';
    return `<div class="sk-row" data-loc="${attr(e.loc)}"><b>${esc(e.name)}${e.role ? `<span class="muted" style="font-weight:400"> · ${esc(trimText(e.role, 16))}</span>` : ''}</b><span>${res}${e.terms.length ? `<small class="muted">　${esc(e.terms.join(' · '))}</small>` : ''}</span></div>`;
  }).join('');
  const hooked = st.entries.filter((e) => e.result).length;
  return `<div class="skim-card"><div class="row"><b>HR 扫一眼（约 6 秒）</b><span class="muted">　${hooked}/${st.entries.length} 段经历有加粗的结果 · 加粗占 ${st.boldPct}% · 小标题 ${st.labeled}/${st.bulletN}</span><span class="grow"></span><button class="btn mini${state.skim ? ' on' : ''}" type="button" data-cmd="skim" title="预览里把没加粗的正文淡掉：HR 第一眼只读到剩下这些">${state.skim ? '退出 HR 视角' : 'HR 视角看预览'}</button></div>
    ${rows}<p class="hint" style="margin:4px 0 0">招聘方第一遍只看公司、岗位、小标题和加粗的字。每段经历最好有一个加粗的结果（数字 + 变化），加粗只留结果和一两个关键技术名，别超过三四成。</p></div>`;
}

/* ---------- JD 匹配里的三块：我的到岗条件、投递话术、投过的岗位都在要什么 ---------- */
const todayStr = () => localDay(Date.now());
/** 我的到岗条件：每周几天、能实习几个月、最早哪天到岗（所有简历共用，填一次）。 */
function availRowHtml() {
  const a = lib().avail || normAvail({});
  return `<div class="avail-row" title="属于你这个人、所有简历共用：硬门槛据此直接判断，投递话术据此填空"><b>我的到岗条件</b><span>每周 <input type="number" min="1" max="7" data-avail="days" value="${a.days || ''}" placeholder="?" aria-label="每周能来几天"> 天</span><span>可实习 <input type="number" min="1" max="36" data-avail="months" value="${a.months || ''}" placeholder="?" aria-label="能实习几个月"> 个月</span><span>最早 <input type="date" data-avail="start" value="${a.start}" aria-label="最早哪天到岗"> 到岗</span></div>`;
}
/** 投递话术：Boss 打招呼、邮件、找人内推。折叠着不算（每份要匹配一遍 JD、核对一遍备注口径），点开才拼。 */
function pitchHtml(r) {
  const head = `<summary><b>投递话术</b>：Boss 打招呼 · 邮件投递 · 找人内推<span class="muted">（按这份 JD 和你的简历拼好，复制就能发）</span></summary>`;
  if (!state.pitchOpen) { state.pitch = null; return `<details class="pitch">${head}</details>`; }
  const { drafts, facts } = pitchDrafts(r, r.target.jd, lib().avail);
  state.pitch = drafts;
  // 填的到岗条件达不到 JD 的（每周 3 天 vs 要 4 天）：话术照实写，但先提醒一句
  const gaps = facts.conds.filter((c) => c.status === 'no');
  const card = (d) => {
    const over = d.limit && d.count > d.limit;
    const canFile = d.fromJd && d.fromJd.file && d.fileName !== exportFileName(r) && !/【待填/.test(d.fileName);
    return `<div class="pitch-card" data-pitch-key="${d.key}">
      <div class="pitch-head"><b>${esc(d.title)}</b><span class="${over ? 'bad' : 'muted'}">${d.count}${d.limit ? ` / ${d.limit}` : ''} 字</span><span class="grow"></span>${d.subject ? `<button class="btn mini" type="button" data-pitch-copy="${d.key}:subject">复制标题</button>` : ''}<button class="btn mini primary" type="button" data-pitch-copy="${d.key}">复制${d.subject ? '正文' : ''}</button></div>
      <div class="hint">${esc(d.tip)}</div>
      ${d.subject ? `<div class="pitch-sub"><span class="muted">标题</span><span class="grow">${esc(d.subject)}</span></div><div class="pitch-sub"><span class="muted">附件</span><span class="grow">${esc(d.fileName)}.pdf${d.fromJd.file ? '<small class="muted">（按 JD 要求的命名）</small>' : ''}</span>${canFile ? '<button class="btn mini" type="button" data-pitch-file="1" title="导出 PDF 时就用这个文件名（可撤销）">导出时用这个名字</button>' : ''}</div>` : ''}
      <pre class="pitch-text">${esc(d.text)}</pre>
      ${d.todo.length ? `<div class="pitch-todo">还有 ${d.todo.length} 处【待填】：${esc(d.todo.join('、'))}${d.todo.some((t) => /每周|实习几个月|到岗|实习时长/.test(t)) ? '。每周天数、实习时长、到岗在上面「我的到岗条件」里填一次，三份都会带上' : ''}</div>` : ''}
      ${d.risks.length ? `<div class="speech-audit">${d.risks.map((x) => `<div class="sa sa-warn"><span class="sa-dot">!</span><span class="grow">${esc(x)}</span></div>`).join('')}</div>` : ''}
    </div>`;
  };
  const gapHtml = gaps.length ? `<div class="pitch-todo">话术是照实写的，但有 ${gaps.length} 条硬门槛达不到：${esc(gaps.map((c) => `${c.kind}（JD：${c.need}）`).join('、'))}。发之前想好怎么说明，或者先问 HR 能不能商量。</div>` : '';
  return `<details class="pitch" open>${head}${gapHtml}${drafts.map(card).join('')}<p class="hint">只用简历里写了的事实：学校专业、和 JD 最相关的那段经历和它的结果、JD 要且你在经历里真做过的技能；备注里标了 ⚠ 的说法、找不到出处的数不往里放。发之前通读一遍，改成你自己的语气。</p></details>`;
}
/** 投过的岗位（「投递」里记了 JD 的）加上当前这份：几个岗位要、简历写没写。两份以上才出。 */
function demandHtml(r) {
  const jds = lib().apps.filter((a) => a.jd.trim()).map((a) => ({ name: [a.company, a.role].filter(Boolean).join(' · ') || '未命名投递', jd: a.jd }));
  if (r.target.jd.trim()) jds.unshift({ name: '当前 JD', jd: r.target.jd });
  const key = `${contentText(r)}\u0001${JSON.stringify(lib().avail || {})}\u0001${jds.map((x) => `${x.name}\u0002${x.jd}`).join('\u0003')}`;
  if (!state.demand || state.demand.key !== key) state.demand = { key, d: jdDemand(r, jds, lib().avail) };
  const d = state.demand.d;
  if (d.n < 2) return '';
  // “好几个岗位都要”：至少 2 个、且不少于三成（投了 10 个，只有 2 个要的不算“都要”）
  const often = (t) => t.core >= Math.max(2, Math.ceil(d.n * 0.3));
  const chip = (t) => `<span class="chip ${t.status}" title="${attr(`${t.core} 个岗位当硬要求${t.bonus ? `、${t.bonus} 个写“优先”` : ''}：${t.who.join('、')}${t.via ? `（你写了同类 ${t.via}）` : ''}`)}">${esc(t.name)}<small>${t.core}/${d.n}</small></span>`;
  const pick = (st, n) => d.terms.filter((t) => !t.basic && often(t) && st.includes(t.status)).slice(0, n);
  const miss = pick(['missing'], 10);
  const sim = pick(['similar', 'hidden'], 8);
  const have = pick(['covered'], 10);
  const basic = d.terms.filter((t) => t.basic && t.core + t.bonus >= 2).slice(0, 8);
  const conds = d.conds.map((c) => `<span class="chip ${c.no ? 'missing' : c.ask ? 'q' : 'covered'}">${esc(c.kind)} ${c.n}/${d.n}${c.no ? `（${c.no} 个不满足）` : ''}</span>`).join('');
  const row = (title, list) => (list.length ? `<div class="sub-title sm">${title}</div><div class="chips">${list.map(chip).join('')}</div>` : '');
  return `<div class="sub-title">你投的 ${d.n} 个岗位都在要什么</div>
    <p class="hint" style="margin-top:0">把「投递」里记了 JD 的岗位${r.target.jd.trim() ? '和当前这份' : ''}各匹配一遍，数字是“几个岗位当硬要求 / 一共几个”。鼠标停在标签上看是哪几家。</p>
    ${row('简历里没有、好几个岗位都要（真做过就补进对应经历；没做过，这就是下一步最值得学的）', miss)}
    ${row('写了同类 / 只在隐藏的经历里（面试讲清异同，或者把那段经历放出来）', sim)}
    ${row('简历写了、岗位都要（放到每段经历前面，面试准备好讲）', have)}
    ${row('面试常考的基础', basic)}
    ${conds ? `<div class="sub-title sm">硬门槛被问到的次数</div><div class="chips">${conds}</div>` : ''}
    ${!miss.length && !sim.length && have.length ? '<p class="hint">多个岗位都要的，你的简历都写到了。</p>' : ''}`;
}

function renderJd() {
  const r = R();
  const box = $('jdResult');
  if (!r.target.jd.trim()) {
    box.innerHTML = `<p class="hint">粘贴 JD 后，这里会列出岗位提到的技能词（技术、工具、产品 / 运营 / 设计方法）和学历、届别、每周天数这类硬门槛，标出你的简历有没有写到，并拼好投递话术（Boss 打招呼、邮件、找人内推）。</p>${demandHtml(r)}`;
    return;
  }
  const m = matchJd(r, r.target.jd);
  const core = m.terms.filter((t) => !t.bonus && !t.basic && !t.noise);
  const noise = m.terms.filter((t) => t.noise);
  const focus = jdFocus(r, r.target.jd);
  const top = bulletIndex(r).map((b, k) => ({ b, k, h: jdHits(b, focus) })).filter((x) => x.h.length).sort((x, y) => y.h.length - x.h.length || x.k - y.k).slice(0, 5);
  const group = (list, ...st) => list.filter((t) => st.includes(t.status));
  const chip = (t) => {
    const depthLabel = t.depth === 'strong' ? '强·带结果' : t.depth === 'used' ? '经历应用' : t.depth === 'skill_only' ? '仅技能栏' : '';
    const note = t.status === 'alt' ? `（写了 ${t.via}，满足“其一”）`
      : t.status === 'similar' ? `（写了同类 ${t.via}）`
      : t.status === 'covered' ? (t.via ? `（${t.via}${depthLabel ? ` · ${depthLabel}` : ''}）` : depthLabel ? `（${depthLabel}）` : '')
      : '';
    const cls = t.status === 'covered'
      ? (t.depth === 'strong' ? 'ev-strong' : t.depth === 'skill_only' ? 'ev-skill' : 'ev-used')
      : t.status;
    return `<span class="chip ${cls}" data-jd-term="${attr(t.name)}" style="cursor:pointer" title="${attr(`${t.name}${note}（点一下在简历中查找）`)}">${esc(t.name)}${note ? `<small>${esc(note)}</small>` : ''}</span>`;
  };
  const chips = (list, empty = '无') => (list.length ? `<div class="chips">${list.map(chip).join('')}</div>` : `<p class="hint">${empty}</p>`);
  const pct = m.total ? Math.round((m.covered / m.total) * 100) : 0;
  const bonus = m.terms.filter((t) => t.bonus && !t.basic);
  const basic = m.terms.filter((t) => t.basic);
  // 硬门槛（学历、届别、每周天数、实习时长、语言、证书、作品集）：放最上面——不满足的话技术词再全也过不了筛选
  const conds = jdConditions(r, r.target.jd, Object.assign({ today: todayStr() }, lib().avail));
  const condTag = { ok: ['covered', '满足'], no: ['missing', '不满足'], ask: ['q', '先想好'] };
  // 我的到岗条件：JD 问了每周几天 / 实习多久 / 到岗，或者是实习岗、或者已经填过，就放在硬门槛下面
  const av = lib().avail || {};
  const showAvail = conds.some((c) => /每周天数|实习时长|到岗/.test(c.kind)) || /实习/.test(`${r.target.role}\n${r.target.jd}`) || av.days || av.months || av.start;
  const condHtml = conds.length || showAvail ? `<div class="sub-title">硬门槛（HR 先看这些）</div>${conds.map((c) => `<div class="cond cond-${c.status}"><span class="chip ${condTag[c.status][0]}">${condTag[c.status][1]}</span><b>${esc(c.kind)}</b><span class="grow">${esc(c.need)}<span class="muted">　${esc(c.why)}</span></span></div>`).join('')}${showAvail ? availRowHtml() : ''}` : '';
  const heroHtml = `<div class="jd-hero"><div class="jd-kpi ${pct >= 75 ? 'strong' : pct >= 50 ? '' : 'warn'}"><b>${m.total ? `${pct}%` : '—'}</b><span>表面覆盖 ${m.total ? `${m.covered}/${m.total}` : '无核心词'}</span></div><div class="jd-kpi ${m.evidenceScore >= 75 ? 'strong' : m.evidenceScore >= 50 ? '' : 'warn'}"><b>${m.total ? `${m.evidenceScore}%` : '—'}</b><span>经历印证度（按结果加权）</span></div></div>`;
  box.innerHTML = `${heroHtml}${condHtml}${pitchHtml(r)}<div class="row" style="margin:8px 0 4px"><span class="sub-title" style="margin:0">证据深度进度</span><span class="grow"></span><button class="btn mini" type="button" data-jd-fork="1" title="复制当前简历为该岗位专属版本，并自动按此 JD 将最相关要点排到各段前面（原主简历不受影响）">派生专属版本</button><button class="btn mini accent-soft" type="button" data-jd-ai="1" title="按这份 JD 生成定向改写提示词或直连改写">按此 JD 定向 AI 改写</button></div><div class="meter"><i style="width:${m.total ? m.evidenceScore : 0}%"></i></div>
    <p class="hint" style="margin-top:2px">按证据深度加权：正文应用且带结果（100%）＞ 经历实际应用（75%）＞ 仅列在技能栏（25%）。${m.skillOnlyCount ? `有 <b>${m.skillOnlyCount}</b> 项核心技能只挂在技能栏，建议在真实用过的项目里补出动作与结果。` : ''}</p>
    <div class="sub-title">简历已写到</div>${chips(group(core, 'covered', 'alt'))}
    ${group(core, 'similar').length ? `<div class="sub-title">写了同类（面试讲异同、迁移成本）</div>${chips(group(core, 'similar'))}` : ''}
    ${group(core, 'hidden').length ? `<div class="sub-title">只在本份隐藏的经历里</div>${chips(group(core, 'hidden'))}` : ''}
    <div class="sub-title">简历里没有</div>${chips(group(core, 'missing'))}
    ${noise.length ? `<div class="sub-title">没认出来的英文词（多半是普通词，不算进覆盖率）</div>${chips(noise)}` : ''}
    ${top.length ? `<div class="sub-title">和这份 JD 最相关的要点</div>${top.map((x) => `<div class="issue" data-loc="${attr(`${x.b.base}.text`)}"><span class="lv info">${x.h.length} 项</span><span>${esc(x.b.org)} · ${esc(x.b.label || trimText(plain(x.b.text), 16))}<small class="hint">（JD 要 ${esc(x.h.join('、'))}）</small></span></div>`).join('')}
      <div class="row" style="margin:6px 0 2px;gap:8px;align-items:center"><button class="btn mini" data-cmd="jdSort" title="每段经历里，提到 JD 技术越多的要点越靠前；项目简介保持第一条。可撤销">把相关要点排到各段前面</button><span class="hint">面试官和 HR 先读每段的前一两条</span></div>` : ''}
    ${bonus.length ? `<div class="sub-title">加分项（JD 写“优先 / 加分”）</div>${chips(bonus)}` : ''}
    ${basic.length ? `<div class="sub-title">面试会考的基础（不用硬写进简历，准备好讲）</div>${chips(basic)}` : ''}
    <p class="hint">缺的词只在你真实做过时补进对应经历；没做过就准备好面试时怎么说明了解程度，不要为了覆盖率硬塞。</p>
    ${m.requirements.length ? `<div class="sub-title">JD 里的要求</div>${m.requirements.map((q) => `<div class="req">${esc(q.line)}${q.terms.length ? `<div class="chips" style="margin:4px 0 0">${q.terms.map((name) => { const t = m.terms.find((x) => x.name === name); return `<span class="chip ${t ? t.status : 'q'}">${esc(name)}</span>`; }).join('')}</div>` : ''}</div>`).join('')}` : ''}
    ${demandHtml(r)}`;
}
// 投递话术的展开状态（JD 面板经常整块重画）；展开时才拼话术
$('pane-jd').addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (!d.matches || !d.matches('details.pitch')) return;
  if (!!state.pitchOpen === d.open) return;
  state.pitchOpen = d.open;
  if (d.open) renderJd();
}, true);
// 我的到岗条件：改完（失焦 / 回车 / 选日期）存进简历库，重画硬门槛和话术
$('pane-jd').addEventListener('change', (ev) => {
  const el = ev.target.closest && ev.target.closest('[data-avail]');
  if (!el) return;
  const a = Object.assign({}, lib().avail || {});
  a[el.dataset.avail] = el.dataset.avail === 'start' ? el.value : Number(el.value);
  lib().avail = normAvail(a);
  persist();
  renderJd();
  const v = lib().avail;
  toast(v.days || v.months || v.start ? `已记下：${[v.days && `每周 ${v.days} 天`, v.months && `可实习 ${v.months} 个月`, v.start && `最早 ${v.start} 到岗`].filter(Boolean).join('，')}（所有简历共用）` : '已清空到岗条件');
});

function renderApply() {
  // 网申要填真实信息：脱敏只管预览和导出，这里永远是原文（否则会把 155****7501 复制进网申表）
  const r = R();
  const p = r.profile;
  const isoYm = (s) => (/^\d{4}\.\d{2}$/.test(s) ? s.replace('.', '-') : s);
  const school = (r.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title)) || { entries: [] }).entries[0];
  const basics = [
    ['姓名', p.name], ['电话', p.phone], ['邮箱', p.email], ['城市', p.city],
    ['学校', school ? school.org : ''], ['专业 / 学历', school ? school.role : ''],
    ['入学时间', school ? isoYm(school.start) : ''], ['毕业时间', school ? isoYm(school.end) : ''],
    ['主页', p.homepage],
  ].filter(([, v]) => v);
  const items = applicationFields(r);
  const total = basics.length + items.reduce((n, it) => n + it.fields.length, 0);
  const doneN = [...state.applyCopied].length;
  const fieldRow = (key, k, v, chars) => {
    const done = state.applyCopied.has(key);
    return `<div class="apply-field${done ? ' is-copied' : ''}"><span class="k"><span>${esc(k)}</span>${chars ? `<small class="apply-chars">${chars} 字</small>` : ''}</span><span class="v">${esc(v)}</span><button class="btn mini${done ? ' copied' : ''}" data-copy="${attr(v)}" data-apply-key="${attr(key)}">${done ? '已复制 ✓' : '复制'}</button></div>`;
  };
  $('pane-apply').innerHTML = `<div class="apply-bar"><span>网申进度 <b>${Math.min(doneN, total)} / ${total}</b> 项</span><span class="grow"></span><button class="btn mini" type="button" data-apply-plain="1" title="复制无 Markdown 符号的整份纯文本简历">复制纯文本全文</button>${doneN ? '<button class="btn mini ghost" type="button" data-apply-reset="1">重置进度</button>' : ''}</div>
    <p class="hint" style="margin-top:0">日期已转为常见网申格式（YYYY-MM），多行描述附带字数统计；点击复制后会标记「已复制 ✓」防止切窗漏填。${state.mask ? '<b>脱敏开着，但这里复制的是真实信息。</b>' : ''}</p>
    <div class="apply-item"><b>基本信息</b>${basics.map(([k, v]) => fieldRow(`basic:${k}`, k, v, 0)).join('')}</div>
    ${items.map((it, idx) => `<div class="apply-item"><b>${esc(it.section)}｜${esc(it.title)}</b>${it.fields.map((f) => fieldRow(`${idx}:${f.label}`, f.label, f.value, f.chars || 0)).join('')}</div>`).join('')}`;
}

function setTab(tab) {
  if (!$(`pane-${tab}`)) return;
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('active', p.id === `pane-${tab}`));
  if (typeof syncStudioRail === 'function') syncStudioRail();
}

document.querySelector('.tabs').addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-tab]');
  if (!t) return;
  setTab(t.dataset.tab);
  savePrefs();
  renderAssistant();
});

$('panel').addEventListener('click', async (ev) => {
  const bAct = ev.target.closest('[data-budget-act]');
  if (bAct) { applyBudgetQuickAct(bAct.dataset.budgetAct); return; }
  const bJump = ev.target.closest('[data-budget-jump]');
  if (bJump) { locate(bJump.dataset.budgetJump); return; }
  const fnPre = ev.target.closest('[data-fn-preset]');
  if (fnPre) {
    if (refuseReadonly()) return;
    const nextName = buildFileNamePreset(R(), fnPre.dataset.fnPreset);
    R().target.fileName = nextName;
    changed(false);
    toast(`导出文件名已设为「${nextName}.pdf」（Ctrl+Z 可撤销）`);
    return;
  }
  // 投递话术：复制正文 / 标题；JD 要求的简历命名 → 导出文件名
  const pc = ev.target.closest('[data-pitch-copy]');
  if (pc) {
    const [k, part] = pc.dataset.pitchCopy.split(':');
    const d = (state.pitch || []).find((x) => x.key === k);
    if (!d) return;
    const ok = await copyText(part === 'subject' ? d.subject : d.text);
    toast(ok ? `已复制${part === 'subject' ? '邮件标题' : `「${d.title}」`}${d.todo.length ? `；还有 ${d.todo.length} 处【待填】，发之前改掉` : ''}` : '没能复制：选中文字后按 Ctrl+C');
    return;
  }
  if (ev.target.closest('[data-pitch-file]')) {
    const d = (state.pitch || []).find((x) => x.key === 'mail');
    if (!d) return;
    R().target.fileName = d.fileName;
    changed(true);
    renderJd();
    toast(`导出 PDF 时用「${d.fileName}.pdf」（可撤销）`);
    return;
  }
  if (ev.target.closest('[data-apply-plain]')) {
    await copyAndTell(resumePlainText(R(), { mask: false }), '已复制整份纯文本简历（真实信息，无 Markdown 符号）');
    return;
  }
  if (ev.target.closest('[data-apply-reset]')) {
    state.applyCopied.clear();
    renderApply();
    toast('已重置本次网申复制进度');
    return;
  }
  const copy = ev.target.closest('[data-copy]');
  if (copy) {
    const ok = await copyAndTell(copy.dataset.copy, '已复制');
    if (ok && copy.dataset.applyKey) {
      state.applyCopied.add(copy.dataset.applyKey);
      renderApply();
    }
    return;
  }
  const next = ev.target.closest('[data-next]');
  if (next) { runNext(Number(next.dataset.next)); return; }
  const done = ev.target.closest('[data-rework-done]');
  if (done) { markReworkDone(done.dataset.reworkDone); return; }
  const tpl = ev.target.closest('[data-memo-template]');
  if (tpl) { fillMemoTemplate(tpl.dataset.memoTemplate); return; }
  const coach = ev.target.closest('[data-coach]');
  if (coach) { const [appId, qid] = coach.dataset.coach.split(':'); openCoach({ mode: 'review', appId, qid }); return; }
  const bank = ev.target.closest('[data-bank]');
  if (bank) { startPractice({ bank: bank.dataset.bank }); return; }
  // 复习题：练到期的 / 练这一轮 / 移除这一轮 / 展开全部
  const dr = ev.target.closest('[data-drill]');
  if (dr) { startPractice({ drills: '*' }); return; }
  if (ev.target.closest('[data-drill-jd]')) { startPractice({ drills: 'jd' }); return; }
  const drs = ev.target.closest('[data-drill-src]');
  if (drs) { startPractice({ drills: drs.dataset.drillSrc }); return; }
  const drd = ev.target.closest('[data-drill-del]');
  if (drd) { removeDrills(drd.dataset.drillDel); return; }
  if (ev.target.closest('[data-drills-all]')) { state.drillsAll = !state.drillsAll; renderAssistant(); return; }
  if (ev.target.closest('[data-bank-all]')) { state.bankAll = !state.bankAll; renderAssistant(); return; }
  const app = ev.target.closest('[data-app]');
  if (app) { openApp(app.dataset.app, false); return; }
  const tp = ev.target.closest('[data-topic]');
  // （技术点展开 / 收起记在 state.openTopics：面板每次重画时恢复）
  if (tp) { startPractice({ topic: tp.dataset.topic }); return; }
  if (ev.target.closest('[data-topics-all]')) { state.topicsAll = !state.topicsAll; renderAssistant(); return; }
  // 放在 data-app 之后：日程行里的「记录」带 data-app，点它开投递记录；点行的其他地方开速览
  const brief = ev.target.closest('[data-brief]');
  if (brief) { openBriefFor(brief.dataset.brief); return; }
  if (ev.target.closest('[data-jd-fork]')) { forkResumeForJd(); return; }
  if (ev.target.closest('[data-jd-ai]')) {
    openAi('resume');
    if ($('aiTask') && !$('aiTask').querySelector('option[value="jd"]').disabled) { $('aiTask').value = 'jd'; refreshAiPrompt(); }
    return;
  }
  const jdt = ev.target.closest('[data-jd-term]');
  if (jdt) { openFind(); $('findInput').value = jdt.dataset.jdTerm; findIndex = 0; renderFind(); return; }
  const lf = ev.target.closest('[data-lint-filter]');
  if (lf) { state.lintFilter = lf.dataset.lintFilter; renderLint(state.lastIssues || []); return; }
  if (ev.target.closest('[data-batch-fix]')) { batchFixLint(); return; }
  const fx = ev.target.closest('[data-fix]');
  if (fx) { applyLintFix(fx.dataset.fix); return; }
  const mo = ev.target.closest('[data-memo-open]');
  if (mo) { openMemoAt(mo.dataset.memoOpen); return; }
  const me = ev.target.closest('[data-memo-edit]');
  if (me) { editPhraseAt(me.dataset.memoEdit, me.dataset.sel); return; }
  const ak = ev.target.closest('[data-memo-ack]');
  if (ak) { ackMemoAt(ak.dataset.memoAck); return; }
  const chk = ev.target.closest('.issue-chk[data-issue-chk]');
  if (chk) {
    ev.stopPropagation();
    const k = chk.dataset.issueChk;
    if (chk.checked) state.checkedIssues.add(k); else state.checkedIssues.delete(k);
    const row = chk.closest('.issue');
    if (row) row.classList.toggle('checked-off', chk.checked);
    renderAnnotations();
    return;
  }
  const item = ev.target.closest('[data-loc]');
  if (item && item.dataset.loc) { locate(item.dataset.loc); if (item.dataset.tail) selectTail(item.dataset.loc, Number(item.dataset.tail)); }
});

function selectAll(path) {
  const el = editorEl.querySelector(`[data-path="${path}"]`);
  if (el && el.select) el.select();
}

/**
 * 「改正文」：跳到那条要点，把备注 ⚠ 点名的原句（或找不到出处的数）选中——直接输入新的写法。
 * 比对时跳过空格、**加粗** / `代码` 标记和引号（备注里写的是“省 25k+ tokens”，正文是“**省 25k+ tokens**”）；
 * 选区落在标记里面，打字只换字、不把加粗删坏。找不到（已经改过了）就只跳过去并说明。
 */
function editPhraseAt(loc, phrase) {
  locate(loc);
  if (!selectPhrase(loc, phrase)) { toast(`这条里已经找不到「${trimText(phrase || '', 30)}」，可能已经改过了`); return; }
  toast(`已选中「${trimText(phrase, 30)}」：直接输入新的写法；改完记得把备注里那行 ⚠ 删掉或改成口径（Ctrl+Z 可撤销）`);
}
function phraseRange(raw, phrase) {
  const skip = /[\s*`“”"「」『』]/;
  const idx = [];
  let norm = '';
  for (let i = 0; i < raw.length; i += 1) { if (!skip.test(raw[i])) { norm += raw[i].toLowerCase(); idx.push(i); } }
  const target = String(phrase || '').replace(/[\s*`“”"「」『』]/g, '').toLowerCase();
  if (!target) return null;
  let k = -1;
  if (/^\d+(?:\.\d+)?$/.test(target)) {
    // 单独的数：不能落在别的数中间（找“25”不能选中“125”）；千分位写法（12,494）也认
    const m = new RegExp(`(?<![\\d.,])${target.replace(/\B(?=(\d{3})+(?!\d))/g, ',?').replace('.', '\\.')}(?![\\d])`).exec(norm);
    if (m) return [idx[m.index], idx[m.index + m[0].length - 1] + 1];
    return null;
  }
  k = norm.indexOf(target);
  return k < 0 ? null : [idx[k], idx[k + target.length - 1] + 1];
}
function selectPhrase(path, phrase) {
  const el = editorEl.querySelector(`[data-path="${path}"]`);
  if (!el || typeof el.setSelectionRange !== 'function') return false;
  const r = phraseRange(el.value, phrase);
  if (!r) return false;
  el.focus({ preventScroll: true });
  el.setSelectionRange(r[0], r[1]);
  return true;
}

/** 跳到那条要点后，把显示在最后一行的那几个字选中：一眼看到“多出来的是哪几个字”。 */
function selectTail(path, n) {
  const el = editorEl.querySelector(`[data-path="${path}"]`);
  if (!el || typeof el.setSelectionRange !== 'function') return;
  el.focus({ preventScroll: true });
  const start = tailStart(el.value, n);
  let end = el.value.replace(/\s+$/, '').length;
  // 最后一行跨过了 **加粗** / `代码` 标记：选区停在标记前面——按删除只删字，不把标记删坏（否则预览里会冒出星号）
  const k = el.value.slice(start, end).search(/\*\*|`/);
  if (k > 0) end = start + k;
  el.setSelectionRange(start, end);
}

/**
 * 复制到剪贴板，返回是否真的复制了。先用剪贴板接口；被拒（WorkBuddy 预览面板只给少数网址开剪贴板、窗口没获得焦点）时
 * 退回 execCommand('copy')。临时文本框必须放进当前最上层的对话框：对话框打开时外面的元素都是 inert 的，
 * 放在 body 里选不中、复制出来是空的——以前就是这样“提示已复制，其实什么都没复制”。
 */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* 退回下面 */ }
  const host = topDialog() || document.body;
  const keep = document.activeElement;
  const t = document.createElement('textarea');
  t.value = text;
  t.setAttribute('readonly', '');
  t.style.cssText = 'position:fixed;left:-9999px;top:0;width:10px;height:10px;opacity:0';
  host.appendChild(t);
  t.focus();
  t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  t.remove();
  if (keep && keep.focus) keep.focus();
  return ok;
}
/** 复制并如实告诉用户：没复制成功就把原文选中（给了 source 时），让用户自己按 Ctrl+C；不再无条件说“已复制”。 */
async function copyAndTell(text, okMsg, source) {
  if (await copyText(text)) { toast(okMsg); return true; }
  if (source) { source.focus(); source.select(); }
  toast(source ? '这个窗口不让写剪贴板，没复制成功：已经帮你选中了全文，按 Ctrl+C 复制' : '这个窗口不让写剪贴板，没复制成功：请用 Edge / Chrome 直接打开工作台再复制');
  return false;
}

