// 公开版核心逻辑测试：node tests/run-tests.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const src = path.join(__dirname, '..', 'src');
const code = ['core', 'render', 'checks', 'journey', 'assist', 'pdf', 'storage']
  .map((m) => fs.readFileSync(path.join(src, 'js', `${m}.js`), 'utf8')).join('\n');
const seed = JSON.parse(fs.readFileSync(path.join(src, 'seed.json'), 'utf8'));
const ctx = vm.createContext({ console, TextDecoder, DecompressionStream });
vm.runInContext(`${code}\nthis.api = {
  normalize, maskedResume, parseRich, richHtml, plain, sheetHtml, resumeMarkdown,
  matchJd, jdConditions, jdDemand, lintResume, pitchDrafts, cnNumText,
  fillerStats, pauseStats, rehearseReport, normRehearsals, lastRehearsal,
  normJourney, backupBundle, parseImport, mergeJourney, parseDrills,
  searchResume, normApp, normAvail, contentText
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

console.log(`${passed} passed, ${failed.length} failed`);
if (failed.length) {
  console.error(failed.join('\n\n'));
  process.exitCode = 1;
}
