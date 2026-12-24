/* ui-journey.js — 投递记录、面试记录、版本对比、历史版本、练习模式、自我介绍与面试准备的界面。依赖 app.js。 */

const lib = () => state.library;
const STATUS_TONE = { applied: 'blue', test: 'blue', interview: 'amber', offer: 'green', rejected: 'gray', closed: 'gray' };
const trimText = (s, n) => { const a = Array.from(s); return a.length > n ? `${a.slice(0, n).join('')}…` : s; };

function persistSoon() {
  state.unsaved = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 300);
}

/** 在简历里按 id 找要点（含隐藏经历），返回 { item, org, path }。 */
function findBullet(resume, id) {
  if (!id) return null;
  for (let si = 0; si < resume.sections.length; si += 1) {
    const s = resume.sections[si];
    if (s.kind !== 'entries') continue;
    for (let j = 0; j < s.entries.length; j += 1) {
      const k = s.entries[j].bullets.findIndex((b) => b.id === id);
      if (k >= 0) return { item: s.entries[j].bullets[k], org: s.entries[j].org, path: `sections.${si}.entries.${j}.bullets.${k}` };
    }
  }
  return null;
}

/* =================== 投递列表 =================== */
function renderApps() {
  const apps = sortApps(lib().apps);
  const cnt = $('appsCount');
  cnt.textContent = apps.length ? String(apps.length) : '';
  cnt.style.display = apps.length ? '' : 'none';
  if (typeof syncStudioRail === 'function') syncStudioRail();
  if (state.tab !== 'apps') return;
  const count = (st) => apps.filter((a) => a.status === st).length;
  const pills = Object.keys(APP_STATUS).filter((k) => count(k)).map((k) => `<span class="pill tone-${STATUS_TONE[k]}">${APP_STATUS[k]} ${count(k)}</span>`).join('');
  const asked = lib().apps.reduce((n, a) => n + appQuestionCount(a), 0);
  const f = appFunnel(apps);
  const rate = Math.round(f.interviewRate * 100);
  // 拿到的 Offer：标 Offer 时记下的条件（答复截止、薪资、入职）放在一起看；支持结构化总包核算与横向对比
  const offers = apps.filter((a) => a.status === 'offer' || !!a.offer);
  const offerOnly = apps.filter((a) => a.status === 'offer');
  const offerHtml = offerOnly.length ? `<div class="due offers"><div class="row"><b>${offerOnly.length} 个 Offer${offerOnly.length > 1 ? '：放在一起比，再定' : ''}</b><span class="grow"></span><button class="btn mini" type="button" data-cmd="offerCompare">总包对比表</button></div>${offerOnly.map((a) => {
    const sum = offerSummary(a.offer);
    const pkg = sum && sum.totalW ? `现金 ${sum.cashW} 万 · 总包 ${sum.totalW} 万${sum.city ? ` · ${sum.city}` : ''}${sum.deadline ? ` · ${sum.deadline} 截止` : ''}` : '';
    const line = (a.note.match(/【Offer[^】]*】[^\n]*/g) || []).pop() || '';
    return `<div class="due-row" data-app="${attr(a.id)}">${esc(a.company || '未填公司')}${a.role ? ` · ${esc(a.role)}` : ''}<span class="muted">　${pkg ? esc(pkg) : line ? esc(line.replace(/^【Offer[^】]*】/, '')) : '还没记薪资或截止日期：点开在 Offer 总包栏填写'}</span></div>`;
  }).join('')}${offerOnly.length > 1 ? '<div class="hint" style="margin:6px 0 0">先看答复截止日期；再比团队方向、转正率/成长空间、城市成本与现金总包。</div>' : ''}</div>` : '';
  const due = f.due.length ? `<div class="due"><b>${f.due.length} 条该跟进了</b>${f.due.slice(0, 5).map((d) => `<div class="due-row" data-app="${attr(d.app.id)}">${esc(d.app.company || '未填公司')}${d.app.role ? ` · ${esc(d.app.role)}` : ''}<span class="muted">　${esc(d.why)}</span></div>`).join('')}<div class="hint" style="margin:6px 0 0">问一句不丢人：没消息多半是流程慢，早问还能赶上补录。点开一条，「该发的消息」里有拼好的话，发完点「记下今天问过了」，过几天没回音再提醒。</div></div>` : '';
  const dueIds = new Set(f.due.map((d) => d.app.id));
  const fKey = state.appsFilter || 'all';
  const q = str(state.appsQuery).trim().toLowerCase();
  const filteredApps = apps.filter((a) => {
    if (fKey === 'active' && !['applied', 'test', 'interview'].includes(a.status)) return false;
    if (fKey === 'due' && !dueIds.has(a.id)) return false;
    if (fKey === 'offer' && a.status !== 'offer') return false;
    if (fKey === 'closed' && !['rejected', 'closed'].includes(a.status)) return false;
    if (q && !`${a.company} ${a.role} ${a.channel} ${a.note}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const barPct = (n) => (f.total ? Math.max(n ? 6 : 0, Math.round((n / f.total) * 100)) : 0);
  const funnelBars = apps.length ? `<div class="funnel-bars">
    <div class="fbar"><span>已投递</span><div class="fbar-track"><i style="width:100%"></i></div><span class="fbar-num">${f.total}</span></div>
    <div class="fbar" title="有一轮已经面过（日子到了或记了问题）才算"><span>进过面试</span><div class="fbar-track"><i class="warn" style="width:${barPct(f.interviewed)}%"></i></div><span class="fbar-num">${f.interviewed} · ${rate}%</span></div>
    ${f.firstDone ? `<div class="fbar" title="一面后约到二面的转化"><span>二面推进</span><div class="fbar-track"><i style="width:${Math.round((f.advanced / f.firstDone) * 100)}%"></i></div><span class="fbar-num">${f.advanced}/${f.firstDone}</span></div>` : ''}
    <div class="fbar"><span>Offer</span><div class="fbar-track"><i class="ok" style="width:${barPct(f.by.offer || 0)}%"></i></div><span class="fbar-num">${f.by.offer || 0}</span></div>
  </div>` : '';
  const filterBar = apps.length ? `<div class="apps-bar"><input id="appsSearch" type="search" value="${attr(state.appsQuery || '')}" placeholder="筛选公司、岗位、渠道或备注…" autocomplete="off"><div class="lint-filters">${[['all', `全部 ${apps.length}`], ['active', `进行中 ${apps.filter((a) => ['applied', 'test', 'interview'].includes(a.status)).length}`], ['due', `待跟进 ${dueIds.size}`], ['offer', `Offer ${offerOnly.length}`], ['closed', `已结束 ${apps.filter((a) => ['rejected', 'closed'].includes(a.status)).length}`]].map(([k, lb]) => `<button type="button" class="lf-btn${fKey === k ? ' on' : ''}" data-apps-filter="${k}">${lb}</button>`).join('')}</div></div>` : '';
  const keepFocus = document.activeElement && document.activeElement.id === 'appsSearch';
  const selPos = keepFocus ? document.activeElement.selectionStart : null;
  $('pane-apps').innerHTML = `<div class="row"><button class="btn mini primary" data-cmd="recordApp">＋ 记录一次投递</button><button class="btn mini" data-cmd="quickNote" ${apps.length ? '' : 'disabled'} title="面完趁热，整段写或粘贴，自动拆成问题">面完速记</button>${offers.length ? '<button class="btn mini" data-cmd="offerCompare" title="把拿到或谈过薪资的 Offer 放进同一张表核算现金与年总包">Offer 对比</button>' : ''}<button class="btn mini" data-cmd="appsCsv" ${apps.length ? '' : 'disabled'}>导出表格</button></div>
    ${apps.length <= 2 ? '<p class="hint">记录时会冻结当前这份简历和 JD。面试前点开，能看到对方手里是哪一版、投递后你又改了什么；面试后把被问到的问题记在对应要点上，「面试准备」会把它们排到前面。约好面试就在记录里加一轮、填上日期，这里会排出日程。</p>' : ''}
    ${agendaHtml(apps)}
    ${f.closing.length ? `<div class="due closing"><b>${closingTitle(f.closing)}</b>${f.closing.slice(0, 4).map((d) => `<div class="due-row" data-app="${attr(d.app.id)}">${esc(d.app.company || '未填公司')}${d.app.role ? ` · ${esc(d.app.role)}` : ''}<span class="muted">　${esc(d.app.deadline)} 截止</span> <span class="pill ${d.days <= 2 ? 'tone-red' : 'tone-amber'}">${daysLabel(d.days)}</span></div>`).join('')}</div>` : ''}
    ${funnelBars}${offerHtml}${due}
    ${apps.length ? `<div class="chips">${pills}<span class="pill tone-gray">已记 ${asked} 个面试问题</span></div>${filterBar}` : ''}
    ${filteredApps.map(appRow).join('') || (apps.length ? '<div class="empty">当前筛选条件下没有匹配的投递记录。</div>' : '<div class="empty">还没有投递记录。<br>导出 PDF 投出去之后，点上面的按钮记一笔。</div>')}`;
  if (keepFocus && $('appsSearch')) {
    $('appsSearch').focus();
    if (selPos != null) try { $('appsSearch').setSelectionRange(selPos, selPos); } catch (e) { /* ignore */ }
  }
}
$('pane-apps').addEventListener('input', (ev) => {
  if (ev.target && ev.target.id === 'appsSearch') { state.appsQuery = ev.target.value; renderApps(); }
});
$('pane-apps').addEventListener('click', (ev) => {
  const f = ev.target.closest('[data-apps-filter]');
  if (f) { state.appsFilter = f.dataset.appsFilter; renderApps(); }
});

/** 接下来 14 天约好的面试（还没记问题的轮次）。点一场打开面试速览，点「记录」改日期或轮次。 */
function agendaHtml(apps) {
  const soon = upcomingRounds(apps, localDay(Date.now()));
  if (!soon.length) return '';
  const tone = (d) => (d <= 1 ? 'tone-red' : d <= 3 ? 'tone-amber' : 'tone-blue');
  const rows = soon.slice(0, 5).map((u) => `<div class="due-row" data-brief="${attr(u.app.id)}" title="${attr(['打开面试速览', u.round.place && `地点 / 会议：${u.round.place}`].filter(Boolean).join('\n'))}"><span class="pill ${tone(u.days)}">${aheadLabel(u.days)}</span> ${esc(u.round.date.slice(5))} ${weekdayOf(u.round.date)}${u.round.time ? ` <b class="ag-time">${esc(u.round.time)}</b>` : ''}　<span class="ag-co">${esc(u.app.company || '未填公司')}</span> ${esc(u.round.name)}${u.app.role ? `<span class="muted"> · ${esc(trimText(u.app.role, 14))}</span>` : ''}<span class="ag-edit" data-app="${attr(u.app.id)}" title="打开投递记录，改日期或轮次">记录</span></div>`).join('');
  const more = soon.length > 5 ? `<div class="hint" style="margin:4px 0 0">另外还有 ${soon.length - 5} 场，在下面的列表里。</div>` : '';
  const noTime = soon.filter((u) => !u.round.time).length;
  return `<div class="due agenda"><div class="row"><b>接下来 ${soon.length} 场面试</b><span class="grow"></span><button class="btn mini" data-cmd="agendaIcs" title="导出成 .ics 日历文件：手机或电脑的日历打开就能加上，到时会提醒">导出到日历</button></div>${rows}${more}<div class="hint" style="margin:6px 0 0">点一场打开面试速览。面完用「面完速记」把问题记下来，这一场就从日程里拿掉。${noTime ? `${noTime} 场还没填几点开始，导出后是全天日程。` : ''}</div></div>`;
}

function daysLabel(days) {
  return days <= 0 ? '今天截止' : `还有 ${days} 天`;
}

function closingTitle(list) {
  const red = list.filter((d) => d.days <= 2).length;
  return red ? `${red} 条两天内截止` : `${list.length} 条 10 天内截止`;
}

function appRow(a) {
  const qn = appQuestionCount(a);
  const sub = [a.appliedAt, a.channel, a.docName && `「${a.docName}」`, a.rounds.length && `${a.rounds.length} 轮面试`, qn && `${qn} 个问题`].filter(Boolean).join(' · ');
  const next = upcomingRounds([a], localDay(Date.now()), 3650)[0];
  const nextPill = next ? `<span class="pill ${next.days <= 1 ? 'tone-red' : 'tone-amber'}" title="${attr([next.round.date, next.round.time, next.round.name, next.round.place].filter(Boolean).join(' '))}">${aheadLabel(next.days)} ${esc(next.round.name)}</span>` : '';
  return `<div class="app-row" data-app="${attr(a.id)}"><div class="app-main"><b>${esc(a.company || '未填公司')}</b>${a.role ? ` · ${esc(a.role)}` : ''}<div class="app-sub">${esc(sub)}</div></div>${nextPill}<span class="pill tone-${STATUS_TONE[a.status]}">${APP_STATUS[a.status]}</span></div>`;
}

function recordApp() {
  const r = R();
  const app = normApp({
    company: r.target.company, role: r.target.role, jd: r.target.jd, appliedAt: localDay(Date.now()), status: 'applied',
    docId: activeDoc().id, docName: activeDoc().name, createdAt: Date.now(),
  });
  app.snapId = freezeSnapshot(lib(), r);
  lib().apps.push(app);
  persist();
  openApp(app.id, true);
}

/* =================== 单条投递 =================== */
const curApp = () => lib().apps.find((a) => a.id === state.appId);
const appSnap = (a) => lib().snaps[a.snapId] || null;
const liveDoc = (a) => lib().docs.find((d) => d.id === a.docId) || null;

function openApp(id, isNew) {
  state.appId = id;
  state.appNew = !!isNew;
  renderAppDlg();
  $('appDlg').showModal();
  $('appBody').scrollTop = 0;
  if (isNew) { const el = $('appBody').querySelector('[data-ap="company"]'); if (el) el.focus(); }
}

function appInput(label, path, value, opts = {}) {
  const cls = opts.full ? 'f full' : 'f';
  if (opts.textarea) return `<label class="${cls}">${label}<textarea data-ap="${path}" rows="${opts.rows || 1}" placeholder="${attr(opts.ph)}">${esc(value)}</textarea></label>`;
  return `<label class="${cls}">${label}<input data-ap="${path}" value="${attr(value)}" placeholder="${attr(opts.ph)}"${opts.type ? ` type="${opts.type}"` : ''}${opts.list ? ` list="${opts.list}"` : ''}></label>`;
}

function renderAppDlg() {
  const a = curApp();
  if (!a) return;
  const snap = appSnap(a);
  const live = liveDoc(a);
  const diffs = snap && live ? diffResumes(snap, live.resume) : null;
  const bullets = snap ? bulletIndex(snap) : [];
  const bulletOpts = (sel) => `<option value="">不关联要点（八股、场景题、反问…）</option>${bullets.map((b) => `<option value="${attr(b.id)}" ${b.id === sel ? 'selected' : ''}>${esc(trimText(`${b.org} · ${b.label || plain(b.text)}`, 30))}</option>`).join('')}`;
  const scoreOpts = (sel) => SCORE_LABELS.map((l, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${i ? `${i} ${l}` : l}</option>`).join('');
  let ver;
  if (!snap) ver = '<p class="hint">这条记录没有对应的简历快照。</p>';
  else {
    const diffText = !live ? `原来的「${esc(a.docName)}」已删除。`
      : diffs.length ? `投递后「${esc(live.name)}」又改了 <b>${diffs.length}</b> 处，面试官手里是旧版。` : `和现在的「${esc(live.name)}」打印内容一致。`;
    ver = `<div class="ver-box">投递时用的是「${esc(a.docName)}」。${diffText}
      <div class="row" style="margin-top:8px"><button class="btn mini primary" data-ap-act="brief" title="自我介绍、JD 缺口、最可能被追问的要点与口径、之前几轮的问题、反问，打印成一页">面试速览</button><button class="btn mini" data-ap-act="mock" title="生成提示词给你常用的 AI，让它扮演这家下一轮的面试官一问一答（简历已脱敏）">AI 模拟面试</button><button class="btn mini" data-ap-act="viewSnap">查看 / 打印投递版</button>
      <button class="btn mini" data-ap-act="diffSnap" ${live && diffs.length ? '' : 'disabled'}>和现在对比</button>
      <button class="btn mini" data-ap-act="cloneSnap">另存为新的一份</button></div></div>`;
  }
  const rounds = a.rounds.map((rd, i) => `<div class="round">
      <div class="round-head"><input class="round-name" data-ap="rounds.${i}.name" value="${attr(rd.name)}"><input type="date" class="round-date" data-ap="rounds.${i}.date" value="${attr(rd.date)}" title="面试日期"><input type="time" class="round-time" data-ap="rounds.${i}.time" value="${attr(rd.time)}" title="几点开始（可选）：日程按它排，导出到日历会提前 30 分钟提醒"><span class="grow"></span><button class="btn mini danger" data-ap-act="delRound" data-i="${i}">删除这一轮</button></div>
      <input class="round-place" data-ap="rounds.${i}.place" value="${attr(rd.place)}" placeholder="地点 / 会议号 / 链接（可选），如：腾讯会议 123 456 789、飞书链接、望京 B 座 5 层">
      <textarea data-ap="rounds.${i}.summary" rows="1" placeholder="整体感受：面试官关注什么、哪里卡住了、下次怎么改">${esc(rd.summary)}</textarea>
      ${rd.questions.map((q, k) => {
        const p = `rounds.${i}.questions.${k}`;
        return `<div class="qrow">
          <textarea data-ap="${p}.text" rows="1" placeholder="被问到的问题（尽量记原话）">${esc(q.text)}</textarea>
          <div class="qmeta"><select data-ap="${p}.bulletId" title="这个问题是冲着简历哪一条来的">${bulletOpts(q.bulletId)}</select><select class="score" data-ap="${p}.score" title="当场答得怎么样">${scoreOpts(q.score)}</select>
            <label class="chk" title="已经改好或练过了，不再出现在「复盘待改」清单里"><input type="checkbox" data-ap="${p}.fixed" ${q.fixed ? 'checked' : ''}>已处理</label>
            <button class="btn mini" data-ap-act="toMemo" data-i="${i}" data-k="${k}" ${q.bulletId ? '' : 'disabled'} title="把问题和答法追加到当前简历这条要点的备注里">写进要点备注</button>
            <button class="btn mini danger" data-ap-act="delQ" data-i="${i}" data-k="${k}">删除</button></div>
          <textarea data-ap="${p}.note" rows="1" placeholder="当时怎么答的；复盘后应该怎么答">${esc(q.note)}</textarea>
        </div>`;
      }).join('')}
      <button class="btn add" data-ap-act="addQ" data-i="${i}">＋ 记一个问题</button>
    </div>`).join('');
  $('appHeadActions').innerHTML = `${state.appNew ? '<button class="btn mini danger" data-ap-act="cancelNew">不记了</button>' : ''}<button class="btn mini primary" data-ap-act="done">完成</button>`;
  const scroll = $('appBody').scrollTop;
  const offer = a.offer || {};
  const os = offerSummary(a.offer);
  const offerCalcText = (s) => (s && (s.totalW || s.monthlyK)
    ? `<span>月度现金（含房补）：<b>${s.monthlyK}k</b></span><span>税前现金年包：<b>${s.cashW} 万</b></span><span>税前年总包（含股票）：<b>${s.totalW} 万</b></span>`
    : '<span class="muted">填写月薪与薪数后自动核算税前现金与年总包（万）</span>');
  const offerBoxHtml = `<details class="offer-box"${a.status === 'offer' || a.offer ? ' open' : ''}>
      <summary>Offer 薪资与总包核算（选填，用于多 Offer 横向对比）</summary>
      <div class="grid" style="margin-top:8px">
        <label class="f">月薪 Base（k）<input type="number" step="0.5" min="0" max="500" data-offer-field="base" value="${offer.base || ''}" placeholder="如：25"></label>
        <label class="f">年薪月数<input type="number" step="0.5" min="1" max="36" data-offer-field="months" value="${offer.months || ''}" placeholder="如：15 或 16"></label>
        <label class="f">月房补 / 餐补（k）<input type="number" step="0.1" min="0" max="50" data-offer-field="housing" value="${offer.housing || ''}" placeholder="如：1.5"></label>
        <label class="f">签字费 / 一次性奖金（万）<input type="number" step="0.5" min="0" max="500" data-offer-field="signOn" value="${offer.signOn || ''}" placeholder="如：3"></label>
        <label class="f">股票 / 期权年化（万）<input type="number" step="0.5" min="0" max="2000" data-offer-field="equity" value="${offer.equity || ''}" placeholder="如：5"></label>
        <label class="f">城市<input data-offer-field="city" value="${attr(offer.city || '')}" placeholder="如：北京 / 上海 / 深圳"></label>
        <label class="f">Offer 答复截止<input type="date" data-offer-field="deadline" value="${attr(offer.deadline || '')}"></label>
        <label class="f">核心备注（组 / 强度 / 转正）<input data-offer-field="note" value="${attr(offer.note || '')}" placeholder="如：核心业务组、965、转正率高"></label>
      </div>
      <div class="offer-calc" id="appOfferCalc">${offerCalcText(os)}</div>
    </details>`;
  $('appBody').innerHTML = `<div class="grid" style="margin-top:0">
      ${appInput('公司', 'company', a.company, { ph: '如：字节跳动' })}
      ${appInput('岗位', 'role', a.role, { ph: '如：后端开发实习生' })}
      ${appInput('渠道', 'channel', a.channel, { ph: '官网 / 内推 / Boss 直聘…', list: 'channelList' })}
      ${appInput('投递日期', 'appliedAt', a.appliedAt, { type: 'date' })}
      ${appInput('投递 / 网申截止（可选）', 'deadline', a.deadline, { type: 'date' })}
      <label class="f">状态<select data-ap="status">${Object.entries(APP_STATUS).map(([k, l]) => `<option value="${k}" ${k === a.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      ${appInput('备注（内推人、HR 联系方式、截止时间…）', 'note', a.note, { full: true, textarea: true })}
      ${appInput('反问：我想问面试官的（一行一条）', 'askBack', a.askBack, { full: true, textarea: true, ph: '面试最后“你有什么想问的”时用；可以从右边插入常用问题' })}
      <label class="f full"><select class="ask-pick"><option value="">＋ 插入常用反问…</option>${ASK_BACK.map(([k, q], i) => `<option value="${i}">【${k}】${esc(q)}</option>`).join('')}</select></label>
    </div>
    ${offerBoxHtml}
    <div class="follow-box">${followHtml(a)}</div>
    <div class="sub-title">投递的简历版本</div>${ver}
    <div class="sub-title">岗位描述（JD）</div>
    <textarea data-ap="jd" rows="2" placeholder="粘贴这个岗位的 JD，下面会用投递版简历做关键词匹配">${esc(a.jd)}</textarea>
    <div id="appJd"></div>
    <div class="sub-title row">面试记录<span class="grow"></span><button class="btn mini primary" data-ap-act="quickNote" title="整段写或粘贴，自动拆成问题">面完速记</button><button class="btn mini" data-ap-act="addRound" title="约好面试就加一轮：填日期、几点、地点 / 会议号；面完再记问题">＋ 约一轮面试</button></div>
    ${rounds || '<p class="hint">还没有面试。约到面试后添加一轮，把被问到的问题挂在对应要点上。</p>'}
    <div class="row" style="margin-top:16px"><span class="grow"></span><button class="btn mini danger" data-ap-act="deleteApp">删除这条投递记录</button></div>`;
  $('appBody').scrollTop = scroll;
  $('appBody').querySelectorAll('textarea').forEach(autoGrow);
  renderAppJd(a);
}

/**
 * 这一步该发的消息（问进度 / 面后感谢 / 问结果 / Offer 延期 / 婉拒 / 请教反馈）：按状态和日子挑，复制就能发。
 * 发完点「记下今天问过了」：“该跟进了”从今天重新算，不会天天催。
 */
function followHtml(a) {
  const others = lib().apps.filter((x) => x !== a && !appEnded(x)).length;
  const list = followDrafts(a, (liveDoc(a) || activeDoc()).resume, { othersLive: others });
  state.follow = { appId: a.id, list };
  if (!list.length) return '';
  const today = localDay(Date.now());
  const asked = a.followedAt ? (a.followedAt === today ? '今天问过了' : `${a.followedAt} 问过一次`) : '';
  return `<div class="sub-title row">该发的消息<span class="muted" style="font-weight:400;margin-left:6px">${asked ? esc(asked) : '按这条的状态挑的，复制就能发'}</span><span class="grow"></span>${list.some((d) => /^(progress|result|thanks)$/.test(d.key)) ? `<button class="btn mini" data-ap-act="followed" ${a.followedAt === today ? 'disabled' : ''} title="“该跟进了”从今天重新算：投递后再等 7 天、面完后再等 5 天">记下今天问过了</button>` : ''}</div>
    ${list.map((d) => `<div class="follow-card" data-follow-key="${d.key}"><div class="pitch-head"><b>${esc(d.title)}</b><span class="grow"></span><button class="btn mini primary" type="button" data-ap-act="followCopy" data-key="${d.key}">复制</button></div>
      <div class="hint">${esc(d.tip)}</div><pre class="pitch-text">${esc(d.text)}</pre>${d.todo.length ? `<div class="pitch-todo">还有 ${d.todo.length} 处【待填】：${esc(d.todo.join('、'))}</div>` : ''}</div>`).join('')}`;
}

/** 只重画「该发的消息」那一块（在 .follow-box 里）。 */
function refreshFollow(a) {
  const box = $('appBody').querySelector('.follow-box');
  if (box) box.innerHTML = followHtml(a);
}

function renderAppJd(a) {
  const box = $('appJd');
  const snap = appSnap(a);
  if (!box) return;
  if (!a.jd.trim() || !snap) { box.innerHTML = ''; return; }
  const m = matchJd(snap, a.jd);
  const miss = jdGaps(m);
  box.innerHTML = `<p class="hint">${m.total ? `投递版覆盖 JD 核心要求 ${m.covered}/${m.total}` : 'JD 里只有加分项和基础题'}${miss.length ? '，面试前想好下面这些怎么说：' : '。'}</p>${miss.length ? `<div class="chips">${miss.map((t) => `<span class="chip ${t.status}">${esc(jdGapLabel(t))}</span>`).join('')}</div>` : ''}`;
}

$('appBody').addEventListener('input', (ev) => {
  const el = ev.target;
  const path = el.dataset && el.dataset.ap;
  const a = curApp();
  if (el.classList && el.classList.contains('ask-pick') && a) {
    const q = ASK_BACK[Number(el.value)];
    el.value = '';
    if (!q || a.askBack.includes(q[1])) return;
    a.askBack = a.askBack.trim() ? `${a.askBack.trim()}\n${q[1]}` : q[1];
    const box = $('appBody').querySelector('[data-ap="askBack"]');
    box.value = a.askBack;
    autoGrow(box);
    persistSoon();
    return;
  }
  const ofKey = el.dataset && el.dataset.offerField;
  if (ofKey && a) {
    const raw = Object.assign({}, a.offer || {});
    raw[ofKey] = ['city', 'deadline', 'note'].includes(ofKey) ? el.value : Number(el.value);
    const next = normOffer(raw);
    if (next) a.offer = next; else delete a.offer;
    const s = offerSummary(a.offer);
    const box = $('appOfferCalc');
    if (box) {
      box.innerHTML = s && (s.totalW || s.monthlyK)
        ? `<span>月度现金（含房补）：<b>${s.monthlyK}k</b></span><span>税前现金年包：<b>${s.cashW} 万</b></span><span>税前年总包（含股票）：<b>${s.totalW} 万</b></span>`
        : '<span class="muted">填写月薪与薪数后自动核算税前现金与年总包（万）</span>';
    }
    persistSoon();
    return;
  }
  if (!path || !a) return;
  setPath(a, path, el.type === 'checkbox' ? el.checked : /\.score$/.test(path) ? Number(el.value) : el.value);
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  if (path === 'jd') renderAppJd(a);
  if (path === 'status' && el.value === 'rejected') setTimeout(() => askRejectReason(a), 0);
  if (path === 'status' && el.value === 'offer') {
    const ob = $('appBody').querySelector('.offer-box');
    if (ob) { ob.open = true; ob.scrollIntoView({ block: 'nearest' }); }
    toast('恭喜拿到 Offer！可在下方「Offer 薪资与总包核算」记录月薪、薪数和答复截止日期');
  }
  // 状态变了，该发的消息跟着换（问进度 → 婉拒 / 请教反馈）；只换那一块，不重画整个对话框（不打断正在填的东西）
  if (path === 'status' || path === 'company' || path === 'role') refreshFollow(a);
  if (/\.bulletId$/.test(path)) { const btn = el.parentNode.querySelector('[data-ap-act="toMemo"]'); if (btn) btn.disabled = !el.value; }
  persistSoon();
});

function openOfferCompare() {
  const rows = sortApps(lib().apps).filter((a) => a.status === 'offer' || !!a.offer).map((a) => ({ a, s: offerSummary(a.offer) }));
  if (!rows.length) {
    $('offerCmpBody').innerHTML = '<div class="empty">还没有状态为 Offer 或填写了薪资结构的投递记录。<br>在「投递」里点开任意一条记录，展开「Offer 薪资与总包核算」填入数据后即可横向对比。</div>';
    $('offerCmpDlg').showModal();
    return;
  }
  const maxCash = Math.max(...rows.map((r) => (r.s ? r.s.cashW : 0)));
  const maxTotal = Math.max(...rows.map((r) => (r.s ? r.s.totalW : 0)));
  $('offerCmpBody').innerHTML = `<p class="hint" style="margin-top:0">按「现金年包 = (月薪 × 月数 + 月房补 × 12) / 10 + 签字费」「年总包 = 现金年包 + 年化股票」统一口径核算（单位：税前万元）。绿色高亮为最高项。</p>
    <div style="overflow:auto"><table class="offer-tbl"><thead><tr><th>公司 / 岗位</th><th>城市与截止</th><th class="num">薪资结构</th><th class="num">现金年包</th><th class="num">年总包</th><th>备注</th><th></th></tr></thead><tbody>
    ${rows.map(({ a, s }) => `<tr>
      <td><b>${esc(a.company || '未填公司')}</b>${a.role ? `<div class="muted">${esc(a.role)}</div>` : ''}</td>
      <td>${esc((s && s.city) || '—')}${s && s.deadline ? `<div class="muted">${esc(s.deadline)} 截止</div>` : ''}</td>
      <td class="num">${s && s.base ? `${s.base}k × ${s.months}${s.housing ? ` + 补 ${s.housing}k/月` : ''}${s.signOn ? `<div class="muted">签字 ${s.signOn}w</div>` : ''}${s.equity ? `<div class="muted">股票 ${s.equity}w/年</div>` : ''}` : '<span class="muted">未填</span>'}</td>
      <td class="num${s && s.cashW && s.cashW === maxCash ? ' best' : ''}">${s && s.cashW ? `${s.cashW} 万` : '—'}</td>
      <td class="num${s && s.totalW && s.totalW === maxTotal ? ' best' : ''}">${s && s.totalW ? `${s.totalW} 万` : '—'}</td>
      <td>${esc((s && s.note) || '—')}</td>
      <td><button class="btn mini" type="button" data-offer-edit="${attr(a.id)}">编辑</button></td>
    </tr>`).join('')}
    </tbody></table></div>`;
  $('offerCmpDlg').showModal();
}
$('offerCmpBody').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-offer-edit]');
  if (!b) return;
  $('offerCmpDlg').close();
  openApp(b.dataset.offerEdit, false);
});

$('appDlg').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-ap-act]');
  const a = curApp();
  if (!b || b.disabled || !a) return;
  const act = b.dataset.apAct;
  const i = Number(b.dataset.i);
  const k = Number(b.dataset.k);
  if (act === 'done') { $('appDlg').close(); return; }
  if (act === 'cancelNew' || act === 'deleteApp') {
    if (act === 'deleteApp' && !(await askConfirm(`删除「${a.company || '未填公司'}」这条投递记录和其中的面试问题？`, '删除'))) return;
    lib().apps = lib().apps.filter((x) => x !== a);
    pruneSnaps(lib());
    persist();
    $('appDlg').close();
    toast(act === 'cancelNew' ? '没有记录' : '已删除这条投递记录');
    return;
  }
  if (act === 'viewSnap') { openView(appSnap(a), `投递版 · ${a.company || '未填公司'}（${a.appliedAt || '未填日期'}）`); return; }
  if (act === 'brief') { openBriefFor(a.id); return; }
  if (act === 'mock') { openCoach({ mode: 'mock', appId: a.id }); return; }
  if (act === 'diffSnap') { const live = liveDoc(a); showDiff(appSnap(a), live.resume, `投递版（${a.appliedAt}）`, `现在的「${live.name}」`); return; }
  if (act === 'cloneSnap') {
    const name = await askText('新简历的名字', `${a.company || '投递'}-投递版`);
    if (!name) return;
    $('appDlg').close();
    await addDoc(name, clone(appSnap(a)), true);
    toast('已另存为新的一份并切换过去');
    return;
  }
  if (act === 'quickNote') { openQuickNote(a.id); return; }
  if (act === 'followCopy') {
    const d = ((state.follow && state.follow.appId === a.id && state.follow.list) || []).find((x) => x.key === b.dataset.key);
    if (!d) return;
    const ok = await copyText(d.text);
    const remind = /^(progress|result|thanks)$/.test(d.key) && a.followedAt !== localDay(Date.now());
    toast(ok ? `已复制「${d.title}」${d.todo.length ? `；还有 ${d.todo.length} 处【待填】，发之前改掉` : ''}${remind ? '。发完点「记下今天问过了」' : ''}` : '没能复制：选中文字后按 Ctrl+C');
    return;
  }
  if (act === 'followed') {
    a.followedAt = localDay(Date.now());
    persist();
    renderAppDlg();
    toast('记下了：“该跟进了”从今天重新算（投递后再等 7 天、面完后再等 5 天）');
    return;
  }
  if (act === 'addRound') {
    a.rounds.push(normRound({ name: ROUND_NAMES[Math.min(a.rounds.length, ROUND_NAMES.length - 1)], date: localDay(Date.now()), questions: [{}] }));
    if (a.status === 'applied' || a.status === 'test') a.status = 'interview';
  } else if (act === 'delRound') {
    const rd = a.rounds[i];
    if (rd.questions.some((q) => q.text.trim()) && !(await askConfirm(`删除「${rd.name}」和其中记录的问题？`, '删除这一轮'))) return;
    a.rounds.splice(i, 1);
  } else if (act === 'addQ') {
    a.rounds[i].questions.push(normQuestion({}));
  } else if (act === 'delQ') {
    a.rounds[i].questions.splice(k, 1);
  } else if (act === 'toMemo') {
    const rd = a.rounds[i];
    const q = rd.questions[k];
    if (!q.text.trim()) { toast('先把问题写上'); return; }
    const hit = findBullet(R(), q.bulletId);
    if (!hit) { toast('当前这份简历里没有这条要点（可能删了，或在别的版本里）'); return; }
    const line = `【${a.company || '面试'} ${rd.name}${rd.date ? ` ${rd.date}` : ''}】问：${q.text.trim()}${q.note.trim() ? `\n答：${q.note.trim()}` : ''}`;
    if (hit.item.memo.includes(line)) { toast('备注里已经有这一条了'); return; }
    const before = hit.item.memo;
    hit.item.memo = hit.item.memo.trim() ? `${hit.item.memo.trim()}\n${line}` : line;
    changed(true);
    const synced = syncMemo(`${hit.path}.memo`, before); // 别的副本里同一条也补上（空的或和这里原来一样的才写）
    toast(`已写进「${hit.org}」这条要点的备注${synced ? `；另外 ${synced} 份简历里的同一条也补上了（撤销只撤这一份）` : ''}`);
    return;
  } else return;
  persist();
  renderAppDlg();
  if (act === 'addRound' || act === 'addQ') {
    const roundEls = $('appBody').querySelectorAll('.round');
    const box = act === 'addRound' ? roundEls[roundEls.length - 1] : roundEls[i];
    // 新约的一轮：先填日期（默认今天，多半要改）；加问题：落到新的那一行
    const fields = box ? box.querySelectorAll(act === 'addRound' ? '.round-date' : '.qrow textarea[data-ap$=".text"]') : [];
    const el = fields[fields.length - 1];
    if (el) { el.focus(); el.scrollIntoView({ block: 'center' }); }
  }
});

$('appDlg').addEventListener('close', () => {
  state.appNew = false;
  renderApps();
  scheduleAssistant();
});

/* =================== 查看某一版 =================== */
function openView(resume, title) {
  if (!resume) return;
  openViewHtml(documentHtml(resume, previewOpts({ mask: false, locatable: false, guide: false })), title);
}

function openViewHtml(html, title) {
  $('viewTitle').textContent = title;
  $('viewFrame').srcdoc = html;
  if (!$('viewDlg').open) $('viewDlg').showModal();
}

/* =================== 版本对比 =================== */
const DIFF_TAG = { added: ['新增', 'green'], removed: ['删除', 'red'], changed: ['修改', 'amber'], note: ['调整', 'gray'] };

function diffHtml(d) {
  let body;
  if (d.type === 'changed') body = textDiff(d.before, d.after).map((s) => (s.t === 'eq' ? esc(s.v) : `<${s.t}>${esc(s.v)}</${s.t}>`)).join('');
  else if (d.type === 'added') body = `<ins>${esc(d.after)}</ins>`;
  else if (d.type === 'removed') body = `<del>${esc(d.before)}</del>`;
  else body = esc(d.after);
  const [tag, tone] = DIFF_TAG[d.type];
  return `<div class="diff-row"><div class="diff-where"><span class="pill tone-${tone}">${tag}</span>${esc(d.where)}</div><div class="diff-body">${body}</div></div>`;
}

function showDiff(a, b, labelA, labelB) {
  const list = diffResumes(a, b);
  $('diffTitle').textContent = `${labelA} → ${labelB}`;
  $('diffBody').innerHTML = list.length
    ? `<p class="hint" style="margin-top:0">共 ${list.length} 处不同。只比较打印出来能看到的内容，备注和隐藏经历内部的改动不算。<del>红色</del>是旧的，<ins>绿色</ins>是新的。</p>${list.map(diffHtml).join('')}`
    : '<div class="empty">两份打印出来的内容完全一致。</div>';
  if (!$('diffDlg').open) $('diffDlg').showModal();
}

/* =================== 历史版本与最近删除 =================== */
const histMark = {}; // docId → { at, text }：最近一次历史快照
const HISTORY_GAP = 10 * 60 * 1000;

async function snapNow(doc, label) {
  const text = contentText(doc.resume);
  await saveHistory(doc.id, { label, name: doc.name, resume: clone(doc.resume) });
  histMark[doc.id] = { at: Date.now(), text };
}

/** 手动保存一版带备注名的里程碑快照（存入本机 IndexedDB 历史，可随时对比或恢复）。 */
async function manualSnapshot() {
  if (typeof ensureMdSynced === 'function' && !(await ensureMdSynced(false))) return;
  const doc = activeDoc();
  if (!doc) return;
  const def = doc.resume && doc.resume.target && doc.resume.target.company
    ? `投递${doc.resume.target.company}前`
    : '里程碑定稿';
  const label = await askText('给这版里程碑快照起个备注名（方便日后对比或回退）', def);
  if (!label) return;
  try {
    await snapNow(doc, label.trim());
    if ($('histDlg') && $('histDlg').open) openHistory();
    toast(`已保存里程碑快照「${label.trim()}」，可在「文件 → 历史版本」随时对比或恢复`);
  } catch (e) {
    toast('当前浏览器不支持本地历史数据库，建议改用「文件 → 下载全部备份」');
  }
}

/** 打开或切换到某份简历时：内容和最近一次历史不同，就先留一版“打开时”。 */
async function ensureBaseline(docId) {
  try {
    const doc = lib().docs.find((d) => d.id === docId);
    if (!doc || histMark[docId]) return;
    const list = await listHistory(docId);
    histMark[docId] = { at: list[0] ? list[0].at : 0, text: list[0] ? contentText(list[0].resume) : '' };
    if (histMark[docId].text !== contentText(doc.resume)) await snapNow(doc, '打开时');
  } catch (e) { /* 浏览器不允许 IndexedDB 时历史功能不可用，不影响编辑 */ }
}

/** 编辑过程中每隔 10 分钟（且内容有变化）自动留一版。 */
function maybeAutoHistory() {
  const doc = activeDoc();
  const m = histMark[doc.id];
  if (!m || Date.now() - m.at < HISTORY_GAP) return;
  if (contentText(doc.resume) === m.text) return;
  m.at = Date.now();
  snapNow(doc, '自动').catch(() => {});
}

async function openHistory() {
  $('histBody').innerHTML = '<p class="hint">读取中…</p>';
  if (!$('histDlg').open) $('histDlg').showModal();
  let hist;
  let trash;
  let libbaks = [];
  try {
    [hist, trash, libbaks] = await Promise.all([listHistory(activeDoc().id), listTrash(), listLibBackups().catch(() => [])]);
  } catch (e) {
    $('histBody').innerHTML = '<p class="hint">这个浏览器不允许本地数据库，历史版本不可用。请定期「下载全部备份」。</p>';
    return;
  }
  state.hist = hist;
  state.trash = trash;
  state.libbaks = libbaks;
  const cur = R();
  const curText = contentText(cur);
  const rows = hist.map((h, i) => {
    const n = diffResumes(h.resume, cur).length;
    // 只差备注、自我介绍、JD、隐藏经历这些不打印的内容时，打印对比是 0 处，但这一版恰恰是找回误删备注的地方
    const same = contentText(h.resume) === curText;
    const what = n ? `与现在差 ${n} 处` : same ? '与现在一致' : '打印内容一致，备注等不打印的内容不同';
    return `<div class="doc-row"><span class="doc-name">${fmtTime(h.at)} <span class="tag">${esc(h.label || '自动')}</span></span>
      <span class="doc-time">${what}</span>
      <button class="btn mini" data-hist="diff" data-i="${i}" ${n ? '' : 'disabled'}>对比</button>
      <button class="btn mini" data-hist="restore" data-i="${i}" ${same ? 'disabled' : ''}>恢复</button>
      <button class="btn mini" data-hist="fork" data-i="${i}">另存</button></div>`;
  }).join('');
  const trashRows = trash.map((t, i) => `<div class="doc-row"><span class="doc-name">${esc(t.name)}</span><span class="doc-time">删除于 ${fmtTime(t.at)}</span><button class="btn mini" data-hist="untrash" data-i="${i}">恢复</button></div>`).join('');
  $('histBody').innerHTML = `<p class="hint" style="margin-top:0">「${esc(activeDoc().name)}」的历史版本：打开时和编辑中每 10 分钟自动留一版，保留最近 ${HISTORY_KEEP} 版，只存在这台电脑。恢复前会先把现在的内容存一版，也可以撤销。</p>
    ${rows || '<div class="empty">还没有历史版本。</div>'}
    <div class="sub-title">最近删除的简历</div>${trashRows || '<p class="hint">没有。</p>'}
    ${libbaks.length ? `<div class="sub-title">整库留存（接回同步文件“替换”之前自动留的）</div>${libbaks.map((b, i) => `<div class="doc-row"><span class="doc-name">${esc(b.label || '整库留存')}</span><span class="doc-time">${fmtTime(b.at)} · ${b.docs} 份简历、${b.apps} 条投递</span><button class="btn mini" data-hist="libmerge" data-i="${i}" title="把这份里的简历和投递合并回来，现在的内容不动">合并回来</button><button class="btn mini" data-hist="libdl" data-i="${i}">下载</button></div>`).join('')}` : ''}`;
}

$('histBody').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-hist]');
  if (!b || b.disabled) return;
  const i = Number(b.dataset.i);
  const act = b.dataset.hist;
  if (act === 'diff') { const h = state.hist[i]; showDiff(h.resume, R(), `历史版本（${fmtTime(h.at)}）`, '现在'); return; }
  if (act === 'restore') {
    const h = state.hist[i];
    try { await snapNow(activeDoc(), '恢复前'); } catch (e) { /* 留不住也继续：还有撤销 */ }
    checkpoint();
    replaceResume(contentText(h.resume));
    toast(`已恢复到 ${fmtTime(h.at)} 的版本（可撤销）`);
    openHistory();
    return;
  }
  if (act === 'fork') {
    const h = state.hist[i];
    const name = await askText('另存为新的一份，名字：', `${activeDoc().name}（${fmtTime(h.at)}）`);
    if (!name) return;
    $('histDlg').close();
    await addDoc(name, clone(h.resume), true);
    toast('已另存并切换过去');
    return;
  }
  if (act === 'libmerge' || act === 'libdl') {
    const b = state.libbaks[i];
    if (!b) return;
    if (act === 'libdl') { download(`简历工作台-整库留存-${fmtTime(b.at).replace(/[^\d]/g, '')}.json`, b.text, 'application/json'); return; }
    if (refuseReadonly()) return;
    $('histDlg').close();
    await importText(b.text, b.label || '整库留存', null);
    return;
  }
  if (act === 'untrash') {
    const t = state.trash[i];
    // 这个窗口已停止保存时恢复不了：恢复出来的简历存不进去，回收站里那份却会被删掉，两头都没了
    if (state.readonly) { toast(state.holdRaw ? '这个窗口不保存（本机数据有认不出的部分），恢复的简历存不进去' : '这个窗口已停止保存，恢复的简历存不进去。先点横幅上的「载入最新内容」，再来恢复'); return; }
    $('histDlg').close();
    await addDoc(t.name, clone(t.resume), true, t.id);
    // 确认真的存进了本机，才从「最近删除」里拿掉；存不进去（空间满）就留着，下次还能恢复
    if (!state.saveFailed && !state.readonly && STORE.ok) idbDelete(t.key).catch(() => {});
    toast(state.saveFailed ? `「${activeDoc().name}」已打开，但本机空间满了没存进去；「最近删除」里那份先留着` : `已恢复「${activeDoc().name}」`);
  }
});

/* =================== 面试准备 =================== */
function introRange(which) {
  return which === 1 ? [45, 75, 60] : [150, 210, 180];
}

/**
 * 口述稿核对（自我介绍、行为面故事下面那几行）：说出口的数字和说法，和简历、备注对一遍。
 * 红 = 说了简历上已标问题的写法、或备注里写着别这么说的；灰 = 数字找不到出处；绿 = 都对得上。只读，不改稿子。
 */
function speechAuditHtml(text) {
  if (!str(text).trim()) return '';
  const rows = speechIssues(speechAudit(text, R()));
  if (!rows.length) return '';
  return rows.map((x) => `<div class="sa sa-${x.level}"><span class="sa-dot">${x.level === 'warn' ? '!' : x.level === 'ok' ? '✓' : '?'}</span><span class="grow">${esc(x.msg)}</span>${x.base ? `<button class="btn mini" type="button" data-memo-open="${attr(x.base)}" title="打开那处备注：口径和 ⚠ 都在里面">看备注</button>` : ''}</div>`).join('');
}

function updateIntroStats() {
  [1, 3].forEach((which) => {
    const au = $(`introAudit${which}`);
    if (au) au.innerHTML = speechAuditHtml(R().prep[`intro${which}`]);
  });
  [1, 3].forEach((which) => {
    const el = $(`introStat${which}`);
    if (!el || (state.introTimer && state.introTimer.which === which)) return;
    const text = R().prep[`intro${which}`];
    const last = lastRehearsal(lib().rehearsals, `intro${which}`);
    const lastHtml = last ? `<span class="muted"> · 上次录：${esc(rehSummary(last))}</span>` : '';
    if (!text.trim()) { el.innerHTML = `目标约 ${which === 1 ? '200–260' : '600–700'} 字${lastHtml}`; return; }
    const { units, seconds } = speechStats(text);
    const [lo, hi] = introRange(which);
    const tone = seconds < lo ? 'warn-text' : seconds > hi ? 'warn-text' : 'ok-text';
    const verdict = seconds < lo ? '偏短' : seconds > hi ? '偏长' : '时长合适';
    el.innerHTML = `${units} 字 · 正常语速约 <b class="${tone}">${seconds} 秒（${verdict}）</b>${lastHtml}`;
  });
}

async function introDraftCmd(which) {
  const key = `intro${which}`;
  if (R().prep[key].trim() && !(await askConfirm('覆盖现在写的内容？（可撤销）', '覆盖'))) return;
  R().prep[key] = introDraft(R(), which, prepJd().jd); // 有 JD 时按相关度挑经历，“最相关”才有依据
  changed(false);
  syncToolbar();
  const el = document.querySelector(`#pane-prep [data-path="prep.${key}"]`);
  if (el) { autoGrow(el); el.focus(); }
  toast('草稿只搬了简历里的事实，括号处请换成你自己的话');
}

function introTimerCmd(which) {
  const t = state.introTimer;
  const btn = $(`introTimerBtn${which}`);
  if (t && t.which === which) {
    clearInterval(t.iv);
    state.introTimer = null;
    const sec = Math.round((Date.now() - t.t0) / 1000);
    const [lo, hi, goal] = introRange(which);
    btn.textContent = '计时';
    $(`introStat${which}`).innerHTML = `实际用时 <b class="${sec < lo || sec > hi ? 'warn-text' : 'ok-text'}">${sec} 秒</b>（目标约 ${goal} 秒）`;
    return;
  }
  if (t) introTimerCmd(t.which);
  const t0 = Date.now();
  state.introTimer = { which, t0, iv: setInterval(() => { btn.textContent = `停止 ${Math.round((Date.now() - t0) / 1000)}s`; }, 250) };
  btn.textContent = '停止 0s';
  $(`introStat${which}`).textContent = '开始讲，讲完点停止…';
}

/* =================== 口述演练：录一遍、听一遍、核一遍 ===================
 * 自我介绍、练习卡片上的「录一遍」：麦克风录音（只在本机，不上传、不保存），每 50 ms 记一次音量算停顿；
 * 浏览器支持就边说边转文字（转不了不影响录音和停顿）。讲完给体检：时长、开口前愣了多久、卡在哪、语速、口头禅、
 * 说出口的数和简历 / 备注对不对得上、稿子里的结果有没有说出来；只记成绩（lib.rehearsals），下次显示“和上次比”。
 */
const REC_STEP = 50;
let reh = null;
const canRecord = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const speechRecCtor = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;
function rehSummary(x) {
  const bits = [`${x.estimated ? '按语速约 ' : ''}${x.dur} 秒`];
  if (!x.estimated) bits.push(`停顿 ${x.pauses} 次${x.longest >= 3 ? `（最长 ${x.longest} 秒）` : ''}`);
  if (x.hasText) bits.push(`口头禅 ${x.fillers} 个`);
  if (x.warn) bits.push(`${x.warn} 处要改`);
  return bits.join('、');
}
/** 自我介绍那一栏的演练参数。 */
function introRehearseOpts(which) {
  return { key: `intro${which}`, title: `${which} 分钟自我介绍`, prompt: `请先做个自我介绍（${which} 分钟版）`, draft: R().prep[`intro${which}`], range: introRange(which) };
}
/** 练习卡片上的演练参数：题目、你备的答法（当“稿子”）、目标时长。 */
function cardRehearseOpts(c) {
  if (c.kind === 'drill') {
    const d = c.drill;
    return { key: `drill:${d.id}`, title: trimText(d.q, 28), prompt: d.q, draft: d.mine || d.a || '', range: d.kind === 'quick' ? [15, 60, 30] : [30, 150, 90], drillId: d.id };
  }
  if (c.kind === 'story') return { key: `story:${c.story.key}`, title: `行为面 · ${c.story.short}`, prompt: c.story.q, draft: c.story.text, range: [60, 150, 100] };
  if (c.kind === 'bullet') {
    const b = c.bullet;
    return { key: `bullet:${b.id || b.base}`, title: `${b.org} · ${b.label || '要点'}`, prompt: `讲讲「${b.label || trimText(plain(b.text), 24)}」：背景 → 你做了什么 → 怎么验证 → 结果`, draft: plain(b.text), range: [45, 120, 90] };
  }
  if (c.kind === 'topic') return { key: `topic:${c.q.text}`, title: c.topic.name, prompt: c.q.text, draft: '', range: [30, 120, 60] };
  return { key: `q:${c.q.text}`, title: trimText(c.q.text, 28), prompt: c.q.text, draft: c.q.note || '', range: [30, 150, 90] };
}

function openRehearse(o) {
  stopRehearse(true);
  reh = { o, phase: 'idle', levels: [], finals: [], interim: '', text: '', secs: 0, at: 0, err: '' };
  $('rehTitle').textContent = `口述演练 · ${o.title}`;
  renderRehearse();
  if (!$('rehDlg').open) $('rehDlg').showModal();
}

function rehReportOf(r) {
  return rehearseReport({ secs: r.secs, levels: r.levels, stepMs: REC_STEP, text: r.text, draft: r.o.draft, resume: R(), range: r.o.range, finals: r.finals, prev: lastRehearsal(lib().rehearsals, r.o.key, r.at) });
}
function rehReportHtml(r) {
  const rep = rehReportOf(r);
  const st = rep.stats;
  const chip = (label, v, bad) => `<span><b class="${bad ? 'warn-text' : ''}">${v}</b>${label}</span>`;
  const [lo, hi] = r.o.range;
  const sum = `<div class="summary reh-sum">${chip(st.estimated ? '秒（按语速估）' : '秒', st.dur || '—', st.dur && (st.dur < lo || st.dur > hi))}${st.estimated ? '' : chip('秒才开口', st.start, st.start >= 3)}${st.estimated ? '' : chip('次停顿', st.pauses, st.longest >= 3)}${st.cpm ? chip('字 / 分钟', st.cpm, st.cpm > 290 || st.cpm < 150) : ''}${r.text.trim() ? chip('个口头禅', st.fillers, st.fillers >= 4) : ''}</div>`;
  const rows = rep.rows.map((x) => `<div class="sa sa-${x.level}"><span class="sa-dot">${x.level === 'warn' ? '!' : x.level === 'ok' ? '✓' : '?'}</span><span class="grow">${esc(x.msg)}</span>${x.base ? `<button class="btn mini" type="button" data-memo-open="${attr(x.base)}" title="打开那处备注">看备注</button>` : ''}</div>`).join('');
  return `${sum}<div class="speech-audit">${rows}</div>`;
}

function renderRehearse() {
  const r = reh;
  if (!r) return;
  const o = r.o;
  const [lo, hi, goal] = o.range;
  const prev = lastRehearsal(lib().rehearsals, o.key, r.at);
  const prevLine = prev ? `<p class="muted reh-prev">上次（${fmtRehAt(prev.at)}）：${esc(rehSummary(prev))}</p>` : '';
  const q = `<div class="reh-q">${esc(o.prompt)}</div>`;
  if (r.phase === 'idle') {
    const can = canRecord();
    const why = !can ? `<div class="pitch-todo">这个窗口用不了麦克风。<button class="btn mini" data-cmd="openInBrowser">在浏览器里打开工作台</button>再录；或者用手机录一遍、转成文字，点「贴一段文字核对」。</div>` : '';
    $('rehBody').innerHTML = `${q}
      <p class="hint">目标约 ${goal} 秒（${lo}–${hi} 秒）。点「开始录」直接出声讲，讲完点「停」：看实际讲了多久、开口前愣了多久、卡在哪、语速、口头禅，说出口的数和简历、备注对一遍。<b>录音只在这台电脑上，不上传、不保存</b>，想留就下载。</p>
      ${prevLine}${r.err ? `<div class="pitch-todo">${esc(r.err)}。也可以用手机录一遍、转成文字，点「贴一段文字核对」。</div>` : ''}${why}
      <div class="row reh-acts">${can ? '<button class="btn primary" data-reh="start">● 开始录</button>' : ''}<button class="btn" data-reh="paste">不录，贴一段文字核对</button></div>
      ${can ? `<p class="hint">${speechRecCtor() ? '这个浏览器能边说边转文字（要联网；转不了也不影响录音和停顿分析）。' : '这个浏览器不能自动转文字：录完可以把手机转写的文字贴进来，一样能查口头禅和数字。'}</p>` : ''}`;
    return;
  }
  if (r.phase === 'rec') {
    $('rehBody').innerHTML = `${q}
      <div class="reh-live"><span class="reh-dot"></span><b id="rehClock">0 秒</b><span class="muted">目标约 ${goal} 秒</span><div class="reh-meter"><i id="rehLevel"></i></div></div>
      <div class="reh-bar"><i id="rehBar"></i><span style="left:${Math.round((lo / (hi * 1.2)) * 100)}%"></span><span style="left:${Math.round((hi / (hi * 1.2)) * 100)}%"></span></div>
      <div class="reh-text" id="rehLive">${r.sr ? '（边说边转文字…）' : '这个浏览器不转文字：录完可以把文字贴进来。'}</div>
      <div class="row reh-acts"><button class="btn primary" data-reh="stop">■ 停</button><span class="muted">忘了点停，讲到 ${Math.max(hi * 2, hi + 60)} 秒会自动停</span></div>`;
    return;
  }
  // 讲完：回放、体检、文字（可改、可贴）
  const audio = r.url ? `<div class="row reh-audio"><audio controls src="${attr(r.url)}"></audio><button class="btn mini" data-reh="dl">下载录音</button></div>` : r.levels.length ? '<p class="muted">录音整理中…</p>' : '';
  const label = r.levels.length ? (r.finals.length ? '说的内容（自动转写，可以改错字）' : '说的内容：这个浏览器没转出文字，把手机录音转写的文字贴进来，能再查口头禅和数字') : '贴一段你说的话（手机录音转写、会议字幕都行），或者照着说的打一遍';
  $('rehBody').innerHTML = `${q}${audio}<div id="rehReport">${rehReportHtml(r)}</div>
    <label class="f">${label}<textarea id="rehText" rows="5" placeholder="例：面试官好，我是…">${esc(r.text)}</textarea></label>
    <div class="row reh-acts">${canRecord() ? `<button class="btn primary" data-reh="start">● ${r.levels.length ? '再录一遍' : '开始录'}</button>` : ''}${o.drillId ? '<button class="btn" data-reh="mine" title="存进这道复习题的「我的答法」，下次翻面先看到">把这段话存进「我的答法」</button>' : ''}</div>
    <p class="hint">只记这次的成绩（时长、停顿、口头禅、要改几处），不记录音和文字；下次录同一件事会写“和上次比”。</p>`;
}

async function startRehearse() {
  const r = reh;
  if (!r || r.phase === 'rec' || r.starting) return;
  r.starting = true;
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    r.starting = false;
    const n = e && e.name;
    r.err = n === 'NotAllowedError' || n === 'SecurityError' ? '麦克风没给权限（浏览器地址栏左边的图标里可以重新允许）' : n === 'NotFoundError' ? '没找到麦克风' : `打不开麦克风（${n || e}）`;
    r.phase = 'idle';
    renderRehearse();
    return;
  }
  r.starting = false;
  if (reh !== r) { stream.getTracks().forEach((t) => t.stop()); return; } // 等授权的时候窗口已经关了
  if (r.url) { URL.revokeObjectURL(r.url); r.url = ''; }
  Object.assign(r, { stream, levels: [], finals: [], interim: '', text: '', secs: 0, at: 0, err: '', chunks: [], srErr: '' });
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m));
  try { r.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); } catch (e) { r.rec = new MediaRecorder(stream); }
  const rec = r.rec;
  rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) r.chunks.push(ev.data); };
  rec.onstop = () => {
    if (reh !== r) return; // 窗口已关：录音丢掉
    r.url = URL.createObjectURL(new Blob(r.chunks, { type: rec.mimeType || 'audio/webm' }));
    if (r.phase === 'done') renderRehearse();
  };
  const AC = window.AudioContext || window.webkitAudioContext;
  try {
    r.ac = new AC();
    if (r.ac.state === 'suspended') r.ac.resume().catch(() => {});
    r.an = r.ac.createAnalyser();
    r.an.fftSize = 1024;
    r.ac.createMediaStreamSource(stream).connect(r.an);
    r.buf = new Float32Array(r.an.fftSize);
  } catch (e) { r.ac = null; r.an = null; }
  r.t0 = performance.now();
  r.phase = 'rec';
  rec.start(1000);
  const SR = speechRecCtor();
  if (SR) {
    try {
      const sr = new SR();
      sr.lang = 'zh-CN';
      sr.continuous = true;
      sr.interimResults = true;
      sr.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i];
          if (res.isFinal) r.finals.push({ t: Math.round((performance.now() - r.t0) / 100) / 10, text: res[0].transcript });
          else interim += res[0].transcript;
        }
        r.interim = interim;
        const live = $('rehLive');
        if (live && reh === r && r.phase === 'rec') live.textContent = `${r.finals.map((f) => f.text).join('')}${interim}` || '（边说边转文字…）';
      };
      sr.onerror = (ev) => { r.srErr = ev.error || 'error'; };
      // 停一会儿没声音浏览器会自己断：还在录就接着转
      sr.onend = () => { if (reh === r && r.phase === 'rec' && !r.srErr) { try { sr.start(); } catch (e) { /* 已经在转 */ } } };
      sr.start();
      r.sr = sr;
    } catch (e) { r.sr = null; }
  }
  renderRehearse();
  r.iv = setInterval(() => tickRehearse(r), REC_STEP);
}

function tickRehearse(r) {
  if (reh !== r || r.phase !== 'rec') return;
  const el = (performance.now() - r.t0) / 1000;
  let rms = 0;
  if (r.an) {
    r.an.getFloatTimeDomainData(r.buf);
    let sum = 0;
    for (let i = 0; i < r.buf.length; i++) sum += r.buf[i] * r.buf[i];
    rms = Math.sqrt(sum / r.buf.length);
  }
  // 按真实时间补齐（窗口在后台时定时器会变慢）：第几格就是第几个 50 ms
  const want = Math.floor((el * 1000) / REC_STEP);
  while (r.levels.length < want) r.levels.push(rms);
  const [lo, hi] = r.o.range;
  const clock = $('rehClock');
  if (clock) { clock.textContent = `${Math.floor(el)} 秒`; clock.className = el > hi ? 'warn-text' : el >= lo ? 'ok-text' : ''; }
  const lv = $('rehLevel');
  if (lv) lv.style.width = `${Math.min(100, Math.round(Math.sqrt(rms) * 220))}%`;
  const bar = $('rehBar');
  if (bar) { bar.style.width = `${Math.min(100, (el / (hi * 1.2)) * 100)}%`; bar.className = el > hi ? 'over' : el >= lo ? 'ok' : ''; }
  if (el >= Math.max(hi * 2, hi + 60)) stopRehearse();
}

/** 停：收麦克风、停转写；discard 为真时（关窗口）整次丢掉，不记成绩。 */
function stopRehearse(discard) {
  const r = reh;
  if (!r) return;
  clearInterval(r.iv);
  if (r.sr) { try { r.sr.onend = null; r.sr.stop(); } catch (e) { /* 已停 */ } }
  if (r.rec && r.rec.state !== 'inactive') { try { r.rec.stop(); } catch (e) { /* 已停 */ } }
  if (r.stream) r.stream.getTracks().forEach((t) => t.stop());
  if (r.ac) { try { r.ac.close(); } catch (e) { /* 已关 */ } r.ac = null; }
  if (discard) { if (r.url) URL.revokeObjectURL(r.url); reh = null; return; }
  if (r.phase !== 'rec') return;
  r.secs = Math.round((performance.now() - r.t0) / 100) / 10;
  const tail = r.interim.trim();
  r.text = `${r.finals.map((f) => f.text).join('')}${tail}`.trim();
  r.phase = 'done';
  saveRehearsal(r);
  renderRehearse();
}

/** 记下这次的成绩（同一次改了文字就更新那一条）。只贴文字、不到 20 个字的不记。 */
function saveRehearsal(r) {
  if (!r.levels.length && Array.from(r.text.trim()).length < 20) return;
  const rep = rehReportOf(r);
  const st = rep.stats;
  const L = lib();
  if (!L.rehearsals) L.rehearsals = [];
  if (!r.at) r.at = Date.now();
  const rec = { at: r.at, key: r.o.key, title: r.o.title, dur: st.dur, start: st.start, pauses: st.pauses, longest: st.longest, cpm: st.cpm, fillers: st.fillers, warn: rep.rows.filter((x) => x.level === 'warn').length, estimated: st.estimated, hasText: !!r.text.trim() };
  const i = L.rehearsals.findIndex((x) => x.at === r.at && x.key === r.o.key);
  if (i >= 0) L.rehearsals[i] = rec; else L.rehearsals.push(rec);
  L.rehearsals = normRehearsals(L.rehearsals);
  persistSoon();
  if (r.o.key.startsWith('intro')) updateIntroStats();
}

$('rehDlg').addEventListener('close', () => stopRehearse(true));
$('rehDlg').addEventListener('click', (ev) => {
  const mo = ev.target.closest('[data-memo-open]');
  if (mo) {
    $('rehDlg').close();
    if ($('practiceDlg').open) $('practiceDlg').close();
    openMemoAt(mo.dataset.memoOpen);
    return;
  }
  const b = ev.target.closest('[data-reh]');
  if (!b || !reh) return;
  const act = b.dataset.reh;
  const r = reh;
  if (act === 'start') startRehearse();
  else if (act === 'stop') stopRehearse();
  else if (act === 'paste') { r.phase = 'done'; renderRehearse(); const t = $('rehText'); if (t) t.focus(); }
  else if (act === 'dl' && r.url) {
    const a = document.createElement('a');
    a.href = r.url;
    a.download = `口述演练-${r.o.title.replace(/[\\/:*?"<>|\s]+/g, '')}-${fmtRehAt(r.at || Date.now()).replace(/[^\d]/g, '')}.webm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else if (act === 'mine' && r.o.drillId) {
    const d = (lib().drills || []).find((x) => x.id === r.o.drillId);
    const t = r.text.trim();
    if (!d || !t) { toast('先把说的内容转出来或贴进来'); return; }
    if (d.mine && d.mine.trim() && d.mine.trim() !== t) d.mine = `${t}\n\n（之前写的）${d.mine.trim()}`.slice(0, 1500);
    else d.mine = Array.from(t).slice(0, 1500).join('');
    persistSoon();
    if ($('practiceDlg').open && state.pr && state.pr.deck[state.pr.i] && state.pr.deck[state.pr.i].drill === d) renderCard();
    toast('已存进这道题的「我的答法」');
  }
});
let rehTextTimer = 0;
$('rehDlg').addEventListener('input', (ev) => {
  if (ev.target.id !== 'rehText' || !reh) return;
  const r = reh;
  r.text = ev.target.value;
  clearTimeout(rehTextTimer);
  rehTextTimer = setTimeout(() => {
    if (reh !== r) return;
    const box = $('rehReport');
    if (box) box.innerHTML = rehReportHtml(r);
    saveRehearsal(r);
  }, 300);
});

/**
 * 准备基础题按哪份 JD：这份简历「JD 匹配」里贴的 > 接下来最近一场面试那家的 > 最近一条还在进行的投递。
 * 返回 { jd, from }，from 是给人看的来源说明；都没有时 jd 为空（只按简历出题）。
 */
function prepJd() {
  const r = R();
  if (r.target.jd.trim()) return { jd: r.target.jd, from: '这份简历「JD 匹配」里的 JD', company: r.target.company };
  const u = upcomingRounds(lib().apps, localDay(Date.now()), 30).find((x) => x.app.jd.trim());
  if (u) return { jd: u.app.jd, from: `${u.app.company || '下一场'}的 JD（${u.round.name} ${aheadLabel(u.days)}）`, company: u.app.company };
  const a = sortApps(lib().apps).find((x) => x.jd.trim() && !['rejected', 'closed', 'offer'].includes(x.status));
  if (a) return { jd: a.jd, from: `${a.company || '最近一条投递'}的 JD`, company: a.company };
  return { jd: '', from: '', company: '' };
}

/** 「面试准备」里的技术基础题：按 JD 和简历排好的技术点，每个点几道高频题、练到几分、从简历哪条接。 */
function topicsHtml(plan, from) {
  if (!plan.length) return '';
  const showAll = state.topicsAll;
  const shown = showAll ? plan : plan.slice(0, 8);
  const scoreChip = (q) => (q.score ? `<span class="chip ${q.score >= 4 ? 'covered' : q.score <= 2 ? 'missing' : 'q'}">${q.score}/5</span>` : '');
  const linkHtml = (t) => (t.links.length
    ? `<div class="tp-links">从简历接：${t.links.slice(0, 3).map((b) => `<a data-loc="${b.entry ? `${b.base}.subtitle` : `${b.base}.memo`}">${esc(b.org)} · ${esc(b.label || '要点')}</a>`).join('、')}</div>`
    : '<div class="tp-links muted">简历里没有直接相关的经历：答完原理，说一个你会怎么用的场景，别硬编项目。</div>');
  const opened = state.openTopics || new Set();
  const rows = shown.map((t) => `<details class="topic" data-tp="${attr(t.name)}"${opened.has(t.name) ? ' open' : ''}><summary><b>${esc(t.name)}</b><span class="chip ${t.rank === 0 ? 'missing' : t.rank === 1 ? 'hidden' : 'q'}">${esc(t.why)}</span><span class="muted">${t.tried ? `练过 ${t.tried}/${t.questions.length} · 熟 ${t.done}` : `${t.questions.length} 道`}</span></summary>
    <ol>${t.questions.map((q) => `<li>${esc(q.text)} ${scoreChip(q)}</li>`).join('')}</ol>${linkHtml(t)}
    <button class="btn mini" data-topic="${attr(t.name)}">练这一组（${t.questions.length} 道）</button></details>`).join('');
  const more = plan.length > 8 ? `<button class="btn mini" data-topics-all="1">${showAll ? '收起' : `展开全部 ${plan.length} 个知识点`}</button>` : '';
  const area = topicArea(plan.map((t) => t.name)); // 产品 / 运营 / 设计的 JD：叫“专业基础题”
  return `<div class="sub-title">${area}题<span class="grow"></span><button class="btn mini" data-topic="*" title="只练基础题：按下面的顺序，每个知识点一道没练熟的">只练基础题</button></div>
    <p class="hint" style="margin-top:0">${from ? `按${esc(from)}和你的简历排：` : '还没贴 JD，先按你的简历排：'}JD 要求、简历也写了的最先——面试官几乎一定会顺着问。只给题目、不给标准答案：出声答一遍再打分，答完原理落到你自己的项目上。</p>
    ${rows}${more}`;
}

function renderPrep() {
  updateIntroStats();
  renderStories();
  const r = R();
  const L = lib();
  const stats = questionStats(L.apps);
  const bullets = bulletIndex(r);
  const memos = bullets.filter((b) => b.memo.trim()).length;
  const figureNoMemo = bullets.filter((b) => hasFigure(b.text) && !b.memo.trim()).length;
  const asked = bullets.reduce((n, b) => n + (stats[b.id] ? stats[b.id].asked : 0), 0);
  const deck = buildDeck(r, L.apps, L.practice, L.stories, null, jdFocus(r, prepJd().jd), undefined, soonAppId());
  const top = deck.filter((c) => c.kind !== 'story' && c.risk.score >= 3).slice(0, 5);
  const loose = looseQuestions(L.apps, r, L.snaps);
  const reasonChips = (reasons) => reasons.map((x) => `<span class="chip ${/口径|自评|被问|⚠|出处/.test(x) ? 'missing' : 'q'}">${esc(x)}</span>`).join('');
  const prio = top.map((c, i) => (c.kind === 'bullet'
    ? `<div class="prio" data-loc="${c.bullet.base}.memo"><span class="n">${i + 1}</span><div><b>${esc(c.bullet.org)} · ${esc(c.bullet.label || '要点')}</b><div class="chips" style="margin:3px 0 0">${reasonChips(c.risk.reasons)}</div></div></div>`
    : `<div class="prio" data-app="${attr(c.app.id)}"><span class="n">${i + 1}</span><div><b>${esc(trimText(c.q.text, 40))}</b><div class="chips" style="margin:3px 0 0">${reasonChips(c.risk.reasons)}</div></div></div>`)).join('');
  // 按经历分组列出全部要点
  const groups = [];
  bullets.forEach((b) => {
    const g = groups[groups.length - 1];
    if (g && g.org === b.org && g.role === b.role) g.items.push(b); else groups.push({ org: b.org, role: b.role, items: [b] });
  });
  // 整段经历的口径（经历备注）：放在这段经历的要点上面，点一下去改
  const entryMemo = (b) => {
    const base = b.base.replace(/\.bullets\.\d+$/, '');
    const e = getPath(r, base);
    if (!e || !str(e.memo).trim()) return '';
    // 复习材料一轮轮往后追加：最新的在最后、口径以最新一轮为准。行多时只列最近 8 行，全部在左边的经历备注里
    const ls = e.memo.trim().split('\n').filter((l) => l.trim());
    const more = ls.length > 8 ? ls.length - 8 : 0;
    return `<div class="entry-memo-text" data-loc="${base}.memo" title="点一下去改：整段经历的口径，不会打印"><b>经历备注（整段经历的口径）${more ? `<span class="muted">　共 ${ls.length} 行，这里列最近 8 行，点一下看全部</span>` : ''}</b>${esc(ls.slice(-8).join('\n'))}</div>`;
  };
  // 这段经历在面经里的深挖题：练过几道、平均几分，一点就练这一组（面试官顺着简历问的，多半就是这些）
  const entryDrills = (b) => {
    const e = getPath(r, b.base.replace(/\.bullets\.\d+$/, ''));
    const ds = e ? (L.drills || []).filter((d) => d.entryId === e.id && d.bank && !d.real) : [];
    if (!ds.length) return '';
    const done = ds.filter((d) => L.practice[d.id]);
    const avg = done.length ? done.reduce((n, d) => n + L.practice[d.id].score, 0) / done.length : 0;
    return `<div class="entry-drills"><span class="grow">面经里这段有 <b>${ds.length}</b> 道深挖题（极高 ${ds.filter((d) => d.pri >= 3).length}），练过 ${done.length}${done.length ? `，平均 ${avg.toFixed(1)}` : ''}</span><button class="btn mini" data-drill-src="${attr(ds[0].src)}">练 ${Math.min(12, ds.length)} 道</button></div>`;
  };
  const list = groups.map((g) => `<div class="prep-entry"><h4>${esc(g.org)}${g.role ? ` · ${esc(g.role)}` : ''}</h4>${entryMemo(g.items[0])}${entryDrills(g.items[0])}${g.items.map((b) => {
    const st = stats[b.id];
    const pr = L.practice[b.id];
    const tags = [];
    if (hasFigure(b.text) && !b.memo.trim()) tags.push('<span class="chip missing">数字未写口径</span>');
    auditReasons(memoAudit(b.text, b.rawMemo)).forEach((x) => tags.push(`<span class="chip missing" title="你备注里标的问题：面试官最可能顺着问">${esc(x)}</span>`));
    if (st) tags.push(`<span class="chip hidden">面试被问 ${st.asked} 次${st.avg ? ` · 自评 ${st.avg.toFixed(1)}` : ''}</span>`);
    if (pr) tags.push(`<span class="chip ${pr.score >= 4 ? 'covered' : 'q'}">练习 ${pr.score}/5</span>`);
    const qs = followUps(b.text);
    const mp = memoParts(b.rawMemo); // 用原文：抬头在不在要看原文，填没填两边一样
    const parts = MEMO_PARTS.map(([key, label]) => `<span class="mp${mp[key] ? ' on' : ''}" title="${mp[key] ? `已写：${label}` : `还没写：${label}`}">${label}</span>`).join('');
    const canTpl = mp.missing > 0;
    const pending = MEMO_PARTS.length - mp.filled - mp.missing; // 抬头在、内容还没填
    return `<div class="prep-b" data-loc="${b.base}.memo"><b>${esc(b.label || '要点')}</b>${tags.length ? `<div class="chips" style="margin:3px 0 0">${tags.join('')}</div>` : ''}
      ${b.memo.trim() ? `<div class="memo-text">${esc(b.memo)}</div>` : `<div class="no-memo">${b.rawMemo.trim() ? '模板已放好，还没填内容' : '还没写备注'}</div>`}
      <div class="mp-row">${parts}${canTpl ? `<button class="btn mini" data-memo-template="${attr(b.base)}" title="按四段补上还没有的抬头">补模板</button>` : pending > 0 ? `<span class="muted">${pending} 段待填</span>` : '<span class="muted">四段齐</span>'}</div>
      ${st && st.items.some(({ q }) => !b.memo.includes(q.text.trim())) ? `<div class="asked">${st.items.filter(({ q }) => !b.memo.includes(q.text.trim())).map(({ q, app, round }) => `<div>「${esc(q.text)}」<span class="muted">— ${esc(app.company || '某公司')} ${esc(round.name)}${q.score ? ` · ${q.score}/5` : ''}</span></div>`).join('')}</div>` : ''}
      ${qs.length ? `<div class="chips" style="margin:4px 0 0">${qs.map((q) => `<span class="chip q">${esc(q)}</span>`).join('')}</div>` : ''}</div>`;
  }).join('')}</div>`).join('');
  // 技能行：面试官同样顺着问（“写了 ArchUnit，CI 里跑吗”），口径和 ⚠ 写在它的备注里
  const lineGroups = [];
  lineIndex(r).forEach((b) => { const g = lineGroups[lineGroups.length - 1]; if (g && g.org === b.org) g.items.push(b); else lineGroups.push({ org: b.org, items: [b] }); });
  const lineList = lineGroups.map((g) => `<div class="prep-entry prep-lines"><h4>${esc(g.org)}<span class="muted">（技能行也会被追问）</span></h4>${g.items.map((b) => {
    const tags = auditReasons(memoAudit(b.text, b.rawMemo)).map((x) => `<span class="chip missing" title="你备注里标的问题：面试官最可能顺着问">${esc(x)}</span>`);
    return `<div class="prep-b" data-loc="${b.base}.memo"><b>${esc(b.label || '技能')}</b>${tags.length ? `<div class="chips" style="margin:3px 0 0">${tags.join('')}</div>` : ''}
      ${b.memo.trim() ? `<div class="memo-text">${esc(b.memo)}</div>` : '<div class="no-memo">还没写备注：这一行的技术用在哪段经历、到什么程度，被问到怎么接</div>'}</div>`;
  }).join('')}</div>`).join('');
  const rework = reworkItems(r, L.apps);
  const reworkRow = (it) => `<div class="rework"><div class="rmain"><b>${esc(it.where)}</b><div class="rwhy">${esc(it.why)}</div><div class="rtext">${esc(trimText(it.text, 90))}</div></div>
      <div class="racts">${it.path ? `<button class="btn mini" data-loc="${attr(it.path)}" title="${it.hasMemo ? '备注里已经有口径，跳过去再看一遍' : '把证据、边界、数字口径补进这条要点的备注'}">${it.hasMemo ? '看备注' : '去写口径'}</button>` : `<button class="btn mini" data-app="${attr(it.appId)}" title="打开这次面试的记录，在这题下面写答法要点">写答法</button>`}
      ${it.fix.length ? `<button class="btn mini" data-coach="${attr(`${it.fix[0].appId}:${it.fix[0].qid}`)}" title="生成复盘提示词给你常用的 AI，回复贴回来写进这题的笔记">AI 复盘</button><button class="btn mini" data-rework-done="${attr(it.fix.map((x) => `${x.appId}:${x.qid}`).join(','))}">已处理</button>` : ''}</div></div>`;
  // 已经未通过 / 放弃的那几家：题还值得练，但不算“待改”，默认收起
  const reOpen = rework.filter((it) => !it.closed);
  const reClosed = rework.filter((it) => it.closed);
  const reworkHtml = rework.length ? `<div class="sub-title">复盘待改（${reOpen.length}）</div>
    <p class="hint" style="margin-top:0">答得不好的题按题型给了下一步：项目题回去写口径，八股写答法要点，算法题隔天重写，场景题搭方案框架。改完点「已处理」，它就不再出现（可在投递记录里取消）。</p>
    ${reOpen.map(reworkRow).join('')}
    ${reClosed.length ? `<details class="rework-closed"><summary>已结束的那几家（${reClosed.length} 条，可以当题库练，不算待改）</summary>${reClosed.map(reworkRow).join('')}</details>` : ''}` : '';
  // 题库：简历要点之外被问到的（八股、算法、场景…）按技术点归拢，几家都问的排前面。挂在要点上的项目题在下面逐条准备里
  const bank = prepBank(loose);
  const opened = state.openTopics || new Set();
  const bankRows = bank.slice(0, state.bankAll ? 99 : 6).map((g) => `<details class="topic" data-tp="${attr(`bank:${g.key}`)}"${opened.has(`bank:${g.key}`) ? ' open' : ''}><summary><b>${esc(g.label)}</b><span class="chip ${g.companies.length > 1 ? 'missing' : 'q'}">${g.companies.length > 1 ? `${g.companies.length} 家都问过` : esc(g.companies[0])}</span><span class="muted">${g.items.length} 题${g.avg ? ` · 平均 ${g.avg.toFixed(1)}` : ''}</span></summary>
    <ol>${g.items.map(({ q, app, round, was }) => `<li>${esc(q.text)} <span class="muted">— ${esc(app.company || '某公司')} ${esc(round.name)}${q.score ? ` · ${q.score}/5` : ''}${was ? ` · 原来挂在「${esc(was)}」，这份简历里看不到了` : ''}</span>${q.note.trim() ? `<div class="muted bank-note">${esc(trimText(q.note, 160))}</div>` : ''}</li>`).join('')}</ol>
    <button class="btn mini" data-bank="${attr(g.key)}">练这一组（${g.items.length} 道）</button></details>`).join('');
  const bankHtml = bank.length ? `<div class="sub-title">题库：简历要点之外被问到的（${bank.reduce((n, g) => n + g.items.length, 0)} 题）</div>
    <p class="hint" style="margin-top:0">八股、算法、场景题按技术点归拢，几家都问的排最前——下一家多半也问。项目题挂在下面对应的要点上，行为题在故事库里。答法写在题目笔记里（「投递」里记，或用「AI 复盘」）。</p>
    ${bankRows}${bank.length > 6 ? `<button class="btn mini" data-bank-all="1">${state.bankAll ? '收起' : `展开全部 ${bank.length} 组`}</button>` : ''}` : '';
  const cov = prepCoverage(r);
  $('prepResult').innerHTML = `<div class="summary"><span><b>${bullets.length}</b>条要点</span><span><b>${memos}</b>有备注</span><span><b>${cov.full}</b>四段齐</span><span><b class="${figureNoMemo ? 'warn-text' : ''}">${figureNoMemo}</b>数字缺口径</span><span><b>${asked + loose.length}</b>面试问题</span></div>
    <div class="row"><button class="btn mini primary" data-cmd="practice">开始练习（按风险排序）</button><button class="btn mini" data-cmd="prepMd">导出准备稿</button><button class="btn mini" data-cmd="copyPrep">复制</button><button class="btn mini" data-cmd="importLedger" title="读取 ASu 的 career-claim-ledger.json（证据账本），或面试复盘 / 定时复习的 Markdown（里面“口径预警”“本轮先看”的条目），挂到对应要点的备注上">导入证据账本 / 复习口径</button></div>
    ${reworkHtml}
    ${prio ? `<div class="sub-title">优先准备</div>${prio}` : ''}
    ${drillsHtml()}
    ${bankHtml}
    ${(() => { const src = prepJd(); return topicsHtml(topicPlan(r, src.jd, L.practice, L.apps), src.from); })()}
    <div class="sub-title">逐条准备</div>
    <p class="hint" style="margin-top:0">点一条去写备注：证据出处、数字口径、你本人做了什么、失败和取舍。追问方向是按关键词给的通用提示。</p>
    ${list}${lineList}`;
}

/**
 * 「面试准备」里的复习题：定时复习 / 面试复盘里的模拟面试题和问答速记，按轮次列出练了几道、平均几分。
 * 「练复习题」先出到期的和上次答得差的，再是没练过的（新一轮在前），一次最多 12 道。
 */
/**
 * 一组复习题的题目列表（<li>）。只在这一组展开时才生成：几百道题平时都收着，面板每次重画不必把它们全排一遍；
 * 点开时（pane-prep 的 toggle）再填进去。
 */
function drillListHtml(src) {
  const L = lib();
  const PRI = ['低', '中', '高', '极高'];
  const scoreChip = (d) => { const p = L.practice[d.id]; return p ? `<span class="chip ${p.score >= 4 ? 'covered' : p.score <= 2 ? 'missing' : 'q'}">${p.score}/5</span>` : ''; };
  const tag = (d) => (d.real ? `<span class="muted">［${esc(trimText(d.topic || '真题', 12))}］</span>` : d.bank && /^准备稿 · /.test(d.src) ? (d.topic ? `<span class="muted">［${esc(trimText(d.topic, 12))}］</span>` : '') : d.bank ? `<span class="muted">［${PRI[d.pri === undefined ? 1 : d.pri]}${d.topic ? ` · ${esc(trimText(d.topic.split(' · ')[0], 12))}` : ''}］</span>`
    : d.kind === 'quick' ? '<span class="muted">［速记］</span>' : `<span class="muted">［${esc(trimText(d.topic || '模拟题', 18))}］</span>`);
  return L.drills.filter((d) => d.src === src).map((d) => `<li>${tag(d)}${esc(trimText(d.q, 90))} ${scoreChip(d)}</li>`).join('');
}

function drillsHtml() {
  const L = lib();
  const ds = drillStats(L.drills, L.practice);
  if (!ds.total) {
    return `<div class="sub-title">复习题</div><div class="row drill-acts"><button class="btn mini primary" data-cmd="bankPaste" title="从牛客、小红书、群聊复制的面经，自己整理的八股，AI 生成的问答：粘贴进来就是练习卡">粘贴题目 / 面经</button></div><p class="hint" style="margin-top:0">别人分享的面经、自己整理的八股、AI 生成的问答，点「粘贴题目 / 面经」贴进来就是练习卡；定时复习、项目面经（“面经-某项目.md”这类）、面试复盘的 Markdown 用上面「导入证据账本 / 复习口径」选进来：模拟面试题（30 秒讲法、连环追问、精炼要点）、问答速记、面经里每段经历的深挖题（按极高 / 高 / 中排）、复盘里面试官问过的原题，都会收进这里当练习卡：先出声答，再翻面看答案，打分后按间隔复习再见。</p>`;
  }
  const opened = state.openTopics || new Set();
  const showAll = state.drillsAll;
  const groupHtml = (g) => {
    const key = `drill:${g.src}`;
    const ent = g.entryId ? findEntryIn(R(), g.entryId) : null;
    const big = g.n > 15;
    const label = g.bank ? (big ? `练 12 道（${g.real ? '' : '极高先，'}到期和答得差的先来）` : `练这一组（${g.n} 道）`) : `练这一轮（${g.n} 道）`;
    return `<details class="topic" data-tp="${attr(key)}"${opened.has(key) ? ' open' : ''}><summary><b>${esc(g.src)}</b><span class="chip ${g.done === g.n ? 'covered' : 'q'}">练过 ${g.done}/${g.n}</span>${g.done ? `<span class="muted">平均 ${g.avg.toFixed(1)}</span>` : ''}${g.top && !g.real ? `<span class="muted">极高 ${g.top}</span>` : ''}${ent ? `<span class="muted">→ ${esc(ent.org)}</span>` : ''}</summary>
      <ol data-drill-list="${attr(g.src)}">${opened.has(key) ? drillListHtml(g.src) : ''}</ol>
      <div class="row"><button class="btn mini" data-drill-src="${attr(g.src)}">${label}</button><button class="btn mini danger" data-drill-del="${attr(g.src)}" title="从复习题里拿掉这一${g.bank ? '组' : '轮'}的题（练习记录一起删）">移除这一${g.bank ? '组' : '轮'}</button></div></details>`;
  };
  const isPrep = (g) => /^准备稿 · /.test(g.src);
  const banks = ds.rounds.filter((g) => g.bank && !isPrep(g));
  const preps = ds.rounds.filter(isPrep);
  const rounds = ds.rounds.filter((g) => !g.bank);
  const rows = `${banks.length ? `<div class="drill-group-title">项目深挖与面试真题（面经、面试复盘）</div>${banks.map(groupHtml).join('')}` : ''}${preps.length ? `<div class="drill-group-title">岗位准备稿（给某家公司备的问题和答法）</div>${preps.map(groupHtml).join('')}` : ''}${rounds.length ? `${banks.length ? '<div class="drill-group-title">定时复习</div>' : ''}${rounds.slice(0, showAll ? 99 : 4).map(groupHtml).join('')}` : ''}`;
  const more = rounds.length > 4 ? `<button class="btn mini" data-drills-all="1">${showAll ? '收起' : `展开全部 ${rounds.length} 轮`}</button>` : '';
  const todo = ds.due + ds.fresh;
  // 三个方向（面试每块都会问）：练了几道、平均几分；练得最少 / 最差的那块标出来
  const areaChips = DRILL_AREAS.filter(([k]) => ds.areas[k]).map(([k, label]) => {
    const a = ds.areas[k];
    const tone = !a.done ? 'q' : a.avg < 3 ? 'missing' : a.avg >= 4 ? 'covered' : 'q';
    return `<span class="chip ${tone}" title="${esc(label)}：${a.n} 道模拟题，练过 ${a.done} 道${a.done ? `，平均 ${a.avg.toFixed(1)}，≤3 分 ${a.weak} 道` : ''}">${esc(label)} ${a.done}/${a.n}${a.done ? ` · ${a.avg.toFixed(1)}` : ''}</span>`;
  }).join('');
  // 短板：练过的方向里平均最低的那块（只练了 1 道也照实说，不拿“样本少”当理由点名别的块）
  const weakest = DRILL_AREAS.filter(([k]) => ds.areas[k] && ds.areas[k].done >= 1).sort((x, y) => ds.areas[x[0]].avg - ds.areas[y[0]].avg || ds.areas[y[0]].done - ds.areas[x[0]].done)[0];
  const wa = weakest && ds.areas[weakest[0]];
  const weakTip = wa && wa.avg < 3.5 ? `「${weakest[1]}」这块平均 ${wa.avg.toFixed(1)}${wa.done === 1 ? '（只练了 1 道）' : ''}，是目前的短板。` : '';
  // 面试前一组：按下一场（或这份简历）的 JD 挑，有题的方向各至少一道
  const src = prepJd();
  const jdBtn = src.jd ? `<button class="btn mini" data-drill-jd="1" title="按${esc(src.from)}挑 9 道：JD 要的技术、上次答得差的、没练过的、面试官问过的先来；每个方向（Agent / 大模型 / 后端 / 项目深挖 / 面试真题，有题的）各至少一道">面试前一组（按 JD）</button>` : '';
  // 标题单独一行，按钮另起一行（窄面板里标题和两个按钮挤在一行会折得乱七八糟）
  return `<div class="sub-title">复习题（${ds.total} 道）</div>
    <div class="row drill-acts"><button class="btn mini${todo ? ' primary' : ''}" data-drill="*" title="到期的、上次答得差的先来，再是没练过的（新一轮在前）；一次最多 12 道">练复习题${todo ? `（到期 ${ds.due} · 没练过 ${ds.fresh}）` : ''}</button>${jdBtn}<button class="btn mini" data-cmd="bankPaste" title="从牛客、小红书、群聊复制的面经，自己整理的八股，AI 生成的问答：粘贴进来就是练习卡">粘贴题目 / 面经</button></div>
    ${areaChips ? `<div class="chips drill-areas">${areaChips}</div>` : ''}
    <p class="hint" style="margin-top:0">先出声答（先给 30 秒的结论），再翻面看答案、要点和连环追问，打分。「练复习题」混着出：每份材料最多占 1/4、每个方向最多 1/3，最新一轮定时复习也排得进来。${ds.weak ? `上次 ≤3 分的有 ${ds.weak} 道，会先出。` : ''}${weakTip}</p>
    ${rows}${more}`;
}

/**
 * 粘贴题目 / 面经：别人分享的面经、自己整理的八股、AI 生成的问答，贴进来就是练习卡。
 * 名字当一级标题一起解析（“字节 后端一面面经”→ 一行一题收成面试真题；点到简历上哪段经历就整组挂过去）；边打边预览认出了几道。
 */
function bankPasteDoc() {
  const name = $('bankName').value.trim() || '粘贴的面经';
  const text = $('bankText').value;
  const md = /^\s*#\s/.test(text) ? text : `# ${name}\n\n${text}`;
  return { md, name: `${name}.md` };
}
function bankPastePreview() {
  const text = $('bankText').value.trim();
  const box = $('bankPreview');
  if (!text) { box.textContent = ''; $('bankBtn').disabled = true; return null; }
  const doc = bankPasteDoc();
  const dr = drillsFrom(R(), lib().drills, [doc]);
  const dup = dr.files.reduce((n, f) => n + f.dup, 0);
  $('bankBtn').disabled = !dr.adds.length;
  if (!dr.adds.length) {
    box.innerHTML = dup ? `这 ${dup} 道都已经收过了。` : '还没认出题目：一行一题（“1.自我介绍”“- Redis 持久化有哪几种？”），或“Q：… A：…”，或“### 题目？”下面写答案。名字里带“面经 / 一面 / 拷打”时，不带问号的一行也算一题。';
    return null;
  }
  const real = dr.adds.filter((d) => d.real).length;
  const withA = dr.adds.filter((d) => d.a).length;
  const f = dr.files[0] || {};
  box.innerHTML = `认出 <b>${dr.adds.length}</b> 道${real ? `（${real} 道算面试真题）` : ''}，${withA ? `${withA} 道带答案` : '都没写答案（练的时候先自己答）'}${dr.adds.reduce((n, d) => n + d.follow.length, 0) ? `，${dr.adds.reduce((n, d) => n + d.follow.length, 0)} 个追问` : ''}${dup ? `；${dup} 道已经收过` : ''}${f.entry ? `；整组挂到「${esc(f.entry)}」` : ''}：<ol class="bank-pv">${dr.adds.slice(0, 6).map((d) => `<li>${esc(trimText(d.q, 60))}${d.follow.length ? `<span class="muted">（追问 ${d.follow.length}）</span>` : ''}</li>`).join('')}${dr.adds.length > 6 ? `<li class="muted">… 还有 ${dr.adds.length - 6} 道</li>` : ''}</ol>`;
  return dr;
}
function openBankPaste() {
  $('bankText').value = '';
  $('bankName').value = '';
  bankPastePreview();
  $('bankDlg').showModal();
  $('bankText').focus();
}
function bankApply() {
  const dr = bankPastePreview();
  if (!dr) return;
  const got = addDrills(dr.adds, dr.fill);
  $('bankDlg').close();
  const src = dr.adds[0].src;
  state.openTopics = state.openTopics || new Set();
  state.openTopics.add(`drill:${src}`);
  if (state.tab !== 'prep') { showHelper(); setTab('prep'); savePrefs(); }
  renderAssistant();
  toast(`已收进 ${got} 道「${src}」：点「练这一组」开始`);
}
$('bankText').addEventListener('input', bankPastePreview);
$('bankName').addEventListener('input', bankPastePreview);

/** 导入复习材料时的那一句：收几道模拟题、几道速记题进「复习题」，几道已经收过。 */
function drillLine(dr) {
  const deep = dr.adds.filter((d) => d.bank && !d.real);
  const real = dr.adds.filter((d) => d.real);
  const mock = dr.adds.filter((d) => d.kind === 'mock' && !d.bank).length;
  const quick = dr.adds.filter((d) => d.kind === 'quick').length;
  if (deep.length || real.length) {
    // 面经 / 面试复盘：说清每份收几道、极高几道、挂到哪段经历
    const per = dr.files.filter((f) => f.bank && f.mock).map((f) => `· ${f.real ? `真题 · ${f.bank}：${f.real} 道面试官问过的原题（背面先看上次现场暴露的问题和重答）` : f.prep ? `准备稿 · ${f.bank}：${f.mock} 道你备好答法的问题（反问、面试前核对、开场白不收）` : `面经 · ${f.bank}：${f.mock} 道深挖题（极高 ${f.top} 道）${f.entry ? `，挂到「${f.entry}」这段经历` : '，没对上简历里的哪段经历'}`}`).join('\n');
    const other = [mock && `${mock} 道模拟面试题`, quick && `${quick} 道问答速记`].filter(Boolean).join('、');
    const dup = dr.files.reduce((n, f) => n + f.dup, 0);
    return `复习题：收进\n${per}${other ? `\n· 另有 ${other}` : ''}${dup ? `\n（${dup} 道已经收过，跳过）` : ''}\n在「面试准备 → 复习题」里练：一组一次 12 道，极高频和面试官问过的先来，打分后按间隔复习再见。`;
  }
  const dup = dr.files.reduce((n, f) => n + f.dup, 0);
  const notes = dr.adds.reduce((n, d) => n + (d.notes || []).length, 0) + (dr.fill || []).reduce((n, f) => n + f.notes.length, 0);
  const noteTail = notes ? `；本轮口径里点名某道题的 ${notes} 条（“Q2 的数字按公开配置算”这类）跟着那道题，翻面先看到` : '';
  if (!dr.adds.length) return dup ? `复习题：${dup} 道都已经收过了${(dr.fill || []).length ? `，给其中 ${dr.fill.length} 道补上了口径` : ''}。` : '';
  return `复习题：收进 ${[mock && `${mock} 道模拟面试题`, quick && `${quick} 道问答速记`].filter(Boolean).join('、')}${dup ? `（${dup} 道已经收过，跳过）` : ''}${noteTail}——在「面试准备 → 复习题」里练：先出声答，再看 30 秒讲法，打分后按间隔复习再见。`;
}
/** 收进复习题（共用，所有简历一份；不随 Ctrl+Z 撤销——在「复习题」里可按轮移除）。 */
/** 收进复习题。返回真正收进去的道数；到了上限（DRILL_MAX）收不下的，提示一句（不再假装“已收进 N 道”）。 */
function addDrills(list, fill) {
  if (!list.length && !(fill || []).length) return 0;
  const L = lib();
  if (!L.drills) L.drills = [];
  const have = new Set(L.drills.map((d) => d.id));
  let n = 0;
  let full = 0;
  list.forEach((d) => {
    if (have.has(d.id)) return;
    if (L.drills.length >= DRILL_MAX) { full += 1; return; }
    L.drills.push(normDrills([d])[0]);
    have.add(d.id);
    n += 1;
  });
  if (full) setTimeout(() => toast(`复习题已经满 ${DRILL_MAX} 道，另有 ${full} 道没收进来：先在「面试准备 → 复习题」里移除练熟了、或已经不投的那几组，再导入一次`), 3400);
  // 以前收过、当时没带口径的题：补上（不改题目和练习记录）
  (fill || []).forEach((f) => { const d = L.drills.find((x) => x.id === f.id); if (d && !(d.notes || []).length) d.notes = normDrills([Object.assign({}, d, { notes: f.notes })])[0].notes; });
  persist();
  if (state.tab === 'prep') renderPrep();
  return n;
}
async function removeDrills(src) {
  const L = lib();
  const list = (L.drills || []).filter((d) => d.src === src);
  if (!list.length) return;
  if (!(await askConfirm(`从复习题里拿掉「${src}」的 ${list.length} 道题？这几道题的练习记录也一起删。（${list[0].bank ? '面经 / 复盘' : '复习材料'}文件不动，以后可以再导入）`, '移除'))) return;
  L.drills = L.drills.filter((d) => d.src !== src);
  list.forEach((d) => { delete L.practice[d.id]; });
  persist();
  renderPrep();
  toast(`已移除「${src}」的 ${list.length} 道复习题`);
}

/** 给一条要点的备注补上还缺的那几段（已有内容不动），并把光标放过去。 */
function fillMemoTemplate(base) {
  const item = getPath(R(), base);
  if (!item) return;
  const next = memoTemplate(item.memo);
  if (next === item.memo.trim()) { toast('四段的抬头都在了，把还没填的写上就行'); return; }
  item.memo = next;
  changed(true);
  locate(`${base}.memo`);
  toast('已补上还缺的段落，按提示替换成你自己的话');
}

/** 把「已处理」写回问题本身：不再出现在待改清单，投递记录里也能取消。 */
function markReworkDone(spec) {
  let n = 0;
  String(spec || '').split(',').filter(Boolean).forEach((pair) => {
    const idx = pair.lastIndexOf(':');
    const aid = pair.slice(0, idx);
    const qid = pair.slice(idx + 1);
    const app = lib().apps.find((a) => a.id === aid);
    if (!app) return;
    app.rounds.forEach((rd) => rd.questions.forEach((q) => { if (q.id === qid && !q.fixed) { q.fixed = true; n += 1; } }));
  });
  persist();
  renderPrep();
  renderApps();
  toast(n ? `已标记 ${n} 个问题为「已处理」` : '这一条已经处理过了');
}

function prepMarkdown() {
  const r = R();
  const L = lib();
  const stats = questionStats(L.apps);
  const out = [`# 面试准备稿 · ${activeDoc().name}`, '', `生成时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`];
  if (r.target.company || r.target.role) out.push(`目标：${[r.target.company, r.target.role].filter(Boolean).join(' · ')}`);
  // 面试前最该看的：自己在备注里标了问题的那几条（正文还没改的，想好被问到怎么说）
  const flagged = bulletIndex(r).concat(lineIndex(r)).map((b) => ({ b, au: memoAudit(b.text, b.rawMemo) })).filter((x) => x.au.flags.length || x.au.missing.length);
  if (flagged.length) {
    out.push('', `## 先别说错（备注里标了问题的 ${flagged.length} 条）`, '', '面试官最可能顺着这几处追问。正文还没改的，想好被问到怎么说；能改的，投递前改掉正文、删掉备注里那行 ⚠。');
    flagged.forEach(({ b, au }) => {
      out.push('', `- **${b.org} · ${b.label || '要点'}**`);
      au.flags.forEach((f) => out.push(`  - ⚠${au.acked.includes(f) ? '（已确认按口径讲）' : ''} ${f}`));
      if (au.missing.length) out.push(`  - ${au.missing.map((n) => `「${n}」`).join('')}在备注的口径里找不到出处`);
    });
  }
  [[1, '1 分钟'], [3, '3 分钟']].forEach(([w, l]) => {
    const t = r.prep[`intro${w}`].trim();
    if (!t) return;
    out.push('', `## 自我介绍（${l}版，约 ${speechStats(t).seconds} 秒）`, '', t);
    // 说出口的数字和说法：和简历、备注对一遍（红线和已标问题的写法先改掉）
    const rows = speechIssues(speechAudit(t, r)).filter((x) => x.level !== 'ok');
    if (rows.length) out.push('', '**开口前核对**：', '', rows.map((x) => `- ${x.level === 'warn' ? '⚠ ' : ''}${x.msg}`).join('\n'));
  });
  if (r.target.jd.trim()) {
    const m = matchJd(r, r.target.jd);
    const tip = (t) => (t.status === 'similar' ? `做过同类的 ${t.via}：准备好讲两者的异同、迁移要多久`
      : t.basic ? '基础题：面试大概率会问，准备好讲原理和一个用过的场景'
        : t.status === 'hidden' ? '只写在隐藏的经历里：这一份要不要放出来？'
          : t.bonus ? '加分项：做过就讲，没做过说清楚了解程度' : '做过吗？没做过怎么说明了解程度？');
    const missing = jdGaps(m);
    out.push('', '## JD 里有、简历里没直接写到的词', '', missing.length ? missing.map((t) => `- ${jdGapLabel(t)}：${tip(t)}`).join('\n') : '- 无');
  }
  {
    const src = prepJd();
    const plan = topicPlan(r, src.jd, lib().practice).slice(0, 10);
    if (plan.length) {
      out.push('', `## ${topicArea(plan.map((t) => t.name))}题（按${src.from || '简历'}排）`, '', '只有题目：出声答一遍，答完原理落到自己的经历上。');
      plan.forEach((t) => {
        out.push('', `### ${t.name}（${t.why}）${t.links.length ? `　从「${t.links[0].org} · ${t.links[0].label || '要点'}」接` : ''}`);
        t.questions.forEach((q) => out.push(`- [${q.score >= 4 ? 'x' : ' '}] ${q.text}${q.score ? `（练习 ${q.score}/5）` : ''}`));
      });
    }
  }
  const risky = lintResume(r, {}).filter((i) => /追问|夸大|“参与”/.test(i.msg));
  if (risky.length) out.push('', '## 体检提示的追问风险', '', risky.map((i) => `- ${i.msg}`).join('\n'));
  let org = '';
  bulletIndex(r).forEach((b) => {
    if (b.org !== org) {
      org = b.org;
      out.push('', `## ${b.org}${b.role ? ` · ${b.role}` : ''}`);
      const e = getPath(r, b.base.replace(/\.bullets\.\d+$/, ''));
      if (e && str(e.memo).trim()) out.push('', `**整段经历的口径**：\n\n${e.memo.trim()}`);
    }
    out.push('', `### ${b.label || '要点'}`, '', `> ${plain(b.text)}`, '');
    out.push(b.memo.trim() ? `**我的备注**：\n\n${b.memo.trim()}` : `**我的备注**：（待补${hasFigure(b.text) ? '：数字口径、' : '：'}证据出处、个人动作）`);
    const st = stats[b.id];
    if (st) out.push('', '**面试里真被问过**：', '', st.items.map(({ q, app, round }) => `- 「${q.text.trim()}」（${app.company || '某公司'} ${round.name}${q.score ? `，自评 ${q.score}/5` : ''}）${q.note.trim() ? `\n  - 复盘：${q.note.trim().replace(/\n/g, ' ')}` : ''}`).join('\n'));
    const qs = followUps(b.text);
    if (qs.length) out.push('', '**可能的追问**：', '', qs.map((q) => `- ${q}`).join('\n'));
  });
  const lm = lineIndex(r).filter((b) => b.memo.trim());
  if (lm.length) {
    out.push('', '## 技能行（写了备注的）');
    lm.forEach((b) => out.push('', `### ${b.org} · ${b.label || '技能'}`, '', `> ${plain(b.text)}`, '', `**我的备注**：\n\n${b.memo.trim()}`));
  }
  const ss = storyStats(r, L.stories);
  if (ss.written) {
    out.push('', `## 行为面故事（已备 ${ss.written}/${ss.total} 题）`);
    ss.items.filter((i) => i.written).forEach((i) => {
      out.push('', `### ${i.short}${i.org ? ` · ${i.org}` : ''}（约 ${i.seconds} 秒）`, '', `> ${i.q}`, '', i.text.trim());
      const rows = speechIssues(speechAudit(i.text, r)).filter((x) => x.level !== 'ok');
      if (rows.length) out.push('', '**开口前核对**：', '', rows.map((x) => `- ${x.level === 'warn' ? '⚠ ' : ''}${x.msg}`).join('\n'));
    });
    const miss = ss.items.filter((i) => !i.written).map((i) => i.short);
    if (miss.length) out.push('', `还没准备：${miss.join('、')}`);
  }
  // 复习题里上次 ≤3 分的：面试前最该再过一遍的那几道（带 30 秒讲法）
  const weakDrills = (L.drills || []).filter((d) => L.practice[d.id] && L.practice[d.id].score <= 3);
  if (weakDrills.length) {
    out.push('', `## 复习题里答得不好的（${weakDrills.length} 道，上次 ≤3 分）`);
    weakDrills.forEach((d) => out.push('', `### ${d.q}`, '', `（${d.src}${d.topic ? ` · ${d.topic}` : ''} · 上次 ${L.practice[d.id].score}/5）`, '', d.mine ? `**我的答法**：${d.mine.replace(/\n+/g, ' ')}\n` : '', d.a ? `**${d.real ? '重答' : d.bank ? '口播答案' : d.kind === 'quick' ? '速记答案' : '30 秒讲法'}**：${d.a.replace(/\n+/g, ' ')}` : '', d.points ? `\n**${d.bank ? '补充' : '精炼要点'}**：\n\n${d.points}` : ''));
  }
  const loose = looseQuestions(L.apps, r, L.snaps);
  if (loose.length) {
    out.push('', '## 面试里被问到的其他问题', '');
    loose.forEach(({ q, app, round, was }) => out.push(`- 「${q.text.trim()}」（${app.company || '某公司'} ${round.name}${q.score ? `，自评 ${q.score}/5` : ''}${was ? `，原来挂在「${was}」` : ''}）${q.note.trim() ? `\n  - 复盘：${q.note.trim().replace(/\n/g, ' ')}` : ''}`));
  }
  return `${out.join('\n')}\n`;
}

/* =================== 练习模式 =================== */
function startPractice(opts) {
  const o = opts && typeof opts === 'object' && !opts.tagName ? opts : {}; // 从按钮点进来时参数是按钮本身
  const plan = topicPlan(R(), prepJd().jd, lib().practice, lib().apps);
  let deck;
  if (o.drills === 'jd') { const pj = prepJd(); deck = drillsForJd(lib().drills, lib().practice, jdFocus(R(), pj.jd), undefined, 9, pj.company); }
  else if (o.drills) {
    const n = (lib().drills || []).filter((d) => d.src === o.drills).length;
    deck = drillCards(lib().drills, lib().practice, undefined, o.drills === '*' ? { max: 12 } : n > 15 ? { src: o.drills, max: 12 } : { src: o.drills });
  }
  else if (o.bank) deck = bankCards(prepBank(looseQuestions(lib().apps, R(), lib().snaps)).find((g) => g.key === o.bank));
  else if (o.retry) deck = o.retry;
  else if (o.topic === '*') deck = topicCards(plan, 12, 1);
  else if (o.topic) deck = topicCards(plan, 0, 0, o.topic);
  else deck = buildDeck(R(), lib().apps, lib().practice, lib().stories, topicCards(plan).concat(deckDrills(lib().drills, lib().practice)), jdFocus(R(), prepJd().jd), undefined, soonAppId());
  if (!deck.length) { toast(o.drills ? ((lib().drills || []).length ? '复习题都练过了，还没到复习时间' : '还没有复习题：先在「面试准备」里导入定时复习的 Markdown') : o.topic ? '这一组都练熟了（都在 4 分以上）' : '还没有可练习的要点'); return; }
  state.pr = { deck, i: 0, flipped: false, t0: Date.now(), done: [] };
  clearInterval(state.prTimer);
  state.prTimer = setInterval(tickPractice, 500);
  if (!$('practiceDlg').open) $('practiceDlg').showModal();
  renderCard();
}

function tickPractice() {
  const el = $('pcTimer');
  if (!el || !state.pr) return;
  const s = Math.floor((Date.now() - state.pr.t0) / 1000);
  el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const c = state.pr.deck[state.pr.i];
  const mock = c && c.kind === 'drill' && c.drill.kind === 'mock';
  const quick = c && c.kind === 'drill' && c.drill.kind === 'quick';
  const limit = mock ? 180 : quick ? 45 : 120; // 模拟题按 3 分钟完整答案，速记 30 秒左右，其余 1–2 分钟
  el.classList.toggle('long', s > limit);
  el.title = s > limit ? (mock ? '超过 3 分钟：先用 30 秒给结论，再挑两三点展开' : quick ? '速记题 30 秒内说完' : '超过 2 分钟：面试里先给结论，再展开细节')
    : mock ? '模拟题：30 秒给结论，3 分钟内讲完' : quick ? '速记题：30 秒内说完' : '一条要点建议 1–2 分钟讲清';
}

function renderCard() {
  const pr = state.pr;
  const c = pr.deck[pr.i];
  $('pcProgress').textContent = c ? `${pr.i + 1} / ${pr.deck.length}` : `完成 ${pr.done.length} 条`;
  if (!c) { renderPracticeSummary(); return; }
  let front;
  let back;
  if (c.kind === 'bullet') {
    const b = c.bullet;
    const qs = followUps(b.text);
    // 备注里自己标的问题（⚠、数字找不到出处）放在正面：这几处面试官最可能顺着问，先想好怎么说再翻面看口径
    const au = memoAudit(b.text, b.rawMemo);
    const flagHtml = au.flags.length || au.missing.length
      ? `<div class="pc-flag"><b>你备注里标的问题：面试官最可能顺着问，先想好怎么说</b><ul>${au.flags.map((f) => `<li>⚠${au.acked.includes(f) ? '（已确认按口径讲）' : ''} ${esc(f)}</li>`).join('')}${au.missing.length ? `<li>${au.missing.map((n) => `「${esc(n)}」`).join('')}在备注的口径里找不到出处：被问“这个数怎么来的”，你怎么答？</li>` : ''}</ul></div>`
      : '';
    front = `<div class="pc-where">${esc(b.org)} · ${esc(b.label || '要点')}</div><div class="pc-text">${richHtml(b.text)}</div>
      <div class="chips">${c.risk.reasons.map((x) => `<span class="chip ${/口径|自评|被问|⚠|出处/.test(x) ? 'missing' : 'q'}">${esc(x)}</span>`).join('')}</div>${flagHtml}
      <p class="hint">${b.line ? '这是技能行：挑面试官最可能追问的那个技术，出声讲用在哪段经历、到什么程度、原理是什么，答完落回项目。' : '先不看答案，出声讲一遍：背景 → 你做了什么 → 怎么验证 → 结果和取舍。'}${qs.length ? '接着准备被追问：' : ''}</p>
      ${qs.length ? `<ul class="pc-qs">${qs.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}`;
    // 已经写进备注的问题不再重复列出
    const asked = c.stat ? c.stat.items.filter(({ q }) => !b.memo.includes(q.text.trim())).map(({ q, app, round }) => `<div class="pc-asked">「${esc(q.text)}」— ${esc(app.company || '某公司')} ${esc(round.name)}${q.note.trim() ? `<div>${esc(q.note)}</div>` : ''}</div>`).join('') : '';
    back = `${b.memo.trim() ? `<div class="pc-back">${esc(b.memo)}</div>` : `<div class="pc-back none">这条还没写备注。<button class="btn mini" data-pc="memo">去写备注</button></div>`}${asked ? `<div class="sub-title">面试里真被问过</div>${asked}` : ''}`;
  } else if (c.kind === 'topic') {
    const t = c.topic;
    const links = t.links.slice(0, 3);
    front = `<div class="pc-where">${topicArea(t.name)} · ${esc(t.name)}</div><div class="pc-text">${esc(c.q.text)}</div>
      <div class="chips">${c.risk.reasons.map((x) => `<span class="chip q">${esc(x)}</span>`).join('')}</div>
      <p class="hint">先给结论，再讲原理（为什么这样设计），最后落到${links.length ? '你自己的项目：' : '一个你会怎么用的场景。'}</p>
      ${links.length ? `<ul class="pc-qs">${links.map((b) => `<li>${esc(b.org)} · ${esc(b.label || '要点')}</li>`).join('')}</ul>` : ''}`;
    back = links.length
      ? links.map((b) => `<div class="pc-back"><b>${esc(b.org)} · ${esc(b.label || '要点')}</b><br>${esc(plain(b.text))}${b.memo && b.memo.trim() ? `<div class="muted" style="margin-top:4px">${esc(trimText(b.memo, 160))}</div>` : ''}</div>`).join('')
      : '<div class="pc-back none">简历里没有直接相关的经历。答完原理别硬编项目，说清楚了解到什么程度。</div>';
  } else if (c.kind === 'drill') {
    // 复习题：正面只有题目（和它挂的那条要点、备注里标的问题），背面是 30 秒讲法、精炼要点、连环追问
    const d = c.drill;
    const b = d.bulletId ? bulletIndex(R()).concat(lineIndex(R())).find((x) => x.id === d.bulletId) : null;
    const au = b ? memoAudit(b.text, b.rawMemo) : null;
    const flagHtml = au && au.open.length ? `<div class="pc-flag"><b>这题问到的那条要点，你备注里标了问题</b><ul>${au.open.map((f) => `<li>⚠ ${esc(f)}</li>`).join('')}</ul></div>` : '';
    // 面经题挂着整段经历：正面写明“问的是哪段”，背面带上这段经历的口径（经历备注最近 4 行）
    const ent = d.entryId ? findEntryIn(R(), d.entryId) : null;
    const entMemo = ent && str(ent.memo).trim() ? ent.memo.trim().split('\n').filter((l) => l.trim()).slice(-4).join('\n') : '';
    const priTag = d.bank && !d.real ? ['低', '中', '高', '极高'][d.pri === undefined ? 1 : d.pri] : '';
    const where = d.real ? `面试真题 · ${esc(d.bank)}${(d.notes || []).length ? ' · 面试官原话' : ''}${d.topic ? ` · ${esc(d.topic)}` : ''}`
      : d.bank && /^准备稿 · /.test(d.src) ? `${esc(d.src)}${d.topic ? ` · ${esc(d.topic)}` : ''}`
      : d.bank ? `项目深挖 · ${esc(d.src)}${d.topic ? ` · ${esc(d.topic)}` : ''}${priTag ? ` · 【${priTag}】` : ''}`
        : `复习题 · ${esc(d.src)}${d.kind === 'quick' ? ' · 问答速记' : d.topic ? ` · ${esc(d.topic)}` : ''}`;
    const hint = d.real ? (d.notes || []).length ? '这是面试官的原话：先一句话直接回答，再展开。上次现场哪里没答好，翻面先看。' : '这家真问过：先一句话直接回答，再展开；说到自己的项目就用简历上的真实数字。'
      : d.kind === 'quick' ? '30 秒内说出来：先给结论，再补一句为什么。' : '先用 30 秒给结论，再展开；说到数字就想好口径（分子分母、哪次实验、是不是构造的）。';
    front = `<div class="pc-where">${where}</div><div class="pc-text">${esc(d.q)}</div>
      <div class="chips">${c.risk.reasons.map((x) => `<span class="chip ${/该复习|没练|面试官问过/.test(x) ? 'missing' : 'q'}">${esc(x)}</span>`).join('')}</div>
      ${ent ? `<div class="pc-link">问的是「${esc(ent.org)}${ent.role ? ` · ${esc(ent.role)}` : ''}」这段：按简历上的写法讲，数字以经历备注里的口径为准</div>` : ''}
      ${b ? `<div class="pc-link">从「${esc(b.org)} · ${esc(b.label || '要点')}」接：${esc(trimText(plain(b.text), 90))}</div>` : ''}${flagHtml}
      <p class="hint">${hint}</p>`;
    const notesTitle = d.real ? '上次现场暴露的问题（这次先避开）' : d.bank ? '面经里标了“待核”的地方（没核实前别说死）' : `这道题的口径（${esc(d.src)}，开口前先对一遍）`;
    const aTitle = d.real ? '重答' : d.bank && /^准备稿 · /.test(d.src) ? '你备的答法' : d.bank ? '口播答案' : d.kind === 'quick' ? '速记答案' : '30 秒讲法';
    const noAnswer = !d.a ? `<div class="pc-back"><b>材料里没写答案</b>\n先出声答完，再对照你的简历和备注给自己打分；答不上来的打 1–2 分，明天还会再出。${ent ? '' : '\n这题要是顺着简历某段经历问的，答案里就用那段的真实数字和口径。'}</div>` : '';
    // 我的答法：答完用自己的话写下来（尤其是没写答案的真题），下次翻面先看到；存在复习题里，换简历也在
    const mineBox = `<div class="sub-title">我的答法<span class="muted">（用自己的话、简历上的真实数字写下来；下次翻面先看到）</span></div><textarea class="pc-mine" data-drill-mine="${attr(d.id)}" rows="${d.mine ? 4 : 2}" placeholder="${d.a ? '参考答案太长、不像自己会说的话？在这里写你自己的版本' : '材料里没写答案：答完把你的版本写在这里'}">${esc(d.mine || '')}</textarea>`;
    back = `${d.mine ? mineBox : ''}${(d.notes || []).length ? `<div class="pc-flag"><b>${notesTitle}</b><ul>${d.notes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}${d.a ? `<div class="pc-back"><b>${aTitle}</b>\n${esc(d.a)}</div>` : noAnswer}${d.points ? `<div class="pc-back"><b>${d.bank ? '补充（STAR、收尾、关键词、反例）' : '精炼要点'}</b>\n${esc(d.points)}</div>` : ''}
      ${d.follow.length ? `<div class="sub-title">接着可能追问（先自己答，再点开看）</div>${d.follow.map((f) => (f.a ? `<details class="pc-follow"><summary>${esc(f.q)}</summary><div>${esc(f.a)}</div></details>` : `<div class="pc-follow plain" title="材料里只列了这个追问，没写答法：自己想好怎么接">${esc(f.q)}<span class="muted">（只有问题）</span></div>`)).join('')}` : ''}
      ${d.mine ? '' : mineBox}
      ${entMemo ? `<div class="sub-title">「${esc(ent.org)}」的口径（经历备注，最近 4 行）</div><div class="pc-back">${esc(entMemo)}</div>` : ''}
      ${b && b.memo.trim() ? `<div class="sub-title">这条要点的备注</div><div class="pc-back">${esc(b.memo)}</div>` : ''}`;
  } else if (c.kind === 'story') {
    const st = c.story;
    front = `<div class="pc-where">行为面 · ${esc(st.short)}${st.org ? ` · 用「${esc(st.org)}」` : ''}</div><div class="pc-text">${esc(st.q)}</div>
      <div class="chips">${c.risk.reasons.map((x) => `<span class="chip q">${esc(x)}</span>`).join('')}</div>
      <p class="hint">按 STAR 讲：情境、任务各一句，行动讲细（你本人做了什么），结果带数字。控制在 1–2 分钟，超过 2 分钟计时会变红。</p>`;
    back = `<div class="pc-back">${esc(st.text)}</div>`;
  } else {
    // 面试真题：按题型说怎么练（算法隔天重写、八股写答法、场景搭框架、HR 想口径）
    const kind = Q_KIND_LABEL[questionKind(c.q.text)];
    const adv = c.q.bulletId ? null : questionAdvice(c.q.text, new Set(resumeTechNames(R())));
    front = `<div class="pc-where">${esc(c.app.company || '某公司')} · ${esc(c.round.name)}${kind ? ` · ${esc(kind)}` : ''}</div><div class="pc-text">${esc(c.q.text)}</div>
      <div class="chips">${c.risk.reasons.map((x) => `<span class="chip q">${esc(x)}</span>`).join('')}</div>
      <p class="hint">出声完整答一遍。${adv ? esc(adv.why) : ''}</p>`;
    back = c.q.note.trim() ? `<div class="pc-back">${esc(c.q.note)}</div>` : '<div class="pc-back none">当时没记答法。<button class="btn mini" data-pc="coach">AI 复盘这题</button></div>';
  }
  $('pcBody').innerHTML = `${front}${pr.flipped ? back : `<button class="btn" data-pc="flip" style="margin-top:10px">${c.kind === 'drill' ? '看答案（空格）' : '看我的备注（空格）'}</button>`}
    <div class="rate">${[1, 2, 3, 4, 5].map((s) => `<button class="btn" data-pc="rate" data-s="${s}">${s} ${SCORE_LABELS[s]}</button>`).join('')}<button class="btn" data-pc="skip" title="→">跳过</button><button class="btn" data-pc="rec" title="录下来答：看实际时长、卡在哪、口头禅，说出口的数和简历对一遍（录音只在本机）">● 录音作答</button></div>
    <p class="hint">按 1–5 给自己打分，会记下来；分低的下次排在前面。</p>`;
}

function renderPracticeSummary() {
  const pr = state.pr;
  clearInterval(state.prTimer);
  if (!pr.done.length) { $('pcBody').innerHTML = '<div class="empty">这一轮没有打分。</div>'; return; }
  const avg = pr.done.reduce((n, d) => n + d.score, 0) / pr.done.length;
  const weak = pr.done.filter((d) => d.score <= 2);
  $('pcBody').innerHTML = `<div class="summary"><span><b>${pr.done.length}</b>练了几条</span><span><b>${avg.toFixed(1)}</b>平均分</span><span><b>${weak.length}</b>需要重练</span></div>
    ${weak.length ? `<div class="sub-title">答得不好的</div>${weak.map(({ c }) => (c.kind === 'bullet'
      ? `<div class="prio" data-pc="memo-of" data-loc="${c.bullet.base}.memo"><div><b>${esc(c.bullet.org)} · ${esc(c.bullet.label || '要点')}</b><div class="muted">点这里去补备注</div></div></div>`
      : c.kind === 'story'
        ? `<div class="prio" data-pc="story" data-key="${c.story.key}"><div><b>行为面 · ${esc(c.story.short)}</b><div class="muted">点这里去改这个故事</div></div></div>`
        : c.kind === 'topic'
          ? `<div class="prio"><div><b>${esc(c.q.text)}</b><div class="muted">${topicArea(c.topic.name)} · ${esc(c.topic.name)}：下次会排在前面</div></div></div>`
          : c.kind === 'drill'
            ? `<div class="prio"><div><b>${esc(trimText(c.drill.q, 80))}</b><div class="muted">复习题 · ${esc(c.drill.src)}：明天再见，下次排在前面</div></div></div>`
          : `<div class="prio"><div><b>${esc(c.q.text)}</b></div></div>`)).join('')}` : '<p class="hint">没有低于 3 分的，保持住。</p>'}
    ${drillAreaSummary(pr.done)}
    <p class="hint">${reviewPlanText(pr.done)}</p>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-pc="again">${weak.length ? `重练答得不好的 ${weak.length} 条` : '再练一轮'}</button></div>`;
}

/** 这一轮练了复习题的话：按 Agent / 大模型 / 后端分开给平均分，哪块弱一眼看出来。 */
function drillAreaSummary(done) {
  const by = new Map();
  done.forEach(({ c, score }) => {
    if (c.kind !== 'drill' || c.drill.kind !== 'mock') return;
    const k = drillArea(c.drill);
    const g = by.get(k) || { n: 0, sum: 0 };
    g.n += 1; g.sum += score; by.set(k, g);
  });
  if (!by.size) return '';
  const label = new Map(DRILL_AREAS);
  const parts = [...by.entries()].map(([k, g]) => `${label.get(k) || '其他'} ${g.n} 道平均 ${(g.sum / g.n).toFixed(1)}`);
  // 平均最低的那块（同分时练得多的那块更可信，排前）；只练了 1 道也照实说
  const worst = [...by.entries()].sort((a, b) => a[1].sum / a[1].n - b[1].sum / b[1].n || b[1].n - a[1].n)[0];
  const wAvg = worst ? worst[1].sum / worst[1].n : 5;
  return `<p class="hint">复习题按方向：${parts.join('，')}。${by.size > 1 && wAvg < 3.5 ? `「${label.get(worst[0]) || '其他'}」最弱${worst[1].n === 1 ? '（只练了 1 道）' : ''}，下次先练这块。` : ''}</p>`;
}

/** 这一轮练完，什么时候再见：按间隔复习的规则（1–2 分明天，3 分 3 天后，4 分 7 天后，5 分两周后）。 */
function reviewPlanText(done) {
  const by = new Map();
  done.forEach(({ c }) => { const rv = reviewState(lib().practice[c.key]); if (rv) by.set(rv.gap, (by.get(rv.gap) || 0) + 1); });
  const parts = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([d, n]) => `${d === 1 ? '明天' : `${d} 天后`} ${n} 条`);
  return parts.length ? `按间隔复习，下次再见：${parts.join('，')}。到时候「今天先做」会提醒。` : '';
}

/** 「面试准备」的题库：只收简历要点之外的题（looseQuestions 的口径：没挂要点、或挂的要点这份里看不到了）。 */
function prepBank(loose) {
  const keep = (q) => keep.was.has(q.id);
  keep.was = new Map(loose.map((x) => [x.q.id, x.was || '']));
  return questionBank(lib().apps, keep);
}

/** 题库里一组题的练习卡（不管当场分数高低，整组都练）。 */
function bankCards(g) {
  if (!g) return [];
  return g.items.map(({ q, app, round }, i) => {
    const [w, why] = reviewWeight(lib().practice[`q:${q.id}`]);
    return { key: `q:${q.id}`, kind: 'question', q, app, round, order: i, risk: { score: 1 + w, reasons: [`${g.label} · ${g.companies.length > 1 ? `${g.companies.length} 家都问过` : g.companies[0]}`, why] } };
  });
}

/** 标了「未通过」：问一句挂在哪、为什么，写进备注（复盘时用）；这家的题挪进“已结束的那几家”。 */
async function askRejectReason(a) {
  const why = await askText('挂在哪一轮、你觉得是什么原因？写进这条的备注，复盘时用（可以留空）', '');
  if (why && why.trim()) {
    a.note = [a.note.trim(), `【未通过 ${localDay(Date.now())}】${why.trim()}`].filter(Boolean).join('\n');
    const box = $('appBody') && $('appBody').querySelector('[data-ap="note"]');
    if (box) { box.value = a.note; autoGrow(box); }
    persistSoon();
  }
  toast('这家答得不好的题挪进了「面试准备」的“已结束的那几家”：可以当题库练，不算待改');
}

/** 标了 Offer：记下答复截止、薪资、入职时间；还有别家在走流程的，提醒别急着拒、也别忘了关。 */
async function askOffer(a) {
  const info = await askText('恭喜！答复截止日期、薪资、入职时间（写进这条的备注；可以留空）', '');
  if (info && info.trim()) {
    a.note = [a.note.trim(), `【Offer ${localDay(Date.now())}】${info.trim()}`].filter(Boolean).join('\n');
    const box = $('appBody') && $('appBody').querySelector('[data-ap="note"]');
    if (box) { box.value = a.note; autoGrow(box); }
    persistSoon();
  }
  const live = lib().apps.filter((x) => x !== a && !appEnded(x));
  toast(live.length ? `还有 ${live.length} 家在走流程：答复截止前想清楚再拒；决定不去的，在「投递」里改成“已放弃”，日程和提醒就不再出现` : '这家的题不再算待改；「面试准备」的题库里还能整组练',
    live.length ? { label: '看投递', run: () => { showHelper(); setTab('apps'); savePrefs(); renderAssistant(); } } : undefined);
}

/** 下一场技术面 / 主管面是哪一家（7 天内）：练习卡组里这家问过的题加权。 */
function soonAppId() {
  const u = upcomingRounds(lib().apps, localDay(Date.now()), 7).find((x) => roundType(x.round.name) !== 'hr');
  return u ? u.app.id : '';
}

/* =================== AI 教练：复盘一道题 / 模拟下一轮 =================== */
function findQ(appId, qid) {
  const app = lib().apps.find((a) => a.id === appId);
  for (const round of (app ? app.rounds : [])) { const q = round.questions.find((x) => x.id === qid); if (q) return { app, round, q }; }
  return null;
}

function openCoach(o) {
  const app = lib().apps.find((a) => a.id === o.appId);
  if (!app) return;
  const review = o.mode === 'review';
  let prompt;
  if (review) {
    const hit = findQ(o.appId, o.qid);
    if (!hit) return;
    const basis = appSnap(app) || R();
    const bullet = hit.q.bulletId ? bulletIndex(basis).find((b) => b.id === hit.q.bulletId) || null : null;
    const live = liveDoc(app);
    const memo = bullet ? sharedMemo(bullet, live ? live.resume : null, lib().docs.map((d) => d.resume)) : '';
    prompt = reviewPrompt({ q: hit.q, app, round: hit.round, bullet, memo });
    $('coachTitle').textContent = `AI 复盘：${trimText(hit.q.text, 26)}`;
    $('coachHint').textContent = '复制提示词给你常用的 AI（不含姓名和联系方式），把回复贴到下面。只收「应该 / 追问 / 别说」开头的行，写进这题的笔记——练习卡背面、题库和下一轮速览都会带上。';
  } else {
    const live = liveDoc(app);
    prompt = mockPrompt({ app, resume: (live && live.resume) || appSnap(app) || R(), today: localDay(Date.now()) });
    $('coachTitle').textContent = `AI 模拟面试：${app.company || '未填公司'}`;
    $('coachHint').textContent = '复制给你常用的 AI，它会扮演这家下一轮的面试官一问一答（简历已脱敏）。练完把它总结里“要补”的点写进要点备注或故事库；模拟的题不要记进投递，免得算成真实面试。';
  }
  state.coach = o;
  $('coachPrompt').value = prompt;
  $('coachMeta').textContent = `约 ${Array.from(prompt).length} 字`;
  $('coachReplyBox').hidden = !review;
  $('coachApply').hidden = !review;
  $('coachReply').value = '';
  $('coachPreview').innerHTML = '';
  $('coachApply').disabled = true;
  $('coachSummary').textContent = '';
  if (!$('coachDlg').open) $('coachDlg').showModal();
}
$('coachCopy').addEventListener('click', () => copyAndTell($('coachPrompt').value, '已复制提示词', $('coachPrompt')));
$('coachReply').addEventListener('input', () => {
  const r = parseCoachReply($('coachReply').value);
  $('coachPreview').innerHTML = r.lines.length ? `<div class="note-auto">${r.structured ? `会写进这题的笔记（${r.lines.length} 行）：` : '没认出「应该 / 追问 / 别说」格式，会整段写进笔记：'}${r.lines.map((l) => `<div>${esc(trimText(l, 140))}</div>`).join('')}</div>` : '';
  $('coachApply').disabled = !r.lines.length;
  $('coachSummary').textContent = r.lines.length && !r.structured ? '建议让 AI 按提示词里的格式重答一遍' : '';
});
$('coachApply').addEventListener('click', () => {
  const o = state.coach;
  const hit = o && findQ(o.appId, o.qid);
  const r = parseCoachReply($('coachReply').value);
  if (!hit || !r.lines.length) return;
  hit.q.note = [hit.q.note.trim(), `【AI 复盘 ${localDay(Date.now())}】`, ...r.lines].filter(Boolean).join('\n');
  persist();
  $('coachDlg').close();
  renderAssistant();
  if ($('appDlg').open && state.appId === hit.app.id) renderAppDlg();
  toast('已写进这题的笔记：练熟了再点「已处理」');
});

function ratePractice(score) {
  const pr = state.pr;
  const c = pr.deck[pr.i];
  if (!c) return;
  const prev = lib().practice[c.key];
  lib().practice[c.key] = { score, at: Date.now(), n: (prev ? prev.n : 0) + 1 };
  pr.done.push({ c, score });
  persistSoon();
  nextCard();
}

function nextCard() {
  const pr = state.pr;
  pr.i += 1;
  pr.flipped = false;
  pr.t0 = Date.now();
  renderCard();
}

$('practiceDlg').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-pc]');
  if (!b) return;
  const act = b.dataset.pc;
  const pr = state.pr;
  if (act === 'flip') { pr.flipped = true; renderCard(); }
  else if (act === 'rate') ratePractice(Number(b.dataset.s));
  else if (act === 'skip') nextCard();
  else if (act === 'rec') { const c = pr.deck[pr.i]; if (c) openRehearse(cardRehearseOpts(c)); }
  else if (act === 'again') {
    // 刚才答得不好的先重练一遍（按间隔复习它们要明天才到期，但趁热重来一遍最有用）；都过了就按正常顺序
    const weak = pr.done.filter((d) => d.score <= 2).map((d) => d.c);
    startPractice(weak.length ? { retry: weak } : {});
  }
  else if (act === 'story') { $('practiceDlg').close(); openStory(b.dataset.key); }
  else if (act === 'coach') { const c = pr.deck[pr.i]; $('practiceDlg').close(); openCoach({ mode: 'review', appId: c.app.id, qid: c.q.id }); }
  else if (act === 'memo' || act === 'memo-of') {
    const loc = act === 'memo' ? `${pr.deck[pr.i].bullet.base}.memo` : b.dataset.loc;
    $('practiceDlg').close();
    locate(loc);
  }
});

$('practiceDlg').addEventListener('keydown', (ev) => {
  if (!state.pr || /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) return;
  if (ev.key === ' ' && state.pr.deck[state.pr.i] && !state.pr.flipped) { ev.preventDefault(); state.pr.flipped = true; renderCard(); }
  else if (/^[1-5]$/.test(ev.key)) { ev.preventDefault(); ratePractice(Number(ev.key)); }
  else if (ev.key === 'ArrowRight') { ev.preventDefault(); nextCard(); }
});

// 我的答法：边写边存（停 400 ms 存一次），不重画卡片、不打断输入
let drillMineTimer = 0;
$('practiceDlg').addEventListener('input', (ev) => {
  const ta = ev.target.closest('[data-drill-mine]');
  if (!ta) return;
  const d = (lib().drills || []).find((x) => x.id === ta.dataset.drillMine);
  if (!d) return;
  d.mine = Array.from(ta.value).slice(0, 1500).join('');
  if (!d.mine.trim()) delete d.mine;
  clearTimeout(drillMineTimer);
  drillMineTimer = setTimeout(persist, 400);
});

$('practiceDlg').addEventListener('close', () => {
  if (drillMineTimer) { clearTimeout(drillMineTimer); drillMineTimer = 0; persist(); }
  clearInterval(state.prTimer);
  scheduleAssistant();
});

/* =================== 导入证据账本 =================== */
/** 把账本里的口径写进备注：空备注直接补；已有备注的先问再追加；同一条主张不会重复写入。 */
async function applyLedger(raw) {
  const { matches, unmatched, reason } = matchLedger(R(), raw);
  if (reason) { await notice(`导入失败：${reason}`); return; }
  if (!matches.length) { await notice('账本里的主张和当前简历的要点都对不上（文字相似度太低）。'); return; }
  const todo = matches.filter((m) => !getPath(R(), `${m.base}.memo`).includes(`【证据账本 ${m.claimId}`));
  const empty = todo.filter((m) => !getPath(R(), `${m.base}.memo`).trim());
  const filled = todo.filter((m) => getPath(R(), `${m.base}.memo`).trim());
  if (!todo.length) { toast('账本里对得上的主张都已经写进备注了'); return; }
  const lines = todo.map((m) => `· ${m.org} · ${m.label || '要点'} ← ${m.claimId}（相似度 ${Math.round(m.score * 100)}%）`).join('\n');
  if (!(await askConfirm(`对上 ${matches.length} 条主张，准备写入 ${todo.length} 条：\n${lines}${unmatched.length ? `\n\n没对上的主张：${unmatched.join('、')}` : ''}\n\n${empty.length} 条备注是空的，直接补上。继续？（可撤销）`, '写入', false))) return;
  const append = filled.length ? (await askChoice('已经写了备注的要点', `另有 ${filled.length} 条要点已经写了备注，要把账本内容追加在原备注后面吗？`, [['skip', '只补空备注'], ['append', '追加在原备注后面', 'primary']])) === 'append' : false;
  let n = 0;
  todo.forEach((m) => {
    const item = getPath(R(), m.base);
    if (item.memo.trim() && !append) return;
    const before = item.memo;
    item.memo = item.memo.trim() ? `${item.memo.trim()}\n${m.memo}` : m.memo;
    syncMemo(`${m.base}.memo`, before);
    n += 1;
  });
  changed(true);
  toast(`已把证据账本写进 ${n} 条要点的备注（可撤销）`);
}

/** 复习材料（Markdown）里的口径挂到要点备注上：先列出要写哪几条、挂到哪条要点、哪些没对上，确认后写入（可撤销）。 */
async function applyCaveats(md, fileName) {
  const { round, adds, dup, unmatched } = matchCaveats(R(), md, fileName);
  const dr = drillsFrom(R(), lib().drills, [{ md, name: fileName }]);
  const dline = drillLine(dr);
  if (!adds.length && (dr.adds.length || dr.fill.length)) {
    // 口径都写过了（或这份没有口径小节），但有新的模拟题：只问收不收复习题
    const isBank = dr.adds.length && dr.adds.every((d) => d.bank);
    const head = dup ? `「${fileName}」（${round}）里对得上的 ${dup} 条口径，备注里都已经写过了。` : isBank ? `「${fileName}」是项目面经 / 面试复盘：只收成复习题，不写进简历备注。` : `「${fileName}」（${round}）里没有要写进备注的口径。`;
    if (!(await askConfirm(`${head}\n\n${dline}\n\n继续？`, '收进复习题', false))) return;
    const got = addDrills(dr.adds, dr.fill);
    toast(dr.adds.length ? `已收进 ${got} 道复习题：在「面试准备 → 复习题」里练` : `给 ${dr.fill.length} 道复习题补上了口径`);
    return;
  }
  if (!adds.length) {
    await notice((dline ? `${dline}\n\n` : '') + (dup ? `「${fileName}」（${round}）里对得上的 ${dup} 条口径，备注里都已经写过了${unmatched.length ? `；另有 ${unmatched.length} 条没对上要点、也没点名哪段经历（多半是通用的讲法）` : ''}。`
      : `「${fileName}」里没找到能对上要点的口径条目。读的是标题里带“口径”的小节（如“口径预警”“本轮先看：几条口径”）下面的列表；条目里用引号引了简历原句的最容易对上。`));
    return;
  }
  const where = caveatWhere;
  const list = adds.map((a) => `· ${where(a)} ← ${a.flag ? '⚠ ' : ''}${trimText(a.line.replace(/^⚠ |^【复习提醒】/, ''), 56)}`).join('\n');
  const flags = adds.filter((a) => a.flag).length;
  const { toDrill } = matchCaveats(R(), md, fileName);
  const tail = [dup && `${dup} 条备注里已经写过，跳过`, toDrill && `${toDrill} 条讲的是本轮某道模拟题（“Q1 的…”），跟着复习题，不写进备注`, unmatched.length && `${unmatched.length} 条没对上要点、也没点名哪段经历，不写（如「${trimText(unmatched[0], 30)}」）`].filter(Boolean).join('；');
  if (!(await askConfirm(`「${fileName}」（${round}）：准备把 ${adds.length} 条口径写进备注${flags ? `，其中 ${flags} 条引用了简历原句又说它有问题，写成 ⚠——体检和导出前检查会一直提醒，处理完删掉那行就不提` : ''}：\n${list}${tail ? `\n\n${tail}。` : ''}${dr.adds.length ? `\n\n${dline}` : ''}\n\n继续？（备注可撤销）`, '写入', false))) return;
  writeCaveats(adds);
  const got = addDrills(dr.adds, dr.fill);
  toast(`${got ? `收进 ${got} 道复习题；` : ''}已把 ${round}的 ${adds.length} 条口径写进 ${new Set(adds.map((a) => a.base)).size} 处备注${adds.some((a) => a.entry) ? `（其中 ${adds.filter((a) => a.entry).length} 条讲的是整段经历，写在「经历备注」里）` : ''}${flags ? `（${flags} 条 ⚠ 会在体检里提醒）` : ''}。Ctrl+Z 可撤销`);
}

/** 确认框里“挂到哪”：要点 / 技能行写小标题（没有就写第几条）；对不上某条、挂到整段经历的写“（整段经历）”。 */
function caveatWhere(a) {
  if (a.entry) return `${a.org}（整段经历）`;
  return `${a.org} · ${a.label || `第 ${Number(a.base.split('.').pop()) + 1} 条`}`;
}

/** 把对好的口径追加到各条要点 / 经历的备注末尾（原来的备注一字不动），记一步撤销。 */
function writeCaveats(adds) {
  adds.forEach((a) => {
    const item = getPath(R(), a.base);
    const before = item.memo;
    item.memo = item.memo.trim() ? `${item.memo.trim()}\n${a.line}` : a.line;
    syncMemo(`${a.base}.memo`, before);
  });
  changed(true);
}

/** 一次选了多份复习材料：按轮次从早到晚对，前面写进去的后面算写过；先列出每一轮写几条、跳过几条，确认后一次写入（一步撤销）。 */
async function applyCaveatsMany(docs) {
  const { files, adds } = matchCaveatsMany(R(), docs);
  const dr = drillsFrom(R(), lib().drills, docs);
  const dline = drillLine(dr);
  const dup = files.reduce((n, f) => n + f.dup, 0);
  const un = files.reduce((n, f) => n + f.unmatched.length, 0);
  const per = files.map((f) => `· ${f.round}：${f.adds.length ? `写 ${f.adds.length} 条` : '不用写'}${f.dup ? `，${f.dup} 条写过` : ''}${f.toDrill ? `，${f.toDrill} 条跟着复习题` : ''}${f.unmatched.length ? `，${f.unmatched.length} 条没对上` : ''}`).join('\n');
  if (!adds.length) {
    const noCaveat = !dup && !un && !files.some((f) => f.toDrill);
    const head = noCaveat && dr.adds.length && dr.adds.every((d) => d.bank) ? `选了 ${docs.length} 份项目面经 / 面试复盘：只收成复习题，不写进简历备注。`
      : `选了 ${docs.length} 份复习材料：${dup ? `对得上的 ${dup} 条口径，备注里都已经写过了` : '没找到能对上要点的口径条目'}${un ? `；另有 ${un} 条没对上要点、也没点名哪段经历（多半是通用的讲法）` : ''}。\n${per}`;
    if (dr.adds.length || dr.fill.length) {
      if (!(await askConfirm(`${head}\n\n${dline}\n\n继续？`, '收进复习题', false))) return;
      const got = addDrills(dr.adds, dr.fill);
      toast(dr.adds.length ? `已收进 ${got} 道复习题：在「面试准备 → 复习题」里练` : `给 ${dr.fill.length} 道复习题补上了口径`);
      return;
    }
    await notice(`${head}${dline ? `\n\n${dline}` : ''}`);
    return;
  }
  const where = caveatWhere;
  const shown = adds.slice(0, 12).map((a) => `· ${where(a)} ← ${a.flag ? '⚠ ' : ''}${trimText(a.line.replace(/^⚠ |^【复习提醒】/, ''), 48)}`).join('\n');
  const flags = adds.filter((a) => a.flag).length;
  if (!(await askConfirm(`${docs.length} 份复习材料：准备把 ${adds.length} 条口径写进 ${new Set(adds.map((a) => a.base)).size} 处备注${adds.some((a) => a.entry) ? `（${adds.filter((a) => a.entry).length} 条对不上某一条要点、但讲的是整段经历，写进「经历备注」）` : ''}${flags ? `，其中 ${flags} 条写成 ⚠（引用了简历原句又说它有问题），体检会一直提醒` : ''}：\n${shown}${adds.length > 12 ? `\n… 等 ${adds.length} 条` : ''}\n\n按轮次：\n${per}${dr.adds.length ? `\n\n${dline}` : ''}\n\n继续？（备注可撤销）`, '写入', false))) return;
  writeCaveats(adds);
  const got = addDrills(dr.adds, dr.fill);
  toast(`${got ? `收进 ${got} 道复习题；` : ''}已把 ${files.filter((f) => f.adds.length).length} 轮复习的 ${adds.length} 条口径写进备注${flags ? `（${flags} 条 ⚠ 会在体检里提醒）` : ''}。Ctrl+Z 可撤销`);
}

$('ledgerInput').addEventListener('change', async (ev) => {
  const all = [...ev.target.files];
  const f = all[0];
  ev.target.value = '';
  if (!f) return;
  const isMd = (x) => /\.(md|markdown|txt)$/i.test(x.name);
  if (all.length > 1) {
    // 定时复习一轮一个文件：整个文件夹选进来一次对完
    if (!all.every(isMd)) { await notice('一次选多个文件时只收复习材料（.md / .txt）；证据账本（.json）请单独选。'); return; }
    applyCaveatsMany(await Promise.all(all.map(async (x) => ({ md: await x.text(), name: x.name }))));
    return;
  }
  if (isMd(f)) { applyCaveats(await f.text(), f.name); return; }
  let raw;
  try { raw = JSON.parse(await f.text()); } catch (e) { await notice('导入失败：不是合法的 JSON'); return; }
  applyLedger(raw);
});

/* =================== 行为面故事库 =================== */
/**
 * 每题一行，点开写 STAR。整卡只在“焦点不在卡内”时重画，打字时只更新统计数字，
 * 不然每敲一个字输入框就被替换、光标跳走。
 */
function renderStories(force) {
  const box = $('storyCard');
  if (!box) return;
  if (!force && box.contains(document.activeElement)) { updateStoryStats(); return; }
  const r = R();
  const ss = storyStats(r, lib().stories);
  const entries = storyEntries(r);
  // 选过的经历如果只在另一份简历里，也要能显示出来，不能悄悄变成“没选”
  const opts = (it) => `<option value="">— 用哪段经历讲 —</option>${entries.map((e) => `<option value="${attr(e.id)}" ${e.id === it.entryId ? 'selected' : ''}>${esc(e.org)}（${esc(e.section)}）</option>`).join('')}${it.elsewhere ? `<option value="${attr(it.entryId)}" selected>${esc(it.org || '某段经历')}（在另一份简历里）</option>` : ''}<option value="__other" ${it.entryId === '__other' ? 'selected' : ''}>简历外的经历</option>`;
  box.innerHTML = `<b>行为面故事</b><div class="muted" style="margin-top:2px">HR 面、主管面最常问的 8 题，各备一个真实经历，按 STAR 写。所有简历共用这一份</div>
    <div class="story-sum" id="storySum"></div>
    ${ss.items.map((it) => `<details class="story" data-key="${it.key}" ${state.openStories.has(it.key) ? 'open' : ''}>
      <summary><span class="sq">${esc(it.short)}</span><span class="sorg" data-story-org="${it.key}">${esc(it.org)}</span><span class="sst" data-story-st="${it.key}"></span></summary>
      <div class="story-body">
        <div class="hint" style="margin:0 0 6px">${esc(it.q)}</div>
        <select data-story="${it.key}" data-f="entryId">${opts(it)}</select>
        <textarea data-story="${it.key}" data-f="text" rows="4" placeholder="点「补 STAR」先放四个抬头，再换成你自己的话">${esc(it.raw)}</textarea>
        <div class="intro-meta"><span data-story-time="${it.key}"></span><button class="btn mini" data-story-tpl="${it.key}">补 STAR</button></div>
        <div class="speech-audit" data-story-audit="${it.key}"></div>
      </div>
    </details>`).join('')}`;
  box.querySelectorAll('textarea').forEach(autoGrow);
  updateStoryStats();
}

function updateStoryStats() {
  const box = $('storyCard');
  if (!box) return;
  const ss = storyStats(R(), lib().stories);
  const warn = [];
  if (ss.overused.length) warn.push(`「${ss.overused[0].org}」被用在 ${ss.overused[0].n} 题里，面试官会觉得你只有这一段经历`);
  if (ss.noResult.length) warn.push(`${ss.noResult.join('、')} 还没讲结果`);
  if (ss.tooLong.length) warn.push(`${ss.tooLong.join('、')} 超过 2 分钟，容易被打断`);
  const sum = $('storySum');
  if (sum) {
    sum.innerHTML = `<span><b class="${ss.written >= 6 ? 'ok-text' : ss.written >= 3 ? '' : 'warn-text'}">${ss.written}</b> / ${ss.total} 题已备</span><span>用到 <b>${ss.entries}</b> 段经历</span>
      ${warn.length ? `<div class="story-warn">${warn.map(esc).join('<br>')}</div>` : ''}`;
  }
  ss.items.forEach((it) => {
    const st = box.querySelector(`[data-story-st="${it.key}"]`);
    if (st) {
      // 绿色 = 四段齐、时长也在 1–2 分钟内；其余都是黄色，说明还差点什么
      const [lo, hi] = STORY_SECONDS;
      const okTime = it.seconds >= lo && it.seconds <= hi;
      st.className = `sst pill ${!it.written ? 'tone-gray' : it.parts.filled === 4 && okTime ? 'tone-green' : 'tone-amber'}`;
      st.textContent = !it.written ? '没写' : it.parts.filled < 4 ? `STAR ${it.parts.filled}/4` : okTime ? `约 ${it.seconds} 秒` : `约 ${it.seconds} 秒 · ${it.seconds < lo ? '偏短' : '偏长'}`;
    }
    const org = box.querySelector(`[data-story-org="${it.key}"]`);
    if (org) org.textContent = it.org;
    // 故事里说出口的数字和说法也对一遍（打字时只更新这一块，不动输入框）
    const sa = box.querySelector(`[data-story-audit="${it.key}"]`);
    if (sa) sa.innerHTML = it.written ? speechAuditHtml(it.text) : '';
    const tm = box.querySelector(`[data-story-time="${it.key}"]`);
    if (tm) {
      if (!it.written) tm.textContent = '目标 1–2 分钟';
      else {
        const [lo, hi] = STORY_SECONDS;
        const tone = it.seconds < lo || it.seconds > hi ? 'warn-text' : 'ok-text';
        const verdict = it.seconds < lo ? '偏短' : it.seconds > hi ? '偏长' : '时长合适';
        tm.innerHTML = `正常语速约 <b class="${tone}">${it.seconds} 秒（${verdict}）</b>，目标 1–2 分钟`;
      }
    }
  });
}

function openStory(key) {
  showHelper();
  setTab('prep');
  savePrefs();
  state.openStories.add(key);
  renderAssistant();
  renderStories(true);
  const el = $('storyCard').querySelector(`textarea[data-story="${key}"]`);
  if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
}

$('storyCard').addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (!d.classList || !d.classList.contains('story')) return;
  if (d.open) state.openStories.add(d.dataset.key); else state.openStories.delete(d.dataset.key);
}, true);

$('storyCard').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-story-tpl]');
  if (!b) return;
  const key = b.dataset.storyTpl;
  const st = lib().stories[key];
  const next = starTemplate(st.text);
  if (next === st.text.trim()) { toast('STAR 四个抬头都在了，把还没填的写上就行'); return; }
  st.text = next;
  persist();
  const el = $('storyCard').querySelector(`textarea[data-story="${key}"]`);
  if (el) { el.value = next; autoGrow(el); el.focus(); }
  updateStoryStats();
});

/**
 * 故事写进共用故事库（lib.stories），不进当前简历：不走简历的撤销历史，
 * 输入框里 Ctrl+Z 用浏览器自带的撤销。选经历时顺手记下经历名称，换到别的简历也认得出来。
 */
function onStoryInput(ev) {
  const el = ev.target;
  const key = el.dataset && el.dataset.story;
  if (!key || !lib().stories[key]) return;
  const st = lib().stories[key];
  if (el.dataset.f === 'entryId') {
    st.entryId = el.value;
    const hit = storyEntries(R()).find((e) => e.id === el.value);
    st.org = el.value === '__other' || !el.value ? '' : (hit ? hit.org : st.org);
    persist();
  } else {
    st.text = el.value;
    autoGrow(el);
    persistSoon();
  }
  updateStoryStats();
}
$('storyCard').addEventListener('input', (ev) => { if (ev.target.tagName === 'TEXTAREA') onStoryInput(ev); });
$('storyCard').addEventListener('change', (ev) => { if (ev.target.tagName === 'SELECT') onStoryInput(ev); });

/** 面试速览：给“今天先做”和投递记录共用。 */
function openBriefFor(appId) {
  const a = lib().apps.find((x) => x.id === appId);
  if (!a) return;
  const live = liveDoc(a);
  openViewHtml(briefHtml({ app: a, snap: appSnap(a) || R(), live: live ? live.resume : null, apps: lib().apps, practice: lib().practice, stories: lib().stories, drills: lib().drills, avail: lib().avail, pool: lib().docs.map((d) => d.resume) }), ['面试速览', a.company || '未填公司', a.role].filter(Boolean).join('-'));
}

/* =================== 面完速记 =================== */
let noteTimer = 0;
state.note = null; // { appId, parsed, round }

/** 这家“约好了、日子到了、还没记问题”的轮次里最近的一轮：面完速记默认填进它，而不是另起一轮。 */
function pendingRound(app, today, nowHm) {
  if (!app) return null;
  const t = today || localDay(Date.now());
  const d = new Date();
  const hm = nowHm || `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  // 已经面过的才算：今天这场填了时间、还没到点的不算（打开速记多半是要记昨天那场）
  const happened = (rd) => rd.date < t || !rd.time || rd.time <= hm;
  return app.rounds.filter((rd) => !rd.questions.some((q) => q.text.trim()) && isDay(rd.date) && rd.date <= t && happened(rd))
    .sort((x, y) => y.date.localeCompare(x.date) || (y.time || '').localeCompare(x.time || ''))[0] || null;
}

/**
 * 记下的这一轮该填进哪一轮（还没记问题的那些里找）：
 * 写了轮次名就找同名的（“二面（总监）”也算二面）；没写就用预先选好的那一轮。
 * 约的日子改过（明天的挪到今天）或约的时候没填日期，也照样找得到：日期在前后 3 天内或没填都算。
 */
function resolveInto(app, preferId, name, today) {
  if (!app) return null;
  const open = app.rounds.filter((rd) => !rd.questions.some((q) => q.text.trim()));
  const near = (rd) => !rd.date || Math.abs(dayDiff(today, rd.date) || 0) <= 7; // 改期前后一周内都算同一轮
  const pref = open.find((rd) => rd.id === preferId) || null;
  if (!name) return pref;
  if (pref && roundKey(pref.name) === roundKey(name)) return pref;
  return open.filter((rd) => roundKey(rd.name) === roundKey(name) && near(rd))
    .sort((x, y) => Math.abs(dayDiff(today, x.date) || 0) - Math.abs(dayDiff(today, y.date) || 0))[0] || null;
}

/**
 * 先选最可能的那一家：正在看的投递记录 > 有“日子到了、还没记问题”的轮次的（最近那天）> 最近面过的 > 最近投的。
 * 只看今天及以前的日期：约在下周的那家不可能是刚面完的。
 */
function guessNoteApp() {
  if ($('appDlg').open && state.appId) return state.appId;
  const today = localDay(Date.now());
  const live = lib().apps.filter((a) => a.status !== 'closed' && a.status !== 'rejected');
  const pool = live.length ? live : lib().apps;
  const pend = pool.map((a) => ({ a, rd: pendingRound(a, today) })).filter((x) => x.rd).sort((x, y) => y.rd.date.localeCompare(x.rd.date));
  if (pend.length) return pend[0].a.id;
  const key = (a) => a.rounds.reduce((d, rd) => (rd.date && rd.date <= today && rd.date > d ? rd.date : d), a.appliedAt || '');
  return pool.slice().sort((x, y) => (key(y) > key(x) ? 1 : -1))[0]?.id || '';
}

const noteHead = (rd) => (rd ? `${rd.name} ${rd.date.slice(5).replace('-', '.')}\n` : '');

function openQuickNote(appId, roundId) {
  if (!lib().apps.length) { toast('先记一条投递，再记那家的面试'); return; }
  const id = appId || guessNoteApp();
  const app = lib().apps.find((a) => a.id === id);
  $('noteApp').innerHTML = sortApps(lib().apps).map((a) => `<option value="${attr(a.id)}" ${a.id === id ? 'selected' : ''}>${esc(a.company || '未填公司')}${a.role ? ` · ${esc(a.role)}` : ''}${a.rounds.length ? `（已记 ${a.rounds.length} 轮）` : ''}</option>`).join('');
  // 指定了轮次（从「今天先做」点进来）就用它；没指定就找这家日子到了、还没记问题的那一轮
  const target = (roundId && app ? app.rounds.find((rd) => rd.id === roundId) : null) || pendingRound(app);
  // 约好的那一轮已经有轮次名和日期：直接带上，用户只写问题。记下这一行（prefill），解析时原样认回那一轮
  state.note = { appId: id, parsed: null, round: null, intoRoundId: target ? target.id : '', into: null, prefill: noteHead(target) };
  $('noteText').value = state.note.prefill;
  renderNotePreview();
  if (!$('noteDlg').open) $('noteDlg').showModal();
  $('noteText').focus();
}

function renderNotePreview() {
  const text = $('noteText').value;
  const box = $('notePreview');
  const btn = $('noteApplyBtn');
  const st = state.note;
  if (!text.trim()) { box.innerHTML = ''; $('noteSummary').textContent = ''; btn.disabled = true; st.round = null; return; }
  const today = localDay(Date.now());
  const app = lib().apps.find((a) => a.id === st.appId);
  // 挂靠建议用投递版：面试官手里是那一版，投递弹窗里的下拉框也是按它列的，两边才对得上
  const basis = (app && appSnap(app)) || R();
  // 预填的那一行没动过：原样就是约好那一轮（轮次名可能是“二面（总监）”“面试”这种解析不出来的写法），不再解析它
  const kept = !!st.prefill && text.startsWith(st.prefill);
  const parsed = parseRoundNotes(kept ? text.slice(st.prefill.length) : text, today);
  if (kept) { parsed.name = ''; parsed.date = ''; }
  const round = roundFromNotes(basis, parsed, today);
  // 写了别的轮次名（约的是一面，写的是“二面 …”）：找这家同名、还没记问题的那一轮；没有就另起一轮，不改掉约好那一轮的名字
  const into = resolveInto(app, st.intoRoundId, parsed.name, today);
  st.into = into;
  if (into) {
    round.name = into.name; // 就是约好的那一轮：名字照旧（“二面（总监）”不被改成“二面”）
    // 没写日期：约的那天已经到了就用那天；约在以后（提前面了）就记今天
    if (!parsed.date) round.date = into.date && into.date <= today ? into.date : today;
  } else if (!parsed.name && app) {
    // 没写轮次名、也不是填约好的轮次：按这家已经记了几轮往下排（一面 → 二面 → …）
    round.name = ROUND_NAMES[Math.min(app.rounds.length, ROUND_NAMES.length - 1)];
  }
  // 用户在预览里改过的挂靠，换行重算时保留（按题目原文对应）
  if (st.round) {
    const kept = new Map(st.round.questions.filter((q) => q.touched).map((q) => [q.text, q]));
    round.questions.forEach((q) => { const k = kept.get(q.text); if (k) { q.bulletId = k.bulletId; q.score = k.score; q.touched = true; } });
  }
  st.round = round;
  const bullets = bulletIndex(basis);
  const opts = (sel) => `<option value="">不关联要点（八股、场景题…）</option>${bullets.map((b) => `<option value="${attr(b.id)}" ${b.id === sel ? 'selected' : ''}>${esc(trimText(`${b.org} · ${b.label || plain(b.text)}`, 34))}</option>`).join('')}`;
  const scores = (sel) => SCORE_LABELS.map((l, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>${i ? `${i} ${l}` : '当场表现'}</option>`).join('');
  const linked = round.questions.filter((q) => q.bulletId).length;
  // 自动挂靠汇总在最上面：一屏只露两三题，挂错的那题往往在下面看不到；挂错会一路带进复盘、练习和下一轮速览
  const byId = new Map(bullets.map((b) => [b.id, b]));
  const autos = round.questions.map((q, i) => ({ q, i })).filter(({ q }) => q.bulletId && !q.touched);
  const why = (q) => (q.why && q.why.length ? `依据：${q.why.join('、')}` : '');
  const autoHtml = autos.length ? `<div class="note-auto"><b>自动对上 ${autos.length} 处</b>，看一眼依据，不对就在那题改成「不关联」：${autos.map(({ q, i }) => {
    const b = byId.get(q.bulletId);
    return `<span>第 ${i + 1} 题 → ${esc(b ? `${b.org} · ${b.label || '要点'}` : '要点')}${why(q) ? `（${esc(why(q))}）` : ''}</span>`;
  }).join('；')}</div>` : '';
  box.innerHTML = `<div class="note-head"><span>轮次 <b>${esc(round.name)}</b></span><span>日期 <b>${esc(round.date)}</b></span><span><b>${round.questions.length}</b> 个问题，<b>${linked}</b> 个对上了简历要点</span></div>${autoHtml}
    ${round.questions.map((q, i) => `<div class="nq"><span class="n">${i + 1}</span><span class="nq-text">${esc(q.text)}</span>
      <div class="nq-meta">${q.kind && Q_KIND_LABEL[q.kind] && q.kind !== 'project' ? `<span class="nq-kind">${esc(Q_KIND_LABEL[q.kind])}</span>` : ''}<select class="nq-b" data-nq="${i}" data-f="bulletId">${opts(q.bulletId)}</select><select data-nq="${i}" data-f="score">${scores(q.score)}</select>
        ${q.bulletId && !q.touched ? `<span class="nq-guess" title="${attr(why(q))}">自动对上${why(q) ? ` · ${esc(q.why.join('、'))}` : ''}</span>` : ''}</div>
      ${q.note ? `<div class="nq-note">${esc(q.note)}</div>` : ''}</div>`).join('')}
    ${round.summary ? `<div class="nq-note" style="margin:8px 0 0 30px">小结：${esc(round.summary)}</div>` : ''}`;
  $('noteSummary').textContent = !round.questions.length ? '没认出问题：每题单独一行'
    : into ? `会填进约好的「${into.name}」，含 ${round.questions.length} 个问题` : `会新增「${round.name}」，含 ${round.questions.length} 个问题`;
  btn.disabled = !round.questions.length;
}

$('noteText').addEventListener('input', () => { clearTimeout(noteTimer); noteTimer = setTimeout(renderNotePreview, 200); });
$('noteApp').addEventListener('change', (ev) => {
  const st = state.note;
  st.appId = ev.target.value;
  const rd = pendingRound(lib().apps.find((a) => a.id === st.appId));
  st.intoRoundId = rd ? rd.id : '';
  // 换了一家：框里开头那行是上一家预填的轮次，换成这一家的（后面已经写的问题不动）
  const box = $('noteText');
  const head = noteHead(rd);
  if (st.prefill && box.value.startsWith(st.prefill)) box.value = head + box.value.slice(st.prefill.length);
  else if (!box.value.trim()) box.value = head;
  st.prefill = head;
  renderNotePreview();
});
$('notePreview').addEventListener('change', (ev) => {
  const el = ev.target;
  if (!el.dataset || el.dataset.nq === undefined || !state.note.round) return;
  const q = state.note.round.questions[Number(el.dataset.nq)];
  if (!q) return;
  q[el.dataset.f] = el.dataset.f === 'score' ? Number(el.value) : el.value;
  q.touched = true;
  const guess = el.parentNode.querySelector('.nq-guess');
  if (guess) guess.remove();
});

function noteApply() {
  // 打完字立刻点「记下」：200ms 的预览防抖可能还没跑，按框里现在的文字重算一遍再记
  clearTimeout(noteTimer);
  renderNotePreview();
  const st = state.note;
  const app = lib().apps.find((a) => a.id === st.appId);
  if (!app || !st.round || !st.round.questions.length) return;
  const round = normRound(JSON.parse(JSON.stringify(st.round))); // 去掉 touched 这类界面字段
  const into = st.into && app.rounds.includes(st.into) ? st.into : null;
  if (into && !into.questions.some((q) => q.text.trim())) {
    // 填进约好的那一轮：保留原来的 id（今天先做、速览、日程都按它找），空问题行替换掉
    into.name = round.name || into.name;
    into.date = round.date || into.date;
    into.summary = [into.summary, round.summary].filter((x) => x && x.trim()).join('\n');
    into.questions = round.questions;
  } else app.rounds.push(round);
  if (app.status === 'applied' || app.status === 'test') app.status = 'interview';
  persist();
  $('noteDlg').close();
  renderApps();
  scheduleAssistant();
  if ($('appDlg').open && state.appId === app.id) renderAppDlg();
  const low = round.questions.filter((q) => q.score && q.score <= 3).length;
  toast(`已记下 ${app.company || '这家'}「${round.name}」${round.questions.length} 个问题${low ? `，其中 ${low} 个答得不好，已进「复盘待改」` : ''}`,
    low ? { label: '去复盘', run: () => { showHelper(); setTab('prep'); savePrefs(); renderAssistant(); } } : undefined);
}
