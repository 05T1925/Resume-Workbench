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

function renderDiffBody() {
  const list = state._diffList || [];
  const filter = state._diffFilter || 'all';
  if (!list.length) {
    $('diffBody').innerHTML = '<div class="empty">两份打印出来的内容完全一致。</div>';
    return;
  }
  const cnt = (t) => list.filter((x) => x.type === t).length;
  const shown = filter === 'all' ? list : list.filter((x) => x.type === filter);
  const pills = [
    ['all', `全部 ${list.length}`],
    ['added', `新增 ${cnt('added')}`],
    ['changed', `修改 ${cnt('changed')}`],
    ['removed', `删除 ${cnt('removed')}`],
    ['note', `调整 ${cnt('note')}`],
  ].filter(([k]) => k === 'all' || cnt(k) > 0)
    .map(([k, lb]) => `<button type="button" class="lf-btn${filter === k ? ' on' : ''}" data-diff-filter="${k}">${lb}</button>`).join('');
  $('diffBody').innerHTML = `<p class="hint" style="margin-top:0">共 ${list.length} 处不同（只比较打印可见内容，备注和隐藏经历内部改动不算；<del>红色</del>是旧版，<ins>绿色</ins>是新版）。</p><div class="diff-bar">${pills}</div>${shown.map(diffHtml).join('')}`;
}

function showDiff(a, b, labelA, labelB) {
  state._diffList = diffResumes(a, b);
  state._diffFilter = 'all';
  $('diffTitle').textContent = `${labelA} → ${labelB}`;
  renderDiffBody();
  if (!$('diffDlg').open) $('diffDlg').showModal();
}
$('diffBody').addEventListener('click', (ev) => {
  const f = ev.target.closest('[data-diff-filter]');
  if (!f) return;
  state._diffFilter = f.dataset.diffFilter;
  renderDiffBody();
});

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

