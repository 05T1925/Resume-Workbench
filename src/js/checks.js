/* checks.js — 投递前体检、JD 关键词匹配、面试追问提示。只做本机规则检查，依赖 core.js。 */

/* ---------- 术语写法：技术简历最常见的低级错误 ---------- */
const TERM_CASE = [
  ['MySQL', /\b(mysql|Mysql|MYSQL|mySQL|mySql)\b/],
  ['Spring Boot', /\b(springboot|SpringBoot|Springboot|springBoot|spring boot)\b/],
  ['Spring Cloud', /\b(springcloud|SpringCloud|spring cloud)\b/],
  ['Redis', /\b(redis|REDIS)\b/],
  ['Java', /\b(java|JAVA)\b/],
  ['JavaScript', /\b(javascript|Javascript|JAVASCRIPT|javaScript)\b/],
  ['TypeScript', /\b(typescript|Typescript|typeScript)\b/],
  ['Node.js', /\b(nodejs|NodeJS|NodeJs|Nodejs|node\.js)\b/],
  ['GitHub', /\b(github|Github|GITHUB)\b/],
  ['Python', /\b(python|PYTHON)\b/],
  ['Docker', /\b(docker|DOCKER)\b/],
  ['Kafka', /\b(kafka|KAFKA)\b/],
  ['RocketMQ', /\b(rocketmq|RocketMq|Rocketmq|rocketMQ|ROCKETMQ)\b/],
  ['RabbitMQ', /\b(rabbitmq|RabbitMq|Rabbitmq)\b/],
  ['Kubernetes', /\b(kubernetes)\b/],
  ['MongoDB', /\b(mongodb|Mongodb|mongoDB|MongoDb)\b/],
  ['PostgreSQL', /\b(postgresql|Postgresql|postgreSQL|PostgreSql)\b/],
  ['Elasticsearch', /\b(elasticsearch|ElasticSearch|elasticSearch)\b/],
  ['MyBatis', /\b(mybatis|Mybatis|myBatis)\b/],
  ['FastAPI', /\b(fastapi|FastApi|Fastapi)\b/],
  ['Nginx', /\b(nginx|NGINX)\b/],
  ['Linux', /\b(linux|LINUX)\b/],
  ['Vue', /\b(vue|VUE)\b/],
  ['React', /\b(react|REACT)\b/],
  ['LLM', /\b(llm|Llm)\b/],
  ['RAG', /\b(rag|Rag)\b/],
  ['MCP', /\b(mcp|Mcp)\b/],
  ['JVM', /\b(jvm|Jvm)\b/],
  ['SQL', /\b(sql|Sql)\b/],
  ['JSON', /\b(json|Json)\b/],
  ['API', /\b(api|Api)\b/],
  ['HTTP', /\b(http|Http)\b/],
];

const STRONG_CLAIMS = ['精通', '完全掌握', '业界领先', '行业领先', '国内首个', '首创', '零故障', '彻底解决', '全面负责', '独立完成全部', '从零搭建全部', '100%'];
const PLACEHOLDER = /(新经历|待补|【待|\bTODO\b|\bXXX\b|xxx|示例内容)/;
const DATE_OK = /^(\d{4})\.(0[1-9]|1[0-2])$/;
const PHONE_OK = /^1\d{10}$/;
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

function dateValue(v) {
  const m = DATE_OK.exec(v || '');
  return m ? Number(m[1]) * 12 + Number(m[2]) : null;
}

// 按 10pt、A4 单栏约 56 个汉字一行估算；英文数字按半宽计
function estimateLines(text) {
  let w = 0;
  for (const ch of Array.from(text)) w += /[\x00-\x7f]/.test(ch) ? 0.55 : 1;
  return Math.max(1, Math.ceil(w / 56));
}

function issue(level, msg, loc) {
  return { level, msg, loc: loc || '' };
}

/** 孤行提示里那一条叫什么：“某科技公司 · 检索链路 Agent 化”“专业技能 · 后端”。 */
function widowWhere(resume, loc) {
  const m = /^sections\.(\d+)\.(?:entries\.(\d+)\.bullets|lines)\.(\d+)/.exec(loc || '');
  const s = m && resume.sections[+m[1]];
  if (!s) return '一条要点';
  if (m[2] === undefined) { const l = (s.lines || [])[+m[3]]; return `${s.title} · ${(l && l.label) || `第 ${+m[3] + 1} 行`}`; }
  const e = (s.entries || [])[+m[2]];
  const b = e && e.bullets[+m[3]];
  return `${(e && e.org) || s.title} · ${(b && b.label) || `第 ${+m[3] + 1} 条`}`;
}

/**
 * 投递前体检。fill: 预览实测的一页占用比例（可为 null）。
 * level: error 必须改 / warn 建议改 / info 提醒。
 */
function lintResume(resume, ctx) {
  const out = [];
  const p = resume.profile;
  const fill = ctx && typeof ctx.fill === 'number' ? ctx.fill : null;

  if (!p.name.trim()) out.push(issue('error', '没有填写姓名', 'profile.name'));
  // +86 / 0086 前缀是国际写法，去掉再看是不是 11 位手机号
  const phone = p.phone.replace(/[\s()（）-]/g, '').replace(/^(\+|00)?86(?=1\d{10}$)/, '');
  if (!phone) out.push(issue('error', '没有填写电话', 'profile.phone'));
  else if (!PHONE_OK.test(phone)) out.push(issue('warn', `电话「${p.phone}」不像 11 位手机号，HR 可能打不通`, 'profile.phone'));
  if (!p.email.trim()) out.push(issue('error', '没有填写邮箱', 'profile.email'));
  else if (!EMAIL_OK.test(p.email.trim())) out.push(issue('warn', `邮箱「${p.email}」格式不对`, 'profile.email'));
  if (!p.identity.trim()) out.push(issue('info', '顶部没有写求职方向，HR 第一眼看不到你投什么岗位', 'profile.identity'));
  else if (PLACEHOLDER.test(p.identity)) out.push(issue('error', '页头的求职方向还保留着占位文字', 'profile.identity'));
  // 投递岗位 / 导出文件名和页头的求职方向说的不是一个岗位：导出的文件名和 PDF 标题（HR 在浏览器里打开时标签页显示的）
  // 用的是投递岗位，页头印的是求职方向——一份简历两个方向，像是给别的岗位准备的
  const dir = identityDirection(p.identity);
  const t = resume.target || {};
  const gapRole = roleGap(t.role, dir);
  const gapFile = str(t.fileName).trim() ? roleGap(t.fileName, dir) : [];
  if (gapFile.length || (gapRole.length && !str(t.fileName).trim())) {
    const which = gapFile.length ? `导出文件名「${t.fileName.trim()}」` : `投递岗位「${t.role.trim()}」`;
    out.push(issue('warn', `${which}和页头的求职方向「${dir}」对不上（「${(gapFile.length ? gapFile : gapRole)[0]}」）：导出的文件名和 PDF 标题是「${exportFileName(resume)}」，HR 在浏览器里打开 PDF 时标签页上显示的就是它。两处改成一致——改页头的求职方向，或在「JD 匹配」里改${gapFile.length ? '导出文件名' : '投递岗位'}`, gapFile.length ? 'target.fileName' : 'target.role'));
  } else if (gapRole.length) {
    // 导出文件名单独写了、没问题：标题不受影响，但 JD 匹配和 AI 改写按投递岗位来
    out.push(issue('info', `投递岗位「${t.role.trim()}」和页头的求职方向「${dir}」对不上（「${gapRole[0]}」）：JD 匹配和 AI 改写按投递岗位来，页头印的是求职方向——确认这一版投的是哪个方向`, 'target.role'));
  }

  if (fill !== null) {
    // 建议按现在的字号 / 密度说：已经最紧凑了，就别再叫人点「自动一页」
    const l = resume.layout || {};
    const tightest = l.fontSize <= 9.5 && l.density === 'compact';
    const loosest = l.fontSize >= 11 && l.density === 'relaxed';
    const widowN = ctx && ctx.geom && ctx.geom.widows ? ctx.geom.widows.length : 0;
    if (fill > 1.0) {
      const way = tightest
        ? `已经是最小字号、最紧凑间距了：${widowN ? '先看下面“最后一行只剩几个字”的条目，' : ''}再隐藏次要的要点（每条右边的「隐藏」）或整段经历${pageBox(l).t + pageBox(l).b > 10 ? '；「版式」里把上下页边距调小也能多放几行' : ''}`
        : `点「自动一页」会先试更紧凑的字号和间距；${widowN ? '也可以先精简下面“最后一行只剩几个字”的条目，' : ''}还不够就隐藏次要的要点或经历`;
      out.push(issue('error', `内容超出一页（${Math.round(fill * 100)}%），打印会分到第二页。${way}`, ''));
    } else if (fill < 0.82) {
      out.push(issue('info', `一页只用了 ${Math.round(fill * 100)}%，下半页偏空。${loosest ? '已经是最大字号、最舒展了：可以补充经历、项目或技能，或在「版式」里把页边距调大一点' : '点「自动一页」会换成更大的字号、更舒展的间距；也可以补充经历或项目'}`, ''));
    } else if (fill < 0.9 && !loosest && (l.fontSize < 10.5 || l.density === 'compact')) {
      out.push(issue('info', `现在只用了 ${Math.round(fill * 100)}%，字号或间距还能放大一点更好读：点「自动一页」会挑放得下的最大一档`, ''));
    }
  }
  if (ctx && ctx.mask) out.push(issue('warn', '当前开着「脱敏」，导出的是隐去联系方式的版本；正式投递前请关闭', ''));
  if (ctx && ctx.geom) {
    const g = ctx.geom;
    // 第二页只有一小截：既不好看，也说明内容卡在边界上
    if (g.pages === 2 && g.lastFill > 0.001 && g.lastFill < 0.15) {
      out.push(issue('warn', `第二页只用了 ${Math.max(1, Math.round(g.lastFill * 100))}%，多出一小截。要么压回一页（点「自动一页」或压缩最长的一条），要么补到第二页有内容`, ''));
    }
    // 孤行：最后一行只剩几个字的要点。超出一页或偏满（> 97%）时才提：放得下就不打扰
    if (g.widows && g.widows.length && fill !== null && fill > 0.97) {
      const over = fill > 1 ? (fill - 1) * printableMm(resume.layout) : 0;
      const list = g.widows.slice().sort((a, b) => a.chars - b.chars);
      const total = list.reduce((n, w) => n + w.mm, 0);
      const lv = fill > 1 ? 'warn' : 'info';
      const head = fill > 1
        ? `有 ${list.length} 条的最后一行只剩几个字：各精简几个字，最多能省 ${Math.round(total)}mm${total >= over ? `，超出的 ${Math.ceil(over)}mm 就收回来了` : `（超出 ${Math.ceil(over)}mm，还差 ${Math.ceil(over - total)}mm，再配合「自动一页」或隐藏次要经历）`}。点下面的条目跳过去，多出来的那几个字已经选中`
        : `一页快满了：有 ${list.length} 条的最后一行只剩几个字，各精简几个字能省出 ${Math.round(total)}mm 的呼吸空间`;
      out.push(issue(lv, head, ''));
      list.slice(0, 6).forEach((w) => {
        const it = issue(lv, `「${widowWhere(resume, w.loc)}」最后一行只剩「${w.text}」：这一条任意处精简 ${w.chars} 个字就省一行（约 ${w.mm}mm）`, w.loc);
        it.tail = w.chars;
        out.push(it);
      });
    }
    // HR 第一屏：前 1/3 页里没有任何带数字的成果
    if (g.firstFigures === 0 && g.firstItems >= 3) {
      out.push(issue('info', `第一屏（前 ${g.firstThirdMm}mm）没有出现带数字的成果，HR 扫一遍看不到分量。可以把最强的一条经历提到前面，或在开头这条里补上规模/结果`, ''));
    }
    // 渲染级越界检测：长链接、长代码块撑破纸张边界
    if (g.overflows && g.overflows.length) {
      g.overflows.slice(0, 4).forEach((ov) => {
        out.push(issue('warn', `「${ov.where || widowWhere(resume, ov.loc)}」排版横向超出纸张边界（${ov.overPx}px），导出 PDF 可能被裁切：检查长链接、长代码或自定义 CSS`, ov.loc));
      });
    }
    // 破损图片检测：照片或自定义图标未加载成功
    if (g.brokenImgs && g.brokenImgs.length) {
      out.push(issue('error', `预览里有 ${g.brokenImgs.length} 张图片未成功加载（${g.brokenImgs.slice(0, 2).join('、')}），导出 PDF 会显示空白或裂图：请重新上传`, 'profile.photo'));
    }
  }

  const isEn = !!(resume.layout && resume.layout.lang === 'en');
  const seen = new Map();
  const noNumber = [];
  const endings = { stop: [], none: [] };
  resume.sections.forEach((s, si) => {
    if (!s.title.trim()) out.push(issue('warn', '有分区没有标题', `sections.${si}.title`));
    if (s.kind === 'lines') {
      s.lines.forEach((l, k) => {
        if (l.hidden) return;
        if (l.label && !l.text.trim()) out.push(issue('warn', `「${s.title}」第 ${k + 1} 行只有类别没有内容`, `sections.${si}.lines.${k}.text`));
        checkText(out, l.text, `sections.${si}.lines.${k}.text`, `「${s.title}」`, isEn);
      });
      return;
    }
    const isEdu = /教育|education/i.test(s.title);
    const hidden = s.entries.filter((e) => e.hidden).length;
    if (hidden) out.push(issue('info', `「${s.title}」里有 ${hidden} 段经历在本版隐藏`, `sections.${si}.title`));
    const hiddenItems = s.entries.filter((e) => !e.hidden).reduce((n, e) => n + e.bullets.filter((b) => b.hidden && (b.label || b.text)).length, 0);
    if (hiddenItems) out.push(issue('info', `「${s.title}」里有 ${hiddenItems} 条要点在本版隐藏（不打印，内容留着）`, `sections.${si}.title`));
    let prevStart = null;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const base = `sections.${si}.entries.${j}`;
      const name = e.org || '未命名经历';
      if (!e.org.trim()) out.push(issue('error', `「${s.title}」有一段经历没有名称`, `${base}.org`));
      if (PLACEHOLDER.test(`${e.org} ${e.role} ${e.subtitle}`)) out.push(issue('error', `「${name}」还保留着占位文字`, `${base}.org`));
      if (!e.start && !e.end) out.push(issue('warn', `「${name}」没有时间`, `${base}.start`));
      [['start', e.start], ['end', e.end]].forEach(([key, v]) => {
        if (v && v !== '至今' && !/^present$/i.test(v) && !DATE_OK.test(v)) out.push(issue('warn', `「${name}」的时间「${v}」建议统一写成 2026.07 这种格式`, `${base}.${key}`));
      });
      const sv = dateValue(e.start);
      const ev = (e.end === '至今' || /^present$/i.test(e.end)) ? Infinity : dateValue(e.end);
      if (sv !== null && ev !== null && sv > ev) out.push(issue('error', `「${name}」开始时间晚于结束时间`, `${base}.start`));
      if (sv !== null && prevStart !== null && sv > prevStart) out.push(issue('info', `「${s.title}」不是按时间倒序排的（「${name}」比上一段更新），一般把最近的放前面`, `${base}.start`));
      if (sv !== null) prevStart = sv;

      const bullets = e.bullets.filter(shownItem);
      if (!isEdu && !bullets.length && !e.subtitle) out.push(issue('warn', `「${name}」还没有写任何要点`, `${base}.org`));
      let joinCount = 0;
      const dutyList = [];
      e.bullets.forEach((b, k) => {
        if (b.hidden) return;
        const loc = `${base}.bullets.${k}.text`;
        const text = plain(b.text);
        const lab = b.label.trim();
        if (lab && !text.trim()) out.push(issue('warn', `「${name}」的「${lab}」只有标题没有内容`, loc));
        if (!text.trim()) return;
        const lines = estimateLines(`${b.label}：${text}`);
        if (lines >= 4) out.push(issue('warn', `「${name}」的「${lab || `第 ${k + 1} 条`}」约 ${lines} 行，HR 很难读完，建议拆成两条或压缩`, loc));
        if (/^参与/.test(text)) joinCount += 1;
        if (!isEdu && dutyOnly(text)) dutyList.push({ loc, label: lab || `第 ${k + 1} 条` });
        if (!isEdu) (/[。.]$/.test(text.trim()) ? endings.stop : endings.none).push(loc);
        if (!isEdu && !/\d/.test(text) && !/简介/.test(b.label)) noNumber.push({ loc, name, label: lab || `第 ${k + 1} 条` });
        const key = text.replace(/\s/g, '');
        if (seen.has(key)) out.push(issue('warn', `「${name}」有一条要点和「${seen.get(key)}」重复`, loc));
        else seen.set(key, name);
        checkText(out, b.text, loc, `「${name}」`, isEn);
      });
      if (joinCount >= 2) out.push(issue('info', `「${name}」有 ${joinCount} 条以“参与”开头，面试官会追问你本人具体做了什么，可以写清个人动作`, `${base}.bullets.0.text`));
      if (dutyList.length) out.push(issue('info', `「${name}」的「${dutyList[0].label}」${dutyList.length > 1 ? `等 ${dutyList.length} 条` : ''}只写了职责（“负责 / 协助 / 参与 …”），没写怎么做、做成了什么：HR 读完记不住。补一句做法（用了什么方法、解决了什么问题）和结果（规模、效果、被谁用了）`, dutyList[0].loc));
      checkText(out, e.subtitle, `${base}.subtitle`, `「${name}」副标题`, isEn);
      checkText(out, e.note, `${base}.note`, `「${name}」`, isEn);
    });
  });
  if (endings.stop.length && endings.none.length) {
    const fewer = endings.stop.length < endings.none.length ? endings.stop : endings.none;
    out.push(issue('info', `要点结尾标点不统一：${endings.stop.length} 条以句号结尾，${endings.none.length} 条没有。统一一种，打印出来更整齐`, fewer[0]));
  }
  if (noNumber.length) {
    const first = noNumber[0];
    out.push(issue('info', `${noNumber.length} 条要点没有任何数字（如「${first.name}」的「${first.label}」）。有真实的规模、耗时、比例或样本数就补上口径，没有就保持定性描述，不要编`, first.loc));
  }
  timelineChecks(resume, out);
  const traced = memoChecks(resume, out);
  styleChecks(resume, out, traced);
  skimChecks(resume, out);
  depthChecks(resume, out);
  const order = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}

/* ---------- 写作与工程深度检查：空话黑话、工作量数字、压测上下文、并发容错、求职阶段 ---------- */
const BUZZWORD_RE = /赋能|抓手|价值闭环|全方位|深度协同|提质增效|大幅改善|效果显著|显著提升|方案设计与优化落地/;
const EFFORT_NUM_RE = /\d+\s*(?:行代码|次会议|份报告|份文档|个页面|场评审|小时加班)/;
const EFFORT_OUTCOME_RE = /上线|落地|交付|复用|采纳|验收|通过|提升|提高|降低|缩短|减少|节省|增长|降至|升至|→|->/;
const BENCH_CLAIM_RE = /(?:压测|压力测试|性能测试)[^。；\n]{0,24}\d|\b(?:QPS|TPS)\b[^。；\n]{0,12}\d|\d[\d.,]*\s*(?:QPS|TPS|req\/s)/i;
const BENCH_LOAD_RE = /并发|连接|请求量|用户数|线程|协程|路并发|万级|千级|百级|压测\s*\d+\s*(?:分钟|秒|小时)|持续\s*\d+/;
const BENCH_ENV_RE = /单机|双机|多机|集群|\d+\s*核|\d+\s*[cC]\d+\s*[gG]|实例|节点|容器|服务器|机器|测试环境|线上环境|生产环境|(?:\b(?:RTX|A100|H100|H800|L40|V100|T4|GPU|CPU)\b)/i;
const RISK_SCENE_RE = /并发写|写冲突|重复提交|重复消费|消息队列|跨实例|分布式事务|高并发(?!\s*阅读)|抢购|秒杀|超卖/;
const SAFEGUARD_RE = /幂等|锁|租约|版本号|乐观锁|悲观锁|CAS|原子|事务|重试|降级|熔断|限流|死信|补偿|回滚|一致性|隔离|防重|去重|状态机|兜底|校验|队列削峰|削峰/;
const VAGUE_METRIC_RE = /(?:整体|总体|综合)(?:效率|效果|效能|性能|能力)[^，。；\n]{0,10}\d/;
const CONCRETE_METRIC_RE = /耗时|延迟|时延|RT|P99|P95|TP99|TTFT|吞吐|QPS|TPS|成功率|准确率|召回率|通过率|命中率|转化率|留存|成本|Token|内存|显存|带宽|帧率|崩溃率|错误率|响应时间/i;
// 弱声明（计划/拟于/尚未/他人负责）：不作为“已实际应用某技术”的强证据
const WEAK_CLAIM_RE = /(?:计划|拟于|拟在|准备|预计|尚未|未上线|未完成|未合并|仅了解|自学中|由(?:导师|团队|同事)负责)/;

function depthChecks(resume, out) {
  let buzzHit = 0;
  let benchHit = 0;
  let riskHit = 0;
  let vagueHit = 0;
  let effortHit = 0;
  let hasWork = false;
  let hasProject = false;
  resume.sections.forEach((s, si) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    const vis = s.entries.filter((e) => !e.hidden);
    if (/工作|实习|任职/.test(s.title) && vis.length) hasWork = true;
    if (/项目|作品|开源|科研/.test(s.title) && vis.length) hasProject = true;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const name = e.org || '未命名经历';
      e.bullets.forEach((b, k) => {
        if (!shownItem(b)) return;
        const text = plain(b.text).trim();
        if (!text) return;
        const loc = `sections.${si}.entries.${j}.bullets.${k}.text`;
        const where = `「${name}」的「${b.label.trim() || `第 ${k + 1} 条`}」`;
        const bz = BUZZWORD_RE.exec(text);
        if (bz && buzzHit < 3) {
          buzzHit += 1;
          out.push(issue('info', `${where}出现了空泛措辞「${bz[0]}」：建议换成具体处理的对象、机制和可观察变化`, loc));
        }
        const ef = EFFORT_NUM_RE.exec(text);
        if (ef && !EFFORT_OUTCOME_RE.test(text) && effortHit < 2) {
          effortHit += 1;
          out.push(issue('info', `${where}的「${ef[0]}」更像工作量而非结果：补充被谁使用、上线验收或前后对比会更有说服力`, loc));
        }
        if (VAGUE_METRIC_RE.test(text) && !CONCRETE_METRIC_RE.test(text) && vagueHit < 2) {
          vagueHit += 1;
          out.push(issue('info', `${where}写了整体效率/性能变化，但没点明具体衡量的指标（如延迟、耗时、吞吐、准确率或成本）`, loc));
        }
        if (BENCH_CLAIM_RE.test(text) && benchHit < 2) {
          const miss = [];
          if (!BENCH_LOAD_RE.test(text)) miss.push('并发负载');
          if (!BENCH_ENV_RE.test(text)) miss.push('运行环境（如单机/核数/集群）');
          if (miss.length === 2) {
            benchHit += 1;
            out.push(issue('info', `${where}给了压测 / 吞吐数字，但没交代${miss.join('与')}：面试官常追问“什么配置、多大并发测出来的”，可补进正文或备注`, loc));
          }
        }
        if (RISK_SCENE_RE.test(text) && !SAFEGUARD_RE.test(text) && riskHit < 2) {
          riskHit += 1;
          out.push(issue('info', `${where}提到了并发 / 分布式风险场景，但没写防重、锁、幂等、重试或降级等保护机制，面试几乎必问`, loc));
        }
      });
      // 同段经历内句首动词重复检测（连续 ≥3 条都以“负责/参与/实现/开发/使用/完成”开头）
      const verbRe = /^(?:主要)?(负责|参与|协助|实现|开发|使用|完成|进行|编写|搭建)/;
      const vMap = new Map();
      e.bullets.forEach((b, k) => {
        if (!shownItem(b)) return;
        const m = verbRe.exec(plain(b.text).trim());
        if (!m) return;
        const arr = vMap.get(m[1]) || [];
        arr.push(`sections.${si}.entries.${j}.bullets.${k}.text`);
        vMap.set(m[1], arr);
      });
      vMap.forEach((locs, verb) => {
        if (locs.length >= 3) {
          out.push(issue('info', `「${name}」有 ${locs.length} 条要点都以「${verb}」开头：换用更具体的动作词（如设计、定位、重构、主导、压缩、落地）读感会更有层次`, locs[1]));
        }
      });
    });
  });
  const stage = resume.target && resume.target.stage;
  if (stage === 'experienced' && !hasWork) {
    out.push(issue('warn', '当前求职阶段是「社招 / 有工作经验」，但没有可见的「工作经历」分区，建议补充并放到靠前位置', ''));
  } else if (stage === 'first_intern' && !hasWork && !hasProject) {
    out.push(issue('warn', '当前求职阶段是「首次实习」，至少需要 1–2 个完整的课程 / 个人项目展示实现与验证过程', ''));
  }
}

/**
 * 5 维健康度总览（纯函数，体检卡片与离线诊断报告共用）：
 * 维度：基础完整 / 版面视觉 / 表达质量 / 成果证据 / 岗位印证（未填 JD 时不计入总分）。
 * 存在必改阻断项（error）时，总分上限锁定在 65，避免高分误导。
 */
function resumeHealth(resume, issues, ctx) {
  const list = Array.isArray(issues) ? issues : lintResume(resume, ctx);
  const blockers = list.filter((i) => i.level === 'error');
  const penalty = (re) => list.reduce((n, i) => (re.test(i.msg) ? n + (i.level === 'error' ? 28 : i.level === 'warn' ? 12 : 4) : n), 0);
  const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
  const basic = clamp(100 - penalty(/没有填写|格式不对|不像 11 位|占位文字|没有名称|开始时间晚于|没有时间|时间.*统一|时间重叠|毕业.*之后|未成功加载|对不上/));
  const layout = clamp(100 - penalty(/超出一页|只用了|最后一行|第二页|横向超出|标点|空格|箭头|成对|重复标点|多打了字|加粗的字占/));
  const writing = clamp(100 - penalty(/空泛措辞|只写了职责|以“参与”开头|很难读完|规范写法|夸大|没有小标题|重复/));
  const evidence = clamp(100 - penalty(/备注里的记录对不上|没有任何数字|第一屏|没加粗|工作量|衡量的指标|压测|保护机制|用了「/));
  const hasJd = !!(resume.target && str(resume.target.jd).trim());
  let jdScore = null;
  let jdHint = '粘贴目标 JD 后评估岗位印证度';
  if (hasJd) {
    const m = matchJd(resume, resume.target.jd);
    const conds = jdConditions(resume, resume.target.jd, ctx && ctx.avail);
    const hardNo = conds.filter((c) => c.status === 'no').length;
    jdScore = m.total ? clamp(m.evidenceScore - hardNo * 20) : (hardNo ? clamp(70 - hardNo * 20) : null);
    jdHint = m.total
      ? `表面命中 ${m.covered}/${m.total}，经历印证度 ${m.evidenceScore}%${m.skillOnlyCount ? `（${m.skillOnlyCount} 项仅挂技能栏）` : ''}`
      : '未识别到核心技能词';
  }
  const dims = [
    { key: 'basic', label: '基础完整', score: basic, hint: '联系方式、时间线、无占位词与图片完整' },
    { key: 'layout', label: '版面视觉', score: layout, hint: '一页饱满度、无越界孤行、标点与加粗比例' },
    { key: 'writing', label: '表达质量', score: writing, hint: '动词具体、无空话套话、篇幅精炼与术语规范' },
    { key: 'evidence', label: '成果证据', score: evidence, hint: '量化结果、第一屏钩子、口径一致与工程严谨度' },
    { key: 'jd', label: '岗位印证', score: jdScore, hint: jdHint },
  ];
  const weights = { basic: 20, layout: 20, writing: 20, evidence: 25, jd: 15 };
  const active = dims.filter((d) => d.score !== null);
  const wSum = active.reduce((s, d) => s + weights[d.key], 0) || 1;
  const raw = Math.round(active.reduce((s, d) => s + d.score * weights[d.key], 0) / wSum);
  const capped = blockers.length > 0 && raw > 65;
  return { total: capped ? 65 : raw, raw, capped, blockers: blockers.length, dims };
}

/**
 * 本地规则成就徽章：给改简历过程即时、真实的正反馈（完全基于客观规则，不编造排名）。
 * 返回 [{ key, title, earned, desc }]。
 */
function resumeBadges(resume, issues, health, ctx) {
  const list = Array.isArray(issues) ? issues : lintResume(resume, ctx);
  const h = health || resumeHealth(resume, list, ctx);
  const fill = ctx && typeof ctx.fill === 'number' ? ctx.fill : null;
  const skim = skimStats(resume);
  const entries = resume.sections.filter((s) => s.kind === 'entries' && !/教育/.test(s.title)).flatMap((s) => s.entries.filter((e) => !e.hidden));
  const bullets = entries.flatMap((e) => e.bullets.filter(shownItem));
  const withNum = bullets.filter((b) => /\d/.test(plain(b.text))).length;
  const withMemo = bullets.filter((b) => str(b.memo).trim()).length;
  const memoBad = list.some((i) => i.memo && i.level !== 'info');
  const hasJd = !!(resume.target && str(resume.target.jd).trim());
  const jdM = hasJd ? matchJd(resume, resume.target.jd) : null;
  const out = [
    {
      key: 'clean', title: '零必改硬伤',
      earned: h.blockers === 0 && list.filter((i) => i.level === 'warn').length === 0,
      desc: h.blockers === 0 ? '无必改项与建议项，基础格式干净利落' : `还有 ${h.blockers} 处必改项待修复`,
    },
    {
      key: 'onepage', title: '一页大师',
      earned: fill !== null && fill >= 0.82 && fill <= 0.99,
      desc: fill === null ? '预览排版后检测一页占用' : fill > 1 ? `当前超出 ${Math.round((fill - 1) * 100)}%` : `一页占用 ${Math.round(fill * 100)}%，饱满度恰到好处`,
    },
    {
      key: 'hook', title: '6 秒有钩子',
      earned: skim.entries.length > 0 && skim.entries.every((e) => e.result) && skim.boldPct <= 40,
      desc: skim.entries.length ? `${skim.entries.filter((e) => e.result).length}/${skim.entries.length} 段经历有加粗量化结果（加粗占 ${skim.boldPct}%）` : '补充经历与加粗成果后解锁',
    },
    {
      key: 'quant', title: '数据扎实',
      earned: bullets.length >= 3 && withNum >= Math.ceil(bullets.length * 0.6),
      desc: bullets.length ? `${withNum}/${bullets.length} 条要点有量化数字支撑` : '添加经历要点后计算',
    },
    {
      key: 'memo', title: '口径严谨',
      earned: withMemo >= 2 && !memoBad,
      desc: memoBad ? '有备注与正文数字或 ⚠ 未对齐' : withMemo >= 2 ? `已为 ${withMemo} 条要点沉淀面试口径且全部对齐` : '给至少 2 条要点写下面试口径备注即可解锁',
    },
  ];
  if (jdM && jdM.total > 0) {
    out.push({
      key: 'jdfit', title: '强证据匹配',
      earned: jdM.evidenceScore >= 75 && jdM.skillOnlyCount === 0,
      desc: `目标 JD 经历印证度 ${jdM.evidenceScore}%${jdM.skillOnlyCount ? `（仍有 ${jdM.skillOnlyCount} 项仅挂技能栏）` : '，核心技能均有经历佐证'}`,
    });
  }
  return out;
}

/** 实时文本与扫读统计（编辑区状态条与离线报告共用）。 */
function resumeMetrics(resume) {
  let totalChars = 0;
  let bulletCount = 0;
  let entryCount = 0;
  let bulletChars = 0;
  let maxBulletChars = 0;
  const addC = (t) => { totalChars += Array.from(plain(t).replace(/\s+/g, '')).length; };
  const p = resume.profile || {};
  [p.name, p.identity, p.focus, p.phone, p.email, p.city].forEach(addC);
  (resume.sections || []).forEach((s) => {
    addC(s.title);
    if (s.kind === 'lines') {
      s.lines.filter(shownItem).forEach((l) => { addC(l.label); addC(l.text); });
      return;
    }
    s.entries.filter((e) => !e.hidden).forEach((e) => {
      entryCount += 1;
      [e.org, e.role, e.subtitle, e.note].forEach(addC);
      e.bullets.filter(shownItem).forEach((b) => {
        const len = Array.from(plain(b.text).replace(/\s+/g, '')).length;
        if (!len) return;
        bulletCount += 1;
        bulletChars += len;
        if (len > maxBulletChars) maxBulletChars = len;
        addC(b.label);
        totalChars += len;
      });
    });
  });
  const skim = skimStats(resume);
  return {
    totalChars,
    bulletCount,
    entryCount,
    avgBulletChars: bulletCount ? Math.round(bulletChars / bulletCount) : 0,
    maxBulletChars,
    skimSec: Math.max(4, Math.round(totalChars / 65)),
    boldPct: skim.boldPct,
  };
}

/**
 * ATS 机读解析模拟（纯本地离线）：模拟常见招聘系统提取简历结构化字段与纯文本流，
 * 给出解析友好度评分、识别出的关键字段、潜在机读风险与纯文本线性视图。
 */
function atsSimulate(resume) {
  const p = resume.profile || {};
  const edu = resumeEdu(resume);
  const texts = resumeTexts(resume);
  const metrics = resumeMetrics(resume);
  const skills = resumeTechNames(resume);
  const fields = [
    { label: '姓名', value: p.name.trim(), ok: !!p.name.trim() && !PLACEHOLDER.test(p.name) },
    { label: '手机', value: p.phone.trim(), ok: /^1[3-9]\d{9}$/.test(p.phone.replace(/[\s-]/g, '')) },
    { label: '邮箱', value: p.email.trim(), ok: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim()) },
    { label: '学历', value: edu.degree >= 0 ? DEGREE_RANK[edu.degree][0] : '', ok: edu.degree >= 0 },
    { label: '毕业年份', value: edu.grad ? `${edu.grad} 届` : '', ok: !!edu.grad },
    { label: '识别技能词', value: skills.length ? `${skills.length} 个（${skills.slice(0, 8).join('、')}${skills.length > 8 ? '…' : ''}）` : '', ok: skills.length >= 3 },
  ];
  const warnings = [];
  if (!fields[0].ok) warnings.push({ level: 'error', msg: '未识别出规范姓名，ATS 无法建立候选人档案' });
  if (!fields[1].ok || !fields[2].ok) warnings.push({ level: 'error', msg: '手机号或邮箱格式不规范，招聘系统自动解析联系方式会失败' });
  if (!fields[3].ok) warnings.push({ level: 'warn', msg: '教育经历与页头均未检出明确学历词（本科 / 硕士 / 博士），学历筛查容易误杀' });
  if (!fields[4].ok) warnings.push({ level: 'warn', msg: '未检出毕业年份（如 2027 届或 2023.09 - 2027.06），校招届别筛选可能匹配失败' });
  if (PLACEHOLDER.test(texts.visible)) warnings.push({ level: 'error', msg: '正文包含【待填】占位文本，ATS 会直接索引进简历摘要' });
  if (metrics.maxBulletChars > 135) warnings.push({ level: 'warn', msg: `最长单条要点达 ${metrics.maxBulletChars} 字：ATS 摘要截断时容易丢失后半句量化结果` });
  const weirdSym = (texts.visible.match(/[\u2600-\u27bf\ud83c-\ud83e]/g) || []).length;
  if (weirdSym) warnings.push({ level: 'warn', msg: `正文中存在 ${weirdSym} 个 Emoji 或特殊图标字符，老旧网申系统解析容易变成乱码方块` });
  if (!skills.length) warnings.push({ level: 'warn', msg: '未在正文中命中常见技能词典，关键词检索权重偏低' });
  let score = 100;
  warnings.forEach((w) => { score -= w.level === 'error' ? 22 : 9; });
  score = Math.max(0, Math.min(100, score));
  const verdict = score >= 90 ? 'ATS 高度友好（结构清晰、可精准解析）' : score >= 75 ? 'ATS 良好（少量细节可优化）' : 'ATS 存在解析风险（建议先修复下方提示）';
  const lines = [];
  lines.push([p.name, p.phone, p.email, p.city].filter(Boolean).join(' | '));
  if (p.identity) lines.push(p.identity);
  if (p.focus) lines.push(p.focus);
  if (p.homepage) lines.push(p.homepage);
  (resume.sections || []).forEach((s) => {
    lines.push('', `=== ${s.title} ===`);
    if (s.kind === 'lines') {
      s.lines.filter(shownItem).forEach((l) => lines.push(`${l.label ? `${l.label}：` : ''}${plain(l.text)}`));
      return;
    }
    s.entries.filter((e) => !e.hidden).forEach((e) => {
      lines.push([e.org, e.role, dateText(e)].filter(Boolean).join(' | '));
      if (e.note) lines.push(plain(e.note));
      if (e.subtitle) lines.push(e.subtitle);
      e.bullets.filter(shownItem).forEach((b) => lines.push(`• ${b.label ? `${b.label}：` : ''}${plain(b.text)}`));
    });
  });
  return { score, verdict, fields, warnings, linearText: lines.join('\n').trim() };
}

/**
 * 只写了职责的要点：以“负责 / 协助 / 参与 / 主要做 …”开头、整条很短、没有数字、
 * 也没有任何“做法”或“结果”的词（通过 / 采用 / 设计 / 优化 / 提升 / 上线 / 完成了…）。
 * 这是所有岗位最常见的简历问题：写成岗位说明书，看不出这个人做成了什么。
 */
const DUTY_HEAD_RE = /^(?:主要)?(?:负责|协助|参与|配合|跟进|支持|承担|担任)/;
const DUTY_DONE_RE = /通过|采用|基于|利用|使用|借助|设计|搭建|实现|开发|优化|改进|重构|提升|提高|降低|减少|缩短|节省|增长|上线|落地|推动|发现|解决|定位|修复|完成了|产出|输出|沉淀|获得|获评|被采纳|带来|使得|从\s*\S+\s*(?:到|降到|提升到)|→/;
function dutyOnly(text) {
  const t = plain(text).trim();
  if (!DUTY_HEAD_RE.test(t) || /\d/.test(t)) return false;
  if (Array.from(t).length > 40) return false; // 长句多半已经写了过程，只是没数字（交给“没有数字”那条）
  // “开发 / 设计 / 搭建”紧跟在“负责”后面时是职责名词（“负责后端开发”），不算写了做法
  const rest = t.replace(DUTY_HEAD_RE, '').replace(/^[\u4e00-\u9fa5A-Za-z ]{0,8}?(?:开发|设计|搭建|实现)$/, '')
    .replace(/线上线下|线下线上/g, ''); // “线上线下”里的“上线”不是上线
  return !rest || !DUTY_DONE_RE.test(rest);
}

/* ---------- 时间线：HR 会拿时间对一遍 ----------
 * 实习 / 工作经历之间：两段完整重叠（同一时间在两家实习，HR 第一反应是“哪段是挂名的”）、
 * 一段实习的结束时间写在了毕业之后（还没毕业就写了“到 2029 年”）、
 * 毕业前的实习在校期间长时间脱产（只提示，不算错）。只看实习 / 工作类分区，项目经历本来就会和实习重叠。
 */
function timelineChecks(resume, out) {
  const jobs = [];
  resume.sections.forEach((s, si) => {
    if (s.kind !== 'entries' || !/实习|工作|任职|职业/.test(s.title)) return;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const sv = dateValue(e.start);
      const ev = e.end === '至今' ? Infinity : dateValue(e.end);
      if (sv === null || ev === null || sv > ev) return;
      jobs.push({ e, sv, ev, loc: `sections.${si}.entries.${j}.start`, name: e.org || '未命名经历' });
    });
  });
  // 两段重叠超过 1 个月（交接那一个月常见，不算）
  for (let i = 0; i < jobs.length; i += 1) {
    for (let k = i + 1; k < jobs.length; k += 1) {
      const a = jobs[i];
      const b = jobs[k];
      const lap = Math.min(a.ev, b.ev) - Math.max(a.sv, b.sv);
      if (lap >= 2 && lap !== Infinity) out.push(issue('info', `「${a.name}」和「${b.name}」有 ${lap} 个月时间重叠：HR 会问“同时在两家实习吗”。确实兼职 / 远程就在备注里想好怎么说，写错了就改时间`, b.loc));
    }
  }
  // 还在读：实习 / 工作的结束时间写到了毕业之后
  const { grad } = resumeEdu(resume);
  const eduEnd = (resume.sections.filter((s) => s.kind === 'entries' && /教育/.test(s.title)).flatMap((x) => x.entries)).map((e) => dateValue(e.end)).filter((v) => v !== null);
  const gradV = eduEnd.length ? Math.max(...eduEnd) : null;
  if (grad && gradV !== null) jobs.forEach((j) => {
    if (j.ev !== Infinity && j.ev > gradV) out.push(issue('warn', `「${j.name}」的结束时间写在了毕业（${grad}）之后：是写错了，还是计划时间？写计划时间的话改成“至今”`, `${j.loc.replace(/start$/, 'end')}`));
  });
}

/* ---------- 数字与说法：和自己备注里的口径对得上吗 ----------
 * 面试官最常顺着简历上的数字问“分子分母是什么、哪次实验、多少样本”，顺着说法问“代码在哪、上线了吗”。
 * 备注（不打印）里写了口径的要点，逐个核对正文里的数字：备注里找不到出处的，导出前就提醒——
 * 往往是抄错（20.8 写成 15.8）、口径换了（每次 20k+ 写成省 25k+），或者根本没有分子分母。
 * 备注里以 ⚠ 标出的已知问题（“削峰合批还没实现”）也一直提醒，直到删掉那一行。
 * 只核对写了带数字口径的备注（至少 2 个数），没写备注的要点不打扰。 */
const MEMO_FLAG_RE = /⚠|【待核】|待核[:：]/;
// 不算“数字出处”的行：⚠ / 待核（已知有问题），以及从复习材料导进来的【复习提醒】（是怎么讲，不是出处）
const MEMO_NOT_SOURCE_RE = /⚠|【待核】|待核[:：]|【复习提醒】/;
/** 正文里要核对的数：阿拉伯数字；紧挨着字母的不算（BM25、E2E、bge-m3、Java21 里的数字是名字的一部分）。 */
// 产品名后面的版本号（Vue 3、Java 21、Spring Boot 3.5、MySQL 8、Node.js 20）不是要核对的数；
// 后面跟着量词或 %（“某产品 5 个市场”）的照样核对。全大写的指标名（QPS 12494、TTFT 21.7）不算产品名
const PRODUCT_VER_RE = /(\b[A-Z][a-z][A-Za-z.]*)\s+\d{1,2}(?:\.\d+)*(?![\d.%])(?!\s*[\u4e00-\u9fa5%])/g;
function claimNumbers(text) {
  const t = proseOf(text).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(PRODUCT_VER_RE, '$1');
  return [...new Set((t.match(/(?<![A-Za-z\d.])\d+(?:\.\d+)?(?![\d.]*[A-Za-z]*\d)/g) || []).map(numKey))];
}
/** 备注里能当出处的数：原样写出的数（含千分位、中文数字；正文四舍五入也算，43.331 s 写成 43 秒），
 * 换个单位的（2 070.6 s 写成 34.5 分钟；1.2 s 写成 1200 ms），以及能直接算出来的——
 * a/b 的百分比（9/20 → 45%）、a→b 的相对变化、差值、倍数（47,961→21,904 → 54.3%；55.6%→89.7% → 34.1）。 */
function memoNumbers(memo) {
  const t = plain(memo).replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1').replace(/(\d) (?=\d{3}(?!\d))/g, '$1');
  const out = new Set();
  const add = (v) => { if (Number.isFinite(v)) [v, Math.round(v * 10) / 10, Math.round(v * 100) / 100, Math.round(v)].forEach((x) => out.add(numKey(x))); };
  (t.match(/\d+(?:\.\d+)?/g) || []).forEach((x) => add(+x));
  numbersIn(t, true).forEach((x) => out.add(x));
  const raw = (t.match(/\d+(?:\.\d+)?/g) || []).length;
  let m;
  const UN = /(\d+(?:\.\d+)?)\s*(ms|毫秒|s|秒|min|分钟|小时|h)(?![a-zA-Z])/g;
  const SEC = { ms: 0.001, 毫秒: 0.001, s: 1, 秒: 1, min: 60, 分钟: 60, 小时: 3600, h: 3600 };
  while ((m = UN.exec(t)) !== null) { const sec = +m[1] * SEC[m[2]]; [0.001, 1, 60, 3600].forEach((u) => add(sec / u)); }
  const FR = /(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g;
  while ((m = FR.exec(t)) !== null) { const a = +m[1]; const b = +m[2]; if (b > 0 && a <= b * 1.5) add((a / b) * 100); }
  const AR = /(\d+(?:\.\d+)?)\s*[%a-zA-Z]*\s*(?:→|->|⇒|降到|降至|提升到|提升至|升到|升至|到|至)\s*[约~≈]?\s*(\d+(?:\.\d+)?)/g;
  while ((m = AR.exec(t)) !== null) {
    const a = +m[1]; const b = +m[2];
    if (a > 0 && b > 0) { add((Math.abs(b - a) / a) * 100); add(Math.abs(b - a)); add(b / a); add(a / b); }
  }
  return { set: out, count: raw };
}
/** 备注里 ⚠ / 待核 那一行去掉标记和抬头：给人看的问题本身。 */
const memoFlagText = (l) => l.replace(MEMO_FLAG_RE, '').replace(/^\s*(?:【[^】]*】|[^：:\s]{1,4}[:：])?\s*/, '').trim();
/**
 * 一条要点的正文和自己的备注对一遍：{ flags: 备注里标 ⚠ / 待核 的已知问题, missing: 正文里在备注口径中找不到出处的数 }。
 * 备注里不到 2 个数（没写口径）时不核对数字。体检、练习排序、面试速览、准备稿都用这一个口径。
 */
function memoAudit(text, memo) {
  const lines = str(memo).split('\n');
  const flagLines = lines.filter((l) => MEMO_FLAG_RE.test(l) && memoFlagText(l));
  const flags = flagLines.map(memoFlagText);
  // “⚠【已确认】…”：自己想清楚了、决定就按备注口径讲——投递前不再拦，面试准备里照样排前面
  const acked = flagLines.filter((l) => MEMO_ACK_RE.test(l)).map(memoFlagText);
  const open = flagLines.filter((l) => !MEMO_ACK_RE.test(l)).map(memoFlagText);
  const mn = memoNumbers(lines.filter((l) => !MEMO_NOT_SOURCE_RE.test(l)).join('\n'));
  const missing = mn.count >= 2 && str(text).trim() ? claimNumbers(text).filter((n) => !mn.set.has(n)) : [];
  return { flags, open, acked, missing };
}
const MEMO_ACK_RE = /⚠\s*【已确认】/;
/** 把一段备注里还没确认的 ⚠ 行标成“⚠【已确认】”（只动 ⚠ 行，别的一字不改）。 */
function ackMemoText(memo) {
  return str(memo).split('\n').map((l) => (/⚠/.test(l) && !MEMO_ACK_RE.test(l) ? l.replace(/⚠\s*/, '⚠【已确认】') : l)).join('\n');
}

/**
 * “和备注对不上”的那一条提醒（要点、技能行共用）。au = memoAudit 的结果。
 * 数字找不到出处：warn（事实问题，只能改正文或补出处）；只剩 ⚠ 且都已确认：info（投递前不拦，带「看备注」）；
 * 还有没确认的 ⚠：warn，带「已确认，按口径讲」。
 */
function memoIssue(where, au, loc, text) {
  const { missing } = au;
  // 「改正文」选中哪几个字：⚠ 里点名、正文里也有的原句（“15.8–23.0s”），没有就是第一个找不到出处的数
  const body = caveatNorm(text || '');
  const sel = [...au.open.flatMap((f) => rawQuotes(f)).filter((q) => Array.from(caveatNorm(q)).length >= 2 && body.includes(caveatNorm(q))), ...missing][0] || '';
  if (!missing.length && !au.open.length) {
    const it = issue('info', `${where}：备注里 ${au.acked.length} 处 ⚠ 你已确认按口径讲（「${Array.from(au.acked[0]).length > 40 ? `${Array.from(au.acked[0]).slice(0, 40).join('')}…` : au.acked[0]}」），投递前不再拦。面试前在「面试准备」里过一遍；想恢复提醒，删掉备注里的“【已确认】”`, loc);
    it.memo = true;
    return it;
  }
  const flags = au.open;
  const parts = [];
  if (missing.length) parts.push(`${missing.slice(0, 3).map((n) => `「${n}」`).join('')}${missing.length > 3 ? ` 等 ${missing.length} 个数` : ''}在备注的口径里找不到出处`);
  const f0 = Array.from(flags[0] || '');
  if (flags.length) parts.push(`备注里标着 ⚠「${f0.length > 64 ? `${f0.slice(0, 64).join('')}…` : flags[0]}」${flags.length > 1 ? `等 ${flags.length} 处` : ''}`);
  const tail = missing.length
    ? '面试官会顺着数字问分子分母、哪次实验——先核对，再改正文，或把出处补进备注'
    : '这是你自己记下的已知问题：投出去之前改掉正文，或确认能讲清楚后删掉那行 ⚠';
  const it = issue('warn', `${where}和你备注里的记录对不上：${parts.join('；')}。${tail}`, loc);
  it.memo = true; // 体检里给「看备注」：直接打开这条的备注
  if (!missing.length) it.ack = true; // 只剩 ⚠：可以「已确认，按口径讲」
  if (sel) it.sel = sel; // 「改正文」：跳到这条并选中有问题的那几个字，直接输入新的写法
  return it;
}

function memoChecks(resume, out) {
  const traced = new Set();
  resume.sections.forEach((s, si) => {
    if (s.kind === 'lines') {
      // 技能行：备注里写了口径 / ⚠，同样核对（面试官也会顺着技能行追问）
      s.lines.forEach((l, k) => {
        if (l.hidden || !l.text.trim() || !str(l.memo).trim()) return;
        const au = memoAudit(l.text, l.memo);
        if (!au.missing.length && !au.flags.length) return;
        const loc = `sections.${si}.lines.${k}.text`;
        au.missing.forEach((n) => traced.add(`${loc}#${n}`));
        out.push(memoIssue(`「${s.title}」的「${l.label.trim() || `第 ${k + 1} 行`}」`, au, loc, l.text));
      });
      return;
    }
    if (s.kind !== 'entries') return;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      e.bullets.forEach((b, k) => {
        if (b.hidden || !b.text.trim() || !str(b.memo).trim()) return;
        const au = memoAudit(b.text, b.memo);
        if (!au.missing.length && !au.flags.length) return;
        const loc = `sections.${si}.entries.${j}.bullets.${k}.text`;
        au.missing.forEach((n) => traced.add(`${loc}#${n}`));
        out.push(memoIssue(`「${e.org || '未命名经历'}」的「${b.label.trim() || `第 ${k + 1} 条`}」`, au, loc, b.text));
      });
    });
  });
  return traced;
}

/* ---------- 写法统一：打印出来 HR 一眼能看出的“不整齐”，多数能一键改 ----------
 * 每条带 fix = { kind, loc, before, after, label }：before / after 是整段原文（含 **加粗** 标记），
 * 点「改」时先核对这段还是 before（已经改过就不动），再整段换成 after——可撤销。 */
const HAN_RE = /[\u4e00-\u9fa5]/;
const richJoin = (segs) => segs.map((x) => (x.t === 'bold' ? `**${x.v}**` : x.t === 'code' ? `\`${x.v}\`` : x.v)).join('');
const mapProse = (raw, fn) => richJoin(parseRich(raw).map((x) => (x.t === 'text' || x.t === 'bold' ? { t: x.t, v: fn(x.v) } : x)));

/** 汉字中间多出来的空格（“针对 站内供给薄”）去掉；代码和链接不动。 */
function dropHanSpaces(raw) {
  return mapProse(raw, (v) => v.replace(/([\u4e00-\u9fa5]) +(?=[\u4e00-\u9fa5])/g, '$1'));
}

// 全角标点：前面（收尾的）或后面（开头的、句中的）不该再有空格——全角标点自带空白，再加一格打印出来是个大空洞
const PUNCT_SPACE_RE = /.{0,4}(?:[，。、；：！？（「『“《][ \u00a0]+|[ \u00a0]+[，。、；：！？）」』”》]).{0,4}/;
/** 去掉全角标点旁边多出来的空格（“快照、 dry-run”→“快照、dry-run”）；跨在加粗标记两边的也去；代码和链接不动。 */
function dropPunctSpaces(raw) {
  return mapProse(raw, (v) => v.replace(/([，。、；：！？（「『“《])[ \u00a0]+/g, '$1').replace(/[ \u00a0]+(?=[，。、；：！？）」』”》])/g, ''))
    .replace(/([，。、；：！？（「『“《])\*\*[ \u00a0]+/g, '$1**').replace(/[ \u00a0]+\*\*(?=[，。、；：！？）」』”》])/g, '**');
}
// 正文部分（代码、链接换成占位的 X：既不查它们里面，也不让它们两边的字拼到一起——“递增 `epoch`、绑定”不算“递增 、”）
const proseOf = (raw) => parseRich(raw).map((x) => (x.t === 'text' || x.t === 'bold' ? x.v : 'X')).join('');

// 比率（通过率、命中率、转化率……）的变化写成 %：相对提升还是百分点说不清。效率、频率、帧率这类不是百分比的不算
const RATE_PCT_RE = /([\u4e00-\u9fa5A-Za-z]{0,5}(?<!效|频|功|帧|码|速|汇|采样)率)\s*(?:[+＋↑]|提升了?|提高了?|增长了?|上升了?|下降了?|降低了?|减少了?|[−↓])\s*(\d+(?:\.\d+)?)\s*%/;
const RATE_PP_RE = /[\u4e00-\u9fa5A-Za-z]{0,5}率[^，。；;]{0,12}?\d+(?:\.\d+)?(?:\s*[–~～-]\s*\d+(?:\.\d+)?)?\s*(?:pp|个?百分点)/;

/** 中文和英文 / 数字之间补一个空格（“ASR转写”→“ASR 转写”）；跨在加粗标记两边的，空格补在标记外面（“通过 **Redis** 记录”）。 */
function spaceHanLatin(raw) {
  const segs = parseRich(raw).map((x) => (x.t === 'text' || x.t === 'bold'
    ? { t: x.t, v: x.v.replace(/([\u4e00-\u9fa5])(?=[A-Za-z0-9])/g, '$1 ').replace(/([A-Za-z0-9%])(?=[\u4e00-\u9fa5])/g, '$1 ') } : x));
  for (let i = 1; i < segs.length; i += 1) {
    const a = segs[i - 1];
    const b = segs[i];
    if (a.t === 'link' || b.t === 'link') continue;
    const x = a.v.slice(-1);
    const y = b.v.charAt(0);
    if ((HAN_RE.test(x) && /[A-Za-z0-9]/.test(y)) || (/[A-Za-z0-9%]/.test(x) && HAN_RE.test(y))) { segs.splice(i, 0, { t: 'text', v: ' ' }); i += 1; }
  }
  return richJoin(segs);
}

/** 一段文字里中英文交界：有空格的几处、没空格的几处，和第一个没空格的地方（给人看）。 */
function hanLatinStats(raw) {
  const t = plain(raw);
  const spaced = (t.match(/[\u4e00-\u9fa5] +[A-Za-z0-9]|[A-Za-z0-9%] +[\u4e00-\u9fa5]/g) || []).length;
  const tightRe = /[\u4e00-\u9fa5](?=[A-Za-z0-9])|[A-Za-z0-9%](?=[\u4e00-\u9fa5])/g;
  const tight = (t.match(tightRe) || []).length;
  // 给人看的例子：紧挨着的那个英文词整个带上，另一边带两个汉字（“AI应用”“38.3s降至”“约束99%”）
  const m = /[\u4e00-\u9fa5]{1,2}[A-Za-z0-9][A-Za-z0-9%.+\-]*|[A-Za-z0-9][A-Za-z0-9%.+\-]*[\u4e00-\u9fa5]{1,2}/.exec(t);
  return { spaced, tight, ex: m ? m[0] : '' };
}

/* ---------- 结果句：投递话术、体检“结果没加粗”、扫读视图共用 ----------
 * 结果 = 有数字，并且说了“变成了什么”（从…到、提升、支持 N 个市场上线…）；“约束 99% 保留”这种阈值、配置不算结果。
 * 带正负号的变化（“通过率 +23.6pp”“Token −54.3%”）和“47961->21904”也是结果。 */
const RESULT_CLAUSE_RE = /(?:从|由).{1,20}(?:到|降到|提升到|增长到|缩短到|降至|升至)|\d[^，,；;。→]{0,6}?\s*(?:→|->)\s*[约~≈]?\s*\d|(?:^|[^\w.])[+＋−-]\s*\d[\d.,–~-]*\s*(?:pp|%|个百分点|倍)|提升|提高|降低|降至|降到|下降|减少|减至|缩短|压缩[到至]|增长|增加|涨|节省|翻倍|达到|超过|覆盖|支持.{0,12}上线|上线|新增|带动|获得|获评|拿到|累计|共计|最高|峰值|参与(?:用户|人数|人次)|服务了?/;
/** 一小句（按逗号、分号、句号切开的）是不是能说出口的结果：有数字、说了变化、6–40 字、不是年份开头。 */
function isResultClause(c) {
  const n = Array.from(c).length;
  return /\d/.test(c) && RESULT_CLAUSE_RE.test(c) && !/^(?:19|20)\d{2}\s*[年.\-/]/.test(c) && n >= 6 && n <= 40;
}
/** 结果有多“硬”：前后对比、百分比、倍数算 2，其余 1。 */
const resultScore = (c) => (/(?:从|由).{1,20}(?:到|降到|提升到|增长到|缩短到|降至|升至)|\d[^，,；;。→]{0,6}?\s*(?:→|->)\s*[约~≈]?\s*\d|%|倍|万|个百分点|\dpp/.test(c) ? 2 : 1);
/** 一段正文里的结果小句，最硬的在前（同样硬的按出现顺序）。 */
function resultClauses(text) {
  return plain(text).split(/[，,；;。]/).map((c) => c.trim()).filter(isResultClause)
    .map((c, i) => ({ c, i, s: resultScore(c) })).sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.c);
}

/* ---------- HR 扫一眼（约 6 秒）：只看得到加粗的字、小标题、公司和岗位 ----------
 * 结果写了却没加粗，扫读时就被漏掉。找出每个结果小句里“该加粗的那个数”，能一键加粗。 */
const SKIM_UNIT = '(?:个百分点|个月|分钟|小时|人次|req\\/s|QPS|TPS|pp|ms|%|倍|[万千亿](?:\\+)?|[kKwW]\\+?|s(?![A-Za-z])|[个次人篇题项家条份名场位款门页行张天周月年秒]|\\+)?';
const SKIM_NUM = `(?:(?<![\\w.])[+＋−]|(?<=^|\\s)-)?\\d[\\d.,]*(?:\\s*[–~-]\\s*\\d[\\d.,]*)?\\s*${SKIM_UNIT}`;
const SKIM_TOKEN_RE = new RegExp(`${SKIM_NUM}(?:\\s*(?:→|->)\\s*${SKIM_NUM})?`, 'g');
/** 一个结果小句里该加粗的数：带正负号的变化（+23.6pp、−54.3%）> “2→1” > “由 A 降至 B”的 A 和 B > 最后一个数。返回 [{ s, e }]（小句里的位置）。 */
function resultTokens(clause) {
  const toks = [...clause.matchAll(SKIM_TOKEN_RE)].map((m) => { const v = m[0].replace(/\s+$/, ''); return { s: m.index, e: m.index + v.length, v }; }).filter((t) => /\d/.test(t.v));
  if (!toks.length) return [];
  const signed = toks.filter((t) => /^[+＋−-]/.test(t.v) && /(?:pp|%|个百分点|倍)$/.test(t.v));
  if (signed.length) return signed.slice(0, 2);
  const arrow = toks.find((t) => /→|->/.test(t.v));
  if (arrow) return [arrow];
  const from = /从|由/.exec(clause);
  const to = /(?:降|升|提升|提高|增长|缩短|减少|压缩|增加|下降)?(?:至|到)/g;
  if (from) {
    to.lastIndex = from.index;
    const m = to.exec(clause);
    const a = toks.find((t) => t.s > from.index && (!m || t.s < m.index));
    const b = m && toks.find((t) => t.s >= m.index + m[0].length);
    if (a && b) return [a, b];
  }
  const chg = /(?:降|升|提升|提高|增长|缩短|减少|压缩|增加|下降)(?:至|到)/.exec(clause);
  if (chg) {
    const a = toks.filter((t) => t.e <= chg.index).pop();
    const b = toks.find((t) => t.s >= chg.index + chg[0].length);
    if (a && b) return [a, b];
  }
  return [toks[toks.length - 1]];
}
/** 原文（带 **加粗**、`代码` 标记）里每个显示出来的字：{ ch, at（在原文里的位置，UTF-16）, t（text / bold / code / link） }。 */
function richChars(raw) {
  const out = [];
  let pos = 0;
  parseRich(raw).forEach((g) => {
    const pre = g.t === 'bold' ? 2 : g.t === 'code' ? 1 : 0;
    let off = pos + pre;
    for (const ch of g.v) { out.push({ ch, at: off, t: g.t }); off += ch.length; }
    pos += g.v.length + pre * 2;
  });
  return out;
}
/**
 * 一条要点里的结果小句：[{ clause, bold（里面的数已经加粗了）, spans（该加粗的字的下标 [起, 止]） }]。
 * 备注里 ⚠ 点名的说法、找不到出处的数不算（那些该先改口径，不该更显眼）；
 * 一小句里并列的两个结果只有一个被点名（“Token −54.3%、通过率 +7.8%”），按顿号拆开留下另一个。
 */
function bulletResults(b) {
  const chars = richChars(b.text);
  const au = str(b.memo).trim() ? memoAudit(b.text, b.memo) : null;
  const quotes = au ? au.open.flatMap((f) => rawQuotes(f)).map(caveatNorm).filter((q) => Array.from(q).length >= 2) : [];
  const flagged = (c) => !!au && (claimNumbers(c).some((n) => au.missing.includes(n)) || quotes.some((q) => caveatNorm(c).includes(q)));
  // 按标点切成小句：每句在 chars 里的起止 [x, z)（去掉首尾空格）
  const cut = (from, to, seps) => {
    const parts = [];
    let a = from;
    for (let i = from; i <= to; i++) {
      if (i < to && !seps.test(chars[i].ch)) continue;
      let x = a; let z = i;
      while (x < z && /\s/.test(chars[x].ch)) x++;
      while (z > x && /\s/.test(chars[z - 1].ch)) z--;
      if (z > x) parts.push([x, z]);
      a = i + 1;
    }
    return parts;
  };
  const textOf = ([x, z]) => chars.slice(x, z).map((y) => y.ch).join('');
  const list = cut(0, chars.length, /[，,；;。]/).flatMap((p) => (flagged(textOf(p)) || !isResultClause(textOf(p)) ? cut(p[0], p[1], /、/).filter((q) => !flagged(textOf(q))) : [p]));
  return list.map(([x, z]) => {
    const c = chars.slice(x, z).map((y) => y.ch).join('');
    if (!isResultClause(c)) return null;
    const idx = (u) => x + Array.from(c.slice(0, u)).length;
    return {
      clause: c,
      bold: chars.slice(x, z).some((y) => /\d/.test(y.ch) && y.t === 'bold'),
      spans: resultTokens(c).map((t) => [idx(t.s), idx(t.e) - 1]),
    };
  }).filter(Boolean);
}
/** 把没加粗的结果里的数加上 **（只动普通文字、两边不挨着 *）。改不了返回空串。 */
function boldResultsText(text, results) {
  const chars = richChars(text);
  const spans = results.filter((r) => !r.bold).flatMap((r) => r.spans);
  if (!spans.length) return '';
  const raw = str(text);
  const ok = spans.every(([a, z]) => chars.slice(a, z + 1).every((y) => y.t === 'text') && raw[chars[a].at - 1] !== '*' && raw[chars[z].at + chars[z].ch.length] !== '*');
  if (!ok) return '';
  let t = raw;
  spans.slice().sort((p, q) => q[0] - p[0]).forEach(([a, z]) => {
    const p = chars[a].at;
    const q = chars[z].at + chars[z].ch.length;
    t = `${t.slice(0, p)}**${t.slice(p, q)}**${t.slice(q)}`;
  });
  return t;
}
/**
 * HR 扫一眼能看到什么：{ results: [{ loc, where, clause, bold }], unbold: [{ loc, where, clauses, after }], bulletN, labeled, boldPct, entries: [{ name, label }] }。
 * 只算看得见的经历和要点（教育经历不算结果）。
 */
// 体检和「HR 扫一眼」卡片每次刷新各要一份：分区内容没变就直接给上一份（只读，调用方不改它）
const SKIM_MEMO = new WeakMap();
function skimStats(resume) {
  const sig = JSON.stringify(resume.sections);
  const m = SKIM_MEMO.get(resume);
  if (m && m.sig === sig) return m.st;
  const st = skimStatsRaw(resume);
  SKIM_MEMO.set(resume, { sig, st });
  return st;
}
function skimStatsRaw(resume) {
  const out = { results: [], unbold: [], bulletN: 0, labeled: 0, boldPct: 0, entries: [] };
  let all = 0;
  let bolded = 0;
  resume.sections.forEach((s, si) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      // 每段经历扫一眼能记住什么：加粗的结果（没有就是加粗的技术 / 方法名）
      const ent = { name: e.org || '未命名经历', role: e.role, loc: `sections.${si}.entries.${j}.org`, result: '', terms: [] };
      const r0 = out.results.length;
      e.bullets.forEach((b, k) => {
        if (!shownItem(b) || !b.text.trim()) return;
        out.bulletN += 1;
        if (b.label.trim()) out.labeled += 1;
        const segs = parseRich(b.text);
        segs.forEach((g) => { const n = Array.from(g.v.replace(/\s/g, '')).length; all += n; if (g.t === 'bold') bolded += n; });
        const loc = `sections.${si}.entries.${j}.bullets.${k}.text`;
        const where = `「${e.org || '未命名经历'}」的「${b.label.trim() || `第 ${k + 1} 条`}」`;
        const rs = bulletResults(b);
        rs.forEach((r) => out.results.push({ loc, where, clause: r.clause, bold: r.bold }));
        // 这条已经有加粗的数（“通过 **290/370（78.4%）**”）：扫读时能看到一个结果，别的不再催
        const miss = segs.some((g) => g.t === 'bold' && /\d/.test(g.v)) ? [] : rs.filter((r) => !r.bold);
        if (miss.length) out.unbold.push({ loc, where, clauses: miss.map((r) => r.clause), after: boldResultsText(b.text, rs) });
        segs.filter((g) => g.t === 'bold' && !/\d/.test(g.v)).forEach((g) => { const v = g.v.trim(); if (v && Array.from(v).length <= 16 && !ent.terms.includes(v)) ent.terms.push(v); });
      });
      const mine = out.results.slice(r0);
      ent.result = (mine.find((x) => x.bold) || {}).clause || '';
      ent.unboldResult = ent.result ? '' : (mine[0] || {}).clause || '';
      ent.terms = ent.terms.slice(0, 3);
      if (e.bullets.some((b) => shownItem(b) && b.text.trim())) out.entries.push(ent);
    });
  });
  out.boldPct = all ? Math.round((bolded / all) * 100) : 0;
  return out;
}
/** 结果写了却没加粗：全文别处用了加粗（≥3 处）才提——那样没加粗的结果就成了扫读时的盲区。每条要点一条，最多 4 条。 */
function skimChecks(resume, out) {
  const bolds = resume.sections.filter((s) => s.kind === 'entries').flatMap((s) => s.entries.filter((e) => !e.hidden).flatMap((e) => e.bullets.filter(shownItem)))
    .reduce((n, b) => n + parseRich(b.text).filter((g) => g.t === 'bold').length, 0);
  if (bolds < 3) return;
  const st = skimStats(resume);
  // 加粗太多等于没加粗：超过四成，扫一眼分不出哪句是结果
  if (st.bulletN >= 6 && st.boldPct > 40) out.push(issue('info', `加粗的字占要点正文的 ${st.boldPct}%：超过三四成，HR 扫一眼分不出哪句是重点。只留结果数字和最关键的一两个技术名加粗`, ''));
  st.unbold.slice(0, 4).forEach((x) => {
    const it = issue('info', `${x.where}的结果「${x.clauses.join('」「')}」没加粗：HR 扫一眼只看加粗的字和小标题，这个结果会被漏掉`, x.loc);
    if (x.after) it.fix = { kind: 'boldres', loc: x.loc, before: getPath(resume, x.loc), after: x.after, label: '把结果里的数加粗' };
    out.push(it);
  });
}

function styleChecks(resume, out, traced) {
  // 要查的字段：页头求职方向、技能行、每条要点的小标题和正文（隐藏的不算）
  const fields = [];
  const p = resume.profile;
  if (p.identity) fields.push({ loc: 'profile.identity', raw: p.identity, where: '页头的求职方向', head: true });
  const bullets = [];
  resume.sections.forEach((s, si) => {
    if (s.kind === 'lines') {
      s.lines.forEach((l, k) => {
        if (l.hidden || !l.text.trim()) return;
        const where = `「${s.title}」的「${l.label.trim() || `第 ${k + 1} 行`}」`;
        if (l.label.trim()) fields.push({ loc: `sections.${si}.lines.${k}.label`, raw: l.label, where: `${where}小标题`, label: true });
        fields.push({ loc: `sections.${si}.lines.${k}.text`, raw: l.text, where, line: true });
      });
      return;
    }
    const isEdu = /教育/.test(s.title);
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const name = e.org || '未命名经历';
      const shown = [];
      e.bullets.forEach((b, k) => {
        if (b.hidden || !(b.text.trim() || b.label.trim())) return;
        const base = `sections.${si}.entries.${j}.bullets.${k}`;
        const where = `「${name}」的「${b.label.trim() || `第 ${k + 1} 条`}」`;
        if (b.label.trim()) fields.push({ loc: `${base}.label`, raw: b.label, where: `${where}小标题`, label: true });
        if (b.text.trim()) fields.push({ loc: `${base}.text`, raw: b.text, where, bullet: true });
        shown.push({ b, k, base });
      });
      if (!isEdu && shown.length) bullets.push({ name, shown });
    });
  });
  const fix = (kind, f, after, label) => ({ kind, loc: f.loc, before: f.raw, after, label });
  const add = (level, msg, f, fx) => { const it = issue(level, msg, f.loc); if (fx && fx.after !== fx.before) it.fix = fx; out.push(it); };

  // ① 汉字中间多了空格：打印出来像漏了字（页头不查——有人用空格当分隔）
  fields.filter((f) => !f.head).forEach((f) => {
    const m = /[\u4e00-\u9fa5]{1,4} +[\u4e00-\u9fa5]{1,4}/.exec(plain(f.raw));
    if (m) add('warn', `${f.where}汉字中间多了空格：「${m[0]}」，打印出来像漏了字`, f, fix('hanspace', f, dropHanSpaces(f.raw), '去掉多余空格'));
  });
  // ①' 全角标点旁边多了空格（「快照、 dry-run」）；小标题首尾多了空格（打印出来是「经验沉淀 ：」）
  fields.forEach((f) => {
    if (f.label) {
      const t = f.raw.trim();
      if (f.raw !== t) add('warn', /\s$/.test(f.raw) ? `${f.where}末尾多了空格：打印出来是「${t} ：」，冒号前空了一格` : `${f.where}前面多了空格：打印出来没和别的小标题对齐`, f, fix('punctspace', f, t, '去掉多余空格'));
      return;
    }
    const m = PUNCT_SPACE_RE.exec(proseOf(f.raw));
    if (m) add('warn', `${f.where}全角标点旁边多了空格：「${m[0].trim()}」，打印出来空了一大块`, f, fix('punctspace', f, dropPunctSpaces(f.raw), '去掉多余空格'));
  });
  // ② 中文句子用英文句号收尾
  fields.filter((f) => f.bullet || f.line).forEach((f) => {
    const t = plain(f.raw).trim();
    if (/[\u4e00-\u9fa5]\.$/.test(t)) {
      const i = f.raw.lastIndexOf('.');
      add('warn', `${f.where}以英文句号「.」结尾，其他句子用的是「。」`, f, fix('period', f, `${f.raw.slice(0, i)}。${f.raw.slice(i + 1)}`, '换成中文句号'));
    }
  });
  // ③ 中英文之间的空格：全文大多数有空格、却有几处没有——统一成有空格（少数派是“没空格”时才提，不反过来要求删空格）
  const stats = fields.map((f) => Object.assign({ f }, hanLatinStats(f.raw)));
  const spaced = stats.reduce((n, x) => n + x.spaced, 0);
  const tight = stats.reduce((n, x) => n + x.tight, 0);
  if (tight && spaced >= tight * 2) {
    const bad = stats.filter((x) => x.tight);
    add('info', `中英文之间的空格不统一：全文 ${spaced} 处有空格、${tight} 处没有（如「${bad[0].ex}」）。下面逐条可以一键补上`, bad[0].f);
    bad.slice(0, 8).forEach((x) => add('info', `${x.f.where}中英文之间少了空格：「${x.ex}」`, x.f, fix('hanlatin', x.f, spaceHanLatin(x.f.raw), '补上空格')));
  }
  // ④ 箭头一会儿“->”一会儿“→”：改成多数那种
  const arrows = fields.filter((f) => f.bullet || f.line).map((f) => {
    const prose = parseRich(f.raw).filter((x) => x.t === 'text' || x.t === 'bold').map((x) => x.v).join('');
    return { f, ascii: (prose.match(/->/g) || []).length, uni: (prose.match(/→/g) || []).length };
  });
  const nA = arrows.reduce((n, x) => n + x.ascii, 0);
  const nU = arrows.reduce((n, x) => n + x.uni, 0);
  if (nA && nU) {
    const toUni = nU >= nA;
    arrows.filter((x) => (toUni ? x.ascii : x.uni)).forEach((x) => add('info', `${x.f.where}箭头写成了「${toUni ? '->' : '→'}」，其他地方用的是「${toUni ? '→' : '->'}」`, x.f,
      fix('arrow', x.f, mapProse(x.f.raw, (v) => (toUni ? v.replace(/->/g, '→') : v.replace(/→/g, '->'))), `统一成「${toUni ? '→' : '->'}」`)));
  }
  // ⑥ 比率的变化写成 %：「通过率 +7.8%」——面试官第一句就会问是相对提升还是百分点；同一份里别处用了百分点（pp）就更显眼
  const pp = fields.map((f) => RATE_PP_RE.exec(plain(f.raw))).find(Boolean);
  // 这个数已经被“和备注对不上”点过名（备注里有正确的口径和改法），就不再重复提写法
  fields.filter((f) => f.bullet || f.line).map((f) => ({ f, m: RATE_PCT_RE.exec(plain(f.raw)) })).filter((x) => x.m && !(traced && traced.has(`${x.f.loc}#${numKey(x.m[2])}`))).slice(0, 3).forEach(({ f, m }) => {
    out.push(issue('info', `${f.where}「${m[0].trim()}」：比率的变化写成 %，面试官会问这是相对提升还是百分点${pp ? `（同一份里「${pp[0].trim()}」用的是百分点）` : ''}。是百分点就写 ${m[2]}pp；是相对提升就把前后两个值写出来（如 60%→64.7%）`, f.loc));
  });
  // ⑤ 小标题：大多数要点都有小标题，某段经历却好几条没有——HR 扫读时先看加粗的小标题
  const all = bullets.flatMap((x) => x.shown);
  const labeled = all.filter((x) => x.b.label.trim()).length;
  if (labeled >= 4 && labeled >= all.length * 0.6) {
    bullets.forEach((x) => {
      const bare = x.shown.filter((y) => !y.b.label.trim());
      if (bare.length >= 2) out.push(issue('info', `「${x.name}」有 ${bare.length} 条要点没有小标题，其他经历大多有：HR 扫一眼先看加粗的小标题，给每条补一个 4–8 字的小标题更容易抓住重点`, `${bare[0].base}.label`));
    });
  }
}

function checkText(out, raw, loc, where, isEn) {
  const text = plain(raw).replace(/https?:\/\/\S+/g, '');
  if (!text) return;
  // 术语大小写只查正文：反引号里的代码名（`JobLease.java`、`json.loads`）和链接本来就该照原样写；
  // 紧挨着 . / _ - 的（config.json、api-gateway、redis-cli、http.Get）是文件名、包名、命令，也不算
  const prose = parseRich(raw).filter((x) => x.t === 'text' || x.t === 'bold').map((x) => x.v).join(' ');
  TERM_CASE.forEach(([right, re]) => {
    const g = new RegExp(re.source, 'g');
    let m;
    while ((m = g.exec(prose)) !== null) {
      const before = prose[m.index - 1] || '';
      const after = prose[m.index + m[0].length] || '';
      if (/[./_\-]/.test(before) || /[./_\-]/.test(after)) continue;
      if (m[0] !== right) {
        const it = issue('warn', `${where}写成了「${m[0]}」，规范写法是「${right}」`, loc);
        if (loc) {
          const afterRaw = mapProse(raw, (v) => v.replace(new RegExp(re.source, 'g'), (hit, off, full) => {
            const b = full[off - 1] || '';
            const a = full[off + hit.length] || '';
            return (/[./_\-]/.test(b) || /[./_\-]/.test(a)) ? hit : right;
          }));
          if (afterRaw !== raw) it.fix = { kind: `term:${right}`, loc, before: raw, after: afterRaw, label: `改为「${right}」` };
        }
        out.push(it);
      }
      break;
    }
  });
  STRONG_CLAIMS.forEach((w) => {
    if (text.includes(w)) out.push(issue('warn', `${where}用了「${w}」，面试一定会被追问，确认有证据再保留`, loc));
  });
  if (!isEn && /[\u4e00-\u9fa5][,;:][\u4e00-\u9fa5]/.test(text)) out.push(issue('info', `${where}中文句子里夹了半角标点（, ; :），建议改成全角`, loc));
  if (PLACEHOLDER.test(text)) out.push(issue('error', `${where}还保留着占位文字`, loc));
  typography(out, text, loc, where, raw);
}

/* ---------- 排版细节：打印后最显眼、又最容易漏看的几类 ---------- */
const PAIRS = [['（', '）'], ['(', ')'], ['“', '”'], ['「', '」'], ['《', '》'], ['【', '】']];
function typography(out, text, loc, where, raw) {
  const mixed = text.match(/（[^（）()]{0,40}\)|\([^（）()]{0,40}）/);
  if (mixed) {
    const it = issue('warn', `${where}括号全角半角混用：「${mixed[0]}」`, loc);
    if (loc && raw) {
      const fixed = mapProse(raw, (v) => v.replace(/（([^（）()]{0,40})\)/g, '（$1）').replace(/\(([^（）()]{0,40})）/g, '（$1）'));
      if (fixed !== raw) it.fix = { kind: 'bracket', loc, before: raw, after: fixed, label: '统一为全角括号' };
    }
    out.push(it);
  } else {
    const bad = PAIRS.find(([l, r]) => text.split(l).length !== text.split(r).length);
    if (bad) out.push(issue('warn', `${where}「${bad[0]}${bad[1]}」没有成对出现，检查是不是漏了一半`, loc));
  }
  const dup = text.match(/([，。；：、！？])\1/);
  if (dup) {
    const it = issue('warn', `${where}出现了重复标点「${dup[0]}」`, loc);
    if (loc && raw) {
      const fixed = mapProse(raw, (v) => v.replace(/([，。；：、！？])\1+/g, '$1'));
      if (fixed !== raw) it.fix = { kind: 'duppunct', loc, before: raw, after: fixed, label: '合并重复标点' };
    }
    out.push(it);
  }
  const word = text.match(/的的|和和|(?<!参)与与/);
  if (word) out.push(issue('warn', `${where}疑似多打了字「${word[0]}」`, loc));
  if (/\s[，。；：、！？）」』”]/.test(text)) out.push(issue('info', `${where}中文标点前多了空格`, loc));
}

/* ---------- JD 关键词匹配 ---------- */
const TECH_TERMS = [
  ['Java', ['java']], ['Go', ['go', 'golang', 'go语言']], ['Python', ['python']], ['C++', ['c++', 'cpp']], ['TypeScript', ['typescript']], ['JavaScript', ['javascript']],
  ['Spring Boot', ['spring boot', 'springboot']], ['Spring Cloud', ['spring cloud', 'springcloud']], ['Spring', ['spring']], ['MyBatis', ['mybatis']], ['Netty', ['netty']], ['Dubbo', ['dubbo']], ['gRPC', ['grpc']],
  ['FastAPI', ['fastapi']], ['Django', ['django']], ['Flask', ['flask']], ['Node.js', ['node.js', 'nodejs']], ['Vue', ['vue']], ['React', ['react']],
  ['MySQL', ['mysql']], ['PostgreSQL', ['postgresql', 'postgres']], ['Redis', ['redis']], ['MongoDB', ['mongodb']], ['Elasticsearch', ['elasticsearch', 'es搜索']], ['ClickHouse', ['clickhouse']], ['HBase', ['hbase']],
  ['Kafka', ['kafka']], ['RocketMQ', ['rocketmq']], ['RabbitMQ', ['rabbitmq']], ['消息队列', ['消息队列', 'mq', 'message queue', 'message queues', 'messaging']],
  ['Docker', ['docker']], ['Kubernetes', ['kubernetes', 'k8s']], ['Linux', ['linux']], ['Git', ['git']], ['CI/CD', ['ci/cd', '持续集成']], ['Nginx', ['nginx']],
  ['JVM', ['jvm']], ['多线程', ['多线程', '并发编程', '线程池', 'juc', 'multithreading', 'multi-threading', 'concurrent programming']],
  ['分布式', ['分布式', 'distributed systems', 'distributed system', 'distributed computing']], ['高并发', ['高并发', 'high concurrency', 'high-concurrency']],
  ['高可用', ['高可用', 'high availability', 'highly available', 'high-availability']], ['微服务', ['微服务', 'microservices', 'microservice', 'micro-services']],
  ['缓存', ['缓存', 'caching']], ['数据库优化', ['sql优化', '索引优化', '慢查询', '慢sql', '慢 sql', '数据库优化', 'sql tuning', 'query optimization']], ['事务', ['事务']], ['锁', ['分布式锁', '乐观锁', '悲观锁', '锁机制']],
  ['网络', ['tcp', 'http', 'https', 'udp', 'tcp/ip', 'websocket', '计算机网络', '网络协议', '网络编程', 'computer networks', 'computer network', 'computer networking', 'networking']],
  ['操作系统', ['操作系统', 'operating systems', 'operating system', '进程与线程', '进程和线程', '虚拟内存', 'io多路复用', 'io 多路复用', 'epoll']],
  ['数据结构与算法', ['数据结构', '算法', 'data structures', 'data structure', 'algorithms', 'algorithm']], ['设计模式', ['设计模式', 'design patterns', 'design pattern']],
  ['系统设计', ['系统设计', '架构设计', 'system design']], ['监控告警', ['监控', '告警', '可观测', 'observability', 'monitoring']], ['性能优化', ['性能优化', '性能调优', 'performance optimization', 'performance tuning', 'optimize system performance', 'optimize performance']],
  ['LLM', ['llm', '大模型', '大语言模型', 'deepseek', 'chatgpt', 'gpt', 'qwen', '通义千问', 'claude', 'gemini', 'glm', 'llama', 'kimi', '豆包', '文心']], ['Agent', ['agent', '智能体']], ['RAG', ['rag', '检索增强']], ['MCP', ['mcp']], ['Prompt', ['prompt', '提示词']], ['Function Calling', ['function calling', 'function call', 'tool calling', 'tool call', 'tool use', '工具调用']],
  ['ReAct', ['re_act']], ['LangChain', ['langchain']], ['LangGraph', ['langgraph']], ['AutoGen', ['autogen']], ['LlamaIndex', ['llamaindex', 'llama index']], ['Google ADK', ['google adk', 'adk']], ['CrewAI', ['crewai']], ['向量数据库', ['向量数据库', '向量检索', 'milvus', 'faiss']], ['上下文工程', ['上下文', 'context']], ['评测', ['评测', 'evaluation', 'benchmark']],
  ['微调', ['微调', 'fine-tune', 'finetune', 'sft', 'lora']], ['多模态', ['多模态']], ['PyTorch', ['pytorch']],
  // ---- 前端 / 客户端 ----
  ['HTML', ['html', 'html5']], ['CSS', ['css', 'css3', 'sass', 'scss', 'tailwind']], ['小程序', ['小程序', 'mini program', 'uniapp', 'uni-app', 'taro']],
  ['Webpack', ['webpack']], ['Vite', ['vite']], ['浏览器原理', ['浏览器原理', '浏览器渲染', '事件循环', 'event loop', '重排', '重绘']],
  ['Android', ['android', '安卓']], ['iOS', ['ios']], ['Kotlin', ['kotlin']], ['Swift', ['swift']], ['Flutter', ['flutter']], ['React Native', ['react native', 'react-native']],
  // ---- 数据 / 算法 ----
  ['SQL', ['sql', 'hive sql', 'hql']], ['Excel', ['excel', '数据透视表', 'vlookup']], ['Pandas', ['pandas', 'numpy']], ['Tableau', ['tableau']], ['Power BI', ['power bi', 'powerbi']],
  ['Hive', ['hive']], ['Spark', ['spark', 'pyspark']], ['Flink', ['flink']], ['数据仓库', ['数据仓库', '数仓', 'data warehouse', 'etl']],
  ['A/B 测试', ['a/b 测试', 'a/b测试', 'ab 测试', 'ab测试', 'a/b test', 'ab test', 'a/b testing', '假设检验', '显著性']], ['统计学', ['统计学', '统计分析', '回归分析', '概率论', 'statistics']],
  ['机器学习', ['机器学习', 'machine learning', 'xgboost', 'lightgbm', 'sklearn', 'scikit-learn']], ['深度学习', ['深度学习', 'deep learning', '神经网络', 'cnn', 'rnn', 'lstm']], ['TensorFlow', ['tensorflow']],
  ['Transformer', ['transformer', 'bert', '注意力机制']], ['推荐系统', ['推荐系统', '推荐算法', '排序模型', 'ctr 预估', 'ctr预估']], ['计算机视觉', ['计算机视觉', 'opencv', '目标检测', '图像分割', 'yolo']], ['NLP', ['nlp', '自然语言处理', '文本分类', '命名实体']],
  // ---- 测试 ----
  ['自动化测试', ['自动化测试', 'selenium', 'pytest', 'junit', 'appium', 'playwright', 'cypress']], ['接口测试', ['接口测试', 'postman', 'api 测试']], ['性能测试', ['性能测试', '压测', '压力测试', 'jmeter', 'locust']],
  // ---- 产品 / 运营 / 设计（不是技术，但 JD 里同样是硬要求，简历要写到、面试会问） ----
  ['PRD', ['prd', '需求文档', '产品需求文档']], ['需求分析', ['需求分析', '需求调研', '需求评审']], ['竞品分析', ['竞品分析', '竞品调研', '竞品']], ['原型设计', ['原型设计', '产品原型', '交互原型', 'axure', '墨刀', 'figma', 'sketch']],
  ['用户研究', ['用户研究', '用户调研', '用户访谈', '问卷调研', '可用性测试', 'user research']], ['数据分析', ['数据分析', '数据驱动', '漏斗分析', '指标体系', '埋点', 'data analysis']], ['项目管理', ['项目管理', 'project management', 'pmp']],
  ['用户增长', ['用户增长', '增长运营', '拉新', '用户留存', '获客', 'growth hacking']], ['内容运营', ['内容运营', '新媒体运营', '新媒体', '公众号运营', '文案撰写', '内容策划']], ['活动策划', ['活动策划', '活动运营', '策划活动', '线上活动', '线下活动']], ['社群运营', ['社群运营', '私域运营', '私域']],
  ['视觉设计', ['视觉设计', 'ui 设计', 'ui设计', 'photoshop', 'illustrator']], ['交互设计', ['交互设计', '交互稿', 'ux 设计', 'ux设计']],
];
const ASCII_STOP = new Set(['and', 'or', 'the', 'with', 'for', 'of', 'to', 'in', 'on', 'a', 'an', 'is', 'are', 'be', 'as', 'at', 'by', 'we', 'you', 'our', 'your', 'jd', 'hr', 'it', 'pc', 'app', 'web', 'top', 'base', 'offer',
  'experience', 'strong', 'familiar', 'knowledge', 'skills', 'skill', 'ability', 'years', 'year', 'team', 'work', 'good', 'plus', 'preferred', 'required', 'requirements',
  'responsibilities', 'design', 'develop', 'development', 'system', 'systems', 'service', 'services', 'data', 'using', 'bachelor', 'master', 'degree', 'english', 'job', 'title',
  // 英文 JD 里句首大写的普通词：Proficient in…、Solid understanding of…、Excellent…、Familiarity with…
  'proficient', 'proficiency', 'solid', 'understanding', 'excellent', 'familiarity', 'hands-on', 'passion', 'passionate', 'motivated', 'self-motivated',
  'communication', 'problem', 'solving', 'responsible', 'qualifications', 'qualification', 'nice', 'have', 'bonus', 'minimum', 'computer', 'science',
  'related', 'field', 'including', 'such', 'other', 'least', 'high', 'quality', 'scalable', 'build', 'building', 'maintain', 'implement', 'write',
  'writing', 'clean', 'code', 'collaborate', 'collaboration', 'excellent', 'deep', 'proven', 'track', 'record', 'about', 'what', 'who', 'will',
  'must', 'should', 'can', 'able', 'participate', 'own', 'drive', 'lead', 'support', 'large', 'scale', 'internship', 'intern', 'graduate', 'new',
  'grad', 'join', 'us', 'this', 'that', 'these', 'role', 'position', 'opportunity', 'working', 'environment', 'fast', 'paced', 'product', 'products',
  'engineer', 'engineering', 'software', 'backend', 'back-end', 'frontend', 'front-end', 'platform', 'infrastructure', 'technical', 'technology',
  'technologies', 'tools', 'framework', 'frameworks', 'language', 'languages', 'least', 'one', 'two', 'more', 'plus', 'is', 'etc',
  // 模型型号里的修饰词（Claude 3.5 Sonnet、GPT-4o mini…）和常见缩写
  'sonnet', 'opus', 'haiku', 'turbo', 'mini', 'pro', 'max', 'flash', 'instruct', 'chat', 'coder', 'e.g', 'i.e', 'ph.d', 'u.s',
  // 英文 JD 里的地名、语言、工作方式和常见动词：Beijing / Shenzhen、English and Chinese、Optimize…
  'beijing', 'shanghai', 'shenzhen', 'guangzhou', 'hangzhou', 'chengdu', 'wuhan', 'nanjing', 'suzhou', 'xian', 'singapore', 'jakarta', 'china', 'chinese',
  'mandarin', 'fluent', 'native', 'written', 'spoken', 'verbal', 'remote', 'hybrid', 'onsite', 'on-site', 'office', 'location', 'based', 'full-time', 'part-time',
  'optimize', 'optimizing', 'optimization', 'ensure', 'improve', 'deliver', 'analyze', 'troubleshoot', 'debug', 'learn', 'learning', 'pursuing', 'week', 'weeks', 'days', 'day', 'above',
  'order', 'payment', 'logistics', 'e-commerce', 'ecommerce', 'performance', 'availability', 'scalability', 'reliability', 'foundation', 'communication', 'good',
  // 英文 JD 里的学历、时间、标题词
  'currently', 'bs', 'ms', 'ba', 'phd', 'gpa', 'nice-to-have', 'nice-to-haves', 'pluses', 'preferred', 'bonus', 'points', 'minimum', 'basic', 'year', 'years', 'month', 'months']);
/** “ReAct”（Agent 范式）和“React”（前端框架）只差大小写：先把前者换成专用记号，免得被当成 React。 */
const caseFix = (t) => str(t).replace(/\bReAct\b/g, 're_act');

/** 一个词条在文本里怎么认：英文别名两侧不能是字母数字，但允许紧跟版本号（Vue3、Java8、MySQL8.0、Redis 6）。 */
// 每次渲染都要对几百个别名 × 几百道题做匹配：正则编译一次缓存起来（不带 g 的才缓存，带 g 的有 lastIndex 状态）
const TERM_RE_CACHE = new Map();
function termRe(alias, flags) {
  if (!flags || !flags.includes('g')) {
    const k = `${flags || ''}|${alias}`;
    let re = TERM_RE_CACHE.get(k);
    if (!re) { if (TERM_RE_CACHE.size >= 2000) TERM_RE_CACHE.clear(); re = termReBuild(alias, flags); TERM_RE_CACHE.set(k, re); }
    return re;
  }
  return termReBuild(alias, flags);
}
function termReBuild(alias, flags) {
  const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 版本后缀：Vue3、Java 8、MySQL8.0、DeepSeek-V3、DeepSeek-R1
  return new RegExp(`(^|[^a-z0-9])${escaped}(?:[\\s-]?v?\\d+(?:\\.\\d+)*x?|-[a-z]\\d+(?:\\.\\d+)*)?(?=$|[^a-z0-9])`, flags || '');
}
/** 词条的认法：英文名本身 + 别名。中文名（网络、锁…）只按别名认——否则公司名“××网络科技”也会被当成写过计算机网络。 */
const termKeys = (name, aliases) => (/^[\x00-\x7f]+$/.test(name) ? [name.toLowerCase(), ...aliases] : aliases);

function hasTerm(lowerText, alias) {
  if (/^[a-z0-9.+#/ \-]+$/.test(alias)) return termRe(alias).test(lowerText);
  return lowerText.includes(alias);
}

/** 骨架里的提示（【待填：…】）不是简历内容：不能让“【待填：CET-6 520】”冒充写了六级、“【待填：专业 · 本科】”冒充本科。 */
const PLACE_SPAN_RE = /【待[填补][^】]*】/g;
const noPlaceholder = (t) => str(t).replace(PLACE_SPAN_RE, ' ');
// 一次批量比对（几十份 JD 逐份对同一份简历）里，简历的文字只取一次：只在 textsScope 包着的同步代码里生效，出了范围就丢
let TEXTS_SCOPE = null;
function textsScope(fn) {
  if (TEXTS_SCOPE) return fn();
  TEXTS_SCOPE = new WeakMap();
  try { return fn(); } finally { TEXTS_SCOPE = null; }
}
function resumeTexts(resume) {
  if (!TEXTS_SCOPE) return resumeTextsRaw(resume);
  let v = TEXTS_SCOPE.get(resume);
  if (!v) { v = resumeTextsRaw(resume); TEXTS_SCOPE.set(resume, v); }
  return v;
}
function resumeTextsRaw(resume) {
  const visible = [];
  const hidden = [];
  const p = resume.profile;
  visible.push(noPlaceholder(p.identity), noPlaceholder(p.focus));
  resume.sections.forEach((s) => {
    if (s.kind === 'lines') { s.lines.forEach((l) => (l.hidden ? hidden : visible).push(l.label, plain(l.text))); return; }
    // 公司 / 学校名不算（“某网络科技有限公司”不说明会计算机网络）；项目名算（“Redis 高可用集群”就是技术）
    const orgCounts = !/教育|实习|工作|校园|社团|学生/.test(s.title);
    s.entries.forEach((e) => {
      const bucket = e.hidden ? hidden : visible;
      bucket.push(orgCounts ? e.org : '', e.role, e.subtitle, plain(e.note));
      e.bullets.forEach((b) => (b.hidden ? hidden : bucket).push(b.label, plain(b.text)));
    });
  });
  return { visible: caseFix(noPlaceholder(visible.join('\n'))).toLowerCase(), hidden: caseFix(noPlaceholder(hidden.join('\n'))).toLowerCase() };
}

/** 从 JD 里找出技术词，再看简历里有没有。返回 { terms, covered, total, requirements }。 */
// 面试会考、但不要求写进简历的基础（八股）：单独列出，不算进覆盖率
const BASIC_TERMS = new Set(['网络', '操作系统', '数据结构与算法', '设计模式', '多线程', 'JVM', '事务', '锁', '系统设计', '浏览器原理', '统计学']);
// 同类技术：JD 要 Kafka、简历写了 RocketMQ——不算写到，但面试能讲“同类、迁移成本低”
const TERM_FAMILIES = [['Kafka', 'RocketMQ', 'RabbitMQ'], ['MySQL', 'PostgreSQL'], ['Dubbo', 'gRPC'], ['Django', 'Flask', 'FastAPI'], ['Vue', 'React'], ['LangChain', 'LangGraph', 'AutoGen', 'LlamaIndex', 'Google ADK', 'CrewAI'], ['Elasticsearch', '向量数据库'],
  ['Webpack', 'Vite'], ['Kotlin', 'Swift', 'Flutter', 'React Native'], ['Tableau', 'Power BI'], ['PyTorch', 'TensorFlow'], ['Hive', 'Spark']];
// 泛称不参与“任选其一”：“LangChain / AutoGen 等至少一种 Agent 框架”里写了 Agent 不等于会 LangChain
const ALT_SKIP = new Set(['Agent', 'LLM', 'AI', 'Prompt', '分布式', '高并发', '高可用']);
// 要点里写了优化前后的数字（QPS 由 12494 提升至 26686、延迟由 79.75ms 降至 35.37ms）：就是做过性能优化
const PERF_RE = /(?:由|从)\s*[\d.]+[^，。；\n]{0,16}?(?:提升|提高|增长|降|缩短|减少|压缩)(?:至|到)\s*[\d.]+|(?:提升|提高|降低|缩短|减少)了?\s*[\d.]+\s*(?:%|倍|个百分点)/;
// 泛称被具体技术覆盖：写了 RocketMQ 就是写了消息队列
const GENERIC_OF = { 消息队列: ['Kafka', 'RocketMQ', 'RabbitMQ'], 缓存: ['Redis'], 微服务: ['Spring Cloud', 'Dubbo', 'gRPC'], 数据库优化: ['MySQL', 'PostgreSQL'] };
// “列几样、会一样就行”只认两种：紧挨着的“X 或 Y / X/Y”，和“至少一门 / 任一 / 其一…”紧挨着的那一串。
// （“实习或项目经验”“本科或以上”里的“或”跟技术词无关，不能把整句的词都当成任选其一）
const ALT_PHRASE_RE = /至少\s*(一|1)\s*(门|种|个|项|样)|任(一|选|意一)|其一|之一|一种或多种|中的一种|any of|one of|at least one|either/i;
const OR_GAP_RE = /^[\s,，]*(或者|或|or|\/|／)\s*$/i;
const LIST_GAP_RE = /^\s*([/／、,，&]|和|及|与|and)?\s*$/i;
const BONUS_RE = /优先(?!级)|加分|更佳|\bplus\b|nice[- ]to[- ]have|bonus|preferred/i;
// 加分项的标题：单独一行，或者标题后面直接跟内容（“加分项：熟悉 LangChain”）
const BONUS_HEAD_RE = /^\s*[#*【\[(（]*\s*(加分项|加分|优先条件|有以下[^：:\n]{0,12}者?优先|以下[^：:\n]{0,12}优先|nice[- ]to[- ]haves?|bonus(?: points)?|preferred(?: qualifications)?|pluses)\s*[】\])）]*\s*[：:]?/i;
const REQ_HEAD_RE = /^\s*[#*【\[]*\s*(任职要求|岗位要求|职位要求|任职资格|岗位职责|工作职责|职位描述|岗位描述|requirements|basic qualifications|minimum qualifications|qualifications|responsibilities)/i;

/** 词条在一句里第一次出现的位置 [start, end)，没有返回 null。 */
function termSpan(text, keys) {
  let best = null;
  keys.forEach((a) => {
    let start = -1;
    let len = 0;
    if (/^[a-z0-9.+#/ \-]+$/.test(a)) {
      const m = termRe(a, 'i').exec(text);
      if (m) { start = m.index + m[1].length; len = m[0].length - m[1].length; }
    } else {
      start = text.indexOf(a);
      len = a.length;
    }
    if (start >= 0 && (!best || start < best[0])) best = [start, start + len];
  });
  return best;
}

/** 一句里“任选其一”的几组词：返回 [[term, …], …]。 */
function altGroups(text, inC) {
  const occ = inC.map((t) => ({ t, span: termSpan(text, t.keys) })).filter((o) => o.span).sort((a, b) => a.span[0] - b.span[0]);
  const parent = occ.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i, j) => { parent[find(i)] = find(j); };
  const gap = (i, j) => text.slice(occ[i].span[1], occ[j].span[0]);
  for (let i = 0; i + 1 < occ.length; i += 1) if (OR_GAP_RE.test(gap(i, i + 1))) join(i, i + 1);
  const ph = ALT_PHRASE_RE.exec(text);
  if (ph) {
    const p = ph.index;
    const after = occ.findIndex((o) => o.span[0] >= p + ph[0].length && o.span[0] - (p + ph[0].length) <= 6);
    let before = -1;
    occ.forEach((o, i) => { if (o.span[1] <= p && p - o.span[1] <= 10) before = i; });
    if (before >= 0) {
      for (let i = before; i > 0 && (LIST_GAP_RE.test(gap(i - 1, i)) || OR_GAP_RE.test(gap(i - 1, i))); i -= 1) join(i - 1, i);
    } else if (after >= 0) {
      for (let i = after; i + 1 < occ.length && (LIST_GAP_RE.test(gap(i, i + 1)) || OR_GAP_RE.test(gap(i, i + 1))); i += 1) join(i, i + 1);
    }
  }
  const groups = new Map();
  occ.forEach((o, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(o.t); });
  return [...groups.values()].filter((g) => g.length > 1);
}

/*
 * matchJd 里“只看 JD”的那一半：认出哪些词条、每个子句 / 每条要求行里有哪些词。同一份 JD 只算一次——
 * 「投过的岗位都在要什么」每次刷新都要把几十份 JD 和简历再对一遍，JD 本身没变，没必要每次重新认词。
 * seq 按原来的加入顺序记：JD 里的词典词 → 正文里按词典认出的 → 词典外的英文名（只记第一次过了 JD 内筛选的那一处；
 * 是不是简历里写过的公司名，要看简历，在 matchJd 里判）。
 */
const JD_PARSE = new Map();
function jdParse(jdText) {
  const raw = str(jdText);
  const cached = JD_PARSE.get(raw);
  if (cached) return cached;
  const jd = caseFix(raw);
  const lower = jd.toLowerCase();
  const seq = [];
  const seen = new Set();
  const add = (key, v) => { if (seen.has(key)) return; seen.add(key); seq.push(Object.assign({ key, keys: termKeys(v.name, v.aliases) }, v)); };
  // 词条的键：小写名，但 ReAct（Agent 范式）和 React（前端框架）小写后撞名——先过一遍 caseFix（ReAct → re_act）再小写，
  // 否则 JD 里两个都写了只剩一个
  const termKey = (name) => caseFix(name).toLowerCase();
  TECH_TERMS.forEach(([name, aliases]) => {
    if (aliases.some((a) => hasTerm(lower, a))) add(termKey(name), { name, aliases });
  });
  // 词典外的英文技术名（如 Flink、ClickHouse）：先去掉词典已识别的写法，避免把 Spring Boot 拆出 Boot
  let rest = jd;
  seq.flatMap((f) => f.aliases).filter((a) => /^[a-z0-9.+#/ \-]+$/.test(a))
    .sort((x, y) => y.length - x.length)
    .forEach((a) => {
      rest = rest.replace(termRe(a, 'ig'), '$1 ');
    });
  const cjkN = (jd.match(/[\u4e00-\u9fa5]/g) || []).length;
  const english = (jd.match(/[A-Za-z]/g) || []).length > cjkN * 2;
  const tokRe = /[A-Za-z][A-Za-z0-9.+#-]{1,24}/g;
  let tm;
  while ((tm = tokRe.exec(rest)) !== null) {
    const tok = tm[0];
    const key = tok.toLowerCase().replace(/[.-]+$/, '').replace(/'s$/, '');
    if (key.length < 2 || ASCII_STOP.has(key) || /^[ptm]\d{1,2}(?:[+-][ptm]?\d{0,2})*$/.test(key)) continue; // P5 / T3 / P5-P7 / P6+ 是职级
    if (seen.has(key)) continue;
    const known = TECH_TERMS.find(([name, aliases]) => termKey(name) === key || aliases.includes(key));
    if (known) { add(termKey(known[0]), { name: known[0], aliases: known[1] }); continue; }
    const clean = tok.replace(/[.-]+$/, '').replace(/'s$/, '');
    if (!/[A-Z]/.test(clean) && !/\d|\+|#|\./.test(clean)) continue; // 纯小写英文多是普通单词（句末的 “shell.” 也是）
    // 句首大写的普通词（“Optimize system…”“Currently pursuing…”）：只有首字母大写、前面是行首 / 列表符 / 句号 / 冒号
    // （只在英文 JD 里这么判断：中文 JD 的列表项“- Flink 实时计算”里，句首的 Flink 就是技术）
    if (english && /^[A-Z][a-z]+$/.test(clean) && /(^|[\n.:;!?•·*\-]|\d[.)、])\s*$/.test(rest.slice(Math.max(0, tm.index - 4), tm.index))) continue;
    add(key, { name: clean, aliases: [key], unknown: true });
  }
  const idsIn = (text) => seq.map((x, k) => (x.keys.some((a) => hasTerm(text, a)) ? k : -1)).filter((k) => k >= 0);
  // 按子句看：“至少一门 / 或” 的一组只要写了一个就算满足；“…优先 / 加分项：”下面的是加分项
  const clauses = [];
  let bonusMode = false;
  // 先按行、再按句（中文句号；英文句号后面跟空格或行尾才算，Node.js 里的点不算），每句句首看是不是加分项 / 要求的标题，
  // 再按逗号、分号拆成小句
  jd.split(/\n/).forEach((rawLine) => {
    rawLine.split(/。|\.(?=\s|$)/).forEach((rawSent) => {
      let sent = rawSent.trim();
      const head = BONUS_HEAD_RE.exec(sent);
      if (head) { bonusMode = true; sent = sent.slice(head[0].length); }
      else if (REQ_HEAD_RE.test(sent)) bonusMode = false;
      sent.split(/[，,；;]/).forEach((c) => { if (c.trim()) clauses.push({ text: c.toLowerCase(), bonus: bonusMode || BONUS_RE.test(c) }); });
    });
  });
  clauses.forEach((c) => { c.ids = idsIn(c.text); });
  const reqs = jd.split(/\n|(?<=[。；;])/).map((l) => l.trim().replace(/^[\d一二三四五六七八九十]+[.、)）]\s*/, ''))
    .filter((l) => l.length >= 6 && /(熟悉|掌握|了解|精通|具备|经验|能力|优先|负责|参与|familiar|proficient|experience|knowledge|understanding|foundation|preferred)/i.test(l))
    .slice(0, 20)
    // 按词条的认法挂，不按子串：“熟悉 JavaScript”这一行不能挂上 Java、“MongoDB”不能挂上 Go
    .map((line) => ({ line, ids: idsIn(line.toLowerCase()) }));
  const out = { seq, english, clauses, reqs };
  if (JD_PARSE.size >= 300) JD_PARSE.clear();
  JD_PARSE.set(raw, out);
  return out;
}

function matchJd(resume, jdText) {
  const P = jdParse(jdText);
  // 公司名不是技术要求：简历里写过的公司（某科技公司）、要投的这家
  // 只认公司 / 学校名（实习、工作、教育这类分区的名称）：项目名“Redis 高可用集群”里的 Redis 是技术，不能排除
  const orgs = caseFix([str(resume.target && resume.target.company), ...resume.sections.filter((x) => /教育|实习|工作|校园|社团|学生/.test(x.title)).flatMap((x) => (x.entries || []).map((e) => e.org))].join(' ')).toLowerCase();
  const found = new Map();
  P.seq.forEach((x, k) => { if (!(x.unknown && termRe(x.key).test(orgs))) found.set(x.key, k); });
  if (found.has('spring boot') || found.has('spring cloud')) found.delete('spring');
  const { english } = P;
  const texts = resumeTexts(resume);
  // 经历正文证据块（非教育经历里的可见条目），用于区分“仅技能栏罗列” vs “正文实际应用” vs “正文带结果/验证”
  const expEvidence = [];
  resume.sections.forEach((s) => {
    if (s.kind !== 'entries' || /教育/.test(s.title)) return;
    const orgCounts = !/实习|工作|校园|社团|学生/.test(s.title);
    s.entries.forEach((e) => {
      if (e.hidden) return;
      const head = caseFix(noPlaceholder([orgCounts ? e.org : '', e.role, e.subtitle].join(' '))).toLowerCase();
      e.bullets.forEach((b) => {
        if (!shownItem(b)) return;
        const rawB = noPlaceholder(`${b.label} ${plain(b.text)}`);
        if (WEAK_CLAIM_RE.test(rawB)) return;
        const lowerB = caseFix(rawB).toLowerCase();
        const strong = resultClauses(b.text).length > 0 || (/上线|交付|落地|压测|生产|开源|合并/.test(rawB) && /\d/.test(rawB));
        expEvidence.push({ text: `${head}\n${lowerB}`, strong });
      });
    });
  });
  const depthOf = (keys) => {
    let best = 'skill_only';
    for (let i = 0; i < expEvidence.length; i += 1) {
      const ev = expEvidence[i];
      if (!keys.some((a) => hasTerm(ev.text, a))) continue;
      if (ev.strong) return 'strong';
      best = 'used';
    }
    return best;
  };
  const terms = [...found.values()].map((k) => {
    const { name, keys, unknown } = P.seq[k];
    const inVisible = keys.some((a) => hasTerm(texts.visible, a));
    const inHidden = !inVisible && keys.some((a) => hasTerm(texts.hidden, a));
    const status = inVisible ? 'covered' : inHidden ? 'hidden' : 'missing';
    const depth = status === 'covered' ? depthOf(keys) : '';
    return { name, status, depth, keys, bonus: false, basic: BASIC_TERMS.has(name), via: '', unknown: !!unknown, at: k };
  });
  const byAt = new Map(terms.map((t) => [t.at, t]));
  const termsAt = (ids) => ids.map((k) => byAt.get(k)).filter(Boolean);
  const perf = terms.find((t) => t.name === '性能优化');
  if (perf && perf.status !== 'covered' && PERF_RE.test(texts.visible)) Object.assign(perf, { status: 'covered', depth: 'strong', via: '要点里有优化前后的数字' });
  // 简历里有没有写某个词典词（不论 JD 提没提）：泛称和同类要用
  const resumeHas = (name) => {
    const entry = TECH_TERMS.find(([n]) => n === name);
    return !!entry && termKeys(entry[0], entry[1]).some((a) => hasTerm(texts.visible, a));
  };
  terms.forEach((t) => {
    if (t.status === 'covered' || !GENERIC_OF[t.name]) return;
    const hit = GENERIC_OF[t.name].find(resumeHas);
    if (hit) {
      const ent = TECH_TERMS.find(([n]) => n === hit);
      Object.assign(t, { status: 'covered', depth: ent ? depthOf(termKeys(ent[0], ent[1])) : 'used', via: hit });
    }
  });
  const seenIn = new Map(terms.map((t) => [t, []]));
  P.clauses.forEach((c) => {
    const inC = termsAt(c.ids);
    inC.forEach((t) => seenIn.get(t).push(c));
    if (inC.length < 2) return;
    altGroups(c.text, inC.filter((t) => !ALT_SKIP.has(t.name))).forEach((g) => {
      const ok = g.find((t) => t.status === 'covered');
      if (ok) g.forEach((t) => { if (t !== ok && t.status !== 'covered') Object.assign(t, { status: 'alt', depth: ok.depth || 'used', via: ok.name }); });
    });
  });
  terms.forEach((t) => {
    const cs = seenIn.get(t);
    t.bonus = cs.length > 0 && cs.every((c) => c.bonus);
    if (t.status !== 'missing') return;
    const fam = TERM_FAMILIES.find((f) => f.includes(t.name));
    const hit = fam && fam.find((n) => n !== t.name && resumeHas(n));
    if (hit) Object.assign(t, { status: 'similar', via: hit });
  });
  const requirements = P.reqs.map((r) => ({ line: r.line, terms: termsAt(r.ids).map((t) => t.name) }));
  terms.forEach((t) => { delete t.keys; delete t.at; });
  // 英文 JD 里词典外的英文词多半是普通词：简历里没有的单独列“没认出来”，不算进覆盖率、不当缺口
  terms.forEach((t) => { t.noise = english && t.unknown && t.status === 'missing'; });
  // 覆盖率只算核心要求：加分项、八股基础另列
  const core = terms.filter((t) => !t.bonus && !t.basic && !t.noise);
  const covered = core.filter((t) => t.status === 'covered' || t.status === 'alt').length;
  // 证据加权印证度：强证据(带结果) 1.0 / 经历应用 0.75 / 仅技能栏 0.25 / 同类 0.2 / 缺失 0
  const evWeight = (t) => {
    if (t.status === 'covered' || t.status === 'alt') return t.depth === 'strong' ? 1 : t.depth === 'used' ? 0.75 : 0.25;
    if (t.status === 'similar') return 0.2;
    return 0;
  };
  const evidenceScore = core.length ? Math.round((core.reduce((s, t) => s + evWeight(t), 0) / core.length) * 100) : 0;
  const skillOnlyCount = core.filter((t) => t.status === 'covered' && t.depth === 'skill_only').length;
  return { terms, covered, total: core.length, requirements, english, evidenceScore, skillOnlyCount };
}

/* ---------- JD 的硬门槛：学历、届别、每周天数、实习时长、语言、证书 ----------
 * 技术词只是筛选的一半；另一半是一眼就筛掉的门槛（“本科及以上”“2027 届”“每周 4 天、实习 6 个月”“CET-6”）。
 * 从 JD 里认出来，和简历（教育经历、页头、技能 / 证书）对一遍：ok 满足 / no 不满足 / ask 简历里看不出（面试或网申会问，先想好怎么答）。
 */
const DEGREE_RANK = [['大专', /大专|专科|高职/], ['本科', /本科|学士|bachelor|\bbs\b|\bba\b/i], ['硕士', /硕士|研究生|master|\bms\b|\bmsc\b/i], ['博士', /博士|phd|ph\.d|doctor/i]];
function degreeOf(text) {
  let best = -1;
  DEGREE_RANK.forEach(([, re], i) => { if (re.test(str(text))) best = Math.max(best, i); });
  return best;
}
/** 简历里的最高学历（教育经历那几段的学校 / 专业 / 备注 + 页头）、毕业年份（最晚那段的结束年）。 */
function resumeEdu(resume) {
  const edu = (resume.sections.filter((s) => s.kind === 'entries' && /教育/.test(s.title)).flatMap((s) => s.entries)).filter((e) => !e.hidden);
  let degree = -1;
  edu.forEach((e) => { degree = Math.max(degree, degreeOf(noPlaceholder(`${e.role} ${e.subtitle} ${plain(e.note)}`))); });
  const idt = noPlaceholder(resume.profile.identity);
  if (degree < 0) degree = degreeOf(idt);
  const ends = edu.map((e) => (/^\d{4}/.test(str(e.end)) ? +str(e.end).slice(0, 4) : 0)).filter(Boolean);
  const grad = ends.length ? Math.max(...ends) : (+(idt.match(/(20\d{2})\s*届/) || [])[1] || 0);
  return { degree, grad, hasEdu: edu.length > 0 };
}
/** “4”“四”“十二”→ 数字（JD 里的每周天数、实习月数）。认不出返回 0。 */
function cnInt(v) {
  const t = str(v).trim();
  if (/^\d+$/.test(t)) return +t;
  const D = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (D[t]) return D[t];
  const m = t.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  return m ? (m[1] ? D[m[1]] : 1) * 10 + (m[2] ? D[m[2]] : 0) : 0;
}
/**
 * avail（可选）：我的到岗条件 { days 每周能来几天, months 能实习几个月, start 最早到岗 YYYY-MM-DD, today }——
 * 填了就能把“每周天数 / 实习时长 / 到岗”从“先想好”直接判成满足或不满足。
 */
function jdConditions(resume, jdText, avail) {
  const jd = str(jdText).replace(/\r/g, '');
  const av = avail && typeof avail === 'object' ? avail : {};
  if (!jd.trim()) return [];
  const out = [];
  const edu = resumeEdu(resume);
  const all = resumeTexts(resume).visible;
  const push = (kind, need, status, why) => out.push({ kind, need, status, why });
  // 学历：“本科及以上 / 硕士优先 / Bachelor's degree or above”
  const dm = jd.match(/(大专|专科|本科|学士|硕士|研究生|博士|bachelor'?s?|master'?s?|ph\.?d)[^，,。；;\n]{0,8}?(?:及以上|以上|或以上|学历|在读|degree|or above|or higher)/i);
  if (dm) {
    const need = degreeOf(dm[1]);
    const pref = /优先|preferred|plus/i.test(jd.slice(dm.index, dm.index + dm[0].length + 6));
    const label = DEGREE_RANK[need] ? DEGREE_RANK[need][0] : dm[1];
    if (edu.degree < 0) push('学历', `${label}${pref ? '（优先）' : '及以上'}`, 'ask', '教育经历里没写学历（本科 / 硕士）：HR 筛简历第一眼看这个，写进专业那一栏');
    else if (edu.degree >= need) push('学历', `${label}${pref ? '（优先）' : '及以上'}`, 'ok', `你是${DEGREE_RANK[edu.degree][0]}`);
    else push('学历', `${label}${pref ? '（优先）' : '及以上'}`, pref ? 'ask' : 'no', pref ? `你是${DEGREE_RANK[edu.degree][0]}，“优先”不是硬门槛：用项目和实习把差距补回来` : `你是${DEGREE_RANK[edu.degree][0]}，JD 写的是硬门槛：投之前想清楚，或找同公司要求更低的岗位`);
  }
  // 届别：“2027 届”“26/27 届”“2026 年毕业”“class of 2027”
  const yrs = new Set();
  for (const m of jd.matchAll(/(20)?(\d{2})\s*(?:[\/、,，和与及或-]\s*(?:20)?(\d{2})\s*)*届/g)) {
    m[0].match(/\d{2,4}/g).forEach((y) => { const v = y.length === 2 ? 2000 + +y : +y; if (v >= 2015 && v <= 2040) yrs.add(v); });
  }
  for (const m of jd.matchAll(/(20\d{2})\s*年?\s*(?:\d{1,2}\s*月\s*(?:[-~至到]\s*20\d{2}\s*年?\s*\d{1,2}\s*月\s*)?)?(?:毕业|应届)/g)) yrs.add(+m[1]);
  for (const m of jd.matchAll(/(?:class of|graduat\w*\s+(?:in|by|between)?)\s*(20\d{2})/gi)) yrs.add(+m[1]);
  if (yrs.size) {
    const list = [...yrs].sort();
    const need = `${list.join(' / ')} 届`;
    if (!edu.grad) push('届别', need, 'ask', '简历里看不出哪年毕业：教育经历写上起止时间，或页头写“2027 届”');
    else if (yrs.has(edu.grad)) push('届别', need, 'ok', `你是 ${edu.grad} 届`);
    else push('届别', need, 'no', `你是 ${edu.grad} 届，不在 JD 写的范围里：投之前确认（有的“XX 届”只是招聘批次，问一下 HR）`);
  }
  // 每周天数、实习时长、到岗：简历上一般不写，面试 / 网申一定问——列出来先想好答法
  //   在「JD 匹配」里填了“我的到岗条件”的，直接判满足 / 不满足
  const days = jd.match(/(?:每周|一周|周)\s*(?:至少|不少于|保证|能)?\s*(?:实习|出勤|到岗|工作)?\s*(\d|[三四五])\s*(?:天|日)(?:\s*(?:及|或)?以上)?/);
  if (days) {
    const need = cnInt(days[1]);
    const mine = Number(av.days) || 0;
    if (!mine) push('每周天数', days[0].replace(/\s+/g, ''), 'ask', '简历上不用写，HR 一定问：想好每周能来几天、哪几天（有课的话怎么排）；在下面填上，就能直接判断');
    else if (mine >= need) push('每周天数', days[0].replace(/\s+/g, ''), 'ok', `你每周能来 ${mine} 天`);
    else push('每周天数', days[0].replace(/\s+/g, ''), 'no', `你每周能来 ${mine} 天，JD 要 ${need} 天：投之前问 HR 能不能商量（说清哪几天能来、其余时间能不能远程）`);
  }
  const dur = jd.match(/(?:至少|不少于|保证|连续)\s*(?:实习|在岗)?\s*(\d+|[一二三四五六七八九十]+)\s*个?\s*月(?:\s*(?:及|或)?以上)?|(?:实习|在岗)(?:时长|时间|期)?\s*(\d+|[三四五六])\s*个?\s*月(?:\s*(?:及|或)?以上)?|(\d+|[三四五六])\s*个?月(?:\s*(?:及|或)?以上)的?实习/);
  if (dur) {
    const need = cnInt(dur[1] || dur[2] || dur[3]);
    const mine = Number(av.months) || 0;
    if (!mine || !need) push('实习时长', dur[0].replace(/\s+/g, ''), 'ask', '想好能实习多久、什么时候开始；和学校安排冲突的话提前说清楚');
    else if (mine >= need) push('实习时长', dur[0].replace(/\s+/g, ''), 'ok', `你能实习 ${mine} 个月`);
    else push('实习时长', dur[0].replace(/\s+/g, ''), 'no', `你能实习 ${mine} 个月，JD 要 ${need} 个月：有的岗位能商量，投之前问清楚，别入职后再说`);
  }
  const onb = jd.match(/(?:尽快|立即|随时|一周内|两周内|\d+\s*月(?:份)?(?:前|内)?)\s*(?:到岗|入职)/);
  if (onb) {
    const start = typeof av.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(av.start) ? av.start : '';
    if (!start) push('到岗', onb[0].replace(/\s+/g, ''), 'ask', '想好最早哪天能到岗');
    else {
      const today = typeof av.today === 'string' && av.today ? av.today : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const wait = Math.round((Date.parse(`${start}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / 86400000);
      const urgent = /尽快|立即|随时|一周内|两周内/.test(onb[0]);
      const when = wait <= 0 ? '随时能到岗' : `最早 ${start} 到岗`;
      if (urgent && wait > 14) push('到岗', onb[0].replace(/\s+/g, ''), 'ask', `你${when}（还有 ${wait} 天），JD 要尽快：投递时主动说清楚，问能不能等`);
      else push('到岗', onb[0].replace(/\s+/g, ''), 'ok', `你${when}`);
    }
  }
  // 语言、证书：简历里写了就算满足
  const LANG = [['英语六级', /cet[\s-]?6|英语六级|六级/i], ['英语四级', /cet[\s-]?4|英语四级|四级/i], ['雅思 / 托福', /雅思|托福|ielts|toefl/i], ['日语', /日语|jlpt|n1|n2/i], ['英语读写', /英语.{0,6}(?:读写|阅读|沟通|口语|听说)|english/i]];
  LANG.forEach(([name, re]) => {
    const m = jd.match(re);
    if (!m) return;
    if (name === '英语读写' && out.some((x) => x.kind === '语言')) return;
    const has = name === '英语四级' ? /cet[\s-]?[46]|英语[四六]级|[四六]级|雅思|托福|ielts|toefl/i.test(all) : name === '英语读写' ? /cet[\s-]?[46]|英语[四六]级|[四六]级|雅思|托福|ielts|toefl|英语|english/i.test(all) : re.test(all);
    push('语言', name, has ? 'ok' : 'ask', has ? '简历里写了' : '简历里没写：真有就写进技能或证书一行（附分数），没有就准备好英文自我介绍、读英文文档的例子');
  });
  const CERT = [['驾照', /驾照|驾驶证/], ['教师资格证', /教师资格/], ['CPA / 会计证书', /cpa|注册会计师|初级会计|中级会计/i], ['法律职业资格', /法律职业资格|法考/], ['PMP', /\bpmp\b/i], ['软考', /软考|软件设计师|系统架构师/]];
  CERT.forEach(([name, re]) => { if (re.test(jd)) push('证书', name, re.test(all) ? 'ok' : 'ask', re.test(all) ? '简历里写了' : '简历里没写：有的话写进证书一行'); });
  // 作品集：设计、产品、前端岗常要
  if (/作品集|portfolio|作品链接|github 主页|个人作品/i.test(jd)) {
    const has = /作品集|portfolio|behance|dribbble|站酷|github\.com|gitee\.com/i.test(`${all}\n${resume.profile.homepage}`);
    push('作品集', 'JD 要看作品', has ? 'ok' : 'ask', has ? '简历里有作品链接' : '页头「主页」填上作品集 / GitHub 链接，投递时一起附上');
  }
  return out;
}

/**
 * 投过的这些岗位都在要什么：把每份 JD 各匹配一遍，按技能词汇总“几个岗位要、简历写没写”，硬门槛汇总“几个岗位问”。
 * jds: [{ name, jd }]（同一份 JD 只算一次）。返回 { n, terms: [{ name, core, bonus, basic, status, via, who }], conds: [{ kind, n, no, ask }] }，
 * terms 按“几个岗位当硬要求”从多到少排：简历里没有、但一半岗位都要的，就是最该补的那一个（真做过就写进去，没做过就是下一步该学的）。
 */
function jdDemand(resume, jds, avail) {
  return textsScope(() => jdDemandRaw(resume, jds, avail));
}
function jdDemandRaw(resume, jds, avail) {
  const seen = new Set();
  const list = (jds || []).filter((x) => {
    const k = str(x && x.jd).replace(/\s+/g, '');
    if (Array.from(k).length < 20 || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const rank = { covered: 4, alt: 4, similar: 2, hidden: 1, missing: 0 };
  const terms = new Map();
  const conds = new Map();
  list.forEach(({ name, jd }) => {
    matchJd(resume, jd).terms.forEach((t) => {
      if (t.noise) return;
      const g = terms.get(t.name) || { name: t.name, core: 0, bonus: 0, basic: !!t.basic, status: 'missing', via: '', who: [] };
      if (t.bonus) g.bonus += 1; else g.core += 1;
      if (!g.who.includes(name)) g.who.push(name);
      if ((rank[t.status] || 0) > (rank[g.status] || 0)) { g.status = t.status === 'alt' ? 'covered' : t.status; g.via = t.status === 'similar' ? t.via : ''; }
      terms.set(t.name, g);
    });
    jdConditions(resume, jd, avail).forEach((c) => {
      const g = conds.get(c.kind) || { kind: c.kind, n: 0, no: 0, ask: 0, needs: [] };
      g.n += 1;
      if (c.status === 'no') g.no += 1;
      if (c.status === 'ask') g.ask += 1;
      if (!g.needs.includes(c.need)) g.needs.push(c.need);
      conds.set(c.kind, g);
    });
  });
  return {
    n: list.length,
    terms: [...terms.values()].sort((a, b) => b.core - a.core || b.bonus - a.bonus || a.name.localeCompare(b.name)),
    conds: [...conds.values()].sort((a, b) => b.n - a.n),
  };
}

/** JD 里简历没直接写到的词（已写到、“至少一门”已满足的不算），按要紧程度排：核心缺的 → 写了同类 → 只在隐藏经历 → 加分项 → 基础题。 */
function jdGaps(m) {
  const rank = (t) => (t.basic ? 4 : t.bonus ? 3 : t.status === 'hidden' ? 2 : t.status === 'similar' ? 1 : 0);
  return m.terms.filter((t) => t.status !== 'covered' && t.status !== 'alt' && !t.noise).sort((a, b) => rank(a) - rank(b));
}
/** 一个缺口的说明：Kafka（写了同类 RocketMQ）、网络（基础题）。 */
function jdGapLabel(t) {
  const why = t.status === 'similar' ? `写了同类 ${t.via}` : t.status === 'hidden' ? '只在隐藏的经历里' : t.basic ? '基础题' : t.bonus ? '加分项' : '';
  return why ? `${t.name}（${why}）` : t.name;
}

/* ---------- 面试追问提示：按要点内容给出常见追问方向 ---------- */
function followUps(text) {
  const t = plain(text);
  const qs = [];
  // 按“这条最像哪类岗位的要点”先给专门的追问，再补通用的三问（数字口径、本人做了什么、为什么这么做）
  const domain = [];
  if (/\d/.test(t)) qs.push('这个数字怎么测的？样本、对照、口径和时间点是什么？');
  if (/(负责|设计|主导|搭建|实现)/.test(t)) qs.push('哪些是你本人做的，哪些是团队或框架已有的？');
  if (/(参与|协作|配合)/.test(t)) qs.push('你在里面具体负责哪一块？换成你一个人会怎么做？');
  if (/(优化|提升|降低|下降|缩短)/.test(t)) qs.push('优化前瓶颈怎么定位的？还有什么备选方案，为什么没选？');
  if (/(修复|问题|故障|bug|异常)/i.test(t)) qs.push('问题是怎么发现和复现的？怎么证明修好了、不会再犯？');
  if (/(缓存|Redis|消息队列|MQ|RocketMQ|Kafka|事务|锁|租约|幂等|一致)/i.test(t)) qs.push('为什么选这个方案？一致性、失败重试和边界情况怎么处理？');
  if (/(Agent|模型|LLM|Prompt|工具|上下文|RAG)/i.test(t)) qs.push('模型出错或不稳定时怎么兜底？效果怎么评测？');
  // 产品 / 运营 / 设计 / 数据类要点：面试官顺着问的是“为什么、怎么判断、效果怎么归因”
  if (/(增长|拉新|留存|转化|GMV|DAU|MAU|曝光|点击率|阅读量|粉丝|涨粉|播放)/i.test(t)) domain.push('这个增长里有多少是你做的、多少是自然增长或大盘带的？怎么归因？');
  if (/(需求|PRD|原型|改版)/i.test(t)) domain.push('这个需求从哪来？怎么判断值得做、优先级怎么排？上线后怎么看效果？');
  if (/(调研|访谈|问卷|可用性测试)/.test(t)) domain.push('调研了多少人、怎么选的样本？结论怎么落到方案上？');
  if (/(活动|策划|社群|文案|选题|账号|内容运营)/.test(t)) domain.push('投入了多少资源（预算、人力）？ROI 怎么算？失败的那次是什么原因？');
  if (/(交互|视觉|UI|UX|设计规范|组件库|作品)/i.test(t)) domain.push('设计决策的依据是什么？有没有被推翻过、怎么说服开发和产品？');
  if (/(看板|报表|指标体系|SQL|A\/B|AB 实验|归因分析|AUC|准确率|召回率)/i.test(t)) domain.push('数据口径是什么？结论有没有反例？给业务带来了什么决策？');
  if (/(带领|带队|协调|跨部门|推动.{0,6}(落地|上线|团队))/.test(t)) domain.push('遇到不配合的人怎么办？哪些是你说了算的，不是你说了算的又怎么推进？');
  return [...new Set([...domain, ...qs])].slice(0, 3);
}
