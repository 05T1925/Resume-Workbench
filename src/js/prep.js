/* prep.js — 证据账本与复习口径挂接、复习题/面经解析、口述稿核对与录音口述演练分析。纯函数，无 DOM 依赖。依赖 core / checks / journey。 */

/* ---------- 证据账本（ASu career-claim-ledger.json）→ 要点备注 ---------- */
function bigrams(text) {
  const chars = Array.from(plain(text).toLowerCase().replace(/[\s，。；：、！？“”‘’（）()《》「」【】,.;:!?·|/\-—→]/g, ''));
  const out = new Map();
  for (let i = 0; i < chars.length - 1; i += 1) { const k = chars[i] + chars[i + 1]; out.set(k, (out.get(k) || 0) + 1); }
  return out;
}

/** Dice 系数：两段文字的二元字组重合度，0–1。 */
function similarity(a, b) {
  const x = bigrams(a);
  const y = bigrams(b);
  let inter = 0;
  let total = 0;
  x.forEach((n, k) => { inter += Math.min(n, y.get(k) || 0); total += n; });
  y.forEach((n) => { total += n; });
  return total ? (2 * inter) / total : 0;
}

function ledgerMemo(c) {
  const lines = [`【证据账本 ${c.id}${c.verification_status ? ` · ${c.verification_status}` : ''}${c.responsibility_level ? ` · ${c.responsibility_level}` : ''}】`];
  if (str(c.boundary)) lines.push(`边界：${c.boundary}`);
  const risks = (Array.isArray(c.risk_notes) ? c.risk_notes : []).map(str).filter(Boolean);
  if (risks.length) lines.push(`风险：${risks.join('；')}`);
  const d = c.interview_details && typeof c.interview_details === 'object' ? c.interview_details : {};
  const pick = (k) => (Array.isArray(d[k]) ? d[k] : []).map(str).filter(Boolean);
  if (pick('decisions').length) lines.push(`取舍：${pick('decisions').join('；')}`);
  if (pick('verification').length) lines.push(`验证：${pick('verification').join('；')}`);
  const seenV = new Set(pick('verification'));
  const src = (Array.isArray(c.sources) ? c.sources : []).map((x) => str(x && x.location)).filter((x) => x && !seenV.has(x));
  if (src.length) lines.push(`证据：${src.join('；')}`);
  return lines.join('\n');
}

/**
 * 把证据账本里的主张按文字相似度对到要点上（每条要点最多对一条，“不采用”的主张跳过）。
 * 返回 { matches: [{ base, org, label, claimId, score, memo }], unmatched: [claimId], reason }。
 */
function matchLedger(resume, raw) {
  const claims = raw && Array.isArray(raw.claims) ? raw.claims.filter((c) => c && typeof c === 'object' && str(c.candidate_wording) && c.verification_status !== '不采用') : null;
  if (!claims) return { matches: [], unmatched: [], reason: '不是证据账本：缺少 claims 列表' };
  const bullets = bulletIndex(resume);
  const pairs = [];
  claims.forEach((c) => bullets.forEach((b) => {
    const score = similarity(c.candidate_wording, `${b.label}${b.text}`);
    if (score >= 0.45) pairs.push({ c, b, score });
  }));
  pairs.sort((p, q) => q.score - p.score);
  const usedB = new Set();
  const usedC = new Set();
  const matches = [];
  pairs.forEach(({ c, b, score }) => {
    if (usedB.has(b.id) || usedC.has(c)) return;
    usedB.add(b.id);
    usedC.add(c);
    matches.push({ base: b.base, org: b.org, label: b.label, claimId: str(c.id), score, memo: ledgerMemo(c) });
  });
  return { matches, unmatched: claims.filter((c) => !usedC.has(c)).map((c) => str(c.id) || '（无 id）'), reason: '' };
}

/* ---------- 复习材料里的“口径”挂到要点上 ----------
 * 面试复盘 / 定时复习的 Markdown 里，“口径预警”“本轮先看：几条口径”下面的条目，多半是针对简历某一句的：
 * 这个数怎么说、哪些是设计参数、哪句话其实还没实现。读进来挂到对应要点的备注上：
 *   引用了简历原句、又说它有问题（建议改 / 不要报 / 没实现 / 设计稿…）→ 写成 ⚠，体检和导出前检查会一直提醒；
 *   其余写成【复习提醒】——只是面试时怎么讲，不算“数字出处”（免得一句“简历写的 15.8 是错的”反倒让 15.8 算有出处）。
 * 对不上的条目不硬挂，列给人看。 */
const CAVEAT_HEAD_RE = /口径/;
const CAVEAT_PROBLEM_RE = /建议改|改回|改成|不要报|别报|不再用|不能说|不要说|找不到|没有实现|还没实现|未实现|没有合入|未合入|没上线|还没上线|设计稿|下一步设计|讲成下一步|错误说法|对不上|击穿|撤回/;
const CAVEAT_TAG = '【复习提醒】';
/** 读出复习材料里的口径条目：{ round: '第 10 轮'（没有就用文件名）, items: [正文] }。 */
function parseCaveats(md, fileName) {
  const text = str(md).replace(/^\uFEFF/, '').replace(/\r/g, ''); // Windows 记事本存的 UTF-8 开头带 BOM：不去掉的话第一行的“# 标题”认不出
  const h1 = (text.match(/^#\s+(.+)$/m) || [])[1] || '';
  const rm = `${h1} ${str(fileName)}`.match(/第\s*(\d+)\s*轮/);
  const round = rm ? `第 ${rm[1]} 轮` : str(fileName).replace(/\.(md|markdown|txt)$/i, '').slice(0, 30);
  const items = [];
  let on = false;
  let topIndent = -1; // 上一条顶层条目的缩进：缩得更深的是它的子条目，并进去（第 19 轮“四个数对不上：”下面列了四行）
  let headerOnly = false; // 上一条顶层是短抬头（只有“xx：”）：子条目各算一条
  text.split('\n').forEach((line) => {
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) { on = CAVEAT_HEAD_RE.test(h[1]); topIndent = -1; return; }
    if (!on) return;
    const m = line.match(/^(\s*)(?:[-*+]|\d+[.、)）])\s+(.+)$/);
    if (!m) return;
    const indent = m[1].replace(/\t/g, '    ').length;
    // 开头的“简历没变（11-23 12:58），全部数字沿用转写稿；”是这一轮的元信息，不是口径
    const t = m[2].replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim().replace(/^简历(?:没变|未变|没有变)[^。；;]*[。；;]\s*/, '');
    if (topIndent >= 0 && indent > topIndent && items.length) {
      // 短抬头（“本轮读码新发现：”“新发现【本机实测】：”）下面：几件不同的事，各算一条
      if (headerOnly) { if (t.length >= 8 && !items.includes(t)) items.push(t); return; }
      // 长句下面：是这一条的补充（“四个数对不上：”后面列的四个数），并进去
      const last = items[items.length - 1];
      items[items.length - 1] = `${last.replace(/[。；;]$/, '')}${/[：:；;，,]$/.test(last) ? '' : '；'}${t.replace(/[；;。]$/, '')}。`;
      return;
    }
    topIndent = indent;
    headerOnly = /[：:]$/.test(t) && Array.from(t.replace(/【[^】]*】/g, '')).length <= 16;
    if (headerOnly) return; // 抬头本身不是口径
    if (t.length >= 8 && !items.includes(t)) items.push(t);
  });
  return { round, items };
}
const caveatNorm = (t) => plain(str(t)).replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1').replace(/[\s“”"「」『』]/g, '').toLowerCase();
/** 一条口径对到哪条要点：引用的原句（“…”「…」）在要点里 +3；提到这段经历（某项目、另一项目、某项目…）+1；要点里的数字也在条目里 +1（最多 2）；要点小标题出现在条目里 +2。 */
function caveatTarget(item, bullets, entryHints, near) {
  const quotes = [...item.matchAll(/[“"「『]([^”"」』]{2,40})[”"」』]/g)].map((m) => caveatNorm(m[1])).filter((q) => q.length >= 2);
  const body = caveatNorm(item);
  let best = null;
  bullets.forEach((b) => {
    const t = caveatNorm(`${b.label}${b.text}`);
    let score = 0;
    const hitQuotes = quotes.filter((q) => t.includes(q));
    const quoted = hitQuotes.length > 0;
    score += 3 * hitQuotes.length;
    if ((entryHints.get(b.base.replace(/\.bullets\.\d+$/, '')) || []).some((w) => body.includes(w))) score += 1;
    const nums = (plain(b.text).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').match(/(?<![A-Za-z\d.])\d+(?:\.\d+)?/g) || []).filter((n) => n.length >= 2 || n.includes('.'));
    score += Math.min(2, [...new Set(nums)].filter((n) => new RegExp(`(?<![\\d.])${n.replace('.', '\\.')}(?![\\d])`).test(body)).length);
    const lab = caveatNorm(b.label);
    if (lab.length >= 3 && body.includes(lab)) score += 2;
    if (score >= 3 && (!best || score > best.score)) best = { b, score, quoted, hitQuotes };
    if (score >= 2 && near) near.push(b.base);
  });
  return best;
}
/**
 * 这一条是不是在说“简历上这句有问题”（写 ⚠），还是只是“这句怎么讲”（写提醒）。
 * 引了原句、又出现“建议改 / 未实现 / 不要报…”还不够——第 12 轮那条在解释“全链路”指什么，
 * “未实现”说的是没接 OpenTelemetry。要满足其一：原句是第一句的主语（“简历上的「X」……”“项目简介「X」：……”），
 * 后面说它有问题；或者原句和“有问题”在同一句里。原句太短（“复盘”“全链路”这种泛词）不算。
 */
function caveatFlag(item, hitQuotes) {
  // 判 ⚠ 只认像样的原句（≥4 个字符）：第 13 轮引的“复盘”恰好落在“面试复盘”里，那条说的是“别讲成多 Agent 协作”，不是简历写错了
  const qs = (hitQuotes || []).filter((q) => Array.from(q).length >= 4);
  // “不要说‘用大模型识别观众疑问’”：引号里不是简历原句，这个“不要说”管的是嘴上那句话（第 18 轮），不算简历这句有问题
  item = str(item).replace(/(?:不要|不能|别|不)(?:再)?(?:说|讲|报|提)(?:成|是)?\s*[“"「『]([^”"」』]{2,40})[”"」』]/g, (all, q) => ((hitQuotes || []).includes(caveatNorm(q)) ? all : ''));
  if (!qs.length || !CAVEAT_PROBLEM_RE.test(item)) return false;
  hitQuotes = qs;
  const sentences = str(item).split(/(?<=[。！？；!?;])/).map((x) => x.trim()).filter(Boolean);
  const has = (s) => hitQuotes.some((q) => caveatNorm(s).includes(q));
  if (sentences.length && has(sentences[0])) return true;
  return sentences.some((s) => has(s) && CAVEAT_PROBLEM_RE.test(s));
}
/** 较短的那段有多少被较长的那段覆盖（按两字组）：同一条口径换个说法、多补几句，仍然算写过。 */
function coverage(a, b) {
  const x = bigrams(a);
  const y = bigrams(b);
  const [s, l] = [...x.values()].reduce((n, v) => n + v, 0) <= [...y.values()].reduce((n, v) => n + v, 0) ? [x, y] : [y, x];
  let inter = 0;
  let total = 0;
  s.forEach((n, k) => { inter += Math.min(n, l.get(k) || 0); total += n; });
  return total ? inter / total : 0;
}
const caveatQuotes = (t) => [...str(t).matchAll(/[“"「『]([^”"」』]{2,40})[”"」』]/g)].map((m) => caveatNorm(m[1])).filter((q) => q.length >= 2);
/** 已经写过的就不再写（同一条口径每轮复习都会换个说法再出现一次）：
 * 和备注里某一行差不多（覆盖 ≥ 75%）；或者是“有问题”的条目、引用的原句已经在某条 ⚠ 里点过名。 */
function caveatKnown(memo, item, flag, bodyText) {
  const qs = caveatQuotes(item);
  const lines = str(memo).split('\n');
  if (lines.some((l) => {
    const body = l.replace(/^\s*(?:⚠|【[^】]*】)\s*/, '').replace(/（第 \d+ 轮）\s*$/, '');
    if (body.length >= 8 && coverage(body, item) >= 0.75) return true;
    if (!flag || !/⚠/.test(l)) return false;
    const lq = caveatQuotes(l);
    return qs.some((q) => lq.some((x) => x.includes(q) || q.includes(x)));
  })) return true;
  // 提醒（不是 ⚠）：它引的简历原句（≥4 个字）都已经在某条 ⚠ 里点过名——同一个问题第 N 次被提起，不再多写一行
  if (flag || bodyText === undefined) return false;
  const body = caveatNorm(bodyText);
  const own = qs.filter((q) => Array.from(q).length >= 4 && body.includes(q));
  if (!own.length) return false;
  const covered = (pool) => own.every((q) => pool.some((x) => x.includes(q) || q.includes(x)));
  if (covered(lines.filter((l) => /⚠/.test(l)).flatMap(caveatQuotes))) return true;
  // 一条里重提好几处（第 19 轮“四个数对不上：15.8、25k+、+7.8%、99% 保留”）：每一处备注里都已经点过名（⚠ 或提醒），是汇总，不再多写
  return own.length >= 2 && covered(lines.flatMap(caveatQuotes));
}
/**
 * 每段经历叫什么（复习材料里怎么称呼它）：公司 / 项目名本身、去掉城市和“网络科技有限公司”的简称（北京示例网络科技有限公司 → 示例），
 * 以及岗位、副标题里的产品名（“Agent 后端开发岗 · 某项目”“另一项目 GEO Agent”里的 某项目、另一项目）。
 * 只留这段经历独有的词：Java、Agent、Redis 这类别的经历里也出现的词不算名字。
 * 副标题整段是技术栈（“Java 21 · Spring Boot 3.5 · …”）时不取。
 */
const ORG_CITY_RE = /^(?:北京|上海|深圳|杭州|广州|成都|南京|武汉|西安|苏州|天津|重庆|厦门|长沙|合肥)(?:市)?/;
const ORG_SUFFIX_RE = /(?:(?:网络|信息|软件|数字|智能|互联网|电子商务|文化传媒|文化)?(?:科技|技术)?(?:股份)?有限(?:责任)?公司|集团|公司)$/;
function caveatEntryIndex(resume) {
  const list = [];
  resume.sections.forEach((s, si) => (s.entries || []).forEach((e, j) => {
    const org = str(e.org).trim();
    const words = [org, ...org.split(/[\s·（）()]+/), org.replace(ORG_CITY_RE, '').replace(ORG_SUFFIX_RE, '')];
    const latin = (seg) => (seg.trim().match(/^[A-Za-z][A-Za-z0-9-]{3,}$/) ? [seg.trim()] : []);
    str(e.role).split(/[·|｜]/).forEach((seg) => words.push(...latin(seg)));
    const sub = str(e.subtitle).replace(/\*\*/g, '').split(/[|｜]/)[0];
    if (!/·/.test(sub)) words.push(...latin(sub.trim().split(/\s+/)[0] || ''));
    // 驼峰英文名的缩写：复习材料里 MyProject 常写成“PF”（只认整词，“PDF”“SPF”里的不算）
    const caps = org.match(/^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/) ? org.replace(/[a-z]/g, '') : '';
    if (caps.length >= 2) words.push(`\u0001${caps}`);
    const all = `${org} ${e.role} ${e.subtitle} ${e.bullets.map((b) => `${b.label} ${b.text}`).join(' ')}`;
    list.push({ base: `sections.${si}.entries.${j}`, org, e, all, words: [...new Set(words.map((w) => (w[0] === '\u0001' ? w : caveatNorm(w))).filter((w) => Array.from(w).length >= 2 && !/^(北京|有限公司|科技|公司)$/.test(w)))] });
  }));
  // 独有：别的经历的名字、岗位、副标题、要点里都没出现
  list.forEach((x) => { x.names = x.words.filter((w) => !list.some((y) => y !== x && caveatNameIn(w, y.all))); });
  return list;
}
/** 经历名在不在一段文字里：缩写（\u0001PF）按整词、区分大小写；其余按规范化后的子串。 */
function caveatNameIn(w, text) {
  if (w[0] === '\u0001') return new RegExp(`(?<![A-Za-z])${w.slice(1)}(?![A-Za-z])`).test(str(text));
  return caveatNorm(text).includes(w);
}
/**
 * 对不上具体某条、但讲的是某段经历的口径（“某项目 开没开思考，库里没有记录，不要编”“另一项目 的转人工是构造”）：
 * 挂到那段经历的「经历备注」上。第一句（主语）点名了哪段就挂哪段；第一句没点名时，整条只点名了一段、
 * 并且它的数字 / 说法没有和别的经历的某条要点沾边（near：差一点就对上的要点）才挂——
 * 第 02 轮“600k／500k……被问‘和 另一项目 是不是同一套’”讲的是 某项目 那条的阈值，另一项目 只是拿来对比。点名好几段的不挂。
 */
function caveatEntry(item, entries, near) {
  const named = (s) => entries.filter((x) => x.names.some((w) => caveatNameIn(w, s)));
  const first = named(str(item).split(/(?<=[。！？；!?;])/)[0] || '');
  if (first.length === 1) return first[0];
  if (first.length > 1) return null;
  const all = named(item);
  if (all.length !== 1) return null;
  return (near || []).some((base) => !base.startsWith(`${all[0].base}.`)) ? null : all[0];
}
/**
 * 复习材料 → 要写进备注的行：{ round, adds: [{ base, org, label, line, flag, entry }], dup: 已写过的条数, unmatched: [条目] }。
 * entry: true 的写进整段经历的备注（base 是经历本身）。
 */
function matchCaveats(resume, md, fileName) {
  const { round, items } = parseCaveats(md, fileName);
  const bullets = bulletIndex(resume).concat(lineIndex(resume)); // 技能行也能挂
  const entryHints = new Map();
  resume.sections.forEach((s, si) => (s.entries || []).forEach((e, j) => {
    const words = [e.org, ...str(e.org).split(/[\s·]+/), str(e.subtitle).replace(/\*\*/g, '').split(/[|｜]/)[0].trim().split(/\s+/)[0]]
      .map(caveatNorm).filter((w) => w.length >= 2 && !/^(北京|有限公司|科技)$/.test(w));
    entryHints.set(`sections.${si}.entries.${j}`, [...new Set(words)]);
  }));
  const entries = caveatEntryIndex(resume);
  const adds = [];
  const unmatched = [];
  let dup = 0;
  let toDrill = 0;
  const clip = (it) => (Array.from(it).length > 220 ? `${Array.from(it).slice(0, 220).join('')}…` : it);
  items.forEach((it) => {
    const near = [];
    const hit = caveatTarget(it, bullets, entryHints, near);
    // “Q2 的 KV 数字按公开 config 算”：讲的是这一轮第 2 道模拟题怎么答，跟着复习题走（练那道题时翻面先看到），不写进经历备注
    if (!hit && DRILL_NOTE_RE.test(it)) { toDrill += 1; return; }
    if (!hit) {
      const ent = caveatEntry(it, entries, near);
      if (!ent) { unmatched.push(it); return; }
      // 写过没有：这段经历的备注和它每条要点的备注都算（同一条口径可能早就挂在某条要点上了）
      const known = [ent.e.memo, ...ent.e.bullets.map((b) => b.memo), ...adds.filter((a) => a.base === ent.base || a.base.startsWith(`${ent.base}.`)).map((a) => a.line)].join('\n');
      if (caveatKnown(known, it, false)) { dup += 1; return; }
      adds.push({ base: ent.base, org: ent.org, label: '', entry: true, flag: false, line: `${CAVEAT_TAG}${clip(it)}（${round}）` });
      return;
    }
    const pending = adds.filter((a) => a.base === hit.b.base).map((a) => a.line).join('\n');
    const flag = caveatFlag(it, hit.hitQuotes);
    if (caveatKnown(`${hit.b.rawMemo}\n${pending}`, it, flag, `${hit.b.label}${hit.b.text}`)) { dup += 1; return; }
    adds.push({ base: hit.b.base, org: hit.b.org, label: hit.b.label, flag, line: `${flag ? '⚠ ' : CAVEAT_TAG}${clip(it)}（${round}）` });
  });
  return { round, adds, dup, unmatched, toDrill };
}

/**
 * 一次读多份复习材料（定时复习每一两个小时出一轮）：按轮次从早到晚，一份一份对，前面写进去的后面算“写过”。
 * docs = [{ md, name }]；返回 { files: [{ name, round, adds, dup, unmatched }], adds: 全部要写的（带 round） }。
 */
function matchCaveatsMany(resume, docs) {
  const work = JSON.parse(JSON.stringify(resume));
  const roundNo = (d) => { const m = parseCaveats(d.md, d.name).round.match(/^第 (\d+) 轮$/); return m ? +m[1] : Infinity; };
  const order = docs.map((d, i) => ({ d, i, n: roundNo(d) })).sort((a, b) => a.n - b.n || a.i - b.i).map((x) => x.d);
  const files = [];
  const adds = [];
  order.forEach((d) => {
    const res = matchCaveats(work, d.md, d.name);
    res.adds.forEach((a) => { const it = getPath(work, a.base); it.memo = it.memo.trim() ? `${it.memo.trim()}\n${a.line}` : a.line; });
    files.push({ name: d.name, round: res.round, adds: res.adds, dup: res.dup, unmatched: res.unmatched, toDrill: res.toDrill });
    adds.push(...res.adds.map((a) => Object.assign({ round: res.round }, a)));
  });
  return { files, adds };
}

/* ---------- 复习材料里的模拟面试题 → 复习题（练习卡） ----------
 * 定时复习每轮有 3 道模拟面试题（30 秒讲法、完整答案、连环追问、精炼要点）和一组“常见问答速记”。
 * 光读一遍记不住：收进来当练习卡——先出声答，再翻面看 30 秒讲法和要点，打分，按间隔复习再见。
 * 认的写法：“## 二、模拟面试题…”下面每个“### Q1｜方向：题目” / “### Q1（方向）：题目” / “### 题 1｜方向”（题目在下一行加粗）；
 * 小节标题是 #### 或整行加粗的“30 秒讲法 / 30 秒版 / 完整答案 / 详细答案 / 连环追问 / 精炼要点”；
 * “常见问答速记”下面的“- **问题？** 答案”。 */
const DRILL_PART_RE = /^(30\s*秒(?:讲法|版|回答)?|完整答案|详细答案|参考答案|连环追问|追问|精炼要点|要点|考察点?|自知|证据表)/;
const unquote = (t) => str(t).replace(/\*\*/g, '').replace(/`/g, '').trim().replace(/^[“"「]+/, '').replace(/[”"」]+$/, '').trim();
function parseDrills(md, fileName) {
  const text = str(md).replace(/^\uFEFF/, '').replace(/\r/g, ''); // Windows 记事本存的 UTF-8 开头带 BOM：不去掉的话第一行的“# 标题”认不出
  const round = parseCaveats(text, fileName).round;
  const items = [];
  let inMock = false; // 在“模拟面试题”这一节里
  let mode = ''; // 'q'：一道模拟题里；'quick'：问答速记里
  let cur = null; // 当前这道模拟题
  let part = 'body';
  const finish = () => {
    if (!cur) return;
    const pick = (k) => cur.parts[k].map((l) => l.replace(/^\s*>\s?/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim(); // 引用块的“> ”去掉
    const brief = pick('brief');
    const points = pick('points');
    let body = pick('body');
    // 标题里没有题目、或只是个题名（“题 2｜大模型：KV Cache 与前缀缓存”）：用下面那句加粗的问句
    if (!cur.q || !/[？?]/.test(cur.q)) {
      const m = body.match(/^\*\*([^*]{6,300}[？?][”"」]?)\*\*\s*$/m) || (!cur.q && (body.match(/^\*\*([^*]{6,300})\*\*\s*$/m) || body.match(/^(.{6,300}[？?])\s*$/m)));
      if (m) { if (cur.q) cur.topic = `${cur.topic} · ${cur.q}`; cur.q = unquote(m[1]); body = body.replace(m[0], '').trim(); }
    }
    const clipText = (t, n) => (Array.from(t).length > n ? `${Array.from(t).slice(0, n).join('')}…` : t);
    // 背面：30 秒讲法 > 完整答案的开头（都没有就是题目下面那几段）
    // “考察：……”是出题人的说明，不是答案
    const a = brief || clipText(body.replace(/^(?:\*\*)?考察点?(?:\*\*)?[：:][^\n]*\n?/m, '').trim(), 600);
    const bare = (t) => t.replace(/\*\*/g, '').replace(/`/g, ''); // 练习卡是纯文本：加粗、代码标记去掉
    if (cur.q && Array.from(cur.q).length >= 6) items.push({ kind: 'mock', topic: cur.topic, q: cur.q, a: bare(a), points: bare(points), follow: cur.follow });
    cur = null;
  };
  let lastFollow = null;
  let fence = false; // 代码块里的“## 标题”不是标题（第 02 轮的答案里贴了一段摘要模板）
  text.split('\n').forEach((line) => {
    if (/^\s*```/.test(line)) { fence = !fence; if (cur && part !== 'follow' && part !== 'skip') cur.parts[part].push(line); return; }
    if (fence) { if (cur && part !== 'follow' && part !== 'skip') cur.parts[part].push(line); return; }
    const h = line.match(/^(#{2,4})\s+(.*)$/);
    // 整行加粗的小节名：“**连环追问**”“**参考答案**（约 2 分钟）”“**30 秒版**：”
    const boldPart = line.match(/^\*\*([^*]{2,30})\*\*\s*(?:[（(][^）)]{0,20}[）)])?\s*[：:]?\s*$/);
    if (h && h[1] === '##') { finish(); inMock = /模拟|面试题/.test(h[2]); mode = ''; return; }
    if (h && h[1] === '###') {
      finish();
      mode = '';
      if (/常见问答|问答速记/.test(h[2])) { mode = 'quick'; return; }
      if (!inMock) return;
      const m = h[2].match(/^(?:Q|题)\s*\d+\s*(?:[｜|]\s*(.+)|[（(]([^）)]+)[）)]\s*[：:]\s*(.+))$/);
      if (!m) return;
      let topic = '';
      let q = '';
      if (m[1]) { const k = m[1].search(/[：:]/); if (k > 0 && Array.from(m[1].slice(k + 1)).length >= 6) { topic = m[1].slice(0, k); q = m[1].slice(k + 1); } else topic = m[1]; } else { topic = m[2]; q = m[3]; }
      cur = { topic: unquote(topic), q: unquote(q), parts: { body: [], brief: [], points: [] }, follow: [] };
      mode = 'q';
      part = 'body';
      lastFollow = null;
      return;
    }
    // 速记：“- **问题？** 答案”
    if (mode === 'quick') {
      const m = line.match(/^\s*[-*]\s+\*\*(.+?)\*\*\s*(.*)$/);
      if (m && /[？?]$/.test(m[1].trim()) && m[2].trim()) items.push({ kind: 'quick', topic: '问答速记', q: unquote(m[1]), a: m[2].replace(/\*\*/g, '').replace(/`/g, '').trim(), points: '', follow: [] });
      return;
    }
    if (!cur) return;
    const label = (h && h[1] === '####' ? h[2] : boldPart ? boldPart[1] : '').trim();
    if (label && DRILL_PART_RE.test(label)) {
      part = /^30/.test(label) ? 'brief' : /追问/.test(label) ? 'follow' : /要点/.test(label) ? 'points' : /^(完整|详细|参考)/.test(label) ? 'body' : 'skip';
      lastFollow = null;
      return;
    }
    if (part === 'skip' || /^---+\s*$/.test(line)) return;
    if (part === 'follow') {
      // 追问的两种写法：“1. **“问题？”**  答法……” / “- **追问 1：问题？**  答法……”；
      // 第 11 轮是整行加粗的“**Q1-1：问题？**”，下面“- **详细答案**：…”“- **要点**：…”（要点更短，优先当答案）
      const lead = /^(?:追问\s*\d*|Q\d+-\d+)\s*(?:[（(][^）)]*[）)])?\s*[：:]\s*/;
      const own = line.match(/^\*\*(.{4,300}?)\*\*\s*$/);
      const m = line.match(/^\s*(?:\d+[.、)]|[-*])\s+\*\*(.+?)\*\*\s*[：:]?\s*(.*)$/);
      if (own && (/[？?”]$/.test(own[1].trim()) || lead.test(own[1]))) {
        lastFollow = { q: unquote(own[1].replace(lead, '')), a: '', key: '' };
        cur.follow.push(lastFollow);
      } else if (m && lastFollow && /^(详细答案|答案|参考答案|回答|答|要点|精炼要点)$/.test(m[1].trim())) {
        if (/要点/.test(m[1])) { lastFollow.key = m[2].trim(); } else lastFollow.a = `${lastFollow.a} ${m[2].trim()}`.trim();
      } else if (m) {
        lastFollow = { q: unquote(m[1].replace(lead, '')), a: m[2].trim(), key: '' };
        cur.follow.push(lastFollow);
      } else if (lastFollow && line.trim()) lastFollow.a = `${lastFollow.a} ${line.trim()}`.trim();
      return;
    }
    cur.parts[part].push(line);
  });
  finish();
  items.forEach((it) => {
    it.follow = it.follow.slice(0, 12).map((f) => {
      const a = (f.key || f.a).replace(/\*\*/g, '').replace(/`/g, '').trim();
      return { q: f.q, a: Array.from(a).slice(0, 220).join('') + (Array.from(a).length > 220 ? '…' : '') };
    });
  });
  // 这一轮“本轮先看：口径”里点名某道题的（“Q2 的 KV 数字按公开 config 算”），挂到那道模拟题上
  const mocks = items.filter((it) => it.kind === 'mock');
  parseCaveats(text, fileName).items.forEach((c) => {
    const m = c.match(DRILL_NOTE_RE);
    const d = m && mocks[+m[1] - 1];
    if (d) (d.notes || (d.notes = [])).push(c);
  });
  // 不是定时复习的格式（没有“模拟面试题”小节、也没有问答速记）：按项目面经 / 面试复盘读
  if (!items.length) return parseBank(text, fileName);
  return { round, items };
}

/* ---------- 项目面经 / 面试复盘：深挖题和面试官问过的原题 ----------
 * 面经（/project-guide 生成的“面经-某项目.md”这类）每段经历几十上百道深挖题，三种写法：
 *   ### J01｜Caffeine + Redis + MySQL 的读顺序是什么？【极高｜调用链】   下面“**结论先行**：…**连环追问**：A → B → C？**待核**：…”
 *   **S02【极高】固定工作流为什么要改成 Agent？** 结论：…STAR：…追问①…？②…？收尾：…    （整段写在一行里）
 *   **Q1. 用一分钟介绍一下这个项目。**（高频）   下面“> 口播：…”，再“- 追问 1：…？”“  > 口播：…”
 * 面试复盘（“快手一面专项复盘”）：“现场提问清单”表里是面试官的原话（| Q1 | 请先做一下自我介绍。 | 当场暴露的问题 |），
 *   下面“### Q1 自我介绍”里有“**重答**：…”——收成真题，背面先看上次现场暴露的问题。
 * 每道题记下题库名、优先级（极高 / 高频 = 3，高 / 压力 = 2，中 = 1，低 = 0，没标 = 1）和它在哪一节。
 */
const BANK_H_RE = /^([A-Z]{1,2}\d{1,3}|Q\d{1,3})\s*[｜|.．、:：]\s*(.+)$/; // 三级标题的文字
const BANK_Q_RE = /^\*\*\s*([A-Z]{1,2}\d{1,3}|Q\d{1,3}|[^*\s]{0,6}\s?追问\s*\d{1,2})\s*(?:【([^】]{0,24})】)?\s*(?:主问\s*[：:]|[｜|.．、:：])?\s*([^*]{6,300}?)\s*\*\*\s*(.*)$/;
const BANK_LABEL_RE = /(?:\*\*)?(结论先行|口播答案|第一人称(?:口播|答法)|\d+\s*秒(?:口播|版)|重答(?:[（(][^）)]{0,12}[）)])?|参考答案|连环追问|追问准备|隐藏加分细节|现场问题|修正点|待核|反例|证据|收尾|关键词|结论|口播|答法|STAR)(?:\*\*)?\s*[：:]\s*|追问(?=[\u2460-\u2473])/g;
function bankPri(tag) {
  const t = str(tag);
  if (/极高|高频|必问/.test(t)) return 3;
  if (/高|压力/.test(t)) return 2;
  if (/中/.test(t)) return 1;
  if (/低/.test(t)) return 0;
  return 1;
}
/** 练习卡是纯文本：加粗、代码、链接标记去掉（链接留文字）。 */
function bankClean(t) {
  return str(t).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '').replace(/`/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
/** 题库名：文件名去掉“面经-”和“专项复盘…/知识库…”；文件名不像题库名时用一级标题“｜”前面那段。 */
function bankName(fileName, title) {
  const f = str(fileName).replace(/\.[^.]+$/, '').replace(/^面经[-－_\s]*/, '').replace(/(?:专项)?复盘.*$|[-－_]?(?:知识库|题库|面试问题).*$/, '').trim();
  if (f && Array.from(f).length <= 16) return f;
  return Array.from(str(title).split(/[｜|]/)[0].trim()).slice(0, 16).join('') || '面经';
}
/** 一段题目正文 → 按“结论：/口播：/连环追问：/待核：/收尾：…”切开。返回 [{ label, text }]，第一段 label 为空（标签前面的话）。 */
function bankSegments(t) {
  const out = [];
  let last = 0;
  let label = '';
  for (const m of str(t).matchAll(BANK_LABEL_RE)) {
    out.push({ label, text: t.slice(last, m.index) });
    label = m[1] || '追问';
    last = m.index + m[0].length;
  }
  out.push({ label, text: t.slice(last) });
  return out.map((x) => ({ label: x.label, text: x.text.trim() })).filter((x) => x.text);
}
/** 连环追问：“A → B → C？”“追问①…？②…？”“Q？——答。Q？——答。”三种写法 → [{ q, a }]。 */
function bankFollows(t) {
  const split = (p) => { const m = p.match(/^(.{2,200}?[？?][”"」]?)\s*[—–-]{1,2}\s*(.+)$/); return m ? { q: unquote(m[1]), a: m[2].trim() } : { q: unquote(p.replace(/[。；;，,]$/, '')), a: '' }; };
  const pieces = str(t).split(/[\u2460-\u2473]|\s*→\s*/).map((x) => x.trim()).filter(Boolean);
  if (pieces.length > 1) return pieces.map(split).filter((f) => Array.from(f.q).length >= 4);
  const out = [];
  str(t).split(/(?<=[。！!；;])/).map((x) => x.trim()).filter(Boolean).forEach((sent) => {
    if (/[？?][”"」]?\s*[—–-]{1,2}/.test(sent) || /[？?][”"」]?$/.test(sent)) out.push(split(sent));
    else if (out.length) out[out.length - 1].a = `${out[out.length - 1].a}${sent}`;
    else if (Array.from(sent).length >= 4) out.push({ q: unquote(sent.replace(/[。；;]$/, '')), a: '' });
  });
  return out.filter((f) => Array.from(f.q).length >= 4);
}
function parseBank(md, fileName) {
  const text = str(md).replace(/^\uFEFF/, '').replace(/\r/g, ''); // Windows 记事本存的 UTF-8 开头带 BOM：不去掉的话第一行的“# 标题”认不出
  const title = ((text.match(/^#\s+(.+)$/m) || [])[1] || '').trim();
  const bank = bankName(fileName, title);
  const items = [];
  const real = new Map(); // 复盘“现场提问清单”：Q1 → { q, diag }
  let section = '';
  let group = '';
  let cur = null;
  let fence = false;
  const cleanHead = (h) => str(h).replace(/^(?:\d+(?:\.\d+)*|[A-Z]|[一二三四五六七八九十]+)[.、．]?\s+/, '').replace(/^[一二三四五六七八九十]+、\s*/, '').replace(/^主题\s*[A-Z\d]+\s*[：:]\s*/, '').replace(/[（(][A-Z]?\d+[^）)]*[）)]\s*$/, '').replace(/\*\*/g, '').trim();
  const finish = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    // 列表写法的追问：“- 追问 1：…？” 下面缩进的“> 口播：…”是它的答法
    const follow = [];
    const body = [];
    let inFollow = false;
    c.lines.forEach((l) => {
      const fm = l.match(/^\s*[-*]\s+(?:\*\*)?追问\s*\d*\s*(?:[（(][^）)]*[）)])?\s*[：:]\s*(.+?)(?:\*\*)?\s*$/);
      if (fm) { follow.push({ q: unquote(fm[1]), a: '' }); inFollow = true; return; }
      if (inFollow) { const x = l.replace(/^\s*>\s?/, '').replace(/^\s*(?:\*\*)?口播(?:\*\*)?\s*[：:]\s*/, '').trim(); if (x) follow[follow.length - 1].a = `${follow[follow.length - 1].a}${x}`; return; }
      body.push(l.replace(/^\s*>\s?/, ''));
    });
    const segs = bankSegments(body.join('\n'));
    const pick = (re) => segs.filter((x) => re.test(x.label)).map((x) => x.text).join('\n');
    let a = pick(/^(结论先行|口播答案|第一人称|\d+\s*秒|重答|参考答案|结论|口播|答法)/);
    if (!a) a = segs.filter((x) => !x.label).map((x) => x.text).join('\n');
    const points = segs.filter((x) => /^(STAR|收尾|关键词|隐藏加分细节|反例|证据|修正点|追问准备)/.test(x.label)).map((x) => `${x.label.replace(/[（(].*$/, '')}：${x.text}`).join('\n');
    const notes = segs.filter((x) => /^(待核|现场问题)/.test(x.label)).map((x) => `${x.label === '现场问题' ? '上次现场：' : '待核：'}${bankClean(x.text)}`);
    segs.filter((x) => /追问$/.test(x.label) && x.label !== '追问准备').forEach((x) => follow.push(...bankFollows(bankClean(x.text))));
    const clip = (t, n) => { const arr = Array.from(bankClean(t).replace(/^“([^“”]*)”$/, '$1')); return arr.length > n ? `${arr.slice(0, n).join('')}…` : arr.join(''); };
    const q = unquote(bankClean(c.q).replace(/\s*【[^】]*】\s*$/, '').replace(/\s*[（(](?:高频|压力题?|必问)[）)]\s*$/, ''));
    if (Array.from(q).length < 6 || !a.trim()) return;
    items.push({
      kind: 'mock', bank, pri: c.pri, real: !!c.real, topic: [c.real ? c.title : group || section, c.kind].filter(Boolean).join(' · '),
      q, a: clip(a, 700), points: clip(points, 500), notes: (c.notes || []).concat(notes).slice(0, 4),
      follow: follow.slice(0, 8).map((f) => ({ q: clip(f.q, 200), a: clip(f.a, 220) })),
    });
  };
  text.split('\n').forEach((line) => {
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) return;
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    // 复盘的“现场提问清单”表：| Q1 | 面试官的原话 | 当场暴露的问题 |
    const row = /提问|问题清单|现场/.test(section) && line.match(/^\|\s*(Q\d{1,3})\s*\|\s*([^|]{4,300}?)\s*\|\s*([^|]*?)\s*\|/);
    if (row) { real.set(row[1], { q: row[2], diag: row[3] }); return; }
    if (/^\s*\|/.test(line)) return; // 别的表格（时序表、证据表）不进卡片
    if (h && h[1].length <= 2) { finish(); section = cleanHead(h[2]); group = ''; return; }
    if (h) {
      finish();
      const hm = h[1] === '###' && h[2].match(BANK_H_RE);
      const rq = h[1] === '###' && h[2].match(/^(Q\d{1,3})\b\s*(.*)$/);
      if (rq && real.has(rq[1])) {
        const r = real.get(rq[1]);
        cur = { q: r.q, pri: 3, real: true, title: rq[2].trim(), kind: '', notes: r.diag.trim() ? [`上次现场：${bankClean(r.diag)}`] : [], lines: [] };
        return;
      }
      if (hm) {
        const tag = (hm[2].match(/【([^】]*)】\s*$/) || [])[1] || '';
        cur = { q: hm[2], pri: bankPri(tag), kind: tag.split(/[｜|]/)[1] || '', lines: [] };
        return;
      }
      group = h[1] === '###' ? cleanHead(h[2]) : group;
      return;
    }
    const bm = line.match(BANK_Q_RE);
    if (bm && /[？?。”"」]$|[吗呢么]$/.test(bm[3].trim())) {
      finish();
      const tail = bm[4] || '';
      const tag = bm[2] || ((tail.match(/^[（(]([^）)]{1,8})[）)]/) || [])[1] || '');
      cur = { q: bm[3], pri: bankPri(tag), kind: (bm[2] || '').split(/[｜|]/)[1] || '', lines: [tail.replace(/^[（(][^）)]{1,8}[）)]\s*/, '')] };
      return;
    }
    if (cur) cur.lines.push(line);
  });
  finish();
  // 没有编号题（不是 /project-guide 那种面经）：按通用写法再读一遍——谁的题库、从哪抄来的面经都能收
  if (!items.length) return { round: bank, items: parseLooseBank(text, title, fileName).map((x) => Object.assign(x, { bank })), bank, title, prep: PREP_DOC_RE.test(`${title} ${str(fileName)}`) };
  return { round: bank, items, bank, title };
}

/**
 * 通用题库 / 面经（不限谁写的、从哪抄来的）三种常见写法：
 *   ① 问答对：“Q：…” / “问：…” / “Q1. …” 一行，下面“A：…” / “答：…”（可以好几行）；
 *   ② 标题就是问题：“### 3. Redis 持久化有哪几种？”，下面是答案；
 *   ③ 面经回忆清单：标题或文件名带“面经 / 一面 / 二面 / 面试题 / 问了…”的小节里，一行一题（“1.自我介绍”“2、项目拷打”“- redis 持久化？”），
 *      缩进的子条目是追问——这种多半没写答案，收成面试真题（“这家真问过”），练的时候先自己答。
 * 不在回忆清单里的列表项，只有以问号结尾的才算题。
 */
const LOOSE_LIST_HEAD_RE = /面经|面试题|面试问题|题目|问题清单|一面|二面|三面|终面|HR\s*面|技术面|笔试|八股|问了|被问|拷打|手撕/i;
/** 回忆清单（某场面试真问过的）：面经、一面二面、被问、拷打…；“面试题 / 八股 / 题目”是题库，一行一题也收，但不算真题。 */
const LOOSE_RECALL_RE = /面经|一面|二面|三面|终面|HR\s*面|技术面|问了|被问|拷打|手撕/i;
/** 自己写的准备稿（“二面准备”“面试话术”“自我介绍与反问”）：标题里有“二面”也不是回忆清单，不算真题。 */
const PREP_DOC_RE = /准备|话术|自我介绍|开场白|攻略|预案/;
/** 这些小节里不是“要我答的题”：反问是我问面试官的，核对 / 边界 / 组合 / 开场是给自己看的。 */
const LOOSE_SKIP_SEC_RE = /反问|想问(?:面试官)?的|问面试官|推荐组合|组合建议|问题组合|选择建议|面试前|核对|准备清单|需要确认|必须想清楚|事实边界|表述边界|结果归属|收尾|结束语|开场|自我介绍|参考材料|链接/;
function parseLooseBank(text, title, file) {
  const items = [];
  let section = '';
  let cur = null;
  let fence = false;
  let skip = false; // 二级小节整段跳过（反问、面试前核对…）
  let skip3 = false; // 三级小节跳过（推荐组合、自然开场…），到下一个标题为止
  const prepDoc = PREP_DOC_RE.test(`${title} ${str(file)}`);
  const recallOf = (t) => (prepDoc ? /被问|问了|现场|回忆|面经/.test(t) : LOOSE_RECALL_RE.test(`${title} ${t}`));
  let listHead = LOOSE_LIST_HEAD_RE.test(title);
  let recall = recallOf('');
  const QA_Q = /^\s*(?:[-*]\s*)?(?:\*\*)?\s*(?:Q|问题?)\s*\d{0,3}\s*[：:.、．]\s*(?:\*\*)?\s*(.{2,300}?)\s*(?:\*\*)?\s*$/i;
  const QA_A = /^\s*(?:[-*]\s*)?(?:\*\*)?\s*(?:A|答案?)\s*\d{0,3}\s*[：:.、．]\s*(?:\*\*)?\s*(.*)$/i;
  // 列表符号后面要有空格：“**个人定位：**…”是加粗，不是列表
  const LIST = /^(\s*)(?:\d{1,3}\s*[.、．)）]\s*|[-*+•·]\s+)(.+)$/;
  const isQ = (t) => /[？?][”"」]?$/.test(t.trim());
  // 清单里像题的一行：问句，或短短一句（“自我介绍”“项目拷打”“redis 持久化”）；
  // 以“；。”收尾的句子、“出勤：确认每周…”这种“标签：一段说明”是要点 / 核对项，不是题
  // （只在自己写的准备稿里这样判；真面经的“项目拷打：讲讲你的缓存是怎么设计的”照收）
  const looksQ = (t) => isQ(t) || !prepDoc || (!/[；;。]$/.test(t.trim()) && !/^[^：:]{1,14}[：:].{12,}/.test(t) && Array.from(t).length <= 40);
  const strip = (t) => bankClean(t).replace(/^(?:\d{1,3}\s*[.、．)）]|[一二三四五六七八九十]+[、.．])\s*/, '').replace(/^[“"「]|[”"」]$/g, '').trim();
  const finish = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    const q = strip(c.q);
    if (Array.from(q).length < 2 || (!c.list && Array.from(q).length < 4)) return;
    const a = bankClean(c.lines.join('\n'));
    if (!c.list && !a) return; // 问答对 / 标题题没写答案的不收（多半是目录）
    const clip = (t, n) => { const arr = Array.from(t); return arr.length > n ? `${arr.slice(0, n).join('')}…` : arr.join(''); };
    items.push({ kind: 'mock', pri: c.real ? 2 : 1, real: !!c.real, topic: section, q, a: clip(a, 700), points: '', notes: [], follow: c.follow.slice(0, 8).map((f) => ({ q: clip(strip(f), 200), a: '' })) });
  };
  str(text).split('\n').forEach((line) => {
    if (/^\s*```/.test(line)) { fence = !fence; return; }
    if (fence) { if (cur && !cur.list) cur.lines.push(line); return; }
    if (/^\s*\|/.test(line) || /^#\s/.test(line)) return;
    const h = line.match(/^#{2,6}\s+(.*)$/);
    if (h) {
      finish();
      const t = bankClean(h[1]);
      const level = h[0].match(/^#+/)[0].length;
      // 二级标题换小节；三级以下的“推荐组合 / 自然开场”只跳过它自己那一小段
      if (level <= 2) skip = LOOSE_SKIP_SEC_RE.test(t) && !/被问|问了|现场提问|追问/.test(t);
      skip3 = level > 2 && !skip && LOOSE_SKIP_SEC_RE.test(t) && !isQ(t);
      if (skip || skip3) return;
      if (isQ(t)) { cur = { q: t, lines: [], follow: [] }; return; }
      section = strip(t);
      listHead = LOOSE_LIST_HEAD_RE.test(`${title} ${t}`) && !(prepDoc && !/被问|问了|现场|面经|题/.test(t));
      recall = recallOf(t);
      return;
    }
    if (skip || skip3) return;
    const qa = line.match(QA_Q);
    if (qa && !QA_A.test(line)) { finish(); cur = { q: qa[1], lines: [], follow: [] }; return; }
    const an = line.match(QA_A);
    if (an && cur && !cur.list) { cur.lines.push(an[1]); return; }
    const li = line.match(LIST);
    // 回忆清单 / 题目清单：一行一题；缩进的是它的追问
    if (li && (!cur || cur.list)) {
      const indent = li[1].replace(/\t/g, '    ').length;
      const t = bankClean(li[2]);
      if (cur && cur.list && indent > cur.indent) { cur.follow.push(t); return; }
      if ((listHead && looksQ(t)) || isQ(t)) { finish(); cur = { q: t, lines: [], follow: [], list: true, real: recall, indent }; return; }
      if (cur && cur.list) { finish(); return; }
    }
    // 清单里不带序号、但以问号结尾的一行
    if (!li && listHead && (!cur || cur.list) && isQ(line) && !/^\s*>/.test(line)) { finish(); cur = { q: line.trim(), lines: [], follow: [], list: true, real: recall, indent: 0 }; return; }
    if (cur && !cur.list) cur.lines.push(line);
  });
  finish();
  return items;
}
/** 口径条目里讲某道模拟题的：“Q1 的…”“Q3 本机实测…”“Q2：…”。 */
const DRILL_NOTE_RE = /^Q\s*([1-9])(?!\d)(?=\s*(?:的|本机|里|中|讲|这|那|[：:（(【\s]))/;
/** 题目的 id：去掉空格、标点后的文字算一个短哈希（同一道题换个引号、多个空格还是同一题）。 */
function drillId(q) {
  const t = caveatNorm(q).replace(/[，。？?！!、：:；;（）()]/g, '');
  let h = 2166136261;
  for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return `drill_${h.toString(36)}`;
}
/**
 * 几份复习材料 → 要新收进来的复习题：{ files: [{ name, round, mock, quick, dup }], adds: [...] }。
 * 已有的（同一 id）跳过；题目引了简历原句的，挂到那条要点（bulletId），练习时把要点和口径一起给你看。
 */
function drillsFrom(resume, existing, docs) {
  const have = new Set((existing || []).map((d) => d.id));
  const bullets = bulletIndex(resume).concat(lineIndex(resume));
  const entryHints = new Map();
  const files = [];
  const adds = [];
  const fill = []; // 已有的题补上口径：[{ id, notes }]
  const roundNo = (r) => { const m = String(r).match(/^第 (\d+) 轮$/); return m ? +m[1] : Infinity; };
  const entries = caveatEntryIndex(resume);
  docs.map((d) => ({ d, p: parseDrills(d.md, d.name) })).sort((x, y) => roundNo(x.p.round) - roundNo(y.p.round)).forEach(({ d, p }) => {
    const f = { name: d.name, round: p.round, mock: 0, quick: 0, dup: 0, bank: p.bank || '', real: 0, top: 0, prep: !!p.prep };
    // 面经：文件名 / 一级标题点名了哪段经历（“面经-某项目”“某公司 购物 Agent 实习｜…”），这个题库就挂到那段；点名好几段、一段都没有的不挂
    const own = p.bank ? entries.filter((x) => x.names.some((w) => caveatNameIn(w, `${d.name}\n${p.title || ''}`))) : [];
    const entry = own.length === 1 ? own[0] : null;
    if (entry) f.entry = entry.org;
    p.items.forEach((it) => {
      // 准备稿：同一句“你有什么不足？”给不同公司备的答法不一样，按公司各收一道
      const id = p.prep ? drillId(`${p.bank} ${it.q}`) : drillId(it.q);
      if (have.has(id)) {
        f.dup += 1;
        const old = (existing || []).find((x) => x.id === id);
        if (old && !(old.notes || []).length && (it.notes || []).length) fill.push({ id, notes: it.notes });
        return;
      }
      have.add(id);
      // 题目引了简历原句（≥4 个字：“学习”会落在“视频学习”里）才挂到那条
      const hit = caveatTarget(it.q, bullets, entryHints);
      const linked = hit && hit.hitQuotes.some((q) => Array.from(q).length >= 4);
      // 自己写的准备稿（某家公司的“自我介绍与反问 / 二面准备”）：题和答法都是自己备的，标“准备稿”，不冒充面经、真题
      const extra = it.bank ? { src: `${it.real ? '真题' : p.prep ? '准备稿' : '面经'} · ${it.bank}`, entryId: entry ? entry.e.id : '' } : { src: p.round };
      adds.push(Object.assign({ id, bulletId: linked ? hit.b.id : '', at: Date.now() }, it, extra));
      f[it.kind] += 1;
      if (it.real) f.real += 1;
      if (it.bank && it.pri >= 3) f.top += 1;
    });
    files.push(f);
  });
  return { files, adds, fill };
}
/**
 * 复习题的练习卡：到期的、上次答得差的先来，再是没练过的（新一轮的在前：口径以最新一轮为准），练熟了还没到期的不出。
 * opts: { src: 只练这一轮, max: 最多几张 }。
 */
function drillCards(drills, practice, now, opts = {}) {
  const pr = practice || {};
  const roundNo = (r) => { const m = String(r).match(/(\d+)/); return m ? +m[1] : 0; };
  const cards = [];
  (drills || []).forEach((d, i) => {
    if (opts.src && d.src !== opts.src) return;
    const p = pr[d.id];
    const rv = reviewState(p, now);
    if (!opts.src && rv && !rv.due) return; // 没到复习时间
    const [w, why] = reviewWeight(p, now);
    const reasons = [`${d.src}${d.kind === 'quick' ? ' · 速记' : ''}`, why];
    let score = w + (d.kind === 'mock' ? 1 : 0);
    if (p && p.score <= 2) score += 2;
    // 面经题：没练过的按优先级排（极高 +1、高 +0.5、中 0、低 −0.5）；面试官真问过的原题 +1（混着练时每组、每块有上限，见下）
    if (d.real) { if (!p) score += 1; reasons.push('面试官问过'); } else if (d.bank && !p) { score += ((d.pri === undefined ? 1 : d.pri) - 1) * 0.5; if (d.pri >= 3) reasons.push('极高频'); }
    cards.push({ key: d.id, kind: 'drill', drill: d, order: -roundNo(d.src) * 100 + i, risk: { score, reasons } });
  });
  cards.sort((a, b) => b.risk.score - a.risk.score || a.order - b.order);
  if (!opts.max) return cards;
  if (opts.src) return cards.slice(0, opts.max);
  // 混着练（不限哪一组）：没练过的题，同一份材料最多占 1/4、同一方向（项目深挖 / 真题 / 定时复习各块）最多占 1/3——
  // 免得一份上百道的面经把整组占满，最新一轮定时复习也能排进来；凑不够再补
  const capSrc = Math.max(2, Math.ceil(opts.max / 4));
  const capArea = Math.max(2, Math.ceil(opts.max / 3));
  const perSrc = new Map();
  const perArea = new Map();
  const out = [];
  const rest = [];
  cards.forEach((c) => {
    if (pr[c.key]) { out.push(c); return; }
    const a = drillArea(c.drill);
    const ns = perSrc.get(c.drill.src) || 0;
    const na = perArea.get(a) || 0;
    if (ns < capSrc && na < capArea) { perSrc.set(c.drill.src, ns + 1); perArea.set(a, na + 1); out.push(c); } else rest.push(c);
  });
  const picked = out.slice(0, opts.max);
  return picked.length < opts.max ? picked.concat(rest.slice(0, opts.max - picked.length)).sort((a, b) => b.risk.score - a.risk.score || a.order - b.order) : picked;
}
/** 混进「开始练习（按风险排序）」的复习题：练过、到了复习时间的都进；没练过的只进 3 道模拟题（最新一轮的先），不把卡组撑满。 */
function deckDrills(drills, practice, now) {
  const pr = practice || {};
  let fresh = 0;
  return drillCards(drills, pr, now).filter((c) => {
    if (pr[c.key]) return true;
    if (c.drill.kind !== 'mock' || fresh >= 3) return false;
    fresh += 1;
    return true;
  });
}
/** 复习题的方向：定时复习每轮固定“Agent × 大模型 × 后端”三道，方向写在题目前面（“Agent · 压力面”“大模型原理”“后端 · 设计”）。 */
const DRILL_AREAS = [['agent', 'Agent'], ['llm', '大模型'], ['backend', '后端'], ['project', '项目深挖'], ['real', '面试真题'], ['prep', '岗位准备稿']];
function drillArea(d) {
  if (!d || d.kind === 'quick') return 'quick';
  if (d.real) return 'real';
  if (d.bank && /^准备稿 · /.test(str(d.src))) return 'prep';
  if (d.bank) return 'project';
  const t = str(d.topic);
  if (/^\s*agent/i.test(t)) return 'agent';
  if (/^\s*(大模型|LLM|模型)/i.test(t)) return 'llm';
  if (/^\s*后端/.test(t)) return 'backend';
  return 'other';
}
/**
 * 复习题和这家 JD 有多相关：题目 + 30 秒讲法 + 要点里提到了几个 JD 要、简历也写了的技术（jdFocus）。
 * 用在“快面试了先练哪几道”：同样到期 / 没练过的，沾 JD 的先来。返回命中的技术名。
 */
const DRILL_TEXT = new WeakMap();
function drillJdHits(d, focus) {
  if (!focus || !focus.length) return [];
  // 题目对象不变、字也没改：沿用同一个“文字对象”，命中结果跟着缓存走
  let c = DRILL_TEXT.get(d);
  if (!c || c.q !== d.q || c.a !== d.a || c.p !== d.points) { c = { q: d.q, a: d.a, p: d.points, b: { label: '', text: `${d.q} ${d.a} ${d.points}` } }; DRILL_TEXT.set(d, c); }
  return jdHits(c.b, focus);
}
/**
 * 面试前一组复习题：按这家 JD 挑——到期的、上次答得差的、和 JD 沾边的先来；三个方向（Agent / 大模型 / 后端）各至少一道，
 * 模拟题优先（面试问的就是这种整段讲的题），最多 max 道。练熟了、还没到期的也可以进（面试前温一遍），但排在后面。
 */
/** 这道题是不是这家公司的（准备稿 / 真题 / 面经的题库名和公司名对得上：“快手电商”↔“快手”，“FunPlus（北京趣加）”↔“FunPlus”）。 */
function drillOfCompany(d, company) {
  const norm = (t) => str(t).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '').toLowerCase();
  const c = norm(company);
  const b = norm(d && d.bank);
  if (Array.from(c).length < 2 || Array.from(b).length < 2) return false;
  return b.includes(c) || c.includes(b);
}
function drillsForJd(drills, practice, focus, now, max = 9, company = '') {
  const pr = practice || {};
  const rows = (drills || []).filter((d) => d.kind === 'mock').map((d, i) => {
    const p = pr[d.id];
    const rv = reviewState(p, now);
    const hits = drillJdHits(d, focus);
    let score = Math.min(3, hits.length) * 2;
    const reasons = [];
    // 下一场就是这家：给这家备的题（准备稿、这家问过的真题）先来
    if (company && drillOfCompany(d, company)) { score += 4; reasons.push(`${company}的${d.real ? '真题' : '准备稿'}`); }
    if (hits.length) reasons.push(`JD 要 ${hits.slice(0, 3).join('、')}`);
    if (!p) { score += 2; reasons.push('还没练过'); }
    else if (p.score <= 2) { score += 4; reasons.push(`上次 ${p.score}/5`); }
    else if (p.score === 3) { score += 2; reasons.push('上次 3/5'); }
    else if (rv && rv.due) { score += 1; reasons.push(`该复习了（上次 ${p.score}/5）`); }
    else reasons.push(`温一遍（上次 ${p.score}/5）`);
    if (d.real) { score += 2; reasons.push('面试官问过'); } else if (d.bank && d.pri >= 3) { score += 1; reasons.push('极高频'); }
    const roundNo = d.bank ? 0 : +(String(d.src).match(/(\d+)/) || [0, 0])[1];
    return { d, i, score, reasons, area: drillArea(d), roundNo };
  }).sort((a, b) => b.score - a.score || b.roundNo - a.roundNo || a.i - b.i);
  const picked = [];
  // 先保证三个方向各一道（各取本方向最高分的），再按分数补满
  DRILL_AREAS.forEach(([k]) => { const x = rows.find((r) => r.area === k && !picked.includes(r)); if (x) picked.push(x); });
  rows.forEach((r) => { if (picked.length < max && !picked.includes(r)) picked.push(r); });
  return picked.slice(0, max).sort((a, b) => b.score - a.score || b.roundNo - a.roundNo)
    .map((r) => ({ key: r.d.id, kind: 'drill', drill: r.d, order: -r.roundNo * 100 + r.i, risk: { score: r.score, reasons: [`${r.d.src}`, ...r.reasons] } }));
}
/** 复习题总览：{ total, due: 到期的, fresh: 没练过的, weak: 上次 ≤3 分的, rounds: [{ src, n, done, avg }], areas: { agent|llm|backend|quick: { n, done, avg, weak } } }。 */
function drillStats(drills, practice, now) {
  const pr = practice || {};
  const by = new Map();
  let due = 0;
  let fresh = 0;
  let weak = 0;
  (drills || []).forEach((d) => {
    const p = pr[d.id];
    const rv = reviewState(p, now);
    if (!p) fresh += 1; else if (rv && rv.due) due += 1;
    if (p && p.score <= 3) weak += 1;
    const g = by.get(d.src) || { src: d.src, n: 0, done: 0, sum: 0, bank: d.bank || '', real: !!d.real, entryId: d.entryId || '', top: 0 };
    g.n += 1;
    if (d.bank && d.pri >= 3) g.top += 1;
    if (p) { g.done += 1; g.sum += p.score; }
    by.set(d.src, g);
  });
  const roundNo = (r) => { const m = String(r).match(/(\d+)/); return m ? +m[1] : 0; };
  const rank = (g) => (g.real ? 2 : g.bank ? 1 : 0);
  const rounds = [...by.values()].map((g) => ({ src: g.src, n: g.n, done: g.done, avg: g.done ? g.sum / g.done : 0, bank: g.bank, real: g.real, entryId: g.entryId, top: g.top }))
    .sort((a, b) => rank(b) - rank(a) || (a.bank ? b.n - a.n : roundNo(b.src) - roundNo(a.src)));
  // 按方向：哪一块练得最少、答得最差，一眼看出短板（面试三块都会问）
  const areas = {};
  (drills || []).forEach((d) => {
    const k = drillArea(d);
    const a = areas[k] || (areas[k] = { n: 0, done: 0, sum: 0, weak: 0 });
    const p = pr[d.id];
    a.n += 1;
    if (p) { a.done += 1; a.sum += p.score; if (p.score <= 3) a.weak += 1; }
  });
  Object.values(areas).forEach((a) => { a.avg = a.done ? a.sum / a.done : 0; delete a.sum; });
  return { total: (drills || []).length, due, fresh, weak, rounds, areas };
}

/* ---------- 口述稿核对：自我介绍、行为面故事里说出口的数字和说法 ----------
 * 面试官最先听到的数字在开场白里，追问也从这里开始。简历正文有体检和备注核对，说出口的稿子也对一遍：
 *   ① 说了简历上已经标了问题的写法：备注 ⚠ 点名的原句（「15.8–23.0s」）、正文里找不到出处的数——简历还没改，嘴上别再说一遍；
 *   ② 说了备注里写着“不要说 / 别讲成「…」”的说法（复习材料最常给的就是这种红线）；
 *   ③ 说了简历和备注里都找不到的数（“7 个市场”）：被问“哪 7 个、怎么来的”之前先想好。
 * 年份、日期、序数（2028 年毕业、第 2 段）不算。只读，不改任何内容。 */
const REDLINE_Q = '[“"「『]([^”"」』\\n]{2,40})[”"」』]';
const REDLINE_RES = [
  new RegExp(`(?:不要|不能|不可|不再|切勿|别|勿|不)(?:再|要)?(?:说|讲|报|提)(?:成|是)?\\s*${REDLINE_Q}`, 'g'),
  new RegExp(`(?:不要|不能|不可|切勿|别|勿|不)[^。；！？\\n“"「『]{0,24}?(?:讲成|说成|当成|讲是|说是)\\s*${REDLINE_Q}`, 'g'),
  new RegExp(`${REDLINE_Q}\\s*(?:是错误说法|这种说法不对|的说法不对|不再用)`, 'g'),
];
/** 一段备注里写着“别这么说”的说法：[{ phrase, line }]。只认 ≥4 个字的（“我设计”“提速”这种短词太容易误伤正常的话）。 */
function memoRedlines(memo) {
  const out = [];
  str(memo).split('\n').forEach((line) => {
    REDLINE_RES.forEach((re) => {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(line)) !== null) {
        const p = m[1].replace(/[…。，,；;、]+$/, '').trim();
        if (Array.from(caveatNorm(p)).length >= 4 && !out.some((x) => x.phrase === p)) out.push({ phrase: p, line: line.trim() });
      }
    });
  });
  return out;
}
/** 稿子里要核对的数：去掉年份、日期、序数、年龄（2028 年、2025-11-25、11 月、第 2 段、大三）。 */
function speechNumbers(text) {
  const t = plain(text)
    .replace(/\d{4}[-./]\d{1,2}(?:[-./]\d{1,2})?/g, ' ')
    .replace(/(?:19|20)\d{2}\s*(?:年|届|级)?/g, ' ')
    .replace(/\d{1,2}\s*月(?:\s*\d{1,2}\s*[日号])?/g, ' ')
    .replace(/第\s*\d+/g, ' ')
    .replace(/\d+\s*(?:岁|年级)/g, ' ');
  return claimNumbers(t);
}
/** 简历里每处写了备注的地方（要点、技能行、整段经历），形状统一成 { org, label, text, rawMemo, base, entry }。 */
function memoHolders(resume) {
  const out = bulletIndex(resume).concat(lineIndex(resume)).map((b) => ({ org: b.org, label: b.label, text: b.text, rawMemo: str(b.rawMemo), base: b.base, entry: false }));
  resume.sections.forEach((s, si) => (s.entries || []).forEach((e, j) => {
    if (!e.hidden && str(e.memo).trim()) out.push({ org: e.org, label: '', text: '', rawMemo: e.memo, base: `sections.${si}.entries.${j}`, entry: true });
  }));
  return out;
}
const rawQuotes = (t) => [...str(t).matchAll(/[“"「『]([^”"」』\n]{2,40})[”"」』]/g)].map((m) => m[1].trim());
/**
 * 一段口述稿（自我介绍 / 行为面故事）和简历、备注对一遍：
 * { numbers: 核对了几个数, unsourced: [数], risky: [{ what, where, base, why }], redlines: [{ phrase, where, base, line }] }。
 * base 是那处备注所在的要点 / 技能行 / 经历（「看备注」用）。
 */
function speechAudit(text, resume) {
  const out = { numbers: 0, unsourced: [], risky: [], redlines: [] };
  if (!str(text).trim() || !resume) return out;
  const said = caveatNorm(text);
  const nums = speechNumbers(text);
  out.numbers = nums.length;
  const idx = speechIndex(resume);
  const riskyNums = new Set();
  // ① 简历上标了问题的写法：备注里还没确认的 ⚠ 点名的原句（≥4 个字），以及正文里在备注口径中找不到出处的数。
  //    同一处问题只列一行（“15.8–23.0s”和“15.8”是一件事）；23 这种口径里有出处的数不算（20.8–23.0s 的上界就是对的）
  idx.flagged.forEach((h) => {
    const groups = new Map(); // why → [what]
    const add = (why, what) => { const g = groups.get(why) || []; if (!g.includes(what)) g.push(what); groups.set(why, g); };
    h.quotes.forEach(({ q, n, why }) => { if (said.includes(n)) add(why, q); });
    h.missing.filter((x) => nums.includes(x)).forEach((x) => {
      riskyNums.add(x);
      const why = h.whyOfNum.get(x) || '这个数在这条要点的备注口径里找不到出处';
      // 已经被同一行点名的原句盖住了（说了“15.8–23.0s”，就不再单列“15.8”）
      if (!(groups.get(why) || []).some((q) => claimNumbers(q).includes(x))) add(why, x);
    });
    groups.forEach((whats, why) => out.risky.push({ what: whats.join('」「'), where: h.where, base: h.base, why }));
  });
  // ② 备注里写着“别这么说”的说法（简历自己就这么写的已经在索引里排除）
  idx.redlines.forEach((r) => { if (said.includes(r.n) && !out.redlines.some((x) => x.phrase === r.phrase)) out.redlines.push({ phrase: r.phrase, where: r.where, base: r.base, line: r.line }); });
  // ③ 简历正文和备注口径里都找不到的数（⚠ / 待核那几行不算出处；【复习提醒】是“怎么讲”，算）。
  //    100 以内的整数带着量词说的（“7 个市场”），出处里也要是同一个量词——“每 7 天”“9/7 验收”里的 7 不是“7 个市场”的出处
  const saidUnits = numUnits(text, true);
  out.unsourced = nums.filter((n) => {
    if (riskyNums.has(n)) return false;
    const u = saidUnits.get(n);
    if (u && /^\d{1,2}$/.test(n)) return !idx.srcUnits.has(`${n}|${u}`);
    return !idx.src.has(n);
  });
  out.unitOf = {};
  saidUnits.forEach((u, n) => { out.unitOf[n] = u; });
  return out;
}
/**
 * 口述稿核对里只跟简历有关的那部分（哪些写法标了问题、哪些说法是红线、哪些数有出处）。
 * 自我介绍和 8 个故事每次重画都要核对一遍：简历和备注没变就不重算（按内容比，不按对象——R() 是原地改的）。
 */
let speechCache = { key: null, idx: null };
function speechIndex(resume) {
  const holders = memoHolders(resume);
  const all = resumeAllText(resume);
  const key = `${all}\u0001${holders.map((h) => `${h.base}\u0002${h.label}\u0002${h.text}\u0002${h.rawMemo}`).join('\u0003')}`;
  if (speechCache.key === key) return speechCache.idx;
  const whereOf = (h) => (h.entry ? `${h.org || '未命名经历'}（整段经历）` : `${h.org} · ${h.label || (h.base.includes('.lines.') ? '技能' : '要点')}`);
  const flagged = [];
  holders.forEach((h) => {
    if (h.entry || !h.rawMemo.trim()) return;
    const au = memoAudit(h.text, h.rawMemo);
    const body = caveatNorm(`${h.label}${h.text}`);
    const open = h.rawMemo.split('\n').filter((l) => MEMO_FLAG_RE.test(l) && !MEMO_ACK_RE.test(l) && memoFlagText(l));
    const quotes = [];
    open.forEach((l) => rawQuotes(l).forEach((q) => {
      const n = caveatNorm(q);
      if (Array.from(n).length >= 4 && body.includes(n)) quotes.push({ q, n, why: memoFlagText(l) });
    }));
    const whyOfNum = new Map();
    au.missing.forEach((x) => { const line = open.find((l) => claimNumbers(l.replace(/（第 \d+ 轮）/g, '')).includes(x)); if (line) whyOfNum.set(x, memoFlagText(line)); });
    if (quotes.length || au.missing.length) flagged.push({ base: h.base, where: whereOf(h), quotes, missing: au.missing, whyOfNum });
  });
  // 简历自己就这么写的不算红线（“上下文压缩”在技能行里是真的，那条红线说的是别把 MyProject 的只传 id 讲成它）
  const resumeBody = caveatNorm(all);
  const redlines = [];
  holders.forEach((h) => memoRedlines(h.rawMemo).forEach(({ phrase, line }) => {
    const n = caveatNorm(phrase);
    if (!resumeBody.includes(n)) redlines.push({ phrase, n, line, where: whereOf(h), base: h.base });
  }));
  const srcText = [all, ...holders.map((h) => h.rawMemo.split('\n').filter((l) => !MEMO_FLAG_RE.test(l)).join('\n'))].join('\n');
  const idx = { flagged, redlines, src: memoNumbers(srcText).set, srcUnits: numUnits(srcText) };
  speechCache = { key, idx };
  return idx;
}
/** 数字后面紧跟的量词 / 单位（“7 个市场”→ 7|个，“1%”→ 1|%，“23 秒”“23s”都是 23|s）。
 * 只认常见量词和单位；“1 和 2”里的“和”不是量词。first：每个数只记第一次出现时的量词，返回 Map。 */
const NUM_UNIT_RE = /(?<![A-Za-z\d.])(\d+(?:\.\d+)?)\s*(毫秒|分钟|小时|ms|min|[sh](?![A-Za-z])|[个次轮段条天周年倍万千人家项篇种层名位台款份行页题道步处组例张秒%％kK×xX])/g;
const NUM_UNIT_SAME = { 毫秒: 'ms', 分钟: 'min', 小时: 'h', 秒: 's', '％': '%', K: 'k', X: 'x', '×': 'x' };
function numUnits(text, first) {
  const t = plain(text).replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1');
  const out = first ? new Map() : new Set();
  NUM_UNIT_RE.lastIndex = 0;
  let m;
  while ((m = NUM_UNIT_RE.exec(t)) !== null) {
    const u = NUM_UNIT_SAME[m[2]] || m[2];
    if (first) { if (!out.has(numKey(m[1]))) out.set(numKey(m[1]), u); } else out.add(`${numKey(m[1])}|${u}`);
  }
  return out;
}
/** 口述稿核对结果 → 给人看的几行：[{ level: 'warn'|'info'|'ok', msg, base }]。 */
function speechIssues(au) {
  const clip = (s, n) => (Array.from(s).length > n ? `${Array.from(s).slice(0, n).join('')}…` : s);
  const out = [];
  au.risky.forEach((r) => out.push({ level: 'warn', base: r.base, msg: `说了「${r.what}」：「${r.where}」这处你在备注里标了问题——${clip(r.why, 60)}` }));
  au.redlines.forEach((r) => out.push({ level: 'warn', base: r.base, msg: `「${r.phrase}」：你在「${r.where}」的备注里写着别这么说` }));
  const withUnit = (n) => { const u = (au.unitOf || {})[n]; return u ? `${n}${/^[\u4e00-\u9fa5]/.test(u) ? ' ' : ''}${u}` : n; };
  if (au.unsourced.length) out.push({ level: 'info', base: '', msg: `${au.unsourced.slice(0, 4).map((n) => `「${withUnit(n)}」`).join('')}${au.unsourced.length > 4 ? ` 等 ${au.unsourced.length} 个数` : ''}在简历和备注里都没找到出处：被问“怎么来的”之前先想好，或把口径补进对应要点的备注` });
  if (!out.length && au.numbers) out.push({ level: 'ok', base: '', msg: `说到的 ${au.numbers} 个数都能在简历或备注里找到出处，也没碰到备注里的红线` });
  return out;
}

/* ---------- 口述演练：录一遍、听一遍、核一遍 ----------
 * 稿子写得再顺，面试是说出来的：实际讲了多久、开口前愣了多久、中间卡在哪、口头禅多不多、语速、说出口的数和简历对不对得上。
 * 录音只在本机（不上传、不保存，关掉窗口就没了，想留可以下载）；浏览器能转写就顺手转成文字，不能的把手机转写的文字贴进来。
 * 这里是纯计算：音量序列 → 停顿；转写文字 → 语速、口头禅、和简历 / 稿子对一遍。
 */
/** “二十三”“一百零五”“两千”“三万五千”→ 数（万以下交给 cnNumber，CN_DIGIT / cnNumber 在 assist.js）；认不出返回 NaN。 */
function cnToNum(t) {
  if (!/^[零〇一二两三四五六七八九十百千万]+$/.test(t)) return NaN;
  const i = t.indexOf('万');
  if (i < 0) return cnNumber(t);
  if (t.indexOf('万', i + 1) >= 0) return NaN;
  const a = t.slice(0, i);
  const b = t.slice(i + 1);
  return (a ? cnNumber(a) : 1) * 10000 + (b ? cnNumber(b) : 0);
}
/**
 * 转写文字里的中文数字换成阿拉伯数字（手机、会议软件的转写常写成“百分之二十三点六”“六分钟降到一分钟”），
 * 这样才能和简历上的 23.6%、6 分钟对上。只换明确是数的：带十百千万 / 小数点的、百分之…、三位以上的“二零二六”；
 * 单个的“一”“两”（一个、统一、两个）、“十分重要”、“千万别”、“一点点”都不动。
 */
function cnNumText(text) {
  const t = str(text);
  return t
    .replace(/百分之([零〇一二两三四五六七八九十百千]+(?:点[零〇一二两三四五六七八九]+)?|\d+(?:\.\d+)?)/g, (m, n) => {
      if (/^\d/.test(n)) return `${n}%`;
      const [a, b] = n.split('点');
      const v = cnToNum(a);
      return Number.isNaN(v) ? m : `${v}${b ? `.${Array.from(b).map((c) => CN_DIGIT[c]).join('')}` : ''}%`;
    })
    .replace(/[零〇一二两三四五六七八九十][零〇一二两三四五六七八九十百千万]*(?:点[零〇一二两三四五六七八九]+)?万?/g, (m, at) => {
      const next = t.slice(at + m.length, at + m.length + 2);
      if (m === '十' && /^分(?!钟)/.test(next)) return m; // 十分重要
      const [intPart, dec] = m.split('点');
      const units = /[十百千万]/.test(intPart);
      if (!units && !dec) {
        // 没有十百千万、也没有小数：三位以上逐位念的（二零二六）才换；
        // 单个数字只在紧跟时长 / 倍数时换（“六分钟降到一分钟”“快两倍”），“一个”“统一”“两个”“三四个”不动
        if (Array.from(m).length >= 3 && Array.from(m).every((c) => c in CN_DIGIT)) return Array.from(m).map((c) => CN_DIGIT[c]).join('');
        if (Array.from(m).length === 1 && /^(?:分钟|秒|毫秒|小时|倍|个百分点)/.test(t.slice(at + 1, at + 5))) return String(CN_DIGIT[m]);
        return m;
      }
      const wan = /万$/.test(intPart) && !/万./.test(intPart);
      const base = wan ? intPart.slice(0, -1) : intPart;
      const v = base ? cnToNum(base) : 1;
      if (Number.isNaN(v)) return m;
      const d = dec ? `.${Array.from(dec.replace(/万$/, '')).map((c) => CN_DIGIT[c]).join('')}` : '';
      const tailWan = (dec && /万$/.test(dec)) || wan;
      return `${v}${d}${tailWan ? '万' : ''}`;
    });
}

/** 口头禅：说多了就是在“想下一句”。嗯 / 呃（额）连读算一次。 */
const FILLER_WORDS = ['然后', '就是', '那个', '这个', '的话', '对吧', '其实', '反正', '怎么说呢', '基本上', '相当于', '嗯', '呃', '额'];
function fillerStats(text) {
  const t = str(text);
  const out = [];
  FILLER_WORDS.forEach((w) => {
    const n = /^[嗯呃额]$/.test(w) ? (t.match(new RegExp(`${w}+`, 'g')) || []).length : t.split(w).length - 1;
    if (n) out.push({ w, n });
  });
  // 呃、额是同一个音
  const e = out.filter((x) => x.w === '呃' || x.w === '额');
  if (e.length === 2) { e[0].n += e[1].n; out.splice(out.indexOf(e[1]), 1); }
  return out.sort((a, b) => b.n - a.n);
}

/**
 * 音量序列（每 stepMs 一个 RMS）→ 什么时候开口、讲了多久、中间停了几次。
 * 阈值按这段录音自己的底噪和音量定（安静的屋子、嘈杂的宿舍都能用）；字和字之间不到 0.35 秒的空当不算停。
 * 返回 { total 录了几秒, start 开口前几秒, speak 从开口到说完几秒, pauses: [{ at 第几秒开始停, len 停了几秒 }]（≥1.5 秒的）, longest, silent 没录到声音 }。
 */
function pauseStats(levels, stepMs = 50) {
  const lv = (levels || []).map(Number).filter((v) => Number.isFinite(v) && v >= 0);
  const n = lv.length;
  const sec = (k) => Math.round((k * stepMs) / 100) / 10;
  const out = { total: sec(n), start: 0, speak: 0, pauses: [], longest: null, silent: false };
  if (n < 10) { out.silent = true; return out; }
  const sorted = [...lv].sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
  const floor = q(0.1);
  const peak = q(0.95);
  if (peak < 0.004) { out.silent = true; return out; }
  // 一直在讲、几乎没静音时，底噪分位也会落到说话音量上：这时用峰值的一半，不能把整段误判成静音
  const th = peak > floor * 1.5 ? Math.max(0.003, floor + (peak - floor) * 0.18) : Math.max(0.003, peak * 0.5);
  const on = lv.map((v) => v > th);
  // 长静音中间孤零零的一下（敲键盘、碰麦克风，不到 0.15 秒、两边各静了 0.5 秒以上）不算开口：否则一次 3 秒的卡壳会被切成两段“不算停”的短停顿
  const blip = Math.max(1, Math.round(150 / stepMs));
  const quiet = Math.round(500 / stepMs);
  const runs = [];
  for (let i = 0; i < n;) { let j = i; while (j < n && on[j] === on[i]) j += 1; runs.push([i, j, on[i]]); i = j; }
  runs.forEach(([a, b, v], k) => {
    if (!v || b - a > blip || k === 0 || k === runs.length - 1) return;
    const before = runs[k - 1];
    const after = runs[k + 1];
    if (before[1] - before[0] >= quiet && after[1] - after[0] >= quiet) for (let x = a; x < b; x++) on[x] = false;
  });
  const first = on.indexOf(true);
  const last = on.lastIndexOf(true);
  if (first < 0) { out.silent = true; return out; }
  out.start = sec(first);
  out.speak = sec(last - first + 1);
  const minPause = Math.round(1500 / stepMs);
  for (let i = first; i <= last;) {
    if (on[i]) { i += 1; continue; }
    let j = i;
    while (j <= last && !on[j]) j += 1;
    if (j - i >= minPause) out.pauses.push({ at: sec(i), len: sec(j - i) });
    i = j;
  }
  out.longest = out.pauses.reduce((m, p) => (!m || p.len > m.len ? p : m), null);
  return out;
}

/**
 * 一次演练的体检：{ stats, rows: [{ level: ok / warn / info, msg }] }。
 * o = { secs 录了几秒（贴文字时为 0）, levels, stepMs, text 说的内容（转写 / 贴的）, draft 稿子, resume, range [下限, 上限, 目标],
 *       finals [{ t 第几秒, text }]（自动转写的分段，用来说“卡在哪句之后”）, prev 上一次的记录 }。
 */
function rehearseReport(o) {
  const [lo, hi, goal] = o.range || [30, 120, 60];
  const ps = o.levels && o.levels.length ? pauseStats(o.levels, o.stepMs || 50) : null;
  const text = str(o.text).trim();
  const said = cnNumText(text);
  const est = text ? speechStats(text).seconds : 0;
  // 实际时长：有录音按“开口到说完”，只贴了文字按正常语速估
  const dur = ps && !ps.silent ? ps.speak : o.secs && !ps ? o.secs : est;
  const units = text ? speechStats(text).units : 0;
  const cpm = text && dur >= 5 ? Math.round(units / (dur / 60)) : 0;
  const fillers = text ? fillerStats(text) : [];
  const fillerN = fillers.reduce((n, f) => n + f.n, 0);
  const stats = { dur, start: ps ? ps.start : 0, pauses: ps ? ps.pauses.length : 0, longest: ps && ps.longest ? ps.longest.len : 0, cpm, fillers: fillerN, estimated: !ps && !o.secs };
  const rows = [];
  if (ps && ps.silent) rows.push({ level: 'warn', msg: '几乎没录到声音：看看麦克风选对了没有、离嘴近一点，再录一遍' });
  if (dur) {
    const how = stats.estimated ? `按正常语速约 ${dur} 秒` : `实际讲了 ${dur} 秒`;
    if (dur > hi) rows.push({ level: 'warn', msg: `${how}，目标约 ${goal} 秒，超了 ${Math.round(dur - goal)} 秒：先砍背景和过程，留结论、你做的事和带数字的结果` });
    else if (dur < lo) rows.push({ level: 'warn', msg: `${how}，目标约 ${goal} 秒，偏短：补一个带数字的结果，或者一句你为什么这样做` });
    else rows.push({ level: 'ok', msg: `${how}，在目标 ${lo}–${hi} 秒里` });
  }
  if (ps && !ps.silent) {
    if (ps.start >= 3) rows.push({ level: 'warn', msg: `开口前愣了 ${ps.start} 秒：第一句背熟，先开口再想后面的` });
    const where = (p) => {
      const seg = (o.finals || []).filter((f) => f.t <= p.at + 1.2).pop();
      const tail = seg ? Array.from(str(seg.text).trim().replace(/[，。,.！？!?\s]+$/, '')).slice(-12).join('') : '';
      return tail ? `（说完「…${tail}」之后）` : '';
    };
    const stuck = ps.pauses.filter((p) => p.len >= 3);
    if (stuck.length) rows.push({ level: 'warn', msg: `卡住 ${stuck.length} 次：${stuck.slice(0, 3).map((p) => `第 ${Math.floor(p.at)} 秒停了 ${p.len} 秒${where(p)}`).join('；')}。回放听听那里在想什么，把那一步写进稿子` });
    else if (ps.pauses.length >= 3) rows.push({ level: 'info', msg: `停顿 ${ps.pauses.length} 次（1.5–3 秒）：换段时停一下没问题，句子中间停就像在现想` });
    else rows.push({ level: 'ok', msg: ps.pauses.length ? `停顿 ${ps.pauses.length} 次，都不长` : '没有明显的停顿' });
  }
  if (cpm && !stats.estimated) {
    if (cpm > 290) rows.push({ level: 'warn', msg: `语速约 ${cpm} 字 / 分钟，偏快（面试里 200–260 比较稳）：说到数字前停半拍，面试官才记得住` });
    else if (cpm < 150) rows.push({ level: 'warn', msg: `语速约 ${cpm} 字 / 分钟，偏慢：多半是边想边说，先把骨架（结论 → 做法 → 结果）背顺` });
    else rows.push({ level: 'ok', msg: `语速约 ${cpm} 字 / 分钟` });
  }
  const perMin = dur ? fillerN / (dur / 60) : 0;
  const many = fillers.filter((f) => f.n >= 3 || /^[嗯呃额]$/.test(f.w));
  if (fillerN >= 4 && (perMin >= 4 || many.length)) rows.push({ level: 'warn', msg: `口头禅 ${fillerN} 个${dur ? `（每分钟约 ${Math.round(perMin)} 个）` : ''}：${fillers.slice(0, 4).map((f) => `「${f.w}」×${f.n}`).join('、')}。想下一句时停半秒，比说“然后”“就是”稳` });
  else if (text) rows.push({ level: 'ok', msg: fillerN ? `口头禅不多（${fillers.slice(0, 3).map((f) => `「${f.w}」×${f.n}`).join('、')}）` : '没听到口头禅' });
  // 说出口的数和说法：和简历、备注对一遍（和自我介绍下面的“开口前核对”同一套规则）
  if (text && o.resume) speechIssues(speechAudit(said, o.resume)).forEach((x) => rows.push({ level: x.level === 'warn' ? 'warn' : x.level === 'ok' ? 'ok' : 'info', msg: x.msg, base: x.base }));
  // 稿子里带的数没说出来：多半是讲着讲着丢了最该说的结果
  if (text && Array.from(text).length >= 20 && str(o.draft).trim()) {
    const have = new Set(speechNumbers(said));
    const lost = speechNumbers(o.draft).filter((n) => !have.has(n));
    if (lost.length) rows.push({ level: 'info', msg: `稿子里的 ${lost.slice(0, 4).map((n) => `「${n}」`).join('')}${lost.length > 4 ? ` 等 ${lost.length} 个数` : ''}这次没说出来：是有意砍掉的就算了，要是最想让面试官记住的结果，下次先说它` });
  }
  // 和上一次比
  const p = o.prev;
  if (p && (p.dur || p.pauses || p.fillers)) {
    const ch = [];
    if (p.dur && stats.dur) ch.push(`时长 ${p.dur}→${stats.dur} 秒`);
    if (ps && !ps.silent && p.pauses !== undefined && !p.estimated) ch.push(`停顿 ${p.pauses}→${stats.pauses} 次`);
    if (text && p.hasText) ch.push(`口头禅 ${p.fillers}→${stats.fillers} 个`);
    if (ch.length) rows.push({ level: 'info', msg: `和上次（${fmtRehAt(p.at)}）比：${ch.join('，')}` });
  }
  return { stats, rows, pauses: ps };
}
function fmtRehAt(at) {
  const d = new Date(at);
  if (!Number.isFinite(d.getTime())) return '上次';
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** 演练记录（只记成绩，不记录音和文字）：lib.rehearsals，所有简历共用，最多留 300 条。 */
const REHEARSE_MAX = 300;
function normRehearsals(raw) {
  const num = (v, max) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(max, Math.round(Number(v) * 10) / 10)) : 0);
  return (Array.isArray(raw) ? raw : []).map((x) => {
    if (!x || typeof x !== 'object' || !Number.isFinite(Number(x.at)) || !str(x.key).trim()) return null;
    return {
      at: Math.round(Number(x.at)), key: str(x.key).slice(0, 120), title: str(x.title).slice(0, 80),
      dur: num(x.dur, 3600), start: num(x.start, 600), pauses: Math.round(num(x.pauses, 999)), longest: num(x.longest, 600),
      cpm: Math.round(num(x.cpm, 999)), fillers: Math.round(num(x.fillers, 9999)), warn: Math.round(num(x.warn, 99)),
      estimated: !!x.estimated, hasText: !!x.hasText,
    };
  }).filter(Boolean).sort((a, b) => a.at - b.at).slice(-REHEARSE_MAX);
}
/** 这件事（key）上一次的演练记录（不含 exceptAt 那次）。 */
function lastRehearsal(list, key, exceptAt) {
  return (list || []).filter((x) => x.key === key && x.at !== exceptAt).sort((a, b) => b.at - a.at)[0] || null;
}

