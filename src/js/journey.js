/* journey.js — 求职闭环：投递记录与冻结快照、面试记录、练习排序、版本对比、自我介绍。纯函数，依赖 core / render / checks。 */

const APP_STATUS = {
  applied: '已投递',
  test: '笔试 / 测评',
  interview: '面试中',
  offer: 'Offer',
  rejected: '未通过',
  closed: '已放弃',
};
const CHANNELS = ['官网', '内推', 'Boss 直聘', '牛客', '实习僧', '邮件', '宣讲会'];
const SCORE_LABELS = ['未评', '没答上', '勉强', '一般', '较好', '很好'];
const ROUND_NAMES = ['一面', '二面', '三面', 'HR 面', '加面'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SPEAK_PER_MIN = 220; // 面试场景的平稳语速（字 / 分钟）

/** FNV-1a 32 位 + 长度。只用来给内容去重，不用于安全场景。 */
function hashKey(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}${h.toString(36)}`;
}

/** 简历内容的规范文本（去掉修改时间），用于判断“内容是否变化”。 */
function contentText(resume) {
  const c = clone(resume);
  delete c.updatedAt;
  return JSON.stringify(c);
}

function localDay(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 真实存在的日期。2026-02-30、2026-13-01 这类从备份或手改 JSON 进来的坏日期按“没填”处理，
 *  否则 2-30 会被当成 3-2 参与提醒，13 月会让天数算成 null。 */
const isDay = (s) => typeof s === 'string' && DAY_RE.test(s) && localDay(Date.parse(`${s}T00:00:00`)) === s;
/** 面试几点开始：'HH:MM'（00:00–23:59），别的写法按没填。 */
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/* ---------- 投递记录：外部数据进入时的校验 ---------- */
const intIn = (v, lo, hi, dflt) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);

function normQuestion(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return { id: safeId(raw.id) || uid('q'), text: str(raw.text), bulletId: safeId(raw.bulletId), score: intIn(raw.score, 0, 5, 0), note: str(raw.note), fixed: raw.fixed === true };
}

function normRound(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: safeId(raw.id) || uid('round'),
    name: str(raw.name) || '面试',
    date: isDay(raw.date) ? raw.date : '',
    time: isTime(raw.time) ? raw.time : '', // 几点开始（可选）：日程排序、日历导出、“面完了吗”提醒都用它
    place: str(raw.place).slice(0, 300), // 地点 / 会议号 / 链接（可选）
    summary: str(raw.summary),
    questions: (Array.isArray(raw.questions) ? raw.questions : []).map(normQuestion).filter(Boolean),
  };
}

function normOffer(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v, hi) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.round(n * 100) / 100) : 0;
  };
  const o = {
    base: num(raw.base, 500),       // 月薪（k）
    months: num(raw.months, 36),    // 薪数（如 15、16）
    signOn: num(raw.signOn, 500),   // 签字费（万）
    equity: num(raw.equity, 2000),  // 股票/期权年化（万）
    housing: num(raw.housing, 50),  // 月房补/餐补（k）
    city: str(raw.city).slice(0, 40),
    deadline: isDay(raw.deadline) ? raw.deadline : '',
    note: str(raw.note).slice(0, 300),
  };
  const hasAny = o.base || o.months || o.signOn || o.equity || o.housing || o.city || o.deadline || o.note;
  return hasAny ? o : null;
}

/** 核算 Offer 税前现金与年总包（万元）。月薪与房补按 k 计，签字费与年化股票按万计。 */
function offerSummary(raw) {
  const o = normOffer(raw);
  if (!o) return null;
  const months = o.months || (o.base ? 12 : 0);
  const cashW = Math.round(((o.base * months + o.housing * 12) / 10 + o.signOn) * 100) / 100;
  const totalW = Math.round((cashW + o.equity) * 100) / 100;
  const monthlyK = Math.round((o.base + o.housing) * 100) / 100;
  return { ...o, months, cashW, totalW, monthlyK };
}

function normApp(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const offer = normOffer(raw.offer);
  return {
    id: safeId(raw.id) || uid('app'),
    company: str(raw.company), role: str(raw.role), channel: str(raw.channel),
    appliedAt: isDay(raw.appliedAt) ? raw.appliedAt : '',
    deadline: isDay(raw.deadline) ? raw.deadline : '',
    status: APP_STATUS[raw.status] ? raw.status : 'applied',
    docId: safeId(raw.docId), docName: str(raw.docName), snapId: safeId(raw.snapId),
    jd: str(raw.jd), note: str(raw.note), askBack: str(raw.askBack),
    followedAt: isDay(raw.followedAt) ? raw.followedAt : '', // 最近一次主动问进度 / 发感谢的日子：“该跟进了”从这天重新算
    ...(offer ? { offer } : {}),
    rounds: (Array.isArray(raw.rounds) ? raw.rounds : []).map(normRound).filter(Boolean),
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
  };
}

function normPractice(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  Object.entries(raw).forEach(([k, v]) => {
    if (!v || typeof v !== 'object') return;
    const score = intIn(v.score, 1, 5, 0);
    if (score) out[k] = { score, at: typeof v.at === 'number' ? v.at : 0, n: intIn(v.n, 1, 1e6, 1) };
  });
  return out;
}

/**
 * 复习题（lib.drills）：定时复习 / 面试复盘 Markdown 里的模拟面试题和问答速记，所有简历共用（和故事库一样属于“人”）。
 * [{ id, kind: 'mock'|'quick', src: '第 14 轮', topic, q, a: 30 秒讲法 / 速记答案, points: 精炼要点, follow: [{ q, a }], bulletId, at }]
 * id 由题目文字算出：同一道题再导入不会重复。练习记录照常写在 practice[id]。
 */
const DRILL_MAX = 800;
function normDrills(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const cut = (v, n) => { const a = Array.from(str(v)); return a.length > n ? a.slice(0, n).join('') : a.join(''); };
  return raw.map((d) => {
    if (!d || typeof d !== 'object') return null;
    const q = cut(d.q, 600).trim();
    const id = safeId(d.id);
    if (!id || Array.from(q).length < 4 || seen.has(id)) return null;
    seen.add(id);
    return {
      id, kind: d.kind === 'quick' ? 'quick' : 'mock', src: cut(d.src, 40), topic: cut(d.topic, 80), q,
      a: cut(d.a, 2000), points: cut(d.points, 2000),
      follow: (Array.isArray(d.follow) ? d.follow : []).slice(0, 12).map((f) => ({ q: cut(f && f.q, 300), a: cut(f && f.a, 400) })).filter((f) => f.q.trim()),
      notes: (Array.isArray(d.notes) ? d.notes : []).slice(0, 6).map((x) => cut(x, 400)).filter((x) => x.trim()),
      bulletId: safeId(d.bulletId), at: typeof d.at === 'number' ? d.at : 0,
      // 我的答法：练完写下的自己的版本（下次翻面先看到）
      ...(str(d.mine).trim() ? { mine: cut(d.mine, 1500) } : {}),
      // 项目面经 / 面试复盘里的题：bank 题库名、entryId 挂哪段经历、pri 优先级（0–3，极高 = 3）、real 面试官问过的原题
      ...(str(d.bank).trim() ? { bank: cut(d.bank, 30).trim(), entryId: safeId(d.entryId), pri: Math.max(0, Math.min(3, Math.round(Number(d.pri) || 0))), real: d.real === true } : {}),
    };
  }).filter(Boolean).slice(0, DRILL_MAX);
}

/**
 * 我的到岗条件（lib.avail）：每周能来几天、能连续实习几个月、最早哪天到岗。属于“人”，所有简历共用。
 * JD 硬门槛据此直接判满足 / 不满足；投递话术（Boss 打招呼、邮件、内推）据此填空。
 */
function normAvail(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return { days: intIn(Number(r.days), 1, 7, 0), months: intIn(Number(r.months), 1, 36, 0), start: isDay(r.start) ? r.start : '' };
}

/** 简历库里与求职过程有关的部分：投递 apps、冻结快照 snaps、练习记录 practice、故事库 stories、复习题 drills、到岗条件 avail、口述演练记录 rehearsals。 */
function normJourney(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const snaps = {};
  if (r.snaps && typeof r.snaps === 'object') {
    Object.entries(r.snaps).forEach(([k, v]) => {
      const n = normalize(v).value;
      if (!n || !safeId(k)) return;
      // 有“正文绕开照片”之前冻结的投递版：那时照片单独占一栏，保持面试官手里那一版的样子
      if (!(v && v.layout && typeof v.layout.photoWrap === 'boolean')) n.layout.photoWrap = false;
      snaps[safeId(k)] = n;
    });
  }
  return { apps: (Array.isArray(r.apps) ? r.apps : []).map(normApp).filter(Boolean), snaps, practice: normPractice(r.practice), stories: normStories(r.stories), drills: normDrills(r.drills), avail: normAvail(r.avail), rehearsals: normRehearsals(r.rehearsals) };
}

/**
 * 行为面故事属于“人”，不属于某一份简历：后端版、Agent 版讲的是同一次失败、同一次冲突。
 * 所以故事库放在简历库这一层（lib.stories），所有简历共用。
 * 旧数据、导入的单份简历、恢复的旧版本里可能还带着各自的 prep.stories：这里把它们收进共用故事库，
 * 规则保证不丢字：空的题直接收；两边都写了且不一样，就把另一个版本接在后面并注明来源；然后清空简历里的那份。
 * 返回收进来的题数。
 */
const STORY_SEP = (from) => `——（以下是「${from}」里的另一个版本，留下一个，删掉另一个）——`;
function absorbStories(lib) {
  if (!lib.stories) lib.stories = normStories({});
  let n = 0;
  const docs = lib.docs.slice().sort((a, b) => (a.id === lib.activeId ? -1 : b.id === lib.activeId ? 1 : 0));
  docs.forEach((d) => {
    const own = d.resume.prep && d.resume.prep.stories;
    if (!own) return;
    const names = new Map(storyEntries(d.resume).map((e) => [e.id, e.org]));
    BEHAVIOR_QS.forEach(([key]) => {
      const src = own[key];
      const text = src ? str(src.text).trim() : '';
      if (!text) return;
      const dst = lib.stories[key];
      const cur = str(dst.text).trim();
      if (!cur) {
        dst.text = text;
        dst.entryId = str(src.entryId);
        dst.org = str(src.org) || (src.entryId === '__other' ? '' : (names.get(src.entryId) || ''));
        n += 1;
      } else if (!cur.includes(text)) {
        dst.text = `${cur}\n\n${STORY_SEP(d.name)}\n${text}`;
        n += 1;
      }
    });
    d.resume.prep.stories = normStories({});
  });
  return n;
}

/** 冻结一份简历：相同内容只存一份，返回快照 id。 */
function freezeSnapshot(lib, resume) {
  const id = hashKey(contentText(resume));
  if (!lib.snaps[id]) lib.snaps[id] = clone(resume);
  return id;
}

/** 删掉没有投递引用的快照。 */
function pruneSnaps(lib) {
  const used = new Set(lib.apps.map((a) => a.snapId));
  Object.keys(lib.snaps).forEach((k) => { if (!used.has(k)) delete lib.snaps[k]; });
}

/** 恢复备份时合并求职记录：投递按 id 去重，快照按内容去重，练习记录保留较新的一条。 */
// 投递进展的先后：合并时取更靠后的（一边还是“已投递”、另一边已经“面试中”）
const STATUS_RANK = { applied: 0, test: 1, interview: 2, offer: 3, rejected: 3, closed: 3 };
/**
 * 同一条投递（同 id）两边都有：逐轮、逐题合起来，谁都不丢。
 * 字段本边空、那边有就补上；轮次按 id 合并，新轮次接在后面；问题按 id 合并，空的一边用有内容的一边。返回有没有变化。
 */
function mergeApp(a, b) {
  let changed = false;
  const fill = (dst, src, keys) => keys.forEach((k) => { if (!str(dst[k]).trim() && str(src[k]).trim()) { dst[k] = src[k]; changed = true; } });
  fill(a, b, ['company', 'role', 'channel', 'appliedAt', 'deadline', 'docId', 'docName', 'snapId', 'jd', 'note', 'askBack']);
  if (b.followedAt && b.followedAt > (a.followedAt || '')) { a.followedAt = b.followedAt; changed = true; }
  if ((STATUS_RANK[b.status] || 0) > (STATUS_RANK[a.status] || 0)) { a.status = b.status; changed = true; }
  b.rounds.forEach((rb) => {
    const ra = a.rounds.find((x) => x.id === rb.id);
    if (!ra) { a.rounds.push(rb); changed = true; return; }
    if ((ra.name === '面试' || !ra.name) && rb.name && rb.name !== '面试') { ra.name = rb.name; changed = true; }
    fill(ra, rb, ['date', 'time', 'place', 'summary']);
    rb.questions.forEach((qb) => {
      const qa = ra.questions.find((x) => x.id === qb.id);
      if (!qa) { if (qb.text.trim()) { ra.questions.push(qb); changed = true; } return; }
      if (!qa.text.trim() && qb.text.trim()) { Object.assign(qa, qb); changed = true; return; }
      fill(qa, qb, ['note', 'bulletId']);
      if (!qa.score && qb.score) { qa.score = qb.score; changed = true; }
      if (qb.fixed && !qa.fixed) { qa.fixed = true; changed = true; }
    });
  });
  return changed;
}

function mergeJourney(lib, incoming) {
  const byId = new Map(lib.apps.map((a) => [a.id, a]));
  let added = 0;
  incoming.apps.forEach((a) => {
    const have = byId.get(a.id);
    if (have) { if (mergeApp(have, a)) added += 1; return; }
    lib.apps.push(a);
    byId.set(a.id, a);
    added += 1;
  });
  Object.entries(incoming.snaps).forEach(([k, v]) => { if (!lib.snaps[k]) lib.snaps[k] = v; });
  Object.entries(incoming.practice).forEach(([k, v]) => { if (!lib.practice[k] || lib.practice[k].at < v.at) lib.practice[k] = v; });
  // 到岗条件：这边没填的那几项，用对方的
  if (!lib.avail) lib.avail = normAvail({});
  ['days', 'months', 'start'].forEach((k) => { if (!lib.avail[k] && incoming.avail && incoming.avail[k]) lib.avail[k] = incoming.avail[k]; });
  // 口述演练记录：按“时刻 + 哪件事”合并，两边都留
  if (!lib.rehearsals) lib.rehearsals = [];
  const haveReh = new Set(lib.rehearsals.map((x) => `${x.at}|${x.key}`));
  (incoming.rehearsals || []).forEach((x) => { if (!haveReh.has(`${x.at}|${x.key}`)) { lib.rehearsals.push(x); haveReh.add(`${x.at}|${x.key}`); } });
  lib.rehearsals = normRehearsals(lib.rehearsals);
  // 复习题：按 id（由题目算出）合并，这边没有的收进来
  if (!lib.drills) lib.drills = [];
  const haveDrill = new Set(lib.drills.map((d) => d.id));
  (incoming.drills || []).forEach((d) => {
    if (!haveDrill.has(d.id)) { if (lib.drills.length < DRILL_MAX) { lib.drills.push(d); haveDrill.add(d.id); } return; }
    const mine = lib.drills.find((x) => x.id === d.id);
    if (d.mine && !mine.mine) mine.mine = d.mine; // 对方那份写了“我的答法”、这边还没写：补上
  });
  // 故事：空的题直接收；都写了且不一样，接在后面并注明来自备份，不覆盖
  if (!lib.stories) lib.stories = normStories({});
  BEHAVIOR_QS.forEach(([key]) => {
    const inc = incoming.stories && incoming.stories[key];
    const text = inc ? str(inc.text).trim() : '';
    if (!text) return;
    const dst = lib.stories[key];
    const cur = str(dst.text).trim();
    if (!cur) Object.assign(dst, { entryId: inc.entryId, org: inc.org, text });
    else if (!cur.includes(text)) dst.text = `${cur}\n\n${STORY_SEP('恢复的备份')}\n${text}`;
  });
  return added;
}

function sortApps(apps) {
  return apps.slice().sort((a, b) => (b.appliedAt || '').localeCompare(a.appliedAt || '') || b.createdAt - a.createdAt);
}

function appQuestionCount(app) {
  return app.rounds.reduce((n, rd) => n + rd.questions.filter((q) => q.text.trim()).length, 0);
}

/* ---------- 要点索引与面试统计 ---------- */
/** 简历里打印可见的要点：[{ id, org, role, label, text, memo, base }]，base 是编辑器路径前缀。 */
function bulletIndex(resume) {
  const out = [];
  resume.sections.forEach((s, si) => {
    if (s.kind !== 'entries') return;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      e.bullets.forEach((b, k) => {
        if (!b.text.trim() || b.hidden) return; // 本版隐藏的要点面试官看不到，不算进准备
        // memo 是“真正写了的内容”（没填的模板段不算），统计和展示都用它；原文仍在 base 路径上
        out.push({ id: b.id, org: e.org, role: e.role, label: b.label, text: b.text, memo: memoText(b.memo), rawMemo: b.memo, base: `sections.${si}.entries.${j}.bullets.${k}` });
      });
    });
  });
  return out;
}

/**
 * 「专业技能」这类列表分区里看得见的每一行（形状和 bulletIndex 一样，org 是分区标题、line: true）。
 * 面试官同样顺着技能行追问（“写了 ArchUnit，CI 里跑吗”）：备注核对、复习口径、准备页和准备稿都算上它。
 */
function lineIndex(resume) {
  const out = [];
  resume.sections.forEach((s, si) => {
    if (s.kind !== 'lines') return;
    s.lines.forEach((l, k) => {
      if (!l.text.trim() || l.hidden) return;
      out.push({ id: l.id, org: s.title, role: '', label: l.label.trim(), text: l.text, memo: memoText(l.memo), rawMemo: l.memo, base: `sections.${si}.lines.${k}`, line: true });
    });
  });
  return out;
}

/** 面试里被问到、并关联到要点的问题，按要点汇总：{ [bulletId]: { asked, avg, items } }。 */
function questionStats(apps) {
  const by = {};
  apps.forEach((app) => app.rounds.forEach((round) => round.questions.forEach((q) => {
    if (!q.bulletId || !q.text.trim()) return;
    const s = by[q.bulletId] || (by[q.bulletId] = { asked: 0, scored: 0, sum: 0, avg: 0, items: [] });
    s.asked += 1;
    if (q.score) { s.scored += 1; s.sum += q.score; }
    s.items.push({ q, app, round });
  })));
  Object.values(by).forEach((s) => { s.avg = s.scored ? s.sum / s.scored : 0; });
  return by;
}

/** 在一份简历里按 id 找要点，含隐藏经历：返回 { org, label } 或 null。 */
function bulletLabel(resume, id) {
  for (const s of (resume && resume.sections) || []) {
    for (const e of s.entries || []) { const b = e.bullets.find((x) => x.id === id); if (b) return { org: e.org, label: b.label }; }
  }
  return null;
}

/**
 * 没关联到要点的问题（八股、场景题、反问等）。
 * 传了 resume 时，挂的那条要点在这份简历里看不到（经历隐藏了、要点删了或换了一份简历）的问题也算进来，
 * 并记下原来挂在哪（was）——否则它们在「面试准备」、练习卡组里整个消失，和「投递」页的问题数对不上。
 */
function looseQuestions(apps, resume, snaps) {
  const ids = resume ? new Set(bulletIndex(resume).map((b) => b.id)) : null;
  const out = [];
  apps.forEach((app) => app.rounds.forEach((round) => round.questions.forEach((q) => {
    if (!q.text.trim()) return;
    if (!q.bulletId) { out.push({ q, app, round }); return; }
    if (ids && !ids.has(q.bulletId)) {
      const hit = bulletLabel(snaps && snaps[app.snapId], q.bulletId) || bulletLabel(resume, q.bulletId);
      out.push({ q, app, round, was: hit ? `${hit.org} · ${hit.label || '要点'}` : '一条已删除的要点' });
    }
  })));
  return out;
}

const hasFigure = (text) => /\d/.test(plain(text));

/* ---------- 间隔复习 ----------
 * 练完就沉底的卡会被忘掉，答得差的明天就该再见。按上次自评定下次复习的间隔（自然日）：
 * 1–2 分隔 1 天，3 分隔 3 天，4 分隔 7 天，5 分隔 14 天；4–5 分练得越多次间隔越长（最多 3 倍）。
 * 没有时间的旧记录当作已到期。返回 { gap, since, due, left } 或 null（没练过）。 */
const REVIEW_DAYS = [0, 1, 1, 3, 7, 14];
const dayStart = (ts) => Date.parse(`${localDay(ts)}T00:00:00`);
function reviewState(rec, now) {
  if (!rec || !rec.score) return null;
  const gap = REVIEW_DAYS[rec.score] * (rec.score >= 4 ? Math.min(3, rec.n || 1) : 1);
  if (!rec.at) return { gap, since: null, due: true, left: 0 }; // 没有时间的旧记录：当作到期，但不编“几天前”
  const t = typeof now === 'number' ? now : Date.now();
  const since = Math.round((dayStart(t) - dayStart(rec.at)) / 86400000);
  return { gap, since, due: since >= gap, left: Math.max(0, gap - since) };
}
/** 练习记录对排序的影响：没练过 +1；到期了按上次分数加；没到期往后放。返回 [加分, 原因]。 */
function reviewWeight(rec, now) {
  const rv = reviewState(rec, now);
  if (!rv) return [1, '还没练过'];
  if (rv.due) return [rec.score <= 3 ? 5 - rec.score : 1, rv.since === null ? `该复习了（上次 ${rec.score}/5）` : rv.since > 0 ? `该复习了（上次 ${rec.score}/5，${rv.since} 天前）` : `上次练习 ${rec.score}/5`];
  return [-2, `${rv.left} 天后再复习（上次 ${rec.score}/5）`];
}

/** 风险原因里的“备注标了问题”：⚠ 几处、哪几个数没出处。 */
function auditReasons(au) {
  const out = [];
  if (au.flags.length) out.push(`备注 ⚠ ${au.flags.length} 处${au.acked && au.acked.length === au.flags.length ? '（已确认）' : ''}`);
  if (au.missing.length) out.push(`${au.missing.slice(0, 2).join('、')}${au.missing.length > 2 ? ' 等' : ''} 没出处`);
  return out;
}

/**
 * 一条要点的准备风险：数字没写口径、备注里自己标了问题（⚠、数字找不到出处）、被问得多、答得差、没练过 / 到了复习时间的排前面。
 * 标了问题的那几条，正是面试官最可能顺着追问、最容易说错的：+3（⚠）、+2（数字没出处）。
 */
function prepRisk(bullet, stat, practice, now) {
  const reasons = [];
  let score = 0;
  const memo = bullet.memo.trim();
  if (hasFigure(bullet.text) && !memo) { score += 3; reasons.push('数字未写口径'); }
  else if (!memo) { score += 1; reasons.push('没写备注'); }
  const au = memoAudit(bullet.text, bullet.rawMemo !== undefined ? bullet.rawMemo : bullet.memo);
  if (au.flags.length) score += 3;
  if (au.missing.length) score += 2;
  reasons.push(...auditReasons(au));
  if (stat && stat.asked) {
    score += stat.asked;
    reasons.push(`面试被问 ${stat.asked} 次`);
    if (stat.avg && stat.avg < 3.5) { score += (4 - stat.avg) * 2; reasons.push(`当场自评 ${stat.avg.toFixed(1)}`); }
  }
  const [w, why] = reviewWeight(practice, now);
  score += w;
  reasons.push(why);
  return { score, reasons };
}

/**
 * 练习卡组：当前简历的可见要点 + 面试里答得不好的散题，按风险从高到低。
 * 返回 [{ key, kind: 'bullet'|'question', ... , risk }]。
 */
const appEnded = (a) => a.status === 'rejected' || a.status === 'closed' || a.status === 'offer';
function buildDeck(resume, apps, practice, stories, topics, focus, now, soonId) {
  const stats = questionStats(apps);
  // 几家都问过的题：下一家多半也问
  const groupOf = new Map();
  questionBank(apps).forEach((g) => g.items.forEach(({ q }) => groupOf.set(q.id, g)));
  const cards = bulletIndex(resume).map((b, order) => {
    const risk = prepRisk(b, stats[b.id], practice[b.id], now);
    // 快面试了：同样没准备的，JD 要的技术写在里面的先练（每个 0.3，最多 0.9，只在同分里决胜负）
    const hits = focus && focus.length ? jdHits(b, focus) : [];
    if (hits.length) { risk.score += Math.min(3, hits.length) * 0.3; risk.reasons.push(`JD 要 ${hits.slice(0, 2).join('、')}`); }
    return { key: b.id, kind: 'bullet', bullet: b, stat: stats[b.id] || null, order, risk };
  });
  // 写了备注、或标了 ⚠ 的技能行：面试官同样会顺着问（没写备注的技能行由“技术基础题”覆盖，不重复占卡）
  lineIndex(resume).filter((b) => b.memo.trim() || memoAudit(b.text, b.rawMemo).flags.length).forEach((b, i) => {
    const risk = prepRisk(b, null, practice[b.id], now);
    const hits = focus && focus.length ? jdHits(b, focus) : [];
    if (hits.length) { risk.score += Math.min(3, hits.length) * 0.3; risk.reasons.push(`JD 要 ${hits.slice(0, 2).join('、')}`); }
    cards.push({ key: b.id, kind: 'bullet', bullet: b, stat: null, order: 500 + i, risk });
  });
  looseQuestions(apps, resume).forEach(({ q, app, round }, i) => {
    // 已经走完的那家（未通过 / 放弃 / Offer）：题在题库里可以整组练，不占默认卡组
    if (appEnded(app)) return;
    const p = practice[`q:${q.id}`];
    const rv = reviewState(p, now);
    if (q.score >= 4 && !p) return; // 当场就答得好、也没练过：不占练习时间
    if (rv && !rv.due && p.score >= 4) return; // 练熟了、还没到复习时间
    const reasons = [`${app.company || '某公司'} ${round.name}`];
    let score = 1;
    if (q.score && q.score <= 3) { score += 4 - q.score; reasons.push(`当场自评 ${q.score}/5`); }
    const g = groupOf.get(q.id);
    if (g && g.companies.length >= 2) { score += 1; reasons.push(`${g.label} · ${g.companies.length} 家都问过`); }
    if (soonId && app.id === soonId) { score += 2; reasons.push('这家下一轮多半追问'); }
    const [w, why] = reviewWeight(p, now);
    score += w;
    reasons.push(why);
    cards.push({ key: `q:${q.id}`, kind: 'question', q, app, round, order: 1000 + i, risk: { score, reasons } });
  });
  storyItems(resume, stories).filter((st) => st.written).forEach((st, i) => {
    const p = practice[`s:${st.key}`];
    const reasons = ['行为面'];
    let score = 1;
    // 与 storyStats 同一口径：“为什么是这个方向”“自己的短板”不需要 STAR 的结果
    if (!st.parts.r && st.key !== 'why' && st.key !== 'weakness') { score += 1; reasons.push('没讲结果'); }
    const [w, why] = reviewWeight(p, now);
    score += w;
    reasons.push(why);
    cards.push({ key: `s:${st.key}`, kind: 'story', story: st, order: 2000 + i, risk: { score, reasons } });
  });
  (topics || []).forEach((c) => cards.push(c)); // 技术基础题（topicCards 已按 JD 和简历挑好）
  return cards.sort((a, b) => b.risk.score - a.risk.score || a.order - b.order);
}

/** 不是技术的“基础题”（产品 / 运营 / 设计 / 数据分析方法）：界面上叫“专业基础”，不叫“技术基础”。 */
const PRO_TOPICS = new Set(['PRD', '需求分析', '竞品分析', '用户研究', '原型设计', '项目管理', '用户增长', '内容运营', '活动策划', '社群运营', '视觉设计', '交互设计', '数据分析', 'A/B 测试', '统计学', 'Excel', 'Tableau']);
/** 一组基础题的标签：全是技术点叫“技术基础”，有产品 / 运营 / 设计这类的叫“专业基础”。 */
function topicArea(names) {
  return [].concat(names).some((n) => PRO_TOPICS.has(n)) ? '专业基础' : '技术基础';
}

/* ---------- 技术基础题：按 JD 和简历挑出来练 ----------
 * 面试官的套路很固定：简历上写了什么技术就顺着问原理，JD 要求的基础（网络、并发、JVM…）几乎必考。
 * 这里只放高频题目、不放标准答案（答案因人而异，背答案也没用）：出声答一遍、自评，答完原理落到自己的项目上。 */
const TOPIC_BANK = {
  Java: ['HashMap 的底层结构、扩容过程，JDK 1.8 做了哪些改动', 'ConcurrentHashMap 怎么保证线程安全（1.7 和 1.8 的区别）', 'equals 和 hashCode 的约定，只重写一个会怎样', 'String、StringBuilder、StringBuffer 的区别', 'Java 的异常体系：checked 和 unchecked 怎么选'],
  JVM: ['JVM 运行时内存区域怎么划分（堆、栈、元空间…）', '对象什么时候能被回收：可达性分析和 GC Roots', 'CMS 和 G1 的区别，各自的停顿问题', '类加载的过程和双亲委派模型', '线上频繁 Full GC 或 OOM，你怎么排查'],
  多线程: ['synchronized 和 ReentrantLock 的区别', 'volatile 保证了什么、不保证什么', '线程池的核心参数和拒绝策略，你会怎么配', 'CAS 的原理和 ABA 问题', 'ThreadLocal 的原理和内存泄漏'],
  MySQL: ['InnoDB 的索引为什么用 B+ 树', '联合索引的最左前缀，索引失效的常见情况', '事务隔离级别，MVCC 怎么实现可重复读', '一条慢 SQL 你怎么定位和优化（explain 看什么）', 'redo log、undo log、binlog 各自的作用'],
  PostgreSQL: ['PostgreSQL 和 MySQL 你会怎么选，差别在哪', 'PostgreSQL 的 MVCC 和 VACUUM 是怎么回事', '行级锁和 SELECT … FOR UPDATE SKIP LOCKED 适合什么场景'],
  Redis: ['Redis 为什么快（单线程 + IO 多路复用）', '常用数据结构和底层实现', '缓存穿透、击穿、雪崩分别怎么解决', 'RDB 和 AOF 持久化的区别', '缓存和数据库的双写一致性怎么保证', '用 Redis 做分布式锁怎么实现，有哪些坑'],
  缓存: ['本地缓存和分布式缓存怎么配合（多级缓存）', '缓存过期和淘汰策略怎么选', '热点 key 和大 key 怎么处理'],
  消息队列: ['为什么用消息队列：解耦、削峰、异步', '怎么保证消息不丢（生产、存储、消费三端）', '重复消费怎么办（幂等）', '消息的顺序怎么保证', '消息积压了怎么处理'],
  Kafka: ['Kafka 为什么吞吐高（顺序写、零拷贝、分区）', '分区和消费者组的关系，rebalance 会带来什么问题', 'Kafka 的副本和 ISR 机制'],
  RocketMQ: ['RocketMQ 的事务消息是怎么实现的', '延迟消息、顺序消息怎么做', 'RocketMQ 和 Kafka 的主要区别'],
  Spring: ['IoC 和 AOP 的原理', 'Spring Bean 的生命周期', '循环依赖怎么解决（三级缓存）', '@Transactional 失效的常见场景'],
  'Spring Boot': ['Spring Boot 的自动配置是怎么实现的', 'starter 是什么，自己怎么写一个', '一个请求从进到 Controller 到返回经过了哪些环节'],
  MyBatis: ['#{} 和 ${} 的区别', 'MyBatis 的一级缓存和二级缓存', '分页插件的原理'],
  操作系统: ['进程和线程的区别，线程和协程呢', '进程间通信有哪几种方式', '虚拟内存和分页是怎么回事，缺页时发生了什么', 'IO 多路复用：select、poll、epoll 的区别', '死锁的四个必要条件，怎么避免', '用户态和内核态，一次系统调用的开销在哪'],
  网络: ['TCP 三次握手、四次挥手，为什么握手是三次', 'TCP 怎么保证可靠传输（重传、滑动窗口、拥塞控制）', 'HTTP/1.1、HTTP/2、HTTPS 的区别', '浏览器输入一个 URL 到页面出来发生了什么', 'TIME_WAIT 过多是什么原因，怎么处理'],
  数据结构与算法: ['手写：LRU 缓存', '手写：反转链表、合并 K 个有序链表', '二叉树的层序遍历、最近公共祖先', '快排和堆排的复杂度与稳定性', 'Top K 问题有几种做法'],
  设计模式: ['单例的几种写法，哪种线程安全', '策略、工厂、观察者各适合什么场景', '你在项目里用过哪个设计模式，为什么'],
  分布式: ['CAP 和 BASE', '分布式事务的方案：2PC、TCC、本地消息表、事务消息', '分布式 ID 怎么生成', '一致性哈希解决什么问题'],
  高并发: ['怎么设计一个秒杀系统', '限流算法：令牌桶、漏桶、滑动窗口', '接口幂等怎么做'],
  高可用: ['怎么做服务的熔断、降级、限流', '超时和重试怎么设计，重试风暴怎么避免', '一次线上故障你会怎么处理和复盘'],
  微服务: ['服务注册与发现的原理', '服务之间怎么调用，链路追踪怎么做', '微服务拆分的原则，拆太细有什么问题'],
  系统设计: ['设计一个短链服务', '设计一个排行榜', '设计一个消息推送 / 通知系统'],
  事务: ['ACID 分别是什么', '脏读、不可重复读、幻读和隔离级别的对应', 'Spring 的事务传播行为'],
  锁: ['乐观锁和悲观锁，各自适合什么场景', 'MySQL 的行锁、间隙锁、临键锁', '分布式锁的实现和续期问题'],
  数据库优化: ['分库分表怎么做，带来哪些问题', '读写分离的延迟怎么处理', '大表加字段、加索引怎么做不影响线上'],
  Netty: ['Reactor 线程模型', '粘包和拆包怎么处理', '零拷贝在 Netty 里是怎么体现的'],
  gRPC: ['一次 RPC 调用的完整过程', 'Protobuf 和 JSON 的区别', 'gRPC 的四种调用方式'],
  Dubbo: ['一次 RPC 调用的完整过程', 'Dubbo 的负载均衡和容错策略', '服务注册中心挂了还能调用吗'],
  Elasticsearch: ['倒排索引的原理', '深分页问题怎么解决', 'ES 和 MySQL 的数据怎么同步'],
  Nginx: ['正向代理和反向代理', '负载均衡策略有哪些', '怎么用 Nginx 做限流'],
  Docker: ['容器和虚拟机的区别', 'Dockerfile 的常用指令和镜像分层', '容器里的数据怎么持久化'],
  Kubernetes: ['Pod、Deployment、Service 的关系', '滚动更新和健康检查（liveness / readiness）', '一个 Pod 起不来你怎么排查'],
  Linux: ['查看 CPU、内存、端口占用的常用命令', '一个进程 CPU 100% 怎么排查', '软链接和硬链接的区别'],
  Git: ['merge 和 rebase 的区别', '代码冲突怎么解决，怎么回滚一次提交'],
  Go: ['goroutine 和线程的区别，GMP 调度模型', 'channel 的用法和底层实现', 'Go 的垃圾回收', 'map 并发读写会怎样，怎么解决'],
  Python: ['GIL 是什么，对多线程有什么影响', '生成器和迭代器', '装饰器的原理', 'asyncio 适合什么场景'],
  FastAPI: ['FastAPI 的依赖注入怎么用', '同步和异步路由的区别', 'Pydantic 校验在哪一步发生'],
  LLM: ['Transformer 和自注意力的基本原理', '大模型的幻觉怎么缓解', 'Token、上下文窗口和成本的关系', 'temperature、top-p 这些采样参数的作用'],
  Agent: ['一个 Agent 由哪几部分组成：规划、记忆、工具调用', 'Agent 出错、死循环、乱调工具怎么兜底', '你怎么评测一个 Agent 的效果', '多 Agent 协作适合什么场景，有什么代价'],
  RAG: ['RAG 的完整流程：切分、向量化、召回、重排、生成', '召回效果不好从哪几步优化', 'RAG 和微调各适合什么场景'],
  Prompt: ['常用的 Prompt 技巧：few-shot、思维链、结构化输出', '怎么让模型稳定输出合法的 JSON', 'Prompt 注入是什么，怎么防'],
  'Function Calling': ['Function Calling 的完整流程', '模型给的工具参数出错了怎么处理', '工具很多的时候怎么让模型选对'],
  MCP: ['MCP 是什么，解决什么问题', 'MCP 和 Function Calling 是什么关系', 'MCP 工具的权限和安全怎么控制'],
  ReAct: ['ReAct 的流程，和直接调用工具有什么不同', 'ReAct 循环什么时候停'],
  LangChain: ['LangChain 的核心组件', '你为什么用 / 不用 LangChain'],
  向量数据库: ['向量相似度的几种度量方式', 'HNSW 等近似检索的原理和取舍', '向量库和关键词检索怎么混合'],
  上下文工程: ['上下文太长怎么处理：截断、摘要、检索', '多轮对话的记忆怎么设计', '怎么衡量上下文压缩有没有丢关键信息'],
  评测: ['大模型应用的效果怎么评测：离线集、在线指标、人工抽检', '评测集怎么构造，怎么防止过拟合评测集'],
  // ---- 前端 / 客户端 ----
  JavaScript: ['事件循环：宏任务和微任务的执行顺序', '闭包是什么，常见用途和内存泄漏', '原型链和继承，new 做了什么', 'this 的指向规则，call / apply / bind 的区别', 'Promise 的状态和链式调用，async / await 本质是什么'],
  TypeScript: ['interface 和 type 的区别', '泛型解决什么问题，举个你写过的例子', 'any、unknown、never 的区别'],
  HTML: ['语义化标签的意义', 'script 的 defer 和 async 区别', '本地存储：cookie、localStorage、sessionStorage 的区别'],
  CSS: ['盒模型，box-sizing 的两种取值', 'BFC 是什么，怎么触发、能解决什么', '水平垂直居中的几种写法', 'Flex 和 Grid 各适合什么布局'],
  Vue: ['Vue 的响应式原理（Vue2 和 Vue3 的区别）', 'computed 和 watch 的区别', 'v-if 和 v-show 的区别', '组件之间怎么通信', 'Vue 的 diff 算法和 key 的作用'],
  React: ['React 的 Hooks 为什么不能写在条件语句里', 'useEffect 的依赖数组和清理函数', 'React 的渲染优化：memo、useMemo、useCallback', '虚拟 DOM 和 diff 的原理', '受控组件和非受控组件'],
  浏览器原理: ['从输入 URL 到页面展示发生了什么', '重排和重绘，怎么减少', '浏览器缓存：强缓存和协商缓存', '跨域的原因和几种解决办法', 'XSS 和 CSRF 怎么防'],
  Webpack: ['Loader 和 Plugin 的区别', '怎么做代码分割和按需加载', '打包太慢、产物太大怎么优化', 'Tree Shaking 的原理'],
  Vite: ['Vite 为什么开发时快', 'Vite 和 Webpack 的区别，生产构建用什么'],
  小程序: ['小程序的双线程架构', 'setData 的性能问题怎么优化', '小程序的登录流程（code 换 openid）'],
  Android: ['Activity 的生命周期和启动模式', 'Handler 消息机制', '内存泄漏的常见原因和排查', 'RecyclerView 的复用和优化'],
  iOS: ['ARC 和循环引用怎么解决', 'RunLoop 是什么', 'GCD 的常用用法'],
  Flutter: ['Widget、Element、RenderObject 的关系', 'StatelessWidget 和 StatefulWidget 的区别', 'Flutter 的状态管理方案怎么选'],
  // ---- 数据 / 算法 ----
  SQL: ['WHERE 和 HAVING 的区别', '各种 JOIN 的区别，左连接后行数变多是怎么回事', '窗口函数：ROW_NUMBER、RANK、DENSE_RANK 的区别', '手写：每个用户最近一次下单记录', '手写：连续登录 3 天以上的用户'],
  Excel: ['VLOOKUP / XLOOKUP 的用法和常见坑', '数据透视表能做什么', '你用 Excel 处理过最大的数据量，怎么处理的'],
  Pandas: ['merge、join、concat 的区别', 'groupby 后怎么做多种聚合', '缺失值和异常值怎么处理'],
  数据分析: ['一个指标突然下降了，你怎么分析', '怎么搭一个业务的指标体系（北极星指标）', '漏斗分析怎么做，怎么找到流失环节', '相关性和因果性怎么区分'],
  'A/B 测试': ['A/B 测试的完整流程', '样本量怎么算，实验要跑多久', 'p 值和置信区间是什么意思', '实验结果显著但业务没提升，可能是什么原因'],
  统计学: ['均值、中位数、众数各在什么场景用', '假设检验的两类错误', '中心极限定理说的是什么', '辛普森悖论举个例子'],
  Tableau: ['你做过的看板：给谁看、看什么指标、怎么更新'],
  数据仓库: ['数仓为什么要分层（ODS、DWD、DWS、ADS）', '维度建模：事实表和维度表', '星型模型和雪花模型', '数据倾斜怎么处理'],
  Hive: ['Hive SQL 和 MySQL 有什么不同', '分区表和分桶表', '数据倾斜的常见原因和解决'],
  Spark: ['RDD、DataFrame 的区别', '宽依赖和窄依赖，shuffle 发生在哪', 'Spark 任务慢怎么调优'],
  机器学习: ['过拟合和欠拟合，怎么判断、怎么解决', '偏差和方差', 'L1 和 L2 正则化的区别', '逻辑回归的原理和损失函数', '树模型：随机森林和 GBDT / XGBoost 的区别', '准确率、精确率、召回率、F1、AUC 分别是什么'],
  深度学习: ['梯度消失和梯度爆炸怎么解决', 'BatchNorm 和 LayerNorm 的区别', 'Dropout 的原理', '常用优化器：SGD、Adam 的区别'],
  PyTorch: ['PyTorch 训练一个模型的基本流程', 'model.train() 和 model.eval() 的区别', '显存不够怎么办'],
  Transformer: ['自注意力的计算过程，为什么除以根号 d', '多头注意力的作用', '位置编码有哪几种', 'BERT 和 GPT 的区别'],
  推荐系统: ['推荐系统的召回、粗排、精排、重排分别做什么', '冷启动怎么处理', '离线指标和线上指标对不上怎么办'],
  // ---- 测试 ----
  自动化测试: ['测试金字塔：单元、接口、UI 测试的比例', 'UI 自动化不稳定（flaky）怎么处理', '你写的自动化用例怎么维护'],
  接口测试: ['接口测试要覆盖哪些点', '接口之间有依赖（先登录再下单）怎么组织用例', 'Mock 什么时候用'],
  性能测试: ['性能测试关注哪些指标（QPS、TP99、错误率）', '压测怎么设计，怎么找到瓶颈', '压测环境和线上不一样，结果怎么解读'],
  // ---- 产品 / 运营 / 设计 ----
  PRD: ['一份 PRD 要写哪些部分', '需求评审时研发说做不了，你怎么办', '你写过最复杂的一个需求，难点在哪'],
  需求分析: ['用户说要一匹更快的马，你怎么挖真实需求', '需求太多怎么排优先级（如 RICE、KANO）', '怎么判断一个需求该不该做'],
  竞品分析: ['你做过的一次竞品分析：选了哪些竞品、从哪几个维度比', '竞品有、我们没有的功能，要不要跟'],
  用户研究: ['用户访谈怎么设计问题，怎么避免引导', '定性和定量研究怎么配合', '样本量很小的调研结论能不能用'],
  原型设计: ['原型画到什么精度合适', '你画原型时怎么考虑异常情况和边界状态'],
  项目管理: ['项目延期了怎么办', '跨部门协作推不动怎么办', '怎么做项目复盘'],
  用户增长: ['AARRR 模型', '怎么提升新用户次日留存', '拉新渠道的效果怎么评估（CAC、LTV）'],
  内容运营: ['怎么判断一篇内容好不好（看哪些数据）', '一个账号从 0 到 1 怎么起号', '爆款内容有什么共同点，你做过的最好的一条'],
  活动策划: ['策划一个活动的完整流程', '活动效果怎么复盘（目标、ROI）', '活动出了意外（库存、羊毛党）怎么办'],
  社群运营: ['社群怎么保持活跃', '私域用户怎么分层运营'],
  视觉设计: ['讲讲你作品集里最满意的一个设计，设计思路是什么', '设计规范 / 组件库怎么建', '开发还原度不好怎么办'],
  交互设计: ['交互设计的基本原则（如尼尔森十大可用性原则）', '怎么验证一个交互方案好不好', '讲一个你改过的体验问题，怎么发现、怎么改'],
};
// 词典里的名字 → 题库里的名字
const BANK_ALIAS = { 'Spring Cloud': '微服务' };
/** 题目的稳定键：按文字算（题库调顺序不会串到别的题的练习记录）。 */
function topicKey(term, text) {
  let h = 5381;
  for (const ch of `${term}|${text}`) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return `t:${h.toString(36)}`;
}
// 带语言参数的 localeCompare 每比一次都要新建一个排序器（排几十条就是几百次）：建一个共用
const ZH_COLLATOR = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator('zh-CN') : null;
const zhCmp = (a, b) => (ZH_COLLATOR ? ZH_COLLATOR.compare(a, b) : str(a).localeCompare(str(b), 'zh-CN'));
/** 简历（只看打印出来的部分）里写到了哪些词典里的技术。同一份文字只认一次（每次刷新会被问好几遍）。 */
const resumeTechMemo = memoByText(resumeTechNamesOf, 16);
function resumeTechNames(resume) {
  return resumeTechMemo(resumeTexts(resume).visible).slice(); // 返回副本：调用方改了也不污染缓存
}
function resumeTechNamesOf(t) {
  const names = TECH_TERMS.filter(([n, a]) => termKeys(n, a).some((k) => hasTerm(t, k))).map(([n]) => n);
  // 写了具体的（RocketMQ、Redis）就等于写了它所属的大类（消息队列、缓存）
  Object.entries(GENERIC_OF).forEach(([g, members]) => { if (members.some((m) => names.includes(m)) && !names.includes(g)) names.push(g); });
  return names;
}
/*
 * “这段文字提没提到某个技术词”会被反复问：每次刷新助手，几百道复习题 × JD 里的十来个技术词都要过一遍。
 * 同一段文字的小写正文只算一次、同一个词的结论也只算一次（按文字内容缓存，改了字自然换一份）：
 * 稳定的对象（复习题）用 WeakMap 直接挂；每次新建的要点对象按“标签 + 正文”查表。结果和逐次计算完全一样。
 */
const TERM_ENTRY = new Map();
const MENTION_WM = new WeakMap();
const MENTION_MAP = new Map();
function mentionEntry(b) {
  const label = str(b.label);
  const text = str(b.text);
  let e = MENTION_WM.get(b);
  if (e && e.label === label && e.text === text) return e;
  const k = `${label}\u0001${text}`;
  e = MENTION_MAP.get(k);
  if (!e) {
    if (MENTION_MAP.size >= 3000) MENTION_MAP.clear();
    e = { label, text, lower: caseFix(`${label} ${plain(text)}`).toLowerCase(), hits: new Map() };
    MENTION_MAP.set(k, e);
  }
  MENTION_WM.set(b, e);
  return e;
}
/** 一条要点有没有提到某个技术词。 */
function bulletMentions(b, name) {
  let entry = TERM_ENTRY.get(name);
  if (entry === undefined) { entry = TECH_TERMS.find(([n]) => n === name) || null; TERM_ENTRY.set(name, entry); }
  if (!entry) return false;
  const e = mentionEntry(b);
  let hit = e.hits.get(name);
  if (hit === undefined) { hit = termKeys(entry[0], entry[1]).some((k) => hasTerm(e.lower, k)); e.hits.set(name, hit); }
  return hit;
}

/**
 * 该准备哪些技术基础题、按什么顺序：
 *   0 JD 要求、简历也写了（几乎一定会顺着问） → 1 JD 要求的基础（网络、并发…） → 2 只在简历里写了 → 3 JD 要求但没写 → 4 加分项。
 * 同一档里没练熟的在前。返回 [{ name, rank, why, questions: [{ key, text, score }], tried, done, links }]。
 */
function topicPlan(resume, jdText, practice, apps) {
  const pr = practice || {};
  // 面试里真问过的技术点（几家问过）：二面、下一家多半还会问，排最前
  const asked = new Map();
  questionBank(apps || []).forEach((g) => {
    if (!g.tech) return;
    const k = BANK_ALIAS[g.key] || g.key; // Spring Cloud 和 微服务归到同一个技术点：合起来算
    const cur = asked.get(k);
    if (!cur) { asked.set(k, g); return; }
    const items = cur.items.concat(g.items);
    const scored = items.filter((x) => x.q.score);
    asked.set(k, { ...cur, items, companies: [...new Set(cur.companies.concat(g.companies))], avg: scored.length ? scored.reduce((n, x) => n + x.q.score, 0) / scored.length : 0, low: scored.filter((x) => x.q.score <= 3).length });
  });
  const m = jdText && str(jdText).trim() ? matchJd(resume, jdText) : null;
  const inJd = new Map();
  (m ? m.terms : []).forEach((t) => inJd.set(BANK_ALIAS[t.name] || t.name, t));
  const inResume = new Set(resumeTechNames(resume).map((n) => BANK_ALIAS[n] || n));
  const names = [...new Set([...inJd.keys(), ...inResume, ...asked.keys()])].filter((n) => TOPIC_BANK[n]);
  const bullets = bulletIndex(resume);
  const topics = names.map((name) => {
    const t = inJd.get(name);
    const mine = inResume.has(name);
    let rank;
    let why;
    if (t && !t.bonus && mine) { rank = 0; why = 'JD 要求 · 简历写了'; }
    else if (t && !t.bonus && t.basic) { rank = 1; why = 'JD 要求的基础'; }
    else if (mine) { rank = 2; why = t ? 'JD 加分项 · 简历写了' : '简历写了，会顺着问'; }
    else if (t && !t.bonus) { rank = 3; why = t.status === 'similar' ? `JD 要求 · 你写的是同类 ${t.via}` : 'JD 要求 · 简历没写'; }
    else { rank = 4; why = t ? 'JD 加分项' : '面试问过，答得不错'; }
    const ask = asked.get(name);
    if (ask && !(ask.low === 0 && ask.avg >= 4)) { rank = -1; why = `${ask.companies.length > 1 ? `${ask.companies.length} 家面试都问过` : `${ask.companies[0] || '某公司'}面试问过`}${t && !t.bonus ? ' · JD 要求' : mine ? ' · 简历写了' : ''}`; }
    const questions = TOPIC_BANK[name].map((text) => { const key = topicKey(name, text); return { key, text, score: pr[key] ? pr[key].score : 0, rec: pr[key] || null }; });
    const hit = (b) => bulletMentions(b, name) || Object.entries(BANK_ALIAS).some(([k, v]) => v === name && bulletMentions(b, k));
    let links = bullets.filter(hit);
    // 要点里没提、只写在经历的技术栈副标题里（“Java 21 · Spring Boot · MySQL 8”）：关联到那段经历
    if (!links.length) links = techEntries(resume).filter((e) => hit({ label: '', text: `${e.role} ${e.subtitle}` }));
    return { name, rank, why, questions, tried: questions.filter((q) => q.score).length, done: questions.filter((q) => q.score >= 4).length, links, asked: ask ? ask.companies.length : 0 };
  });
  return topics.sort((a, b) => a.rank - b.rank || b.asked - a.asked || a.done / a.questions.length - b.done / b.questions.length || b.links.length - a.links.length || zhCmp(a.name, b.name));
}

/** 打印出来的经历（含技术栈副标题），给基础题“从简历哪里接”用：{ base, org, label, id, memo, text }。 */
function techEntries(resume) {
  const out = [];
  resume.sections.forEach((s, i) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    s.entries.forEach((e, j) => { if (!e.hidden) out.push({ base: `sections.${i}.entries.${j}`, org: e.org, label: '技术栈', id: e.id, memo: '', text: e.subtitle, role: e.role, subtitle: e.subtitle, entry: true }); });
  });
  return out;
}

/**
 * 这份 JD 要、简历也写了的技术名（写了同类的也算上简历里那个：JD 要 Kafka、写了 RocketMQ，RocketMQ 那条就和这家相关）。
 * 速览、练习、自我介绍、今天先做都按它判断“这条要点和这家有多相关”。
 */
function jdFocus(resume, jd) {
  if (!jd || !str(jd).trim()) return [];
  const names = [];
  matchJd(resume, jd).terms.filter((t) => !t.bonus && (t.status === 'covered' || t.status === 'alt' || t.status === 'similar')).forEach((t) => {
    names.push(t.name);
    if (t.via && TECH_TERMS.some(([n]) => n === t.via)) names.push(t.via);
  });
  return [...new Set(names)];
}
/** 一条要点提到了哪些 JD 要的技术（“性能优化”认优化前后的数字）。 */
function jdHits(b, focus) {
  return focus.filter((n) => bulletMentions(b, n) || (n === '性能优化' && PERF_RE.test(plain(b.text))));
}

/* ---------- 投递话术：Boss 直聘打招呼、邮件投递、找人内推 ----------
 * 投递时第一句话往往比简历先被读到。按“这份 JD + 这份简历 + 我的到岗条件”拼三份草稿，复制就能发：
 *   只搬简历里已有的事实（学校、专业、届别、和 JD 最相关的那段经历和它的结果、JD 要且简历里真做过的技能），
 *   不知道的写成【待填：…】；备注里标了 ⚠ 的说法、找不到出处的数，不往话术里放。
 * JD 写了邮件标题 / 简历命名格式（“邮件标题：姓名-学校-岗位-到岗时间”）就照它填。
 */
const PITCH_TODO = (what) => `【待填：${what}】`;
const PITCH_TOKENS = [
  [/^(?:姓名|名字|本人姓名)$/, (f) => f.name],
  [/^(?:学校|院校|毕业院校|就读学校|学校名称)$/, (f) => f.school],
  [/^(?:专业|所学专业)$/, (f) => f.major],
  [/^(?:学历|最高学历)$/, (f) => f.degree],
  [/^(?:年级|届别|届|毕业(?:年份|时间|年限|届别)?)$/, (f) => (f.grad ? `${f.grad}届` : '')],
  [/^(?:应聘|投递|申请)?(?:岗位|职位)(?:名称)?$/, (f) => f.role],
  [/^(?:最[早快]|预计)?(?:可|能)?(?:到岗|入职)(?:时间|日期)?$/, (f) => f.startText],
  [/^(?:可)?实习(?:时长|时间|周期|月数)$|^(?:实习)?时长$/, (f) => f.monthsText],
  [/^(?:每周)?(?:可)?(?:实习|出勤|到岗)?天数$|^每周(?:可)?(?:实习|出勤)?(?:天数|时间)$/, (f) => f.daysText],
  [/^(?:手机|电话|联系方式)(?:号码?)?$/, (f) => f.phone],
  [/^(?:邮箱|email)$/i, (f) => f.email],
  [/^(?:城市|意向城市|所在城市|意向地点|地点|base)$/i, (f) => f.city],
];
/** 按 JD 给的格式填（“姓名-学校-岗位-到岗时间”）：认得的格子填上，认不得的留【待填：格子名】。 */
function pitchFill(tpl, f) {
  return str(tpl).split(/([-－—_+＋/｜|、\s]+)/).map((tok) => {
    if (!tok.trim() || /^[-－—_+＋/｜|、\s]+$/.test(tok)) return tok;
    const hit = PITCH_TOKENS.find(([re]) => re.test(tok.trim()));
    if (hit) return hit[1](f) || PITCH_TODO(tok.trim());
    return /^[\u4e00-\u9fa5]{2,8}$/.test(tok.trim()) ? PITCH_TODO(tok.trim()) : tok;
  }).join('');
}
/** 一条要点里最像“结果”的那一小句（有数字、6–40 字；备注里标了 ⚠ 或找不到出处的数那一句不要）。 */
function pitchResult(b, flagged, withScore) {
  const bad = (flagged || []).find((x) => x.base === b.base);
  const fine = (c) => {
    if (!bad) return true;
    const n = caveatNorm(c);
    if (bad.quotes.some((q) => n.includes(q.n))) return false;
    return !claimNumbers(c).some((x) => bad.missing.includes(x));
  };
  // 一小句里并列了两个结果（“Token −54.3%、通过率 +7.8%”）：其中一个被备注点了名、或者合起来太长，按顿号拆开
  const list = plain(b.text).split(/[，,；;。]/).map((c) => c.trim()).flatMap((c) => {
    if (fine(c) && isResultClause(c)) return [c];
    return c.split('、').map((x) => x.trim()).filter((x) => isResultClause(x) && fine(x));
  }).filter((c) => isResultClause(c) && fine(c));
  const best = list.map((c, i) => ({ c, i, s: resultScore(c) })).sort((x, y) => y.s - x.s || x.i - y.i)[0];
  return withScore ? best || { c: '', s: 0 } : best ? best.c : '';
}
/** 话术用到的事实：都取自简历（和到岗条件），取不到的是空串。 */
function pitchFacts(resume, jd, avail, today) {
  const r = resume;
  const p = r.profile;
  const eduSec = r.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title));
  const edu = eduSec && eduSec.entries.find((e) => !e.hidden);
  const ed = resumeEdu(r);
  const major = edu ? noPlaceholder(edu.role).split(/\s*[·|｜,，]\s*/)[0].trim() : '';
  const av = normAvail(avail);
  const day = today || localDay(Date.now());
  const conds = jdConditions(r, jd, Object.assign({ today: day }, av));
  const asked = (k) => conds.some((c) => c.kind === k);
  const idt = noPlaceholder(p.identity);
  const role = noPlaceholder(r.target.role).trim() || ((idt.match(/求职方向[：:]\s*([^·|｜]+)/) || [])[1] || '').trim();
  const intern = /实习/.test(`${role}\n${jd}\n${idt}`);
  const [, mm, dd] = av.start ? av.start.split('-') : [];
  const f = {
    name: noPlaceholder(p.name).trim(), phone: str(p.phone).trim(), email: str(p.email).trim(), city: noPlaceholder(p.city).trim(),
    school: edu ? noPlaceholder(edu.org).trim() : '', major, degree: ed.degree >= 0 ? DEGREE_RANK[ed.degree][0] : '',
    grad: ed.grad && ed.grad >= +day.slice(0, 4) - 1 ? ed.grad : 0, // 毕业多年的（社招）不写“XX 届”
    role, company: noPlaceholder(r.target.company).trim(), intern, conds,
    daysText: av.days ? `每周${av.days}天` : '', monthsText: av.months ? `可实习${av.months}个月` : '',
    startText: av.start ? (av.start <= day ? '随时到岗' : `${+mm}月${+dd}日到岗`) : '',
  };
  // 到岗那一句：实习岗、或 JD 问到的才说；JD 问了但没填的留【待填】
  const parts = [];
  if (av.days && (intern || asked('每周天数'))) parts.push(`每周可实习 ${av.days} 天`); else if (asked('每周天数')) parts.push(PITCH_TODO('每周能来几天'));
  if (av.months && (intern || asked('实习时长'))) parts.push(`可连续实习 ${av.months} 个月`); else if (asked('实习时长')) parts.push(PITCH_TODO('能实习几个月'));
  if (av.start) parts.push(av.start <= day ? '随时可以到岗' : `${+mm} 月 ${+dd} 日起可到岗`); else if (asked('到岗')) parts.push(PITCH_TODO('最早哪天到岗'));
  f.availLine = parts.join('，');
  f.eduLine = f.school ? `${f.school}${f.major ? `${f.major}${/(专业|方向)$/.test(f.major) ? '' : '专业'}` : ''}${f.degree}` : PITCH_TODO('学校和专业');
  // 和 JD 最相关的那段经历：提到 JD 要的技能越多越靠前，有能说出口的结果再加分，实习 / 工作比项目略靠前
  const focus = jdFocus(r, jd);
  const flagged = speechIndex(r).flagged;
  const secOf = (b) => r.sections[+b.base.split('.')[1]];
  const bullets = bulletIndex(r).filter((b) => !/教育/.test(secOf(b).title));
  const ranked = bullets.map((b, k) => {
    const rs = pitchResult(b, flagged, true);
    // 有一句说得出口的结果比多沾一个技能词更有用：“主要做了外部能力工具化”远不如“粉丝从 1.2 万涨到 3.5 万”
    return { b, k, res: rs.c, s: Math.min(3, jdHits(b, focus).length) * 2 + (rs.c ? 3 + rs.s : 0) + (/实习|工作/.test(secOf(b).title) ? 1 : 0) };
  }).sort((x, y) => y.s - x.s || x.k - y.k);
  const top = ranked[0];
  if (top) {
    const sec = secOf(top.b);
    const ent = getPath(r, top.b.base.replace(/\.bullets\.\d+$/, ''));
    const doing = top.b.label && !/简介/.test(top.b.label) ? top.b.label : introDoing(top.b.text);
    f.exp = { what: introWhat(sec, ent), result: top.res, doing, org: ent.org };
  }
  // JD 要、简历里真在某段经历里写到的技能（只在技能行里列过的不算“做过”），按 JD 里的顺序
  const kindOf = (t) => (/实习/.test(t) ? '实习' : /工作|任职/.test(t) ? '工作' : /项目/.test(t) ? '项目' : /校园|社团|学生/.test(t) ? '校园经历' : /作品/.test(t) ? '作品' : /比赛|竞赛/.test(t) ? '比赛' : '经历');
  f.terms = matchJd(r, jd).terms.filter((t) => !t.bonus && !t.basic && !t.noise && (t.status === 'covered' || t.status === 'alt')).map((t) => {
    const name = t.status === 'alt' ? t.via : t.name;
    const hits = bullets.filter((b) => bulletMentions(b, name));
    if (!hits.length) return null;
    const best = hits.map((b) => ({ b, res: ranked.find((x) => x.b === b).res })).sort((x, y) => (y.res ? 1 : 0) - (x.res ? 1 : 0))[0];
    return { name, kinds: [...new Set(hits.map((b) => kindOf(secOf(b).title)))], b: best.b, res: best.res };
  }).filter(Boolean).filter((t, i, a) => a.findIndex((x) => x.name === t.name) === i);
  return f;
}
/** 中英文、数字之间加空格（和简历的写法一致：“AI 应用开发”“2028 届”）。 */
const pitchSpace = (t) => str(t).replace(/([\u4e00-\u9fa5])([A-Za-z0-9])/g, '$1 $2').replace(/([A-Za-z0-9%])([\u4e00-\u9fa5])/g, '$1 $2');
/**
 * 没有结果那句时，从原文里摘一小段说明“这个技能用在哪”：优先取提到这个技能的那一小句；太长就围着技能词截一段。
 * 不在英文单词中间截断（“TypeBox Sche…”看着像写错了）。
 */
function pitchGist(b, name, max = 40) {
  const clauses = plain(b.text).split(/[。；;，,]/).map((c) => c.trim()).filter(Boolean);
  const low = str(name).toLowerCase();
  const hit = low ? clauses.find((c) => c.toLowerCase().includes(low)) : '';
  const ch = Array.from(hit || clauses[0] || '');
  if (ch.length <= max) return ch.join('');
  const word = /[A-Za-z0-9.+#_-]/;
  let start = 0;
  let at = -1;
  if (hit) {
    at = Array.from(hit.slice(0, hit.toLowerCase().indexOf(low))).length;
    if (at + Array.from(name).length > max - 4) {
      // 从技能词前面最近的一个“、”“将”“用”这类断点后面开始（留点上下文）；找不到就退 14 个字，别从单词中间开始
      start = -1;
      for (let k = Math.max(0, at - 24); k < at - 3; k++) { if (/[、将用把对在和与及等]/.test(ch[k])) { start = k + 1; break; } }
      if (start < 0) start = Math.max(0, at - 14);
      while (start > 0 && start < at && word.test(ch[start - 1]) && word.test(ch[start])) start += 1;
    }
  }
  let end = Math.min(ch.length, start + max);
  while (end < ch.length && end > start && word.test(ch[end - 1]) && word.test(ch[end])) end -= 1;
  // 结尾尽量落在“、”或空格上（“OCR 结构化抽…”不如“OCR 结构化抽取…”）；落不上就算了
  if (end < ch.length) {
    for (let k = end - 1; k > Math.max(start, end - 8, at + Array.from(name).length); k--) { if (/[、\s]/.test(ch[k])) { end = k; break; } }
  }
  const out = ch.slice(start, end).join('').trim().replace(/[、，,\s]+$/, '');
  return `${start > 0 ? '…' : ''}${out}${end < ch.length ? '…' : ''}`;
}
/** “我在 X 做 Y 时，结果” / “我做过「X」这个项目，结果”。 */
function pitchExp(exp, full) {
  if (!exp) return `我${PITCH_TODO('一句话说最相关的经历')}`;
  // full（邮件、内推）：结果前面带上做的是哪件事（“负责流程自动化，单次耗时由约 6 分钟降至约 1 分钟”）
  const tail = exp.result ? `${full && exp.doing ? `负责${exp.doing.replace(/^负责/, '')}，` : ''}${exp.result}` : (exp.doing ? `主要做了${exp.doing}` : PITCH_TODO('做了什么、结果如何'));
  if (/^在/.test(exp.what)) return `我${exp.what.replace(/的(?:实习|工作|经历)$/, '')}时，${tail}`;
  return `我做过${exp.what}，${tail}`;
}
function pitchDrafts(resume, jd, avail, opts = {}) {
  const r = resume;
  const f = pitchFacts(r, str(jd), avail, opts.today);
  const T = PITCH_TODO;
  const name = f.name || T('姓名');
  const role = f.role || T('应聘的岗位');
  const gradBit = f.grad ? `${f.grad} 届` : '';
  const len = (t) => Array.from(t).length;
  const termLine = (n, said = '') => {
    const ts = f.terms.filter((t) => !said.toLowerCase().includes(t.name.toLowerCase())).slice(0, n); // 经历那句已经说到的不再列
    if (!ts.length) return '';
    const kinds = [...new Set(ts.flatMap((t) => t.kinds))];
    return `岗位要的${ts.map((t) => t.name).join('、')}，我在${kinds.slice(0, 2).join('和')}里${ts.length > 1 ? '都' : ''}有实际经历。`;
  };
  const availLine = f.availLine ? `${f.availLine}。` : '';
  // ① Boss 直聘打招呼：150 字以内。超了依次：少列技能 → 不写公司名 → 到岗那句写短 → 结尾写短 → 不写结果
  // 短写法：到岗那句里有两处以上【待填】（每周几天、几个月、哪天到岗都没填）时合成一处，免得占位符本身就把 150 字挤爆
  const SHORT_TODO = { 每周能来几天: '每周几天', 能实习几个月: '几个月', 最早哪天到岗: '哪天到岗' };
  const availTodos = [...f.availLine.matchAll(/【待填：([^】]+)】/g)].map((m) => SHORT_TODO[m[1]] || m[1]);
  const shortAvail = (availTodos.length >= 2
    ? f.availLine.replace(/【待填：[^】]+】(?:，【待填：[^】]+】)*/, PITCH_TODO(availTodos.join('、')))
    : f.availLine).replace(/每周可实习 (\d) 天/, '每周 $1 天').replace(/可连续实习/, '可实习').replace(/日起可到岗/, '日到岗').replace(/，/g, '、');
  // full：结果前面带上做的是哪件事（“负责活动策划，参与用户 2000+”比光秃秃的“参与用户 2000+”说得清）
  let bossText = '';
  for (const [n, co, shortA, shortEnd, res, full] of [[3, 1, 0, 0, 1, 1], [2, 1, 0, 0, 1, 1], [2, 0, 1, 0, 1, 1], [1, 0, 1, 1, 1, 1], [0, 0, 1, 1, 1, 1], [0, 0, 1, 1, 1, 0], [0, 0, 1, 1, 0, 0]]) {
    const exp = f.exp ? `${pitchExp(res ? f.exp : Object.assign({}, f.exp, { result: '' }), full)}。` : `${pitchExp(null)}。`;
    const av = f.availLine ? `${shortA ? shortAvail : f.availLine}。` : '';
    bossText = pitchSpace(`您好，我是${name}，${f.eduLine}${gradBit ? `，${gradBit}` : ''}，想应聘${co && f.company ? `${f.company}的` : ''}「${role}」。${exp}${termLine(n, exp)}${av}${shortEnd ? '简历已附上，谢谢！' : '简历已附上，期待和您聊聊，谢谢！'}`);
    if (len(bossText) <= 150) break;
  }
  // ② 邮件：标题、附件名按 JD 给的格式；正文列三条“JD 要的 → 我在哪做过、结果”
  const fmt = (re) => { const m = str(jd).match(re); return m && /姓名|名字|岗位|职位|学校|院校/.test(m[1]) ? m[1].trim() : ''; };
  const subjTpl = fmt(/(?:邮件|邮箱)?(?:标题|主题)\s*(?:请|务必|需|须)?\s*(?:注明|写明|写成|命名为|命名|按照?|格式(?:为)?|统一为|为)?\s*[：:]?\s*[“"「『（(]?\s*([^”"」』）)\n。；;]{4,60})/);
  const fileTpl = fmt(/(?:简历|附件)(?:文件)?(?:名称|名|文件名)?\s*(?:请|务必|需|须)?\s*(?:命名(?:为|格式(?:为)?)?|格式(?:为)?)\s*[：:]?\s*[“"「『（(]?\s*([^”"」』）)\n。；;]{4,60})/);
  const subject = subjTpl ? pitchFill(subjTpl, f) : `【应聘】${role}-${name}-${f.school || T('学校')}${f.grad ? `-${f.grad}届` : ''}${f.intern && f.daysText ? `-${f.daysText}` : ''}${f.intern && f.monthsText ? `-${f.monthsText}` : ''}`;
  const fileName = fileTpl ? pitchFill(fileTpl, f).replace(/[\\/:*?"<>|]/g, '-') : exportFileName(r);
  // 没有结果那句时，带一小段原文（提到这个技能的那一小句），不让这一条只剩个公司名
  const points = f.terms.slice(0, 3).map((t, i) => `${i + 1}. ${t.name}：${t.b.org}${t.b.label && !/简介/.test(t.b.label) ? `「${t.b.label}」` : ''}——${t.res || pitchGist(t.b, t.name)}`);
  if (!points.length && f.exp) points.push(`1. ${f.exp.org}：${f.exp.result || f.exp.doing || T('做了什么、结果如何')}`);
  if (!points.length) points.push(`1. ${T('挑一段和岗位最相关的经历，一句话说做了什么、结果如何')}`);
  const contact = [f.phone, f.email].filter(Boolean).join(' / ') || T('电话 / 邮箱');
  const keep = (t) => t.replace(/\u0001F\u0001/g, `${fileName}.pdf`).replace(/\u0001C\u0001/g, contact); // 文件名、联系方式原样，不加空格
  const mail = keep(pitchSpace([`${f.company ? `${f.company} ` : ''}招聘负责人您好：`, '',
    `我是${name}，${f.eduLine}${gradBit ? `，${gradBit}` : ''}，应聘「${role}」。${availLine}`, '',
    '和岗位要求对得上的几点：', ...points, '',
    '简历见附件（\u0001F\u0001）。联系方式：\u0001C\u0001。期待您的回复，谢谢！', '', name].join('\n')));
  // ③ 找人内推：发给学长学姐 / 朋友，短、说清岗位和为什么合适
  const exp = pitchExp(f.exp, true);
  const tl = f.terms.filter((t) => !exp.toLowerCase().includes(t.name.toLowerCase())).slice(0, 3).map((t) => t.name);
  // 毕业一年以上（社招）找的多是前同事、朋友：不叫“学长 / 学姐”，学校放在后面
  const senior = !f.grad && resumeEdu(r).grad > 0;
  const hello = senior ? `您好，我是${name}，${f.eduLine}毕业。` : `学长 / 学姐好，我是${f.school || T('学校')}${f.major ? `${f.major}专业` : ''}${gradBit ? ` ${gradBit}` : ''}的${name}。`;
  const referral = keep(pitchSpace([`${hello}看到${f.company || T('公司')}在招「${role}」，想麻烦您帮忙内推一下。`,
    `${exp}。${tl.length ? `岗位要求里的${tl.join('、')}${tl.length > 1 ? '都' : ''}有实际经历。` : ''}${availLine}`,
    '简历附上（\u0001F\u0001），需要我补充什么随时说，麻烦您了，谢谢！'].join('\n')));
  const drafts = [
    { key: 'boss', title: 'Boss 直聘打招呼', text: bossText, limit: 150, tip: '第一条消息，HR 在列表里只看得到开头：先说你是谁、投哪个岗，再说一件最相关的事' },
    { key: 'mail', title: '邮件投递', subject, fileName, fromJd: { subject: !!subjTpl, file: !!fileTpl }, text: mail, tip: subjTpl ? 'JD 给了邮件标题格式：标题已按它填' : '标题写清岗位、姓名、学校、届别，HR 一眼能筛' },
    { key: 'referral', title: '找人内推', text: referral, tip: `发给${senior ? '前同事' : '学长学姐'} / 朋友：称呼按对方改；内推码、内推链接拿到后记在「投递」里` },
  ];
  // 每份都过一遍“开口前核对”：说了备注里标了问题的写法、红线说法的，列出来
  drafts.forEach((d) => {
    const all = `${d.subject || ''}\n${d.text}`;
    d.todo = [...new Set([...all.matchAll(/【待填：([^】]+)】/g)].map((m) => m[1]))];
    d.risks = speechIssues(speechAudit(d.text, r)).filter((x) => x.level === 'warn').map((x) => x.msg);
    d.count = len(d.text);
  });
  return { drafts, facts: f };
}

/* ---------- 投递之后的消息：问进度、面后感谢、问结果、Offer 延期 / 婉拒、被拒后请教 ----------
 * 按这条投递记录的状态挑该发的那几条，填上公司、岗位、哪天投的 / 哪天面的；不知道的写成【待填：…】。
 * 面后感谢里补一道当场答得不好的题（记了分 1–3 的那道），比单纯道谢有用。 */
function followDrafts(app, resume, opts = {}) {
  const today = isDay(opts.today) ? opts.today : localDay(Date.now());
  const T = PITCH_TODO;
  const p = (resume && resume.profile) || {};
  const name = noPlaceholder(p.name).trim() || T('姓名');
  const co = app.company.trim() || T('公司');
  const role = app.role.trim() ? `「${app.role.trim()}」` : '这个岗位';
  const when = (d) => {
    if (!isDay(d)) return '前几天';
    const n = dayDiff(d, today);
    return n === 0 ? '今天' : n === 1 ? '昨天' : n === 2 ? '前天' : `${+d.slice(5, 7)} 月 ${+d.slice(8)} 日`;
  };
  const happened = (rd) => (rd.date && rd.date <= today) || rd.questions.some((q) => q.text.trim());
  const held = app.rounds.filter(happened).sort((x, y) => (x.date || '').localeCompare(y.date || ''));
  const last = held[held.length - 1] || null;
  const waiting = app.rounds.some((rd) => rd.date && rd.date > today);
  const out = [];
  const add = (key, title, tip, text) => out.push({ key, title, tip, text: pitchSpace(text) });
  if ((app.status === 'applied' || app.status === 'test') && !last) {
    const did = app.status === 'test' ? `完成了${co}${role}的笔试 / 测评` : `投递了${co}的${role}${app.channel ? `（${app.channel}）` : ''}`;
    add('progress', '问进度', '投出去一周左右没消息再发：Boss 上直接回 HR；邮件就回复原来那封（标题前加“Re:”）。问一次就够，问完点「记下今天问过了」',
      `您好，我是${name}，${when(app.appliedAt)}${did}。想问一下目前的进度${app.status === 'test' ? '和后续安排' : ''}；如果需要补充作品、成绩单或其他材料，我随时可以提供。谢谢！`);
  }
  if (last && !['offer', 'rejected', 'closed'].includes(app.status)) {
    // 记了分、答得不好的那道（1 没答上 – 3 一般），分最低的在前
    const weak = last.questions.filter((q) => q.text.trim() && q.score && q.score <= 3).sort((x, y) => x.score - y.score)[0];
    const qt = weak ? (() => { const a = Array.from(weak.text.trim().replace(/[？?。]+$/, '')); return a.length > 30 ? `${a.slice(0, 30).join('')}…` : a.join(''); })() : '';
    // 刚面完（两天内）：发感谢；过了两天还没下一轮的消息：问结果。两条不同时出
    const fresh = last.date ? dayDiff(last.date, today) <= 2 : false;
    if (fresh) {
      add('thanks', '面后感谢', '面完 24 小时内发给 HR 或内推人（请对方转达）；有面试官的联系方式就直接发。补一道答得不好的题比单纯道谢有用',
        `您好，我是${name}，${when(last.date)}参加了${co}${role}的${last.name}，谢谢您抽时间和我交流。${qt ? `关于「${qt}」这个问题，我当时答得不够完整，回去又想了想：${T('补一两句更完整的答法')}。` : ''}我很希望能加入团队，后续需要我准备什么，请随时告诉我。谢谢！`);
    }
    if (!fresh && !waiting) {
      add('result', '问结果', '面完 3–5 个工作日没消息再问；问一次就够，问完点「记下今天问过了」',
        `您好，我是${name}，${when(last.date)}参加了${co}${role}的${last.name}。想问一下面试结果和后续安排；如果还需要补充材料或安排下一轮，我都可以配合。谢谢！`);
    }
  }
  if (app.status === 'offer') {
    if (opts.othersLive) {
      add('delay', 'Offer 请求延期答复', `还有 ${opts.othersLive} 家在走流程时用：说清楚具体哪天能答复，别无限期拖；对方不同意就按原截止日决定`,
        `您好，我是${name}，非常感谢${co}给我这次机会，我很重视这个 Offer。目前我还有${opts.othersLive > 1 ? '另外几家' : '一家'}公司的流程预计在${T('哪天')}结束，想请问答复时间能否延到${T('日期')}？到时我一定给您明确答复。谢谢理解！`);
    }
    add('decline', '婉拒 Offer', '决定不去就尽早说，别拖到截止日；先打电话或语音说一声，再发这条书面确认',
      `您好，我是${name}，非常感谢这段时间的沟通和认可。经过慎重考虑，我决定不接受${co}${role}的 Offer，给您添麻烦了。希望以后还有合作的机会，祝工作顺利！`);
  }
  if (app.status === 'rejected') {
    add('feedback', '请教反馈', '不是每家都会回，问一次就好；拿到反馈记进这条的面试总结，「复盘待改」会用上',
      `您好，我是${name}，谢谢告知${co}${role}的面试结果，也谢谢这段时间的安排。想冒昧请教一下：您觉得我在哪方面还需要加强？一两句就好，对我后面的准备帮助很大。祝工作顺利！`);
  }
  out.forEach((d) => { d.todo = [...new Set([...d.text.matchAll(/【待填：([^】]+)】/g)].map((m) => m[1]))]; });
  return out;
}

/** 练习卡组里的基础题：按 topicPlan 的顺序，每个技术点最多 per 道没练熟的，总共 limit 道；only 指定时只出这一个技术点的全部题。 */
function topicCards(plan, limit = 8, per = 1, only, now) {
  const out = [];
  // 练熟了（4 分以上）且没到复习时间的不出；到了复习时间的照样出
  const wanted = (q) => only || !q.score || q.score < 4 || (reviewState(q.rec, now) || { due: true }).due;
  plan.filter((t) => !only || t.name === only).forEach((t) => {
    t.questions.filter(wanted).slice(0, only ? 99 : per).forEach((q) => {
      if (!only && out.length >= limit) return;
      const reasons = [t.why];
      let score = t.rank < 0 ? 4 : [3, 2, 2, 1, 0][t.rank];
      const [w, why] = reviewWeight(q.rec || (q.score ? { score: q.score, at: 0, n: 1 } : null), now);
      score += w;
      reasons.push(why);
      out.push({ key: q.key, kind: 'topic', topic: t, q, order: 3000 + out.length, risk: { score, reasons } });
    });
  });
  return out;
}

/* ---------- 题库：各家问过的题按技术点归拢 ----------
 * 一家问 Redis 是偶然，三家都问就是必考。没有技术词的按题型（算法题、场景题、项目题）归。行为题在故事库里，不进这里。
 * 返回 [{ key, label, tech, companies, items: [{ q, app, round }], avg, low }]，按“几家问过 → 几道 → 答得差”排。 */
const GENERIC_TECH = new Set(['缓存', '消息队列', '分布式', '高并发', '高可用', '微服务', '数据库优化', '事务', '锁', '网络', 'LLM', 'Agent', '上下文工程', '评测']);
function questionBank(apps, keep) {
  const by = new Map();
  apps.forEach((app) => app.rounds.forEach((round) => round.questions.forEach((q) => {
    if (!q.text.trim() || (keep && !keep(q))) return;
    const kind = questionKind(q.text);
    if (kind === 'behavior' || kind === 'hr') return; // 行为题在故事库，HR 题是口径，不进技术题库
    // 手撕 LRU 缓存是算法题、秒杀是场景题：按题型归，不按里面碰巧出现的技术词
    const techs = kind === 'algo' || kind === 'scene' ? [] : techNamesIn(q.text);
    const tech = techs.find((n) => !GENERIC_TECH.has(n)) || techs[0] || '';
    const key = tech || Q_KIND_LABEL[kind] || '其他';
    if (!by.has(key)) by.set(key, { key, label: key, tech: !!tech, companies: [], items: [] });
    const g = by.get(key);
    g.items.push({ q, app, round, was: keep && keep.was ? keep.was.get(q.id) || '' : '' });
    const co = app.company || '某公司';
    if (!g.companies.includes(co)) g.companies.push(co);
  })));
  const out = [...by.values()];
  out.forEach((g) => {
    const scored = g.items.filter((x) => x.q.score);
    g.avg = scored.length ? scored.reduce((n, x) => n + x.q.score, 0) / scored.length : 0;
    g.low = scored.filter((x) => x.q.score <= 3).length;
  });
  return out.sort((a, b) => b.companies.length - a.companies.length || b.items.length - a.items.length || (a.avg || 9) - (b.avg || 9));
}

/* ---------- 自我介绍 ---------- */
/** 口播时长估算：汉字按 1 字、英文单词按 1.5 字，标点不计。 */
function speechStats(text) {
  const t = plain(text).replace(/\s+/g, ' ');
  const words = (t.match(/[A-Za-z][A-Za-z0-9.+#-]*/g) || []).length;
  const rest = t.replace(/[A-Za-z][A-Za-z0-9.+#-]*/g, '').replace(/[\s，。；：、！？“”‘’（）《》「」【】,.;:!?()\-—…·|/]/g, '');
  const units = Array.from(rest).length + words * 1.5;
  return { units: Math.round(units), seconds: Math.round((units / SPEAK_PER_MIN) * 60) };
}

/** 拼接中英文片段：汉字与英文数字相邻处补一个空格（与简历正文的排版一致）。 */
function cnJoin(...parts) {
  return parts.filter(Boolean).reduce((acc, part) => {
    const gap = (/[A-Za-z0-9]$/.test(acc) && /^[\u4e00-\u9fa5]/.test(part)) || (/[\u4e00-\u9fa5]$/.test(acc) && /^[A-Za-z0-9]/.test(part));
    return acc + (gap ? ' ' : '') + part;
  }, '');
}

/** 自我介绍里怎么称呼这段经历：实习 / 工作说“在 X 做 Y 的实习 / 工作”，校园和社团说“在 X 当 Y”，作品、项目说“「X」这个作品 / 项目”。 */
function introWhat(s, e) {
  const t = s.title;
  const job = e.role.split(/\s*[·|｜]\s*/)[0].replace(/(岗位?|实习生?)$/, '').trim();
  if (/实习/.test(t)) return cnJoin('在', e.org, job ? '做' : '', job, '的实习');
  if (/工作|任职|职业/.test(t)) return cnJoin('在', e.org, job ? '做' : '', job, '的工作');
  if (/校园|社团|学生|志愿|社会实践|活动/.test(t)) return cnJoin('在', e.org, job ? `当${job}` : '', '的经历');
  if (/作品|设计/.test(t)) return `「${e.org}」这个作品`;
  if (/比赛|竞赛|科研|论文|研究/.test(t)) return `「${e.org}」${/科研|论文|研究/.test(t) ? '这段研究' : '这个比赛'}`;
  return `「${e.org}」这个项目`;
}
/** 一条要点开头的动作短语（到第一个逗号 / 句号为止，去掉“负责”），太长就不用。 */
function introDoing(text) {
  const head = plain(text).split(/[，,。；;：:]/)[0].replace(/^(?:主要)?负责/, '').trim();
  const n = Array.from(head).length;
  return n >= 4 && n <= 24 ? head : '';
}

/** 从简历拼一份自我介绍草稿：只搬简历里已有的事实，括号处留给本人补充。 */
function introDraft(resume, minutes, jd) {
  const long = minutes >= 3;
  const p = resume.profile;
  const edu = resume.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title));
  const school = edu && visibleEntries(edu)[0];
  const role = (resume.target.role || (p.identity.match(/求职方向[：:]\s*([^·|]+)/) || [])[1] || '').trim();
  const lines = [cnJoin(`面试官您好，我是${p.name || '（姓名）'}`, school && school.org.trim() ? `，${school.org}${school.role ? school.role.replace(/\s*·\s*/g, '') : ''}在读` : '', role ? '，这次应聘' : '', role, '。')];
  const items = [];
  resume.sections.forEach((s) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    visibleEntries(s).forEach((e) => items.push({ s, e }));
  });
  // 有 JD：按“提到几个 JD 要的技术”挑经历和要点，“最相关”要有依据；没有 JD 就按简历顺序，不说“最相关”
  const focus = jdFocus(resume, jd);
  const rel = (b) => (focus.length ? jdHits(b, focus).length : 0);
  items.forEach((it) => { it.rel = it.e.bullets.reduce((n, b) => n + rel(b), 0); });
  const ranked = focus.length ? items.slice().sort((a, b) => b.rel - a.rel) : items;
  const pick = ranked.slice(0, long ? 3 : 2);
  // 实习是招实习生时最硬的背书：按相关度挑掉了的话，换下最后一个，至少讲一段实习
  const isJob = (it) => /实习|工作/.test(it.s.title);
  const job = ranked.find(isJob);
  if (job && !pick.some(isJob)) pick[pick.length - 1] = job;
  pick.forEach(({ s, e, rel: score }, i) => {
    const shown = e.bullets.filter(shownItem);
    let labels = shown.filter((b) => b.label && !/简介/.test(b.label)).map((b, k) => ({ b, k, r: rel(b) }))
      .sort((x, y) => y.r - x.r || x.k - y.k).slice(0, long ? 3 : 2).map((x) => x.b.label);
    // 要点没写小标题（校园经历、社团常见）：取第一条要点开头那个动作短语，不留空括号
    if (!labels.length) labels = shown.slice(0, 1).map((b) => introDoing(b.text)).filter(Boolean);
    const head = i === 0 ? (score > 0 ? '和这个岗位最相关的是' : '我想先讲的是') : '另外，';
    lines.push(cnJoin(head, introWhat(s, e), '，主要做了', labels.join('、') || '（一句话说清你做了什么）', '。', long ? '（补一句最有说服力的结果，说清哪部分是你本人做的。）' : ''));
  });
  lines.push(long ? '（最后用一两句说为什么想做这个方向、和这家公司的契合点。）' : '（一句话收尾：为什么想来这个岗位。）');
  return lines.join('\n');
}

/* ---------- 投递表格导出 ---------- */
function csvCell(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // 防止表格软件把内容当公式执行
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function appsCsv(apps) {
  const rows = [['公司', '岗位', '渠道', '投递日期', '截止日期', '状态', '投递版本', '面试轮次', '记录的问题', '备注']];
  sortApps(apps).forEach((a) => rows.push([a.company, a.role, a.channel, a.appliedAt, a.deadline, APP_STATUS[a.status], a.docName,
    a.rounds.map((r) => [r.name, r.date, r.time, r.place].filter(Boolean).join(' ')).join('；'), appQuestionCount(a), a.note]));
  return `\ufeff${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/* ---------- 版本对比：只比较打印出来能看到的内容 ---------- */
// 数字、英文、代码名作为整体比较（“24.0s → 20.1s”而不是“2[4.0]s”），汉字和标点逐字比较
const TOKEN_RE = /[A-Za-z0-9_.%+#/\-]+|\s+|[\s\S]/gu;
const tokens = (s) => (s || '').match(TOKEN_RE) || [];

/** 文本差异：[{ t: 'eq'|'del'|'ins', v }]。先去掉公共前后缀，过长时整段替换。 */
function textDiff(a, b) {
  const x = tokens(a);
  const y = tokens(b);
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p += 1;
  let s = 0;
  while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s += 1;
  const xm = x.slice(p, x.length - s);
  const ym = y.slice(p, y.length - s);
  const raw = [];
  const push = (t, v) => { const last = raw[raw.length - 1]; if (last && last.t === t) last.v += v; else raw.push({ t, v }); };
  if (p) push('eq', x.slice(0, p).join(''));
  if (xm.length * ym.length > 160000) {
    if (xm.length) push('del', xm.join(''));
    if (ym.length) push('ins', ym.join(''));
  } else {
    const n = xm.length;
    const m = ym.length;
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) dp[i][j] = xm[i] === ym[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && xm[i] === ym[j]) { push('eq', xm[i]); i += 1; j += 1; }
      else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) { push('del', xm[i]); i += 1; }
      else { push('ins', ym[j]); j += 1; }
    }
  }
  if (s) push('eq', x.slice(x.length - s).join(''));
  // 夹在两处修改之间的单个相同字，并进修改里，读起来更像“改了一个词”
  const merged = [];
  raw.forEach((seg, k) => {
    const lone = seg.t === 'eq' && Array.from(seg.v).length <= 1 && k > 0 && k < raw.length - 1;
    merged.push(lone ? { t: 'both', v: seg.v } : seg);
  });
  const out = [];
  let del = '';
  let ins = '';
  const flush = () => { if (del) out.push({ t: 'del', v: del }); if (ins) out.push({ t: 'ins', v: ins }); del = ''; ins = ''; };
  merged.forEach((seg) => {
    if (seg.t === 'eq') { flush(); out.push(seg); return; }
    if (seg.t !== 'ins') del += seg.v;
    if (seg.t !== 'del') ins += seg.v;
  });
  flush();
  return out;
}

const itemText = (it) => `${it.label ? `${it.label}：` : ''}${plain(it.text)}`;
const layoutText = (l) => {
  const m = pageBox(l);
  const mm = m.t === MARGIN.t.def && m.b === MARGIN.b.def && m.x === MARGIN.x.def ? '' : ` · 页边距 上${m.t}/下${m.b}/左右${m.x}mm`;
  return `${l.fontSize}pt · ${(DENSITIES[l.density] || {}).label || l.density} · ${(ACCENTS[l.accent] || {}).label || l.accent}${mm}`;
};

function sameOrder(a, b) {
  const common = new Set(a.filter((id) => b.includes(id)));
  const x = a.filter((id) => common.has(id));
  const y = b.filter((id) => common.has(id));
  return x.join('|') === y.join('|');
}

function diffItems(before, after, scope, unit, add) {
  const where = (it, k) => `${scope} · ${it.label || `第 ${k + 1} ${unit}`}`;
  const old = new Map(before.filter(shownItem).map((it) => [it.id, it]));
  const next = after.filter(shownItem);
  next.forEach((it, k) => {
    const o = old.get(it.id);
    if (!o) add(where(it, k), 'added', '', itemText(it));
    else if (itemText(o) !== itemText(it)) add(where(it, k), 'changed', itemText(o), itemText(it));
  });
  const ids = new Set(next.map((it) => it.id));
  before.forEach((it, k) => { if (shownItem(it) && !ids.has(it.id)) add(where(it, k), 'removed', itemText(it), ''); });
  if (!sameOrder([...old.keys()], next.map((it) => it.id))) add(scope, 'note', '', unit === '行' ? '各行顺序有调整' : '要点顺序有调整');
}

function entryLabel(e) {
  return `${e.org || '未命名'}${e.role ? ` · ${e.role}` : ''}`;
}

function diffEntries(before, after, title, add) {
  const old = new Map(before.map((e) => [e.id, e]));
  after.forEach((e) => {
    const o = old.get(e.id);
    const name = `${title} · ${entryLabel(e)}`;
    if (!o || o.hidden) {
      if (!e.hidden) add(name, 'added', '', [entryLabel(e), dateText(e), ...e.bullets.filter((b) => b.text).map(itemText)].filter(Boolean).join('\n'));
      return;
    }
    if (e.hidden) { add(name, 'removed', entryLabel(o), ''); return; }
    [['org', '名称'], ['role', '岗位'], ['subtitle', '副标题'], ['note', '补充行']].forEach(([k, l]) => {
      if (plain(o[k]) !== plain(e[k])) add(`${name} · ${l}`, 'changed', plain(o[k]), plain(e[k]));
    });
    if (dateText(o) !== dateText(e)) add(`${name} · 时间`, 'changed', dateText(o), dateText(e));
    diffItems(o.bullets, e.bullets, `${title} · ${e.org || '未命名'}`, '条', add);
  });
  const ids = new Set(after.map((e) => e.id));
  before.forEach((o) => { if (!o.hidden && !ids.has(o.id)) add(`${title} · ${entryLabel(o)}`, 'removed', entryLabel(o), ''); });
  const visible = (list) => list.filter((e) => !e.hidden).map((e) => e.id);
  if (!sameOrder(visible(before), visible(after))) add(title, 'note', '', '经历顺序有调整');
}

/**
 * 两份简历的差异（a 旧 → b 新）。备注、隐藏经历内部的改动不算，因为对方看不到。
 * 返回 [{ where, type: 'added'|'removed'|'changed'|'note', before, after }]。
 */
function diffResumes(a, b) {
  const out = [];
  const add = (where, type, before, after) => out.push({ where, type, before: before || '', after: after || '' });
  [['name', '姓名'], ['phone', '电话'], ['email', '邮箱'], ['city', '城市'], ['identity', '求职方向'], ['focus', '技术定位'], ['homepage', '主页']].forEach(([k, l]) => {
    if (a.profile[k] !== b.profile[k]) add(`基本信息 · ${l}`, 'changed', a.profile[k], b.profile[k]);
  });
  if (a.profile.photo !== b.profile.photo) add('基本信息 · 照片', 'note', '', b.profile.photo ? (a.profile.photo ? '照片已更换' : '加上了照片') : '去掉了照片');
  if (layoutText(a.layout) !== layoutText(b.layout)) add('版式', 'note', '', `${layoutText(a.layout)} → ${layoutText(b.layout)}`);
  const oldSec = new Map(a.sections.map((s) => [s.id, s]));
  b.sections.forEach((s) => {
    const o = oldSec.get(s.id);
    if (!o || o.kind !== s.kind) {
      const body = s.kind === 'lines' ? s.lines.map(itemText).join('\n') : visibleEntries(s).map(entryLabel).join('\n');
      if (body) add(`分区「${s.title}」`, 'added', '', body);
      return;
    }
    if (o.title !== s.title) add('分区标题', 'changed', o.title, s.title);
    if (s.kind === 'lines') diffItems(o.lines, s.lines, s.title, '行', add);
    else diffEntries(o.entries, s.entries, s.title, add);
  });
  const ids = new Set(b.sections.map((s) => s.id));
  a.sections.forEach((s) => {
    if (ids.has(s.id)) return;
    const body = s.kind === 'lines' ? s.lines.map(itemText).join('\n') : visibleEntries(s).map(entryLabel).join('\n');
    if (body) add(`分区「${s.title}」`, 'removed', body, '');
  });
  if (!sameOrder(a.sections.map((s) => s.id), b.sections.map((s) => s.id))) add('分区顺序', 'note', '', '分区顺序有调整');
  return out;
}


/* ---------- 投递漏斗与跟进 ---------- */
const FOLLOW_DAYS = 7;   // 投出去一周没动静：该问了
const RESULT_DAYS = 3;   // 面完一轮几天没结果：该问 HR 了

function dayDiff(day, today) {
  // 只算真实存在的日期：2026-02-30 不能被悄悄当成 3 月 2 日（入口 normApp 已清掉，这里再兜一层）
  const a = isDay(day) ? Date.parse(`${day}T00:00:00`) : NaN;
  const b = isDay(today) ? Date.parse(`${today}T00:00:00`) : NaN;
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * 投递漏斗 + 该跟进的。
 * 跟进规则：已投递/笔试超 7 天没进展；面试中超 3 天没结果。已放弃、未通过、Offer 不再提醒。
 */
function appFunnel(apps, today) {
  const now = /^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : localDay(Date.now());
  const by = {};
  Object.keys(APP_STATUS).forEach((k) => { by[k] = 0; });
  apps.forEach((a) => { by[a.status] = (by[a.status] || 0) + 1; });
  // “进过面试”：有一轮日子已经到了（今天及以前），或者记过问题。只约了、还没面的不算
  const happened = (rd) => (rd.date && rd.date <= now) || rd.questions.some((q) => q.text.trim());
  const interviewed = apps.filter((a) => a.rounds.some(happened)).length;
  // 一面 → 二面：第一轮已经面过的里面，有几家约到了下一轮
  const firstDone = apps.filter((a) => a.rounds.length && happened(a.rounds[0]));
  const advanced = firstDone.filter((a) => a.rounds.length >= 2).length;
  const live = apps.filter((a) => a.status !== 'closed' && a.status !== 'rejected');
  const due = [];
  apps.forEach((a) => {
    if (a.status === 'closed' || a.status === 'rejected' || a.status === 'offer') return;
    // 还约着以后的一轮：在等面试，不算“没动静”。按已经面过的最近一轮算（轮次的顺序不一定按日期）
    const dated = a.rounds.map((rd) => rd.date).filter(Boolean);
    if (dated.some((d) => d > now)) return;
    const held = a.rounds.filter(happened).length;
    const last = dated.sort().pop() || '';
    const base = last || a.appliedAt;
    const days = dayDiff(base, now);
    if (days === null || days < 0) return;
    // 最后一轮没填日期：只能按投递日算，文案也按投递说，不说成“面完 N 天”
    const limit = last ? RESULT_DAYS : FOLLOW_DAYS;
    // 问过了（记了 followedAt）：从问的那天再等一轮（投递后 7 天、面完后 5 天），别天天催
    const asked = a.followedAt && a.followedAt >= base ? dayDiff(a.followedAt, now) : null;
    if (asked !== null && asked < (last ? RESULT_DAYS + 2 : FOLLOW_DAYS)) return;
    if (days >= limit) {
      due.push({
        app: a, days, since: base, stage: last ? 'result' : 'applied',
        why: `${last ? `${held || a.rounds.length} 轮面完 ${days} 天没结果` : `投出去 ${days} 天没动静`}${asked !== null ? `，${asked} 天前问过一次` : ''}`,
      });
    }
  });
  due.sort((x, y) => y.days - x.days);

  // 截止日期：只提醒还没走完、且 10 天内（含今天）的
  const closing = [];
  apps.forEach((a) => {
    // 已经进了笔试 / 面试：网申截止和你没关系了
    if (!a.deadline || a.status !== 'applied' || a.rounds.length) return;
    const left = dayDiff(now, a.deadline); // deadline - today
    if (left === null || left > 10 || left < 0) return;
    closing.push({ app: a, days: left });
  });
  closing.sort((x, y) => x.days - y.days);

  return {
    total: apps.length, by, interviewed, live: live.length, due, closing, firstDone: firstDone.length, advanced,
    interviewRate: apps.length ? interviewed / apps.length : 0,
  };
}

/* ---------- 复盘 → 待改清单 ---------- */
/** 一段文字里提到的词典技术名。 */
const techNamesMemo = memoByText((text) => {
  const t = caseFix(plain(text)).toLowerCase();
  const names = TECH_TERMS.filter(([n, a]) => termKeys(n, a).some((k) => hasTerm(t, k))).map(([n]) => n);
  return names.includes('Spring Boot') || names.includes('Spring Cloud') ? names.filter((n) => n !== 'Spring') : names;
});
function techNamesIn(text) { return techNamesMemo(text).slice(); } // 返回副本：调用方改了也不污染缓存

/**
 * 没挂到要点、答得不好的题，按题型给下一步：
 * 算法题隔天重写；场景题搭框架；行为题回故事库；八股题——JD / 简历写了同类的讲异同，简历写了的讲原理并落到经历，没写的写答法要点。
 * 认不出题型、也没提到技术的返回 null（沿用“简历里没有支撑”）。mine：简历里写到的技术名。
 */
function questionAdvice(text, mine) {
  const kind = questionKind(text);
  if (kind === 'algo') return { kind, where: '算法题', why: '记下题号和卡在哪一步，隔 1 天、3 天、7 天各重写一遍；写不出来先看思路，再合上自己写' };
  if (kind === 'scene') return { kind, where: '场景题', why: '按「量级估算 → 核心难点 → 方案 → 兜底与降级 → 怎么验证」搭一遍，写进这题的笔记，能接上自己做过的就接上' };
  if (kind === 'behavior') return { kind, where: '行为题', why: '回「面试准备」的行为面故事库，用 STAR 补一版，讲清你本人的动作和结果' };
  if (kind === 'hr') return { kind, where: 'HR 题', why: '想好一句话口径写进这题的笔记：期望薪资给区间并说依据，到岗时间、每周天数和实习时长说确定的，手上其他进度如实说' };
  const techs = techNamesIn(text);
  const missing = techs.filter((n) => !mine.has(n));
  const sim = missing.map((n) => {
    const fam = TERM_FAMILIES.find((f) => f.includes(n));
    const y = fam && fam.find((m) => m !== n && mine.has(m));
    return y ? [n, y] : null;
  }).find(Boolean);
  if (sim) return { kind: 'basic', where: `八股 · ${sim[0]}`, why: `你写的是同类的 ${sim[1]}：讲清 ${sim[0]} 和 ${sim[1]} 的异同、各自适合什么场景，再落到你用 ${sim[1]} 的那段经历` };
  const own = techs.filter((n) => mine.has(n));
  if (own.length) return { kind: 'basic', where: `八股 · ${own[0]}`, why: `简历写了 ${own[0]}，原理一定会被顺着问：在这题的笔记里写一段「应该：」开头的答法要点，最后落到你用 ${own[0]} 的地方` };
  if (techs.length || kind === 'basic') return { kind: 'basic', where: techs.length ? `八股 · ${techs[0]}` : '八股', why: '在这题的笔记里写一段「应该：」开头的答法要点（面完速记里“应该：…”会记到这题下面），下次照着出声练' };
  return null;
}

/**
 * 这几次面试暴露出来、值得回头改简历或补准备的：
 * ① 当时自评 ≤3 的问答题（挂在某条要点上的，去补口径；没挂的，按题型给下一步）
 * ② 被问过、平均自评 ≤3、但还没写口径的要点
 * 同一目标只出一条，原因合并。问题标了「已处理」的不再出现。
 * 已经未通过 / 放弃的那家的散题标 closed（界面默认折叠，今天先做不数它们）。
 */
function reworkItems(resume, apps) {
  const idx = bulletIndex(resume);
  const byId = new Map(idx.map((b) => [b.id, b]));
  const mine = new Set(resumeTechNames(resume));
  const ended = appEnded; // 未通过 / 放弃 / 拿了 Offer：那家的题不再算“待改”
  // 标了「已处理」的问题不再计入统计，否则要点那条会一直留着
  const open = apps.map((a) => Object.assign({}, a, { rounds: a.rounds.map((rd) => Object.assign({}, rd, { questions: rd.questions.filter((q) => !q.fixed) })) }));
  const stats = questionStats(open);
  const map = new Map();
  const push = (item) => {
    const cur = map.get(item.key);
    if (!cur) { map.set(item.key, item); return; }
    if (cur.why !== item.why) cur.why += `；${item.why}`;
    cur.count += 1;
    cur.fix = cur.fix.concat(item.fix || []);
    cur.apps = [...new Set(cur.apps.concat(item.apps))];
    cur.closed = cur.closed && item.closed; // 还在走流程的那家也问过：不折叠
    cur.occ = (cur.occ || []).concat(item.occ || []);
    if (cur.key.startsWith('t:') && !cur.text.includes(item.text)) cur.text += ` / ${item.text}`;
  };
  apps.forEach((app) => app.rounds.forEach((round) => round.questions.forEach((q) => {
    if (q.fixed || !q.text.trim() || !q.score || q.score > 3) return;
    const b = q.bulletId ? byId.get(q.bulletId) : null;
    // 挂过要点、但那条在这份简历里看不到了（隐藏 / 删掉 / 换了一份）：不能说成“简历里没有支撑”
    const gone = q.bulletId && !b;
    const adv = !b && !gone ? questionAdvice(q.text, mine) : null;
    // 同一个技术点的八股，一面、二面（或两家）都没答好：合成一条，说清“又没答好”——这是最该补的
    const techs = adv && adv.kind === 'basic' ? techNamesIn(q.text) : [];
    const tech = techs.find((n) => !GENERIC_TECH.has(n)) || '';
    push({
      key: b ? `b:${b.id}` : tech ? `t:${tech}` : `q:${q.id}`,
      occ: [{ company: app.company || '某公司', round: round.name, score: q.score }],
      source: b ? 'bullet' : 'question',
      kind: b || gone ? 'project' : adv ? adv.kind : 'other',
      where: b ? `${b.org} · ${b.label || '要点'}` : gone ? '挂的要点在这份简历里看不到了' : adv ? adv.where : '简历里没有对应要点',
      text: b ? plain(b.text) : q.text,
      path: b ? `${b.base}.memo` : '',
      why: b ? (b.memo.trim() ? '当时自评低，再练一遍' : '当时自评低，这条还没写口径')
        : gone ? '当时自评低；它挂的那条要点在这份简历里被隐藏或改掉了，确认要不要恢复，或者准备好口头怎么讲'
        : adv ? adv.why : '这个问题简历里没有支撑，要么补一条经历，要么准备好怎么说',
      bullet: b || null, appId: app.id, company: app.company, apps: [app.id], closed: ended(app), count: 1, fix: [{ appId: app.id, qid: q.id }],
      hasMemo: !!(b && b.memo.trim()),
    });
  })));
  idx.forEach((b) => {
    const st = stats[b.id];
    if (!st || b.memo.trim()) return;
    if (st.avg && st.avg > 3) return;
    const from = [...new Set(st.items.map((x) => x.app.id))];
    push({
      key: `b:${b.id}`, source: 'bullet', kind: 'project', where: `${b.org} · ${b.label || '要点'}`, text: plain(b.text),
      path: `${b.base}.memo`, why: `被问 ${st.asked} 次${st.avg ? `，平均自评 ${st.avg.toFixed(1)}` : ''}，还没写口径`,
      bullet: b, apps: from, closed: st.items.every((x) => ended(x.app)), count: 1, fix: [],
    });
  });
  const out = [...map.values()];
  out.forEach((it) => {
    if (!it.key.startsWith('t:') || !it.occ || it.occ.length < 2) return;
    it.repeat = it.occ.length;
    it.why = `${it.occ.length} 次没答好（${it.occ.map((o) => `${o.company}${o.round} ${o.score}/5`).join('、')}）：${it.why}`;
  });
  // 反复答不好的排最前
  return out.sort((x, y) => (y.repeat || 0) - (x.repeat || 0));
}

/* ---------- 全文搜索 ---------- */
const SEARCH_FIELDS = [
  ['name', '姓名'], ['phone', '电话'], ['email', '邮箱'], ['city', '城市'], ['identity', '身份'], ['focus', '技术定位'], ['homepage', '主页'],
];
/**
 * 在简历里找一段文字（不区分大小写）。返回 [{ path, where, kind, snippet }]。
 * kind: profile / entry / bullet / line / memo —— 备注也算，面试前找“我哪里写过 epoch”很有用。
 */
function searchResume(resume, query) {
  const q = str(query).trim().toLowerCase();
  if (q.length < 1) return [];
  const hits = [];
  const add = (raw, path, where, kind) => {
    const text = plain(raw);
    const at = text.toLowerCase().indexOf(q);
    if (at < 0) return;
    const from = Math.max(0, at - 16);
    const to = Math.min(text.length, at + q.length + 26);
    hits.push({ path, where, kind, snippet: `${from ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}` });
  };
  SEARCH_FIELDS.forEach(([k, label]) => add(resume.profile[k], `profile.${k}`, label, 'profile'));
  resume.sections.forEach((sec, si) => {
    const sp = `sections.${si}`;
    add(sec.title, `${sp}.title`, '分区标题', 'section');
    if (sec.kind === 'lines') {
      sec.lines.forEach((l, li) => add(`${l.label}${l.label ? '：' : ''}${l.text}`, `${sp}.lines.${li}.text`, `${sec.title} · ${l.label || '一行'}`, 'line'));
      return;
    }
    sec.entries.forEach((e, ei) => {
      const ep = `${sp}.entries.${ei}`;
      add(`${e.org}${e.role ? ` · ${e.role}` : ''}`, `${ep}.org`, `${sec.title} · ${e.org || '经历'}`, 'entry');
      add(e.subtitle, `${ep}.subtitle`, `${e.org || '经历'} · 副标题`, 'entry');
      add(e.note, `${ep}.note`, `${e.org || '经历'} · 说明`, 'entry');
      e.bullets.forEach((b, bi) => {
        add(`${b.label}${b.label ? '：' : ''}${b.text}`, `${ep}.bullets.${bi}.text`, `${e.org || '经历'} · ${b.label || `第 ${bi + 1} 条`}`, 'bullet');
        add(b.memo, `${ep}.bullets.${bi}.memo`, `${e.org || '经历'} · ${b.label || `第 ${bi + 1} 条`}`, 'memo');
      });
    });
  });
  return hits.slice(0, 50);
}

/* ---------- 要点备注的四个问题 ---------- */
/**
 * 面试官追问基本就四类：这事有证据吗、数字怎么来的、哪部分是你做的、为什么不那样做。
 * 备注按这四段写，写的人知道自己缺什么，看的人（未来的你）也能直接拿去讲。
 * 识别同时兼容模板（【证据】）和随手写（证据：），不改变备注就是一段文本这件事。
 */
// [key, 显示名, 可识别的抬头写法, 模板里的提示语]
const MEMO_PARTS = [
  ['evidence', '证据', ['证据'], '代码提交、运行日志、评测报告或文件在哪'],
  ['number', '口径', ['口径'], '数字是怎么算的：样本、工具、条件'],
  ['boundary', '边界', ['边界'], '哪些不是你做的、没验证到什么程度'],
  ['tradeoff', '取舍', ['取舍'], '为什么选这个方案，放弃了什么'],
];

/**
 * 按抬头把文字切成段。抬头写法：行首的【证据】或“证据：”（句子中间出现不算）。
 * present：出现过这个抬头；filled：抬头后面有真实内容（不是空的、也不是原样的提示语）。
 * body：去掉“只有抬头 / 只有提示语”的段落后的正文——统计都用它，
 * 免得点一下「补模板」就被当成已经准备好了。
 */
// 每条备注的每一行都要拿十几个小标题去试：正则编一次存起来（以前每行每个别名都 new 一个）
const PART_RE_CACHE = new Map();
const partRe = (al) => {
  let re = PART_RE_CACHE.get(al);
  if (!re) { re = new RegExp(`^\\s*(?:【${al}】|${al}\\s*[:：])\\s*(.*)$`); PART_RE_CACHE.set(al, re); }
  return re;
};
function splitParts(text, defs) {
  const segs = [{ key: null, lines: [], content: [] }];
  str(text).split('\n').forEach((line) => {
    let hit = null;
    defs.some(([key, , aliases]) => aliases.some((al) => {
      const m = line.match(partRe(al));
      if (m) hit = { key, rest: m[1] };
      return !!m;
    }));
    if (hit) segs.push({ key: hit.key, lines: [line], content: [hit.rest] });
    else { const cur = segs[segs.length - 1]; cur.lines.push(line); cur.content.push(line); }
  });
  const hints = new Map(defs.map(([key, , , hint]) => [key, hint]));
  const present = {};
  const filled = {};
  const keep = [];
  segs.forEach((sg) => {
    if (!sg.key) { keep.push(...sg.lines); return; }
    present[sg.key] = true;
    const body = sg.content.join('\n').trim();
    if (body && body !== hints.get(sg.key)) { filled[sg.key] = true; keep.push(...sg.lines); }
  });
  return { present, filled, body: keep.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

function memoParts(memo) {
  const sp = splitParts(memo, MEMO_PARTS);
  const out = {};
  let filled = 0;
  let missing = 0;
  MEMO_PARTS.forEach(([key]) => {
    out[key] = !!sp.filled[key];
    if (out[key]) filled += 1;
    if (!sp.present[key]) missing += 1;
  });
  out.filled = filled;
  out.missing = missing; // 连抬头都没有的段数：「补模板」只补这些
  out.empty = !sp.body;
  return out;
}

/** 备注里真正写了的内容（去掉没填的模板段）。 */
function memoText(memo) {
  return splitParts(memo, MEMO_PARTS).body;
}

/** 缺哪几段的抬头就补哪几段（已有的段落不动，哪怕还没填）。 */
function memoTemplate(memo) {
  const sp = splitParts(memo, MEMO_PARTS);
  const add = MEMO_PARTS.filter(([key]) => !sp.present[key]).map(([, label, , hint]) => `【${label}】${hint}`);
  return [str(memo).trim(), ...add].filter(Boolean).join('\n');
}

/** 整份简历的备注覆盖情况：有多少条写了、多少条四段齐全。 */
function prepCoverage(resume) {
  const bullets = bulletIndex(resume);
  let written = 0;
  let full = 0;
  let numbers = 0;
  bullets.forEach((b) => {
    const p = memoParts(b.memo);
    if (!p.empty) written += 1;
    if (p.filled === MEMO_PARTS.length) full += 1;
    if (p.number) numbers += 1;
  });
  return { total: bullets.length, written, full, numbers };
}

/* ---------- 行为面故事（STAR） ---------- */
const STAR_PARTS = [
  ['s', '情境', ['情境', '背景'], '一句话：什么时候、在哪、什么背景'],
  ['t', '任务', ['任务'], '你要解决什么、目标或约束是什么'],
  ['a', '行动', ['行动'], '你本人做了什么（讲细，这是重点）'],
  ['r', '结果', ['结果'], '结果怎样，最好有数字；学到了什么'],
];
const STORY_SECONDS = [45, 120]; // 行为题一题讲 1–2 分钟，太短像敷衍，太长会被打断

function starParts(text) {
  const sp = splitParts(text, STAR_PARTS);
  const out = { filled: 0 };
  STAR_PARTS.forEach(([k]) => { out[k] = !!sp.filled[k]; if (out[k]) out.filled += 1; });
  return out;
}

/** 补上还缺的 STAR 抬头，已有的段落不动。 */
function starTemplate(text) {
  const sp = splitParts(text, STAR_PARTS);
  const add = STAR_PARTS.filter(([k]) => !sp.present[k]).map(([, label, , hint]) => `【${label}】${hint}`);
  return [str(text).trim(), ...add].filter(Boolean).join('\n');
}

/** 可以拿来讲故事的经历：所有分区里的条目（含教育、学生工作），隐藏的也算。 */
function storyEntries(resume) {
  const out = [];
  resume.sections.forEach((sec) => {
    if (sec.kind !== 'entries') return;
    sec.entries.forEach((e) => out.push({ id: e.id, org: e.org || '未命名经历', section: sec.title }));
  });
  return out;
}

/** stories：共用故事库（lib.stories）；不传时退回简历自带的那份（冻结的投递版、旧数据）。 */
function storyItems(resume, shared) {
  const stories = shared || (resume.prep && resume.prep.stories) || {};
  const names = new Map(storyEntries(resume).map((e) => [e.id, e.org]));
  return BEHAVIOR_QS.map(([key, short, q]) => {
    const st = stories[key] || { entryId: '', text: '' };
    const raw = str(st.text);
    const text = splitParts(raw, STAR_PARTS).body; // 没填的模板行不算
    return {
      key, short, q, entryId: st.entryId,
      org: st.entryId === '__other' ? '简历外的经历' : (names.get(st.entryId) || str(st.org)),
      elsewhere: !!st.entryId && st.entryId !== '__other' && !names.has(st.entryId), // 经历在另一份简历里
      raw, text, written: !!text, parts: starParts(raw),
      seconds: text ? speechStats(text).seconds : 0,
    };
  });
}

/**
 * 故事库总览：写了几题、用到几段经历、有没有“全靠一段经历撑”的情况、哪几题没讲结果。
 * “为什么是这个方向”“自己的短板”本来就不需要挂经历，不算进重复统计。
 */
function storyStats(resume, shared) {
  const items = storyItems(resume, shared);
  const written = items.filter((i) => i.written);
  const uses = new Map();
  written.forEach((i) => {
    if (!i.entryId || i.entryId === '__other' || i.key === 'why' || i.key === 'weakness') return;
    uses.set(i.entryId, (uses.get(i.entryId) || 0) + 1);
  });
  const overused = [...uses.entries()].filter(([, n]) => n >= 4).map(([id, n]) => ({ id, n, org: (items.find((i) => i.entryId === id) || {}).org || '' }));
  return {
    total: items.length,
    written: written.length,
    entries: uses.size,
    overused,
    noResult: written.filter((i) => !i.parts.r && i.key !== 'why' && i.key !== 'weakness').map((i) => i.short),
    tooLong: written.filter((i) => i.seconds > STORY_SECONDS[1]).map((i) => i.short),
    items,
  };
}

/* ---------- 今天先做什么 ---------- */
/**
 * 把散在各处的提醒排成一张短清单（最多 4 条），按“错过就没了”的程度排序：
 * 近期面试 > 两天内截止 > 该跟进 > 复盘待改 > 数字没口径 > 很久没备份 > 10 天内截止。
 * 简历本身的格式问题不在这里——它们就列在清单下面的体检里。
 * 返回 [{ key, level: 'red'|'amber'|'blue', text, sub, act: { kind, ... }, score }]。
 */
function nextActions(opts) {
  const { resume, apps, today: t0, lastBackupAt, now, stories: shared } = opts;
  const today = /^\d{4}-\d{2}-\d{2}$/.test(t0 || '') ? t0 : localDay(Date.now());
  const out = [];
  // 每家投递用的那份简历（按公司各复制一份时，准备要落在那一份上）；找不到就用当前这份
  const docs = opts.docs || [];
  const docOf = (a) => docs.find((d) => d.id === a.docId) || null;
  // 备注按要点 id 在所有副本里找：同一条经历在后端版写了口径，Agent 版也算写了
  const memoById = new Map();
  [resume, ...docs.map((d) => d.resume)].forEach((r) => bulletIndex(r).forEach((b) => { if (b.memo.trim() && !memoById.has(b.id)) memoById.set(b.id, b.memo); }));
  const hasMemo = (b) => !!b.memo.trim() || memoById.has(b.id);
  const stories = storyStats(resume, shared);
  const finished = (a) => a.status === 'closed' || a.status === 'rejected' || a.status === 'offer';
  const when = (d) => (d === 0 ? '今天' : d === 1 ? '明天' : `${d} 天后`);
  const nowDate = new Date(now || Date.now());
  const nowMin = localDay(nowDate.getTime()) === today ? nowDate.getHours() * 60 + nowDate.getMinutes() : -1;
  const minOf = (t) => (isTime(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);

  // 1. 约好的面试：日期在今天及以后、还没记问题（记了说明已经面完）
  //    面过了（日期在 1–3 天前）却一题没记：趁还记得赶紧记下来
  apps.forEach((a) => {
    if (finished(a)) return;
    a.rounds.forEach((rd) => {
      if (rd.questions.some((q) => q.text.trim())) return;
      const d = dayDiff(today, rd.date);
      if (d !== null && d < 0 && d >= -3) {
        out.push({
          key: `note:${a.id}:${rd.id}`, level: 'amber', score: 70 + d * 3,
          text: `${a.company || '未填公司'} ${rd.name} 还没记问题`,
          sub: `${-d === 1 ? '昨天' : `${-d} 天前`}面的，越晚越记不清；整段粘贴就行`,
          act: { kind: 'note', appId: a.id, roundId: rd.id },
        });
        return;
      }
      if (d === null || d < 0 || d > 7) return;
      // 今天这一场开始已经过了 1 小时还没记：多半面完了，趁热记下来比“准备”更要紧
      if (d === 0 && minOf(rd.time) !== null && nowMin >= minOf(rd.time) + 60) {
        out.push({
          key: `note:${a.id}:${rd.id}`, level: 'amber', score: 96, // 比任何准备提醒都靠前：过了今天就记不全了
          text: `${a.company || '未填公司'} ${rd.name} 面完了吗？`,
          sub: `${rd.time} 开始的，趁还记得把问题记下来；整段粘贴就行`,
          act: { kind: 'note', appId: a.id, roundId: rd.id },
        });
        return;
      }
      const type = roundType(rd.name);
      const gaps = [];
      const doc = docOf(a);
      const own = doc ? doc.resume : resume;
      if (!own.prep.intro1.trim()) gaps.push(doc && doc.id !== opts.activeId ? `「${doc.name}」那份的自我介绍还没写` : '自我介绍还没写');
      else {
        // 开场白里说了简历上已标问题的写法、或备注里写着别这么说的：面试官第一句就可能顺着问
        const sa = speechAudit(own.prep.intro1, own);
        const bad = sa.risky.length + sa.redlines.length;
        if (bad) gaps.push(`自我介绍里有 ${bad} 处和备注口径对不上（如「${(sa.risky[0] || {}).what || sa.redlines[0].phrase}」）`);
      }
      if (stories.written < 3) gaps.push(`行为面只备了 ${stories.written} 题`);
      // HR 面 / 主管面准备的不是八股：口径和故事
      if (type === 'hr') gaps.push('想好期望薪资区间、到岗时间、每周天数和实习时长、手上其他进度');
      if (type === 'manager' && !gaps.some((g) => /行为面/.test(g))) gaps.push('主管面看全局、取舍和协作：过一遍故事库');
      const lowPrev = a.rounds.filter((x) => x !== rd).reduce((n, x) => n + x.questions.filter((q) => q.text.trim() && q.score && q.score <= 3 && !q.fixed).length, 0);
      if (lowPrev && type === 'tech') gaps.push(`上一轮有 ${lowPrev} 题没答好，这一轮多半追问`);
      out.push({
        key: `iv:${a.id}:${rd.id}`, level: d <= 1 ? 'red' : 'amber', score: 100 - d * 5,
        text: `${when(d)}${rd.time ? ` ${rd.time}` : ''} ${a.company || '未填公司'} ${rd.name}`,
        sub: gaps.length ? `${gaps.join('，')}；先打开面试速览过一遍` : '打开面试速览，把追问和反问过一遍',
        act: { kind: 'brief', appId: a.id },
      });
    });
  });

  // 2. 截止日期
  const f = appFunnel(apps, today);
  f.closing.forEach((c) => {
    const urgent = c.days <= 2;
    out.push({
      key: `dl:${c.app.id}`, level: urgent ? 'red' : 'blue', score: urgent ? 90 - c.days : 20 - c.days,
      text: `${c.app.company || '未填公司'} ${c.days <= 0 ? '今天截止' : `${c.days} 天后截止`}`,
      sub: c.app.status === 'applied' ? '还没走完流程，确认材料都交齐了' : '确认这一步的材料和时间',
      act: { kind: 'app', appId: c.app.id },
    });
  });

  // 3. 该跟进的（合成一条）
  if (f.due.length) {
    out.push({
      key: 'follow', level: 'amber', score: 60,
      text: `${f.due.length} 家该跟进了`,
      sub: f.due.slice(0, 3).map((d) => `${d.app.company || '未填公司'}（${d.why}）`).join('、'),
      act: { kind: 'tab', tab: 'apps' },
    });
  }

  // 3 天内有面试：复盘和口径只数和那家相关的，文案点名那一场（“明天字节二面相关 3 处”），按那家 JD 排先后
  // HR 面不需要按 JD 补技术口径：只有技术面 / 主管面才把复盘和口径收窄到那一家
  const soon = upcomingRounds(apps, today, 3).find((u) => roundType(u.round.name) !== 'hr') || null;
  const soonDoc = soon ? docOf(soon.app) : null;
  const soonRes = soonDoc ? soonDoc.resume : resume;
  const focus = soon ? jdFocus(soonRes, soon.app.jd) : [];
  const soonName = soon ? `${aheadLabel(soon.days)}${soon.app.company || '那家'}${soon.round.name}` : '';

  // 4. 复盘待改（合成一条）。已经未通过 / 放弃的那家的散题不数（「面试准备」里折叠着）
  const rw = reworkItems(resume, apps).filter((r) => !r.closed);
  const rel = soon ? rw.filter((r) => r.apps.includes(soon.app.id) || (r.bullet && focus.length && jdHits(r.bullet, focus).length)) : [];
  if (rel.length) {
    out.push({
      key: 'rework', level: 'amber', score: 62,
      text: `${soonName}相关 ${rel.length} 处复盘待改`,
      sub: rel.slice(0, 2).map((r) => r.where).join('、'),
      act: { kind: 'tab', tab: 'prep' },
    });
  } else if (rw.length) {
    out.push({
      key: 'rework', level: 'amber', score: 55,
      text: `${rw.length} 处复盘待改`,
      sub: rw.slice(0, 2).map((r) => r.where).join('、'),
      act: { kind: 'tab', tab: 'prep' },
    });
  }

  // 5. 带数字却没写口径
  // 与「面试准备」汇总里的“数字缺口径”同一口径：有数字、备注还是空的（别的副本里同一条写了也算写了）
  // 快面试了：数那家投递用的那份，JD 要的技术写在里面的排前面
  const base = bulletIndex(soonRes).filter((b) => hasFigure(b.text) && !hasMemo(b));
  const bare = focus.length ? base.map((b, k) => ({ b, k, n: jdHits(b, focus).length })).sort((x, y) => y.n - x.n || x.k - y.k).map((x) => x.b) : base;
  if (bare.length) {
    const first = bare[0];
    const hit = focus.length ? jdHits(first, focus) : [];
    const other = soonDoc && soonDoc.id !== opts.activeId;
    out.push({
      key: 'number', level: 'blue', score: soon ? 45 : 30,
      text: soon ? `${soonName}：${bare.length} 条带数字的要点没写口径` : `${bare.length} 条带数字的要点没写口径`,
      sub: `从「${first.org} · ${first.label || '要点'}」开始${hit.length ? `（JD 要 ${hit.slice(0, 2).join('、')}）` : ''}：数字怎么算的、样本多大${other ? `；在「${soonDoc.name}」那份里` : ''}`,
      act: { kind: 'loc', path: `${first.base}.memo`, docId: other ? soonDoc.id : '' },
    });
  }

  // 6. 到了复习时间的卡：上次答得差、或隔了几天该温习的（3 天内有面试时更要紧）
  const pr = opts.practice || {};
  if (Object.keys(pr).length) {
    const plan = topicPlan(soonRes, soon ? soon.app.jd : '', pr, apps);
    const deck = buildDeck(soonRes, apps, pr, shared, topicCards(plan, 8, 1, undefined, now).concat(deckDrills(opts.drills, pr, now)), focus, now, soon ? soon.app.id : '');
    const due = deck.filter((c) => c.risk.reasons.some((x) => /^该复习了/.test(x)));
    if (due.length) {
      out.push({
        key: 'review', level: soon ? 'amber' : 'blue', score: soon ? 50 : 24,
        text: `${due.length} 张卡到复习时间了`,
        sub: `上次答得不好、或隔了几天该温习的；练一轮约 ${Math.max(5, Math.min(30, due.length * 2))} 分钟${soon ? `，${soonName}前过一遍` : ''}`,
        act: { kind: 'cmd', cmd: 'practice' },
      });
    }
  }

  // 6b. 复习题（定时复习里的模拟题）还有没练过的：读过不等于会说，出声答一遍才知道卡在哪
  const dst = drillStats(opts.drills, pr, now);
  // 3 天内有面试、复习题里有和那家 JD 沾边的：提醒练“面试前一组”（按 JD 挑的 9 道），比泛泛的“还有几道没练”更要紧
  const jdSet = soon && soon.app.jd.trim() ? drillsForJd(opts.drills, pr, focus, now).filter((c) => c.risk.reasons.some((x) => /^JD 要/.test(x))) : [];
  if (jdSet.length >= 3) {
    out.push({
      key: 'drills', level: 'amber', score: 47,
      text: `${soonName}前：复习题里有 ${jdSet.length} 道和这家 JD 相关`,
      sub: `按 JD 挑一组（Agent / 大模型 / 后端 / 项目深挖 / 面试真题，有题的方向各至少一道），出声答一遍，先给 30 秒结论`,
      act: { kind: 'cmd', cmd: 'practiceDrillsJd' },
    });
  } else if (dst.fresh >= 3) {
    out.push({
      key: 'drills', level: soon ? 'amber' : 'blue', score: soon ? 45 : 22,
      text: `复习题还有 ${dst.fresh} 道没练过`,
      sub: `定时复习里的模拟面试题和问答速记：先出声答，再看 30 秒讲法，打分后按间隔复习再见${soon ? `；${soonName}前先练一轮` : ''}`,
      act: { kind: 'cmd', cmd: 'practiceDrills' },
    });
  }

  // 7. 备份：有投递记录、或写过备注的人，丢了才心疼
  const days = lastBackupAt ? Math.floor(((now || Date.now()) - lastBackupAt) / 86400000) : null;
  const worth = apps.length > 0 || memoById.size > 0;
  if (worth && (days === null || days >= 7)) {
    out.push({
      key: 'backup', level: 'blue', score: 25,
      text: days === null ? '还没下载过备份' : `${days} 天没备份了`,
      sub: '数据只在这个浏览器里，清缓存或换电脑就没了',
      act: { kind: 'cmd', cmd: 'backup' },
    });
  }

  return out.sort((x, y) => y.score - x.score).slice(0, 4);
}

/* ---------- 接下来的面试 ---------- */
const WEEKDAYS = '日一二三四五六';
/** 'YYYY-MM-DD' → '周五'；坏日期返回空串。 */
function weekdayOf(day) {
  return isDay(day) ? `周${WEEKDAYS[new Date(Date.parse(`${day}T00:00:00`)).getDay()]}` : '';
}
/** 距今天数 → 今天 / 明天 / 后天 / N 天后。 */
const aheadLabel = (d) => (d === 0 ? '今天' : d === 1 ? '明天' : d === 2 ? '后天' : `${d} 天后`);

/**
 * 约好、还没面的轮次：日期在今天到 horizon 天内，这一轮还没记问题（记了就当面完了），
 * 这家也还没走完（未通过 / 已放弃 / Offer 不算）。按日期排，同一天按公司名。
 * 返回 [{ app, round, days }]。「投递」顶部的日程和面试速览的“下一轮”都用它，口径一致。
 */
function upcomingRounds(apps, today, horizon = 14) {
  const now = isDay(today) ? today : localDay(Date.now());
  const out = [];
  apps.forEach((a) => {
    if (a.status === 'closed' || a.status === 'rejected' || a.status === 'offer') return;
    a.rounds.forEach((rd) => {
      if (rd.questions.some((q) => q.text.trim())) return;
      const d = dayDiff(now, rd.date);
      if (d === null || d < 0 || d > horizon) return;
      out.push({ app: a, round: rd, days: d });
    });
  });
  // 同一天按几点排（没填时间的排在当天最后），再按公司名
  const t = (u) => u.round.time || '99:99';
  return out.sort((x, y) => x.days - y.days || t(x).localeCompare(t(y)) || zhCmp(x.app.company || '', y.app.company || ''));
}

/* ---------- 导出到日历（.ics）：工作台不联网、不能提醒，交给手机 / 电脑的日历 ---------- */
const icsText = (t) => str(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** RFC 5545 要求每行不超过 75 个字节：按 UTF-8 字节折行，续行以空格开头。 */
function icsFold(line) {
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const c = ch.codePointAt(0);
    const b = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4; // UTF-8 字节数
    if (bytes + b > 73) { out.push(cur); cur = ' '; bytes = 1; }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}
/**
 * 把约好的面试导出成日历文件：填了时间的是 1 小时的日程、提前 30 分钟提醒；
 * 没填时间的是全天日程、前一天 9 点提醒。时间按本地时间（不带时区，日历按手机所在地解释）。
 */
function roundsIcs(items, stamp) {
  const ts = new Date(stamp || Date.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ymd = (d) => d.replace(/-/g, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//resume-studio//interviews//ZH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  items.forEach(({ app, round }) => {
    if (!isDay(round.date)) return;
    lines.push('BEGIN:VEVENT', `UID:${round.id}@resume-studio`, `DTSTAMP:${ts}`);
    if (isTime(round.time)) {
      const start = new Date(`${round.date}T${round.time}:00`);
      const end = new Date(start.getTime() + 3600000);
      const fmt = (d) => `${localDay(d.getTime()).replace(/-/g, '')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
      lines.push(`DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`);
    } else {
      const next = localDay(Date.parse(`${round.date}T12:00:00`) + 86400000);
      lines.push(`DTSTART;VALUE=DATE:${ymd(round.date)}`, `DTEND;VALUE=DATE:${ymd(next)}`);
    }
    lines.push(icsFold(`SUMMARY:${icsText(`${app.company || '面试'} ${round.name}`)}`));
    if (round.place) lines.push(icsFold(`LOCATION:${icsText(round.place)}`));
    lines.push(icsFold(`DESCRIPTION:${icsText([app.role && `岗位：${app.role}`, round.place && `地点 / 会议：${round.place}`, '面试前打开简历工作台，看这家的面试速览'].filter(Boolean).join('\n'))}`));
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', icsFold(`DESCRIPTION:${icsText(`${app.company || ''} ${round.name}`)}`), `TRIGGER:${isTime(round.time) ? '-PT30M' : '-PT15H'}`, 'END:VALARM', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/* ---------- 面完速记：一段随手记 → 一轮结构化问题 ---------- */
/*
 * 面完那十分钟记性最好，但那时候没心情一格一格填表。所以允许整段粘贴：
 *   一面 11.20 技术面
 *   1. 租约 epoch 怎么防旧 Worker 覆盖？ 2分
 *   - 答：讲了行锁，没讲 claim token
 *   2、HashMap 扩容为什么是 2 的幂 4
 *   整体：项目问得很细，八股一般
 * 规则（都是“像就认，不像就当原文”）：
 *   - 首行若像轮次（一面/二面/HR 面/终面…）就当轮次名；里面的日期当面试日期
 *   - 带编号或项目符号的行 = 一个问题；行末的「2分 / 2/5 / ★★ / (3)」= 当场自评
 *   - 以「答 / 我答 / 回答 / 复盘 / 应该」开头的行 = 上一题的笔记
 *   - 以「整体 / 感受 / 总结 / 反问」开头的行，或问题之后的散段 = 本轮小结
 *   - 没有任何编号时，每个非空行都当一个问题（最常见的手机速记写法）
 */
// 轮次：常见写法 + 自定义的“××面”（业务面、Leader 面），后者要紧跟空白 / 日期 / 标点，免得把“全面介绍…”当轮次
// 常见轮次（后面可带“试”：技术面试 = 技术面）；“1面”“第二轮”统一成一面、二面
const ROUND_CORE = '(?:[一二三四五1-5]面|终面|加面|交叉面|HR\\s*面|主管面|总监面|技术面|业务面|群面|笔试|第[一二三四五1-5]轮)';
// 轮次词后面要是空白 / 日期 / 标点 / 行尾：“笔试题回顾”“全面介绍…”“页面白屏”都不是轮次
const ROUND_BOUND = '(?=[\\s\\d.,，:：·|｜()（）-]|今天|昨天|明天|前天|$)';
const ROUND_CORE_RE = new RegExp(`(${ROUND_CORE})(试)?${ROUND_BOUND}`, 'i');
// 自定义的“××面”（业务面、Leader 面）：只有一并写了日期、或者整行就是它，才当轮次
const ROUND_CUSTOM_RE = new RegExp(`^\\s*([\\u4e00-\\u9fa5]{1,3}面|[A-Za-z]{2,12}\\s?面)(试)?${ROUND_BOUND}`, 'i');
const CN_ORD = { 1: '一', 2: '二', 3: '三', 4: '四', 5: '五' };
/** 轮次名统一写法：1面 → 一面、第二轮 → 二面、hr面 → HR 面。 */
function normRoundName(raw) {
  const n = str(raw).replace(/\s+/g, ' ').trim();
  let m = n.match(/^第([一二三四五1-5])轮$/);
  if (m) return `${CN_ORD[m[1]] || m[1]}面`;
  m = n.match(/^([1-5])面$/);
  if (m) return `${CN_ORD[m[1]]}面`;
  return /^hr\s*面$/i.test(n) ? 'HR 面' : n;
}
/** 比较两个轮次名是不是同一轮：去掉括号里的补充（“二面（总监）”就是二面）、统一写法。 */
const roundKey = (n) => normRoundName(str(n).replace(/[（(].*$/, '')).replace(/\s+/g, '').toLowerCase();
/** 轮次类型：HR 面 / 主管面（总监、leader、交叉面、终面）/ 技术面。准备的东西完全不同。 */
function roundType(name) {
  const t = str(name);
  if (/hr|人事|人力|薪资|谈薪|offer/i.test(t)) return 'hr';
  if (/主管|总监|leader|经理|交叉|终面|boss|老板|部门负责人|vp|director/i.test(t)) return 'manager';
  return 'tech';
}

// 题号后面不能紧跟数字：“32.7 降到 24”“1.8 的 HashMap”“11.18 字节一面”行首是小数 / 日期，不是编号
const Q_MARK_RE = /^\s*(?:\d{1,2}\s*[.、．:：)）](?!\d)|[-*•·▪◦]\s+|[（(]\d{1,2}[)）]|Q\d{1,2}\s*[.:：、]?)\s*/i;
// 笔记：关键词后面跟冒号或空格（“答：…”“应该 …”），或者是“答得 / 答了 / 答错…”这种整句（整句保留）。
// “应该怎么设计分布式锁”“答案是什么”是题目
const NOTE_RE = /^\s*(?:[-*•·]\s*)?(答|我答|回答|我的回答|复盘|应该|正确答案|参考)(?:\s*[:：]|\s+)\s*/;
const NOTE_SOFT_RE = /^\s*(?:[-*•·]\s*)?(?:我?答|回答)(?=得|了|的|出|错|偏|不上|上了|对了)/;
// 小结：关键词后跟冒号或空格，或者是“整体感觉一般”“感觉还行”这种评价句。“总结一下难点”“面试官让我手写 LRU”是题目
const SUMMARY_RE = /^\s*(?:[-*•·]\s*)?(整体感受|整体感觉|整体|总体|感受|感觉|总结|评价|反问|面试官)(?:\s*[:：]|\s+|(?=感觉|感受|还行|一般|不错|很好|较好|挺|比较|偏|问得|面得|节奏|氛围|体验|下来))\s*/;
// 行末自评：「2分」「2/5」「2/5 分」「★★★☆☆」「自评3」「自评:2」「打4分」「(2)」「（2分）」「(2/5)」
// 括号里的分：“（3分）”“(2/5)”“（自评 4）”任何地方都认；光秃秃的“(1)”只在前面不是字母时认——“O(1)”“log(2)”是复杂度
const SCORE_TAIL_RE = /\s*(?:[（(]\s*(?:自评\s*[:：]?\s*([1-5])\s*(?:分|\/\s*5\s*分?)?|([1-5])\s*(?:分|\/\s*5\s*分?))\s*[)）]|(?<![A-Za-z]\s*)[（(]\s*([1-5])\s*[)）]|(?:自评\s*[:：]?\s*|打\s*)?([1-5])\s*(?:\/\s*5\s*分?|分)|自评\s*[:：]?\s*([1-5])|([★☆]{1,5}))\s*$/;
const BARE_SCORE_RE = /\s+([1-5])\s*$/;
const DASH_MARK_RE = /^\s*[-*•·▪◦]\s+/; // 只认“- ”这类记号
const NUM_MARK_RE = /^\s*(?:\d{1,2}\s*[.、．:：)）](?!\d)|[（(]\d{1,2}[)）]|Q\d{1,2}\s*[.:：、]?)\s*/i; // 只认数字编号 // “HashMap 扩容 4”：问题后空格再跟一个数字

/**
 * 在一段文字里找日期，返回 { day, text }（text 是认出来的那一截，用来从标题里去掉）。
 * 先认完整日期，再认月日（“下午 3.15”“3.15 点”是时间，跳过），最后认今天 / 昨天 / 前天 / 明天。
 * 没写年份：速记记的是已经面过的（最多一个月内约好的），取“不晚于 30 天后”的最近一个日子。
 */
function findDate(text, today) {
  const t = str(text);
  const base = isDay(today) ? today : localDay(Date.now());
  const pad = (n) => String(n).padStart(2, '0');
  let m = t.match(/(20\d{2})[-./年](\d{1,2})[-./月](\d{1,2})日?/);
  if (m) { const full = `${m[1]}-${pad(m[2])}-${pad(m[3])}`; return { day: isDay(full) ? full : '', text: m[0] }; }
  const md = /(?:^|[^\d.])(\d{1,2})[./月-](\d{1,2})(日?)(?=[^\d]|$)/g;
  while ((m = md.exec(t)) !== null) {
    const at = m.index + m[0].indexOf(m[1]);
    if (/(上午|下午|晚上|中午|早上|凌晨|傍晚)\s*$/.test(t.slice(Math.max(0, at - 3), at)) || /^\s*点/.test(t.slice(md.lastIndex))) continue;
    const mo = Number(m[1]);
    const d = Number(m[2]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    const y = Number(base.slice(0, 4));
    const cands = [y - 1, y, y + 1].map((yy) => `${yy}-${pad(mo)}-${pad(d)}`).filter(isDay); // 2.30 这种不存在
    const ok = cands.filter((c) => dayDiff(base, c) <= 30);
    const day = ok.sort((a, b) => Math.abs(dayDiff(base, a)) - Math.abs(dayDiff(base, b)))[0] || '';
    return { day, text: `${m[1]}${m[0].slice(m[0].indexOf(m[1]) + m[1].length, m[0].length)}` };
  }
  const rel = t.match(/今天|昨天|前天|明天/);
  if (rel) {
    const off = { 今天: 0, 昨天: -1, 前天: -2, 明天: 1 }[rel[0]];
    return { day: localDay(Date.parse(`${base}T12:00:00`) + off * 86400000), text: rel[0] };
  }
  return { day: '', text: '' };
}
const parseDayLoose = (text, today) => findDate(text, today).day;

/**
 * 行末分数。明确的写法（2分、2/5、★★、(2)、自评3、打4分）总是认；
 * 裸数字（“HashMap 扩容 4”）有歧义——“TCP 三次握手 3”“HTTP 2”都是题目本身——
 * 所以只有调用方确认“这一段里大多数题都用裸数字打分”时才认（bare = true）。
 */
function pullScore(line, bare, scoring) {
  const m = line.match(SCORE_TAIL_RE);
  if (m) {
    const n = m[1] || m[2] || m[3] || m[4] || m[5];
    const score = n ? Number(n) : (m[6].match(/★/g) || []).length;
    return { text: line.slice(0, m.index).trim(), score: Math.min(5, Math.max(0, score)) };
  }
  // 这段里多数题都打了分（“3分”“2/5”“★★”混着写）：中文结尾后面空一格的 1–5 也是分（“MVCC 讲一下 3”）。
  // 英文结尾的不认：“HTTP 2”“Java 8”“Redis 6”是题目本身
  if (scoring && !bare && /[\u4e00-\u9fa5?？]\s+[1-5]\s*$/.test(line)) {
    const s = line.match(BARE_SCORE_RE);
    return { text: line.slice(0, s.index).trim(), score: Number(s[1]) };
  }
  const b = bare ? line.match(BARE_SCORE_RE) : null;
  if (b && !/[\d.]$/.test(line.slice(0, b.index).trim())) return { text: line.slice(0, b.index).trim(), score: Number(b[1]) };
  return { text: line.trim(), score: 0 };
}

/** 这段速记是不是在用“题目 + 空格 + 1–5”的方式打分：至少 2 题，且过半的题都这样结尾。 */
function usesBareScores(qLines) {
  const n = qLines.filter((l) => !SCORE_TAIL_RE.test(l) && BARE_SCORE_RE.test(l)).length;
  return n >= 2 && n * 2 > qLines.length;
}

/**
 * 首行是不是“轮次 + 日期”：一面 11.20 / 腾讯二面 11.19 / 11.18 字节一面 / 技术面试 11.18 / 第二轮 / 业务面 11-18 / HR面 2026/1/5。
 * 是就返回 { name, date, rest }（rest 是剩下的说明，进这一轮的小结）。
 */
function roundHead(line, today) {
  const t = str(line).trim();
  if (!t || Q_MARK_RE.test(t) || /[?？]/.test(t) || Array.from(t).length > 30) return null;
  const date = findDate(t, today);
  const short = Array.from(t).length <= 12;
  let token = '';
  let name = '';
  const core = ROUND_CORE_RE.exec(t);
  if (core && (core.index === 0 || date.text || short)) { token = core[0]; name = normRoundName(core[1]); }
  else {
    const custom = ROUND_CUSTOM_RE.exec(t);
    if (custom && (date.text || Array.from(t).length <= 8)) { token = custom[0].trim(); name = normRoundName(custom[1]); }
  }
  if (!name) return null;
  const rest = t.replace(token, '').replace(date.text, '').replace(/\d{1,2}[:：]\d{2}/, '')
    .replace(/^[\s·|｜,，:：-]+|[\s·|｜,，:：-]+$/g, '');
  const before = t.slice(0, t.indexOf(token)).replace(date.text, '').trim();
  // 紧贴在轮次前面的短词是公司名（“字节二面”、“美团技术一面”里的美团）：记在那家名下了，不进小结；“技术”这类说明留着。
  // 只认前面的：轮次后面的短词也可能是随手写的感受（“一面 很紧张”），宁可小结里多个公司名，也不丢用户写的话。
  // 形式（电话 / 视频 / 现场）、会议（腾讯会议 / 飞书）不是公司名
  const KEEP = /面|轮|hr|电话|视频|现场|线上|线下|远程|笔试|会议|飞书|钉钉|zoom|teams|meeting|链接|号|室|楼|路/i;
  const word = rest.replace(/(?:技术|业务|主管|总监|交叉)$/, '');
  const company = !!rest && rest === before && Array.from(word).length >= 2 && Array.from(word).length <= 6 && !/[\s\d，,。；;：:]/.test(word) && !KEEP.test(word);
  return { name, date: date.day, rest: company && word !== rest ? rest.slice(word.length) : rest, company: company && word === rest };
}

/**
 * 解析速记。返回 { name, date, summary, questions: [{ text, score, note }] }。
 * 只做格式识别，不做语义判断；认不出来的行原样当问题或小结，不丢内容。
 */
function parseRoundNotes(raw, today) {
  const lines = str(raw).replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, ''));
  const out = { name: '', date: '', summary: '', questions: [] };
  const summary = [];
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i += 1;
  const head = i < lines.length ? roundHead(lines[i], today) : null;
  if (head) {
    Object.assign(out, { name: head.name, date: head.date });
    // 紧贴在轮次前面的短词是公司名（“字节二面 11.30”的“字节”）：记在那家名下了，不进小结；时间、会议、“技术”这类说明留着
    if (head.rest && !head.company) summary.push(head.rest);
    i += 1;
  }
  const body = lines.slice(i).filter((l) => l.trim());
  const isSummary = (l) => SUMMARY_RE.test(l.replace(Q_MARK_RE, ''));
  const isNote = (l) => NOTE_RE.test(l) || NOTE_SOFT_RE.test(l);
  // 题怎么列，看第一道带记号的题：用数字编号（1. 2、 Q3）的，“- ”开头的行是这题下面的追问 / 补充；
  // 用“- ”列题的，题下面“答：”后的“1. 纯内存 2. 单线程”是答案的分点，不是新题
  const firstMarked = body.find((l) => Q_MARK_RE.test(l) && !isSummary(l) && !NOTE_RE.test(l));
  const digitMode = !!firstMarked && NUM_MARK_RE.test(firstMarked);
  const MARK = !firstMarked ? Q_MARK_RE : digitMode ? NUM_MARK_RE : DASH_MARK_RE;
  const numbered = body.some((l) => MARK.test(l) && !isSummary(l));
  const qLines = body.filter((l) => (numbered ? MARK.test(l) : !isSummary(l) && !isNote(l))).map((l) => l.replace(Q_MARK_RE, ''));
  const bare = usesBareScores(qLines);
  const scored = qLines.filter((l) => SCORE_TAIL_RE.test(l)).length;
  const scoring = scored >= 2 && scored * 2 >= qLines.length; // 多数题都写了分
  let last = null;
  let inSummary = false;
  let askList = false; // “反问：”单独一行，下面列的都是反问
  body.forEach((line) => {
    // “反问：”下面列的都是反问（常常也编号），直到出现别的小结（“整体：”）
    if (askList && isSummary(line) && line.replace(Q_MARK_RE, '').match(SUMMARY_RE)[1] !== '反问') askList = false;
    if (askList) { summary.push(`反问：${line.replace(Q_MARK_RE, '').trim()}`); return; }
    const bareLine = line.replace(Q_MARK_RE, '');
    if (isSummary(line)) {
      inSummary = true;
      const m = bareLine.match(SUMMARY_RE);
      if (m[1] === '反问' && !bareLine.slice(m[0].length).trim()) { askList = true; return; }
      summary.push(bareLine.trim());
      return;
    }
    if (last && !inSummary && NOTE_RE.test(line)) {
      const note = line.replace(NOTE_RE, '').trim();
      last.note = last.note ? `${last.note}\n${note}` : note;
      return;
    }
    if (last && !inSummary && NOTE_SOFT_RE.test(line)) {
      const note = line.replace(/^\s*[-*•·]\s*/, '').trim();
      last.note = last.note ? `${last.note}\n${note}` : note;
      return;
    }
    // 无编号写法里，小结后面又出现带自评分或问号的行：那是漏在后面的题，不吞进小结
    const isQ = numbered ? MARK.test(line) : (!inSummary || SCORE_TAIL_RE.test(line) || /[?？]\s*$/.test(line));
    if (isQ) {
      inSummary = false;
      const { text, score } = pullScore(bareLine, bare, scoring);
      if (!text) return;
      last = { text, score, note: '' };
      out.questions.push(last);
      return;
    }
    // 有编号的写法里，紧跟在题目后面、没有编号的行：当这一题的笔记（追问、补充）
    if (numbered && last && !inSummary) { const t = line.replace(/^\s*[-*•·▪◦]\s+/, '').trim(); last.note = last.note ? `${last.note}\n${t}` : t; return; }
    summary.push(line.trim());
  });
  out.summary = summary.join('\n');
  return out;
}

/* ---------- 问题 → 简历要点 ---------- */
// 文字相似度之外再看“技术词重合”：面试官的问法和简历写法往往字面差很多，但会落在同一个技术点上
const QUESTION_TERMS = ['epoch', 'outbox', '租约', '幂等', '重复', '事务', '一致', '缓存', '击穿', '穿透', '布隆', '逻辑过期', '压测', 'qps', '延迟',
  'ttft', 'token', '上下文', '压缩', '摘要', '工具', 'tool', 'mcp', 'skill', 'agent', '评测', '通过率', '检索', '召回', '白名单', '只读',
  'asr', '转写', 'rocketmq', 'kafka', 'redis', 'mysql', '锁', '租', 'worker', '子进程', '沙箱', '校验', '判定', '版本', '过期', 'answer_items', '投影'];

function keyTerms(text) {
  const t = plain(text).toLowerCase();
  const set = new Set();
  QUESTION_TERMS.forEach((k) => { if (t.includes(k)) set.add(k); });
  TECH_TERMS.forEach(([name, aliases]) => { if (aliases.some((a) => hasTerm(t, a))) set.add(name.toLowerCase()); });
  return set;
}

/* ---------- 问题的题型 ----------
 * 复盘时不同题型该做的事完全不同：算法题隔天重写，八股写出答法要点，场景题搭方案框架，
 * 项目题回到简历那条补口径，行为题回到故事库。只按字面认，认不准的归“其他”，不硬猜。 */
const Q_KIND_LABEL = { algo: '算法题', scene: '场景题', hr: 'HR 题', behavior: '行为题', project: '项目题', basic: '八股', other: '' };
const ALGO_RE = /手撕|手写|leetcode|力扣|\blc\s*\d|算法题|编程题|写(?:个|一个)?(?:函数|代码)|反转链表|有序链表|(?:手撕|手写|写|实现|遍历|翻转|反转|层序|前序|中序|后序|最大深度|最近公共祖先)[^，,。？?]{0,8}二叉树|二叉树[^，,。？?]{0,8}(?:遍历|翻转|深度|路径|直径|序列化|最近公共祖先)|动态规划|回溯|top\s*k|排序算法|最长[^，,。？?]{0,8}子|\bimplement\b[^,.?]{0,30}\b(?:lru|lfu|trie|heap|stack|queue|cache)\b|\breverse (?:a )?linked list|\bbinary tree\b|\btwo sum\b|\bdynamic programming\b/i;
// 场景题。“怎么设计 / 如何设计”太泛：问的是“你项目里的表怎么设计的”就是项目题，只有下面这些强信号才不看项目语境
const SCENE_STRONG_RE = /场景题|设计一个|系统设计|秒杀|超卖|抢购|短链|排行榜|海量|千万级|亿级|如果让你|假如让你|\bdesign (?:a|an)\b|\bsystem design\b|\burl shortener\b|\brate limiter\b/i;
const SCENE_RE = /如何设计|怎么设计/;
// 题里有这些技术名词时，“冲突 / 分歧 / 压力 / 缺点 / 几天”多半是技术语境（哈希冲突、日志分歧、数据库压力、Redis 的缺点）
const TECH_NOUN_RE = /哈希|链表|数组|红黑树|二叉|B\+\s*树|索引|数据库|数据|表结构|sql|服务器|服务端|集群|节点|主从|副本|日志|线程|进程|协程|内存|磁盘|锁|缓存|事务|接口|请求|并发|分布式|代码|合并|git|分支|队列|消息|网络|连接|端口|协议|内核|算法|架构|压测|qps|tps|延迟|过期|token|jwt|session|cookie/i;
// HR 题：问的是条件和意向，不是故事，也不是技术。强词直接认；弱词只在没有技术语境时才认（“BlockingQueue 的 offer”“JWT 几天过期”是技术题）
const HR_RE = /期望薪资|薪资|薪酬|待遇|到岗|实习多久|实习时长|多久能来|什么时候能入职|入职时间|\bsalary\b|notice period|expected (?:salary|compensation)/i;
const HR_WEAK_RE = /(?:拿到|手上|其他|别的|有没有|几个)[^，,。]{0,4}offer|(?:每周|一周)(?:能)?(?:来|实习)?几天|实习(?:几天|多长)|能实习|(?:什么时候|最快|多久)[^，,。？?]{0,4}(?:能来|到岗|入职)|加班|(?:面|投)了?(?:哪些|其他)公司/i;
// 行为题。问动机的（为什么做后端 / 为什么想做 Agent 方向 / 为什么来 / 为什么离开 / 为什么从 A 转 B）不管题里有没有技术词都是行为题；
// “为什么选 Kafka”“链表为什么转红黑树”“为什么要做分库分表”不在其中
const BEHAVIOR_RE = /自我介绍|介绍一下(?:你)?自己|为什么(?:选择?|想|要)?(?:做|当|投|来|转|从事|加入|选)[^，,。？?]{0,10}?(?:后端|前端|全栈|开发|方向|岗位|职位|实习|工程师|行业|公司|团队|这家|我们|贵司|算法岗|测试|客户端|agent|ai|大模型)|为什么(?:要)?(?:来(?!不及|自)|投(?!递|放)|加入|离开)|为什么从[^，,。？?]{1,16}转|职业规划|意见不一致|(?:和|与)[^，,。？?]{0,8}(?:同事|领导|leader|组员|队友|产品|别人|上级|导师|mentor)[^，,。？?]{0,10}(?:冲突|分歧|意见|矛盾|相处)|团队合作|失败的经历|最有成就|最大的挑战|有什么(?:想|要)?问(?:我|我们)?的|还有什么(?:问题|想问)|tell me about yourself|introduce yourself|self[- ]?introduction|why (?:do you want|us\b|this company)/i;
const BEHAVIOR_WEAK_RE = /(?:你|自己)[^，,。？?]{0,4}(?:优点|缺点|优缺点|优势|劣势|短板|长处|不足)|优缺点是什么|冲突(?:怎么|如何)(?:处理|解决)|分歧|人际|团队冲突|(?:你|自己)[^，,。？?]{0,6}压力|压力(?:大的时候|很大的时候|大怎么办|怎么调节|怎么排解|来源)|抗压|\bweakness|\bstrength/i;
const PROJECT_RE = /你(?:们)?的?(?:项目|实习)|你(?:们)?(?:当时|那边|是怎么|怎么做的|为什么|为啥)|简历(?:上|里)|介绍一下[^，,。？?]{0,12}项目|讲(?:一下|讲)?[^，,。？?]{0,12}项目|\byour (?:most \w+ )?project|\bin your (?:project|internship)/i;
const BASIC_RE = /区别|原理|机制|底层|为什么|为啥|是什么|怎么实现|如何实现|作用|对比|有哪些|讲一下|介绍一下|了解吗|过程|流程|怎么保证|如何保证|优缺点|缺点|优势|怎么定位|如何定位|怎么排查|如何排查|怎么优化|如何优化|看哪几列|\bdifference\b|\bhow does\b|\bexplain\b/i;
// 题目文字 → 题型 / 技术名：每次渲染都对全部面试题算一遍，按文字记住（题目文字不变结果就不变）
function memoByText(fn, cap = 4000) { const m = new Map(); return (text) => { const k = str(text); if (m.has(k)) return m.get(k); if (m.size >= cap) m.clear(); const v = fn(k); m.set(k, v); return v; }; }
const questionKind = memoByText(questionKindRaw);
function questionKindRaw(text) {
  const t = plain(text);
  if (ALGO_RE.test(t)) return 'algo';
  if (SCENE_STRONG_RE.test(t) || (SCENE_RE.test(t) && !PROJECT_RE.test(t))) return 'scene';
  const tech = techNamesIn(t).length > 0 || TECH_NOUN_RE.test(t);
  if (HR_RE.test(t) || (!tech && HR_WEAK_RE.test(t))) return 'hr';
  if (BEHAVIOR_RE.test(t) || (!tech && BEHAVIOR_WEAK_RE.test(t))) return 'behavior';
  if (PROJECT_RE.test(t)) return 'project';
  if (BASIC_RE.test(t)) return 'basic';
  return 'other';
}

/* 经历的专有名词：公司 / 项目 / 产品名（某公司、某项目、某项目、MyProject、另一项目）。
 * 面试官点了这个名字，问的就是这段经历——比任何技术词都准。技术栈那一串（“Python · FastAPI · Redis”）不算。 */
const ORG_NOISE_RE = /北京|上海|深圳|广州|杭州|成都|武汉|南京|西安|苏州|天津|重庆|有限责任公司|有限公司|股份|集团|网络|科技|信息|技术|软件|智能|电子商务|公司|工作室/g;
const NAME_SKIP = new Set(['agent', 'ai', 'app', 'web', 'api', 'sdk', 'demo', 'team', 'lab']);
function entryNames(resume) {
  const techWords = new Set(TECH_TERMS.flatMap(([n, a]) => termKeys(n, a)));
  const out = [];
  resume.sections.forEach((s) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    s.entries.forEach((e) => {
      if (e.hidden) return;
      const sub = plain(e.subtitle);
      // 副标题写成“项目名 | 技术栈”取前半；整行是“A · B · C”技术栈就不取
      const subHead = /[|｜]/.test(sub) ? sub.split(/\s*[|｜]\s*/)[0] : (/·/.test(sub) ? '' : sub);
      const names = new Set();
      const show = {};
      [e.org, e.role, subHead].join(' ').replace(/[A-Za-z][A-Za-z0-9]{2,}/g, (w) => {
        const k = w.toLowerCase();
        if (!techWords.has(k) && !ASCII_STOP.has(k) && !NAME_SKIP.has(k)) { names.add(k); show[k] = w; }
        return ' ';
      });
      str(e.org).replace(/[A-Za-z0-9\s·|｜()（）\-]+/g, ' ').replace(ORG_NOISE_RE, ' ').split(/\s+/).forEach((w) => { if (Array.from(w).length >= 2) names.add(w); });
      out.push({ id: e.id, names: [...names], show, ids: e.bullets.map((b) => b.id) });
    });
  });
  // 几段经历都有的词（同一家公司的两段）不算专有
  const count = new Map();
  out.forEach((e) => e.names.forEach((n) => count.set(n, (count.get(n) || 0) + 1)));
  out.forEach((e) => { e.names = e.names.filter((n) => count.get(n) === 1); });
  return out;
}
const nameIn = (lowerQ, name) => (/^[a-z0-9]+$/.test(name) ? new RegExp(`(^|[^a-z0-9])${name}(?=$|[^a-z0-9])`).test(lowerQ) : lowerQ.includes(name));

/**
 * 问题里的数字有没有出现在要点里：“32.7 降到 24 怎么算的”几乎就是在点名那一条。
 * 但两位整数太常见（“10 万人抢”和“10 个市场”毫无关系）：小数、三位以上、百分比直接算；两位整数要连单位一起对上。
 */
function numberHits(question, text) {
  const t = plain(text);
  const hits = [];
  const re = /(\d+(?:\.\d+)?)\s*(%|[^\s\d.,，。、；;:：)）?？]?)/g;
  let m;
  while ((m = re.exec(plain(question))) !== null) {
    const n = m[1];
    const unit = m[2] || '';
    const at = (tail) => new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}${tail}`).test(t);
    if (n.includes('.') || n.length >= 3 || unit === '%') { if (at('(?![\\d])')) hits.push(n); continue; }
    if (n.length === 2 && unit && at(`\\s*${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)) hits.push(`${n}${unit}`);
  }
  return hits;
}

/**
 * 给一个问题找最可能对应的要点。分数 = 字面相似度 + 共同技术词（每个 0.18，最多 3 个）+ 简历原数字（每个 0.3）+ 点名经历（0.3）。
 * 宁可不挂，也不挂错——挂错会让“被问次数”、复盘、练习、下一轮速览一路错下去：
 *   · 算法题、行为题不挂；场景题只有点名了某段经历才挂；
 *   · 点名了某段经历（某项目、某项目）只在那段里找；
 *   · 必须有实打实的依据：共同技术词、简历里的原数字、点名，或字面很像；八股题只沾一个技术词（问 Redis 持久化、简历写了 Redis）不算。
 * 返回 { bulletId, score, why, kind } 或 null。
 */
/** 一份简历里挂靠要用的东西：经历专有名、要点和它们的技术词。速记十几题共用一份，不每题重算。 */
function bulletCtx(resume) {
  return { names: entryNames(resume), bullets: bulletIndex(resume).map((b) => { const text = `${b.label}${b.text}`; return { b, text, terms: keyTerms(text) }; }) };
}
function suggestBullet(resume, question, ctx) {
  const q = str(question).trim();
  if (Array.from(q).length < 4) return null;
  const kind = questionKind(q);
  if (kind === 'algo' || kind === 'behavior' || kind === 'hr') return null;
  const c = ctx || bulletCtx(resume);
  const ql = caseFix(plain(q)).toLowerCase();
  const named = c.names.map((e) => ({ ...e, hit: e.names.filter((n) => nameIn(ql, n)) })).filter((e) => e.hit.length);
  const nounOf = new Map();
  named.forEach((e) => e.ids.forEach((id) => nounOf.set(id, e.hit.map((n) => e.show[n] || n))));
  if (kind === 'scene' && !named.length) return null;
  const qTerms = keyTerms(q);
  let best = null;
  c.bullets.forEach(({ b, text, terms: bt }) => {
    if (named.length && !nounOf.has(b.id)) return;
    const terms = [...qTerms].filter((x) => bt.has(x));
    const nums = numberHits(q, text);
    const nouns = nounOf.get(b.id) || [];
    const sim = similarity(q, text);
    const enough = nouns.length || nums.length || sim >= 0.3 || terms.length >= (kind === 'basic' ? 2 : 1);
    if (!enough) return;
    const score = sim + Math.min(3, terms.length) * 0.18 + Math.min(2, nums.length) * 0.3 + (nouns.length ? 0.3 : 0);
    if (!best || score > best.score) best = { bulletId: b.id, score, why: [...nouns, ...terms, ...nums].slice(0, 3), org: b.org, label: b.label, kind };
  });
  return best && best.score >= 0.3 ? best : null;
}

/** 把解析结果变成一轮：每题带上建议挂的要点（用户可以在预览里改）。 */
function roundFromNotes(resume, parsed, today) {
  const ctx = bulletCtx(resume);
  const hits = parsed.questions.map((q) => suggestBullet(resume, q.text, ctx));
  const round = normRound({
    name: parsed.name || '面试',
    date: parsed.date || (/^\d{4}-\d{2}-\d{2}$/.test(today || '') ? today : localDay(Date.now())),
    summary: parsed.summary,
    questions: parsed.questions.map((q, i) => ({ text: q.text, score: q.score, note: q.note, bulletId: hits[i] ? hits[i].bulletId : '' })),
  });
  // 界面用：挂靠依据和题型（记下时 normRound 会去掉，不进数据）
  round.questions.forEach((q, i) => { q.why = hits[i] ? hits[i].why : []; q.kind = questionKind(q.text); });
  return round;
}
