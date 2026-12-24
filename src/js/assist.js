/* assist.js — AI 改写往返（提示词、回复解析、逐条建议、事实护栏）、旧简历文本导入、面试速览。纯函数。
   不联网、不保存任何密钥：提示词由用户复制给自己选的 AI，回复贴回来后在本机逐条审阅。
   依赖 core / render / checks / journey。 */

const AI_TASKS = {
  polish: { label: '润色表达', limit: 120, text: '润色表达：每条以动作开头，先写做了什么、怎么做的，再写结果；删掉空话和重复，让句子更好读。' },
  jd: { label: '贴合岗位', limit: 120, text: '对照岗位描述调整措辞：在不改事实的前提下，把与岗位相关的内容说得更直接，尽量用岗位描述里的说法；与岗位无关的条目保持原样。' },
  shorten: { label: '压缩篇幅', limit: 90, text: '压缩篇幅：每条尽量缩短到原来的八成以内，保留数字和关键名词，好让整份放进一页。' },
};

const AI_RULES = [
  '只改措辞和语序，不改事实：不新增经历、数字、技术名词、成果和职责范围；原文没有的数字一个都不要加。',
  '所有数字、百分比、专有名词、反引号里的代码名和时间保持原样；“参与”不要改成“负责”“主导”。',
  '关键数字可以用 **加粗**，代码名保留反引号。拿不准的地方保留原文。',
];

function jdLines(resume) {
  const t = resume.target;
  if (!t.jd.trim()) return [];
  return [`目标岗位：${[t.company, t.role].filter(Boolean).join(' · ') || '（未填）'}`, '岗位描述：', t.jd.trim(), '', ...jdAnalysisLines(resume)];
}

/**
 * 工作台自己对这份 JD 的分析，一起发给 AI：AI 只看 JD 原文会去硬凑缺的词、把 RocketMQ 改成 Kafka。
 * 写清哪些已经写到（用 JD 的说法强调）、哪些是同类（保持原名）、哪些没有（不要加）、哪几条最相关（写得更直接）。
 */
function jdAnalysisLines(resume) {
  const m = matchJd(resume, resume.target.jd);
  const core = m.terms.filter((t) => !t.bonus && !t.basic && !t.noise);
  const has = core.filter((t) => t.status === 'covered').map((t) => t.name);
  const alt = core.filter((t) => t.status === 'alt').map((t) => `${t.name}（写了 ${t.via}）`);
  const sim = core.filter((t) => t.status === 'similar').map((t) => `${t.name}（简历写的是 ${t.via}）`);
  const miss = jdGaps(m).filter((t) => t.status !== 'similar' && !t.basic).map((t) => t.name);
  const focus = jdFocus(resume, resume.target.jd);
  const top = bulletIndex(resume).map((b, k) => ({ b, k, n: jdHits(b, focus).length })).filter((x) => x.n).sort((x, y) => y.n - x.n || x.k - y.k).slice(0, 4)
    .map((x) => `${x.b.org} · ${x.b.label || trimTo(plain(x.b.text), 12)}`);
  const out = ['工作台的对照结果（本机按词典算的，供你参考）：'];
  if (has.length) out.push(`- 简历已写到：${has.join('、')}。这些可以换成岗位描述里的说法，写得更直接。`);
  if (alt.length) out.push(`- 岗位写的是“任选其一”、已经满足：${alt.join('、')}。不要为此添加没用过的语言或框架。`);
  if (sim.length) out.push(`- 写了同类：${sim.join('、')}。保持简历原来的技术名，不要改成岗位描述里的词。`);
  if (miss.length) out.push(`- 简历里没有：${miss.join('、')}。没写过的一律不要加，覆盖率不重要，真实更重要。`);
  if (top.length) out.push(`- 和岗位最相关的要点：${top.join('；')}。这几条优先把与岗位相关的部分说清楚。`);
  return out.length > 1 ? out : [];
}

/** 求职阶段与审阅语气上下文：语气只影响措辞风格，不改变事实护栏与证据门槛。 */
function stageToneLines(resume, toneOverride) {
  const out = [];
  const st = resume.target && resume.target.stage && STAGES[resume.target.stage];
  if (st && resume.target.stage) out.push(`求职阶段：${st.label}（${st.hint}）。`);
  const tk = REVIEW_TONES[toneOverride] ? toneOverride : (resume.target && REVIEW_TONES[resume.target.tone] ? resume.target.tone : 'classic');
  const tn = REVIEW_TONES[tk];
  if (tn && tk !== 'classic') out.push(`表达与审阅语气：${tn.label}（${tn.hint}；语气只影响表述风格，绝不放宽事实真实性要求）。`);
  return out;
}

/** 整份简历的改写提示词。联系方式与姓名已脱敏；隐藏的经历不发送；备注不发送。 */
function resumePrompt(resume, taskKey, toneOverride) {
  const task = AI_TASKS[taskKey] || AI_TASKS.polish;
  const rules = AI_RULES.concat([
    '保持结构不变：「## 分区」「### 经历」「- **小标题**：内容」的写法和顺序都不变；不增删分区、经历和要点，小标题可以微调。',
    `每条要点不超过 ${task.limit} 个字。`,
  ]);
  return ['你是一位严谨的中文技术简历编辑。请按要求改写下面这份简历，只输出改写后的完整 Markdown，不要解释，不要放进代码块。', '',
    `任务：${task.text}`, ...stageToneLines(resume, toneOverride), ...(taskKey === 'jd' ? jdLines(resume) : []), '',
    '硬性规则：', ...rules.map((r, i) => `${i + 1}. ${r}`), '',
    // 联系方式对改写没用：打码后的 155****7501 也露了 7 位，整行不发
    // 正文里的链接照发（keepLinks）：脱敏会把它换成“链接已隐藏”，回复贴回来就把真实链接改没了
    '我的简历：', '', resumeMarkdown(resume, { mask: true, noContact: true, keepLinks: true }).trim()].join('\n');
}

/** 单条要点的改写提示词；withMemo 时把备注作为“事实边界”一起发送。 */
function bulletPrompt(resume, base, taskKey, withMemo, toneOverride) {
  const task = AI_TASKS[taskKey] || AI_TASKS.polish;
  const m = base.match(/^sections\.(\d+)\.entries\.(\d+)\.bullets\.(\d+)$/);
  const e = resume.sections[+m[1]].entries[+m[2]];
  const b = e.bullets[+m[3]];
  const lines = ['你是一位严谨的中文技术简历编辑。请改写下面这一条简历要点，只输出改写后的一行，格式为：**小标题**：内容。不要解释，不要给多个版本。', '',
    `任务：${task.text}`, ...stageToneLines(resume, toneOverride), `所在经历：${[e.org, e.role].filter(Boolean).join(' · ')}${e.subtitle ? `（${plain(e.subtitle)}）` : ''}`,
    ...(taskKey === 'jd' ? jdLines(resume) : []), '', `要点原文：${b.label ? `**${b.label}**：` : ''}${b.text}`];
  const facts = memoText(b.memo); // 只发真正写了的内容，不把模板提示语当事实
  if (withMemo && facts) lines.push('', '事实边界（我自己的备注，只用来约束你不要写过头，不要写进要点）：', facts);
  lines.push('', '硬性规则：', ...AI_RULES.map((r, i) => `${i + 1}. ${r}`), `${AI_RULES.length + 1}. 不超过 ${task.limit} 个字。`);
  return lines.join('\n');
}

/* ---------- 解析：要点、标题行、整份简历 ---------- */
const BULLET_MARK = /^\s*(?:[-*+–—](?=\s)|[•·●▪►▶◆■□○◦‣➢➤➣➔✓✔★☆◇▸▹⁃]|\d{1,2}[.、)）](?!\d)|[①②③④⑤⑥⑦⑧⑨⑩])\s*/;
const YM = '(\\d{4})\\s*[.\\/年-]\\s*(\\d{1,2})\\s*月?';
const RANGE_RE = new RegExp(`${YM}\\s*(?:[-–—~～至到－]+)\\s*(?:${YM}|(至今|今|现在|[Pp]resent|[Nn]ow))`);
const SECTION_RE = /^(教育(经历|背景)|实习(经历|经验)|工作(经历|经验)|项目(经历|经验)|课程项目|开源(项目|贡献|经历)|专业技能|技能(特长|清单|证书)?|技术(栈|能力)|个人技能|荣誉(奖项|证书)?|获奖(情况|经历)?|奖项|竞赛(经历|获奖)?|校园(经历|实践)?|社团(经历)?|学生工作|社会实践|实践经历|志愿(服务|经历)|科研(经历)?|论文(发表)?|证书|资格证书|语言能力|自我评价|个人(总结|评价|简介)|其他)$/;
const LINES_RE = /技能|技术栈|技术能力|荣誉|获奖|奖项|证书|语言能力|自我评价|个人(总结|评价|简介)|^(technical )?skills?\b|awards?|honou?rs|certificat|summary|self[- ]evaluation/i;
// 这些“分区”其实是顶部的个人信息：里面的行照样读进姓名、联系方式、求职方向
const PROFILE_SECTION_RE = /^(个人信息|基本信息|联系方式|求职意向)$/;

function splitLabel(body) {
  // **小标题**：内容 或 **小标题：**内容；开头加粗但后面没有冒号的（如“**QPS** 提升…”）不是小标题
  let m = body.match(/^\*\*([^*]{1,20}?)(?:\s*[：:]\*\*|\*\*\s*[：:])\s*(.*)$/);
  if (m && m[2]) return { label: m[1].trim(), text: m[2].trim() };
  // “https://…”“见 http://…”里的冒号不是小标题的冒号
  m = body.match(/^([^：:，。,；;\s*`]{1,14})[：:](?!\/\/)\s*(.+)$/);
  if (m) return { label: m[1].trim(), text: m[2].trim() };
  // 中英混排的小标题中间常有空格（“检索链路 Agent 化：”“受控 Agent 执行：”）：只认全角冒号、16 字以内、最多三处空格
  m = body.match(/^([^：:，。,；;*`\s][^：:，。,；;*`]{0,15})：\s*(.+)$/);
  if (m && (m[1].match(/\s/g) || []).length <= 3 && !/\s$/.test(m[1])) return { label: m[1].trim(), text: m[2].trim() };
  return { label: '', text: body.trim() };
}

// AI 常在正文前加一句客套：“好的！”“以下是改写后的要点：”“改写如下：”。这句不能被当成要点（否则它顶替原文还默认勾选）
// AI 回复正文前的客套和引导句。只认这几类，带数字的、像要点的都不算（“优化检索链路，TTFT 从 32s 降至 24s。”是要点）：
// ① 单独一句应答：好的！/ 当然可以！/ Sure!
// ② 以冒号结尾、冒号后没内容的引导句：以下是改写后的要点：/ 我对这条要点做了如下润色：/ **优化后**：/ Sure! Here's the revised bullet:
// ③ 不带数字的说明句：改写结果如下 / 以下是润色结果 / 好的，我来帮你润色这条要点。
const PRE_START = /^(好的|好|当然|没问题|可以|收到|sure|ok|okay|here|以下|下面|这是|这里是|为你|已为你|我对|我已|我将|我来|根据|按照|改写|修改|优化|润色|压缩|调整)/i;
function isPreamble(raw) {
  const l = str(raw).replace(/^>\s*/, '').replace(/\*\*/g, '').trim();
  if (!l || Array.from(l).length > 40) return false;
  if (/^(好的|好|当然|当然可以|没问题|可以|收到|sure|ok|okay)[！!，,。.~～\s]*$/i.test(l)) return true;
  if (/[：:]$/.test(l) && (PRE_START.test(l) || Array.from(l).length <= 12)) return true;
  return PRE_START.test(l) && !/\d/.test(l) && !/[：:]./.test(l) && /(如下|结果|版本|帮你|为你|改写后|润色后|修改后|优化后|这条要点|这段|这份简历)/.test(l);
}

/**
 * AI 回复的“外壳”：整份简历放在代码块里时只取代码块里的；正文后面的“修改说明 / 主要改动 / 希望对你有帮助”不是简历，
 * 不切掉会被接到最后一条要点后面、还默认勾选。引用块的“> ”也去掉。
 */
const REPLY_TAIL_RE = /^\s*[#>*\s]*(修改说明|改动说明|修改要点|主要修改|主要改动|改写说明|优化说明|调整说明|说明\s*[:：]|注\s*[:：]|备注\s*[:：]|以上(?:是|为|就是)|希望(?:对你|这份|以上|能)|祝(?:你|您)|加油|good luck|如(?:果)?(?:还)?需要|需要我|notes?\s*[:：]|changes?\s*[:：])/i;
function replyBody(text) {
  const t = str(text).replace(/\r/g, '').replace(/^\s*>\s?/gm, '');
  const fence = t.match(/```[^\n]*\n([\s\S]*?)\n\s*```/);
  if (fence && fence[1].split('\n').filter((l) => l.trim()).length >= 5) return fence[1];
  const lines = t.split('\n');
  let seen = false; // 至少出现过标题或要点之后，才认“说明”是正文之后的尾巴
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(#{1,6}\s|[-*•]\s|\d{1,2}[.、]\s)/.test(lines[i]) && !REPLY_TAIL_RE.test(lines[i])) seen = true;
    else if (seen && REPLY_TAIL_RE.test(lines[i])) return lines.slice(0, i).join('\n');
  }
  return t;
}
// AI 给了几个版本：“版本一（简洁）：…”“方案 2：…”“Option A:”——去掉前缀，取第一个版本
// 版本号后面必须紧跟括号说明、分隔符、加粗或行尾：“版本一致性校验”“方案一键部署”“版本1.2 升级”是正文，不是版本前缀
const VERSION_RE = /^(?:推荐|建议)?(?:版本|方案|选项|写法|改法|option|version)\s*(?:(?:[一二三四五六]|[1-6](?![\d.])|[A-Fa-f](?![A-Za-z]))\s*(?:[（(][^)）]{0,12}[)）])?\s*(?:[：:.、)）-]|(?=\*\*)|$)|[（(][^)）]{0,12}[)）]\s*[：:]?|[：:])\s*/i;

/** AI 对单条要点的回复：跳过客套话和版本号，取第一行有效内容，拆出小标题。 */
function parseBulletReply(text) {
  // “**版本一**：…”“**版本一：** …”：只有真是版本前缀时才去掉开头的加粗；“**方案设计**：…”是小标题，不动
  const dropVersion = (l) => { const v = l.replace(/^\*\*/, ''); return VERSION_RE.test(v) ? v.replace(VERSION_RE, '').replace(/^\*\*(?=\s|[：:])\s*[：:]?\s*/, '') : l; };
  const line = replyBody(text).split('\n').map((l) => dropVersion(l.trim().replace(BULLET_MARK, '')).trim())
    .filter((l) => l && !/^```/.test(l) && !/^(改写|修改)(后|结果)?[：:]?$/.test(l) && !isPreamble(l))[0] || '';
  return splitLabel(line.replace(BULLET_MARK, '').replace(/^(改写后|修改后|改写)[：:]\s*/, '').trim());
}

function parseHeader(text) {
  let t = text.replace(/^#{1,6}\s*/, '').replace(/^\*\*(.*)\*\*$/, '$1').trim();
  let start = '';
  let end = '';
  const m = t.match(RANGE_RE);
  if (m) {
    start = `${m[1]}.${m[2].padStart(2, '0')}`;
    end = m[3] ? `${m[3]}.${m[4].padStart(2, '0')}` : '至今';
    t = t.slice(0, m.index) + t.slice(m.index + m[0].length);
  }
  t = t.replace(/[（(]\s*[)）]/g, '').replace(/\s*[|｜·,，]\s*$/, '').trim();
  const parts = t.split(/\s*[·|｜]\s*|\s{2,}|\t/).map((s) => s.trim()).filter(Boolean);
  return { org: parts[0] || '', role: parts.slice(1).join(' · '), start, end };
}

// 英文 / 双语简历的分区标题
const EN_SECTION_RE = /^(education(al background)?|(work|internship|professional|research|project)\s+experiences?|experiences?|internships?|projects?|skills?|technical skills|skills? (&|and) (tools|interests)|awards?|honou?rs?(\s*(&|and)\s*awards?)?|certificat(e|ion)s?|publications?|activities|campus (activities|experience)|summary|self[- ]evaluation)$/i;
function sectionTitleOf(row) {
  const h = row.match(/^\s*##\s+(.+)$/);
  if (h) return h[1].replace(/\*\*/g, '').trim();
  // 去掉加粗、结尾冒号，和开头的编号 / 装饰（“二、”“2.”“■”）——Word 模板常这么写分区标题
  const t = row.trim().replace(/\*\*/g, '').replace(/[：:]\s*$/, '')
    .replace(/^(?:[一二三四五六七八九十]{1,2}\s*[、.．]|\d{1,2}\s*[、.．](?!\d)|[■□◆◇●▶►▪])\s*/, '').trim();
  const br = t.match(/^[【\[](.{2,10})[】\]]$/);
  if (br) return br[1].trim();
  // 双语标题（“专业技能 Skills”“实习经历 / Internship”）：中文部分是分区名就认，标题照原样保留
  const cn = t.replace(/\s*[/｜|]?\s*[A-Za-z][A-Za-z &/-]*$/, '').replace(/\s+/g, '');
  if (cn && cn.length <= 8 && SECTION_RE.test(cn)) return t === cn || /[A-Za-z]/.test(t) ? t.replace(/\s{2,}/g, ' ') : cn;
  return t.length <= 32 && EN_SECTION_RE.test(t) ? t : null;
}

const ITALIC_RE = /^\*([^*].*[^*])\*$|^_([^_].*[^_])_$/;
// 句号类结尾才算写完；以 ）」” 结尾的可能还没完（PDF 常在“（联合迭代）”后折行）
const OPEN_END = (t) => !/[。；;.!?！？]$/.test(t.trim());
const SOFT_END = (t) => /[）)」”]$/.test(t.trim());
// 经历内部的小标签行：“技术栈：”“项目职责：”不是新的分区
const SUB_LABEL_RE = /^(技术栈|技术|技术能力|项目职责|职责|主要职责|个人职责|工作职责|主要工作|工作内容|负责功能|负责内容|负责模块|主要贡献|个人贡献|项目描述|项目简介|项目介绍)$/;
const TECH_LABEL_RE = /^(技术栈|技术|技术能力)$/;
// 没认出来的短行要以这些词结尾，才当成分区标题（“社会实践”“作品集”），公司名、学校名、“主修课程”不算
const SECTION_TAIL_RE = /(经历|经验|实践|技能|证书|奖项|荣誉|获奖|评价|总结|作品|作品集|成果|活动|爱好|特长|意向)$/;

const onlyDate = (r) => RANGE_RE.test(r) && r.replace(RANGE_RE, '').replace(/[\s|｜·（）()]/g, '') === '';

function isHeaderRow(r, next, prev) {
  if (RANGE_RE.test(r)) return true;
  if (/^[^：:]{1,8}[：:]\s*\S/.test(r)) return false; // “技术栈：Java…”“职责：…”是标签行，不是经历标题
  const n = (next || '').trim();
  if (n && onlyDate(n) && Array.from(r).length <= 40) return true; // 时间单独占一行的排版
  if (prev && OPEN_END(prev.text) && !SOFT_END(prev.text)) return false; // 上一条没写完：多半是 PDF 折行
  // 公司 / 学校单独一行，下一行是“岗位 + 时间”
  if (n && RANGE_RE.test(n) && !BULLET_MARK.test(n) && Array.from(r).length <= 30 && !/[。；，,;：:]$/.test(r)) return true;
  if (Array.from(r).length > 40 || /[。；，,;]$/.test(r) || /^\*\*.*\*\*$/.test(r)) return false;
  return !!n && (BULLET_MARK.test(n) || ITALIC_RE.test(n) || (/[|｜]/.test(n) && n.length < 120));
}

/**
 * 把一段简历文字（本工具导出的 Markdown、AI 的回复、从 Word / PDF 复制的文本）解析成简历。
 * 返回 { resume, stats, reason }；reason 非空表示没解析出可用内容。
 */
function parseResumeText(text, layout) {
  const all = str(text).replace(/\r/g, '').split('\n').map((r) => r.replace(/\s+$/, ''))
    .filter((r) => r.trim() && !/^```/.test(r.trim()) && !/^\s*([-=_*])\1{2,}\s*$/.test(r));
  // AI 回复开头的客套话（“以下是改写后的简历：”）不是姓名也不是身份行
  let lead = 0;
  while (lead < all.length && lead < 3 && isPreamble(all[lead].trim())) lead += 1;
  let rows = all.slice(lead);
  // Word 模板常把第一个分区标题排在姓名前面（文档里的顺序和版面不一样）：联系方式出现在前几行、却在分区标题后面时，
  // 把它和它上面那行姓名挪到最前面，不然姓名电话会被当成第一段经历
  const contactAt = rows.findIndex((r, k) => k < 8 && /(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.test(r));
  const titleAt = rows.findIndex((r) => sectionTitleOf(r));
  if (contactAt > 0 && titleAt >= 0 && titleAt < contactAt) {
    const take = [contactAt];
    const prev = rows[contactAt - 1].trim();
    if (contactAt - 1 > titleAt && Array.from(prev).length <= 12 && !/[：:，。|]/.test(prev) && !sectionTitleOf(prev)) take.unshift(contactAt - 1);
    rows = [...take.map((k) => rows[k]), ...rows.filter((_, k) => !take.includes(k))];
  }
  const profile = { name: '', phone: '', email: '', city: '', homepage: '', identity: '', focus: '', photo: '' };
  const sections = [];
  let sec = null;
  let entry = null;
  let last = null;
  let pendingSub = '';
  rows.forEach((raw, i) => {
    const r = raw.trim();
    const title = sectionTitleOf(raw) || (PROFILE_SECTION_RE.test(r.replace(/[：:\s*#【】\[\]]/g, '')) ? '__profile' : null);
    if (title === '__profile') { if (!sections.length) sec = null; return; }
    // 经历里面的“技术栈：”“项目职责：”：不是新分区。技术栈的内容放进副标题，职责类的标签直接跳过
    if (title && sec && sec.kind === 'entries' && entry && /[：:]\s*$/.test(r) && SUB_LABEL_RE.test(title)) { pendingSub = title; return; }
    if (title) {
      sec = { title, kind: LINES_RE.test(title) ? 'lines' : 'entries', entries: [], lines: [] };
      sections.push(sec);
      entry = null;
      last = null;
      return;
    }
    if (!sec) { readProfileRow(profile, r); return; }
    // 经历里单独一行的“负责功能：”“项目职责：”是下面几条要点的小抬头，不是新经历、也不是一条空要点
    const subOnly = r.replace(/\*\*/g, '').match(/^([\u4e00-\u9fa5]{2,6})[：:]\s*$/);
    if (sec.kind === 'entries' && entry && subOnly && SUB_LABEL_RE.test(subOnly[1])) { pendingSub = subOnly[1]; return; }
    const isBullet = BULLET_MARK.test(r) && !/^#/.test(r);
    const body = r.replace(BULLET_MARK, '').trim();
    if (sec.kind === 'lines') {
      const it = splitLabel(body.replace(/^#{3,6}\s*/, ''));
      // 没有项目符号、也没有“类别：”开头，而且上一行没写完：是折行
      if (!isBullet && !it.label && last && OPEN_END(last.text)) { last.text = cnJoin(last.text, body); return; }
      sec.lines.push(last = it);
      return;
    }
    const newEntry = (head) => {
      entry = Object.assign(parseHeader(head), { subtitle: '', note: '', bullets: [], row: i });
      sec.entries.push(entry);
      last = null;
    };
    const isBulletRow = BULLET_MARK.test(r) && !/^#/.test(r);
    if (pendingSub && entry && !isBulletRow) {
      const tech = TECH_LABEL_RE.test(pendingSub);
      pendingSub = '';
      if (tech && !entry.subtitle) { entry.subtitle = r; return; }
    }
    pendingSub = '';
    const h3 = r.match(/^#{3,6}\s+(.+)$/);
    if (h3) { newEntry(h3[1]); entry.md = true; return; }
    if (entry && !entry.bullets.length && onlyDate(r) && !entry.start) { Object.assign(entry, parseHeader(r), { org: entry.org, role: entry.role }); return; }
    // 上一行是公司 / 学校，这一行是“岗位 + 时间”：并成同一段经历
    if (entry && entry.row === i - 1 && !entry.bullets.length && !entry.start && !isBulletRow && RANGE_RE.test(r)) {
      const h = parseHeader(r);
      Object.assign(entry, { role: [entry.role, h.org, h.role].filter(Boolean).join(' · '), start: h.start, end: h.end });
      return;
    }
    const ital = r.match(ITALIC_RE);
    // 经历标题下方紧跟的“业务 | 技术栈”是副标题，不是新的经历
    if (entry && !isBullet && !entry.bullets.length && !entry.subtitle && !RANGE_RE.test(r) && (ital || /[|｜]/.test(r))) {
      entry.subtitle = ital ? (ital[1] || ital[2]).trim() : r;
      return;
    }
    // Markdown 里经历一律用 ### 开头：### 下面、第一条要点之前的普通行是经历说明，不是新经历
    // （“**小标题**：内容”这种写法是要点，只是 AI 漏了 “- ”）
    if (!isBullet && entry && entry.md && !entry.bullets.length && !RANGE_RE.test(r) && !splitLabel(r).label) { entry.note = entry.note ? cnJoin(entry.note, r) : r; return; }
    if (!isBullet && isHeaderRow(r, rows[i + 1], last)) { newEntry(r); return; }
    if (!entry) { entry = { org: '', role: '', start: '', end: '', subtitle: '', note: '', bullets: [] }; sec.entries.push(entry); }
    if (isBullet) { entry.bullets.push(last = splitLabel(body)); return; }
    const lab = splitLabel(r);
    // 技术栈写在同一行（“技术栈：Java、Spring”）：放进副标题
    // 排在“项目简介”后面的也算（Word 模板常见顺序：项目简介 → 技术栈 → 负责功能 → 要点）
    if (lab.label && TECH_LABEL_RE.test(lab.label) && !entry.subtitle && entry.bullets.every((b) => /简介|介绍|描述|背景/.test(b.label))) { entry.subtitle = lab.text; return; }
    // 复制时丢了项目符号、但以“小标题：”开头，且上一条已经写完（或以括号收尾）：是新的一条
    if (lab.label && (!last || !OPEN_END(last.text) || SOFT_END(last.text))) { entry.bullets.push(last = lab); return; }
    // 以逗号、顿号等开头：一定是上一行折过来的
    if (last && /^[，、；：,;。）)」”]/.test(r)) { last.text = cnJoin(last.text, r); return; }
    const shortCjk = /^[\u4e00-\u9fa5]{2,8}[：:]?$/.test(r) && rows[i + 1];
    // 上一条已经写完，这一行又短、以“经历 / 实践 / 证书…”结尾：多半是没认出来的分区标题（“社会实践”），不能拼进上一条
    if (last && !OPEN_END(last.text) && shortCjk && SECTION_TAIL_RE.test(r.replace(/[：:]$/, ''))) {
      sec = { title: r.replace(/[：:]$/, ''), kind: LINES_RE.test(r) ? 'lines' : 'entries', entries: [], lines: [] };
      sections.push(sec);
      entry = null;
      last = null;
      return;
    }
    // 别的短汉字行（“主修课程”）：当成下一行内容的小标题
    if (last && !OPEN_END(last.text) && shortCjk) { entry.bullets.push(last = { label: r.replace(/[：:]$/, ''), text: '' }); return; }
    if (last && OPEN_END(last.text)) { last.text = cnJoin(last.text, r); return; } // PDF 折行续接
    if (last) { entry.bullets.push(last = splitLabel(r)); return; } // 上一条写完了：没项目符号的新一条
    entry.note = entry.note ? cnJoin(entry.note, r) : r;
  });
  const value = normalize({ schema: 1, layout: layout || {}, profile, target: {}, sections }).value;
  const stats = { sections: 0, entries: 0, bullets: 0, lines: 0 };
  if (value) {
    value.sections.forEach((s) => {
      stats.sections += 1;
      if (s.kind === 'lines') stats.lines += s.lines.length;
      else s.entries.forEach((e) => { stats.entries += 1; stats.bullets += e.bullets.length; });
    });
  }
  return { resume: value, stats, reason: value && stats.sections ? '' : '没有识别出分区标题（如“教育经历”“项目经历”“## 实习经历”）' };
}

function readProfileRow(p, r) {
  const h1 = r.match(/^#\s+(.+)$/);
  if (h1) { if (!p.name) p.name = h1[1].replace(/\*\*/g, '').trim(); return; }
  const phone = r.match(/(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}/);
  const email = r.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/);
  const url = r.match(/https?:\/\/[^\s|｜]+/);
  // 脱敏过的联系方式（155****7501、2***@qq.com）也是联系方式行，但不把打码值写回
  const masked = /1\d{2}\*{3,4}\d{4}|[\w*.+-]*\*{2,}[\w*.+-]*@[\w-]+\./.test(r);
  if (phone || email || url || masked) {
    if (phone && !p.phone) p.phone = phone[0].trim();
    if (email && !p.email) p.email = email[0];
    if (url && !p.homepage) p.homepage = url[0];
    // Word 里联系方式常用多个空格 / 制表符隔开（“电话：…    邮箱：…    北京”）
    r.split(/\s*[|｜·•]\s*|\t+|\s{2,}/).forEach((part) => {
      const q = part.replace(/^(城市|现居|所在地|现居地|居住地|地址)[：:]\s*/, '').trim();
      if (!p.city && /^[\u4e00-\u9fa5]{2,6}$/.test(q) && !/电话|邮箱|手机/.test(q)) p.city = q;
    });
    return;
  }
  const body = r.replace(/^\*\*(.+)\*\*$/, '$1').trim();
  // Word 模板顶部常见的“个人简历 / 简历 / Resume”不是姓名
  if (/^(个人)?简历$|^resume$|^curriculum vitae$|^cv$/i.test(body.replace(/\s+/g, ''))) return;
  if (!p.name && Array.from(body).length <= 12 && !/[：:，。|]/.test(body)) { p.name = body; return; }
  if (!p.identity) p.identity = body;
  else if (!p.focus) p.focus = body;
}

/**
 * 从 Word / PDF 复制或读出来的文字：中文标点两边常多出空格（“Python 、 Java”“项目简介： 在…”），
 * 全角空格、不换行空格混在里面。导入前清一下；多个空格 / 制表符留着（“公司    岗位    时间”靠它分栏）。
 */
function cleanPasted(text) {
  return str(text).replace(/[\u3000\u00a0]/g, ' ')
    .replace(/[ \t]*([，、；：。！？）」”》])/g, '$1').replace(/([，、；：。！？（「“《])[ \t]+/g, '$1')
    .replace(/[ \t]+$/gm, '');
}

/* ---------- 事实护栏 ---------- */
// 中文数字 + 量词（七个市场、五种状态、两条链路、二级缓存）也是事实：换算成阿拉伯数字一起比，
// 这样“七个 → 十个”会报，“七个 → 7 个”不会误报
const CN_DIGIT = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const CN_NUM_RE = /([零〇一二两三四五六七八九十百千]+)(?=个|种|条|层|类|项|次|轮|倍|级|台|名|人|周|天|月|年|家|款|套|份|篇|道|步|阶段|维|大类|小时|分钟|秒|万|千|亿|位|行|张|组|端|路)/g;
/** 中文数字 → 数值。“三千五”是 3500、“一百二”是 120（末位省略了下一级单位），“一百零五”是 105。 */
function cnNumber(t) {
  let n = 0;
  let cur = 0;
  let lastUnit = 0;
  let zero = false;
  for (const ch of t) {
    if (ch in CN_DIGIT) { if (CN_DIGIT[ch] === 0) zero = true; else cur = CN_DIGIT[ch]; }
    else {
      const unit = { 十: 10, 百: 100, 千: 1000 }[ch];
      n += (cur || 1) * unit;
      cur = 0;
      lastUnit = unit;
      zero = false;
    }
  }
  if (cur && lastUnit >= 100 && !zero) return n + cur * (lastUnit / 10);
  return n + cur;
}
/** 数字统一写法：24.0 与 24、7.50 与 7.5 是同一个数。 */
const numKey = (n) => String(Number(n));
function numbersIn(t, loose) {
  const p = plain(t);
  const out = new Set((p.match(/\d+(?:\.\d+)?/g) || []).map(numKey));
  // 中文数字只认 2 以上、且不是序数：“进一步”“一套”“一次性”“第一名”里的“一”不是要守的事实。
  // loose：判断“原文的数字是不是还在”时宽一点（“1 次 → 一次”数字还在）
  let m;
  CN_NUM_RE.lastIndex = 0;
  while ((m = CN_NUM_RE.exec(p)) !== null) {
    if (!loose && (p[m.index - 1] === '第' || p[m.index - 1] === '几')) continue;
    const v = cnNumber(m[1]);
    if (v >= 2 || loose) out.add(String(v));
  }
  return out;
}
// 数字后面的单位：23.6 个百分点 → 23.6%、32.7s → 32.7ms 都是事实变了，数字本身却一样
const UNITS = '个百分点|百分点|%|倍|ms|毫秒|s|秒|分钟|min|小时|h|天|周|万|亿|千|k|K|w|W|tokens?|Token|QPS|qps|TPS|MB|GB|KB';
// “23.6–34.1 个百分点”：单位属于区间两端
const UNIT_RE = new RegExp(`(\\d+(?:\\.\\d+)?)(?:\\s*[–—~～至到-]\\s*(\\d+(?:\\.\\d+)?))?\\s*(${UNITS})(?![a-z])`, 'g');
function unitsIn(t) {
  const m = new Map();
  const norm = { 百分点: '个百分点', 毫秒: 'ms', 秒: 's', min: '分钟', h: '小时', K: 'k', W: 'w', Token: 'token', tokens: 'token', qps: 'QPS' };
  let x;
  const p = plain(t);
  UNIT_RE.lastIndex = 0;
  while ((x = UNIT_RE.exec(p)) !== null) {
    const u = norm[x[3]] || x[3];
    [x[1], x[2]].filter(Boolean).map(numKey).forEach((n) => { if (!m.has(n)) m.set(n, new Set()); m.get(n).add(u); });
  }
  return m;
}
// “负责 / 主导 …”是个人边界；“独立”只算“独立完成 / 独立负责 …”，“独立子进程 / 独立事务”是技术名词
const UPGRADE_WORDS = [['负责'], ['主导'], ['牵头'], ['带领'], ['主责'], ['独立', /独立(?:完成|负责|开发|设计|搭建|实现|推动|承担|主导|研发|交付)/]];
const PART_RE = /参与|协助/;
// 原文自己写的限定和边界：删掉就是把团队的、估算的、联合的说成了自己的、确定的。
// 技术复合词不算：联合索引、协同过滤、本地缓存、离线计算……
const BOUNDARY_WORDS = [['团队'], ['联合', /联合(?!索引|主键|查询|训练|建模|体)/], ['协同', /协同(?!过滤)/], ['共同'], ['合作'], ['协助'], ['参与'],
  ['约数', /约\s*[\d二两三四五六七八九十百千]|[\d十百千万]\s*\S{0,4}左右|大约|近\s*\d/], ['以内'], ['体感'], ['估算'], ['初步'], ['试点']];
const hasBound = ([w, re], t) => (re ? re.test(t) : t.includes(w));
const URL_IN = /https?:\/\/[^\s，。；、！？）)\]（「」『』《》：“”"'<>`*【】—…｜|\u4e00-\u9fa5]+/g;

/**
 * 比较改写前后，找出“可能不再真实”的地方。level: danger 默认不采用 / warn 需要看一眼 / info 提醒。
 * ctx: { memo, resumeText }，用来判断新数字、新技术词是不是在别处有依据。
 */
const DETAIL_TERMS = ['索引', '分库分表', '读写分离', '主从', 'MVCC', '间隙锁', '熔断', '降级', '限流', '负载均衡', '分片', '哨兵', '集群', '零拷贝', '协程',
  '容灾', '灰度', '链路追踪', '压测', '秒杀', '布隆过滤器', '一致性哈希', '分布式事务', '分布式锁', '向量化', '重排', '召回', '微调', '蒸馏', '量化'];
function factGuard(before, after, ctx) {
  const w = [];
  const b = plain(before);
  const a = plain(after);
  const memo = plain((ctx && ctx.memo) || '');
  const nb = numbersIn(b);
  const na = numbersIn(a);
  const nm = numbersIn(memo);
  const added = [...na].filter((n) => !nb.has(n) && !nm.has(n));
  const naLoose = numbersIn(a, true);
  const removed = [...nb].filter((n) => !naLoose.has(n));
  if (added.length) w.push({ level: 'danger', msg: `新增数字 ${added.join('、')}：原文和备注里都没有，确认不是 AI 编的` });
  // 改写后新出现的“负责 / 主导 …”：原文写的是参与类就是越界；原文中性也要本人确认。原文“参与…负责…”时只看新增的词
  const ups = UPGRADE_WORDS.filter((x) => hasBound(x, a) && !hasBound(x, b)).map(([x]) => x);
  if (ups.length) {
    const part = b.match(PART_RE);
    w.push(part ? { level: 'danger', msg: `原文是“${part[0]}”，改写后出现了“${ups.join('”“')}”，个人边界变了` }
      : { level: 'warn', msg: `新增“${ups.join('”“')}”：原文没有这么说，确认是你本人${ups[0]}的` });
  }
  if (removed.length && a) w.push({ level: 'warn', msg: `删掉了数字 ${removed.join('、')}` });
  // 数字还在、只是从 2 写成了“两”：事实没变，提醒一句（阿拉伯数字更醒目），不拦
  const arabic = (t) => new Set((plain(t).match(/\d+(?:\.\d+)?/g) || []).map(numKey));
  const toCn = [...arabic(b)].filter((n) => !arabic(a).has(n) && naLoose.has(n));
  if (toCn.length && a) w.push({ level: 'info', msg: `把数字 ${toCn.join('、')} 改成了中文写法，简历里阿拉伯数字更醒目` });
  const ub = unitsIn(b);
  const ua = unitsIn(a);
  const unitChanged = [...ub.keys()].filter((n) => ua.has(n) && [...ub.get(n)].sort().join() !== [...ua.get(n)].sort().join());
  if (unitChanged.length) w.push({ level: 'danger', msg: `数字的单位变了：${unitChanged.map((n) => `${n}${[...ub.get(n)][0]} → ${n}${[...ua.get(n)][0]}`).join('、')}` });
  const lostBounds = BOUNDARY_WORDS.filter((x) => hasBound(x, b) && !hasBound(x, a)).map(([w]) => w);
  if (lostBounds.length && a) w.push({ level: 'warn', msg: `删掉了限定词「${lostBounds.map((x) => (x === '约数' ? '约' : x)).join('」「')}」：原文的责任边界或口径变了` });
  // 链接：被换成占位（脱敏版本的文字）就是把真实链接弄没了；删掉或改了也要看一眼
  if (/链接已隐藏/.test(a) && !/链接已隐藏/.test(b)) w.push({ level: 'danger', msg: '真实链接被换成了“链接已隐藏”，采用后原链接就没了' });
  const lb = b.match(URL_IN) || [];
  const la = a.match(URL_IN) || [];
  const lostLinks = lb.filter((u) => !la.includes(u));
  if (lostLinks.length && a && !/链接已隐藏/.test(a)) w.push({ level: 'warn', msg: `删掉了链接 ${lostLinks.join('、')}` });
  // 内容整体塌缩：回复里只有一句客套、或只剩小标题
  if (a && Array.from(b).length >= 20 && Array.from(a).length < Array.from(b).length * 0.4) w.push({ level: 'warn', msg: `改写后只剩原来的 ${Math.round(Array.from(a).length / Array.from(b).length * 100)}%，可能丢了内容` });
  const claims = STRONG_CLAIMS.filter((x) => a.includes(x) && !b.includes(x));
  if (claims.length) w.push({ level: 'warn', msg: `新增夸大用词「${claims.join('」「')}」` });
  // 阶段/状态越界护栏：原文写明“未上线/尚未完成/计划/沙箱/仅测试”，改写后不能变成“已上线/已落地/生产环境已”
  const unshipped = /(?:尚未|未曾|还未)?(?:未上线|未发布|未合并|未落地|未投产|待验证|计划|拟于|预计|仅在(?:本地|测试|沙箱))/;
  const shipped = /(?:已上线|已发布|已合并|已投产|生产环境已|线上实际|全面落地|上线运行)/;
  if (unshipped.test(b) && !unshipped.test(a) && shipped.test(a)) {
    w.push({ level: 'danger', msg: '原文标明了未上线 / 计划 / 局部验证边界，改写后写成了“已上线 / 已落地”，交付状态失真' });
  }
  const otherOwner = /(?:由)?(?:团队|导师|同事|研发同学|开发同学|组长)(?:主要|独立)?(?:负责|主导|完成|修复)/;
  if (otherOwner.test(b) && /(?:本人|我|独立|全权)(?:主导|负责|完成|修复)/.test(a)) {
    w.push({ level: 'danger', msg: '原文明确是团队 / 他人负责的部分，改写后变成了本人主导或独立完成' });
  }
  const al = caseFix(a).toLowerCase();
  const known = caseFix(`${b}\n${memo}\n${(ctx && ctx.resumeText) || ''}`).toLowerCase();
  const terms = TECH_TERMS.filter(([name, aliases]) => {
    const keys = termKeys(name, aliases);
    return keys.some((k) => hasTerm(al, k)) && !keys.some((k) => hasTerm(known, k));
  }).map(([name]) => name);
  // 词典之外的技术细节：“MySQL（索引、事务与行锁）”里新加的“索引”同样是在声称会，面试会追问
  DETAIL_TERMS.forEach((d) => { if (a.includes(d) && !b.includes(d) && !known.includes(d.toLowerCase()) && !terms.some((x) => x.includes(d))) terms.push(d); });
  if (terms.length) w.push({ level: 'warn', msg: `新增技术词「${terms.join('」「')}」：简历里别处也没写过，确认真的用过` });
  if (estimateLines(a) >= 4) w.push({ level: 'info', msg: '约 4 行以上，偏长' });
  if (/`/.test(before) && !/`/.test(after)) w.push({ level: 'info', msg: '去掉了代码样式' });
  return w;
}

function resumeAllText(resume) {
  const t = resumeTexts(resume);
  return `${t.visible}\n${t.hidden}`;
}

/* ---------- AI 回复 → 逐条修改建议 ---------- */
const rawItem = (it) => `${it.label ? `${it.label}：` : ''}${it.text}`;
const normTitle = (t) => t.replace(/\s|经历|经验/g, '');

function bestMatch(list, score, used, min) {
  let best = null;
  list.forEach((x, i) => {
    if (used.has(i)) return;
    const s = score(x);
    if (s >= min && (!best || s > best.s)) best = { x, i, s };
  });
  if (best) used.add(best.i);
  return best;
}

/**
 * 把 AI 改写后的整份简历（已解析）和当前简历对齐，生成建议：
 * [{ key, kind: 'set'|'item'|'add', path, where, before, after, value, warnings, checked }]。
 * 只改文字：不删除条目、不动隐藏经历、不动姓名与联系方式。
 */
function proposeChanges(current, parsed) {
  const out = [];
  out.notes = [];
  const note = (t) => out.notes.push(t);
  const resumeText = resumeAllText(current);
  const push = (p) => {
    p.warnings = factGuard(p.before, p.after, { memo: p.memo || '', resumeText });
    p.checked = p.kind !== 'add' && p.warnings.every((x) => x.level === 'info');
    p.key = `${p.kind}|${p.path}|${p.after}`;
    out.push(p);
  };
  [['identity', '求职方向'], ['focus', '技术定位']].forEach(([k, l]) => {
    const v = parsed.profile[k];
    if (v && v !== current.profile[k] && !/同学|\*\*\*/.test(v)) push({ kind: 'set', path: `profile.${k}`, where: `基本信息 · ${l}`, before: current.profile[k], after: v, value: v });
  });
  const usedSec = new Set();
  current.sections.forEach((s, si) => {
    const hit = bestMatch(parsed.sections, (p) => (p.kind !== s.kind ? 0 : normTitle(p.title) === normTitle(s.title) ? 1 : similarity(p.title, s.title)), usedSec, 0.5);
    if (!hit) return;
    if (s.kind === 'lines') { matchItems(s.lines, hit.x.lines, `sections.${si}.lines`, s.title, push, note); return; }
    const usedE = new Set();
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const pe = bestMatch(hit.x.entries, (x) => similarity(`${x.org}${x.role}`, `${e.org}${e.role}`), usedE, 0.5);
      if (!pe) { if (e.bullets.some((b) => b.text.trim())) note(`「${s.title} · ${e.org}」在 AI 回复里没对上（可能改了公司名或岗位），这一段保持原样`); return; }
      const base = `sections.${si}.entries.${j}`;
      if (pe.x.subtitle && pe.x.subtitle !== e.subtitle) push({ kind: 'set', path: `${base}.subtitle`, where: `${s.title} · ${e.org} · 副标题`, before: e.subtitle, after: pe.x.subtitle, value: pe.x.subtitle });
      matchItems(e.bullets, pe.x.bullets, `${base}.bullets`, `${s.title} · ${e.org}`, push, note);
    });
    hit.x.entries.forEach((x, i) => { if (!usedE.has(i) && x.bullets.length) note(`AI 回复里的「${x.org || '一段经历'}」对不上现在的任何一段，没有采用（工作台不新增经历）`); });
  });
  return out;
}

/** AI 把带空格的小标题写成了不加粗的“检索链路 Agent 化：…”：认回原来的小标题，免得整句连标题一起塞进正文。 */
function keepLabel(p, label) {
  if (p.label || !label) return p;
  const esc = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = p.text.match(new RegExp(`^(?:\\*\\*)?\\s*${esc}\\s*(?:\\*\\*)?\\s*[：:]\\s*(?:\\*\\*)?\\s*`));
  return m ? { label, text: p.text.slice(m[0].length) } : p;
}

function matchItems(cur, parIn, base, scope, push, note) {
  const live = cur.map((it, k) => ({ it, k })).filter(({ it }) => shownItem(it)); // 隐藏的没发给 AI，也不拿来对
  const par = parIn.map((p) => { if (p.label) return p; const hit = live.find(({ it }) => it.label && keepLabel(p, it.label) !== p); return hit ? keepLabel(p, hit.it.label) : p; });
  const usedC = new Set();
  const usedP = new Set();
  const pairs = [];
  par.forEach((p, pi) => {
    if (!p.label) return;
    const hit = live.find(({ it, k }) => !usedC.has(k) && it.label === p.label);
    if (hit) { pairs.push([hit, p]); usedC.add(hit.k); usedP.add(pi); }
  });
  // 小标题对不上的，先按文字相似度配对（相似度高的优先）
  const cand = [];
  live.forEach((c) => { if (usedC.has(c.k)) return; par.forEach((p, pi) => { if (usedP.has(pi)) return; const sc = similarity(rawItem(c.it), rawItem(p)); if (sc >= 0.35) cand.push({ c, p, pi, sc }); }); });
  cand.sort((x, y) => y.sc - x.sc).forEach(({ c, p, pi }) => {
    if (usedC.has(c.k) || usedP.has(pi)) return;
    pairs.push([c, p]); usedC.add(c.k); usedP.add(pi);
  });
  // 剩下的数量相同、且至少一边没有小标题或小标题相近时，才按位置配对；否则视为“AI 删了一条、加了一条”
  const restC = live.filter(({ k }) => !usedC.has(k));
  const restP = par.map((p, pi) => ({ p, pi })).filter(({ pi }) => !usedP.has(pi));
  if (restC.length === restP.length) {
    restC.forEach((c, i) => {
      const { p, pi } = restP[i];
      if (c.it.label && p.label && similarity(c.it.label, p.label) < 0.5) return;
      pairs.push([c, p]); usedC.add(c.k); usedP.add(pi);
    });
  }
  // AI 回复里少了的条目：保持原样，但要说出来（不然以为都改了）
  if (note) live.filter(({ k }) => !usedC.has(k)).forEach(({ it, k }) => note(`「${scope} · ${it.label || `第 ${k + 1} 条`}」在 AI 回复里没有，保持原样`));
  pairs.forEach(([{ it, k }, p]) => {
    const value = { label: p.label || it.label, text: p.text };
    if (value.label === it.label && value.text.trim() === it.text.trim()) return;
    push({ kind: 'item', path: `${base}.${k}`, where: `${scope} · ${it.label || `第 ${k + 1} 条`}`, before: rawItem(it), after: rawItem(value), value, memo: it.memo });
  });
  par.forEach((p, pi) => {
    if (usedP.has(pi) || !(p.label || p.text)) return;
    push({ kind: 'add', path: base, where: `${scope} · 新增「${p.label || '要点'}」`, before: '', after: rawItem(p), value: { label: p.label, text: p.text }, memo: '' });
  });
}

/** 单条要点的建议。 */
function proposeBullet(current, base, reply) {
  const it = getPath(current, base);
  const p = keepLabel(parseBulletReply(reply), it.label);
  if (!p.text) return [];
  const value = { label: p.label || it.label, text: p.text };
  if (value.label === it.label && value.text === it.text) return [];
  const prop = { kind: 'item', path: base, where: '这一条', before: rawItem(it), after: rawItem(value), value, memo: it.memo };
  prop.warnings = factGuard(prop.before, prop.after, { memo: it.memo, resumeText: resumeAllText(current) });
  prop.checked = prop.warnings.every((x) => x.level === 'info');
  prop.key = `item|${base}|${prop.after}`;
  return [prop];
}

/** 把勾选的建议写进简历（“新增”最后做，避免下标变化）。返回实际改动条数。 */
function applyProposals(resume, proposals) {
  let n = 0;
  proposals.filter((p) => p.kind !== 'add').forEach((p) => {
    if (p.kind === 'set') setPath(resume, p.path, p.value);
    else { const it = getPath(resume, p.path); if (!it) return; it.label = p.value.label; it.text = p.value.text; }
    n += 1;
  });
  proposals.filter((p) => p.kind === 'add').forEach((p) => {
    const list = getPath(resume, p.path);
    if (!Array.isArray(list)) return;
    list.push({ id: uid(/lines$/.test(p.path) ? 'line' : 'b'), label: p.value.label, text: p.value.text, memo: '' });
    n += 1;
  });
  return n;
}

/* ---------- AI 教练：答砸的题复盘、下一轮模拟面试 ----------
 * 和 AI 改写一样不联网：生成提示词给用户自己选的 AI，回复贴回来。
 * 复盘的回复格式固定（应该 / 追问 / 别说），贴回来写进这题的笔记——速记解析器本来就认“应该：”开头的行。 */
const COACH_TAGS = /^(应该|追问|别说)\s*[:：]/;

/** 一道答得不好的题的复盘提示词。bullet / memo：这题挂的要点和它的口径（事实边界），没有就不发。 */
function reviewPrompt(o) {
  const { q, app, round, bullet, memo } = o;
  const kind = Q_KIND_LABEL[questionKind(q.text)] || '问答题';
  const lines = [`你是一位严格但友善的技术面试官兼教练。下面是我在「${app.company || '某公司'}${app.role ? ` · ${app.role}` : ''}」${round ? `「${round.name}」` : ''}里答得不好的一道题，帮我复盘。`,
    '只输出下面三类行，不要寒暄、不要标题、不要代码块：',
    '应该：……（3–6 行，每行一个要点：先结论，再原理或取舍，最后一行落到我的经历或一个具体场景）',
    '追问：……（2 行，面试官最可能的追问；每行在「→」后面给一句答法要点）',
    '别说：……（1–2 行，这题最容易说错或说过头的地方）', '',
    `题目：${q.text.trim()}`, `题型：${kind}`, `我当场的自评：${q.score ? `${q.score}/5` : '没打分'}`,
    q.note.trim() ? `我当时怎么答的 / 当时的笔记：\n${q.note.trim()}` : '我当时没记下怎么答的。'];
  if (bullet) lines.push('', `这题是冲着我简历里这一条来的：${bullet.org} · ${bullet.label || '要点'}：${plain(bullet.text)}`);
  if (memo && memo.trim()) lines.push('这一条的事实边界（我自己的备注；涉及我的经历只能用这里和上面那条里有的事实）：', memo.trim());
  if (app.jd && app.jd.trim()) lines.push('', `岗位要求（节选）：${trimTo(app.jd.trim().replace(/\s+/g, ' '), 500)}`);
  lines.push('', '硬性规则：', '1. 涉及我的经历时只用上面给的事实；没给的数字、职责一律不写，写成「（按你的实际情况补）」。',
    '2. 原理题、八股题、算法题给准确、主流的答法；拿不准的说明“视版本 / 场景而定”。', '3. 每行不超过 60 个字。');
  return lines.join('\n');
}

/** AI 复盘的回复 → 要写进笔记的行（应该 / 追问 / 别说）。认不出格式时退回整段（去掉客套和代码块，最多 1200 字），并标明。 */
function parseCoachReply(text) {
  const rows = str(text).replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*>+\s?/, '').replace(/\*\*/g, '').replace(/^\s*(?:[-*•·](?=\s)|\d{1,2}[.、)）])\s*/, '').trim())
    .filter((l) => l && !/^```/.test(l) && !/^[-*_=─—]{3,}$/.test(l));
  // 标签下面不带标签的行（“应该：”后面另起几行要点）归到这一段；第一个标签之前的客套、最后的“希望对你有帮助”不要
  const lines = [];
  let cur = '';
  rows.forEach((l) => {
    const m = l.match(COACH_TAGS);
    if (m) { cur = m[1]; const rest = l.replace(/^(应该|追问|别说)\s*[:：]\s*/, ''); if (rest) lines.push(`${cur}：${rest}`); return; }
    // “希望对你有帮助”“祝面试顺利”之后都是客套：这一段到此为止
    if (REPLY_TAIL_RE.test(l)) { cur = ''; return; }
    if (cur && !isPreamble(l)) lines.push(`${cur}：${l}`);
  });
  if (lines.length) return { lines, structured: true };
  const raw = rows.filter((l) => !isPreamble(l)).join('\n');
  return { lines: raw ? [trimTo(raw, 1200)] : [], structured: false };
}

/** 下一轮的模拟面试提示词：按这家 JD、投递版简历（脱敏）、之前几轮问过的和答砸的，让 AI 扮演面试官一问一答。 */
function mockPrompt(o) {
  const { app, resume } = o;
  const next = upcomingRounds([app], o.today, 3650)[0];
  const roundName = next ? next.round.name : (app.rounds.length ? `第 ${app.rounds.length + 1} 轮` : '一面');
  const hr = /HR|人事|hr/.test(roundName);
  const asked = [];
  app.rounds.forEach((rd) => rd.questions.forEach((q) => { if (q.text.trim()) asked.push(`- ${q.text.trim()}（${rd.name}${q.score ? `，我自评 ${q.score}/5` : ''}）`); }));
  const r = app.jd && app.jd.trim() ? Object.assign({}, resume, { target: Object.assign({}, resume.target, { jd: app.jd, company: app.company }) }) : null;
  const focus = r ? jdFocus(r, app.jd) : [];
  const top = bulletIndex(resume).map((b, k) => ({ b, k, n: focus.length ? jdHits(b, focus).length : 0 })).sort((x, y) => y.n - x.n || x.k - y.k).slice(0, 4)
    .map((x) => `- ${x.b.org} · ${x.b.label || trimTo(plain(x.b.text), 12)}`);
  const lines = [`你来扮演「${app.company || '某公司'}${app.role ? ` · ${app.role}` : ''}」的${roundName}面试官，对我做一场 30–40 分钟的模拟面试。`, '',
    '规则：', '1. 一次只问一个问题，等我回答后再继续；每个问题最多追问两层，顺着我刚才的回答挖细节、数字口径、取舍和失败。',
    hr ? '2. 这是 HR / 综合面：覆盖动机（为什么是这家、这个方向）、稳定性和到岗时间、团队协作与冲突、最大的挫折、职业规划、期望；最后留我反问。'
      : '2. 覆盖：① 从我简历里和岗位最相关的经历深挖（见下）；② 岗位要求的基础知识；③ 一道场景设计题；④ 一道手写算法题（只出题、听我讲思路和复杂度）。',
    '3. 不要提前给答案，也不要每题都夸我。我说“结束”后再总结，格式：', '   每题一行：“序号. 题目 X分”（X 是 1–5 的表现分）', '   然后“要补：”列 3–5 条最该补的点，每条一句。',
    '4. 涉及我的经历只依据下面的简历，不要替我编造经历和数字。'];
  if (r) lines.push('', '岗位描述：', app.jd.trim(), '', ...jdAnalysisLines(r));
  if (top.length && !hr) lines.push('', '重点深挖的经历：', ...top);
  if (asked.length) lines.push('', '之前几轮已经问过（换个角度追问，别重复原题；我自评低的可以针对性深挖）：', ...asked.slice(0, 20));
  lines.push('', '我的简历：', '', resumeMarkdown(resume, { mask: true, noContact: true, keepLinks: true }).trim(), '', '准备好了就直接问第一个问题。');
  return lines.join('\n');
}

/* ---------- 面试速览：投递记录 → 一页纸 ---------- */
const ASK_BACK = [
  ['技术面', '这个岗位进来后前三个月主要负责哪一块？'],
  ['技术面', '团队现在最大的技术挑战是什么？'],
  ['技术面', '您觉得我今天哪部分回答还可以更好？'],
  ['主管面', '团队对这个岗位的人最看重什么能力？'],
  ['主管面', '新人一般怎么带，多久能独立负责一个模块？'],
  ['HR 面', '后续流程和反馈时间大概是怎样的？'],
  ['HR 面', '实习转正的考核方式是怎样的？'],
  // 不限技术岗：业务面、产品 / 运营 / 设计都能问；问的是“我进来以后怎么做好”，不问能查到的公开信息
  ['业务面', '这个岗位的核心指标是什么？做得好和做得一般的差别在哪？'],
  ['业务面', '团队接下来半年最想做成的一件事是什么？我进来能在哪里帮上忙？'],
  ['主管面', '您带过的实习生里，留下来的那几位有什么共同点？'],
  ['业务面', '这个岗位和产品 / 研发 / 运营怎么配合，需求从哪来、结果由谁看？'],
];

function clipLines(text, maxLines, maxChars) {
  const lines = str(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const out = lines.slice(0, maxLines).map((l) => trimTo(l, maxChars));
  if (lines.length > maxLines) out.push('…');
  return out.join('\n');
}
const trimTo = (s, n) => { const a = Array.from(s); return a.length > n ? `${a.slice(0, n).join('')}…` : s; };

const BRIEF_MAX = 6;
const BRIEF_MEMO_MIN = 3;

/**
 * 速览里列哪几条（和练习卡组不同：练习排“没准备的”，速览排“这场面试最可能问的”）：
 * 这家问过 > 别家问过 > 备注里自己标了问题（⚠、数字找不到出处：最容易说错）> 带数字 > 写了“负责 / 设计”，同分按简历顺序；
 * 并保证至少 3 条带着你写好的备注——面试当天一页纸的价值主要在口径。
 */
function briefPicks(resume, app, apps, live, max = BRIEF_MAX, pool) {
  const here = new Set();
  app.rounds.forEach((rd) => rd.questions.forEach((q) => { if (q.bulletId) here.add(q.bulletId); }));
  const stats = questionStats(apps);
  // 这家 JD 要、简历也写了的技术：写到它们的要点最可能被顺着问（写了 RocketMQ 也算 JD 要的“Kafka / 消息队列”）
  const focus = jdFocus(resume, app.jd);
  const rows = bulletIndex(resume).map((b, order) => {
    const memo = sharedMemo(b, live, pool); // 没填的模板段不算口径；别的副本里同一条写了也算
    const asked = stats[b.id] ? stats[b.id].asked : 0;
    let score = 0;
    const why = [];
    if (here.has(b.id)) { score += 10; why.push('这家问过'); }
    else if (asked) { score += 5; why.push(`被问过 ${asked} 次`); }
    // 每个 JD 要的技术 +3，最多 +9：写到 Redis、缓存、性能优化的那条，比只沾一个词的更可能被问
    const jdHit = jdHits(b, focus);
    if (jdHit.length) { score += Math.min(9, jdHit.length * 3); why.push(`JD 要 ${jdHit.slice(0, 3).join('、')}`); }
    const au = memoAudit(b.text, memo);
    if (au.flags.length || au.missing.length) { score += 6; why.push('备注里标了问题，先想好怎么说'); }
    if (hasFigure(b.text)) { score += 3; why.push(memo ? '带数字 · 口径已写' : '带数字 · 口径没写'); }
    else if (memo) { score += 2; why.push('有备注'); }
    if (/^(负责|设计|主导|独立)/.test(plain(b.text))) { score += 1; why.push('负责 / 设计，会问个人贡献'); }
    return { bullet: b, order, score, why, memo };
  }).sort((x, y) => y.score - x.score || x.order - y.order);
  const picked = rows.slice(0, max);
  const need = BRIEF_MEMO_MIN - picked.filter((s) => s.memo).length;
  if (need > 0) {
    const spare = rows.filter((s) => s.memo && picked.indexOf(s) < 0).slice(0, need);
    const slots = [];
    for (let i = picked.length - 1; i >= 0 && slots.length < spare.length; i -= 1) if (!picked[i].memo) slots.push(i);
    slots.forEach((slot, k) => { picked[slot] = spare[k]; });
    picked.sort((x, y) => y.score - x.score || x.order - y.order);
  }
  return picked.map((s) => ({ bullet: s.bullet, risk: { score: s.score, reasons: s.why } }));
}

/**
 * 一页面试速览（HTML）：自我介绍、JD 缺口、最可能被追问的要点与口径、之前几轮的问题、反问。
 * live 是投递所用简历的当前版本（备注、自我介绍可能是投递后补的），可为 null。
 */
/**
 * 一条要点的口径：投递所用简历的当前版本 → 投递版 → 其他副本里同一条（按 id）。
 * 同一段经历的口径、证据和边界是同一件事，在哪份里写的都算——前夜在“错的那份”里写的口径也能用上。
 */
function sharedMemo(b, live, pool) {
  const hit = live ? findBulletIn(live, b.id) : null;
  const own = memoText(hit ? hit.memo : b.memo);
  if (own.trim()) return own;
  for (const r of pool || []) { const x = findBulletIn(r, b.id); if (x && memoText(x.memo).trim()) return memoText(x.memo); }
  return own;
}

function briefHtml(opts) {
  const { app, snap, live, apps } = opts;
  const memoOf = (b) => sharedMemo(b, live, opts.pool);
  const intro = ((live && live.prep.intro1) || snap.prep.intro1 || '').trim();
  const m = app.jd.trim() ? matchJd(snap, app.jd) : null;
  const deck = briefPicks(snap, app, apps, live, BRIEF_MAX, opts.pool);
  const qs = [];
  app.rounds.forEach((rd) => rd.questions.forEach((q) => { if (q.text.trim()) qs.push({ q, rd }); }));
  const asks = app.askBack.split('\n').map((l) => l.replace(BULLET_MARK, '').trim()).filter(Boolean);
  const h = [];
  h.push(`<h1>${esc(app.company || '未填公司')}${app.role ? ` · ${esc(app.role)}` : ''}</h1>`);
  h.push(`<p class="muted">${esc([app.appliedAt && `${app.appliedAt} 投递`, app.deadline && `截止 ${app.deadline}`, APP_STATUS[app.status], app.channel, app.docName && `简历「${app.docName}」`].filter(Boolean).join(' · '))}</p>`);
  // 这张纸就是为下一轮准备的：最近一轮还没记问题、日期在今天或以后的，写在最上面
  // 与「投递」顶部的日程同一口径（upcomingRounds）：还没记问题、日期今天及以后、这家还没走完
  const next = upcomingRounds([app], opts.today, 3650)[0];
  if (next) {
    h.push(`<p class="next">下一轮：<b>${esc(next.round.name)}</b> · ${esc(next.round.date)} ${weekdayOf(next.round.date)}${next.round.time ? ` <b>${esc(next.round.time)}</b>` : ''}（${aheadLabel(next.days)}）</p>`);
    if (next.round.place) h.push(`<p class="muted">地点 / 会议：${esc(next.round.place)}</p>`);
  }
  // HR 面、主管面准备的不是八股
  const nt = next ? roundType(next.round.name) : 'tech';
  if (nt === 'hr') h.push('<h2>HR 面要想好的口径</h2><ol><li>期望薪资：给一个区间，说依据（城市、岗位、往年水平）</li><li>到岗时间、每周能来几天、能实习多久：说确定的</li><li>手上其他流程的进度：如实说，不编造</li><li>为什么是这家、这个方向：一句话，和 JD 对上</li><li>实习转正怎么考核、什么时候有结果</li></ol>');
  if (nt === 'manager') h.push('<h2>主管面会看的</h2><ol><li>项目全局：为什么做、你在里面的位置、最难的一个取舍</li><li>协作：意见不一致时你怎么推进</li><li>失败：一次真实的失败，你之后改了什么</li><li>成长：未来一两年想做到什么，为什么是这个团队</li></ol>');
  h.push('<h2>自我介绍（1 分钟）</h2>', intro ? `<p class="pre">${esc(intro)}</p>` : '<p class="muted">还没写：在「面试准备」里生成草稿并改成自己的话。</p>');
  // 开场白里说出口的数字和说法：和简历、备注对一遍（用投递所用简历的当前版本：备注多半是投递后补的）
  if (intro) {
    const rows = speechIssues(speechAudit(intro, live || snap)).filter((x) => x.level !== 'ok');
    if (rows.length) h.push(`<div class="memo flag">${rows.map((x) => esc(`${x.level === 'warn' ? '⚠ ' : ''}${x.msg}`)).join('<br>')}</div>`);
  }
  // 硬门槛里不满足 / 要先想好的（每周几天、实习多久、届别）：HR 面、一面开头都会问
  const conds = app.jd.trim() ? jdConditions(snap, app.jd, Object.assign({ today: opts.today }, opts.avail)).filter((c) => c.status !== 'ok') : [];
  if (conds.length) h.push('<h2>硬门槛：先想好怎么答</h2>', `<ul>${conds.map((c) => `<li><b>${esc(c.kind)}</b>（JD：${esc(c.need)}）${c.status === 'no' ? ' <b>不满足</b>' : ''}——${esc(c.why)}</li>`).join('')}</ul>`);
  if (m) {
    const miss = jdGaps(m);
    h.push(`<h2>JD 对照（${m.total ? `投递版覆盖核心要求 ${m.covered}/${m.total}` : 'JD 里只有加分项和基础题'}）</h2>`, miss.length ? `<p>没直接写到、要想好怎么说：${miss.map((t) => `<span class="chip">${esc(jdGapLabel(t))}</span>`).join('')}</p>` : '<p class="muted">JD 里的技术词都写到了。</p>');
  }
  // 上一轮没答好的：下一轮面试官手里有上一轮的记录，多半顺着追问
  const weakPrev = [];
  app.rounds.forEach((rd) => { if (next && rd === next.round) return; rd.questions.forEach((q) => { if (q.text.trim() && q.score && q.score <= 3 && !q.fixed) weakPrev.push({ q, rd }); }); });
  if (weakPrev.length && nt !== 'hr') {
    const mine = new Set(resumeTechNames(snap));
    h.push('<h2>上一轮没答好的（这一轮多半追问，先补这些）</h2>', weakPrev.slice(0, 8).map(({ q, rd }) => {
      const adv = q.bulletId ? null : questionAdvice(q.text, mine);
      return `<div class="item"><b>${esc(q.text)}</b><span class="muted">（${esc(rd.name)} · 自评 ${q.score}/5）</span>${q.note.trim() ? `<div class="memo">${esc(clipLines(q.note, 4, 110))}</div>` : `<div class="memo warn">${esc(adv ? adv.why : '还没写答法：在「投递」这题下面写，或在「面试准备」里点「AI 复盘」')}</div>`}</div>`;
    }).join(''));
  }
  h.push('<h2>最可能被追问的要点</h2>', deck.length ? deck.map((c) => {
    const memo = memoOf(c.bullet);
    // 自己标的问题单独放最上面、不截断（备注只显示前 5 行，⚠ 多半写在末尾，截掉就白记了）
    const au = memoAudit(c.bullet.text, memo);
    const flagLines = [...au.flags.map((f) => `⚠${au.acked.includes(f) ? '（已确认按口径讲）' : ''} ${f}`), ...(au.missing.length ? [`${au.missing.map((n) => `「${n}」`).join('')}在备注的口径里找不到出处：被问“怎么来的”先想好怎么答`] : [])];
    const rest = memo.split('\n').filter((l) => !MEMO_FLAG_RE.test(l)).join('\n');
    return `<div class="item"><b>${esc(c.bullet.org)} · ${esc(c.bullet.label || '要点')}</b><span class="muted">（${esc(c.risk.reasons.join('，'))}）</span><div>${esc(plain(c.bullet.text))}</div>${flagLines.length ? `<div class="memo flag">${flagLines.map(esc).join('<br>')}</div>` : ''}${rest.trim() ? `<div class="memo">${esc(clipLines(rest, 5, 110))}</div>` : flagLines.length ? '' : '<div class="memo warn">还没写口径和边界</div>'}</div>`;
  }).join('') : '<p class="muted">投递版里没有要点。</p>');
  // 整段经历的口径（经历备注）：“这段没有一手效果数据，不报比例”“主模型没升级过，不要编”——讲哪段都可能被问到
  const entryMemo = (e) => {
    const hit = live ? findEntryIn(live, e.id) : null;
    const own = str(hit ? hit.memo : e.memo).trim();
    if (own) return own;
    for (const r of opts.pool || []) { const x = findEntryIn(r, e.id); if (x && str(x.memo).trim()) return x.memo.trim(); }
    return '';
  };
  const entryNotes = [];
  snap.sections.forEach((s) => { if (s.kind === 'entries') s.entries.forEach((e) => { if (!e.hidden) { const m = entryMemo(e); if (m) entryNotes.push({ e, m }); } }); });
  if (entryNotes.length) {
    // 复习材料一轮轮往后追加，越往后越新（口径以最新一轮为准）：只列最后 6 条，前面的说一声在哪看
    const recent = (m) => { const ls = m.split('\n').map((l) => l.trim()).filter(Boolean); return { text: ls.slice(-6).map((l) => trimTo(l, 140)).join('\n'), more: Math.max(0, ls.length - 6) }; };
    h.push('<h2>整段经历的口径</h2>', entryNotes.map(({ e, m }) => { const r = recent(m); return `<div class="item"><b>${esc(e.org || '未命名经历')}</b>${r.more ? `<span class="muted">（最近 6 条；前面还有 ${r.more} 条，在「面试准备」里看）</span>` : ''}<div class="memo">${esc(r.text)}</div></div>`; }).join(''));
  }
  // 技能行里自己标了问题的（“写了 ArchUnit，push 触发的 CI 不跑”）：面试官同样会顺着问
  const lineMemo = (b) => { const hit = live ? lineIndex(live).find((x) => x.id === b.id) : null; return hit && hit.memo.trim() ? hit.memo : b.memo; };
  const flaggedLines = lineIndex(snap).map((b) => ({ b, au: memoAudit(b.text, lineMemo(b)) })).filter((x) => x.au.flags.length || x.au.missing.length);
  if (flaggedLines.length) {
    h.push('<h2>技能行里标了问题的</h2>', flaggedLines.map(({ b, au }) => `<div class="item"><b>${esc(b.org)} · ${esc(b.label || '技能')}</b><div>${esc(plain(b.text))}</div><div class="memo flag">${[...au.flags.map((f) => `⚠ ${f}`), ...(au.missing.length ? [`${au.missing.map((n) => `「${n}」`).join('')}在备注的口径里找不到出处`] : [])].map(esc).join('<br>')}</div></div>`).join(''));
  }
  // 这家 JD 要求、简历也写了的技术和 JD 里的八股：每个点两道还没练熟的题
  if (app.jd.trim()) {
    const plan = topicPlan(snap, app.jd, opts.practice || {}, apps).filter((t) => t.rank <= 1).slice(0, 6);
    if (plan.length) {
      h.push(`<h2>可能考的${topicArea(plan.map((t) => t.name))}（按这家 JD）</h2>`);
      plan.forEach((t) => {
        const qs2 = t.questions.filter((q) => q.score < 4).slice(0, 2);
        if (!qs2.length) return;
        h.push(`<div class="item"><b>${esc(t.name)}</b><span class="muted">（${esc(t.why)}${t.links.length ? ` · 从「${esc(t.links[0].org)} · ${esc(t.links[0].label || '要点')}」接` : ''}）</span><ol>${qs2.map((q) => `<li>${esc(q.text)}${q.score ? `<span class="muted">（上次 ${q.score}/5）</span>` : ''}</li>`).join('')}</ol></div>`);
      });
    }
  }
  // 复习题里上次答得差的（≤3 分）：面试前最该再过一遍的那几道，只列题目和 30 秒讲法的第一句
  const pr = opts.practice || {};
  // 速览里先给“我的答法”（自己写的版本），没有再用材料里的答案第一句
  const firstLine = (d) => { const t = d.mine || d.a; return t ? `<div class="memo">${d.mine ? '我的答法：' : ''}${esc(clipLines(t.split(/(?<=[。！？])/)[0], 2, 140))}</div>` : ''; };
  const weakDrills = (opts.drills || []).filter((d) => pr[d.id] && pr[d.id].score <= 3 && d.kind === 'mock')
    .sort((a, b) => pr[a.id].score - pr[b.id].score).slice(0, 5);
  if (weakDrills.length && nt !== 'hr') {
    h.push('<h2>复习题里答得不好的</h2>', weakDrills.map((d) => `<div class="item"><b>${esc(d.q)}</b><span class="muted">（${esc(d.src)} · 上次 ${pr[d.id].score}/5）</span>${firstLine(d)}</div>`).join(''));
  }
  // 给这家备的问题（准备稿 / 这家问过的真题）：去面这家之前最该再过一遍的，HR 面也列（准备稿里多是动机、到岗、薪资这类）
  const own = (opts.drills || []).filter((d) => d.kind === 'mock' && drillOfCompany(d, app.company));
  if (own.length) {
    const oShown = new Set(weakDrills.map((d) => d.id));
    const list = own.filter((d) => !oShown.has(d.id)).sort((x, y) => (x.real ? 0 : 1) - (y.real ? 0 : 1) || (pr[x.id] ? pr[x.id].score : 0) - (pr[y.id] ? pr[y.id].score : 0));
    if (list.length) h.push(`<h2>给${esc(app.company)}备的问题（${list.length} 道）</h2>`, list.slice(0, 8).map((d) => `<div class="item"><b>${esc(d.q)}</b><span class="muted">（${esc(d.src)}${pr[d.id] ? ` · 上次 ${pr[d.id].score}/5` : ' · 还没练'}）</span>${firstLine(d)}</div>`).join(''), list.length > 8 ? `<p class="muted">另外 ${list.length - 8} 道在「面试准备 → 复习题」里。</p>` : '');
    own.forEach((d) => weakDrills.some((w) => w.id === d.id) || weakDrills.push(d));
  }
  // 这家 JD 最可能问到的复习题：沾 JD 技术最多的 3 道（上面已经列过的不重复），带 30 秒讲法第一句
  if (app.jd.trim() && nt !== 'hr' && (opts.drills || []).length) {
    const shown = new Set(weakDrills.map((d) => d.id));
    const jdSet = drillsForJd(opts.drills, pr, jdFocus(snap, app.jd)).filter((c) => !shown.has(c.key) && c.risk.reasons.some((x) => /^JD 要/.test(x))).slice(0, 3);
    if (jdSet.length) h.push('<h2>这家 JD 最可能问到的复习题</h2>', jdSet.map((c) => `<div class="item"><b>${esc(c.drill.q)}</b><span class="muted">（${esc(c.risk.reasons.filter((x) => /^JD 要|^第/.test(x)).join(' · '))}）</span>${firstLine(c.drill)}</div>`).join(''));
  }
  // 行为面：用共用故事库（故事多半是投递后补的）；没传时退回投递版 / 当前版里写得更全的那份
  const ssLive = live ? storyStats(live, opts.stories) : null;
  const ssSnap = storyStats(snap, opts.stories);
  const ss = ssLive && ssLive.written >= ssSnap.written ? ssLive : ssSnap;
  if (ss.written) {
    h.push(`<h2>行为面（已备 ${ss.written}/${ss.total} 题）</h2>`);
    ss.items.filter((i) => i.written).slice(0, 5).forEach((i) => h.push(`<div class="item"><b>${esc(i.short)}</b>${i.org ? `<span class="muted"> · ${esc(i.org)}</span>` : ''}<div class="memo">${esc(clipLines(i.text, 4, 100))}</div></div>`));
    const miss = ss.items.filter((i) => !i.written).map((i) => i.short);
    if (miss.length) h.push(`<p class="muted">还没准备：${esc(miss.join('、'))}</p>`);
  }
  if (qs.length) h.push('<h2>之前几轮被问到的</h2><ol>', ...qs.map(({ q, rd }) => `<li>${esc(q.text)}<span class="muted">（${esc(rd.name)}${q.score ? ` · 自评 ${q.score}/5` : ''}）</span>${q.note.trim() ? `<div class="memo">${esc(clipLines(q.note, 3, 110))}</div>` : ''}</li>`), '</ol>');
  const askType = { hr: 'HR 面', manager: '主管面', tech: '技术面' }[nt];
  const askHint = ASK_BACK.filter(([t]) => t === askType).map(([, q]) => q);
  h.push('<h2>我想问面试官的</h2>', asks.length ? `<ol>${asks.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>` : `<p class="muted">还没准备（在投递记录里写几条）。${esc(askType)}可以问：</p><ol>${askHint.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>`);
  h.push(`<p class="foot">生成于 ${esc(new Date().toLocaleString('zh-CN', { hour12: false }))} · 只给自己看</p>`);
  const css = `*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}@page{size:A4;margin:10mm 12mm}
body{margin:0;padding:16px 22px;color:#151515;font:12.5px/1.62 "Microsoft YaHei","PingFang SC",sans-serif;background:#fff}
h1{margin:0 0 2px;font-size:20px}h2{margin:12px 0 4px;padding-bottom:2px;border-bottom:1.5px solid #2458b8;color:#2458b8;font-size:14px}
p{margin:3px 0}.muted{color:#596273}.pre{white-space:pre-wrap}.next{display:inline-block;margin:4px 0 2px;padding:2px 10px;border-radius:6px;background:#fff4e0;color:#a35a00}.chip{display:inline-block;margin:0 4px 3px 0;padding:0 7px;border-radius:9px;background:#fdecea;color:#a1281f}
.item{margin:6px 0;break-inside:avoid}.memo{margin:2px 0 0 12px;padding-left:8px;border-left:2px solid #f0c27a;color:#4a4f59;white-space:pre-wrap}.memo.warn{color:#a35a00}.memo.flag{border-left-color:#d93025;color:#8c1d18;font-weight:600}
ol{margin:3px 0;padding-left:20px}li{margin:3px 0;break-inside:avoid}.foot{margin-top:14px;color:#9aa3b2;font-size:11px}
@media print{body{padding:0}}`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(['面试速览', app.company || '未填公司', app.role].filter(Boolean).join('-'))}</title><style>${css}</style></head><body>${h.join('\n')}</body></html>`;
}

function findEntryIn(resume, id) {
  for (const s of resume.sections) {
    if (s.kind !== 'entries') continue;
    const e = s.entries.find((x) => x.id === id);
    if (e) return e;
  }
  return null;
}

function findBulletIn(resume, id) {
  for (const s of resume.sections) {
    if (s.kind !== 'entries') continue;
    for (const e of s.entries) { const b = e.bullets.find((x) => x.id === id); if (b) return b; }
  }
  return null;
}

/* ---------- Markdown 双向直编同步（保留原有 id、面试备注、图标与隐藏项） ---------- */
function mergeFromMarkdown(current, mdText) {
  const parsed = parseResumeText(cleanPasted(mdText), current.layout);
  if (parsed.reason) return { resume: null, stats: parsed.stats, preservedMemos: 0, reason: parsed.reason };
  const next = clone(parsed.resume);
  // 保留 Markdown 里不体现的元数据：照片、版式、目标岗位/JD、面试准备稿
  next.layout = clone(current.layout);
  next.target = clone(current.target);
  next.prep = clone(current.prep);
  next.profile.photo = current.profile.photo;
  let preservedMemos = 0;
  const usedSec = new Set();
  const inheritItems = (curList, nextList) => {
    const usedC = new Set();
    const visibleCur = curList.map((it, k) => ({ it, k })).filter(({ it }) => !it.hidden);
    nextList.forEach((ni) => {
      let hit = null;
      if (ni.label) hit = visibleCur.find(({ it, k }) => !usedC.has(k) && it.label === ni.label);
      if (!hit) {
        let best = null;
        visibleCur.forEach((c) => {
          if (usedC.has(c.k)) return;
          const sc = similarity(rawItem(c.it), rawItem(ni));
          if (sc >= 0.4 && (!best || sc > best.sc)) best = { c, sc };
        });
        if (best) hit = best.c;
      }
      if (hit) {
        usedC.add(hit.k);
        ni.id = hit.it.id;
        if (hit.it.memo) { ni.memo = hit.it.memo; preservedMemos += 1; }
      }
    });
    // 原本隐藏的要点 / 技能行：Markdown 导出时没印出来，同步回来时保留在末尾不丢
    curList.filter((it) => it.hidden).forEach((it) => nextList.push(clone(it)));
  };
  next.sections.forEach((ns) => {
    const hitS = bestMatch(current.sections, (cs) => (cs.kind !== ns.kind ? 0 : normTitle(cs.title) === normTitle(ns.title) ? 1 : similarity(cs.title, ns.title)), usedSec, 0.5);
    if (!hitS) return;
    ns.id = hitS.x.id;
    if (ns.kind === 'lines') { inheritItems(hitS.x.lines, ns.lines); return; }
    const usedE = new Set();
    const visibleEntriesCur = hitS.x.entries.filter((e) => !e.hidden);
    ns.entries.forEach((ne) => {
      const hitE = bestMatch(visibleEntriesCur, (ce) => similarity(`${ce.org}${ce.role}`, `${ne.org}${ne.role}`), usedE, 0.45);
      if (!hitE) return;
      ne.id = hitE.x.id;
      ne.logo = hitE.x.logo;
      ne.logoData = hitE.x.logoData;
      if (hitE.x.memo) { ne.memo = hitE.x.memo; preservedMemos += 1; }
      inheritItems(hitE.x.bullets, ne.bullets);
    });
    // 原本隐藏的整段经历保留在分区末尾
    hitS.x.entries.filter((e) => e.hidden).forEach((e) => ns.entries.push(clone(e)));
  });
  return { resume: normalize(next).value, stats: parsed.stats, preservedMemos, reason: '' };
}

/* ---------- 离线 HTML 体检诊断报告（编辑部杂志风，可独立打开或脱敏分享） ---------- */
function diagnosticReportHtml(resume, opts) {
  const o = opts || {};
  const r = o.mask ? maskedResume(resume) : resume;
  const issues = o.issues || lintResume(resume, { fill: o.fill, mask: false, geom: o.geom });
  const health = resumeHealth(resume, issues, { fill: o.fill, geom: o.geom, avail: o.avail });
  const badges = typeof resumeBadges === 'function' ? resumeBadges(resume, issues, health, o) : [];
  const ats = typeof atsSimulate === 'function' ? atsSimulate(resume) : null;
  const hist = Array.isArray(o.history) ? o.history.slice(-16) : [];
  let trendHtml = '';
  if (hist.length >= 2) {
    const w = 320;
    const h = 48;
    const pts = hist.map((p, idx) => {
      const x = Math.round((idx / (hist.length - 1)) * (w - 16) + 8);
      const y = Math.round(h - 8 - (Math.max(0, Math.min(100, p.total)) / 100) * (h - 16));
      return `${x},${y}`;
    }).join(' ');
    const delta = hist[hist.length - 1].total - hist[0].total;
    const sign = delta > 0 ? `+${delta}` : String(delta);
    trendHtml = `<div class="trend-box"><div class="trend-cap">健康度迭代趋势 <span>最近 ${hist.length} 次快照 · 累计变化 ${sign} 分</span></div><svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}"><polyline fill="none" stroke="#2458b8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/></svg></div>`;
  }
  const skim = skimStats(r);
  const hasJd = !!(resume.target && str(resume.target.jd).trim());
  const jdM = hasJd ? matchJd(resume, resume.target.jd) : null;
  const conds = hasJd ? jdConditions(resume, resume.target.jd, o.avail) : [];
  const stageLabel = resume.target && resume.target.stage && STAGES[resume.target.stage] ? STAGES[resume.target.stage].label : '通用阶段';
  const nameTitle = o.mask ? maskedFileName(resume) : exportFileName(resume);
  const lvLabel = { error: '必改', warn: '建议', info: '提醒' };
  const toneCls = (sc) => (sc == null ? '' : sc >= 80 ? 'ok' : sc >= 60 ? 'warn' : 'bad');
  const circ = 213.63; // 2 * pi * 34
  const dashOffset = (circ * (1 - Math.max(0, Math.min(100, health.total)) / 100)).toFixed(2);
  const verdict = health.capped
    ? `存在 ${health.blockers} 处必改项（封顶 65）`
    : health.total >= 85 ? '可直接投递水准' : health.total >= 70 ? '建议精修后投递' : '建议先逐项修复';
  const earnedCount = badges.filter((b) => b.earned).length;
  const badgesHtml = badges.length
    ? `<div class="badges-wrap"><div class="badges-cap">客观里程碑徽章 <span>${earnedCount}/${badges.length} 已达成</span></div><div class="badges">${badges.map((b) => `<span class="ach${b.earned ? ' earned' : ''}" title="${esc(b.desc)}"><i>${b.earned ? '✓' : '○'}</i><b>${esc(b.title)}</b><small>${esc(b.desc)}</small></span>`).join('')}</div></div>`
    : '';
  const dimsHtml = health.dims.map((d) => `<div class="dim"><div class="dim-top"><span class="k">${esc(d.label)}</span><b class="${toneCls(d.score)}">${d.score == null ? '—' : `${d.score} 分`}</b></div><div class="bar"><i class="${toneCls(d.score)}" style="width:${d.score == null ? 0 : d.score}%"></i></div><div class="hint">${esc(d.hint)}</div></div>`).join('');
  const errN = issues.filter((i) => i.level === 'error').length;
  const warnN = issues.filter((i) => i.level === 'warn').length;
  const infoN = issues.filter((i) => i.level === 'info').length;
  const issuesHtml = issues.length
    ? issues.map((i, idx) => `<div class="iss lv-${i.level}"><span class="no">${String(idx + 1).padStart(2, '0')}</span><span class="tag">${lvLabel[i.level]}</span><span class="msg">${esc(i.msg)}</span></div>`).join('')
    : '<p class="ok-box">✓ 未检出格式或明显内容问题，可结合「面试准备」逐条演练追问口径。</p>';
  let jdHtml = '';
  if (jdM) {
    const core = jdM.terms.filter((t) => !t.bonus && !t.basic && !t.noise);
    const depthTag = { strong: '强证据·带结果', used: '经历应用', skill_only: '仅技能栏' };
    const chip = (t) => `<span class="chip ${t.status === 'covered' ? (t.depth === 'strong' ? 'ev-strong' : t.depth === 'skill_only' ? 'ev-skill' : 'ev-used') : t.status}">${esc(t.name)}${t.depth && depthTag[t.depth] ? ` <small>${depthTag[t.depth]}</small>` : t.via ? ` <small>写:${esc(t.via)}</small>` : ''}</span>`;
    jdHtml = `<section class="sec"><div class="sec-head"><h2>岗位匹配与证据深度</h2><span class="sec-meta">表面覆盖 ${jdM.covered}/${jdM.total} · 经历印证度 ${jdM.evidenceScore}%</span></div>
      ${conds.length ? `<div class="conds">${conds.map((c) => `<div class="cond c-${c.status}"><b>${esc(c.kind)}</b><span class="c-need">${esc(c.need)}</span><small>${esc(c.why)}</small></div>`).join('')}</div>` : ''}
      <div class="chips">${core.map(chip).join('') || '<span class="muted">未识别到核心技能词</span>'}</div></section>`;
  }
  const skimHtml = skim.entries.length
    ? `<section class="sec"><div class="sec-head"><h2>HR 6 秒扫读视角</h2><span class="sec-meta">${skim.entries.filter((e) => e.result).length}/${skim.entries.length} 段经历含加粗量化结果 · 加粗占比 ${skim.boldPct}%</span></div>
      <div class="sk-grid">${skim.entries.map((e) => `<div class="sk"><b>${esc(e.name)}${e.role ? ` <small>· ${esc(e.role)}</small>` : ''}</b><div class="sk-body">${e.result ? `<span class="ok">✓ ${esc(e.result)}</span>` : e.unboldResult ? `<span class="warn">! 有结果但未加粗：${esc(e.unboldResult)}</span>` : '<span class="warn">! 暂无一眼可见的量化结果</span>'}</div></div>`).join('')}</div></section>`
    : '';
  const targetMeta = resume.target.company ? `${resume.target.company}${resume.target.role ? ` · ${resume.target.role}` : ''}` : '';
  const css = `*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
body{margin:0;padding:28px 20px;background:#f4f2ec;color:#1b2230;font:13px/1.65 "PingFang SC","Microsoft YaHei",system-ui,sans-serif}
.wrap{max-width:900px;margin:0 auto;background:#fffdf9;border:1px solid #e4dfd4;border-radius:16px;overflow:hidden;box-shadow:0 16px 42px rgba(20,28,44,.08)}
.cover{display:flex;align-items:center;justify-content:space-between;gap:22px;padding:28px 32px 24px;background:linear-gradient(135deg,#1d2b48 0%,#263c67 100%);color:#f7f5ef}
.kicker{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#c9d6ee;font-weight:700;margin-bottom:6px}
.cover h1{margin:0 0 8px;font-size:24px;line-height:1.25;letter-spacing:-.01em;color:#fff}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.pill{display:inline-flex;align-items:center;padding:2px 10px;border-radius:999px;font-size:11.5px;background:rgba(255,255,255,.13);color:#edf1f9;border:1px solid rgba(255,255,255,.18)}
.pill.safe{background:rgba(46,164,90,.24);border-color:rgba(126,227,160,.45);color:#dff8e7}
.pill.raw{background:rgba(240,176,58,.24);border-color:rgba(245,208,125,.45);color:#fff1cc}
.gauge-card{flex:none;display:flex;flex-direction:column;align-items:center;padding:12px 16px;border-radius:14px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.16);min-width:146px}
.gauge{position:relative;width:82px;height:82px}.gauge svg{width:82px;height:82px;transform:rotate(-90deg)}
.gauge circle{fill:none;stroke-width:6.5}.g-bg{stroke:rgba(255,255,255,.2)}.g-fg{stroke:#6ee7a8;stroke-linecap:round}
.g-fg.warn{stroke:#f6c25b}.g-fg.bad{stroke:#f7857c}
.g-num{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:800;font-size:24px;line-height:1;color:#fff;font-variant-numeric:tabular-nums}
.g-num small{font-size:10px;font-weight:500;color:#cbd6ea;margin-top:2px}
.g-verdict{margin-top:6px;font-size:11.5px;color:#e5ebf7;text-align:center;font-weight:600}
.body{padding:24px 32px 28px}
.badges-wrap{margin-bottom:22px;padding:14px 16px;border:1px solid #eae4d8;border-radius:12px;background:#faf7f0}
.badges-cap{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:700;color:#3d4a63;margin-bottom:10px}.badges-cap span{font-weight:600;color:#6b768a}
.badges{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px}
.ach{display:grid;grid-template-columns:18px 1fr;gap:1px 6px;padding:7px 10px;border-radius:9px;border:1px solid #e6e1d6;background:#fff;color:#6c7585}
.ach i{grid-row:span 2;font-style:normal;font-weight:800;font-size:13px;line-height:1.4;text-align:center;color:#9aa3b2}
.ach b{font-size:12px;color:#4a5568}.ach small{font-size:11px;line-height:1.4;color:#7a8496}
.ach.earned{border-color:#b7ddc3;background:#effaf2}.ach.earned i,.ach.earned b{color:#166534}.ach.earned small{color:#356648}
.trend-box{margin-bottom:20px;padding:12px 16px;border:1px solid #eae4d8;border-radius:12px;background:#fff}.trend-cap{display:flex;justify-content:space-between;font-size:12px;font-weight:700;color:#3d4a63;margin-bottom:6px}.trend-cap span{font-weight:600;color:#2458b8}
.sec{margin-top:22px;padding-top:18px;border-top:1px solid #ece7dd}.sec:first-child{margin-top:0;padding-top:0;border-top:0}
.sec-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.sec h2{margin:0;font-size:16px;color:#1d2b48;padding-left:10px;border-left:3.5px solid #2458b8}
.sec-meta{font-size:12px;color:#616c7f}
.dims{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.dim{padding:11px 13px;border:1px solid #eae6dd;border-radius:10px;background:#fff}
.dim-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:13px}.dim-top .k{font-weight:700;color:#1f2a44}
.dim-top b.ok{color:#167940}.dim-top b.warn{color:#b36200}.dim-top b.bad{color:#c9362b}
.bar{height:7px;border-radius:999px;background:#ebeef4;overflow:hidden;margin-bottom:5px}.bar i{display:block;height:100%;border-radius:999px;background:#2458b8}.bar i.ok{background:#1d8546}.bar i.warn{background:#d98400}.bar i.bad{background:#cc352b}
.hint,.muted{color:#616c7f;font-size:12px}.ok{color:#167940;font-weight:600}.warn{color:#a35a00}
.ok-box{padding:12px 14px;border-radius:10px;background:#effaf2;border:1px solid #b7ddc3;color:#166534;font-weight:600;margin:0}
.iss-sum{display:inline-flex;gap:10px;font-size:12px;color:#616c7f}.iss-sum b{color:#1b2230}
.iss{display:flex;align-items:flex-start;gap:10px;padding:9px 10px;border-bottom:1px solid #f0ece3;break-inside:avoid}
.iss:last-child{border-bottom:0}.iss .no{color:#919baa;font-family:Consolas,monospace;font-weight:700;font-size:12px;min-width:22px;padding-top:1px}
.iss .tag{padding:1px 7px;border-radius:5px;font-size:11px;font-weight:700;white-space:nowrap}
.iss .msg{flex:1;min-width:0}
.lv-error .tag{background:#fdecea;color:#c9362b}.lv-warn .tag{background:#fff4e0;color:#a35a00}.lv-info .tag{background:#eef1f6;color:#5a6475}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.chip{padding:3px 10px;border-radius:999px;font-size:12px;border:1px solid transparent}
.chip.ev-strong{background:#dff3e5;color:#156231;border-color:#a9dcb9;font-weight:700}.chip.ev-used{background:#e6f4ea;color:#1d7a3e}.chip.ev-skill{background:#eef3fc;color:#2458b8;border-style:dashed;border-color:#b7ccf1}.chip.missing{background:#fdecea;color:#c9362b}.chip.similar,.chip.hidden{background:#fff4e0;color:#a35a00}.chip.alt{background:#eef7f0;color:#1d7a3e}
.conds{display:flex;flex-direction:column;gap:5px;margin-bottom:8px}
.cond{display:flex;flex-wrap:wrap;gap:6px 10px;padding:6px 10px;border-radius:8px;font-size:12px}.cond .c-need{font-weight:600}.cond.c-no{background:#fdecea;color:#8c1d18}.cond.c-ok{background:#eef7f0;color:#166534}.cond.c-ask{background:#f4f6fa;color:#3d4a63}
.sk-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px}
.sk{padding:10px 12px;border:1px solid #eae6dd;border-radius:10px;background:#fff;break-inside:avoid}.sk b{display:block;color:#1f2a44;margin-bottom:4px}.sk b small{font-weight:400;color:#6b768a}.sk-body{font-size:12.5px}
.foot{margin-top:24px;padding-top:12px;border-top:1px solid #ece7dd;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;color:#7a8496;font-size:11.5px}
@media print{body{background:#fff;padding:0}.wrap{box-shadow:none;border:0;border-radius:0}}`;
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(`简历体检报告-${nameTitle}`)}</title><style>${css}</style></head><body><div class="wrap">
    <header class="cover">
      <div>
        <div class="kicker">Resume Workbench · 简历体检与岗位诊断报告</div>
        <h1>${esc(nameTitle)}</h1>
        <div class="pills">
          <span class="pill">${esc(stageLabel)}</span>
          ${targetMeta ? `<span class="pill">目标：${esc(targetMeta)}</span>` : ''}
          ${ats ? `<span class="pill">ATS 解析度 ${ats.score}/100</span>` : ''}
          <span class="pill ${o.mask ? 'safe' : 'raw'}">${o.mask ? '已脱敏（可安全分享）' : '未脱敏（分享前请检查隐私）'}</span>
          <span class="pill">${esc(new Date().toLocaleString('zh-CN', { hour12: false }))}</span>
        </div>
      </div>
      <div class="gauge-card">
        <div class="gauge">
          <svg viewBox="0 0 82 82"><circle class="g-bg" cx="41" cy="41" r="34"/><circle class="g-fg ${toneCls(health.total)}" cx="41" cy="41" r="34" stroke-dasharray="${circ}" stroke-dashoffset="${dashOffset}"/></svg>
          <div class="g-num">${health.total}<small>/ 100</small></div>
        </div>
        <div class="g-verdict">${esc(verdict)}</div>
      </div>
    </header>
    <main class="body">
      ${badgesHtml}
      ${trendHtml}
      <section class="sec"><div class="sec-head"><h2>五维健康度诊断</h2><span class="sec-meta">本机规则评分 · 仅供参考</span></div><div class="dims">${dimsHtml}</div></section>
      ${jdHtml}
      <section class="sec"><div class="sec-head"><h2>体检问题明细</h2><span class="iss-sum"><span>必改 <b>${errN}</b></span><span>建议 <b>${warnN}</b></span><span>提醒 <b>${infoN}</b></span></span></div>${issuesHtml}</section>
      ${skimHtml}
      <footer class="foot"><span>由「简历工作台」在浏览器本机 100% 离线生成</span><span>规则评分不代表招聘方最终筛选结果</span></footer>
    </main>
  </div></body></html>`;
}
