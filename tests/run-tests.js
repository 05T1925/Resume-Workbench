// 公开版核心逻辑测试：node tests/run-tests.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = path.join(__dirname, '..', 'src');
const code = ['core', 'render', 'checks', 'journey', 'prep', 'assist', 'pdf', 'storage']
  .map((m) => fs.readFileSync(path.join(src, 'js', `${m}.js`), 'utf8')).join('\n');
const seed = JSON.parse(fs.readFileSync(path.join(src, 'seed.json'), 'utf8'));
const ctx = vm.createContext({ console, TextDecoder, DecompressionStream });
vm.runInContext(`${code}\nthis.api = {
  normalize, maskedResume, parseRich, richHtml, plain, dateText, replaceInResume, extractResumeKpis, extractResumeSkills, auditFreeCanvas, resolveHeaderStyle, buildFileNamePreset, FILE_NAME_PRESETS, polishTextLine, polishResumeText, syncProfileToDocs, buildVersionMatrix, toggleMatrixCell, planOnePageStrategies, packLibrary, unpackLibrary, auditLibraryIntegrity, pruneOrphanSnaps, sheetHtml, extraCss, resumeMarkdown, resumePlainText, applicationFields, wordDocHtml, resumeSvgMarkup,
  resolveAccent, TEMPLATES, ACCENTS, DENSITIES, HEADER_STYLES, INLINE_ICONS, TYPO_SPEC, TEXT_COLORS, UI_THEMES, resolveUiTheme,
  sanitizeCustomCss, matchJd, jdConditions, jdDemand, lintResume, resumeHealth, resumeBadges, resumeMetrics, atsSimulate, pitchDrafts, cnNumText,
  fillerStats, pauseStats, rehearseReport, normRehearsals, lastRehearsal,
  normJourney, backupBundle, parseImport, mergeJourney, parseDrills,
  searchResume, normApp, normOffer, offerSummary, normAvail, contentText, resumePrompt, factGuard,
  mergeFromMarkdown, diagnosticReportHtml
};`, ctx);
const A = ctx.api;
const fresh = () => A.normalize(JSON.parse(JSON.stringify(seed))).value;
const ASSETS = { photo: 'data:image/jpeg;base64,AAA', logos: {}, icons: { phone: 'p', envelope: 'e', user: 'u', star: 's', github: 'g' } };
let passed = 0;
const failed = [];
function test(name, fn) {
  try { fn(); passed += 1; } catch (e) { failed.push(`${name}\n    ${e.message}`); }
}

test('虚构示例能通过数据校验', () => {
  const r = fresh();
  assert.ok(r && r.profile.name === '张示例' && r.profile.email === 'demo@example.com');
  assert.ok(r.sections.length === 3 && r.sections[2].entries.length === 2);
});

test('脱敏会隐去姓名、完整联系方式、主页和照片', () => {
  const m = A.maskedResume(fresh());
  assert.ok(m.profile.name === '张同学' && m.profile.phone === '138****0000');
  assert.ok(m.profile.email === 'd***@example.com' && m.profile.photo === '');
  assert.ok(!m.profile.homepage.includes('github.com'));
});

test('富文本支持加粗，且会转义 HTML', () => {
  assert.strictEqual(A.richHtml('**结果** <script>'), '<strong>结果</strong> &lt;script&gt;');
  assert.strictEqual(A.plain('**结果** <script>'), '结果 <script>');
});

test('预览渲染包含虚构示例，不包含内联脚本注入', () => {
  const html = A.sheetHtml(fresh(), { assets: ASSETS, locatable: true });
  assert.ok(html.includes('张示例') && html.includes('校园任务协作平台'));
  assert.ok(!html.includes('<script>'));
});

test('Markdown 导出包含技能、教育和项目', () => {
  const md = A.resumeMarkdown(fresh());
  assert.ok(md.includes('## 专业技能') && md.includes('示例大学') && md.includes('Redis'));
});

test('JD 匹配能识别已写和缺失技能', () => {
  const m = A.matchJd(fresh(), '熟悉 Java、Redis，了解 RAG、Function Calling；有 Kafka 经验优先。');
  const byName = new Map(m.terms.map((t) => [t.name, t.status]));
  assert.ok(byName.get('Java') === 'covered' && byName.get('Redis') === 'covered');
  assert.ok(byName.get('RAG') === 'covered' && byName.get('Kafka') === 'missing');
});

test('ReAct 与 React 是不同词条', () => {
  const names = A.matchJd(fresh(), '了解 ReAct 范式；熟悉 React 或 Vue 前端开发优先。').terms.map((t) => t.name);
  assert.ok(names.includes('ReAct') && names.includes('React'));
});

test('到岗条件参与 JD 硬门槛判断', () => {
  const jd = '本科及以上，2028 届，每周实习 4 天，至少 6 个月，尽快到岗。';
  const rows = A.jdConditions(fresh(), jd, { days: 5, months: 6, start: '2026-12-07', today: '2026-12-05' });
  assert.ok(rows.length >= 4 && rows.every((x) => x.status === 'ok'), JSON.stringify(rows));
});

test('投递话术只用示例事实，Boss 草稿不超过 150 字', () => {
  const r = fresh();
  r.target.company = '示例科技';
  const jd = '岗位：后端开发实习生。熟悉 Java、Redis。每周实习 4 天，至少 6 个月。邮件标题：姓名-学校-岗位';
  const out = A.pitchDrafts(r, jd, { days: 5, months: 6, start: '2026-12-07' }, { today: '2026-12-05' });
  assert.strictEqual(out.drafts.length, 3);
  assert.ok(out.drafts[0].count <= 150 && out.drafts[1].subject.includes('张示例'));
  assert.ok(!JSON.stringify(out).includes('undefined'));
});

test('转写中的明确中文数字会换算，普通措辞不受影响', () => {
  assert.strictEqual(A.cnNumText('从一百八十毫秒降到六十五毫秒'), '从180毫秒降到65毫秒');
  assert.strictEqual(A.cnNumText('通过率提升百分之二十三点六'), '通过率提升23.6%');
  assert.strictEqual(A.cnNumText('这个十分重要，千万别改'), '这个十分重要，千万别改');
});

test('口头禅计数并合并“呃 / 额”', () => {
  const rows = [...A.fillerStats('嗯嗯，然后就是一个示例，呃，额，然后')];
  const map = Object.fromEntries(rows.map((x) => [x.w, x.n]));
  assert.ok(map.然后 === 2 && map.就是 === 1 && map.嗯 === 1 && map.呃 === 2);
});

test('停顿分析能识别开口等待和长停顿', () => {
  const levels = [];
  const add = (sec, value) => { for (let i = 0; i < sec * 20; i += 1) levels.push(typeof value === 'function' ? value(i) : value); };
  add(1, 0.002); add(3, (i) => (i % 8 === 7 ? 0.003 : 0.06)); add(3.5, 0.002); add(2, 0.06); add(0.5, 0.002);
  const ps = A.pauseStats(levels, 50);
  assert.ok(ps.start === 1 && ps.speak === 8.5 && ps.pauses.length === 1, JSON.stringify(ps));
  assert.ok(ps.pauses[0].at === 4 && ps.pauses[0].len === 3.5);
});

test('连续讲话、没有长静音时不会误判为没声音', () => {
  const levels = Array.from({ length: 20 }, () => 0.002).concat(Array.from({ length: 1200 }, () => 0.06));
  const ps = A.pauseStats(levels, 50);
  assert.ok(!ps.silent && ps.start === 1 && ps.speak === 60 && ps.pauses.length === 0, JSON.stringify(ps));
});

test('口述演练报告包含时长、停顿和口头禅', () => {
  const levels = Array.from({ length: 20 }, () => 0.002).concat(Array.from({ length: 1200 }, () => 0.06));
  const rep = A.rehearseReport({ levels, stepMs: 50, text: '面试官好，我是张示例，然后介绍一个项目。', draft: '平均响应由 180 ms 降至 65 ms', resume: fresh(), range: [45, 75, 60] });
  assert.ok(rep.stats.dur === 60 && rep.stats.start === 1 && rep.stats.pauses === 0);
  assert.ok(rep.rows.some((x) => /口头禅/.test(x.msg)));
});

test('备份与恢复带到岗条件和演练成绩，不存转写原文', () => {
  const lib = Object.assign({ docs: [{ id: 'demo', name: '示例', updatedAt: 1, resume: fresh() }] }, A.normJourney({
    avail: { days: 5, months: 6, start: '2026-12-07' },
    rehearsals: [{ at: 1764800000000, key: 'intro1', dur: 61, pauses: 2, fillers: 3, text: '不应保存' }],
  }));
  const parsed = A.parseImport(JSON.stringify(A.backupBundle(lib)), 'backup.json');
  assert.ok(parsed.docs.length === 1 && parsed.journey.avail.days === 5);
  assert.ok(parsed.journey.rehearsals.length === 1 && !('text' in parsed.journey.rehearsals[0]));
});

test('面试记录与演练成绩可以合并', () => {
  const lib = Object.assign({ apps: [], rehearsals: [] }, A.normJourney({}));
  A.mergeJourney(lib, A.normJourney({
    apps: [{ id: 'a1', company: '示例科技', status: 'applied' }],
    rehearsals: [{ at: 1764800000000, key: 'intro1', dur: 60 }],
  }));
  assert.ok(lib.apps.length === 1 && lib.rehearsals.length === 1);
});

test('准备稿只收问题与答法，不收反问', () => {
  const md = '# 示例公司｜后端实习准备\n\n## 常见问题\n\n### 1. 为什么做后端？\n\n因为喜欢把复杂流程做成稳定服务。\n\n## 反问\n\n- 团队如何分工？\n';
  const parsed = A.parseDrills(md, '示例公司-准备.md');
  assert.ok(parsed.items.length === 1 && parsed.items[0].q === '为什么做后端？');
});

test('全文查找能找到正文和备注', () => {
  const hits = [...A.searchResume(fresh(), 'Redis')];
  assert.ok(hits.length > 0 && hits.every((x) => x.path));
});

test('多套纯 CSS 皮肤、字体、表头对齐能安全规整并渲染', () => {
  const r = fresh();
  r.layout.template = 'sidebar';
  r.layout.font = 'serif';
  r.layout.headerAlign = 'center';
  r.layout.customCss = '.section-title { letter-spacing: 1px; }';
  const norm = A.normalize(r).value;
  assert.strictEqual(norm.layout.template, 'sidebar');
  assert.strictEqual(norm.layout.font, 'serif');
  assert.strictEqual(norm.layout.headerAlign, 'center');
  const html = A.sheetHtml(norm, { assets: ASSETS, locatable: false });
  assert.ok(html.includes('data-template="sidebar"') && html.includes('data-header-align="center"'));
  const css = A.extraCss(norm.layout);
  assert.ok(css.includes('.sheet :is(.section-title) { letter-spacing: 1px; }'));
});

test('自定义 CSS 消毒器会拒绝外部资源、@ 规则与标签逃逸', () => {
  assert.ok(A.sanitizeCustomCss('@import url("https://x.test/a.css");').error);
  assert.ok(A.sanitizeCustomCss('body { background: url(https://x.test/1.png); }').error);
  assert.ok(A.sanitizeCustomCss('a { color: red; } </style><script>alert(1)</script>').error);
  const ok = A.sanitizeCustomCss('.code { color: #2458b8; padding: 0 3px; }');
  assert.strictEqual(ok.error, '');
  assert.ok(ok.css.includes('.sheet :is(.code)'));
});

test('JD 技能按证据深度分为强证据、经历应用与仅列技能栏', () => {
  const r = fresh();
  r.sections[0].lines.push({ id: 'l-only', label: '中间件', text: '了解 Docker、Nginx', memo: '' });
  r.sections[2].entries[0].bullets.push({ id: 'b-plan', label: '规划', text: '计划引入 Kubernetes 做容器编排', memo: '' });
  const m = A.matchJd(r, '熟悉 Java、Redis、Docker、Kubernetes。');
  const byName = new Map(m.terms.map((t) => [t.name, t]));
  assert.strictEqual(byName.get('Redis').depth, 'strong');
  assert.strictEqual(byName.get('Docker').depth, 'skill_only');
  assert.strictEqual(byName.get('Kubernetes').depth, 'skill_only');
  assert.ok(m.evidenceScore > 0 && m.evidenceScore < 100 && m.skillOnlyCount >= 2);
});

test('深度体检能检出空话、工作量数字、压测缺环境、并发缺容错与渲染越界', () => {
  const r = fresh();
  r.sections[2].entries[0].bullets = [
    { id: 'b1', label: '推进', text: '全方位赋能核心业务，构建价值闭环实现提质增效', memo: '' },
    { id: 'b2', label: '编码', text: '编写 5000 行代码并参与 12 次会议', memo: '' },
    { id: 'b3', label: '提效', text: '重构流程后整体效率提升 35%', memo: '' },
    { id: 'b4', label: '压测', text: '核心接口压测 QPS 达到 12000', memo: '' },
    { id: 'b5', label: '抢购', text: '处理秒杀场景下的并发写冲突请求', memo: '' },
  ];
  const issues = A.lintResume(r, { fill: 0.9, geom: { overflows: [{ loc: 'sections.2.entries.0.bullets.0.text', overPx: 18 }], brokenImgs: ['证件照'] } });
  const msgs = issues.map((x) => x.msg).join('\n');
  assert.ok(msgs.includes('空泛措辞'), msgs);
  assert.ok(msgs.includes('更像工作量'), msgs);
  assert.ok(msgs.includes('具体衡量的指标'), msgs);
  assert.ok(msgs.includes('压测 / 吞吐数字'), msgs);
  assert.ok(msgs.includes('保护机制'), msgs);
  assert.ok(msgs.includes('横向超出纸张边界'), msgs);
  assert.ok(msgs.includes('图片未成功加载'), msgs);
  const h = A.resumeHealth(r, issues, { fill: 0.9 });
  assert.ok(h.blockers >= 1 && h.total <= 65 && h.dims.length === 5);
});

test('求职阶段与审阅语气会注入提示词，FactGuard 拦截未上线与越权改写', () => {
  const r = fresh();
  r.target.stage = 'summer_intern';
  r.target.tone = 'sharp';
  const prompt = A.resumePrompt(r, 'polish');
  assert.ok(prompt.includes('暑期实习') && prompt.includes('犀利挑刺'));
  const w1 = A.factGuard('目前仅在本地测试通过，尚未上线。', '已在生产环境全面落地并上线运行。');
  assert.ok(w1.some((x) => x.level === 'danger' && x.msg.includes('交付状态失真')));
  const w2 = A.factGuard('由导师负责核心架构设计，我协助编写测试脚本。', '本人独立主导完成核心架构设计与测试脚本。');
  assert.ok(w2.some((x) => x.level === 'danger'));
});

test('Markdown 双向同步会保留原有要点 id、面试备注和隐藏经历', () => {
  const r = fresh();
  r.sections[2].entries[0].memo = '整段经历口径：本地评测集';
  r.sections[2].entries[0].bullets[0].memo = '口径：压测 100 并发';
  r.sections[2].entries[1].hidden = true;
  const origId = r.sections[2].entries[0].bullets[0].id;
  const md = A.resumeMarkdown(r).replace('高并发', '大流量');
  const merged = A.mergeFromMarkdown(r, md);
  assert.strictEqual(merged.reason, '');
  assert.strictEqual(merged.resume.sections[2].entries[0].memo, '整段经历口径：本地评测集');
  assert.strictEqual(merged.resume.sections[2].entries[0].bullets[0].id, origId);
  assert.strictEqual(merged.resume.sections[2].entries[0].bullets[0].memo, '口径：压测 100 并发');
  assert.ok(merged.resume.sections[2].entries.some((e) => e.hidden));
});

test('离线 HTML 诊断报告支持脱敏、SVG 仪表盘、趋势图、ATS 评分与徽章且不注入脚本', () => {
  const r = fresh();
  r.target.jd = '熟悉 Java、Redis、Kafka。';
  const html = A.diagnosticReportHtml(r, { mask: true, history: [{ ts: 1, total: 68 }, { ts: 2, total: 86 }] });
  assert.ok(html.includes('简历体检与岗位诊断报告') && html.includes('已脱敏'));
  assert.ok(html.includes('<svg viewBox="0 0 82 82">') && html.includes('客观里程碑徽章'));
  assert.ok(html.includes('健康度迭代趋势') && html.includes('ATS 解析度'));
  assert.ok(!html.includes('demo@example.com') && !html.includes('<script>'));
});

test('10 套模板皮肤、自定义十六进制主题色、==高亮==、行距与两端对齐能正确规范化与渲染', () => {
  const r = fresh();
  r.layout.template = 'editorial';
  r.layout.accentHex = '#1e5b4f';
  r.layout.justify = true;
  r.layout.lineHeight = 1.42;
  const norm = A.normalize(r).value;
  assert.strictEqual(norm.layout.template, 'editorial');
  assert.strictEqual(norm.layout.accentHex, '#1e5b4f');
  assert.strictEqual(norm.layout.justify, true);
  assert.strictEqual(norm.layout.lineHeight, 1.42);
  const ac = A.resolveAccent(norm.layout);
  assert.strictEqual(ac.main, '#1e5b4f');
  assert.ok(/^#[0-9a-f]{6}$/.test(ac.soft) && /^#[0-9a-f]{6}$/.test(ac.sub));
  const css = A.extraCss(norm.layout);
  assert.ok(css.includes('--accent-main: #1e5b4f') && css.includes('text-align: justify') && css.includes('line-height: 1.42 !important'));
  assert.strictEqual(Object.keys(A.TEMPLATES).length, 13);
  assert.strictEqual(Object.keys(A.ACCENTS).length, 8);
  norm.layout.template = 'dualbar';
  assert.ok(A.extraCss(norm.layout).includes('border-bottom: 3px double'));
  norm.layout.template = 'timeline';
  assert.ok(A.extraCss(norm.layout).includes('data-template="timeline"'));
  norm.layout.template = 'executive';
  assert.ok(A.extraCss(norm.layout).includes('data-template="executive"'));
  assert.strictEqual(A.richHtml('吞吐提升 ==3.2 倍=='), '吞吐提升 <mark class="hl">3.2 倍</mark>');
  assert.strictEqual(A.plain('吞吐提升 ==3.2 倍=='), '吞吐提升 3.2 倍');
});

test('ATS 机读模拟、实时指标、句首动词重复检测与 Word 兼容导出正常工作', () => {
  const r = fresh();
  const ats = A.atsSimulate(r);
  assert.ok(ats.score >= 80 && ats.linearText.includes('张示例') && ats.fields.length === 6);
  const m = A.resumeMetrics(r);
  assert.ok(m.totalChars > 100 && m.bulletCount >= 4 && m.skimSec >= 4);
  r.sections[2].entries[0].bullets = [
    { id: 'v1', label: 'A', text: '负责核心订单接口重构与监控告警', memo: '' },
    { id: 'v2', label: 'B', text: '负责缓存一致性治理与慢查询排查', memo: '' },
    { id: 'v3', label: 'C', text: '负责异步任务补偿机制设计与回归', memo: '' },
  ];
  const issues = A.lintResume(r, { fill: 0.9 });
  assert.ok(issues.some((i) => i.msg.includes('都以「负责」开头')));
  const doc = A.wordDocHtml(r, { mask: true });
  assert.ok(doc.includes('WordSection1') && doc.includes('张同学') && !doc.includes('demo@example.com'));
});

test('客观成就徽章按必改项、一页占比、6 秒钩子与 JD 证据正确解锁', () => {
  const r = fresh();
  r.target.jd = '熟悉 Java、Redis。';
  const issues = A.lintResume(r, { fill: 0.9 });
  const h = A.resumeHealth(r, issues, { fill: 0.9 });
  const badges = A.resumeBadges(r, issues, h, { fill: 0.9 });
  const byKey = new Map(badges.map((b) => [b.key, b]));
  assert.strictEqual(byKey.get('onepage').earned, true);
  assert.strictEqual(byKey.get('onepage').title, '一页大师');
  assert.ok(byKey.has('clean') && byKey.has('hook') && byKey.has('quant') && byKey.has('memo') && byKey.has('jdfit'));
  const overBadges = A.resumeBadges(r, issues, h, { fill: 1.12 });
  assert.strictEqual(overBadges.find((b) => b.key === 'onepage').earned, false);
});

test('精细排版矩阵、正文墨色、无限长纸、矢量图标短码、自由画布元素与 SVG 导出正常工作', () => {
  const r = fresh();
  r.layout.textColor = '#282c34';
  r.layout.paperMode = 'long';
  r.layout.typo = { namePt: 26, secPt: 15.5, secGap: 14, entryGap: 8, bulletGap: 3 };
  r.layout.freeItems = [
    { id: 'fl1', kind: 'heading', x: 40, y: 60, w: 200, h: 32, text: '核心亮点', color: '#2458b8', fontSize: 18, groupId: 'g1' },
    { id: 'fl2', kind: 'icon', x: 260, y: 60, w: 28, h: 28, icon: 'star', groupId: 'g1' },
  ];
  const norm = A.normalize(r).value;
  assert.strictEqual(norm.layout.textColor, '#282c34');
  assert.strictEqual(norm.layout.paperMode, 'long');
  assert.strictEqual(norm.layout.typo.namePt, 26);
  assert.strictEqual(norm.layout.freeItems.length, 2);
  const css = A.extraCss(norm.layout);
  assert.ok(css.includes('--ink-body: #282c34') && css.includes('font-size: 26pt !important') && css.includes('.sheet.paper-long'));
  const html = A.sheetHtml(norm, { assets: ASSETS, mask: false, locatable: true, guide: true });
  assert.ok(html.includes('paper-long') && html.includes('data-free-id="fl1"') && html.includes('data-free-group="g1"') && !html.includes('id="pageGuide"'));
  assert.ok(A.richHtml(':star: 荣获一等奖').includes('<svg class="ri"') && A.plain(':star: 荣获一等奖') === ' 荣获一等奖');
  assert.strictEqual(Object.keys(A.INLINE_ICONS).length, 24);
  const svg = A.resumeSvgMarkup(norm, { assets: ASSETS, mask: true, css: '' }, 794, 1123);
  assert.ok(svg.startsWith('<svg ') && svg.includes('<foreignObject') && svg.includes('张同学') && !svg.includes('demo@example.com'));
});

test('英文双语模式、自由画布图片元素、查找替换与机械格式自动修复全部正常工作', () => {
  const r = fresh();
  r.layout.lang = 'en';
  r.sections[2].entries[0].end = '至今';
  r.layout.freeItems = [
    { id: 'img1', kind: 'image', x: 500, y: 200, w: 80, h: 80, imgData: 'data:image/png;base64,AAA' },
  ];
  const norm = A.normalize(r).value;
  assert.strictEqual(norm.layout.lang, 'en');
  assert.strictEqual(A.dateText(norm.sections[2].entries[0], 'en'), '2026.03 – Present');
  const html = A.sheetHtml(norm, { assets: ASSETS, mask: false, locatable: true, guide: true });
  assert.ok(html.includes('data-lang="en"') && html.includes('End of Page 1 (A4)') && html.includes('data-free-id="img1"') && html.includes(': </strong>'));
  // 查找替换
  const rep = A.replaceInResume(norm, 'Redis', 'Valkey');
  assert.ok(rep.count >= 1 && rep.paths.length >= 1);
  // 术语大小写、重复标点、混用括号均生成可自动修复的 fix
  norm.layout.lang = undefined;
  norm.sections[2].entries[0].bullets = [
    { id: 'fx1', label: '缓存', text: '使用 mysql 优化慢查询(含索引）提升吞吐。。', memo: '' },
  ];
  const issues = A.lintResume(norm, { fill: 0.9 });
  const fixes = issues.filter((i) => i.fix);
  assert.ok(fixes.some((i) => i.fix.kind === 'term:MySQL' && i.fix.after.includes('MySQL')));
  assert.ok(fixes.some((i) => i.fix.kind === 'bracket' && i.fix.after.includes('（含索引）')));
  assert.ok(fixes.some((i) => i.fix.kind === 'duppunct' && !i.fix.after.includes('。。')));
});

test('自由画布全量组件（经历板块/双栏/表格/三角形/手绘路径/锁定/横版与自定义纸张底色）正常规整与渲染', () => {
  const r = fresh();
  r.layout.canvasPaper = 'a4h';
  r.layout.paperBg = '#fdfbf7';
  r.layout.freeItems = [
    { id: 'ec1', kind: 'expCard', x: 40, y: 80, w: 500, h: 90, text: '某公司 · 后端实习', subtext: '2026.01-2026.06', col2: '重构核心链路', locked: true },
    { id: 'dc1', kind: 'dualCol', x: 40, y: 190, w: 500, h: 80, text: '左栏技能', col2: '右栏奖项' },
    { id: 'tb1', kind: 'table', x: 40, y: 290, w: 420, h: 100, rows: 2, cols: 3, cells: ['指标', '优化前', '优化后', 'P99', '180ms', '42ms'] },
    { id: 'tr1', kind: 'triangle', x: 560, y: 80, w: 64, h: 56, fill: '#eef4ff', stroke: '#2458b8' },
    { id: 'pt1', kind: 'path', x: 560, y: 160, w: 120, h: 60, points: [[0, 0], [40, 30], [120, 10]], strokeWidth: 3, color: '#2458b8' },
    { id: 'ic1', kind: 'icon', x: 700, y: 80, w: 28, h: 28, icon: 'wechat' },
  ];
  const norm = A.normalize(r).value;
  assert.strictEqual(norm.layout.canvasPaper, 'a4h');
  assert.strictEqual(norm.layout.paperBg, '#fdfbf7');
  assert.strictEqual(norm.layout.freeItems.length, 6);
  assert.strictEqual(norm.layout.freeItems[0].locked, true);
  assert.strictEqual(norm.layout.freeItems[2].rows, 2);
  assert.strictEqual(norm.layout.freeItems[2].cols, 3);
  assert.strictEqual(norm.layout.freeItems[2].cells.length, 6);
  assert.strictEqual(norm.layout.freeItems[4].points.length, 3);
  const css = A.extraCss(norm.layout);
  assert.ok(css.includes('size: A4 landscape') && css.includes('1123px') && css.includes('background: #fdfbf7'));
  const html = A.sheetHtml(norm, { assets: ASSETS, mask: false, locatable: true, guide: true });
  assert.ok(html.includes('fl-card') && html.includes('fl-dual') && html.includes('fl-tbl') && html.includes('<polygon') && html.includes('<path d="M0 0 L40 30 L120 10"') && html.includes('fl-locked'));
  // 自定义宽高纸张
  norm.layout.canvasPaper = 'custom';
  norm.layout.canvasW = 900;
  norm.layout.canvasH = 1280;
  const customNorm = A.normalize(norm).value;
  assert.strictEqual(customNorm.layout.canvasW, 900);
  assert.strictEqual(customNorm.layout.canvasH, 1280);
  const customCss = A.extraCss(customNorm.layout);
  assert.ok(customCss.includes('900px') && customCss.includes('1280px'));
  // 自由画布「数据亮点条」自动提取当前简历真实量化数字
  const kpis = A.extractResumeKpis(fresh());
  assert.strictEqual(kpis.length, 3);
  assert.ok(kpis.some((k) => /\d/.test(k.value) && (k.value.includes('180') || k.value.includes('65') || k.value.includes('26') || k.value.includes('12'))));
});

test('纯文本简历导出、网申 YYYY-MM 与字数统计、Offer 总包核算正常工作', () => {
  const r = fresh();
  const txt = A.resumePlainText(r, { mask: false });
  assert.ok(txt.includes('张示例') && txt.includes('【项目经历】') && !txt.includes('**') && !txt.includes('##'));
  const maskedTxt = A.resumePlainText(r, { mask: true });
  assert.ok(maskedTxt.includes('张同学') && !maskedTxt.includes('demo@example.com'));
  const fields = A.applicationFields(r);
  const proj = fields.find((f) => f.section === '项目经历');
  assert.ok(proj && proj.fields.some((f) => f.label === '开始时间' && f.value === '2026-03'));
  assert.ok(proj.fields.some((f) => f.label === '描述' && f.chars > 30));
  const app = A.normApp({
    company: '示例科技', role: '后端开发', status: 'offer',
    offer: { base: 25, months: 16, housing: 1.5, signOn: 3, equity: 6, city: '上海', deadline: '2026-11-15', note: '核心业务组' },
  });
  assert.ok(app.offer && app.offer.base === 25 && app.offer.city === '上海');
  const sum = A.offerSummary(app.offer);
  // (25*16 + 1.5*12)/10 + 3 = (400 + 18)/10 + 3 = 44.8; total = 50.8
  assert.strictEqual(sum.monthlyK, 26.5);
  assert.strictEqual(sum.cashW, 44.8);
  assert.strictEqual(sum.totalW, 50.8);
  assert.strictEqual(A.normApp({ company: '无薪资' }).offer, undefined);
});

test('原稿块偏移与样式微调、背景/前景分层、隐藏图层、旋转与 8 点手柄正常规整与渲染', () => {
  const r = fresh();
  r.layout.blockTweaks = {
    'sections.2.entries.0.bullets.0.text': { dx: 16, dy: -8, w: 540, fontSize: 13.5, pad: 6, color: '#1b3d80', bg: '#eef3fc', borderColor: '#2458b8', borderW: 1, radius: 6 },
    'invalid loc!': { dx: 10 },
  };
  r.layout.freeItems = [
    { id: 'bg1', kind: 'rect', x: 20, y: 20, w: 200, h: 80, behind: true, dashed: true, rotate: 15, stroke: '#2458b8', strokeWidth: 2 },
    { id: 'fg1', kind: 'text', x: 100, y: 120, w: 180, h: 36, text: '高亮标签', bold: true, italic: true, underline: true, align: 'center', flipX: true },
    { id: 'hd1', kind: 'rect', x: 50, y: 50, w: 60, h: 60, hidden: true },
  ];
  const norm = A.normalize(r).value;
  assert.ok(norm.layout.blockTweaks && norm.layout.blockTweaks['sections.2.entries.0.bullets.0.text']);
  assert.strictEqual(norm.layout.blockTweaks['invalid loc!'], undefined);
  assert.strictEqual(norm.layout.blockTweaks['sections.2.entries.0.bullets.0.text'].dx, 16);
  assert.strictEqual(norm.layout.freeItems[0].behind, true);
  assert.strictEqual(norm.layout.freeItems[0].rotate, 15);
  assert.strictEqual(norm.layout.freeItems[1].bold, true);
  assert.strictEqual(norm.layout.freeItems[2].hidden, true);
  const css = A.extraCss(norm.layout);
  assert.ok(css.includes('transform: translate(16px, -8px)') && css.includes('width: 540px !important') && css.includes('background: #eef3fc !important'));
  const html = A.sheetHtml(norm, { assets: ASSETS, mask: false, locatable: true, guide: true });
  assert.ok(html.includes('free-layer-bg') && html.includes('data-free-id="bg1"') && html.includes('rotate(15deg)'));
  assert.ok(html.includes('data-free-id="fg1"') && html.includes('text-align:center') && html.includes('data-fl-dir="nw"') && html.includes('data-fl-rot="1"'));
  assert.ok(!html.includes('data-free-id="hd1"'));
  // 导出（locatable: false）时依然保留 data-loc 使 blockTweaks 生效，但不输出交互手柄
  const expHtml = A.sheetHtml(norm, { assets: ASSETS, mask: false, locatable: false, guide: false });
  assert.ok(expHtml.includes('data-loc="sections.2.entries.0.bullets.0.text"') && !expHtml.includes('data-fl-rot="1"'));
});

test('技能胶囊自动提取与自由画布打印安全/遮挡体检正常工作', () => {
  const r = fresh();
  const skills = A.extractResumeSkills(r);
  assert.ok(skills.length >= 4 && skills.some((s) => /Java|Spring|MySQL|Redis|Python/i.test(s)));
  const audit = A.auditFreeCanvas({
    marginT: 7, marginB: 8, marginX: 10,
    freeItems: [
      { id: 'rib', kind: 'band', x: 0, y: 0, w: 794, h: 6, fill: '#2458b8', behind: true },
      { id: 'oob', kind: 'text', x: 4, y: 200, w: 120, h: 30, fill: 'transparent' },
      { id: 'cov', kind: 'rect', x: 100, y: 200, w: 200, h: 60, fill: '#eef3fc', opacity: 1 },
    ],
  });
  assert.ok(!audit.outOfBounds.includes('rib'));
  assert.ok(audit.outOfBounds.includes('oob'));
  assert.ok(audit.coveringText.includes('cov') && !audit.coveringText.includes('rib'));
});

test('页头压缩整合（整合极简/单行极省）、极密间距、9pt 字号与 3 套极省高密模板正常工作', () => {
  const r = fresh();
  r.layout.template = 'compact';
  r.layout.density = 'ultra';
  r.layout.fontSize = 9;
  const n1 = A.normalize(r).value;
  assert.strictEqual(n1.layout.template, 'compact');
  assert.strictEqual(n1.layout.density, 'ultra');
  assert.strictEqual(n1.layout.fontSize, 9);
  assert.strictEqual(A.resolveHeaderStyle(n1.layout), 'compact');
  const h1 = A.sheetHtml(n1, { assets: ASSETS, mask: false, locatable: true, guide: true });
  assert.ok(h1.includes('header-compact') && h1.includes('data-fit-spacing="ultra"') && h1.includes('data-loc="profile.phone"') && h1.includes('data-loc="profile.identity"'));
  const c1 = A.extraCss(n1.layout);
  assert.ok(c1.includes('data-template="compact"') && c1.includes('data-fit-lh="ultra"'));
  // 单行页头模板自动启用 inline 极省页头
  n1.layout.template = 'oneliner';
  assert.strictEqual(A.resolveHeaderStyle(n1.layout), 'inline');
  const h2 = A.sheetHtml(n1, { assets: ASSETS, mask: false, locatable: true, guide: false });
  assert.ok(h2.includes('header-inline') && h2.includes('header-inline-row'));
  // 任意模板可手动指定单行页头覆盖
  n1.layout.template = 'asu';
  n1.layout.headerStyle = 'inline';
  const n3 = A.normalize(n1).value;
  assert.strictEqual(n3.layout.headerStyle, 'inline');
  assert.strictEqual(A.resolveHeaderStyle(n3.layout), 'inline');
  // 大厂密集模板
  n3.layout.template = 'atsdense';
  delete n3.layout.headerStyle;
  assert.strictEqual(A.resolveHeaderStyle(n3.layout), 'compact');
  assert.ok(A.extraCss(n3.layout).includes('data-template="atsdense"'));
});

test('导出文件名快捷规范支持校招/社招 4 种规则并自动清理非法字符', () => {
  const r = fresh();
  r.target.company = '示例/科技:总部';
  r.target.role = '后端 / Agent 开发';
  assert.strictEqual(A.FILE_NAME_PRESETS.length, 4);
  const fDefault = A.buildFileNamePreset(r, 'default');
  const fCompany = A.buildFileNamePreset(r, 'company');
  const fPhone = A.buildFileNamePreset(r, 'phone');
  const fGrad = A.buildFileNamePreset(r, 'grad');
  assert.ok(fDefault.includes('张示例') && fDefault.includes('示例大学') && !/[\/\\:*?"<>|]/.test(fDefault));
  assert.ok(fCompany.startsWith('示例') && fCompany.includes('张示例') && !/[\/\\:*?"<>|]/.test(fCompany));
  assert.ok(fPhone.includes('13800000000') && fPhone.includes('张示例'));
  assert.ok(fGrad.includes('张示例') && /2028届|本科/.test(fGrad));
});

test('全文排版清洗只修复机械标点空格与箭头，绝不篡改代码、网址与数字事实', () => {
  const line = A.polishTextLine('缓存  优化 ： 将 延迟 180ms -> 65ms ， 详见 https://example.com/a->b 与 `a -> b` 。 ');
  assert.strictEqual(line, '缓存优化：将延迟 180ms → 65ms，详见 https://example.com/a->b 与 `a -> b`。');
  const r = fresh();
  r.sections[2].entries[0].bullets[0].label = '核心优化：';
  r.sections[2].entries[0].bullets[0].text = '吞吐 提升 120 --> 360 QPS ， 降本 30% 。';
  const changedN = A.polishResumeText(r);
  assert.ok(changedN >= 2);
  assert.strictEqual(r.sections[2].entries[0].bullets[0].label, '核心优化');
  assert.strictEqual(r.sections[2].entries[0].bullets[0].text, '吞吐提升 120 → 360 QPS，降本 30%。');
});

test('简历库存储序列化对画布插图 imgData 同样执行资产去重且完整还原', () => {
  const img = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const r1 = fresh();
  r1.layout.freeItems = [{ id: 'img1', kind: 'image', x: 50, y: 50, w: 80, h: 80, imgData: img }];
  const r2 = fresh();
  r2.layout.freeItems = [{ id: 'img2', kind: 'image', x: 60, y: 60, w: 80, h: 80, imgData: img }];
  const lib = { activeId: 'd1', docs: [{ id: 'd1', name: 'A', updatedAt: 1, resume: r1 }, { id: 'd2', name: 'B', updatedAt: 2, resume: r2 }], apps: [], snaps: {} };
  const packed = A.packLibrary(lib);
  const rawObj = JSON.parse(packed);
  assert.strictEqual(Object.keys(rawObj.assets).length, 1);
  assert.ok(packed.indexOf(img) === packed.lastIndexOf(img));
  const restored = A.unpackLibrary(packed);
  assert.strictEqual(restored.docs[0].resume.layout.freeItems[0].imgData, img);
  assert.strictEqual(restored.docs[1].resume.layout.freeItems[0].imgData, img);
});

test('简历库完整性自检可识别并安全清理孤立快照，Word 导出适配英文与整合页头', () => {
  const r = fresh();
  const lib = {
    activeId: 'd1',
    docs: [{ id: 'd1', name: '主简历', updatedAt: 1, resume: r }],
    apps: [{ id: 'a1', docId: 'd1', snapId: 's_used' }],
    snaps: { s_used: r, s_orphan_1: r, s_orphan_2: r },
  };
  const info = A.auditLibraryIntegrity(lib);
  assert.strictEqual(info.healthy, false);
  assert.strictEqual(info.orphanSnaps.length, 2);
  const removed = A.pruneOrphanSnaps(lib);
  assert.strictEqual(removed, 2);
  assert.strictEqual(A.auditLibraryIntegrity(lib).healthy, true);
  assert.ok(lib.snaps.s_used && !lib.snaps.s_orphan_1);
  // Word 导出适配英文冒号与整合页头
  const rEn = fresh();
  rEn.layout.lang = 'en';
  rEn.layout.headerStyle = 'compact';
  const docHtml = A.wordDocHtml(rEn, { mask: false });
  assert.ok(docHtml.includes(': </b>') && docHtml.includes('text-align:center;') && docHtml.includes('"Calibri"'));
});

test('跨版本基本信息同步只更新通用资料与证件照，默认保留各份简历专属求职方向', () => {
  const r1 = fresh();
  r1.profile.email = 'updated@example.com';
  r1.profile.city = '上海市';
  r1.profile.homepage = 'https://github.com/updated';
  r1.profile.identity = '2028 届本科 · 求职方向：后端开发';
  r1.layout.photoW = 28;
  const r2 = fresh();
  r2.profile.email = 'old@example.com';
  r2.profile.city = '示例市';
  r2.profile.identity = '2028 届本科 · 求职方向：AI Agent 开发';
  r2.layout.photoW = 25;
  const lib = { activeId: 'd1', docs: [{ id: 'd1', name: '后端版', updatedAt: 1, resume: r1 }, { id: 'd2', name: 'Agent版', updatedAt: 1, resume: r2 }] };
  const res = A.syncProfileToDocs(lib, 'd1', { contact: true, photo: true, identity: false, focus: false });
  assert.strictEqual(res.updatedDocs, 1);
  assert.strictEqual(r2.profile.email, 'updated@example.com');
  assert.strictEqual(r2.profile.city, '上海市');
  assert.strictEqual(r2.profile.homepage, 'https://github.com/updated');
  assert.strictEqual(r2.layout.photoW, 28);
  assert.strictEqual(r2.profile.identity, '2028 届本科 · 求职方向：AI Agent 开发');
});

test('工作台外观主题引擎支持 6 套画风、深/浅活动栏、跟随系统、自定义主色与跟随简历色', () => {
  assert.strictEqual(Object.keys(A.UI_THEMES).length, 6);
  const tSlate = A.resolveUiTheme({ uiTheme: 'slate', themeMode: 'light', railStyle: 'light' }, null, false);
  assert.strictEqual(tSlate.key, 'slate');
  assert.strictEqual(tSlate.isDark, false);
  assert.strictEqual(tSlate.vars['--rail-bg'], A.UI_THEMES.slate.sidebar);
  assert.strictEqual(tSlate.vars['--blue'], A.UI_THEMES.slate.accent);
  // 跟随系统深色
  const tAutoDark = A.resolveUiTheme({ uiTheme: 'sand', themeMode: 'auto', railStyle: 'tinted' }, null, true);
  assert.strictEqual(tAutoDark.isDark, true);
  assert.strictEqual(tAutoDark.vars['--rail-bg'], A.UI_THEMES.sand.railDark);
  // 跟随当前简历主题色
  const r = fresh();
  r.layout.accentHex = '#b8326a';
  const tFollow = A.resolveUiTheme({ uiTheme: 'pine', themeMode: 'light', uiFollowResume: true }, r.layout, false);
  assert.strictEqual(tFollow.accent, '#b8326a');
  assert.strictEqual(tFollow.vars['--blue'], '#b8326a');
});

test('多版本经历矩阵可准确汇总跨版本状态、一键切换显隐与跨版本复制导入', () => {
  const r1 = fresh();
  const r2 = fresh();
  // 在 r2 中移除第二个项目，把第一个项目设为隐藏
  r2.sections[2].entries.splice(1, 1);
  r2.sections[2].entries[0].hidden = true;
  const lib = {
    activeId: 'd1',
    docs: [
      { id: 'd1', name: '主简历', updatedAt: 1, resume: r1 },
      { id: 'd2', name: '精简版', updatedAt: 1, resume: r2 },
    ],
  };
  const mx = A.buildVersionMatrix(lib);
  assert.strictEqual(mx.docs.length, 2);
  const p1 = mx.rows.find((x) => x.org.includes('校园任务协作平台'));
  const p2 = mx.rows.find((x) => x.org.includes('资料检索助手'));
  assert.ok(p1 && p2);
  assert.strictEqual(p1.cells[0].status, 'shown');
  assert.strictEqual(p1.cells[1].status, 'hidden');
  assert.strictEqual(p2.cells[0].status, 'shown');
  assert.strictEqual(p2.cells[1].status, 'missing');
  // 切换 p1 在 d2 的隐藏 -> 显示
  const t1 = A.toggleMatrixCell(lib, p1, 'd2');
  assert.strictEqual(t1.action, 'shown');
  assert.strictEqual(r2.sections[2].entries[0].hidden, false);
  // 将 p2 从 d1 导入 d2
  const t2 = A.toggleMatrixCell(lib, p2, 'd2');
  assert.strictEqual(t2.action, 'copied');
  assert.strictEqual(r2.sections[2].entries.length, 2);
  assert.ok(r2.sections[2].entries[1].org.includes('资料检索助手'));
});

test('一页毫米级达标建议引擎能计算精准省出毫米数并标出一步达标方案', () => {
  const r = fresh();
  const geom = {
    ratio: 1.07,
    widows: [{ loc: 'sections.2.entries.0.bullets.1.text', chars: 4, mm: 4.5, text: '至65ms。' }],
    budget: {
      totalMm: 282,
      usedMm: 301.7,
      overMm: 19.7,
      headerMm: 34,
      headerPct: 12.1,
      sections: [
        { si: 1, title: '教育经历', mm: 20, pct: 7.1, entries: [{ ei: 0, mm: 12, pct: 4.3 }] },
        { si: 2, title: '项目经历', mm: 65, pct: 23.1, entries: [{ ei: 0, mm: 30, pct: 10.6 }, { ei: 1, mm: 32, pct: 11.3 }] },
      ],
    },
  };
  const plans = A.planOnePageStrategies(r, geom);
  assert.ok(plans.length >= 5);
  const inlinePlan = plans.find((p) => p.id === 'header-inline');
  assert.ok(inlinePlan && inlinePlan.saveMm >= 20 && inlinePlan.canSolve === true);
  const hidePlan = plans.find((p) => p.id === 'hide-entry');
  assert.ok(hidePlan && hidePlan.ei === 1 && hidePlan.saveMm === 32 && hidePlan.canSolve === true);
  const widowPlan = plans.find((p) => p.id === 'widow-first');
  assert.ok(widowPlan && widowPlan.saveMm === 4.5);
});

console.log(`${passed} passed, ${failed.length} failed`);
if (failed.length) {
  console.error(failed.join('\n\n'));
  process.exitCode = 1;
}
