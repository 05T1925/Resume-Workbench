/* core.js — 数据模型：外部边界校验、富文本标记、脱敏。纯函数，无 DOM 依赖。 */

const SCHEMA = 1;
const FONT_SIZES = [9, 9.5, 10, 10.5, 11];
const DENSITIES = {
  ultra: { label: '极密', hint: '极限压页：超多实习/项目硬塞进一页', lh: 1.16 },
  compact: { label: '紧凑', hint: '经历多，压缩留白', lh: 1.24 },
  standard: { label: '标准', hint: '经典平衡间距', lh: 1.34 },
  relaxed: { label: '舒展', hint: '内容少，增加呼吸感', lh: 1.42 },
};
const ACCENTS = {
  blue: { label: '经典蓝', main: '#2458b8', sub: '#1d448f', soft: '#eef3fc' },
  navy: { label: '深海藏青', main: '#1e3a5f', sub: '#162c49', soft: '#edf2f7' },
  black: { label: '稳重墨黑', main: '#222428', sub: '#383b42', soft: '#f2f3f5' },
  green: { label: '松石墨绿', main: '#1f6f5c', sub: '#185748', soft: '#edf6f3' },
  teal: { label: '青灰瓷蓝', main: '#3c6e78', sub: '#2f5760', soft: '#eef5f7' },
  wine: { label: '沉稳酒红', main: '#8a2a3b', sub: '#712230', soft: '#f9eff1' },
  indigo: { label: '优雅靛青', main: '#3949ab', sub: '#2c3887', soft: '#eef0fa' },
  amber: { label: '暖褐琥珀', main: '#8a5318', sub: '#6f4212', soft: '#faf3eb' },
};
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
/** 由任意 #RRGGBB 计算主色、深一档副标题色与极浅底纹色（全浏览器兼容，不依赖 color-mix）。 */
function resolveAccent(layout) {
  const hex = layout && HEX_COLOR_RE.test(str(layout.accentHex)) ? layout.accentHex.toLowerCase() : '';
  if (!hex) return ACCENTS[layout && layout.accent] || ACCENTS.blue;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const toHex = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0');
  const sub = `#${toHex(r * 0.82)}${toHex(g * 0.82)}${toHex(b * 0.82)}`;
  const soft = `#${toHex(r * 0.1 + 255 * 0.9)}${toHex(g * 0.1 + 255 * 0.9)}${toHex(b * 0.1 + 255 * 0.9)}`;
  return { label: hex.toUpperCase(), main: hex, sub, soft };
}
// 简历视觉皮肤（纯 CSS 装饰，不改变 DOM 结构与内容，切换皮肤 100% 保留所有经历与交互）
const TEMPLATES = {
  asu: { label: '经典单栏', cat: 'tech', hint: '主题色底线 + 浅灰经历色带，技术岗高密度标配' },
  minimal: { label: '极简线条', cat: 'modern', hint: '去背景色带、细底线，清爽利落适合外企与大厂' },
  sidebar: { label: '左侧色条', cat: 'modern', hint: '左缘主题色细线 + 浅底分区标题，层次清晰' },
  academic: { label: '居中学术', cat: 'biz', hint: '分区标题两侧细横线，稳重规整适合算法与科研' },
  pill: { label: '轻盈胶囊', cat: 'modern', hint: '圆角浅底分区标签 + 左侧色边经历，现代柔和' },
  banner: { label: '顶部色带', cat: 'modern', hint: '顶部主题色横幅页头，视觉焦点鲜明' },
  editorial: { label: '期刊衬线', cat: 'biz', hint: '左竖引线 + 精巧细线分隔，排版杂志般精致' },
  dualbar: { label: '双线商务', cat: 'biz', hint: '页头双底线 + 主题色方标，大气稳重适合社招' },
  timeline: { label: '时间轴线', cat: 'tech', hint: '左侧时间轴导引线 + 主题色节点，经历脉络清晰' },
  executive: { label: '高管双栏', cat: 'biz', hint: '沉稳顶框 + 粗细双线，适合社招与技术骨干' },
  compact: { label: '居中极简·极省', cat: 'dense', hint: '页头居中整合成单行联系条 + 去灰底经历行，比经典省约 22% 高度' },
  oneliner: { label: '单行页头·极限', cat: 'dense', hint: '姓名与联系信息压缩进同一行（页头仅约 9mm），多段经历一页装下' },
  atsdense: { label: '大厂密集·无冗余', cat: 'dense', hint: '经典工程师高密单栏：居中无图标整合页头 + 全细线零留白浪费' },
};
// 跨平台零体积系统字体栈（不打包重型字库，保持单文件轻量与文字型 PDF）
const FONTS = {
  default: { label: '经典混排', stack: '"Times New Roman", "SimHei", "黑体", "Microsoft YaHei", sans-serif' },
  sans: { label: '现代无衬线', stack: '"PingFang SC", "Microsoft YaHei", "Hiragino Sans GB", "Segoe UI", system-ui, sans-serif' },
  serif: { label: '优雅衬线', stack: '"Songti SC", "SimSun", "Noto Serif SC", Georgia, "Times New Roman", serif' },
  humanist: { label: '温润人文', stack: '"Kaiti SC", "STKaiti", "KaiTi", "FangSong", "Songti SC", serif' },
};
const HEADER_ALIGNS = {
  left: { label: '靠左对齐' },
  center: { label: '居中对齐' },
};
const HEADER_STYLES = {
  auto: { label: '页头·自动' },
  standard: { label: '页头·标准' },
  compact: { label: '页头·整合' },
  inline: { label: '页头·单行' },
};
function resolveHeaderStyle(layout) {
  const l = layout || {};
  if (l.headerStyle && ['standard', 'compact', 'inline'].includes(l.headerStyle)) return l.headerStyle;
  if (l.template === 'oneliner') return 'inline';
  if (l.template === 'compact' || l.template === 'atsdense') return 'compact';
  return 'standard';
}
const TEXT_COLORS = {
  ink: { label: '纯墨黑', hex: '#151515' },
  charcoal: { label: '暖炭灰', hex: '#282c34' },
  slate: { label: '深石板', hex: '#334155' },
  navy: { label: '藏青墨', hex: '#1e293b' },
};
const TYPO_SPEC = {
  namePt: { label: '姓名字号', unit: 'pt', min: 16, max: 32, step: 0.5, def: 24 },
  secPt: { label: '分区字号', unit: 'pt', min: 12, max: 22, step: 0.5, def: 17 },
  secGap: { label: '分区上距', unit: 'px', min: 4, max: 24, step: 1, def: 10 },
  entryGap: { label: '经历间距', unit: 'px', min: 2, max: 18, step: 1, def: 6 },
  bulletGap: { label: '要点间距', unit: 'px', min: 0, max: 10, step: 0.5, def: 2 },
};
// 24 个原创极简矢量图标（纯几何路径，零外链，支持行内短码 :name: 与自由画布插入）
const INLINE_ICONS = {
  mail: { label: '邮箱', d: 'M3 6h18v12H3zM3 7l9 6 9-6' },
  phone: { label: '电话', d: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2' },
  github: { label: 'GitHub', d: 'M9 19c-4.5 1.4-4.5-2.5-6-3m12 6v-3.5a3.4 3.4 0 0 0-.9-2.6c3.1-.4 6.4-1.5 6.4-7a5.4 5.4 0 0 0-1.5-3.8 5 5 0 0 0-.1-3.7s-1.2-.4-3.9 1.5a13.4 13.4 0 0 0-7 0C5.3 1.6 4.1 2 4.1 2a5 5 0 0 0-.1 3.7 5.4 5.4 0 0 0-1.5 3.8c0 5.4 3.3 6.6 6.4 7a3.4 3.4 0 0 0-.9 2.6V22' },
  edu: { label: '教育', d: 'M2 10l10-5 10 5-10 5-10-5zm4 2.5V17c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5' },
  work: { label: '工作', d: 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' },
  award: { label: '奖项', d: 'M12 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10zm-3.2-.8L7 22l5-3 5 3-1.8-7.8' },
  pin: { label: '位置', d: 'M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' },
  globe: { label: '网站', d: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20' },
  code: { label: '技术', d: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16' },
  link: { label: '链接', d: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5' },
  portfolio: { label: '作品集', d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' },
  star: { label: '星标', d: 'M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z' },
  user: { label: '用户', d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0' },
  arrow: { label: '箭头', d: 'M5 12h14M13 6l6 6-6 6' },
  wechat: { label: '微信', d: 'M9 11a5.5 4.5 0 1 1 5.2-3M6.5 14.5 5 16.5l2.5-.7M15.5 19a4.5 3.8 0 1 0-4.3-2.5M17.8 18.8l1.7.7-.6-1.8' },
  qq: { label: 'QQ', d: 'M12 3c-3.5 0-5.5 2.8-5.5 6.8 0 1.4-1.5 3.3-1.5 4.7 0 .8.6 1.1 1.4.4.4 1.6 1.6 2.8 3.2 3.1-1 .4-1.6 1-1.6 1.5 0 .6 1.4.8 4 .8s4-.2 4-.8c0-.5-.6-1.1-1.6-1.5 1.6-.3 2.8-1.5 3.2-3.1.8.7 1.4.4 1.4-.4 0-1.4-1.5-3.3-1.5-4.7C17.5 5.8 15.5 3 12 3z' },
  telegram: { label: 'Telegram', d: 'M21 4L3 11l6.5 2.5L17 7.5l-5 7.5v5l3.2-3.2L19 19z' },
  linkedin: { label: 'LinkedIn', d: 'M4 4h16v16H4zM8 10v6M8 7.5v.1M12 16v-6m0 2a2 2 0 0 1 4 0v4' },
  douyin: { label: '抖音', d: 'M14 4v11a3.5 3.5 0 1 1-3-3.4M14 4c1 2.2 2.8 3.5 5 3.8' },
  gitee: { label: 'Gitee', d: 'M12 3a9 9 0 1 0 9 9h-8v2.5h5.2A6.5 6.5 0 1 1 12 5.5c2 0 3.7.8 4.8 2.2' },
  bolt: { label: '性能', d: 'M13 2L4 14h7l-1 8 9-12h-7z' },
  chart: { label: '数据', d: 'M4 20h16M7 16v-5M12 16V8M17 16v-8' },
  spark: { label: '亮点', d: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z' },
  layers: { label: '架构', d: 'M12 3l9 4.5-9 4.5-9-4.5zM3 12.5l9 4.5 9-4.5M3 17l9 4.5 9-4.5' },
};
function inlineIconSvg(key, size) {
  const ic = INLINE_ICONS[key];
  if (!ic) return '';
  const s = size || 13;
  return `<svg class="ri" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ic.d}"/></svg>`;
}
const FREE_KINDS = new Set(['text', 'heading', 'expCard', 'dualCol', 'table', 'rect', 'circle', 'triangle', 'line', 'band', 'icon', 'image', 'path']);
const CANVAS_PAPERS = {
  a4v: { label: 'A4 竖版', w: 794, h: 1123 },
  a4h: { label: 'A4 横版', w: 1123, h: 794 },
  custom: { label: '自定义尺寸', w: 794, h: 1123 },
};
function normTypo(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  Object.entries(TYPO_SPEC).forEach(([k, sp]) => {
    const v = Number(raw[k]);
    if (Number.isFinite(v) && v >= sp.min && v <= sp.max) {
      const r = Math.round(v * 2) / 2;
      if (r !== sp.def) out[k] = r;
    }
  });
  return Object.keys(out).length ? out : null;
}
function normFreeItems(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out = [];
  raw.slice(0, 80).forEach((it) => {
    if (!it || typeof it !== 'object' || !FREE_KINDS.has(it.kind)) return;
    const img = it.kind === 'image' ? imageData(it.imgData) : '';
    if (it.kind === 'image' && !img) return;
    const num = (v, min, max, def) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : def);
    const defW = { line: 240, icon: 28, image: 96, triangle: 64, circle: 56, expCard: 520, dualCol: 520, table: 460, band: 710 }[it.kind] || 180;
    const defH = { line: 3, icon: 28, image: 96, triangle: 56, circle: 56, expCard: 96, dualCol: 88, table: 108, band: 16 }[it.kind] || 36;
    const obj = {
      id: safeId(it.id) || uid('fl'),
      kind: it.kind,
      x: num(it.x, 0, 1400, 40),
      y: num(it.y, 0, 2600, 40),
      w: num(it.w, 12, 1300, defW),
      h: num(it.h, 2, 1200, defH),
      text: str(it.text).slice(0, 1200),
      fill: HEX_COLOR_RE.test(str(it.fill)) ? it.fill.toLowerCase() : (it.fill === 'transparent' ? 'transparent' : ''),
      stroke: HEX_COLOR_RE.test(str(it.stroke)) ? it.stroke.toLowerCase() : '',
      color: HEX_COLOR_RE.test(str(it.color)) ? it.color.toLowerCase() : '',
      fontSize: num(it.fontSize, 8, 48, it.kind === 'heading' ? 18 : 12),
      opacity: Number.isFinite(Number(it.opacity)) ? Math.max(0.1, Math.min(1, Math.round(Number(it.opacity) * 100) / 100)) : 1,
      radius: num(it.radius, 0, 100, it.kind === 'circle' ? 99 : 4),
      icon: INLINE_ICONS[it.icon] ? it.icon : 'star',
      ...(img ? { imgData: img } : {}),
      ...(it.locked === true ? { locked: true } : {}),
      ...(it.hidden === true ? { hidden: true } : {}),
      ...(it.behind === true ? { behind: true } : {}),
      ...(it.dashed === true ? { dashed: true } : {}),
      ...(it.bold === true ? { bold: true } : {}),
      ...(it.italic === true ? { italic: true } : {}),
      ...(it.underline === true ? { underline: true } : {}),
      ...(['center', 'right'].includes(it.align) ? { align: it.align } : {}),
      ...(it.flipX === true ? { flipX: true } : {}),
      ...(it.flipY === true ? { flipY: true } : {}),
      ...(Number.isFinite(Number(it.rotate)) && Math.round(Number(it.rotate)) !== 0 ? { rotate: Math.max(-180, Math.min(180, Math.round(Number(it.rotate)))) } : {}),
      ...(Number.isFinite(Number(it.strokeWidth)) && Number(it.strokeWidth) > 0 && it.kind !== 'path' ? { strokeWidth: Math.max(1, Math.min(10, Math.round(Number(it.strokeWidth)))) } : {}),
      ...(it.kind === 'expCard' || it.kind === 'dualCol' ? { subtext: str(it.subtext).slice(0, 600), col2: str(it.col2).slice(0, 800) } : {}),
      ...(it.kind === 'table' ? {
        rows: num(it.rows, 1, 12, 3),
        cols: num(it.cols, 1, 8, 2),
        cells: Array.isArray(it.cells) ? it.cells.slice(0, 96).map((c) => str(c).slice(0, 200)) : [],
      } : {}),
      ...(it.kind === 'path' ? {
        points: Array.isArray(it.points) ? it.points.slice(0, 400).filter((p) => Array.isArray(p) && p.length === 2).map(([px, py]) => [num(px, 0, 1300, 0), num(py, 0, 1200, 0)]) : [],
        strokeWidth: num(it.strokeWidth, 1, 14, 2),
      } : {}),
      groupId: safeId(it.groupId) || '',
    };
    if (it.kind === 'path' && obj.points.length < 2) return;
    out.push(obj);
  });
  return out.length ? out : null;
}

const BLOCK_LOC_RE = /^[a-z0-9_.]{3,80}$/;
/** 原稿内容块的非破坏性位置偏移与样式微调（按 data-loc 索引，不影响表单/Markdown 结构与 ATS 文本顺序）。 */
function normBlockTweaks(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  Object.entries(raw).slice(0, 120).forEach(([loc, v]) => {
    if (!BLOCK_LOC_RE.test(loc) || !v || typeof v !== 'object') return;
    const item = {};
    const num = (val, lo, hi, dec = 0) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return null;
      const cl = Math.max(lo, Math.min(hi, dec ? Math.round(n * 10) / 10 : Math.round(n)));
      return cl;
    };
    const dx = num(v.dx, -400, 400); if (dx) item.dx = dx;
    const dy = num(v.dy, -600, 600); if (dy) item.dy = dy;
    const w = num(v.w, 80, 1100); if (w) item.w = w;
    const fs = num(v.fontSize, 8, 40, 1); if (fs) item.fontSize = fs;
    const pad = num(v.pad, 1, 24); if (pad) item.pad = pad;
    if (HEX_COLOR_RE.test(str(v.color))) item.color = v.color.toLowerCase();
    if (HEX_COLOR_RE.test(str(v.bg))) item.bg = v.bg.toLowerCase();
    if (HEX_COLOR_RE.test(str(v.borderColor))) item.borderColor = v.borderColor.toLowerCase();
    const bw = num(v.borderW, 1, 6); if (bw) item.borderW = bw;
    const rad = num(v.radius, 1, 32); if (rad) item.radius = rad;
    if (Object.keys(item).length) out[loc] = item;
  });
  return Object.keys(out).length ? out : null;
}
// 求职阶段：影响体检提示侧重与 AI 审阅上下文
const STAGES = {
  '': { label: '通用（不限阶段）', hint: '按通用高标准检查结构、表达与成果证据' },
  first_intern: { label: '首次实习', hint: '允许以课程项目 / 个人项目证明动手能力，重点看实现与验证过程' },
  daily_intern: { label: '日常实习', hint: '突出具体任务落地、个人实现动作和可验证结果' },
  summer_intern: { label: '暑期实习', hint: '突出独立交付范围、技术取舍与工程深度' },
  campus: { label: '应届校招', hint: '重点看从问题定位到上线交付的闭环与个人边界' },
  experienced: { label: '社招 / 有工作经验', hint: '重点看业务规模、关键架构决策、约束权衡与线上收益' },
  switch: { label: '转行 / 跨专业', hint: '重点看可迁移能力与目标岗位对口项目的真实产出' },
};
// AI 审阅语气：只改表达风格，不改变事实与证据底线
const REVIEW_TONES = {
  classic: { label: '经典面试官', hint: '客观平衡：先指出有依据的动作，再点出最影响通过率的保留意见' },
  gentle: { label: '温和鼓励', hint: '像有耐心的求职导师：先肯定亮点，再用易懂的话给下一步改进建议' },
  sharp: { label: '犀利挑刺', hint: '直指包装与实际动作的落差，挑战最强主张与证据边界（对事不对人）' },
};
const BUILTIN_LOGOS = {};

/**
 * 安全校验并隔离用户自定义 CSS：
 * 禁止 @ 规则、url()、image-set()、expression()、反斜杠转义与 </style 标签，
 * 只接受普通 "选择器 { 属性: 值 }" 规则，并将每个选择器自动限定在 .sheet 内部。
 * 纯字符串解析，无 DOM 依赖，Node/浏览器行为一致。
 */
function sanitizeCustomCss(raw) {
  const src = str(raw).trim();
  if (!src) return { css: '', error: '' };
  if (src.length > 16000) return { css: '', error: '自定义 CSS 不能超过 16000 字' };
  if (/\\|@|url\s*\(|image-set\s*\(|expression\s*\(|javascript\s*:|<\/style/i.test(src)) {
    return { css: '', error: '只支持普通 CSS 规则，不允许 @ 规则、url() 外部资源、转义字符或脚本' };
  }
  const clean = src.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!clean) return { css: '', error: '' };
  const rules = [];
  let i = 0;
  while (i < clean.length) {
    while (i < clean.length && /\s/.test(clean[i])) i += 1;
    if (i >= clean.length) break;
    const open = clean.indexOf('{', i);
    if (open < 0) return { css: '', error: 'CSS 语法不完整：缺少左大括号 {' };
    const close = clean.indexOf('}', open + 1);
    if (close < 0) return { css: '', error: 'CSS 语法不完整：缺少右大括号 }' };
    const sel = clean.slice(i, open).trim();
    const body = clean.slice(open + 1, close).trim();
    if (!sel || sel.includes('{') || sel.includes('}')) return { css: '', error: `无效的选择器：「${sel.slice(0, 30)}」` };
    if (body.includes('{')) return { css: '', error: '不支持嵌套规则，请使用平铺选择器' };
    const decls = body.split(';').map((d) => d.trim()).filter(Boolean).filter((d) => {
      const colon = d.indexOf(':');
      if (colon <= 0) return false;
      const prop = d.slice(0, colon).trim().toLowerCase();
      const val = d.slice(colon + 1).trim();
      return /^[a-z0-9-]+$/.test(prop) && !!val && !/^(behavior|-moz-binding)$/.test(prop);
    });
    if (!decls.length) return { css: '', error: `选择器「${sel.slice(0, 30)}」里没有有效的样式属性` };
    const scopedSel = sel.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
      if (s === '.sheet' || s === 'main.sheet') return '.sheet';
      if (/^\.sheet[\s.:[\]>+~]/.test(s)) return s;
      return `.sheet :is(${s})`;
    }).join(', ');
    rules.push(`${scopedSel} { ${decls.join('; ')}; }`);
    i = close + 1;
  }
  if (!rules.length) return { css: '', error: '没有识别到有效的 CSS 规则' };
  return { css: rules.join('\n'), error: '' };
}
// 证件照：宽度 16–36mm（高按 25:32 的证件照比例），往下挪 0–40mm；正文默认绕开照片排，照片旁边不留空
const PHOTO = { minW: 16, maxW: 36, defW: 25, maxY: 40, ratio: 32 / 25 };
// 页边距（mm）：上、下、左右。默认是 ASu 的 7 / 8 / 10。上边距调小整页内容一起往上移；左右调小每行多放几个字。
// 下限 4 / 6mm：再小家用打印机会裁掉边上的字（存 PDF 不受影响）
const MARGIN = { t: { min: 4, max: 25, def: 7 }, b: { min: 4, max: 25, def: 8 }, x: { min: 6, max: 25, def: 10 } };
const MARGIN_KEYS = { marginT: MARGIN.t, marginB: MARGIN.b, marginX: MARGIN.x };
const clampHalf = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v * 2) / 2));
const IMAGE_DATA_URL = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

const str = (v) => (typeof v === 'string' ? v : '');
const clone = (v) => JSON.parse(JSON.stringify(v));
const uid = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const imageData = (v) => (typeof v === 'string' && IMAGE_DATA_URL.test(v) ? v : '');

/**
 * 外部数据（备份、导入的 JSON）里的 id 会被拼进界面的属性和选择器：只认字母数字和 _ -。
 * 不合格的不丢掉、也不随机重生成——按原值算一个固定的 x-…：同一个原值总得到同一个结果，
 * 投递记的 docId、问题挂的 bulletId、快照 snapId 走同一个函数，互相引用不会断。空值返回 ''（调用方自己 uid()）。
 */
function safeId(v) {
  if (typeof v !== 'string' || !v) return '';
  if (/^[\w-]{1,80}$/.test(v)) return v;
  let h = 0x811c9dc5;
  for (let i = 0; i < v.length; i += 1) { h ^= v.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `x-${v.length.toString(36)}${h.toString(36)}`;
}

function normItem(raw, prefix) {
  if (!raw || typeof raw !== 'object') return null;
  const it = { id: safeId(raw.id) || uid(prefix), label: str(raw.label), text: str(raw.text), memo: str(raw.memo) };
  // 只在这一份里不印的要点 / 行（内容和备注都留着）；没隐藏就不带这个字段，旧数据、快照对比不受影响
  if (raw.hidden === true) it.hidden = true;
  return it;
}
/** 这一条要不要印出来：有内容、而且没在这一份里隐藏。预览、打印、导出、AI 提示词、体检都按它。 */
const shownItem = (it) => !!(it && (it.label || it.text) && !it.hidden);

function normEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const logoData = imageData(raw.logoData);
  let logo = '';
  if (raw.logo === 'custom' && logoData) logo = 'custom';
  else if (BUILTIN_LOGOS[raw.logo]) logo = raw.logo;
  return {
    id: safeId(raw.id) || uid('entry'),
    org: str(raw.org), role: str(raw.role), start: str(raw.start), end: str(raw.end),
    logo, logoData: logo === 'custom' ? logoData : '',
    subtitle: str(raw.subtitle), note: str(raw.note), memo: str(raw.memo),
    bullets: (Array.isArray(raw.bullets) ? raw.bullets : []).map((b) => normItem(b, 'b')).filter(Boolean),
    hidden: raw.hidden === true,
  };
}

function normSection(raw) {
  if (!raw || typeof raw !== 'object' || (raw.kind !== 'entries' && raw.kind !== 'lines')) return null;
  const s = { id: safeId(raw.id) || uid('section'), title: str(raw.title) || '未命名分区', kind: raw.kind };
  if (raw.kind === 'entries') s.entries = (Array.isArray(raw.entries) ? raw.entries : []).map(normEntry).filter(Boolean);
  else s.lines = (Array.isArray(raw.lines) ? raw.lines : []).map((l) => normItem(l, 'line')).filter(Boolean);
  return s;
}

/**
 * 外部数据（本机存储、JSON 文件、小程序备份）进入工作台的唯一入口。
 * 结构不对就拒绝并说明原因，不猜测修复；未知字段丢弃。
 */
function normalize(raw) {
  if (!raw || typeof raw !== 'object') return { value: null, reason: '内容不是 JSON 对象' };
  if (raw.schema !== SCHEMA) return { value: null, reason: `schema 必须是 ${SCHEMA}` };
  if (!raw.profile || typeof raw.profile !== 'object') return { value: null, reason: '缺少 profile' };
  if (!Array.isArray(raw.sections)) return { value: null, reason: '缺少 sections' };
  const sections = raw.sections.map(normSection);
  if (sections.some((s) => !s)) return { value: null, reason: 'sections 里有无法识别的分区' };
  const p = raw.profile;
  const l = raw.layout && typeof raw.layout === 'object' ? raw.layout : {};
  const t = raw.target && typeof raw.target === 'object' ? raw.target : {};
  const pr = raw.prep && typeof raw.prep === 'object' ? raw.prep : {};
  const density = DENSITIES[l.density] ? l.density : (l.tight === false ? 'standard' : 'compact');
  // 小程序和 v1 用图片路径表示默认照片；工作台统一为 'default'
  const photo = str(p.photo);
  return {
    value: {
      schema: SCHEMA,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
      layout: {
        fontSize: FONT_SIZES.includes(l.fontSize) ? l.fontSize : 10,
        density,
        accent: ACCENTS[l.accent] ? l.accent : 'blue',
        ...(HEX_COLOR_RE.test(str(l.accentHex)) ? { accentHex: l.accentHex.toLowerCase() } : {}),
        ...(TEMPLATES[l.template] && l.template !== 'asu' ? { template: l.template } : {}),
        ...(FONTS[l.font] && l.font !== 'default' ? { font: l.font } : {}),
        ...(HEADER_ALIGNS[l.headerAlign] && l.headerAlign !== 'left' ? { headerAlign: l.headerAlign } : {}),
        ...(l.headerStyle && ['standard', 'compact', 'inline'].includes(l.headerStyle) ? { headerStyle: l.headerStyle } : {}),
        ...(l.justify === true ? { justify: true } : {}),
        ...(Number.isFinite(l.lineHeight) && l.lineHeight >= 1.15 && l.lineHeight <= 1.75 ? { lineHeight: Math.round(l.lineHeight * 100) / 100 } : {}),
        ...(HEX_COLOR_RE.test(str(l.textColor)) && l.textColor.toLowerCase() !== '#151515' ? { textColor: l.textColor.toLowerCase() } : {}),
        ...(l.paperMode === 'long' ? { paperMode: 'long' } : {}),
        ...(l.lang === 'en' ? { lang: 'en' } : {}),
        ...(CANVAS_PAPERS[l.canvasPaper] && l.canvasPaper !== 'a4v' ? { canvasPaper: l.canvasPaper } : {}),
        ...(Number.isFinite(Number(l.canvasW)) && Number(l.canvasW) >= 480 && Number(l.canvasW) <= 1400 && Math.round(Number(l.canvasW)) !== 794 ? { canvasW: Math.round(Number(l.canvasW)) } : {}),
        ...(Number.isFinite(Number(l.canvasH)) && Number(l.canvasH) >= 480 && Number(l.canvasH) <= 2200 && Math.round(Number(l.canvasH)) !== 1123 ? { canvasH: Math.round(Number(l.canvasH)) } : {}),
        ...(HEX_COLOR_RE.test(str(l.paperBg)) && l.paperBg.toLowerCase() !== '#ffffff' ? { paperBg: l.paperBg.toLowerCase() } : {}),
        ...(normTypo(l.typo) ? { typo: normTypo(l.typo) } : {}),
        ...(normFreeItems(l.freeItems) ? { freeItems: normFreeItems(l.freeItems) } : {}),
        ...(normBlockTweaks(l.blockTweaks) ? { blockTweaks: normBlockTweaks(l.blockTweaks) } : {}),
        ...(str(l.customCss).trim() && !sanitizeCustomCss(l.customCss).error ? { customCss: str(l.customCss).trim() } : {}),
        photoW: Number.isFinite(l.photoW) ? clampHalf(l.photoW, PHOTO.minW, PHOTO.maxW) : PHOTO.defW,
        photoY: Number.isFinite(l.photoY) ? clampHalf(l.photoY, 0, PHOTO.maxY) : 0,
        photoWrap: typeof l.photoWrap === 'boolean' ? l.photoWrap : true,
        marginT: Number.isFinite(l.marginT) ? clampHalf(l.marginT, MARGIN.t.min, MARGIN.t.max) : MARGIN.t.def,
        marginB: Number.isFinite(l.marginB) ? clampHalf(l.marginB, MARGIN.b.min, MARGIN.b.max) : MARGIN.b.def,
        marginX: Number.isFinite(l.marginX) ? clampHalf(l.marginX, MARGIN.x.min, MARGIN.x.max) : MARGIN.x.def,
      },
      profile: {
        name: str(p.name), phone: str(p.phone), email: str(p.email), city: str(p.city), homepage: str(p.homepage),
        identity: str(p.identity), focus: str(p.focus),
        photo: !photo ? '' : (imageData(photo) || 'default'),
      },
      target: {
        company: str(t.company), role: str(t.role), jd: str(t.jd), fileName: str(t.fileName),
        ...(STAGES[t.stage] && t.stage ? { stage: t.stage } : {}),
        ...(REVIEW_TONES[t.tone] && t.tone !== 'classic' ? { tone: t.tone } : {}),
      },
      // 面试准备：自我介绍、行为面故事（只给自己看，不打印）
      prep: { intro1: str(pr.intro1), intro3: str(pr.intro3), stories: normStories(pr.stories) },
      sections,
    },
    reason: '',
  };
}

/* ---------- 行为面：HR 面、主管面最常问的 8 题 ---------- */
// [key, 短名, 完整问法]。key 写进数据，不要改；短名和问法可以调整。
const BEHAVIOR_QS = [
  ['challenge', '最难的问题', '讲一个你遇到过最难的问题（技术、业务或协作上的），或最有挑战的一段经历'],
  ['failure', '一次失败', '讲一次失败或犯错的经历：怎么发现的、怎么补救、学到了什么'],
  ['conflict', '意见不一致', '和同事、导师或上级意见不一致时，你是怎么处理的'],
  ['learn', '快速上手', '讲一次在很短时间内学会一项新技能（技术、工具或业务知识）、并真正用上的经历'],
  ['initiative', '主动推动', '讲一件不在你分内、但你主动推动成的事'],
  ['pressure', '时间紧', '时间很紧、好几件事同时压过来时，你怎么排优先级'],
  ['why', '为什么是这个方向', '为什么选这个方向？为什么投我们公司、这个岗位'],
  ['weakness', '自己的短板', '你觉得自己最大的不足是什么，现在在怎么改'],
];

function normStories(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  BEHAVIOR_QS.forEach(([key]) => {
    const v = src[key] && typeof src[key] === 'object' ? src[key] : {};
    // org：选经历时记下名称。故事库是所有简历共用的，那段经历可能只在另一份简历里
    out[key] = { entryId: str(v.entryId), org: str(v.org), text: str(v.text) };
  });
  return out;
}

/* ---------- 富文本标记：**加粗**、==高亮==、`代码`、:图标:、裸链接 ---------- */
// 链接到空白或中文标点为止：后面紧跟的（开源）「」“”：也不算网址的一部分（否则点进去是错的地址）
// 也停在汉字、反引号、星号、等号、【】、破折号、省略号、竖线前：“https://a.dev/x的接口”“`https://…`”“**https://…**”
const URL_BODY = '[^\\s，。；、！？）)\\]（「」『』《》：“”"\'<>`*【】—…｜|\\u4e00-\\u9fa5]+';
const ICON_RE_PART = `:(?:${Object.keys(INLINE_ICONS).join('|')}):`;
const RICH_TOKEN = new RegExp(`(\\*\\*[^*]+\\*\\*|==[^=]+==|\`[^\`]+\`|${ICON_RE_PART}|https?:\\/\\/${URL_BODY})`, 'g');

function parseRich(text) {
  const src = str(text);
  const out = [];
  let last = 0;
  let m;
  RICH_TOKEN.lastIndex = 0;
  while ((m = RICH_TOKEN.exec(src)) !== null) {
    if (m.index > last) out.push({ t: 'text', v: src.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**')) out.push({ t: 'bold', v: tok.slice(2, -2) });
    else if (tok.startsWith('==')) out.push({ t: 'mark', v: tok.slice(2, -2) });
    else if (tok.startsWith('`')) out.push({ t: 'code', v: tok.slice(1, -1) });
    else if (tok.startsWith(':') && tok.endsWith(':') && INLINE_ICONS[tok.slice(1, -1)]) out.push({ t: 'icon', v: '', name: tok.slice(1, -1) });
    else {
      // 句末的英文标点（“见 https://a.dev.”）不是网址的一部分
      const url = tok.replace(/[.,;:!?]+$/, '');
      out.push({ t: 'link', v: url });
      if (url.length < tok.length) out.push({ t: 'text', v: tok.slice(url.length) });
    }
    last = m.index + tok.length;
  }
  if (last < src.length) out.push({ t: 'text', v: src.slice(last) });
  return out;
}

const plain = (text) => parseRich(text).map((s) => s.v).join('');

/**
 * 原文（带 **加粗**、==高亮==、`代码`、:图标: 标记）里，显示出来的最后 n 个字从哪个位置开始：体检说“最后一行只剩这几个字”时，
 * 跳到输入框把它们选中。标记符号不算字；n 比全文还长时返回 0。
 */
function tailStart(text, n) {
  const src = str(text).replace(/\s+$/, '');
  if (!(n > 0)) return src.length;
  const segs = [];
  let last = 0;
  let m;
  RICH_TOKEN.lastIndex = 0;
  while ((m = RICH_TOKEN.exec(src)) !== null) {
    if (m.index > last) segs.push({ at: last, v: src.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**') || tok.startsWith('==')) segs.push({ at: m.index + 2, v: tok.slice(2, -2) });
    else if (tok.startsWith('`')) segs.push({ at: m.index + 1, v: tok.slice(1, -1) });
    else if (tok.startsWith(':') && tok.endsWith(':') && INLINE_ICONS[tok.slice(1, -1)]) { /* 图标不算字 */ }
    else segs.push({ at: m.index, v: tok });
    last = m.index + tok.length;
  }
  if (last < src.length) segs.push({ at: last, v: src.slice(last) });
  // 和预览里量孤行同一口径：空格不算字
  let left = n;
  for (let i = segs.length - 1; i >= 0; i -= 1) {
    const chars = Array.from(segs[i].v);
    for (let k = chars.length - 1; k >= 0; k -= 1) {
      if (/\s/.test(chars[k])) continue;
      left -= 1;
      if (left === 0) return segs[i].at + chars.slice(0, k).join('').length;
    }
  }
  return 0;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function richHtml(text) {
  return parseRich(text).map((s) => {
    if (s.t === 'bold') return `<strong>${esc(s.v)}</strong>`;
    if (s.t === 'mark') return `<mark class="hl">${esc(s.v)}</mark>`;
    if (s.t === 'code') return `<span class="code">${esc(s.v)}</span>`;
    if (s.t === 'icon') return `<span class="ri-wrap" title="${esc(INLINE_ICONS[s.name].label)}">${inlineIconSvg(s.name, 13)}</span>`;
    if (s.t === 'link') return `<a class="link" href="${esc(s.v)}">${esc(s.v)}</a>`;
    return esc(s.v);
  }).join('');
}

const dateText = (e, lang) => {
  const s = str(e.start);
  const en = lang === 'en' ? str(e.end).replace(/^至今$/, 'Present') : str(e.end);
  const sep = lang === 'en' ? ' – ' : ' - ';
  return s && en ? `${s}${sep}${en}` : (s || en || '');
};

/** 整份简历查找并替换文本（不区分大小写，只改字面文本，不破坏字段结构）。返回 { count, paths }。 */
function replaceInResume(resume, query, replacement, onlyPath) {
  const q = str(query);
  if (!q) return { count: 0, paths: [] };
  const rep = str(replacement);
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  let count = 0;
  const paths = [];
  const touch = (path) => {
    if (onlyPath && path !== onlyPath) return;
    const cur = getPath(resume, path);
    if (typeof cur !== 'string' || !cur) return;
    let local = 0;
    const next = cur.replace(re, () => { local += 1; return rep; });
    if (local) {
      setPath(resume, path, next);
      count += local;
      paths.push(path);
    }
  };
  ['profile.name', 'profile.identity', 'profile.focus', 'profile.city'].forEach(touch);
  (resume.sections || []).forEach((s, si) => {
    touch(`sections.${si}.title`);
    if (s.kind === 'lines') {
      s.lines.forEach((_, k) => { touch(`sections.${si}.lines.${k}.label`); touch(`sections.${si}.lines.${k}.text`); touch(`sections.${si}.lines.${k}.memo`); });
      return;
    }
    s.entries.forEach((e, j) => {
      ['org', 'role', 'subtitle', 'note', 'memo'].forEach((f) => touch(`sections.${si}.entries.${j}.${f}`));
      e.bullets.forEach((_, k) => { touch(`sections.${si}.entries.${j}.bullets.${k}.label`); touch(`sections.${si}.entries.${j}.bullets.${k}.text`); touch(`sections.${si}.entries.${j}.bullets.${k}.memo`); });
    });
  });
  return { count, paths };
}

/* ---------- 脱敏：发给别人帮忙看简历时用 ---------- */
function maskPhone(v) {
  const d = str(v).replace(/\D/g, '').replace(/^(?:00)?86(?=1\d{10}$)/, ''); // +86 / 0086 前缀不算号码本身
  if (d.length >= 7) return `${d.slice(0, 3)}****${d.slice(-4)}`;
  return v ? '***' : '';
}
function maskEmail(v) {
  const [user, domain] = str(v).split('@');
  if (!domain) return v ? '***' : '';
  return `${user.slice(0, 1)}***@${domain}`;
}
function maskedResume(r, opts) {
  const c = clone(r);
  const p = c.profile;
  p.name = p.name ? `${Array.from(p.name)[0]}同学` : '';
  p.phone = maskPhone(p.phone);
  p.email = maskEmail(p.email);
  p.homepage = p.homepage ? '（主页已隐藏）' : '';
  p.photo = '';
  // 正文里写的链接也会暴露身份（github.com/用户名、个人博客）：一并隐去。
  // 发给 AI 改写时（keepLinks）不隐去：否则回复贴回来，真实链接会被换成占位文字
  if (opts && opts.keepLinks) return c;
  const hide = (t) => str(t).replace(MASK_LINK_RE, '（链接已隐藏）');
  p.identity = hide(p.identity);
  p.focus = hide(p.focus);
  c.sections.forEach((sec) => {
    (sec.entries || []).forEach((e) => { e.subtitle = hide(e.subtitle); e.note = hide(e.note); e.bullets.forEach((b) => { b.text = hide(b.text); }); });
    (sec.lines || []).forEach((l) => { l.text = hide(l.text); });
  });
  return c;
}
// 带协议或 www 的链接，以及常见的个人主页 / 博客写法（不带 https:// 也认）
const MASK_LINK_RE = new RegExp(`(?:https?:\\/\\/|www\\.)${URL_BODY}|\\b[\\w-]+\\.github\\.io\\b(?:\\/${URL_BODY})?|\\b(?:github|gitee|gitlab)\\.com\\/${URL_BODY}|\\b(?:blog\\.csdn\\.net|juejin\\.cn\\/user|zhihu\\.com\\/people|cnblogs\\.com|segmentfault\\.com\\/u|space\\.bilibili\\.com)\\/${URL_BODY}`, 'gi');

/* ---------- 文档路径：编辑器与预览互相定位 ---------- */
function getPath(root, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), root);
}
function setPath(root, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const parent = keys.reduce((o, k) => o[k], root);
  parent[last] = value;
}

/**
 * 拖动排序的落点：长度 n 的列表里，把第 i 项放到第 slot 项前面（slot 为 null：放到第 last 项后面）。
 * 返回新的下标顺序；放回原处（落点是它自己、或紧挨着的原位置）返回 null。隐藏的项不在落点里，但顺序照样保留。
 */
function reorderTo(n, i, slot, last) {
  if (!(i >= 0 && i < n) || slot === i || (slot === null && last === i)) return null;
  const order = [...Array(n).keys()].filter((k) => k !== i);
  let pos = slot === null ? order.indexOf(last) + 1 : order.indexOf(slot);
  if (slot === null && pos === 0) pos = order.length; // last 不在列表里：放到最后
  if (pos < 0) return null;
  order.splice(pos, 0, i);
  return order.every((k, x) => k === x) ? null : order;
}

function visibleEntries(section) {
  return section.kind === 'entries' ? section.entries.filter((e) => !e.hidden) : [];
}

/**
 * 文件名清理：Windows 不允许 \ / : * ? " < > | 和控制字符，结尾不能是点或空格，CON、NUL 这类是保留名。
 * 浏览器遇到这些字符也会替换，但各家替换规则不同；这里先按同一规则处理，导出的名字可以预期。
 */
function safeFileName(name) {
  let s = str(name).replace(/\s*[\\/:*?"<>|\u0000-\u001f]+\s*/g, '-').replace(/\s+/g, ' ').replace(/-{2,}/g, '-');
  s = s.replace(/^[\s.-]+|[\s.-]+$/g, '');
  s = Array.from(s).slice(0, 80).join('').replace(/[\s.-]+$/g, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = `简历-${s}`;
  return s || '简历';
}

/**
 * 脱敏版的文件名 / 文档标题：不带姓名，也不用自定义的导出文件名（那里面多半写着名字）。
 * PDF 的默认文件名、HTML 的 <title>、打印页眉都会用到它，发到群里时不能把真名带出去。
 */
function maskedFileName(r) {
  const school = (r.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title)) || { entries: [] }).entries[0];
  const role = r.target.role || (r.profile.identity.match(/求职方向[：:]\s*([^·|]+)/) || [])[1] || '';
  return safeFileName(['简历', role.trim().replace(/\s*\/\s*/g, '·'), school ? school.org : '', '脱敏'].filter(Boolean).join('-'));
}

/** 一段文字里的岗位方向词（“后端开发”“AI应用开发”“Agent 开发”“算法工程师”），去掉空格、统一大小写。 */
function roleTerms(text) {
  const out = [];
  const re = /([A-Za-z+#]+\s?|[\u4e00-\u9fa5A-Za-z+#]{1,6}?)(开发|工程师|算法|产品经理|运营|设计师|测试)/g;
  let m;
  while ((m = re.exec(str(text))) !== null) { const k = m[0].replace(/\s+/g, '').toLowerCase(); if (!out.includes(k)) out.push(k); }
  return out;
}
/** 页头写的求职方向（“求职方向：”后面那段；没写这几个字就整行）。 */
function identityDirection(identity) {
  const t = str(identity);
  const m = t.match(/求职(?:方向|意向|岗位)\s*[：:]\s*([^·|｜]+)/);
  return (m ? m[1] : t).trim();
}
/** a 里有、b 里没有的方向词（“后端开发”对“AI应用开发 / Agent 开发”）。b 没写方向时不比。 */
function roleGap(a, b) {
  const want = roleTerms(b);
  if (!want.length) return [];
  return roleTerms(a).filter((t) => !want.some((w) => w === t || w.endsWith(t) || t.endsWith(w)));
}

function exportFileName(r) {
  if (r.target.fileName.trim()) return safeFileName(r.target.fileName);
  const school = (r.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title)) || { entries: [] }).entries[0];
  const role = r.target.role || (r.profile.identity.match(/求职(?:方向|意向|岗位)[：:]\s*([^·|｜]+)/) || [])[1] || '';
  return safeFileName([r.profile.name, role.trim().replace(/\s*\/\s*/g, '·'), school ? school.org : ''].filter(Boolean).join('-'));
}

const FILE_NAME_PRESETS = [
  { key: 'default', label: '姓名-岗位-学校' },
  { key: 'company', label: '公司-姓名-岗位' },
  { key: 'phone', label: '姓名-岗位-电话' },
  { key: 'grad', label: '姓名-届次学历-岗位' },
];
/** 按常见校招/社招命名规范生成安全导出文件名（不含扩展名）。 */
function buildFileNamePreset(r, presetKey) {
  const edu = (r.sections.find((s) => s.kind === 'entries' && /教育/.test(s.title)) || { entries: [] }).entries[0];
  const school = edu ? edu.org.trim() : '';
  const role = (r.target.role || (r.profile.identity.match(/求职(?:方向|意向|岗位)[：:]\s*([^·|｜]+)/) || [])[1] || '').trim().replace(/\s*\/\s*/g, '·');
  const name = str(r.profile.name).trim();
  const company = str(r.target.company).trim();
  const phone = str(r.profile.phone).replace(/[^\d+]/g, '');
  const gradMatch = `${r.profile.identity || ''} ${edu ? edu.role || '' : ''}`.match(/(\d{2,4}\s*届|\d+\s*年(?:工作)?经验|本科|硕士|博士|研究生)/g);
  const grad = gradMatch ? [...new Set(gradMatch.map((s) => s.replace(/\s+/g, '')))].slice(0, 2).join('') : '';
  let parts;
  if (presetKey === 'company') parts = [company, name, role];
  else if (presetKey === 'phone') parts = [name, role, phone];
  else if (presetKey === 'grad') parts = [name, grad || school, role];
  else parts = [name, role, school];
  const joined = parts.filter(Boolean).join('-');
  return safeFileName(joined || name || '简历');
}

/**
 * 新建简历的骨架：不同人群要的分区和顺序不一样（应届技术岗先项目，产品 / 运营先实习和校园经历，
 * 设计先作品，有工作经验的先工作经历、教育放最后）。只给分区和每格该写什么的提示，不填任何内容——
 * 提示写在“【待填：…】”里，体检会一直提醒“还保留着占位文字”，填完才消失。
 */
const RESUME_TEMPLATES = {
  tech: { label: '技术岗（开发 / 测试 / 算法 / 数据）', identity: '【待填：2027 届本科 · 求职方向：后端开发】', sections: [
    ['entries', '教育经历', [{ org: '', role: '【待填：专业 · 本科】', note: '【待填：GPA / 排名、奖学金、主修课程（挑和岗位相关的 3–5 门）】' }]],
    ['entries', '实习经历', [{ org: '【待填：公司名】', role: '【待填：岗位】', bullets: ['【待填：做了什么 → 怎么做的 → 结果（有数字写数字，口径写进备注）】'] }]],
    ['entries', '项目经历', [{ org: '【待填：项目名】', role: '【待填：你的角色】', subtitle: '【待填：技术栈，如 Java · Spring Boot · MySQL · Redis】', bullets: ['【待填：项目解决什么问题，一句话】', '【待填：你负责的难点 → 方案 → 效果】'] }]],
    ['lines', '专业技能', [['语言', '【待填：熟悉 Java，了解 Python】'], ['框架与中间件', '【待填】'], ['工具', '【待填：Git、Linux、Docker】']]],
  ] },
  product: { label: '产品 / 运营 / 市场', identity: '【待填：2027 届本科 · 求职方向：产品经理】', sections: [
    ['entries', '教育经历', [{ org: '', role: '【待填：专业 · 本科】', note: '【待填：GPA / 排名、奖学金、相关课程】' }]],
    ['entries', '实习经历', [{ org: '【待填：公司名】', role: '【待填：岗位】', bullets: ['【待填：负责的业务 / 产品模块是什么】', '【待填：一件具体的事：发现了什么问题 → 做了什么（调研、方案、推动上线）→ 数据结果】'] }]],
    ['entries', '校园经历', [{ org: '【待填：社团 / 学生会 / 比赛】', role: '【待填：角色】', bullets: ['【待填：组织过的活动、规模、你负责的部分、结果】'] }]],
    ['lines', '技能与证书', [['工具', '【待填：Axure / Figma、Excel、SQL】'], ['语言', '【待填：CET-6 520】'], ['其他', '【待填：作品 / 文章 / 账号链接】']]],
  ] },
  design: { label: '设计（UI / 交互 / 视觉）', identity: '【待填：2027 届本科 · 求职方向：UI 设计师】', sections: [
    ['entries', '教育经历', [{ org: '', role: '【待填：专业 · 本科】', note: '【待填：获奖、相关课程】' }]],
    ['entries', '作品', [{ org: '【待填：作品名】', role: '【待填：类型，如 App 改版 / 品牌视觉】', subtitle: '【待填：作品集里的页码或链接】', bullets: ['【待填：背景和目标 → 设计思路 → 结果（上线、数据、反馈）】'] }]],
    ['entries', '实习经历', [{ org: '【待填：公司名】', role: '【待填：岗位】', bullets: ['【待填：负责的设计范围、产出、合作方式】'] }]],
    ['lines', '技能', [['软件', '【待填：Figma、Photoshop、Illustrator】'], ['作品集', '【待填：链接，页头「主页」也填上】']]],
  ] },
  work: { label: '有工作经验 / 社招', identity: '【待填：3 年经验 · 求职方向：后端开发】', sections: [
    ['entries', '工作经历', [{ org: '【待填：公司名】', role: '【待填：职位】', bullets: ['【待填：负责的业务和系统规模】', '【待填：最有代表性的一件事：问题 → 方案 → 结果】'] }]],
    ['entries', '项目经历', [{ org: '【待填：项目名】', role: '【待填：你的角色】', bullets: ['【待填：难点 → 方案 → 效果】'] }]],
    ['lines', '专业技能', [['技术栈', '【待填】'], ['方法 / 管理', '【待填：带人、跨团队协作、流程改进】']]],
    ['entries', '教育经历', [{ org: '', role: '【待填：专业 · 学历】' }]],
  ] },
  switch: { label: '转行 / 跨专业', identity: '【待填：求职方向：数据分析（转行）】', sections: [
    ['lines', '求职亮点', [['为什么转', '【待填：一句话，和原专业 / 原工作的联系】'], ['已经具备', '【待填：课程、证书、自学项目】']]],
    ['entries', '项目经历', [{ org: '【待填：和目标岗位相关的项目】', role: '【待填：你的角色】', bullets: ['【待填：用目标岗位的方法做了什么 → 结果】'] }]],
    ['entries', '工作 / 实习经历', [{ org: '【待填：公司名】', role: '【待填：岗位】', bullets: ['【待填：和目标岗位相通的能力：数据、沟通、项目推进…】'] }]],
    ['entries', '教育经历', [{ org: '', role: '【待填：专业 · 学历】', note: '【待填：相关课程、证书】' }]],
    ['lines', '技能', [['工具', '【待填】']]],
  ] },
};
/** 从简历正文提取最多 3 组量化成果，供自由画布「数据亮点条」自动预填真实指标。 */
function extractResumeKpis(resume) {
  const out = [];
  const seen = new Set();
  const push = (label, value) => {
    const k = `${label}|${value}`;
    if (!value || seen.has(k) || out.length >= 3) return;
    seen.add(k);
    out.push({ label: label || `核心指标 ${out.length + 1}`, value });
  };
  ((resume && resume.sections) || []).forEach((s) => {
    if (s.kind !== 'entries') return;
    (s.entries || []).forEach((e) => {
      if (e.hidden) return;
      (e.bullets || []).forEach((b) => {
        if (!shownItem(b) || out.length >= 3) return;
        const lbl = b.label ? b.label.slice(0, 12) : (e.org || '').slice(0, 10);
        const boldNums = [];
        let m;
        const reBold = /\*\*([^*]{2,26})\*\*/g;
        while ((m = reBold.exec(b.text)) !== null) {
          if (/\d/.test(m[1])) boldNums.push(m[1].trim());
        }
        if (boldNums.length) { push(lbl, boldNums[0]); return; }
        const p = plain(b.text);
        const nm = p.match(/(?:[A-Za-z0-9\u4e00-\u9fa5]{0,6}\d[\d.,]*\s*(?:%|倍|ms|s|万|k\+?|次|条|项|人|天)(?:\s*(?:→|至|降至|提升至)\s*\d[\d.,]*\s*(?:%|倍|ms|s|万|k\+?|次|条|项)?)?)/);
        if (nm) push(lbl, nm[0].trim());
      });
    });
  });
  const defs = [
    { label: '核心吞吐 / 规模', value: 'QPS 10k+' },
    { label: '性能 / 耗时优化', value: 'P99 降 60%' },
    { label: '稳定性 / 交付', value: '99.95% 可用' },
  ];
  while (out.length < 3) out.push(defs[out.length]);
  return out;
}

/** 从简历技能栏与项目副标题提取最多 6 个高频技术关键词，供自由画布「技能标签组」一键生成。 */
function extractResumeSkills(resume) {
  const out = [];
  const seen = new Set();
  const add = (tok) => {
    const clean = str(tok).replace(/^[（(【\[]+|[）)】\].,。；;:：]+$/g, '').trim();
    if (!clean || clean.length < 2 || clean.length > 18) return;
    if (/^(熟练|熟悉|了解|掌握|精通|具备|能够|参与|负责|常用|以及|包括)/.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key) || out.length >= 6) return;
    seen.add(key);
    out.push(clean);
  };
  ((resume && resume.sections) || []).forEach((s) => {
    if (s.kind === 'lines') {
      (s.lines || []).forEach((l) => {
        if (!shownItem(l)) return;
        const head = plain(l.text).split(/[：:；;。]/)[0];
        head.split(/[、,，/｜|·]+/).forEach(add);
      });
    } else if (s.kind === 'entries') {
      (s.entries || []).forEach((e) => {
        if (e.hidden || !e.subtitle) return;
        plain(e.subtitle).split(/[·|｜、,，/]+/).forEach(add);
      });
    }
  });
  const defs = ['Java', 'Spring Boot', 'MySQL', 'Redis', 'Python', 'Docker'];
  for (let i = 0; i < defs.length && out.length < 5; i += 1) add(defs[i]);
  return out;
}

/** 自由画布打印安全与遮挡体检：识别超出打印安全边距的元素、以及可能遮挡原稿文字的不透明前景图形。 */
function auditFreeCanvas(layout) {
  const l = layout || {};
  const items = Array.isArray(l.freeItems) ? l.freeItems.filter((x) => !x.hidden) : [];
  const pw = l.canvasPaper === 'a4h' ? 1123 : (l.canvasPaper === 'custom' && l.canvasW ? l.canvasW : 794);
  const ph = l.canvasPaper === 'a4h' ? 794 : (l.canvasPaper === 'custom' && l.canvasH ? l.canvasH : 1123);
  const pg = pageBox(l);
  const pxMm = 96 / 25.4;
  const mx = Math.round(pg.x * pxMm);
  const mt = Math.round(pg.t * pxMm);
  const mb = Math.round(pg.b * pxMm);
  const outOfBounds = [];
  const coveringText = [];
  items.forEach((it) => {
    // 顶部细装饰条（y <= 12 && h <= 12）允许贴顶边缘，不判越界
    const isTopRibbon = it.kind === 'band' && it.y <= 12 && it.h <= 14;
    if (!isTopRibbon && (it.x < mx - 6 || it.y < mt - 6 || it.x + it.w > pw - mx + 6 || (l.paperMode !== 'long' && it.y + it.h > ph - mb + 6))) {
      outOfBounds.push(it.id);
    }
    if (!it.behind && ['rect', 'circle', 'triangle', 'band'].includes(it.kind) && !isTopRibbon && it.fill && it.fill !== 'transparent' && (it.opacity == null || it.opacity >= 0.65) && it.y > 70) {
      coveringText.push(it.id);
    }
  });
  return { outOfBounds, coveringText, bounds: { left: mx, top: mt, right: pw - mx, bottom: ph - mb, pw, ph } };
}

/** 安全清洗单行简历文本中的机械排版瑕疵（保留网址、行内代码与全部数字事实不变）。 */
function polishTextLine(raw) {
  const s = str(raw);
  if (!s.trim()) return s.trim();
  const kept = [];
  const hold = (m) => { const idx = kept.push(m) - 1; return `\uE000${idx}\uE001`; };
  let t = s.replace(/`[^`]+`|https?:\/\/[^\s)）\]】]+/g, hold);
  t = t.replace(/\u00A0/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
  // 全角中文标点两侧多余空格
  t = t.replace(/\s+([，。；：、！？）】》」])/g, '$1').replace(/([，。；：、！？（【《「])\s+/g, '$1');
  // 两个汉字之间的误敲空格（可能连续出现）
  let prev;
  do { prev = t; t = t.replace(/([\u4e00-\u9fa5])[ \t]+([\u4e00-\u9fa5])/g, '$1$2'); } while (t !== prev);
  // ASCII 箭头规范为 →
  t = t.replace(/\s*--?>\s*/g, ' → ');
  t = t.replace(/\uE000(\d+)\uE001/g, (_, i) => kept[Number(i)]);
  return t.trim();
}

/** 一键清洗整份简历的机械排版瑕疵（不改事实、数字与面试备注），返回清洗的字段数。 */
function polishResumeText(r) {
  let count = 0;
  const cleanField = (obj, k, isLabel) => {
    if (!obj || typeof obj[k] !== 'string') return;
    const before = obj[k];
    let after = polishTextLine(before);
    if (isLabel) after = after.replace(/[：:]\s*$/, '').trim();
    if (after !== before) { obj[k] = after; count += 1; }
  };
  cleanField(r.profile, 'identity', false);
  cleanField(r.profile, 'focus', false);
  (r.sections || []).forEach((s) => {
    cleanField(s, 'title', true);
    if (s.kind === 'lines') {
      (s.lines || []).forEach((it) => { cleanField(it, 'label', true); cleanField(it, 'text', false); });
    } else {
      (s.entries || []).forEach((e) => {
        cleanField(e, 'org', false);
        cleanField(e, 'role', false);
        cleanField(e, 'subtitle', false);
        cleanField(e, 'note', false);
        (e.bullets || []).forEach((b) => { cleanField(b, 'label', true); cleanField(b, 'text', false); });
      });
    }
  });
  return count;
}

/**
 * 跨版本基本信息一键同步：把当前简历的通用个人资料（姓名/联系方式/主页/证件照等）同步到简历库里的其余版本，
 * 默认保留各份简历专属的「身份与求职方向」和「技术定位」，避免换号/换照片后漏改某一版。
 */
function syncProfileToDocs(library, sourceDocId, opts) {
  const o = Object.assign({ contact: true, photo: true, identity: false, focus: false }, opts || {});
  const docs = library && Array.isArray(library.docs) ? library.docs : [];
  const srcDoc = docs.find((d) => d && d.id === sourceDocId);
  if (!srcDoc || !srcDoc.resume || !srcDoc.resume.profile) return { updatedDocs: 0, changedFields: 0 };
  const sp = srcDoc.resume.profile;
  const sl = srcDoc.resume.layout || {};
  const keys = [];
  if (o.contact) keys.push('name', 'phone', 'email', 'city', 'homepage');
  if (o.photo) keys.push('photo');
  if (o.identity) keys.push('identity');
  if (o.focus) keys.push('focus');
  let updatedDocs = 0;
  let changedFields = 0;
  const now = Date.now();
  docs.forEach((d) => {
    if (!d || d.id === sourceDocId || !d.resume || !d.resume.profile) return;
    let touched = 0;
    keys.forEach((k) => {
      if (d.resume.profile[k] !== sp[k]) { d.resume.profile[k] = sp[k]; touched += 1; }
    });
    if (o.photo && d.resume.layout) {
      ['photoW', 'photoY', 'photoWrap'].forEach((lk) => {
        if (d.resume.layout[lk] !== sl[lk]) {
          if (sl[lk] === undefined) delete d.resume.layout[lk];
          else d.resume.layout[lk] = sl[lk];
          touched += 1;
        }
      });
    }
    if (touched) {
      d.updatedAt = now;
      d.resume.updatedAt = now;
      updatedDocs += 1;
      changedFields += touched;
    }
  });
  return { updatedDocs, changedFields };
}

const UI_THEMES = {
  pine: {
    label: '松墨纸砚', desc: '暖米纸底 · 深松墨绿',
    accent: '#1f6b5c', darkAccent: '#56c4a6', brand: '#163832', rail: '#16332e', railDark: '#0f1917',
    bg: '#f2f1ec', sidebar: '#f9f8f4', subtle: '#f3f2ec', line: '#e3e2dc', lineStrong: '#cbcbc2',
    darkBg: '#121515', darkSidebar: '#181c1c', darkSurface: '#1f2524', darkSubtle: '#262d2c', darkLine: '#2c3432',
  },
  slate: {
    label: '海盐石板', desc: '冷雾白底 · 经典灰蓝',
    accent: '#2858a8', darkAccent: '#6ea4ff', brand: '#1b355c', rail: '#16243a', railDark: '#0f1623',
    bg: '#eff2f6', sidebar: '#f8f9fb', subtle: '#f1f4f8', line: '#dfe4ec', lineStrong: '#c5cedb',
    darkBg: '#12151b', darkSidebar: '#171b23', darkSurface: '#1e2430', darkSubtle: '#252d3b', darkLine: '#2d3545',
  },
  ink: {
    label: '极简墨白', desc: '纯白纸面 · 零干扰炭黑',
    accent: '#26292e', darkAccent: '#c4cad4', brand: '#181a1d', rail: '#181a1d', railDark: '#0e1012',
    bg: '#f3f3f4', sidebar: '#fafafa', subtle: '#f2f2f3', line: '#e4e4e7', lineStrong: '#ccccd2',
    darkBg: '#121315', darkSidebar: '#18191c', darkSurface: '#202226', darkSubtle: '#282b30', darkLine: '#30333a',
  },
  sand: {
    label: '暖杏陶土', desc: '亚麻暖底 · 陶土暖褐',
    accent: '#9f4e2e', darkAccent: '#e79776', brand: '#592917', rail: '#2c1e1a', railDark: '#191210',
    bg: '#f4efe8', sidebar: '#faf7f2', subtle: '#f3ede4', line: '#e4dbd0', lineStrong: '#cfc2b3',
    darkBg: '#161312', darkSidebar: '#1d1917', darkSurface: '#26201d', darkSubtle: '#302824', darkLine: '#3a302b',
  },
  indigo: {
    label: '靛青夜瓷', desc: '清瓷微蓝 · 现代靛青',
    accent: '#444cb8', darkAccent: '#8e96ff', brand: '#282d73', rail: '#1c2042', railDark: '#111428',
    bg: '#f1f3f9', sidebar: '#f8f9fd', subtle: '#eef1f9', line: '#dfe3f0', lineStrong: '#c5cce0',
    darkBg: '#12131d', darkSidebar: '#171926', darkSurface: '#1f2233', darkSubtle: '#272b40', darkLine: '#30354d',
  },
  sage: {
    label: '雾绿书房', desc: '护眼雾绿 · 柔和青苔',
    accent: '#35704a', darkAccent: '#6fd195', brand: '#20452d', rail: '#1c3324', railDark: '#101c14',
    bg: '#eef3ef', sidebar: '#f7faf7', subtle: '#edf3ee', line: '#dce6de', lineStrong: '#c1d1c4',
    darkBg: '#121714', darkSidebar: '#171e1a', darkSurface: '#1e2722', darkSubtle: '#25312a', darkLine: '#2d3b33',
  },
};

function mixHex(hex, targetHex, ratio) {
  const parse = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const toH = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const a = parse(hex);
  const b = parse(targetHex);
  return `#${toH(a[0] * (1 - ratio) + b[0] * ratio)}${toH(a[1] * (1 - ratio) + b[1] * ratio)}${toH(a[2] * (1 - ratio) + b[2] * ratio)}`;
}

/** 计算当前工作台外观的完整 CSS 变量集合（支持 6 套画风、深浅/跟随系统、深/浅活动栏与自定义主色）。 */
function resolveUiTheme(prefs, resumeLayout, systemDark) {
  const p = prefs || {};
  const mode = ['light', 'dark', 'auto'].includes(p.themeMode) ? p.themeMode : (p.theme === 'dark' ? 'dark' : 'light');
  const isDark = mode === 'dark' || (mode === 'auto' && !!systemDark);
  const key = UI_THEMES[p.uiTheme] ? p.uiTheme : 'pine';
  const base = UI_THEMES[key];
  const railStyle = p.railStyle === 'light' ? 'light' : 'tinted';
  let customHex = '';
  if (p.uiFollowResume && resumeLayout) customHex = resolveAccent(resumeLayout).main;
  else if (HEX_COLOR_RE.test(str(p.uiAccentHex))) customHex = p.uiAccentHex.toLowerCase();
  const accent = isDark
    ? (customHex ? mixHex(customHex, '#ffffff', 0.36) : base.darkAccent)
    : (customHex || base.accent);
  const accentSoft = isDark ? mixHex(accent, base.darkSurface, 0.78) : mixHex(accent, '#ffffff', 0.88);
  const brand = isDark ? '#e8eceb' : (customHex ? mixHex(customHex, '#000000', 0.36) : base.brand);
  const brandHover = isDark ? mixHex(accent, '#000000', 0.16) : mixHex(brand, '#ffffff', 0.14);
  const primaryBg = isDark ? mixHex(customHex || base.accent, '#000000', 0.08) : brand;
  const primaryHover = isDark ? mixHex(primaryBg, '#ffffff', 0.12) : brandHover;
  const tintedRail = isDark ? (customHex ? mixHex(customHex, '#0b0e10', 0.86) : base.railDark) : (customHex ? mixHex(customHex, '#0e1416', 0.72) : base.rail);
  const isLightRail = railStyle === 'light';
  const railBg = isLightRail ? (isDark ? base.darkSidebar : base.sidebar) : tintedRail;
  const railFg = isLightRail ? (isDark ? '#98a4a0' : '#5c6664') : 'rgba(232, 240, 238, .74)';
  const railHoverFg = isLightRail ? (isDark ? '#ffffff' : '#18201e') : '#ffffff';
  const railHoverBg = isLightRail ? (isDark ? 'rgba(255,255,255,.07)' : 'rgba(20,28,32,.06)') : 'rgba(255,255,255,.10)';
  const railActiveBg = isLightRail ? accentSoft : 'rgba(255,255,255,.14)';
  const railActiveFg = isLightRail ? accent : '#ffffff';
  const railInd = isLightRail ? accent : (isDark ? accent : mixHex(accent, '#ffffff', 0.42));
  const railBorder = isLightRail ? (isDark ? base.darkLine : base.line) : 'rgba(255,255,255,.08)';
  const vars = {
    '--blue': accent,
    '--blue-soft': accentSoft,
    '--brand': brand,
    '--brand-hover': brandHover,
    '--primary-bg': primaryBg,
    '--primary-hover': primaryHover,
    '--bg': isDark ? base.darkBg : base.bg,
    '--sidebar': isDark ? base.darkSidebar : base.sidebar,
    '--surface': isDark ? base.darkSurface : '#ffffff',
    '--subtle': isDark ? base.darkSubtle : base.subtle,
    '--line': isDark ? base.darkLine : base.line,
    '--line-strong': isDark ? mixHex(base.darkLine, '#ffffff', 0.14) : base.lineStrong,
    '--selected': accentSoft,
    '--rail-bg': railBg,
    '--rail-fg': railFg,
    '--rail-hover-fg': railHoverFg,
    '--rail-hover-bg': railHoverBg,
    '--rail-active-bg': railActiveBg,
    '--rail-active-fg': railActiveFg,
    '--rail-ind': railInd,
    '--rail-border': railBorder,
    '--rail-sep': isLightRail ? (isDark ? base.darkLine : base.line) : 'rgba(255,255,255,.14)',
  };
  return { key, mode, isDark, railStyle, accent, vars };
}

function entryMatrixKey(e) {
  const org = str(e && e.org).trim().toLowerCase();
  const role = str(e && e.role).trim().toLowerCase();
  return org ? `${org}|${role}` : str(e && e.id);
}

/**
 * 构建「多版本经历矩阵」：按公司/项目名称归并全库唯一经历，展示每一段在各份简历中的状态（shown / hidden / missing）。
 */
function buildVersionMatrix(library) {
  const docs = library && Array.isArray(library.docs) ? library.docs : [];
  const rowMap = new Map();
  const rows = [];
  docs.forEach((d) => {
    const secs = d && d.resume && Array.isArray(d.resume.sections) ? d.resume.sections : [];
    secs.forEach((s, si) => {
      if (!s || s.kind !== 'entries' || !Array.isArray(s.entries)) return;
      s.entries.forEach((e, ei) => {
        if (!e || !(e.org || e.role || (e.bullets && e.bullets.length))) return;
        const key = entryMatrixKey(e);
        if (!key) return;
        let row = rowMap.get(key);
        if (!row) {
          row = {
            key,
            secTitle: s.title || '经历',
            org: e.org || '未命名',
            role: e.role || '',
            bulletsN: Array.isArray(e.bullets) ? e.bullets.length : 0,
            srcDocId: d.id,
            srcSecIdx: si,
            srcEntryIdx: ei,
            byDoc: {},
          };
          rowMap.set(key, row);
          rows.push(row);
        }
        if (!row.byDoc[d.id]) {
          row.byDoc[d.id] = { status: e.hidden ? 'hidden' : 'shown', secIdx: si, entryIdx: ei };
        }
      });
    });
  });
  return {
    docs: docs.map((d) => ({ id: d.id, name: d.name, active: d.id === library.activeId })),
    rows: rows.map((row) => ({
      key: row.key,
      secTitle: row.secTitle,
      org: row.org,
      role: row.role,
      bulletsN: row.bulletsN,
      srcDocId: row.srcDocId,
      srcSecIdx: row.srcSecIdx,
      srcEntryIdx: row.srcEntryIdx,
      cells: docs.map((d) => Object.assign({ docId: d.id }, row.byDoc[d.id] || { status: 'missing', secIdx: -1, entryIdx: -1 })),
    })),
  };
}

/** 在多版本经历矩阵中切换某段经历在指定简历里的显隐，或从源简历完整复制导入（含要点与备注）。 */
function toggleMatrixCell(library, row, targetDocId) {
  const docs = library && Array.isArray(library.docs) ? library.docs : [];
  const doc = docs.find((d) => d && d.id === targetDocId);
  if (!doc || !doc.resume || !row) return { action: 'none' };
  const cell = (row.cells || []).find((c) => c.docId === targetDocId);
  const now = Date.now();
  if (cell && cell.status !== 'missing') {
    const sec = doc.resume.sections[cell.secIdx];
    const entry = sec && sec.entries && sec.entries[cell.entryIdx];
    if (!entry) return { action: 'none' };
    entry.hidden = !entry.hidden;
    doc.updatedAt = now;
    doc.resume.updatedAt = now;
    return { action: entry.hidden ? 'hidden' : 'shown', docName: doc.name };
  }
  const srcDoc = docs.find((d) => d && d.id === row.srcDocId);
  const srcSec = srcDoc && srcDoc.resume && srcDoc.resume.sections[row.srcSecIdx];
  const srcEntry = srcSec && srcSec.entries && srcSec.entries[row.srcEntryIdx];
  if (!srcEntry) return { action: 'none' };
  let dstSec = doc.resume.sections.find((s) => s.kind === 'entries' && s.title === row.secTitle);
  if (!dstSec) dstSec = doc.resume.sections.find((s) => s.kind === 'entries');
  if (!dstSec) {
    dstSec = { id: uid('s'), kind: 'entries', title: row.secTitle || '经历', entries: [] };
    doc.resume.sections.push(dstSec);
  }
  const copy = clone(srcEntry);
  copy.id = uid('e');
  copy.hidden = false;
  copy.bullets = (copy.bullets || []).map((b) => Object.assign({}, b, { id: uid('b') }));
  dstSec.entries.push(copy);
  doc.updatedAt = now;
  doc.resume.updatedAt = now;
  return { action: 'copied', docName: doc.name, secTitle: dstSec.title };
}

/**
 * 一页毫米级达标建议引擎（Smart Fit Planner）：
 * 基于当前真实渲染几何（budget + widows）计算可执行的不删内容/微调/隐藏备选策略及预计省出毫米数。
 */
function planOnePageStrategies(resume, geom) {
  const b = geom && geom.budget;
  if (!resume || !b) return [];
  const l = resume.layout || {};
  const overMm = Number(b.overMm) || 0;
  const hStyle = resolveHeaderStyle(l);
  const pg = pageBox(l);
  const out = [];
  if (hStyle === 'standard' && b.headerMm >= 20) {
    const saveMm = Math.max(8, Math.round((b.headerMm - 15) * 10) / 10);
    out.push({ id: 'header-compact', title: '切换「页头·整合」（居中两行去冗余图标）', saveMm, cost: '不删字、不缩字号', canSolve: overMm > 0 && saveMm >= overMm });
  }
  if (hStyle !== 'inline' && b.headerMm >= 14) {
    const saveMm = Math.max(6, Math.round((b.headerMm - 9) * 10) / 10);
    out.push({ id: 'header-inline', title: '切换「页头·单行」（姓名与联系信息同行）', saveMm, cost: '不删字、顶部极限压缩', canSolve: overMm > 0 && saveMm >= overMm });
  }
  const widows = Array.isArray(geom.widows) ? geom.widows.slice().sort((a, c) => a.chars - c.chars) : [];
  if (widows.length) {
    const topW = widows.slice(0, 3);
    const totalChars = topW.reduce((n, w) => n + (w.chars || 0), 0);
    const saveMm = Math.round(topW.reduce((n, w) => n + (w.mm || 4), 0) * 10) / 10;
    out.push({ id: 'widow-first', loc: topW[0].loc, tail: topW[0].chars, title: `精简 ${topW.length} 条孤行末尾（共删 ${totalChars} 字）`, saveMm, cost: '不改字号、版面最自然', canSolve: overMm > 0 && saveMm >= overMm });
  }
  if (l.density !== 'ultra') {
    const rate = l.density === 'relaxed' ? 0.14 : l.density === 'compact' ? 0.06 : 0.10;
    const saveMm = Math.max(6, Math.round(b.usedMm * rate * 10) / 10);
    out.push({ id: 'density-ultra', title: '开启「极密」行距与段间距档', saveMm, cost: '保留全部文字，整体微紧', canSolve: overMm > 0 && saveMm >= overMm });
  }
  if (pg.t > 5 || pg.b > 5.5 || pg.x > 8) {
    const saveMm = Math.max(4, Math.round((Math.max(0, pg.t - 5) + Math.max(0, pg.b - 5.5) + Math.max(0, pg.x - 8) * 1.4) * 10) / 10);
    out.push({ id: 'tight-margin', title: '收窄页边距至安全下限（上 5 / 下 5.5 / 左右 8 mm）', saveMm, cost: '不改字号，可打印安全', canSolve: overMm > 0 && saveMm >= overMm });
  }
  // 找出当前占高最大的非教育经历
  let tallest = null;
  (b.sections || []).forEach((sb) => {
    const sec = resume.sections && resume.sections[sb.si];
    if (!sec || /教育/.test(sec.title)) return;
    (sb.entries || []).forEach((eb) => {
      const e = sec.entries && sec.entries[eb.ei];
      if (!e || e.hidden) return;
      if (!tallest || eb.mm > tallest.mm) tallest = { si: sb.si, ei: eb.ei, org: e.org || '该段经历', mm: eb.mm };
    });
  });
  if (tallest && tallest.mm >= 12) {
    out.push({ id: 'hide-entry', si: tallest.si, ei: tallest.ei, title: `本版隐藏最占高经历「${tallest.org}」`, saveMm: tallest.mm, cost: '内容与备注仍完整保留', canSolve: overMm > 0 && tallest.mm >= overMm });
  }
  return out;
}

function templateResume(key, profile, layout) {
  const t = RESUME_TEMPLATES[key];
  return normalize({
    schema: 1, layout, profile: Object.assign({}, profile, { identity: t.identity, focus: '' }), target: {},
    sections: t.sections.map(([kind, title, items]) => (kind === 'lines'
      ? { kind, title, lines: items.map(([label, text]) => ({ label, text })) }
      : { kind, title, entries: items.map((e) => ({ org: e.org || '', role: e.role || '', subtitle: e.subtitle || '', note: e.note || '', bullets: (e.bullets || []).map((text) => ({ label: '', text })) })) })),
  }).value;
}
