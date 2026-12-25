/* app.js — 界面：编辑面板、实时预览、助手面板、多份简历、导入导出。依赖 core / render / checks / storage。 */

const $ = (id) => document.getElementById(id);
const editorEl = $('editor');
const iframe = $('preview');
const PREFS_KEY = 'resume-studio.prefs.v2';

const state = {
  library: null,
  fileHandle: null,
  fileDirty: false,
  openEntries: new Set(),
  openMemos: new Set(),
  undo: [],
  redo: [],
  lastHistory: '',
  mask: false,
  tab: 'lint',
  fill: null,
  geom: null,
  openStories: new Set(), // 行为面故事里展开着的题
  nextActs: [],
  previewReady: false,
  focusLoc: '',
  logoTarget: '',
  prefs: {},
  appId: '',
  appNew: false,
  hist: [],
  trash: [],
  pr: null,
  prTimer: 0,
  introTimer: null,
  ai: null,
  importParsed: null,
  view: 'edit', // 单栏模式（窄屏）下正在看哪一块：edit / preview / helper
  viewSet: false, // 用户是否亲手切过；没切过时窄屏默认先看预览
  readonly: false, // 另一个窗口写过数据后置为 true：本窗口不再保存，避免互相覆盖
  readonlyDirty: false, // 停止保存之后这个窗口又改过：右上角写“未保存”，关窗口前拦一下
  wsHandle: null, // “同步全部内容”的文件：所有简历 + 投递记录 + 故事，每次修改自动写进去
  wsDirty: false, // 有还没写进同步文件的修改
  wsSig: '', // 最后一次写进 / 读自同步文件的内容指纹：内容没变就不写
  wsMeta: null, // 最后一次写入后文件的修改时间和大小：写之前对一下，不一样说明别处改过
  wsConflict: null, // 同步文件在别处改过：暂停同步，等用户决定
  wsNeedGrant: false, // 浏览器收回了写权限：等用户点一下“允许写回”
  holdRaw: '', // 本机数据有认不出的部分、又没地方留存原文：这个窗口不写回，备份按钮改为下载原文
  saveFailed: false, // 最近一次写入浏览器存储失败（空间满）：右上角显示“未保存”，关窗口前拦一下
  editorMode: 'form', // 'form' 卡片表单 | 'md' Markdown 快速直编
  manualZoom: null, // null = 自动适应窗口；数值为 0.5–1.8 手动缩放
  annotate: false, // 预览原稿右侧显示体检批注编号
  checkedIssues: new Set(), // 本次打开已核对勾选的体检项
  lastIssues: [], // 最近一次体检结果，供批注与报告导出共用
  lastSavedPack: '', // 最近一次写入 localStorage 的序列化内容，内容未变时短回路跳过重复写
  backupDismissed: false, // 本次会话内关闭了定期备份提醒条
  lintFilter: 'all', // 体检筛选：all | error | warn | info | open
  tplCat: 'all', // 模板画廊分类：all | tech | modern | biz
  zen: false, // 专注模式
  editorCollapsed: false, // 折叠左侧编辑区
  freeSelected: new Set(), // 自由画布选中的元素 id
  freeSnap: true, // 自由画布 8px 网格与智能磁吸
  freeGrid: true, // 自由画布显示辅助网格
  freeSubTab: 'add', // 保留兼容字段
  freeTool: 'select', // 自由画布工具：select | pen | pan
  freeShowHelper: false, // 自由画布下右侧是否切回体检/JD 助手
  freeIconCat: 'all', // 自由画布图标分类筛选：all | contact | dev | badge
  freeIconQuery: '', // 自由画布图标搜索词
  freeOrigLoc: '', // 自由画布选中的原稿块 data-loc
  freeClipboard: [], // 自由画布内复制剪贴板（Ctrl+C / Ctrl+V）
  lastFocusedPath: '', // 最近聚焦的文本框路径（用于图标库快捷插入）
  safeGuide: false, // 预览屏幕显示页边距安全线
  appsFilter: 'all', // 投递筛选：all | active | due | offer | closed
  appsQuery: '', // 投递搜索关键字
  applyCopied: new Set(), // 本次网申已复制字段键
  docsQuery: '', // 我的简历搜索关键字
  entryImportTarget: '', // 从其他简历导入经历的目标路径
};

const activeDoc = () => state.library.docs.find((d) => d.id === state.library.activeId);
const R = () => activeDoc().resume;
const attr = (v) => esc(v == null ? '' : v);
const fmtTime = (ts) => new Date(ts).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function previewOpts(extra) {
  return Object.assign({ assets: ASSETS, mask: state.mask, locatable: true, guide: true, css: ASU_CSS }, extra || {});
}

/* =================== 编辑面板 =================== */
/** 基本信息里照片的排法：大小、上下位置、正文是否绕开照片。也可以在右边预览里直接拖照片。 */
function photoLayoutHtml(layout) {
  const b = photoBox(layout);
  return `<div class="photo-layout" data-anchor="profile.photo">
    <label class="pl-row">照片大小<input type="range" data-layout="photoW" min="${PHOTO.minW}" max="${PHOTO.maxW}" step="0.5" value="${b.w}"><span class="pl-val" data-layout-val="photoW">${b.w} × ${b.h} mm</span></label>
    <label class="pl-row">上下位置<input type="range" data-layout="photoY" min="0" max="${PHOTO.maxY}" step="0.5" value="${b.y}"><span class="pl-val" data-layout-val="photoY">${b.y ? `往下 ${b.y} mm` : '顶端对齐'}</span></label>
    <div class="pl-row"><label class="chk"><input type="checkbox" data-layout="photoWrap" ${b.wrap ? 'checked' : ''}>正文绕开照片（照片旁边不留空）</label>
      <button class="btn mini" data-act="photo-reset" ${b.w === PHOTO.defW && b.y === 0 && b.wrap ? 'disabled' : ''}>复原</button></div>
    <p class="hint" style="margin:2px 0 0">也可以在右边预览里直接拖：拖照片上下移动，拖左下角的小方块改大小。</p>
  </div>`;
}

function field(label, path, value, opts = {}) {
  const cls = opts.full ? 'f full' : 'f';
  if (opts.textarea) return `<label class="${cls}">${label}<textarea data-path="${path}" rows="1" placeholder="${attr(opts.ph)}">${esc(value)}</textarea></label>`;
  return `<label class="${cls}">${label}<input data-path="${path}" value="${attr(value)}" placeholder="${attr(opts.ph)}"></label>`;
}

function bulletCraftInfo(text) {
  const clean = plain(text || '').replace(/\s+/g, '');
  const len = clean.length;
  if (!len) return { cls: '', label: '0 字', title: '尚未填写正文' };
  const hasMetric = /\d/.test(clean);
  if (len > 90) return { cls: 'warn', label: `偏长 ${len} 字`, title: '单条要点超过 90 字容易占 3 行以上，建议拆条或精简' };
  if (hasMetric) return { cls: 'ok', label: `${len} 字 · 含数据`, title: '字数适中且包含量化数字' };
  return { cls: '', label: `${len} 字`, title: '建议尽可能补充可核验的数字结果（口径写进备注）' };
}

function itemsHtml(list, basePath, kind) {
  return list.map((it, i) => {
    const memoOpen = state.openMemos.has(it.id);
    const craft = kind === 'entries' ? bulletCraftInfo(it.text) : null;
    return `<div class="item${it.hidden ? ' is-hidden' : ''}">
      <span class="item-no" title="${it.hidden ? '这一条在本版隐藏：不打印，内容留着' : ''}">${it.hidden ? '隐' : i + 1}</span>
      <input data-path="${basePath}.${i}.label" value="${attr(it.label)}" placeholder="${kind === 'lines' ? '类别，如：后端' : '小标题，如：可靠异步任务'}">
      <span></span>
      <textarea data-path="${basePath}.${i}.text" rows="2" placeholder="${kind === 'lines' ? '具体技术和熟练程度，如：Java、Spring Boot、MySQL（熟练）；**加粗**重点' : '写动作、机制和结果；**加粗**、`代码`'}">${esc(it.text)}</textarea>
      ${memoOpen ? `<span></span><textarea class="memo" data-path="${basePath}.${i}.memo" rows="${Math.min(10, Math.max(2, it.memo.split('\n').length + 1))}" placeholder="面试备注（不会打印）：证据出处、数字口径、可能被追问的点">${esc(it.memo)}</textarea>` : ''}
      <div class="item-actions">
        <span class="fmt-bar" role="group" aria-label="快捷格式">
          <button type="button" data-fmt="bold" data-target="${basePath}.${i}.text" title="加粗选中文字（**…**，Ctrl+B）"><b>B</b></button>
          <button type="button" data-fmt="mark" data-target="${basePath}.${i}.text" title="主题色高亮成果（==…==，Ctrl+Shift+H）">==</button>
          <button type="button" data-fmt="code" data-target="${basePath}.${i}.text" title="代码样式（\`…\`，Ctrl+E）">&lt;/&gt;</button>
          <button type="button" data-fmt="arrow" data-target="${basePath}.${i}.text" title="插入规范箭头 →">→</button>
          <button type="button" data-fmt="dot" data-target="${basePath}.${i}.text" title="插入中点 ·">·</button>
          ${kind === 'entries' ? `<button type="button" data-fmt="star" data-target="${basePath}.${i}.text" title="STAR 强动词与高密度成果句式速插（不编造数据）">句式</button>` : ''}
        </span>
        <button class="btn mini" data-act="move" data-path="${basePath}" data-index="${i}" data-delta="-1" ${i === 0 ? 'disabled' : ''}>上移</button>
        <button class="btn mini" data-act="move" data-path="${basePath}" data-index="${i}" data-delta="1" ${i === list.length - 1 ? 'disabled' : ''}>下移</button>
        <button class="btn mini ${it.memo ? 'memo-on' : ''}" data-act="toggle-memo" data-id="${it.id}">${memoOpen ? '收起备注' : it.memo ? '备注 ✓' : '备注'}</button>
        ${kind === 'entries' && it.text.trim() ? `<button class="btn mini" data-act="ai-bullet" data-path="${basePath}.${i}" title="生成这条的改写提示词，AI 回复贴回来后逐条审阅">AI 改写</button>` : ''}
        <button class="btn mini" data-act="toggle-item" data-path="${basePath}.${i}" title="${it.hidden ? '在这一份里重新显示' : '只是这一份不想印（比如压回一页）：不打印、不导出，内容和备注都留着'}">${it.hidden ? '显示' : '隐藏'}</button>
        <button class="btn mini danger" data-act="remove" data-path="${basePath}" data-index="${i}">删除</button>
        ${craft ? `<span class="bullet-pill${craft.cls ? ` ${craft.cls}` : ''}" data-bullet-meta="${basePath}.${i}.text" title="${attr(craft.title)}">${esc(craft.label)}</span>` : ''}
      </div>
    </div>`;
  }).join('') + `<button class="btn add" data-act="add-item" data-path="${basePath}">＋ 添加一条</button>`;
}

function logoControl(e, base) {
  const options = [['', '不显示图标']].concat(Object.entries(BUILTIN_LOGOS));
  if (e.logo === 'custom') options.push(['custom', '自定义图标']);
  options.push(['__upload', '上传图标…']);
  const src = logoSrc(e, ASSETS);
  return `<label class="f">左侧图标<span class="logo-row">${src ? `<img class="logo-thumb" src="${src}" alt="">` : ''}<select data-path="${base}.logo">${options.map(([v, l]) => `<option value="${v}" ${v === e.logo ? 'selected' : ''}>${l}</option>`).join('')}</select></span></label>`;
}

/**
 * 经历备注（不打印）：讲的是整段经历、对不上某一条要点的口径——“某项目 开没开思考，库里没有记录，不要编”
 * “另一项目 的转人工是构造，不报比例”。复习材料导进来时对不上要点、但点名了这段经历的，写在这里；
 * 面试准备、速览、准备稿里跟着这段经历一起列出。
 */
function entryMemoHtml(e, base) {
  const open = state.openMemos.has(e.id);
  const n = e.memo.split('\n').filter((l) => l.trim()).length;
  return `<div class="entry-memo">
    <button class="btn mini ${e.memo.trim() ? 'memo-on' : ''}" data-act="toggle-memo" data-id="${e.id}" title="整段经历的口径（不会打印）：对不上某一条要点的，比如“这段没有一手效果数据，不报比例”">${open ? '收起经历备注' : e.memo.trim() ? `经历备注 ✓ ${n} 行` : '经历备注'}</button>
    ${open ? `<textarea class="memo" data-path="${base}.memo" rows="${Math.min(10, Math.max(2, n + 1))}" placeholder="整段经历的口径（不会打印）：哪些是团队 / 平台的、哪些数字没有一手记录不能报、被问到怎么接">${esc(e.memo)}</textarea>` : ''}
  </div>`;
}

function entryEditor(e, si, ei, count) {
  const base = `sections.${si}.entries.${ei}`;
  const open = state.openEntries.has(e.id);
  const name = e.role ? `${e.org || '未命名'} · ${e.role}` : (e.org || '未命名');
  const memos = e.bullets.filter((b) => b.memo.trim()).length;
  const shownB = e.bullets.filter(shownItem).length;
  return `<div class="entry${e.hidden ? ' hidden-entry' : ''}${open ? ' open' : ''}">
    <div class="entry-head" data-act="toggle-open" data-id="${e.id}" data-anchor="${base}.org" tabindex="0" role="button" aria-expanded="${open ? 'true' : 'false'}" title="${open ? '收起' : '展开'}这段经历（Enter）">
      <span class="caret">${open ? '▾' : '▸'}</span>
      <span class="entry-name">${esc(name)}</span>
      ${e.hidden ? '<span class="tag">本份隐藏</span>' : ''}
      ${e.bullets.length ? `<span class="tag" title="当前显示 / 全部要点数">${shownB === e.bullets.length ? `${shownB} 条` : `${shownB}/${e.bullets.length} 条`}</span>` : ''}
      ${memos || e.memo.trim() ? `<span class="tag" title="已写面试备注的要点数${e.memo.trim() ? '；这段经历还写了经历备注（整段经历的口径）' : ''}">备注 ${memos}${e.memo.trim() ? ' + 经历' : ''}</span>` : ''}
      <span class="entry-date">${esc(dateText(e))}</span>
      <button class="btn mini" data-act="move" data-path="sections.${si}.entries" data-index="${ei}" data-delta="-1" ${ei === 0 ? 'disabled' : ''} title="上移">↑</button>
      <button class="btn mini" data-act="move" data-path="sections.${si}.entries" data-index="${ei}" data-delta="1" ${ei === count - 1 ? 'disabled' : ''} title="下移">↓</button>
      <button class="btn mini" data-act="dup-entry" data-path="sections.${si}.entries" data-index="${ei}" title="复制这段经历到下方">复制</button>
      <button class="btn mini" data-act="toggle-hidden" data-path="${base}" title="只在这一份简历里不显示">${e.hidden ? '显示' : '隐藏'}</button>
      <button class="btn mini danger" data-act="remove" data-path="sections.${si}.entries" data-index="${ei}">删除</button>
    </div>
    ${open ? `<div class="entry-body">
      <div class="grid">
        ${field('名称（公司 / 学校 / 项目）', `${base}.org`, e.org)}
        ${field('岗位 / 专业 / 说明', `${base}.role`, e.role)}
        ${field('开始', `${base}.start`, e.start, { ph: '2026.07' })}
        ${field('结束', `${base}.end`, e.end, { ph: '2026.11 或 至今' })}
        ${logoControl(e, base)}
        <span></span>
        ${field('蓝色副标题（业务名 | 技术栈）', `${base}.subtitle`, e.subtitle, { full: true, textarea: true })}
        ${field('公司条下方一行（可选，如奖项、GPA）', `${base}.note`, e.note, { full: true, textarea: true, ph: '**专业综测 1%** · 校一等奖学金' })}
      </div>
      ${entryMemoHtml(e, base)}
      <div class="items-title">要点</div>
      ${itemsHtml(e.bullets, `${base}.bullets`, 'entries')}
    </div>` : ''}
  </div>`;
}

function updateMdGutter() {
  const ta = $('mdEditorText');
  const g = $('mdGutter');
  if (!ta || !g) return;
  const n = Math.max(1, ta.value.split('\n').length);
  let out = '';
  for (let i = 1; i <= n; i += 1) out += `${i}\n`;
  if (g.textContent !== out) g.textContent = out;
  g.scrollTop = ta.scrollTop;
}

function editorStatsHtml(r) {
  const m = resumeMetrics(r);
  return `<span>共 <b>${m.totalChars}</b> 字</span><span>·</span><span><b>${m.bulletCount}</b> 条要点</span><span>·</span><span>均长 <b>${m.avgBulletChars}</b> 字</span><span>·</span><span>扫读约 <b>${m.skimSec}s</b></span>`;
}

const FREE_ICON_CATS = {
  contact: new Set(['mail', 'phone', 'location', 'globe', 'wechat', 'qq', 'telegram', 'linkedin']),
  dev: new Set(['github', 'gitee', 'code', 'link', 'portfolio', 'layers', 'chart', 'bolt']),
  badge: new Set(['edu', 'work', 'award', 'star', 'spark', 'user', 'arrow', 'douyin']),
};
function freeIconsGridHtml() {
  const cat = state.freeIconCat || 'all';
  const q = str(state.freeIconQuery).trim().toLowerCase();
  const entries = Object.entries(INLINE_ICONS).filter(([k, v]) => {
    if (cat !== 'all' && !(FREE_ICON_CATS[cat] && FREE_ICON_CATS[cat].has(k))) return false;
    if (q && !`${k} ${v.label}`.toLowerCase().includes(q)) return false;
    return true;
  });
  return entries.length
    ? entries.map(([k, v]) => `<button type="button" class="icon-pick-btn" data-free-icon="${k}" title="点击放置「${esc(v.label)}」图标">${inlineIconSvg(k, 15)}<span>${esc(v.label)}</span></button>`).join('')
    : '<span class="hint" style="grid-column:1/-1;margin:4px 0">没有匹配的图标</span>';
}

function renderFreeEditor(stickyBar) {
  const r = R();
  const l = r.layout;
  const hStyle = resolveHeaderStyle(l);
  const tweakCount = l.blockTweaks ? Object.keys(l.blockTweaks).length : 0;
  const shapes = [
    ['text', '文本框', 'M4 7V4h16v3M9 20h6M12 4v16'],
    ['heading', '主标题', 'M4 6h16M4 12h10M4 18h14'],
    ['band', '标题色带', 'M3 8h18v8H3z'],
    ['line', '分隔线', 'M3 12h18'],
    ['rect', '矩形框', 'M4 4h16v16H4z'],
    ['circle', '圆形', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'],
    ['triangle', '三角形', 'M12 4 21 20H3z'],
    ['image', '本地图片', 'M3 5h18v14H3zM8 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm13 6-5-5-6 6-2-2-5 4'],
  ].map(([k, lb, d]) => `<button type="button" class="free-add-btn" data-free-add="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="${d}"/></svg><span>${lb}</span></button>`).join('');
  const cat = state.freeIconCat || 'all';
  const catBtns = [['all', '全部'], ['contact', '联系'], ['dev', '开发'], ['badge', '徽标']]
    .map(([k, lb]) => `<button type="button" class="${cat === k ? 'on' : ''}" data-icon-cat="${k}">${lb}</button>`).join('');
  const optOpen = state.freeOptOpen ? ' open' : '';
  const bodyHtml = `
    <div class="card" style="margin-bottom:0">
      <div class="card-head"><span class="card-title">原稿段落直接微调</span><span class="tag">${tweakCount ? `已微调 ${tweakCount} 处` : '原稿完整'}</span></div>
      <p class="hint" style="margin-top:6px">直接单击右侧纸面的任意段落（标题、经历栏、要点）：拖动左侧高亮竖条调位置，拖右侧竖条改宽度，或在右侧属性栏微调字号与底色。改动自动同步回表单与 Markdown，不破坏 ATS 文本顺序。</p>
      <div class="row" style="margin-top:8px">
        <button type="button" class="btn mini primary" data-cmd="quickTailor">极速裁切板</button>
        <button type="button" class="btn mini" data-cmd="autofit">自动一页</button>
        <button type="button" class="btn mini" data-cmd="typoModal">精细间距字号</button>
      </div>
    </div>
    <div class="card" style="margin-bottom:0">
      <div class="card-head"><span class="card-title">顶部压缩与压页快捷档</span></div>
      <div class="lm-grid" style="margin-bottom:0">
        <button type="button" class="btn mini${hStyle === 'compact' ? ' on' : ''}" data-budget-act="header-compact" title="页头居中整合成两行，去冗余图标">页头·整合</button>
        <button type="button" class="btn mini${hStyle === 'inline' ? ' on' : ''}" data-budget-act="header-inline" title="姓名与联系信息压缩至单行">页头·单行</button>
        <button type="button" class="btn mini${l.density === 'ultra' ? ' on' : ''}" data-budget-act="density-ultra" title="启用极密行距与段间距">极密间距</button>
      </div>
    </div>
    <details class="free-opt-box" id="freeOptBox"${optOpen}>
      <summary><span>可选：叠层图形、表格与矢量图标</span><span class="muted" style="font-weight:400">按需展开</span></summary>
      <div class="free-opt-body">
        <div>
          <div class="free-sec-title"><span>基础图形与素材</span></div>
          <div class="free-shape-grid">${shapes}</div>
        </div>
        <div>
          <div class="free-sec-title"><span>二维矩阵表</span></div>
          <div class="free-tbl-bar">
            <input type="number" id="freeTblRows" min="1" max="12" value="3" aria-label="表格行数"><span>行 ×</span>
            <input type="number" id="freeTblCols" min="1" max="8" value="2" aria-label="表格列数"><span>列</span>
            <button type="button" class="btn mini primary" style="margin-left:auto" data-free-add="table">生成表格</button>
          </div>
        </div>
        <div>
          <div class="free-sec-title"><span>矢量图标（24）</span></div>
          <div class="free-ico-bar">
            <input type="search" id="freeIconSearch" value="${attr(state.freeIconQuery || '')}" placeholder="搜索图标（如：微信、GitHub、星标）…" autocomplete="off">
            <div class="free-ico-cats">${catBtns}</div>
          </div>
          <div class="icon-grid-5" id="freeIconGrid">${freeIconsGridHtml()}</div>
        </div>
        <div>
          <div class="free-sec-title"><span>快捷辅助模块</span></div>
          <div class="row" style="gap:5px">
            <button type="button" class="btn mini" data-free-add="kpiStrip">数据亮点条</button>
            <button type="button" class="btn mini" data-free-add="skillPills">技能胶囊组</button>
            <button type="button" class="btn mini" data-free-add="topRibbon">页眉彩条</button>
            <button type="button" class="btn mini" data-free-add="expCard">经历卡片</button>
            <button type="button" class="btn mini" data-free-add="dualCol">双栏对照</button>
          </div>
        </div>
      </div>
    </details>`;
  const keepSearch = document.activeElement && document.activeElement.id === 'freeIconSearch';
  const pos = keepSearch ? document.activeElement.selectionStart : null;
  editorEl.innerHTML = `${stickyBar}<div class="free-panel">${bodyHtml}</div>`;
  const optBox = $('freeOptBox');
  if (optBox) optBox.addEventListener('toggle', () => { state.freeOptOpen = optBox.open; });
  if (keepSearch && $('freeIconSearch')) {
    $('freeIconSearch').focus();
    if (pos != null) try { $('freeIconSearch').setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
  }
  renderFreeRightPane();
  applyFreeBodyMode();
}

const ORIG_EDITABLE_RE = /^(profile\.(name|identity|focus)|sections\.\d+\.title|sections\.\d+\.entries\.\d+\.(subtitle|note)|sections\.\d+\.(?:entries\.\d+\.bullets|lines)\.\d+\.text)$/;
function origBlockLabel(loc) {
  if (!loc) return '原稿块';
  if (loc === 'profile.name') return '姓名标题';
  if (loc === 'profile.phone') return '联系方式行';
  if (loc === 'profile.identity') return '身份与方向';
  if (loc === 'profile.focus') return '技术定位行';
  if (/\.title$/.test(loc)) return '分区标题';
  if (/\.org$/.test(loc)) return '经历标题栏';
  if (/\.subtitle$/.test(loc)) return '副标题行';
  if (/\.note$/.test(loc)) return '附加说明行';
  if (/\.lines\.\d+\.text$/.test(loc)) return '技能 / 列表行';
  if (/\.bullets\.\d+\.text$/.test(loc)) return '经历要点';
  return '原稿内容块';
}
function origBlockText(r, loc) {
  if (!ORIG_EDITABLE_RE.test(loc)) return null;
  if (/\.text$/.test(loc)) {
    const it = getPath(r, loc.replace(/\.text$/, ''));
    return it ? (it.label ? `${it.label}：${it.text}` : it.text) : '';
  }
  return str(getPath(r, loc));
}
function setOrigBlockText(r, loc, nextText) {
  if (!ORIG_EDITABLE_RE.test(loc)) return false;
  const clean = str(nextText).replace(/\r?\n+/g, ' ').trim();
  if (/\.text$/.test(loc)) {
    const it = getPath(r, loc.replace(/\.text$/, ''));
    if (!it) return false;
    const m = it.label ? clean.match(/^([^：:]{1,24})[：:]\s*([\s\S]*)$/) : null;
    if (m) { it.label = m[1].trim(); it.text = m[2].trim(); }
    else it.text = clean;
    return true;
  }
  setPath(r, loc, clean || (loc.endsWith('.title') ? '未命名分区' : ''));
  return true;
}
function getBlockTweak(r, loc, create) {
  if (!loc || !BLOCK_LOC_RE.test(loc)) return null;
  if (!r.layout.blockTweaks) {
    if (!create) return null;
    r.layout.blockTweaks = {};
  }
  if (!r.layout.blockTweaks[loc] && create) r.layout.blockTweaks[loc] = {};
  return r.layout.blockTweaks[loc] || null;
}
function pruneBlockTweak(r, loc) {
  const map = r.layout.blockTweaks;
  if (!map || !map[loc]) return;
  const tw = map[loc];
  Object.keys(tw).forEach((k) => { if (tw[k] === undefined || tw[k] === null || tw[k] === '' || tw[k] === 0) delete tw[k]; });
  if (!Object.keys(tw).length) delete map[loc];
  if (!Object.keys(map).length) delete r.layout.blockTweaks;
}

function renderFreeRightPane() {
  const pane = $('freeRightPane');
  if (!pane || !state.library) return;
  const r = R();
  const l = r.layout;
  const ac = resolveAccent(l);
  const items = Array.isArray(l.freeItems) ? l.freeItems : [];
  const selIds = [...state.freeSelected].filter((id) => items.some((x) => x.id === id));
  const single = selIds.length === 1 ? items.find((x) => x.id === selIds[0]) : null;
  const origLoc = !selIds.length ? state.freeOrigLoc : '';
  const tweakCount = l.blockTweaks ? Object.keys(l.blockTweaks).length : 0;
  const kindLabel = { text: '文本', heading: '标题', expCard: '经历卡', dualCol: '双栏', table: '表格', band: '色带', rect: '矩形', circle: '圆形', triangle: '三角', line: '细线', icon: '图标', image: '图片', path: '手绘' };
  const swatches = [ac.main, ac.sub, l.textColor || '#151515', '#64748b', '#e2e8f0', '#ffffff'];
  let inspHtml = '';
  if (origLoc) {
    const tw = (l.blockTweaks && l.blockTweaks[origLoc]) || {};
    const editableText = origBlockText(r, origLoc);
    inspHtml = `<div class="fr-card">
      <div class="fr-sec-h"><span>原稿：${origBlockLabel(origLoc)}</span><div class="row"><button class="btn mini" type="button" data-free-op="resetOrig" ${Object.keys(tw).length ? '' : 'disabled'}>复原此块</button><button class="btn mini ghost" type="button" data-free-op="deselectOrig">取消选中</button></div></div>
      <p class="hint" style="margin:0">修改内容同步回「表单 / Markdown」；拖左侧高亮竖条移位置，拖右侧竖条改块宽。</p>
      ${editableText !== null ? `<label class="f">原稿文字（支持 **加粗** / ==高亮== / \`代码\`）<textarea data-orig-text="1" rows="3">${esc(editableText)}</textarea></label>` : ''}
      <div class="fr-xy-grid">
        <label>X 偏移<input type="number" min="-400" max="400" data-orig-prop="dx" value="${tw.dx || 0}"></label>
        <label>Y 偏移<input type="number" min="-600" max="600" data-orig-prop="dy" value="${tw.dy || 0}"></label>
        <label>宽 (px)<input type="number" min="80" max="1100" data-orig-prop="w" value="${tw.w || ''}" placeholder="自动"></label>
        <label>字号<input type="number" step="0.5" min="8" max="40" data-orig-prop="fontSize" value="${tw.fontSize || ''}" placeholder="默认"></label>
      </div>
      <div class="fr-xy-grid" style="grid-template-columns:repeat(3,1fr)">
        <label>内边距<input type="number" min="0" max="24" data-orig-prop="pad" value="${tw.pad || 0}"></label>
        <label>边框宽<input type="number" min="0" max="6" data-orig-prop="borderW" value="${tw.borderW || 0}"></label>
        <label>圆角<input type="number" min="0" max="32" data-orig-prop="radius" value="${tw.radius || 0}"></label>
      </div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">文字色</span><div class="fr-swatches">${[ac.main, ac.sub, l.textColor || '#151515', '#596273'].map((hex) => `<button type="button" class="fr-dot" data-orig-swatch="color:${hex}" style="background:${hex}"></button>`).join('')}<input type="color" data-orig-prop="color" value="${tw.color || l.textColor || '#151515'}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"><button class="btn mini ghost" type="button" data-orig-clear="color">默认</button></div></div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">底色</span><div class="fr-swatches">${[ac.soft, '#fff8e1', '#eef9f1', '#f4f6f9'].map((hex) => `<button type="button" class="fr-dot" data-orig-swatch="bg:${hex}" style="background:${hex}"></button>`).join('')}<input type="color" data-orig-prop="bg" value="${tw.bg || ac.soft}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"><button class="btn mini ghost" type="button" data-orig-clear="bg">无底色</button></div></div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">边框色</span><div class="fr-swatches">${[ac.main, '#d5dbe4', '#f2b83d'].map((hex) => `<button type="button" class="fr-dot" data-orig-swatch="borderColor:${hex}" style="background:${hex}"></button>`).join('')}<input type="color" data-orig-prop="borderColor" value="${tw.borderColor || ac.main}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"><button class="btn mini ghost" type="button" data-orig-clear="border">无边框</button></div></div>
      ${tweakCount ? `<div class="row" style="justify-content:flex-end"><button class="btn mini ghost" type="button" data-free-op="resetAllOrig">恢复全部原稿默认排版（${tweakCount}）</button></div>` : ''}
    </div>`;
  } else if (single) {
    const isComposite = ['table', 'expCard', 'dualCol'].includes(single.kind);
    inspHtml = `<div class="fr-card">
      <div class="fr-sec-h"><span>选中：${kindLabel[single.kind] || single.kind}</span><div class="row"><button class="btn mini" type="button" data-free-op="lock" title="锁定后不可拖动">${single.locked ? '解锁' : '锁定'}</button><button class="btn mini" type="button" data-free-op="centerSheet" title="水平居中到纸面">居中</button><button class="btn mini danger" type="button" data-free-op="del">删除</button></div></div>
      <div class="fr-xy-grid">
        <label>X<input type="number" min="0" max="1400" data-free-prop="x" value="${single.x}"></label>
        <label>Y<input type="number" min="0" max="2600" data-free-prop="y" value="${single.y}"></label>
        <label>宽<input type="number" min="12" max="1300" data-free-prop="w" value="${single.w}"></label>
        <label>高<input type="number" min="2" max="1200" data-free-prop="h" value="${single.h}"></label>
      </div>
      <div class="fr-xy-grid">
        <label>旋转°<input type="number" min="-180" max="180" data-free-prop="rotate" value="${single.rotate || 0}"></label>
        <label>${single.kind === 'path' ? '线宽' : '字号'}<input type="number" min="${single.kind === 'path' ? 1 : 8}" max="${single.kind === 'path' ? 14 : 48}" data-free-prop="${single.kind === 'path' ? 'strokeWidth' : 'fontSize'}" value="${single.kind === 'path' ? (single.strokeWidth || 2) : (single.fontSize || 12)}"></label>
        <label>圆角<input type="number" min="0" max="100" data-free-prop="radius" value="${single.radius != null ? single.radius : 4}"></label>
        <label>描边<input type="number" min="0" max="10" data-free-prop="strokeWidth" value="${single.strokeWidth || 0}"></label>
      </div>
      ${['text', 'heading', 'rect', 'band', 'expCard', 'dualCol'].includes(single.kind) ? `<label class="f">${single.kind === 'expCard' ? '名称 / 角色' : single.kind === 'dualCol' ? '左栏内容' : '文字内容'}<textarea data-free-prop="text" rows="2">${esc(single.text)}</textarea></label>` : ''}
      ${single.kind === 'expCard' ? `<label class="f">时间 / 右侧说明<input data-free-prop="subtext" value="${attr(single.subtext || '')}"></label>` : ''}
      ${single.kind === 'expCard' || single.kind === 'dualCol' ? `<label class="f">${single.kind === 'expCard' ? '正文要点' : '右栏内容'}<textarea data-free-prop="col2" rows="2">${esc(single.col2 || '')}</textarea></label>` : ''}
      ${['text', 'heading', 'rect', 'band', 'expCard', 'dualCol', 'table'].includes(single.kind) ? `<div class="fr-toggles">
        <button class="btn mini${single.bold ? ' on' : ''}" type="button" data-free-op="toggleBold" title="加粗"><b>B</b></button>
        <button class="btn mini${single.italic ? ' on' : ''}" type="button" data-free-op="toggleItalic" title="斜体"><i>I</i></button>
        <button class="btn mini${single.underline ? ' on' : ''}" type="button" data-free-op="toggleUnderline" title="下划线"><u>U</u></button>
        <button class="btn mini${!single.align || single.align === 'left' ? ' on' : ''}" type="button" data-free-align-txt="left">左</button>
        <button class="btn mini${single.align === 'center' ? ' on' : ''}" type="button" data-free-align-txt="center">中</button>
        <button class="btn mini${single.align === 'right' ? ' on' : ''}" type="button" data-free-align-txt="right">右</button>
        <button class="btn mini${single.dashed ? ' on' : ''}" type="button" data-free-op="toggleDashed" title="切换实线 / 虚线描边">虚线</button>
      </div>` : `<div class="fr-toggles"><button class="btn mini${single.dashed ? ' on' : ''}" type="button" data-free-op="toggleDashed">虚线</button><button class="btn mini${single.flipX ? ' on' : ''}" type="button" data-free-op="flipX">水平翻转</button><button class="btn mini${single.flipY ? ' on' : ''}" type="button" data-free-op="flipY">垂直翻转</button></div>`}
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">主色</span><div class="fr-swatches">${swatches.map((hex) => `<button type="button" class="fr-dot" data-free-swatch="color:${hex}" style="background:${hex}" title="主色 ${hex}"></button>`).join('')}<input type="color" data-free-prop="color" value="${single.color || ac.main}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"></div></div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">填充</span><div class="fr-swatches">${[ac.soft, '#ffffff', '#f8fafc', '#fef9e7', ac.main].map((hex) => `<button type="button" class="fr-dot" data-free-swatch="fill:${hex}" style="background:${hex}" title="填充 ${hex}"></button>`).join('')}<input type="color" data-free-prop="fill" value="${single.fill && single.fill !== 'transparent' ? single.fill : ac.soft}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"><button class="btn mini ghost" type="button" data-free-op="nofill">透明</button></div></div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">描边</span><div class="fr-swatches">${[ac.main, '#d5dbe4', '#151515'].map((hex) => `<button type="button" class="fr-dot" data-free-swatch="stroke:${hex}" style="background:${hex}"></button>`).join('')}<input type="color" data-free-prop="stroke" value="${single.stroke || ac.main}" style="width:22px;height:22px;padding:0;border:0;background:transparent;cursor:pointer"><button class="btn mini ghost" type="button" data-free-op="nostroke">无描边</button></div></div>
      <label class="f">不透明度（${Math.round((single.opacity != null ? single.opacity : 1) * 100)}%）<input type="range" min="0.1" max="1" step="0.05" data-free-prop="opacity" value="${single.opacity != null ? single.opacity : 1}"></label>
      <div class="fr-toggles">
        <button class="btn mini${single.behind ? ' on' : ''}" type="button" data-free-op="toggleBehind" title="放在简历正文后方作为背景底色，或放在正文前方作为徽标">${single.behind ? '当前：正文后方' : '置于正文后方'}</button>
        <button class="btn mini" type="button" data-free-op="front">置顶</button>
        <button class="btn mini" type="button" data-free-op="up">上移</button>
        <button class="btn mini" type="button" data-free-op="down">下移</button>
        <button class="btn mini" type="button" data-free-op="back">置底</button>
        ${isComposite ? '<button class="btn mini primary" type="button" data-free-op="splitComposite" title="拆成独立的文本框与方框，分别拖动编辑">拆分为独立元素</button>' : ''}
      </div>
    </div>`;
  } else if (selIds.length >= 2) {
    inspHtml = `<div class="fr-card">
      <div class="fr-sec-h"><span>已多选 ${selIds.length} 个图层</span><button class="btn mini danger" type="button" data-free-op="del">删除</button></div>
      <div class="align-bar">
        <button class="btn mini" type="button" data-free-align="left">左对齐</button>
        <button class="btn mini" type="button" data-free-align="cx">水平居中</button>
        <button class="btn mini" type="button" data-free-align="right">右对齐</button>
        <button class="btn mini" type="button" data-free-align="top">顶对齐</button>
        <button class="btn mini" type="button" data-free-align="cy">垂直居中</button>
        <button class="btn mini" type="button" data-free-align="bottom">底对齐</button>
        ${selIds.length >= 3 ? '<button class="btn mini" type="button" data-free-align="distH">水平等距</button><button class="btn mini" type="button" data-free-align="distV">垂直等距</button>' : ''}
      </div>
      <div class="row"><button class="btn mini primary" type="button" data-free-op="group">编组 (Ctrl+G)</button><button class="btn mini" type="button" data-free-op="ungroup">解组</button><button class="btn mini" type="button" data-free-op="dup">复制</button></div>
    </div>`;
  } else {
    inspHtml = `<div class="fr-card"><div class="fr-sec-h"><span>选中属性</span>${tweakCount ? `<button class="btn mini ghost" type="button" data-free-op="resetAllOrig">还原原稿 (${tweakCount})</button>` : '<span class="muted" style="font-weight:400">未选中</span>'}</div><p class="hint" style="margin:0">单击纸面上任意<b>原稿段落</b>或<b>叠层元素</b>均可直接选中、拖动、调宽与改色；拖空白处框选多选；Ctrl+C/V 复制粘贴；双击改字或改表格。</p></div>`;
  }
  const layersHtml = `<div class="fr-card">
    <div class="fr-sec-h"><span>图层管理（${items.length}）</span>${items.length ? '<button class="btn mini ghost" type="button" data-ft-op="clear" title="只清空自由叠层，保留表单简历正文">清空叠层</button>' : ''}</div>
    ${items.length
      ? `<div class="layer-list" style="max-height:200px">${items.slice().reverse().map((x) => `<div class="layer-row${state.freeSelected.has(x.id) ? ' on' : ''}${x.hidden ? ' is-hidden' : ''}" data-free-layer="${esc(x.id)}"><span class="tag">${kindLabel[x.kind] || x.kind}</span><span class="lr-name">${esc(x.text || (x.kind === 'icon' ? (INLINE_ICONS[x.icon] && INLINE_ICONS[x.icon].label) || x.icon : x.kind === 'table' ? `${x.rows}×${x.cols} 表格` : `${x.w}×${x.h}`))}</span>${x.behind ? '<span class="tag" title="位于简历正文后方">后</span>' : ''}${x.groupId ? '<span class="tag">组</span>' : ''}<button type="button" class="lr-ico" data-free-vis-id="${esc(x.id)}" title="${x.hidden ? '显示此图层' : '隐藏此图层（导出时隐藏）'}">${x.hidden ? '◌' : '◉'}</button><button type="button" class="lr-ico" data-free-lock-id="${esc(x.id)}" title="${x.locked ? '解锁' : '锁定'}">${x.locked ? '🔒' : '🔓'}</button><button type="button" class="lr-ico" data-free-del-id="${esc(x.id)}" title="删除此图层">×</button></div>`).join('')}</div>`
      : '<p class="hint" style="margin:0">当前纸面还没有叠层元素。可用左侧积木库添加，或单击纸面原稿段落直接拖动微调。</p>'}
  </div>`;
  const paper = CANVAS_PAPERS[l.canvasPaper] ? l.canvasPaper : 'a4v';
  const pw = paper === 'a4h' ? 1123 : (paper === 'custom' && l.canvasW ? l.canvasW : 794);
  const ph = paper === 'a4h' ? 794 : (paper === 'custom' && l.canvasH ? l.canvasH : 1123);
  const bg = (l.paperBg || '#ffffff').toLowerCase();
  const paperOpen = paper !== 'a4v' || bg !== '#ffffff' || state.freePaperOpen ? ' open' : '';
  const paperHtml = `<details class="fr-details" id="frPaperDetails"${paperOpen}>
    <summary><span>纸张规格与底色</span><span class="muted" style="font-weight:400">${CANVAS_PAPERS[paper].label} · ${pw}×${ph}</span></summary>
    <div class="fr-details-body">
      <div class="fr-paper-segs" role="group" aria-label="纸张规格">
        <button type="button" class="${paper === 'a4v' ? 'on' : ''}" data-free-paper="a4v">A4 竖版</button>
        <button type="button" class="${paper === 'a4h' ? 'on' : ''}" data-free-paper="a4h">A4 横版</button>
        <button type="button" class="${paper === 'custom' ? 'on' : ''}" data-free-paper="custom">自定义</button>
      </div>
      <div class="grid" style="margin-top:0">
        <label class="f">宽 (px)<input type="number" id="frPaperW" min="480" max="1400" value="${pw}"></label>
        <label class="f">高 (px)<input type="number" id="frPaperH" min="480" max="2200" value="${ph}"></label>
      </div>
      <div class="row" style="justify-content:space-between"><span class="muted" style="font-size:11.5px">纸张底色</span><div class="paper-bg-dots">${[['#ffffff', '纯白'], ['#fdfbf7', '暖纸白'], ['#f4f6f9', '浅雾灰']].map(([hex, lb]) => `<button type="button" class="pbg-dot${bg === hex ? ' on' : ''}" data-paper-bg="${hex}" style="background:${hex}" title="${lb}"></button>`).join('')}</div></div>
      <div class="row" style="justify-content:space-between"><button class="btn mini" type="button" data-ft-op="resetPaper">恢复 A4 默认纸张</button><button class="btn mini danger" type="button" data-ft-op="resetAll" ${items.length || tweakCount || l.canvasPaper || l.paperBg ? '' : 'disabled'}>恢复原排版</button></div>
    </div>
  </details>`;
  const audit = auditFreeCanvas(l);
  let guardHtml = '';
  if (audit.outOfBounds.length || audit.coveringText.length) {
    const msgs = [];
    if (audit.outOfBounds.length) msgs.push(`${audit.outOfBounds.length} 个叠层超出打印安全边距`);
    if (audit.coveringText.length) msgs.push(`${audit.coveringText.length} 个不透明前景图形可能遮挡正文`);
    guardHtml = `<div class="fr-guard warn"><span><b>版面安全提醒：</b>${msgs.join('；')}</span><div class="row">${audit.outOfBounds.length ? '<button class="btn mini primary" type="button" data-free-op="pullSafe">一键拉回安全区</button>' : ''}${audit.coveringText.length ? '<button class="btn mini" type="button" data-free-op="sendBehindAll">前景图形置后</button>' : ''}</div></div>`;
  } else if (items.length) {
    guardHtml = '<div class="fr-guard ok">✓ 所有可见叠层均在安全打印边距内，无前景遮挡风险</div>';
  }
  const tweakedRows = tweakCount
    ? `<div class="fr-card"><div class="fr-sec-h"><span>原稿微调清单（${tweakCount}）</span><button class="btn mini ghost" type="button" data-free-op="resetAllOrig">全部复原</button></div><div class="layer-list" style="max-height:136px">${Object.entries(l.blockTweaks).map(([locKey, tw]) => {
      const tags = [];
      if (tw.dx || tw.dy) tags.push(`${tw.dx > 0 ? `+${tw.dx}` : tw.dx || 0},${tw.dy > 0 ? `+${tw.dy}` : tw.dy || 0}`);
      if (tw.w) tags.push(`宽${tw.w}`);
      if (tw.bg) tags.push('底色');
      if (tw.borderW) tags.push('边框');
      if (tw.fontSize) tags.push(`${tw.fontSize}px`);
      return `<div class="layer-row${state.freeOrigLoc === locKey ? ' on' : ''}" data-orig-jump="${esc(locKey)}"><span class="tag">${esc(origBlockLabel(locKey))}</span><span class="lr-name">${esc(tags.join(' · ') || '样式微调')}</span><button type="button" class="lr-ico" data-orig-reset="${esc(locKey)}" title="复原这一块">↺</button></div>`;
    }).join('')}</div></div>`
    : '';
  pane.innerHTML = `<div class="fr-head"><b>属性与图层</b><button class="btn mini ghost" type="button" data-ft-op="toggleHelper">切到体检 / JD 助手</button></div>${guardHtml}${inspHtml}${layersHtml}${tweakedRows}${paperHtml}`;
}

function renderEditor() {
  const r = R();
  const entryIds = [];
  r.sections.forEach((s) => { if (s.kind === 'entries') s.entries.forEach((e) => entryIds.push(e.id)); });
  const anyClosed = entryIds.some((id) => !state.openEntries.has(id));
  const navBar = state.editorMode === 'form'
    ? `<div class="sec-nav" role="navigation" aria-label="章节快速跳转"><button type="button" data-sec-jump="profile">基本信息</button>${r.sections.map((s, si) => `<button type="button" data-sec-jump="${si}">${esc(s.title || `分区 ${si + 1}`)}</button>`).join('')}</div><div class="editor-stats" id="editorStats">${editorStatsHtml(r)}</div>`
    : '';
  const stickyBar = `<div class="editor-sticky"><div class="editor-modebar"><div class="seg" role="tablist" aria-label="编辑模式"><button type="button" role="tab" class="${state.editorMode === 'form' ? 'on' : ''}" data-act="editor-mode" data-mode="form">表单</button><button type="button" role="tab" class="${state.editorMode === 'md' ? 'on' : ''}" data-act="editor-mode" data-mode="md">Markdown</button><button type="button" role="tab" class="${state.editorMode === 'free' ? 'on' : ''}" data-act="editor-mode" data-mode="free">版面微调</button></div>${state.editorMode === 'form' && entryIds.length ? `<div class="row" style="margin-left:auto;gap:4px"><button class="btn mini ghost" type="button" data-cmd="quickTailor" title="极速裁切板：一眼看每段占多高，快速开关经历与重排分区">裁切</button><button class="btn mini ghost" type="button" data-act="toggle-all-entries" title="一键展开或收起全部经历卡片">${anyClosed ? '全部展开' : '全部收起'}</button></div>` : ''}</div>${navBar}</div>`;
  if (state.editorMode === 'free') {
    state.mdDraft = null;
    renderFreeEditor(stickyBar);
    return;
  }
  applyFreeBodyMode();
  if (state.editorMode === 'md') {
    const md = state.mdDraft != null ? state.mdDraft : resumeMarkdown(r);
    const scroll = editorEl.scrollTop;
    editorEl.innerHTML = `${stickyBar}<div class="md-editor-box"><div class="md-wrap"><div class="md-gutter" id="mdGutter" aria-hidden="true"></div><textarea id="mdEditorText" spellcheck="false">${esc(md)}</textarea></div><div class="row"><button class="btn primary" type="button" data-act="md-apply">同步到简历（保留备注与隐藏项）</button><button class="btn" type="button" data-act="md-reset">恢复为当前内容</button><span class="muted grow" id="mdEditorHint">改完点「同步到简历」生效（可 Ctrl+Z 撤销）；直接切回表单也会提示同步。</span></div></div>`;
    editorEl.scrollTop = scroll;
    state.mdDraft = md;
    const mdTa = $('mdEditorText');
    if (mdTa) {
      updateMdGutter();
      mdTa.addEventListener('scroll', () => { if ($('mdGutter')) $('mdGutter').scrollTop = mdTa.scrollTop; }, { passive: true });
    }
    return;
  }
  state.mdDraft = null;
  const p = r.profile;
  const photo = photoSrc(p.photo, ASSETS);
  const docN = state.library ? state.library.docs.length : 1;
  let html = `${stickyBar}<div class="card" data-sec-card="profile">
    <div class="card-head"><span class="card-title">基本信息</span>${docN >= 2 ? `<button class="btn mini ghost" type="button" data-cmd="syncProfileAll" title="将当前姓名、电话、邮箱、主页与证件照一键同步到全部 ${docN} 份简历（默认保留各版求职方向）">同步到全部 ${docN} 份</button>` : ''}</div>
    <div class="row" style="margin-top:8px" data-anchor="profile.photo">
      ${photo ? `<img class="photo-thumb" src="${photo}" alt="证件照">` : '<div class="photo-thumb photo-none">无照片</div>'}
      <div class="row" style="flex-direction:column;align-items:flex-start">
        <button class="btn mini" data-act="photo-upload">上传照片</button>
        <button class="btn mini" data-act="photo-default" ${p.photo === 'default' ? 'disabled' : ''}>${!p.photo && state.lastPhoto && state.lastPhoto.doc === activeDoc().id ? '恢复刚才的照片' : '用原来的照片'}</button>
        <button class="btn mini danger" data-act="photo-none" ${p.photo ? '' : 'disabled'}>不放照片</button>
      </div>
    </div>
    ${photo ? photoLayoutHtml(r.layout) : ''}
    <div class="grid">
      ${field('姓名', 'profile.name', p.name)}
      ${field('城市', 'profile.city', p.city)}
      ${field('电话', 'profile.phone', p.phone)}
      ${field('邮箱', 'profile.email', p.email)}
      ${field('身份与求职方向（加粗）', 'profile.identity', p.identity, { full: true })}
      ${field('技术定位（加粗，可留空）', 'profile.focus', p.focus, { full: true, ph: '不需要就空着：简历上不会出现这一行' })}
      ${field('主页 / GitHub（可留空）', 'profile.homepage', p.homepage, { full: true, ph: 'https://github.com/…（不需要就空着）' })}
    </div>
    <p class="hint" style="margin:6px 0 0">空着的行不会出现在简历上；${photo && r.layout.photoWrap !== false ? '页头比照片矮时，下面的内容会自动排到照片旁边，不留空白。' : '下面的内容会跟着往上补。'}</p>
  </div>`;
  r.sections.forEach((s, si) => {
    html += `<div class="card" data-sec-card="${si}">
      <div class="card-head">
        <input class="section-title-input" data-path="sections.${si}.title" value="${attr(s.title)}" title="点击修改分区标题">
        <button class="btn mini" data-act="move" data-path="sections" data-index="${si}" data-delta="-1" ${si === 0 ? 'disabled' : ''}>上移</button>
        <button class="btn mini" data-act="move" data-path="sections" data-index="${si}" data-delta="1" ${si === r.sections.length - 1 ? 'disabled' : ''}>下移</button>
        <button class="btn mini danger" data-act="remove-section" data-index="${si}">删除</button>
      </div>`;
    if (s.kind === 'lines') html += itemsHtml(s.lines, `sections.${si}.lines`, 'lines');
    else {
      html += s.entries.map((e, ei) => entryEditor(e, si, ei, s.entries.length)).join('');
      html += lib().docs.length >= 2
        ? `<div class="row" style="margin-top:8px"><button class="btn add" style="flex:1;margin-top:0" data-act="add-entry" data-path="sections.${si}.entries">＋ 添加一段经历</button><button class="btn add" style="flex:1;margin-top:0" data-act="import-entry" data-path="sections.${si}.entries" title="从其他简历版本直接导入一段写好的经历（含要点与面试备注）">＋ 从其他简历导入…</button></div>`
        : `<button class="btn add" data-act="add-entry" data-path="sections.${si}.entries">＋ 添加一段经历</button>`;
    }
    html += '</div>';
  });
  html += `<div class="row"><button class="btn" data-act="add-section" data-kind="entries" style="flex:1">＋ 经历类分区（校园经历、竞赛…）</button><button class="btn" data-act="add-section" data-kind="lines" style="flex:1">＋ 列表类分区（荣誉、证书…）</button></div>
    <p class="hint">要点里可用下方微栏或 <code>**文字**</code> 加粗、<code>\`文字\`</code> 显示代码样式。点中间预览的任意一行，会跳到这里对应的输入框。</p>`;
  const scroll = editorEl.scrollTop;
  editorEl.innerHTML = html;
  editorEl.scrollTop = scroll;
  editorEl.querySelectorAll('textarea').forEach(autoGrow);
  // 整块重画后焦点不在了：记住的“正在改哪一行”也作废（否则挪动、删除、撤销之后，右边还高亮着原来那个位置）
  if (!editorEl.contains(document.activeElement)) { state.focusLoc = ''; state.editLoc = ''; }
}

function autoGrow(t) {
  t.style.height = 'auto';
  t.style.height = `${t.scrollHeight + 2}px`;
}

function syncToolbar() {
  const l = R().layout;
  const tplKey = TEMPLATES[l.template] ? l.template : 'asu';
  const ac = resolveAccent(l);
  $('tplSkin').value = tplKey;
  if ($('tplOpenLabel')) $('tplOpenLabel').textContent = TEMPLATES[tplKey].label;
  $('fontFace').value = FONTS[l.font] ? l.font : 'default';
  $('headerAlign').value = HEADER_ALIGNS[l.headerAlign] ? l.headerAlign : 'left';
  if ($('headerStyle')) $('headerStyle').value = l.headerStyle && HEADER_STYLES[l.headerStyle] ? l.headerStyle : 'auto';
  if ($('alignToggleBtn')) $('alignToggleBtn').classList.toggle('on', l.headerAlign === 'center');
  if ($('justifyToggleBtn')) $('justifyToggleBtn').classList.toggle('on', !!l.justify);
  $('fontSize').value = String(l.fontSize);
  $('density').value = l.density;
  $('accent').value = l.accent;
  if ($('colorDot')) $('colorDot').style.background = ac.main;
  if ($('colorLabel')) $('colorLabel').textContent = ac.label;
  if ($('lhRange')) {
    const defLh = (DENSITIES[l.density] || DENSITIES.standard).lh;
    if (document.activeElement !== $('lhRange')) $('lhRange').value = String(l.lineHeight || defLh);
    if ($('lhVal')) $('lhVal').textContent = l.lineHeight ? Number(l.lineHeight).toFixed(2) : '自动';
    if ($('lhReset')) $('lhReset').disabled = !l.lineHeight;
  }
  $('photoWrapMenu').checked = l.photoWrap !== false;
  if ($('customCssBtn')) $('customCssBtn').textContent = l.customCss ? '高级：自定义 CSS（已启用）…' : '高级：自定义 CSS…';
  if ($('annToggleBtn')) $('annToggleBtn').classList.toggle('on', !!state.annotate);
  if ($('skimTopBtn')) $('skimTopBtn').classList.toggle('on', !!state.skim);
  if ($('zenBtn')) $('zenBtn').classList.toggle('on', !!state.zen);
  if ($('editorCollapseBtn')) $('editorCollapseBtn').classList.toggle('on', !!state.editorCollapsed);
  if ($('typoBtn')) $('typoBtn').classList.toggle('on', !!(l.typo || l.textColor));
  if ($('paperModeBtn')) {
    $('paperModeBtn').textContent = l.paperMode === 'long' ? '无限长纸' : 'A4 分页';
    $('paperModeBtn').classList.toggle('on', l.paperMode === 'long');
  }
  if ($('langToggleBtn')) {
    $('langToggleBtn').textContent = l.lang === 'en' ? 'EN' : '中文';
    $('langToggleBtn').classList.toggle('on', l.lang === 'en');
  }
  if ($('safeGuideChk')) $('safeGuideChk').checked = !!state.safeGuide;
  if ($('canvasTip')) {
    $('canvasTip').textContent = state.editorMode === 'free'
      ? '拖动/框选 · 双击改字或表格 · V 选择 / P 画笔 / H 抓手 · Ctrl+G 编组'
      : '提示：单击跳到对应格 · 双击纸面文字可直接就地修改';
  }
  if (state.editorMode === 'free') {
    const frp = $('freeRightPane');
    if (frp && !frp.contains(document.activeElement)) renderFreeRightPane();
    applyFreeBodyMode();
  }
  if ($('docTitleInline') && document.activeElement !== $('docTitleInline')) $('docTitleInline').value = activeDoc().name;
  if ($('editorStats')) $('editorStats').innerHTML = editorStatsHtml(R());
  if ($('colorPopover') && $('colorPopover').classList.contains('open')) renderColorPopover();
  if ($('tplDlg') && $('tplDlg').open) renderTplGallery();
  syncMargins();
  // 在右边拖了照片：左边的滑块和读数跟上
  const b = photoBox(l);
  editorEl.querySelectorAll('[data-layout]').forEach((el) => {
    const k = el.dataset.layout;
    if (k === 'photoWrap') el.checked = b.wrap;
    else if (document.activeElement !== el) el.value = k === 'photoW' ? b.w : b.y;
  });
  editorEl.querySelectorAll('[data-layout-val]').forEach((el) => { el.textContent = el.dataset.layoutVal === 'photoW' ? `${b.w} × ${b.h} mm` : (b.y ? `往下 ${b.y} mm` : '顶端对齐'); });
  const reset = editorEl.querySelector('[data-act="photo-reset"]');
  if (reset) reset.disabled = b.w === PHOTO.defW && b.y === 0 && b.wrap;
  $('maskBtn').classList.toggle('on', state.mask);
  $('syncScroll').checked = state.prefs.syncScroll !== false;
  $('maskBtn').textContent = state.mask ? '脱敏中' : '脱敏';
  $('maskPill').hidden = !state.mask; // 窄屏时脱敏按钮收在「⋯」里：右上角也要看得出“现在是脱敏的”
  $('docSwitch').textContent = isNarrow() ? `${activeDoc().name} ▾` : '简历库 ▾';
  // 助手面板里的投递信息
  document.querySelectorAll('#pane-jd [data-path], #pane-prep [data-path]').forEach((el) => {
    const v = getPath(R(), el.dataset.path);
    if (document.activeElement !== el) el.value = v == null ? '' : v;
  });
  $('tFile').placeholder = exportFileName(Object.assign({}, R(), { target: Object.assign({}, R().target, { fileName: '' }) }));
  renderFnPresets();
  if (state.prefs && state.prefs.uiFollowResume && typeof applyAppearance === 'function') applyAppearance(false);
  if (typeof syncStudioRail === 'function') syncStudioRail();
}

function renderFnPresets() {
  const box = $('fnPresets');
  if (!box || !state.library) return;
  const r = R();
  box.innerHTML = `<span class="muted" style="font-size:11px">快捷命名：</span>${FILE_NAME_PRESETS.map((p) => {
    const sample = buildFileNamePreset(r, p.key);
    return `<button type="button" data-fn-preset="${p.key}" title="设为：${attr(sample)}.pdf">${esc(p.label)}</button>`;
  }).join('')}`;
}

/* =================== 中文输入法 =================== */
/*
 * 用输入法打字时，拼音选字之前浏览器也会不停发 input 事件（isComposing = true）。
 * 如果照常处理：预览闪出“张示例zhong”，体检和自动保存拿拼音在算，撤销历史还会记下半截拼音——
 * 打完“中文”按一次 Ctrl+Z，回到的是“张示例zhong”而不是“张示例”。
 * 所以在最外层（捕获阶段）把组字中的 input 拦下，不让任何处理函数看到；
 * 上屏（compositionend）后补发一个普通 input，按一次完整输入处理。所有输入框都走这里，不用逐个改。
 */
document.addEventListener('input', (ev) => { if (ev.isComposing) ev.stopImmediatePropagation(); }, true);
document.addEventListener('compositionend', (ev) => {
  const el = ev.target;
  if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) el.dispatchEvent(new Event('input', { bubbles: true }));
}, true);

/* =================== 修改、历史、保存 =================== */
let previewTimer = 0;
let saveTimer = 0;
let historyTimer = 0;
let assistTimer = 0;

function changed(structural) {
  const now = Date.now();
  R().updatedAt = now;
  activeDoc().updatedAt = now;
  if (structural) renderEditor();
  syncToolbar();
  schedulePreview();
  state.unsaved = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 300);
  clearTimeout(historyTimer);
  historyTimer = setTimeout(recordHistory, structural ? 0 : 600);
}

// 撤销历史只管简历本身：故事库是所有简历共用的，不能被“撤销一处措辞”带回旧版本
function snapshotText(r) {
  const c = clone(r);
  delete c.updatedAt;
  if (c.prep) delete c.prep.stories;
  return JSON.stringify(c);
}

/** 单份简历另存为文件时把共用故事库一起带上：换电脑「打开 JSON」时故事也能回来。 */
function fileJson() {
  const c = clone(R());
  c.prep.stories = clone(lib().stories);
  return JSON.stringify(c, null, 2);
}

function recordHistory() {
  const now = snapshotText(R());
  if (now === state.lastHistory) return;
  if (state.lastHistory) state.undo.push(state.lastHistory);
  if (state.undo.length > 100) state.undo.shift();
  state.redo.length = 0;
  state.lastHistory = now;
  updateUndoButtons();
}

// 整体替换内容之前调用，保证可以撤销回替换前
function checkpoint() {
  clearTimeout(historyTimer);
  recordHistory();
  state.undo.push(state.lastHistory);
  if (state.undo.length > 100) state.undo.shift();
  state.redo.length = 0;
  updateUndoButtons();
}

function replaceResume(text) {
  const value = normalize(JSON.parse(text)).value;
  if (!value) return;
  value.updatedAt = Date.now();
  activeDoc().resume = value;
  activeDoc().updatedAt = value.updatedAt;
  state.focusLoc = '';
  state.editLoc = '';
  // 撤销 / 重做后清理可能已失效的选中引用，防止悬空句柄
  const validIds = new Set(((value.layout && value.layout.freeItems) || []).map((x) => x.id));
  [...state.freeSelected].forEach((id) => { if (!validIds.has(id)) state.freeSelected.delete(id); });
  if (state.freeOrigLoc && !(value.layout && value.layout.blockTweaks && value.layout.blockTweaks[state.freeOrigLoc])) state.freeOrigLoc = '';
  // 基线必须和 recordHistory 用同一种格式（不含故事库），否则下一次撤销会把刚恢复的版本又压回栈里
  state.lastHistory = snapshotText(value);
  renderAll();
  persist();
  updateUndoButtons();
  if ($('tailorDlg') && $('tailorDlg').open) renderTailorDlg();
}

function undo() {
  flushHistory();
  if (!state.undo.length) return;
  state.redo.push(state.lastHistory);
  replaceResume(state.undo.pop());
}

/** 把还在 600ms 防抖里的输入先记进撤销历史：否则撤销 / 重做 / 整体替换会把刚打的字一起吞掉。 */
function flushHistory() {
  clearTimeout(historyTimer);
  recordHistory();
}

function redo() {
  flushHistory(); // 撤销后又打了字：这时重做栈已经作废（recordHistory 会清空），刚打的字不能被旧版本盖掉
  if (!state.redo.length) return;
  state.undo.push(state.lastHistory);
  replaceResume(state.redo.pop());
}

function updateUndoButtons() {
  document.querySelectorAll('[data-cmd="undo"]').forEach((b) => { b.disabled = !state.undo.length; });
  document.querySelectorAll('[data-cmd="redo"]').forEach((b) => { b.disabled = !state.redo.length; });
}

function resetHistory() {
  state.undo = [];
  state.redo = [];
  state.lastHistory = snapshotText(R());
  updateUndoButtons();
}

/** 内容指纹：不含“当前打开的是哪一份”（切换简历不算改了内容）。 */
const libSig = (text) => text.replace(/"activeId":"[^"]*"/, '"activeId":""');

/** 停止保存之后，这个窗口的内容和最后一次存下的比，是不是改过（打印、切换简历不算）。 */
function readonlyChanged() {
  if (!state.library) return false;
  try { return libSig(packLibrary(state.library)) !== (state.savedSig || ''); } catch (e) { return true; }
}

function persist() {
  clearTimeout(saveTimer);
  if (!state.library) return; // 启动时还在等本机数据库：库还没载入，什么都不写
  if (state.readonly) { state.readonlyDirty = readonlyChanged(); setSaveState(); showConflict(); return; }
  try {
    absorbStories(state.library); // 导入的、恢复的简历里如果带着故事，先收进共用故事库
    const packed = packLibrary(state.library);
    if (packed !== state.lastSavedPack) {
      STORE.setItem(LIB_KEY, packed);
      state.lastSavedPack = packed;
    }
    state.savedSig = libSig(packed);
    if (state.wsHandle && state.savedSig !== state.wsSig) { state.wsDirty = true; syncWorkspaceQuietly(); }
    state.saveFailed = false;
    state.unsaved = false;
    state.fileDirty = true;
    setSaveState();
    syncFileQuietly();
    updateStoreHint();
    renderBackupBar();
    maybeAutoHistory();
  } catch (e) {
    // 存不进去时：右上角如实写“未保存”，关窗口前会拦一下；保存到过文件的，当前这份照常写进文件
    state.saveFailed = true;
    setSaveState();
    if (state.fileHandle) { state.fileDirty = true; syncFileQuietly(); }
    if (state.wsHandle) { state.wsDirty = true; syncWorkspaceQuietly(); } // 本机存不进去，同步文件照样写（内容一定变了）
    showBanner(`本机保存失败（浏览器存储空间可能已满），最近的修改还没存进浏览器${state.fileHandle ? `（当前这份仍在写入 ${state.fileHandle.name}）` : ''}。请立即下载全部备份，再删掉不用的简历、投递记录或照片；腾出空间后会自动恢复保存。`);
  }
}

function showBanner(text) {
  $('bannerText').textContent = text;
  $('banner').classList.add('show');
}

/** 文件菜单里的存储用量、图片去重数与备份时间；空间用到七成、或一周没备份，给出提醒。 */
function updateStoreHint() {
  const bytes = storageUsage(STORE);
  const used = bytes / STORAGE_QUOTA_CHARS;
  const kb = Math.max(1, Math.round(bytes / 1024));
  let assetsN = 0;
  try {
    const raw = STORE.getItem(LIB_KEY);
    if (raw) { const p = JSON.parse(raw); if (p && p.assets) assetsN = Object.keys(p.assets).length; }
  } catch (e) { /* ignore */ }
  const last = state.prefs.lastBackupAt;
  const days = last ? Math.floor((Date.now() - last) / 86400000) : null;
  $('storeHint').textContent = `本机存储 ${kb} KB（${Math.max(1, Math.round(used * 100))}%）${assetsN ? ` · 去重图片 ${assetsN} 张` : ''} · 上次备份：${last ? (days ? `${days} 天前` : '今天') : '还没有'}`;
  // 认不出时留存的原始数据一直占着空间：有就在「文件」菜单里给出下载并清理的入口
  const corrupt = listCorrupt(STORE);
  $('corruptBtn').hidden = !corrupt.length;
  if (corrupt.length) $('corruptBtn').textContent = `下载并清理留存的原始数据（${corrupt.length} 份，约占 ${Math.max(1, Math.round(corrupt.reduce((n, c) => n + c.text.length, 0) / STORAGE_QUOTA_CHARS * 100))}%）…`;
  const stale = !last || days >= 7;
  $('fileMenuBtn').classList.toggle('dot', stale);
  $('fileMenuBtn').title = stale ? '建议下载一次全部备份' : '';
  if (used > 0.7) showBanner(`本机存储已用 ${Math.round(used * 100)}%，接近浏览器上限。请下载全部备份，再删掉不用的简历或换小一点的照片。`);
  else if ($('banner').classList.contains('show') && /存储已用/.test($('bannerText').textContent)) $('banner').classList.remove('show');
  else if (/保存失败/.test($('bannerText').textContent)) $('banner').classList.remove('show');
}

function setSaveState() {
  if (!state.library) return;
  const t = new Date(R().updatedAt || Date.now()).toLocaleTimeString('zh-CN', { hour12: false });
  const h = state.fileHandle;
  $('saveState').classList.toggle('unsaved', !!state.saveFailed || !STORE.ok || state.readonly);
  if (state.readonly) {
    $('saveState').textContent = state.readonlyDirty ? '未保存' : '已停止保存';
    $('saveState').title = state.holdRaw
      ? '本机数据有认不出的部分（或是更新版本写的），这个窗口不写入，免得把原来的数据盖掉。改过的话先下载全部备份'
      : '另一个窗口保存过修改，这个窗口不再写入，避免旧内容盖掉新内容。改过的话先下载全部备份，再点横幅上的「载入最新内容」';
    return;
  }
  if (state.saveFailed && STORE.ok) {
    $('saveState').textContent = '未保存';
    $('saveState').title = '浏览器存储空间满了，最近的修改没存下。请先下载全部备份，再删掉不用的内容';
    return;
  }
  if (!STORE.ok) {
    $('saveState').textContent = '未保存（仅本次）';
    $('saveState').title = '这个浏览器不让本机保存：关掉窗口内容就没了，请先「文件 → 下载全部备份」';
    return;
  }
  const ws = !h && state.wsHandle;
  if (ws) {
    $('saveState').textContent = `${state.wsConflict ? '同步已暂停' : state.wsNeedGrant ? '待授权' : state.wsDirty ? '待同步' : '已同步'} ${ws.name}`;
    $('saveState').classList.toggle('unsaved', !!(state.wsConflict || state.wsNeedGrant || state.saveFailed || !STORE.ok));
    $('saveState').title = `本机已自动保存；全部内容（所有简历和投递记录）会同步写入 ${ws.name}（${t}）`;
    return;
  }
  $('saveState').textContent = h
    ? `${state.fileDirty ? '待写入' : '已写入'} ${h.name}`
    : `${isNarrow() ? '' : '已保存 '}${isNarrow() ? '已保存' : t.slice(0, 5)}`;
  $('saveState').title = h ? `本机已自动保存；修改会同步写入 ${h.name}（${t}）` : `已自动保存在本机浏览器（${t}）。换电脑或清缓存前请下载备份`;
}


/* =================== 编辑事件 =================== */
function onFieldInput(ev) {
  const el = ev.target;
  if (!el.dataset || !el.dataset.path || el.tagName === 'SELECT') return;
  setPath(R(), el.dataset.path, el.value);
  // 预览重排后让这一行闪一下、保持在视野里；开始打字就收起底部提示条（它正好压在预览下半截）
  if (editorEl.contains(el)) {
    state.focusLoc = previewLocFor(el.dataset.path);
    // 备注不打印：改备注时右边那一行没变，不闪
    state.editLoc = /\.memo$/.test(el.dataset.path) ? '' : state.focusLoc;
  }
  if ($('toast').parentNode === document.body) $('toast').classList.remove('show');
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  changed(false);
}
editorEl.addEventListener('input', (ev) => {
  if (ev.target && ev.target.id === 'mdEditorText') { state.mdDraft = ev.target.value; updateMdGutter(); return; }
  if (ev.target && ev.target.id === 'freeIconSearch') {
    state.freeIconQuery = ev.target.value;
    if ($('freeIconGrid')) $('freeIconGrid').innerHTML = freeIconsGridHtml();
    return;
  }
  onFieldInput(ev);
  if (ev.target && ev.target.dataset && ev.target.dataset.path) {
    const pill = editorEl.querySelector(`.bullet-pill[data-bullet-meta="${ev.target.dataset.path}"]`);
    if (pill) {
      const c = bulletCraftInfo(ev.target.value);
      pill.className = `bullet-pill${c.cls ? ` ${c.cls}` : ''}`;
      pill.textContent = c.label;
      pill.title = c.title;
    }
  }
});
function applyFreePropInput(target) {
  if (!target || !target.dataset) return false;
  if (target.dataset.origText && state.freeOrigLoc && !refuseReadonly()) {
    if (setOrigBlockText(R(), state.freeOrigLoc, target.value)) changed(false);
    return true;
  }
  const op = target.dataset.origProp;
  if (op && state.freeOrigLoc && !refuseReadonly()) {
    const tw = getBlockTweak(R(), state.freeOrigLoc, true);
    if (!tw) return true;
    const raw = target.value;
    if (['dx', 'dy', 'w', 'fontSize', 'pad', 'borderW', 'radius'].includes(op)) {
      const n = Number(raw);
      tw[op] = raw === '' || !Number.isFinite(n) ? 0 : n;
      if (op === 'borderW' && tw.borderW > 0 && !tw.borderColor) tw.borderColor = resolveAccent(R().layout).main;
    } else {
      tw[op] = raw;
      if (op === 'borderColor' && !tw.borderW) tw.borderW = 1;
    }
    pruneBlockTweak(R(), state.freeOrigLoc);
    changed(false);
    return true;
  }
  const fp = target.dataset.freeProp;
  if (!fp || refuseReadonly()) return false;
  const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
  const id = [...state.freeSelected][0];
  const it = items.find((x) => x.id === id);
  if (!it) return true;
  const v = target.value;
  if (fp === 'x') it.x = Math.max(0, Math.min(1400, Math.round(Number(v) || 0)));
  else if (fp === 'y') it.y = Math.max(0, Math.min(2600, Math.round(Number(v) || 0)));
  else if (fp === 'rotate') it.rotate = Math.max(-180, Math.min(180, Math.round(Number(v) || 0)));
  else if (fp === 'radius') it.radius = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  else if (['fontSize', 'w', 'h'].includes(fp)) it[fp] = Math.max(2, Number(v) || it[fp]);
  else if (fp === 'strokeWidth') {
    const sw = Math.max(0, Math.min(14, Math.round(Number(v) || 0)));
    if (sw) { it.strokeWidth = sw; if (!it.stroke && it.kind !== 'path') it.stroke = resolveAccent(R().layout).main; }
    else delete it.strokeWidth;
  }
  else if (fp === 'opacity') it.opacity = Math.max(0.1, Math.min(1, Number(v) || 1));
  else it[fp] = v;
  changed(false);
  return true;
}
$('freeCanvasBar').addEventListener('click', (ev) => {
  const toolBtn = ev.target.closest('[data-ft-tool]');
  if (toolBtn) {
    state.freeTool = toolBtn.dataset.ftTool;
    applyFreeBodyMode();
    const tip = { select: '指针与框选 (V)：单击选中、拖空白框选多个、双击改字', pen: '手绘工具 (P)：在纸面按住拖动即可绘制矢量线', pan: '平移工具 (H)：按住拖动可平移画布视图' };
    toast(tip[state.freeTool] || '');
    return;
  }
  const opBtn = ev.target.closest('[data-ft-op]');
  if (opBtn && !opBtn.disabled) { runFreeOp(opBtn.dataset.ftOp); return; }
});
$('freeCanvasBar').addEventListener('change', (ev) => {
  if (ev.target && ev.target.id === 'ftSnap') { state.freeSnap = ev.target.checked; return; }
  if (ev.target && ev.target.id === 'ftGrid') { state.freeGrid = ev.target.checked; applyFreeBodyMode(); return; }
});
$('freeRightPane').addEventListener('input', (ev) => { applyFreePropInput(ev.target); });
$('freeRightPane').addEventListener('toggle', (ev) => {
  if (ev.target && ev.target.id === 'frPaperDetails') state.freePaperOpen = ev.target.open;
}, true);
$('freeRightPane').addEventListener('click', (ev) => {
  const oReset = ev.target.closest('[data-orig-reset]');
  if (oReset && !refuseReadonly()) {
    ev.stopPropagation();
    const lk = oReset.dataset.origReset;
    if (R().layout.blockTweaks) {
      delete R().layout.blockTweaks[lk];
      if (!Object.keys(R().layout.blockTweaks).length) delete R().layout.blockTweaks;
      changed(true);
      toast('已复原该原稿块的默认排版');
    }
    return;
  }
  const oJump = ev.target.closest('[data-orig-jump]');
  if (oJump) {
    state.freeSelected.clear();
    state.freeOrigLoc = oJump.dataset.origJump;
    applyFreeBodyMode();
    renderFreeRightPane();
    return;
  }
  const visBtn = ev.target.closest('[data-free-vis-id]');
  if (visBtn && !refuseReadonly()) {
    ev.stopPropagation();
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const it = items.find((x) => x.id === visBtn.dataset.freeVisId);
    if (it) { if (it.hidden) delete it.hidden; else it.hidden = true; changed(true); }
    return;
  }
  const lockBtn = ev.target.closest('[data-free-lock-id]');
  if (lockBtn && !refuseReadonly()) {
    ev.stopPropagation();
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const it = items.find((x) => x.id === lockBtn.dataset.freeLockId);
    if (it) { if (it.locked) delete it.locked; else it.locked = true; changed(true); }
    return;
  }
  const delBtn = ev.target.closest('[data-free-del-id]');
  if (delBtn) {
    ev.stopPropagation();
    state.freeSelected.clear();
    state.freeSelected.add(delBtn.dataset.freeDelId);
    runFreeOp('del');
    return;
  }
  const lay = ev.target.closest('[data-free-layer]');
  if (lay) {
    const id = lay.dataset.freeLayer;
    state.freeOrigLoc = '';
    if (ev.shiftKey) { if (state.freeSelected.has(id)) state.freeSelected.delete(id); else state.freeSelected.add(id); }
    else { state.freeSelected.clear(); state.freeSelected.add(id); }
    applyFreeBodyMode();
    renderFreeRightPane();
    return;
  }
  const osw = ev.target.closest('[data-orig-swatch]');
  if (osw && state.freeOrigLoc && !refuseReadonly()) {
    const [prop, val] = osw.dataset.origSwatch.split(':');
    const tw = getBlockTweak(R(), state.freeOrigLoc, true);
    if (tw) {
      tw[prop] = val;
      if (prop === 'borderColor' && !tw.borderW) tw.borderW = 1;
      changed(true);
    }
    return;
  }
  const ocl = ev.target.closest('[data-orig-clear]');
  if (ocl && state.freeOrigLoc && !refuseReadonly()) {
    const tw = getBlockTweak(R(), state.freeOrigLoc, false);
    if (tw) {
      const k = ocl.dataset.origClear;
      if (k === 'border') { delete tw.borderW; delete tw.borderColor; }
      else delete tw[k];
      pruneBlockTweak(R(), state.freeOrigLoc);
      changed(true);
    }
    return;
  }
  const atxt = ev.target.closest('[data-free-align-txt]');
  if (atxt && !refuseReadonly()) {
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const it = items.find((x) => x.id === [...state.freeSelected][0]);
    if (it) {
      const v = atxt.dataset.freeAlignTxt;
      if (v === 'left') delete it.align; else it.align = v;
      changed(true);
    }
    return;
  }
  const sw = ev.target.closest('[data-free-swatch]');
  if (sw && !refuseReadonly()) {
    const [prop, val] = sw.dataset.freeSwatch.split(':');
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const it = items.find((x) => x.id === [...state.freeSelected][0]);
    if (it && ['color', 'fill', 'stroke'].includes(prop)) {
      it[prop] = val;
      if (prop === 'stroke' && !it.strokeWidth) it.strokeWidth = 1.5;
      changed(true);
    }
    return;
  }
  const align = ev.target.closest('[data-free-align]');
  if (align) { alignFreeSelected(align.dataset.freeAlign); return; }
  const fop = ev.target.closest('[data-free-op]');
  if (fop && !fop.disabled) { runFreeOp(fop.dataset.freeOp); return; }
  const opBtn = ev.target.closest('[data-ft-op]');
  if (opBtn && !opBtn.disabled) { runFreeOp(opBtn.dataset.ftOp); return; }
  const pBtn = ev.target.closest('[data-free-paper]');
  if (pBtn && !refuseReadonly()) {
    const v = pBtn.dataset.freePaper;
    const l = R().layout;
    state.freePaperOpen = true;
    if (v === 'a4v') { delete l.canvasPaper; delete l.canvasW; delete l.canvasH; }
    else if (v === 'a4h') { l.canvasPaper = 'a4h'; delete l.canvasW; delete l.canvasH; }
    else { l.canvasPaper = 'custom'; l.canvasW = l.canvasW || 794; l.canvasH = l.canvasH || 1123; }
    changed(true);
    setTimeout(fitZoom, 60);
    return;
  }
  const bgBtn = ev.target.closest('[data-paper-bg]');
  if (bgBtn && !refuseReadonly()) {
    const hex = bgBtn.dataset.paperBg;
    if (hex === '#ffffff') delete R().layout.paperBg; else R().layout.paperBg = hex;
    changed(true);
    return;
  }
});
$('freeRightPane').addEventListener('change', (ev) => {
  if (refuseReadonly()) { renderFreeRightPane(); return; }
  const l = R().layout;
  if (ev.target && (ev.target.id === 'frPaperW' || ev.target.id === 'frPaperH')) {
    const cur = paperBaseSize(l);
    state.freePaperOpen = true;
    l.canvasPaper = 'custom';
    l.canvasW = Math.max(480, Math.min(1400, Math.round(Number($('frPaperW').value) || cur.w)));
    l.canvasH = Math.max(480, Math.min(2200, Math.round(Number($('frPaperH').value) || cur.h)));
    changed(true);
    setTimeout(fitZoom, 60);
  }
});
// 照片大小 / 位置的滑块：拖的时候右边跟着变（不重画左边，免得滑块被重建、拖不下去）
editorEl.addEventListener('input', (ev) => {
  const k = ev.target.dataset && ev.target.dataset.layout;
  if (!k || ev.target.type !== 'range' || refuseReadonly()) return;
  R().layout[k] = clampHalf(Number(ev.target.value), k === 'photoW' ? PHOTO.minW : 0, k === 'photoW' ? PHOTO.maxW : PHOTO.maxY);
  changed(false);
});
editorEl.addEventListener('change', (ev) => {
  if (!ev.target.dataset || ev.target.dataset.layout !== 'photoWrap' || refuseReadonly()) return;
  R().layout.photoWrap = ev.target.checked;
  changed(true);
});

/* 同一段经历的口径、证据、边界在所有副本里是同一件事（复制简历时要点 id 不变）：
 * 在这份里写完备注（离开输入框），别的副本里同一条如果还空着、或者和改之前一模一样，就一起更新；
 * 那边已经写了不一样的内容就不动，谁的字都不丢。清空不同步（免得一处误删、处处没了）。 */
editorEl.addEventListener('focusin', (ev) => {
  const el = ev.target;
  if (el.classList && el.classList.contains('memo') && el.dataset.path) state.memoBefore = { path: el.dataset.path, value: el.value };
});
editorEl.addEventListener('change', (ev) => {
  const el = ev.target;
  if (!el.classList || !el.classList.contains('memo') || !el.dataset.path) return;
  const before = state.memoBefore && state.memoBefore.path === el.dataset.path ? state.memoBefore.value : null;
  state.memoBefore = { path: el.dataset.path, value: el.value };
  const n = syncMemo(el.dataset.path, before);
  if (n) toast(`这条的备注已同步到另外 ${n} 份简历里的同一条（那边原来是空的或和这里一样）`);
});
function syncMemo(path, before) {
  if (state.readonly) return 0;
  const item = getPath(R(), path.replace(/\.memo$/, ''));
  if (!item || !item.id || !memoText(item.memo).trim()) return 0;
  let n = 0;
  const isEntry = Array.isArray(item.bullets); // 经历备注：按经历 id 找别的副本里的同一段
  lib().docs.forEach((d) => {
    if (d.id === lib().activeId) return;
    const hit = isEntry ? findEntryIn(d.resume, item.id) : findBulletIn(d.resume, item.id);
    if (!hit || hit.memo === item.memo) return;
    if (memoText(hit.memo).trim() && (before === null || hit.memo !== before)) return;
    hit.memo = item.memo;
    d.updatedAt = Date.now(); // 那一份也算改过：“我的简历”里的修改时间、合并时的新旧判断都要对
    n += 1;
  });
  if (n) persist();
  return n;
}
$('pane-jd').addEventListener('input', onFieldInput);
$('pane-prep').addEventListener('input', onFieldInput);

editorEl.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.tagName !== 'SELECT' || !el.dataset.path) return;
  if (el.dataset.path.endsWith('.logo') && el.value === '__upload') {
    state.logoTarget = el.dataset.path.replace(/\.logo$/, '');
    el.value = getPath(R(), el.dataset.path);
    $('logoInput').click();
    return;
  }
  setPath(R(), el.dataset.path, el.value);
  // 不用自定义图标了就把图也清掉：重新打开时规整也会清掉它，留着会让另一个窗口一打开就以为数据被改过
  if (el.dataset.path.endsWith('.logo') && el.value !== 'custom') setPath(R(), el.dataset.path.replace(/\.logo$/, '.logoData'), '');
  changed(el.dataset.path.endsWith('.logo'));
});

editorEl.addEventListener('focusin', (ev) => {
  endUserScroll(); // 聚焦时浏览器把输入框滚进视野：那是程序滚动，不带动右边
  const el = ev.target;
  if (el.matches && el.matches('input[data-path], textarea[data-path]')) state.lastFocusedPath = el.dataset.path;
  // 只有输入框才对应右边的某一行；上移、删除这些按钮也带着 data-path，不能因为 Tab 经过它就在右边画框
  if (el.matches && el.matches('input[data-path], textarea[data-path], select[data-path]')) highlightPreview(previewLocFor(el.dataset.path), true);
  else if (el.classList && el.classList.contains('entry-head')) highlightPreview(el.dataset.anchor, true);
});
// 经历标题行可以用键盘展开 / 收起；正文文本框支持 Ctrl+B 加粗、Ctrl+E 代码、Ctrl+Shift+H 高亮
editorEl.addEventListener('keydown', (ev) => {
  const el = ev.target;
  if (el && el.tagName === 'TEXTAREA' && el.dataset && el.dataset.path && /\.text$/.test(el.dataset.path) && (ev.ctrlKey || ev.metaKey)) {
    const k = ev.key.toLowerCase();
    const fmt = (!ev.shiftKey && k === 'b') ? 'bold' : (!ev.shiftKey && k === 'e') ? 'code' : (ev.shiftKey && k === 'h') ? 'mark' : '';
    if (fmt) { ev.preventDefault(); applyInlineFormat({ dataset: { fmt, target: el.dataset.path } }); return; }
  }
  const head = el;
  if (!(head.classList && head.classList.contains('entry-head')) || (ev.key !== 'Enter' && ev.key !== ' ')) return;
  ev.preventDefault();
  const id = head.dataset.id;
  head.click();
  const again = editorEl.querySelector(`.entry-head[data-id="${id}"]`);
  if (again) again.focus({ preventScroll: true });
});

editorEl.addEventListener('focusout', (ev) => {
  const el = ev.target;
  if (el.classList && el.classList.contains('section-title-input') && !el.value.trim()) {
    setPath(R(), el.dataset.path, '未命名分区');
    el.value = '未命名分区';
    changed(false);
  }
});

function applyInlineFormat(btn) {
  if (refuseReadonly()) return;
  const target = btn.dataset.target;
  const ta = editorEl.querySelector(`textarea[data-path="${target}"]`);
  if (!ta) return;
  const fmt = btn.dataset.fmt;
  const val = ta.value;
  const s = ta.selectionStart != null ? ta.selectionStart : val.length;
  const e = ta.selectionEnd != null ? ta.selectionEnd : val.length;
  const sel = val.slice(s, e);
  let next = val;
  let ns = s;
  let ne = e;
  if (fmt === 'bold' || fmt === 'code' || fmt === 'mark') {
    const m = fmt === 'bold' ? '**' : fmt === 'mark' ? '==' : '`';
    const ml = m.length;
    if (sel) {
      if (sel.startsWith(m) && sel.endsWith(m) && sel.length >= ml * 2) {
        const inner = sel.slice(ml, -ml);
        next = val.slice(0, s) + inner + val.slice(e);
        ns = s; ne = s + inner.length;
      } else {
        next = `${val.slice(0, s)}${m}${sel}${m}${val.slice(e)}`;
        ns = s + ml; ne = e + ml;
      }
    } else {
      const ph = fmt === 'bold' ? '关键成果' : fmt === 'mark' ? '核心指标' : '代码';
      next = `${val.slice(0, s)}${m}${ph}${m}${val.slice(e)}`;
      ns = s + ml; ne = s + ml + ph.length;
    }
  } else if (fmt === 'arrow' || fmt === 'dot') {
    const ins = fmt === 'arrow' ? ' → ' : ' · ';
    next = val.slice(0, s) + ins + val.slice(e);
    ns = s + ins.length; ne = ns;
  }
  ta.value = next;
  ta.focus();
  try { ta.setSelectionRange(ns, ne); } catch (err) { /* ignore */ }
  setPath(R(), target, next);
  state.focusLoc = previewLocFor(target);
  state.editLoc = state.focusLoc;
  autoGrow(ta);
  changed(false);
}

editorEl.addEventListener('mousedown', (ev) => {
  if (ev.target.closest && ev.target.closest('.fmt-bar button')) ev.preventDefault();
});

editorEl.addEventListener('click', async (ev) => {
  const icoCat = ev.target.closest('[data-icon-cat]');
  if (icoCat) {
    state.freeIconCat = icoCat.dataset.iconCat;
    editorEl.querySelectorAll('[data-icon-cat]').forEach((b) => b.classList.toggle('on', b.dataset.iconCat === state.freeIconCat));
    if ($('freeIconGrid')) $('freeIconGrid').innerHTML = freeIconsGridHtml();
    return;
  }
  const freeSub = ev.target.closest('[data-free-sub]');
  if (freeSub) {
    state.freeSubTab = freeSub.dataset.freeSub;
    renderEditor();
    return;
  }
  const freeDel = ev.target.closest('[data-free-del-id]');
  if (freeDel) {
    ev.stopPropagation();
    state.freeSelected.clear();
    state.freeSelected.add(freeDel.dataset.freeDelId);
    runFreeOp('del');
    return;
  }
  const freeLay = ev.target.closest('[data-free-layer]');
  if (freeLay) {
    const id = freeLay.dataset.freeLayer;
    if (ev.shiftKey) { if (state.freeSelected.has(id)) state.freeSelected.delete(id); else state.freeSelected.add(id); }
    else { state.freeSelected.clear(); state.freeSelected.add(id); }
    applyFreeBodyMode();
    renderEditor();
    return;
  }
  const freeAlign = ev.target.closest('[data-free-align]');
  if (freeAlign) { alignFreeSelected(freeAlign.dataset.freeAlign); return; }
  const freeAdd = ev.target.closest('[data-free-add]');
  if (freeAdd) { addFreeItem(freeAdd.dataset.freeAdd); return; }
  const freeIcon = ev.target.closest('[data-free-icon]');
  if (freeIcon) { addFreeItem('icon', freeIcon.dataset.freeIcon); return; }
  const freeOp = ev.target.closest('[data-free-op]');
  if (freeOp) { runFreeOp(freeOp.dataset.freeOp); return; }
  const fmtBtn = ev.target.closest('[data-fmt]');
  if (fmtBtn) {
    ev.stopPropagation();
    if (fmtBtn.dataset.fmt === 'star') { if (typeof openStarPopover === 'function') openStarPopover(fmtBtn, fmtBtn.dataset.target); return; }
    applyInlineFormat(fmtBtn);
    return;
  }
  const jumpBtn = ev.target.closest('[data-sec-jump]');
  if (jumpBtn) {
    const card = editorEl.querySelector(`[data-sec-card="${jumpBtn.dataset.secJump}"]`);
    if (card) {
      endUserScroll();
      const sticky = editorEl.querySelector('.editor-sticky');
      const offset = sticky ? sticky.offsetHeight + 8 : 8;
      const top = card.getBoundingClientRect().top - editorEl.getBoundingClientRect().top + editorEl.scrollTop - offset;
      editorEl.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      const idx = jumpBtn.dataset.secJump;
      highlightPreview(idx === 'profile' ? 'profile.name' : `sections.${idx}.title`, true);
    }
    return;
  }
  const btn = ev.target.closest('[data-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.act;
  const path = btn.dataset.path;
  const r = R();
  if (act === 'toggle-all-entries') {
    const ids = [];
    r.sections.forEach((s) => { if (s.kind === 'entries') s.entries.forEach((e) => ids.push(e.id)); });
    const anyClosed = ids.some((id) => !state.openEntries.has(id));
    if (anyClosed) ids.forEach((id) => state.openEntries.add(id));
    else ids.forEach((id) => state.openEntries.delete(id));
    renderEditor();
    return;
  }
  if (act === 'editor-mode') {
    const nextMode = btn.dataset.mode;
    if (nextMode === state.editorMode) return;
    if (state.editorMode === 'md' && state.mdDraft != null && state.mdDraft.trim() !== resumeMarkdown(r).trim()) {
      const ok = await askConfirm('Markdown 内容有未同步的改动，切回表单前先同步到简历吗？（选取消将直接切回表单并放弃草稿）', '同步并切回');
      if (ok && !applyMarkdownEditor()) return;
    }
    state.editorMode = nextMode;
    state.mdDraft = nextMode === 'md' ? resumeMarkdown(r) : null;
    renderEditor();
    syncToolbar();
    return;
  }
  if (act === 'md-apply') { applyMarkdownEditor(); return; }
  if (act === 'md-reset') { state.mdDraft = resumeMarkdown(r); renderEditor(); toast('已恢复为当前简历内容'); return; }
  if (act === 'toggle-open') {
    const id = btn.dataset.id;
    if (state.openEntries.has(id)) state.openEntries.delete(id); else state.openEntries.add(id);
    renderEditor();
    if (btn.dataset.anchor) highlightPreview(btn.dataset.anchor, true); // 展开哪段经历，右边就指到哪段
    return;
  }
  ev.stopPropagation();
  if (act === 'toggle-memo') {
    const id = btn.dataset.id;
    if (state.openMemos.has(id)) state.openMemos.delete(id); else state.openMemos.add(id);
    renderEditor();
    const memoEl = [...editorEl.querySelectorAll('textarea.memo')].find((t) => getPath(r, t.dataset.path.replace(/\.memo$/, '')).id === id);
    if (memoEl) memoEl.focus();
  } else if (act === 'dup-entry') {
    const list = getPath(r, path);
    const i = Number(btn.dataset.index);
    const src = list[i];
    if (!src) return;
    const copy = clone(src);
    copy.id = uid('e');
    copy.bullets = (copy.bullets || []).map((b) => Object.assign({}, b, { id: uid('b') }));
    list.splice(i + 1, 0, copy);
    state.openEntries.add(copy.id);
    changed(true);
    toast(`已复制「${copy.org || '该段经历'}」到下方（可撤销）`, { label: '撤销', run: () => commands.undo() });
  } else if (act === 'move') {
    const list = getPath(r, path);
    const i = Number(btn.dataset.index);
    const j = i + Number(btn.dataset.delta);
    if (j < 0 || j >= list.length) return;
    list.splice(j, 0, list.splice(i, 1)[0]);
    changed(true);
  } else if (act === 'remove') {
    const list = getPath(r, path);
    const i = Number(btn.dataset.index);
    const item = list[i];
    const isEntry = Array.isArray(item.bullets);
    const hasContent = isEntry || item.label || item.text || item.memo;
    if (hasContent && !(await askConfirm(isEntry ? `删除「${item.org || '未命名'}」及其全部要点？\n只是这一份不想放，可以用“隐藏”。（删除后可撤销）` : '删除这一条？（可撤销）', '删除'))) return;
    list.splice(i, 1);
    changed(true);
  } else if (act === 'add-item') {
    const item = { id: uid('b'), label: '', text: '', memo: '' };
    getPath(r, path).push(item);
    changed(true);
    locate(`${path}.${getPath(r, path).length - 1}.label`);
  } else if (act === 'add-entry') {
    const e = normEntry({ org: '新经历', bullets: [{ label: '', text: '' }] });
    getPath(r, path).push(e);
    state.openEntries.add(e.id);
    changed(true);
    locate(`${path}.${getPath(r, path).length - 1}.org`);
    selectAll(`${path}.${getPath(r, path).length - 1}.org`); // “新经历”整段选中：直接打字就替换掉
  } else if (act === 'import-entry') {
    openEntryImport(path);
  } else if (act === 'toggle-item') {
    const it = getPath(r, path);
    if (it.hidden) delete it.hidden; else it.hidden = true;
    changed(true);
    toast(it.hidden ? '这一条在本版隐藏：不打印、不导出，内容和备注都留着（可撤销）' : '已恢复显示');
  } else if (act === 'toggle-hidden') {
    const e = getPath(r, path);
    e.hidden = !e.hidden;
    changed(true);
    toast(e.hidden ? '已隐藏：这一份简历不显示，内容仍保留' : '已恢复显示');
  } else if (act === 'remove-section') {
    const s = r.sections[Number(btn.dataset.index)];
    if (!(await askConfirm(`删除整个「${s.title}」分区？（可撤销）`, '删除分区'))) return;
    r.sections.splice(Number(btn.dataset.index), 1);
    changed(true);
  } else if (act === 'add-section') {
    addSection(btn.dataset.kind);
    return;
  }
  if (act === 'ai-bullet') {
    openAi('bullet', path);
  } else if (act === 'photo-upload') {
    $('photoInput').click();
  } else if (act === 'photo-default') {
    // 刚点过“不放照片”：恢复的是刚才那张（自己上传的），不是内置照片
    const prev = !r.profile.photo && state.lastPhoto && state.lastPhoto.doc === activeDoc().id ? state.lastPhoto.src : '';
    r.profile.photo = prev || 'default';
    changed(true);
  } else if (act === 'photo-none') {
    if (r.profile.photo) state.lastPhoto = { doc: activeDoc().id, src: r.profile.photo };
    r.profile.photo = '';
    changed(true);
  } else if (act === 'photo-reset') {
    Object.assign(r.layout, { photoW: PHOTO.defW, photoY: 0, photoWrap: true });
    changed(true);
    toast('照片复原为标准大小、顶端对齐，正文绕开照片（可撤销）');
  }
});

function readImage(file, maxW, maxH, type) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxW / img.width, maxH / img.height);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL(type, 0.88));
      };
      img.onerror = () => reject(new Error('图片读不出来'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('文件读不出来'));
    reader.readAsDataURL(file);
  });
}

$('photoInput').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    R().profile.photo = await readImage(file, 480, 620, 'image/jpeg');
    changed(true);
  } catch (e) { toast(e.message); }
});

$('logoInput').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file || !state.logoTarget) return;
  try {
    const e = getPath(R(), state.logoTarget);
    e.logoData = await readImage(file, 128, 128, 'image/png');
    e.logo = 'custom';
    changed(true);
  } catch (err) { toast(err.message); }
});
$('freeImgInput').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const data = await readImage(file, 360, 360, 'image/png');
    addFreeItem('image', data);
    toast('已添加图片到自由画布，可直接拖拽位置与右下角缩放');
  } catch (err) { toast(err.message); }
});
$('safeGuideChk').addEventListener('change', (ev) => {
  state.safeGuide = ev.target.checked;
  applySafeGuide();
  toast(state.safeGuide ? '已显示打印页边距安全线（仅屏幕参考，不打印）' : '已隐藏页边距安全线');
});

function applyMarkdownEditor() {
  if (refuseReadonly()) return false;
  const text = ($('mdEditorText') && $('mdEditorText').value) || state.mdDraft || '';
  const res = mergeFromMarkdown(R(), text);
  if (res.reason) {
    if ($('mdEditorHint')) $('mdEditorHint').textContent = `解析失败：${res.reason}`;
    toast(`同步失败：${res.reason}`);
    return false;
  }
  flushHistory();
  activeDoc().resume = res.resume;
  state.mdDraft = resumeMarkdown(res.resume);
  changed(true);
  toast(`已同步 Markdown（${res.stats.sections} 个分区 · ${res.stats.entries} 段经历${res.preservedMemos ? ` · 已保留 ${res.preservedMemos} 处面试备注` : ''}，可撤销）`);
  return true;
}



/* =================== 命令 =================== */
let toastTimer = 0;
/** 底部提示；action = { label, run } 时带一个按钮，停留更久。 */
function toast(msg, action) {
  const t = $('toast');
  // 弹窗在浏览器的最上层，页面上的提示条会被它和遮罩盖住、按钮也点不了：有弹窗时放进最上面的弹窗里
  const host = topDialog() || document.body;
  if (t.parentNode !== host) host.appendChild(t);
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-btn">${esc(action.label)}</button>` : ''}`;
  t.classList.toggle('actionable', !!action);
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('show'); action.run(); };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 9000 : 3200);
}

function savePrefs() {
  // 助手栏的开合由 setPanel 按版式分别记（panel / panelMid），这里不覆盖
  Object.assign(state.prefs, { mask: state.mask, tab: state.tab, view: state.view, viewSet: state.viewSet, seenTips: true });
  try { STORE.setItem(PREFS_KEY, JSON.stringify(state.prefs)); } catch (e) { /* 偏好丢了无妨 */ }
}

const commands = {
  // 预览面板里：告诉用户 html 在哪、怎么把这里的内容带到浏览器里（下载备份 → 浏览器打开 → 恢复备份）
  openInBrowser: async () => {
    const path = typeof BUILT_PATH === 'string' && !/^__/.test(BUILT_PATH) ? BUILT_PATH : '';
    const pick = await askChoice('改用 Edge / Chrome 直接打开', [
      '浏览器直接打开 html 文件时地址固定，自动保存一直有效，不用再同步文件。三步把这里的内容带过去：',
      '1. 点「下载全部备份」，得到一个 JSON 文件；',
      `2. 用 Edge 或 Chrome 打开工作台：${path ? `点「复制文件位置」，粘贴到浏览器地址栏回车；或在文件资源管理器里右键它 → 打开方式。\n    ${path}\n    （这是生成时的位置；挪过就按新位置找）` : '在文件资源管理器里右键 html 文件 → 打开方式 → Microsoft Edge 或 Google Chrome；'}`,
      '3. 在那边点「文件 → 恢复备份…」选刚才的 JSON。那边还是初始内容时会直接换成备份，不会多出一份。',
      '以后都从那里打开，可以拖进浏览器收藏夹。Edge 和 Chrome 各存各的，换浏览器同样用备份带过去。',
    ].join('\n'), [...(path ? [['copy', '复制文件位置', 'primary']] : []), ['backup', '下载全部备份', path ? '' : 'primary'], ['close', '知道了']]);
    if (pick === 'copy') await copyAndTell(path, '已复制：粘贴到 Edge / Chrome 的地址栏回车就能打开。记得先下载全部备份');
    else if (pick === 'backup') commands.backup();
  },
  // 按这份 JD 调顺序：每段经历里提到 JD 技术越多的要点越靠前（项目简介留在第一条），同样相关的保持原顺序。只动顺序不动字，可撤销
  jdSort: () => {
    const r = R();
    const focus = jdFocus(r, r.target.jd);
    if (!focus.length) { toast('先在「JD」里贴上岗位描述'); return; }
    let moved = 0;
    r.sections.forEach((sec) => {
      if (sec.kind !== 'entries') return;
      sec.entries.forEach((e) => {
        const rows = e.bullets.map((b, k) => ({ b, k, n: /简介/.test(b.label) ? 99 : jdHits(b, focus).length }));
        const sorted = rows.slice().sort((x, y) => y.n - x.n || x.k - y.k);
        if (sorted.some((x, i) => x.k !== i)) { e.bullets = sorted.map((x) => x.b); moved += 1; }
      });
    });
    if (!moved) { toast('各段里和 JD 相关的要点已经在前面了'); return; }
    changed(true);
    renderAssistant();
    toast(`已调整 ${moved} 段经历的要点顺序：和 JD 相关的在前`, { label: '撤销', run: () => commands.undo() });
  },
  docs: () => { renderDocs(); $('docsDlg').showModal(); },
  docCopyCurrent: async () => {
    const name = await askText('新简历的名字（如：字节-后端版）', `${activeDoc().name}（副本）`);
    if (!name) return;
    await addDoc(name, clone(R()), true);
    renderDocs();
    toast('已复制并切换到新的一份');
  },
  docNew: async () => {
    const name = await askText('新简历的名字', '新简历');
    if (!name) return;
    // 基本信息沿用还是留空：当前这份还是没改过的示例（不是你本人的）时默认留空，免得把示例的姓名电话带进自己的简历
    const p = R().profile;
    const seedP = normalize(clone(SEED)).value.profile;
    const isSample = p.name === seedP.name && p.phone === seedP.phone && p.email === seedP.email;
    const pick = await askChoice('新简历的基本信息', `姓名、电话、邮箱、城市、照片要沿用当前这份「${p.name || '未填姓名'}」的，还是留空自己填？${isSample ? '\n当前这份还是示例内容——如果你不是示例里这个人，请选“留空”。' : ''}`,
      [['keep', '沿用当前这份', isSample ? '' : 'primary'], ['clear', '留空，我自己填', isSample ? 'primary' : ''], ['cancel', '取消']]);
    if (pick !== 'keep' && pick !== 'clear') return;
    // 按人群给骨架：分区和顺序不一样，每格写着该填什么（不填内容）；选“空白”就是原来的四个空分区
    const tpl = await askChoice('从什么样的骨架开始', '不同求职方向的简历，分区和顺序不一样。选一个最接近你的：只给分区和每格该写什么的提示（【待填：…】），不会替你编内容；没填完的格子体检会一直提醒。',
      [...Object.entries(RESUME_TEMPLATES).map(([k, t], i) => [k, t.label, i ? '' : 'primary']), ['blank', '空白（教育 / 实习 / 项目 / 技能）'], ['cancel', '取消']]);
    if (!tpl || tpl === 'cancel') return;
    await addDoc(name, blankResume(pick === 'keep', tpl === 'blank' ? '' : tpl), true);
    // 空白简历里的经历都展开：新用户一眼看到要填的格子，不用先找“展开”
    R().sections.forEach((sec) => (sec.entries || []).forEach((e) => state.openEntries.add(e.id)));
    renderEditor();
    renderDocs();
    // 新建完下一步就是填：关掉“我的简历”，光标放到姓名（留空时）
    if ($('docsDlg').open) $('docsDlg').close();
    if (pick === 'clear') locate('profile.name');
    toast(`${pick === 'keep' ? '已新建，基本信息沿用当前这份' : '已新建：从左边「基本信息」开始填'}${tpl !== 'blank' ? `；按「${RESUME_TEMPLATES[tpl].label}」的骨架，【待填：…】的格子换成你的内容` : ''}`);
  },
  open: () => openFile('open'),
  restore: () => openFile('restore'),
  wsBind: bindWorkspace,
  wsOpen: openWorkspace,
  wsGrant: grantWorkspace,
  wsOverwrite: overwriteWorkspace,
  save,
  saveAs,
  backup: () => {
    const bundle = backupBundle(state.library);
    // 本机数据有认不出的部分时，把原始数据原样夹在备份里：现在能恢复认得出的部分，新版本还能从 raw 读全
    if (state.holdRaw) bundle.raw = state.holdRaw;
    download(`简历工作台备份-${today()}.json`, JSON.stringify(bundle, null, 2), 'application/json');
    state.prefs.lastBackupAt = Date.now();
    delete state.prefs.backupSnoozeUntil;
    savePrefs();
    updateStoreHint();
    renderBackupBar();
    toast(`已开始下载备份（${state.library.docs.length} 份简历${state.library.apps.length ? `、${state.library.apps.length} 条投递记录` : ''}）。没看到下载提示的话，这个窗口可能不允许下载，请改用浏览器打开工作台`);
  },
  snoozeBackup: () => {
    state.prefs.backupSnoozeUntil = Date.now() + 7 * 86400000;
    savePrefs();
    renderBackupBar();
    toast('已推迟 7 天后再提醒备份');
  },
  dismissBackup: () => {
    state.backupDismissed = true;
    renderBackupBar();
  },
  appearance: () => openAppearanceDlg(),
  toggleTheme: () => {
    const next = document.documentElement.dataset.theme !== 'dark';
    state.prefs.themeMode = next ? 'dark' : 'light';
    state.prefs.theme = state.prefs.themeMode;
    savePrefs();
    applyAppearance(true);
  },
  tplGallery: () => {
    renderTplGallery();
    $('tplDlg').showModal();
  },
  toggleHeaderAlign: () => {
    if (refuseReadonly()) return;
    if (R().layout.headerAlign === 'center') delete R().layout.headerAlign; else R().layout.headerAlign = 'center';
    changed(false);
  },
  toggleJustify: () => {
    if (refuseReadonly()) return;
    if (R().layout.justify) delete R().layout.justify; else R().layout.justify = true;
    changed(false);
  },
  customCss: () => {
    $('cssInput').value = R().layout.customCss || '';
    $('cssError').textContent = '';
    $('cssDlg').showModal();
    $('cssInput').focus();
  },
  toggleAnnotate: () => {
    state.annotate = !state.annotate;
    syncToolbar();
    renderAnnotations();
    if (state.tab === 'lint') renderLint(state.lastIssues || []);
    toast(state.annotate ? '已在预览原稿右侧标出体检批注编号：点击编号可跳回对应问题（打印与导出不带）' : '已隐藏预览批注');
  },
  reportHtml: () => {
    const issues = state.lastIssues && state.lastIssues.length ? state.lastIssues : lintResume(R(), { fill: state.fill, mask: false, geom: state.geom });
    const history = activeDoc() ? getScoreHistory(activeDoc().id) : [];
    const html = diagnosticReportHtml(R(), { mask: state.mask, issues, fill: state.fill, geom: state.geom, avail: lib().avail, history });
    download(`简历体检报告-${fileBase()}.html`, html, 'text/html');
    toast(`已导出离线体检诊断报告（${state.mask ? '已脱敏' : '未脱敏，分享前注意隐私'}）`);
  },
  wordDoc: async () => {
    if (!(await ensureMdSynced(false))) return;
    download(exportName('doc'), wordDocHtml(R(), { mask: state.mask }), 'application/msword;charset=utf-8');
    toast('已导出 Word 兼容版（.doc）：可用 Word 或 WPS 直接打开编辑');
  },
  exportSvg: async () => {
    if (!(await ensureMdSynced(false))) return;
    const bs = paperBaseSize(R().layout);
    const sh = iframe.contentDocument && iframe.contentDocument.querySelector('.sheet');
    const h = Math.max(bs.h, Math.min(3600, sh ? Math.ceil(sh.scrollHeight) : (iframe.offsetHeight || bs.h)));
    const svg = resumeSvgMarkup(R(), previewOpts({ css: ASU_CSS }), bs.w, h);
    download(exportName('svg'), svg, 'image/svg+xml;charset=utf-8');
    toast(`已导出矢量 SVG 简历图片（${bs.w}×${h}）`);
  },
  exportPng: async () => {
    if (state._pngBusy) return;
    if (!(await ensureMdSynced(false))) return;
    state._pngBusy = true;
    const bs = paperBaseSize(R().layout);
    const w = bs.w;
    const sh = iframe.contentDocument && iframe.contentDocument.querySelector('.sheet');
    const h = Math.max(bs.h, Math.min(3600, sh ? Math.ceil(sh.scrollHeight) : (iframe.offsetHeight || bs.h)));
    const svg = resumeSvgMarkup(R(), previewOpts({ css: ASU_CSS }), w, h);
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    img.onload = () => {
      try {
        const scale = w * h * 4 > 16000000 ? 1.5 : 2;
        const c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = R().layout.paperBg || '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);
        c.toBlob((blob) => {
          state._pngBusy = false;
          if (!blob) { toast('PNG 生成失败，请改用「导出 PDF」或「矢量 SVG」'); return; }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = exportName('png');
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          toast(`已导出高清 PNG 图片（${c.width}×${c.height}）`);
        }, 'image/png');
      } catch (e) {
        state._pngBusy = false;
        URL.revokeObjectURL(url);
        toast('浏览器限制了画布图片导出，已改为导出矢量 SVG');
        commands.exportSvg();
      }
    };
    img.onerror = () => { state._pngBusy = false; URL.revokeObjectURL(url); toast('PNG 渲染失败，请尝试导出 PDF 或 SVG'); };
    img.src = url;
  },
  toggleEditor: () => {
    state.editorCollapsed = !state.editorCollapsed;
    document.body.classList.toggle('editor-collapsed', state.editorCollapsed);
    syncToolbar();
    setTimeout(fitZoom, 0);
    toast(state.editorCollapsed ? '已收起左侧编辑区：双击纸面文字仍可直接修改' : '已展开左侧编辑区');
  },
  togglePaperMode: () => {
    if (refuseReadonly()) return;
    if (R().layout.paperMode === 'long') delete R().layout.paperMode; else R().layout.paperMode = 'long';
    changed(false);
    toast(R().layout.paperMode === 'long' ? '已切换为「无限长纸」模式（不按 A4 截断，适合长图浏览与 PNG 导出）' : '已恢复「A4 分页」标准打印模式');
  },
  toggleLang: () => {
    if (refuseReadonly()) return;
    if (R().layout.lang === 'en') delete R().layout.lang; else R().layout.lang = 'en';
    changed(false);
    toast(R().layout.lang === 'en' ? '已切换为英文简历排版模式（Present 日期、英文冒号与西文字体栈）' : '已切换回中文简历排版模式');
  },
  typoModal: () => { renderTypoDlg(); $('typoDlg').showModal(); },
  iconModal: () => { renderIconDlg(); $('iconDlg').showModal(); },
  insights: () => { renderInsightsDlg(); $('insightsDlg').showModal(); },
  saveStylePreset: async () => {
    const name = await askText('给这套样式起个名字（如：社招墨绿时间轴）', `${TEMPLATES[R().layout.template || 'asu'].label} · ${resolveAccent(R().layout).label}`);
    if (!name) return;
    const l = R().layout;
    const snap = {};
    ['template', 'accent', 'accentHex', 'textColor', 'font', 'fontSize', 'density', 'lineHeight', 'justify', 'headerAlign', 'headerStyle', 'typo', 'marginT', 'marginB', 'marginX'].forEach((k) => {
      if (l[k] !== undefined) snap[k] = clone(l[k]);
    });
    const list = loadStylePresets().filter((x) => x.name !== name);
    list.unshift({ name, color: resolveAccent(l).main, layout: snap });
    saveStylePresets(list);
    renderStylePresets();
    toast(`已保存样式预设「${name}」，随时可在模板画廊顶部一键套用`);
  },
  toggleZen: () => {
    state.zen = !state.zen;
    document.body.classList.toggle('zen-mode', state.zen);
    syncToolbar();
    setTimeout(fitZoom, 0);
    toast(state.zen ? '已进入专注模式：右侧助手栏已隐藏（再次点击「专注」恢复）' : '已退出专注模式');
  },
  manualSnap: () => { if (typeof manualSnapshot === 'function') manualSnapshot(); },
  diagnostics: () => openDiagnostics(),
  syncProfileAll: async () => {
    if (refuseReadonly()) return;
    const total = state.library.docs.length;
    if (total < 2) { toast('目前只有 1 份简历，无需跨版本同步'); return; }
    const pick = await askChoice(
      `同步「${activeDoc().name}」的基本信息到其余 ${total - 1} 份简历`,
      '换手机号、更新 GitHub 主页或换新证件照时，不用逐份打开修改。\n请选择要同步的字段范围：',
      [
        ['basic', '同步联系信息与证件照（保留各版求职方向）', 'primary'],
        ['all', '连同「求职方向」与「技术定位」一并同步'],
        ['cancel', '取消'],
      ]
    );
    if (!pick || pick === 'cancel') return;
    const res = syncProfileToDocs(state.library, state.library.activeId, {
      contact: true,
      photo: true,
      identity: pick === 'all',
      focus: pick === 'all',
    });
    if (!res.updatedDocs) { toast('其余版本的这些字段已经和当前简历一致'); return; }
    persist();
    if ($('docsDlg') && $('docsDlg').open) renderDocs();
    toast(`已同步到 ${res.updatedDocs} 份简历（共更新 ${res.changedFields} 项字段）`);
  },
  atsSim: openAtsSim,
  cmdPalette: openCmdPalette,
  tour: startTour,
  history: openHistory,
  recordApp,
  agendaIcs: () => {
    const items = upcomingRounds(state.library.apps, localDay(Date.now()), 60);
    if (!items.length) { toast('60 天内没有约好的面试'); return; }
    download(`面试日程-${today()}.ics`, roundsIcs(items), 'text/calendar');
    toast(`已导出 ${items.length} 场面试：用手机或电脑的日历打开这个文件就能加上（填了时间的提前 30 分钟提醒）`);
  },
  corruptExport: async () => {
    const list = listCorrupt(STORE);
    if (!list.length) { toast('没有留存的原始数据'); return; }
    list.forEach((c, i) => download(`简历工作台-留存的原始数据-${i + 1}.json`, c.text, 'application/json'));
    if (await askConfirm(`已下载 ${list.length} 份留存的原始数据（「文件 → 恢复备份」能读回认得出的部分）。\n确认文件已经保存好了，就从浏览器里删掉它们、腾出空间？`, '删掉', false)) {
      list.forEach((c) => { try { STORE.removeItem(c.key); } catch (e) { /* 删不掉就留着 */ } });
      updateStoreHint();
      toast('已清理留存的原始数据');
    }
  },
  appsCsv: () => { download(`投递记录-${today()}.csv`, appsCsv(state.library.apps), 'text/csv'); toast('已导出投递记录表格（Excel 可直接打开）'); },
  practice: startPractice,
  bankPaste: () => openBankPaste(),
  bankApply: () => bankApply(),
  practiceDrills: () => { if (!$('practiceDlg').open) { showHelper(); setTab('prep'); savePrefs(); renderAssistant(); } startPractice({ drills: '*' }); },
  practiceDrillsJd: () => { if (!$('practiceDlg').open) { showHelper(); setTab('prep'); savePrefs(); renderAssistant(); } startPractice({ drills: prepJd().jd ? 'jd' : '*' }); },
  aiResume: () => openAi('resume'),
  aiCopy,
  aiApply,
  importOpen: openImport,
  pdfCheck: () => openPdfCheck(),
  importApply,
  reload: () => location.reload(),
  importLedger: () => $('ledgerInput').click(),
  find: openFind,
  quickNote: () => openQuickNote(),
  noteApply,
  reloadPreview: () => {
    $('previewCanvas').querySelectorAll('.preview-broken').forEach((n) => n.remove());
    mountPreview();
    toast('已重新加载预览');
  },
  introDraft1: () => introDraftCmd(1),
  introDraft3: () => introDraftCmd(3),
  introTimer1: () => introTimerCmd(1),
  rehearse1: () => openRehearse(introRehearseOpts(1)),
  rehearse3: () => openRehearse(introRehearseOpts(3)),
  introTimer3: () => introTimerCmd(3),
  undo,
  redo,
  autofit: autoFit,
  quickTailor: () => { renderTailorDlg(); if (!$('tailorDlg').open) $('tailorDlg').showModal(); },
  polishText: () => {
    if (refuseReadonly()) return;
    const r = R();
    const cleaned = polishResumeText(r);
    let lintFixed = 0;
    for (let pass = 0; pass < 3; pass += 1) {
      const issues = lintResume(r, { fill: state.fill, mask: state.mask, geom: state.geom }).filter((i) => i.fix);
      const touched = new Set();
      let step = 0;
      issues.forEach((it) => {
        if (touched.has(it.fix.loc) || getPath(r, it.fix.loc) !== it.fix.before) return;
        setPath(r, it.fix.loc, it.fix.after);
        touched.add(it.fix.loc);
        step += 1;
        lintFixed += 1;
      });
      if (!step) break;
    }
    const total = cleaned + lintFixed;
    if (!total) { toast('正文排版已经很规整，无需清洗'); return; }
    changed(true);
    toast(`已清洗 ${total} 处标点/空格/格式瑕疵（未改动任何数字与事实，Ctrl+Z 可撤销）`, { label: '撤销', run: () => commands.undo() });
  },
  mask: () => { state.mask = !state.mask; savePrefs(); syncToolbar(); schedulePreview(); renderReview(); toast(state.mask ? '已脱敏：预览和导出隐去姓名、电话、邮箱、照片、主页' : '已关闭脱敏'); },
  // HR 视角：预览里没加粗的正文淡掉（只改屏幕显示，打印、导出不受影响）
  skim: () => {
    state.skim = !state.skim;
    applySkim();
    syncToolbar();
    renderAssistant();
    // 打开时要看得到预览：单栏（窄屏）切到预览；两栏时助手是盖在预览上的抽屉，收起它
    if (state.skim && layoutMode() === 'narrow') setView('preview');
    else if (state.skim && layoutMode() === 'mid' && !$('panel').classList.contains('collapsed')) setPanel(false, false);
    toast(state.skim ? 'HR 视角：没加粗的正文淡掉了，剩下的就是 HR 第一眼读到的。打印、导出不受影响' : '已退出 HR 视角');
  },
  pdf: exportPdf,
  printAnyway: () => { $('reviewDlg').close(); printNow(); },
  html: async () => { if (!(await ensureMdSynced(false))) return; download(exportName('html'), documentHtml(R(), previewOpts({ locatable: false, guide: false })), 'text/html'); toast('已导出单文件 HTML'); },
  md: async () => { if (!(await ensureMdSynced(false))) return; download(exportName('md'), resumeMarkdown(R(), { mask: state.mask }), 'text/markdown'); toast('已导出 Markdown'); },
  plainTxt: async () => { if (!(await ensureMdSynced(false))) return; download(exportName('txt'), resumePlainText(R(), { mask: state.mask }), 'text/plain;charset=utf-8'); toast('已导出纯文本简历（.txt，无 Markdown 符号）'); },
  offerCompare: () => { if (typeof openOfferCompare === 'function') openOfferCompare(); },
  prepMd: () => { download(`${exportFileName(R())}-面试准备稿.md`, prepMarkdown(), 'text/markdown'); toast('已导出面试准备稿（含备注，只给自己看）'); },
  copyPrep: async () => { await copyAndTell(prepMarkdown(), '已复制面试准备稿'); },
  help: () => $('helpDlg').showModal(),
  closeDlg: () => document.querySelectorAll('dialog[open]').forEach((d) => d.close()),
  // 只关按钮所在的那一层（例如从投递记录里打开的对比窗）
  closeTop: (btn) => { const d = btn && btn.closest ? btn.closest('dialog') : null; if (d) d.close(); },
  printView: async () => {
    if (await printBlockedHere()) return;
    const w = $('viewFrame').contentWindow;
    w.document.title = safeFileName($('viewTitle').textContent);
    w.focus();
    w.print();
  },
  togglePanel: (save = true) => setPanel($('panel').classList.contains('collapsed'), save !== false),
};

document.addEventListener('click', (ev) => {
  if (!ev.target.closest('#colorPopover') && !ev.target.closest('#colorTriggerBtn')) closeColorPopover();
  if (!ev.target.closest('#starPopover') && !ev.target.closest('[data-fmt="star"]') && typeof closeStarPopover === 'function') closeStarPopover();
  // 在菜单里调下拉框、点说明文字时不收起菜单
  if (ev.target.closest('.menu') && !ev.target.closest('[data-cmd]')) return;
  const menuBtn = ev.target.closest('[data-menu]');
  document.querySelectorAll('.menu.open').forEach((m) => { if (!menuBtn || m.id !== menuBtn.dataset.menu) m.classList.remove('open'); });
  if (menuBtn) { const m = $(menuBtn.dataset.menu); m.classList.toggle('open'); if (m.classList.contains('open')) fitMenu(m); return; }
  const b = ev.target.closest('[data-cmd]');
  if (b && !b.disabled && commands[b.dataset.cmd]) commands[b.dataset.cmd](b);
});

/** 菜单别超出窗口：靠右的按钮（窄屏的「⋯」）弹出的菜单改成右对齐，还不够就贴着窗口左边。 */
function fitMenu(m) {
  m.style.left = '';
  m.style.right = '';
  const r = m.getBoundingClientRect();
  if (r.right <= window.innerWidth - 6) return;
  m.style.left = 'auto';
  m.style.right = '0';
  const r2 = m.getBoundingClientRect();
  if (r2.left < 6) m.style.right = `${r2.left - 6}px`;
}

/* 弹窗按打开先后排：Esc 关最上面那个。按 DOM 顺序取“最后一个”会关错——
   在投递记录里点「面完速记」、在历史版本里点「对比」，上面那个在 DOM 里反而靠前。 */
const dialogOrder = [];
document.querySelectorAll('dialog').forEach((d) => {
  const show = d.showModal.bind(d);
  d.showModal = () => { show(); const i = dialogOrder.indexOf(d); if (i >= 0) dialogOrder.splice(i, 1); dialogOrder.push(d); };
  d.addEventListener('close', () => {
    const i = dialogOrder.indexOf(d);
    if (i >= 0) dialogOrder.splice(i, 1);
    if (d.contains($('toast'))) document.body.appendChild($('toast')); // 提示条还在显示的话，挪回页面上继续显示
  });
});
function topDialog() {
  for (let i = dialogOrder.length - 1; i >= 0; i -= 1) if (dialogOrder[i].open) return dialogOrder[i];
  return [...document.querySelectorAll('dialog[open]')].pop() || null;
}

const composing = (ev) => ev.isComposing || ev.keyCode === 229; // 输入法还在选字：Esc / Enter 是给输入法的

function onKey(ev) {
  if (ev.key === 'Escape') {
    if (composing(ev)) return;
    if ($('tourLayer') && $('tourLayer').classList.contains('open')) { ev.preventDefault(); closeTour(); return; }
    closeColorPopover();
    if (typeof closeStarPopover === 'function') closeStarPopover();
    const menus = [...document.querySelectorAll('.menu.open')];
    menus.forEach((m) => m.classList.remove('open'));
    // 弹窗一律可以用 Esc 关掉（查找、投递记录、说明…），不用去摸右上角
    const dlg = topDialog();
    if (dlg) { ev.preventDefault(); dlg.close(); }
    // 没有弹窗、菜单时：中等宽度下盖在预览上的助手抽屉也用 Esc 收起
    else if (!menus.length && closeDrawer()) ev.preventDefault();
  }
  const mod = ev.ctrlKey || ev.metaKey;
  if (mod && !ev.shiftKey && (ev.key === 'k' || ev.key === 'K')) { ev.preventDefault(); openCmdPalette(); return; }
  if (mod && !ev.shiftKey && (ev.key === 'f' || ev.key === 'F')) { ev.preventDefault(); openFind(); return; }
  if (mod && ev.shiftKey && (ev.key === 't' || ev.key === 'T')) { ev.preventDefault(); commands.appearance(); return; }
  if (mod && ev.shiftKey && (ev.key === 'm' || ev.key === 'M')) {
    ev.preventDefault();
    ensureMdSynced(true).then((ok) => {
      if (!ok) return;
      state.editorMode = state.editorMode === 'md' ? 'form' : 'md';
      state.mdDraft = state.editorMode === 'md' ? resumeMarkdown(R()) : null;
      renderEditor();
      syncToolbar();
    });
    return;
  }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  // ? 随时看快捷键说明（在输入框里打问号不算）
  if (!mod && ev.key === '?' && !typing && !document.querySelector('dialog[open]')) { ev.preventDefault(); commands.help(); return; }
  if (!mod) return;
  const key = ev.key.toLowerCase();
  if (isNarrow() && ['1', '2', '3'].includes(ev.key)) {
    ev.preventDefault();
    setView(['edit', 'preview', 'helper'][Number(ev.key) - 1]);
    return;
  }
  if (key === 's') { ev.preventDefault(); save(); }
  else if (key === 'p') { ev.preventDefault(); exportPdf(); }
  else if (!typing && key === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); }
  else if (!typing && (key === 'y' || (key === 'z' && ev.shiftKey))) { ev.preventDefault(); redo(); }
}
document.addEventListener('keydown', onKey);

window.addEventListener('resize', fitZoom);
window.addEventListener('beforeunload', (ev) => {
  if (!state.library) return; // 启动还没载完就关：什么都不写，免得把空库写进去
  // 另一个窗口的数据更新，关闭时不能回写旧内容；但这个窗口之后又改过的话，先问一句，给下载备份的机会
  if (state.readonly) { if (state.readonlyDirty || readonlyChanged()) { ev.preventDefault(); ev.returnValue = ''; } return; }
  let saved = STORE.ok;
  try { saveLibrary(STORE, state.library); } catch (e) { saved = false; }
  // 最后一次也存不进去（空间满、或这个浏览器不让存）：让浏览器弹“确定要离开吗”，给用户下载备份的机会
  if (!saved && (state.saveFailed || !STORE.ok)) { ev.preventDefault(); ev.returnValue = ''; }
});

