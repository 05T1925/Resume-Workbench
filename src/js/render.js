/* render.js — 按 ASu 单栏模板生成简历 HTML，以及 Markdown / 纯文本导出。依赖 core.js。 */

const PX_PER_MM = 96 / 25.4;
const PRINTABLE_MM = 297 - 7 - 8; // ASu 默认 @page 上 7mm、下 8mm；按这份的页边距算用 printableMm(layout)

/** 页边距（mm）：版式里没有这几项的旧数据按 ASu 默认 7 / 8 / 10。 */
function pageBox(layout) {
  const l = layout || {};
  const v = (k, m) => (Number.isFinite(l[k]) ? l[k] : m.def);
  return { t: v('marginT', MARGIN.t), b: v('marginB', MARGIN.b), x: v('marginX', MARGIN.x) };
}
/** A4 一页里能排内容的高度（mm）。 */
function printableMm(layout) {
  const m = pageBox(layout);
  return 297 - m.t - m.b;
}

function photoSrc(photo, assets) {
  if (!photo) return '';
  return photo.startsWith('data:') ? photo : assets.photo;
}

function logoSrc(entry, assets) {
  if (entry.logo === 'custom') return entry.logoData;
  return assets.logos[entry.logo] || '';
}

// loc 属性让预览里的元素能定位回编辑器字段；导出时不带
function locAttr(on, path) {
  return on ? ` data-loc="${path}"` : '';
}

function entryHtml(e, base, assets, loc, lang) {
  const colon = lang === 'en' ? ': ' : '：';
  const logo = logoSrc(e, assets);
  const bullets = e.bullets.map((b, k) => ({ b, k })).filter(({ b }) => shownItem(b));
  let html = `<div class="company"${locAttr(loc, `${base}.org`)}>${logo ? `<img class="company-logo" src="${logo}" alt="">` : ''}<div class="company-name">${esc(e.org)}${e.role ? ` · ${esc(e.role)}` : ''}</div><div class="company-meta">${esc(dateText(e, lang))}</div></div>`;
  if (e.note) html += `<div class="edu-line"${locAttr(loc, `${base}.note`)}>${richHtml(e.note)}</div>`;
  if (e.subtitle || bullets.length) {
    html += '<article class="project">';
    if (e.subtitle) html += `<div class="project-title"${locAttr(loc, `${base}.subtitle`)}>${esc(e.subtitle).replace(/\s\|\s/g, '　|　')}</div>`;
    if (bullets.length) {
      html += `<ul>${bullets.map(({ b, k }) => `<li${locAttr(loc, `${base}.bullets.${k}.text`)}>${b.label ? `<strong>${esc(b.label)}${colon}</strong>` : ''}${richHtml(b.text)}</li>`).join('')}</ul>`;
    }
    html += '</article>';
  }
  return html;
}

function sectionHtml(s, si, assets, loc, lang) {
  const colon = lang === 'en' ? ': ' : '：';
  const title = `<h2 class="section-title"${locAttr(loc, `sections.${si}.title`)}>${esc(s.title)}</h2>`;
  if (s.kind === 'lines') {
    const lines = s.lines.map((l, k) => ({ l, k })).filter(({ l }) => shownItem(l));
    if (!lines.length) return '';
    return `<section class="section">${title}${lines.map(({ l, k }) => `<div class="skills-line"${locAttr(loc, `sections.${si}.lines.${k}.text`)}>${l.label ? `<strong>${esc(l.label)}${colon}</strong>` : ''}${richHtml(l.text)}</div>`).join('')}</section>`;
  }
  // 还什么都没填的经历（新建空白简历里的那段教育经历）不画：不然预览里是一条空的灰带
  const filled = (e) => !!(e.org || e.role || e.start || e.end || e.note || e.subtitle || e.bullets.some(shownItem));
  const entries = s.entries.map((e, j) => ({ e, j })).filter(({ e }) => !e.hidden && filled(e));
  if (!entries.length) return '';
  return `<section class="section">${title}${entries.map(({ e, j }) => entryHtml(e, `sections.${si}.entries.${j}`, assets, loc, lang)).join('')}</section>`;
}

function headerHtml(p, assets, loc, layout) {
  const hStyle = resolveHeaderStyle(layout);
  const lang = layout && layout.lang === 'en' ? 'en' : 'zh';
  const photo = photoSrc(p.photo, assets);
  const grip = loc ? '<span class="photo-grip" title="拖这里改照片大小"></span>' : '';
  const slot = photo ? `<div class="profile-photo-slot has-photo"${locAttr(loc, 'profile.photo')}${loc ? ' title="拖动可上下移动照片；拖左下角的小方块改大小；单击跳到左边的照片设置"' : ''}><img src="${photo}" alt="证件照" draggable="false">${grip}</div>` : '';
  if (hStyle === 'compact' || hStyle === 'inline') {
    const pLbl = lang === 'en' ? 'Tel: ' : '电话：';
    const eLbl = lang === 'en' ? 'Email: ' : '邮箱：';
    const seg1 = [];
    if (p.phone || p.email || p.city) {
      const c = [];
      if (p.phone) c.push(`${pLbl}${esc(p.phone)}`);
      if (p.email) c.push(`${eLbl}<span class="meta-email">${esc(p.email)}</span>`);
      if (p.city) c.push(esc(p.city));
      seg1.push(`<span class="meta-seg"${locAttr(loc, 'profile.phone')}>${c.join('<span class="separator">|</span>')}</span>`);
    }
    if (p.identity) seg1.push(`<span class="meta-seg"${locAttr(loc, 'profile.identity')}>${esc(p.identity)}</span>`);
    const seg2 = [];
    if (p.focus) seg2.push(`<span class="meta-seg"${locAttr(loc, 'profile.focus')}>${esc(p.focus)}</span>`);
    if (p.homepage) seg2.push(`<span class="meta-seg"${locAttr(loc, 'profile.homepage')}>${richHtml(p.homepage)}</span>`);
    if (hStyle === 'inline') {
      const allSegs = seg1.concat(seg2);
      const inlineMeta = allSegs.length ? `<div class="meta-inline">${allSegs.join('<span class="separator">|</span>')}</div>` : '';
      return `<header class="header-grid header-inline${photo ? '' : ' no-photo'}">${slot}<div class="header-text"><div class="header-inline-row"><h1${locAttr(loc, 'profile.name')}>${esc(p.name)}</h1>${inlineMeta}</div></div></header>`;
    }
    const line1 = seg1.length ? `<div class="meta-row meta-compact-line">${seg1.join('<span class="separator">|</span>')}</div>` : '';
    const line2 = seg2.length ? `<div class="meta-row meta-compact-sub">${seg2.join('<span class="separator">|</span>')}</div>` : '';
    return `<header class="header-grid header-compact${photo ? '' : ' no-photo'}">${slot}<div class="header-text"><h1${locAttr(loc, 'profile.name')}>${esc(p.name)}</h1>${line1}${line2}</div></header>`;
  }
  const contacts = [];
  if (p.phone) contacts.push(`<img class="meta-icon" src="${assets.icons.phone}" alt=""><span>${esc(p.phone)}</span>`);
  if (p.email) contacts.push(`<img class="meta-icon" src="${assets.icons.envelope}" alt=""><span>${esc(p.email)}</span>`);
  if (p.city) contacts.push(`<span>${esc(p.city)}</span>`);
  let meta = contacts.length ? `<div class="meta-row"${locAttr(loc, 'profile.phone')}>${contacts.join('<span class="separator">|</span>')}</div>` : '';
  if (p.identity) meta += `<div class="meta-row"${locAttr(loc, 'profile.identity')}><img class="meta-icon" src="${assets.icons.user}" alt=""><strong>${esc(p.identity)}</strong></div>`;
  if (p.focus) meta += `<div class="meta-row"${locAttr(loc, 'profile.focus')}><img class="meta-icon" src="${assets.icons.star}" alt=""><strong>${esc(p.focus)}</strong></div>`;
  if (p.homepage) meta += `<div class="meta-row"${locAttr(loc, 'profile.homepage')}><img class="meta-icon" src="${assets.icons.github}" alt=""><span>${richHtml(p.homepage)}</span></div>`;
  return `<header class="header-grid${photo ? '' : ' no-photo'}">${slot}<div class="header-text"><h1${locAttr(loc, 'profile.name')}>${esc(p.name)}</h1>${meta}</div></header>`;
}

function densityAttrs(density) {
  if (density === 'ultra') return ' data-fit-spacing="ultra" data-fit-lh="ultra"';
  if (density === 'compact') return ' data-fit-spacing="tight" data-fit-lh="tight"';
  if (density === 'relaxed') return ' data-density="relaxed"';
  return '';
}

/** 自由画布叠加层：支持置于正文后方（behind）与正文前方两层；隐藏元素不输出；打印与导出完整保留。 */
function freeLayerHtml(layout, loc, behindOnly) {
  const items = (layout && Array.isArray(layout.freeItems) ? layout.freeItems : [])
    .filter((it) => !it.hidden && (!!it.behind === !!behindOnly));
  if (!items.length) return '';
  const ac = resolveAccent(layout);
  const bodyInk = layout.textColor || '#151515';
  const cls = behindOnly ? 'free-layer-bg' : 'free-layer';
  const handlesHtml = loc
    ? '<span class="fl-h nw" data-fl-dir="nw"></span><span class="fl-h n" data-fl-dir="n"></span><span class="fl-h ne" data-fl-dir="ne"></span><span class="fl-h e" data-fl-dir="e"></span><span class="fl-h se" data-fl-dir="se"></span><span class="fl-h s" data-fl-dir="s"></span><span class="fl-h sw" data-fl-dir="sw"></span><span class="fl-h w" data-fl-dir="w"></span><span class="fl-rot" data-fl-rot="1" title="拖动旋转（按住 Shift 按 15° 吸附）"></span>'
    : '';
  return `<div class="${cls}">${items.map((it) => {
    const style = [`left:${it.x}px`, `top:${it.y}px`, `width:${it.w}px`, `height:${it.h}px`, `opacity:${it.opacity != null ? it.opacity : 1}`];
    const tf = [];
    if (it.rotate) tf.push(`rotate(${it.rotate}deg)`);
    if (it.flipX || it.flipY) tf.push(`scale(${it.flipX ? -1 : 1},${it.flipY ? -1 : 1})`);
    if (tf.length) style.push(`transform:${tf.join(' ')}`);
    const col = it.color || (it.kind === 'heading' ? ac.main : bodyInk);
    const fill = it.fill || (['band', 'rect', 'circle', 'triangle'].includes(it.kind) ? ac.soft : it.kind === 'line' ? ac.main : it.kind === 'expCard' || it.kind === 'dualCol' || it.kind === 'table' ? '#ffffff' : 'transparent');
    const stroke = it.stroke || (['rect', 'circle', 'triangle'].includes(it.kind) ? ac.main : ['expCard', 'dualCol', 'table'].includes(it.kind) ? '#d8dde6' : '');
    const bStyle = it.dashed ? 'dashed' : 'solid';
    const bWidth = it.strokeWidth || 1.5;
    if (it.align) style.push(`text-align:${it.align}`);
    if (it.italic) style.push('font-style:italic');
    if (it.underline) style.push('text-decoration:underline');
    let inner = '';
    if (it.kind === 'text' || it.kind === 'heading') {
      const fw = it.bold ? 700 : (it.kind === 'heading' ? 700 : 400);
      style.push(`color:${col}`, `font-size:${it.fontSize || (it.kind === 'heading' ? 18 : 12)}px`, `font-weight:${fw}`);
      if (fill && fill !== 'transparent') style.push(`background:${fill}`, `border-radius:${it.radius || 4}px`, 'padding:4px 8px');
      if (stroke) style.push(`border:${bWidth}px ${bStyle} ${stroke}`, `border-radius:${it.radius || 4}px`, 'padding:4px 8px');
      inner = `<div class="fl-txt" data-fl-field="text">${richHtml(it.text || (it.kind === 'heading' ? '自定义标题' : '双击就地编辑文字'))}</div>`;
    } else if (it.kind === 'expCard') {
      style.push(`background:${fill}`, `border-radius:${it.radius || 6}px`, `border:${it.strokeWidth || 1}px ${bStyle} ${stroke || '#d8dde6'}`, `border-left:3px solid ${ac.main}`, 'padding:7px 10px', `color:${col}`, `font-size:${it.fontSize || 11.5}px`);
      inner = `<div class="fl-card"><div class="fl-card-hd"><b data-fl-field="text">${esc(it.text || '公司 / 项目名称 · 岗位角色')}</b><span data-fl-field="subtext">${esc(it.subtext || '2026.03 - 2026.06')}</span></div><div class="fl-card-bd" data-fl-field="col2">${richHtml(it.col2 || '核心动作与量化成果：双击可直接修改这一段内容')}</div></div>`;
    } else if (it.kind === 'dualCol') {
      style.push(`background:${fill}`, `border-radius:${it.radius || 6}px`, `border:${it.strokeWidth || 1}px ${bStyle} ${stroke || '#d8dde6'}`, 'padding:7px 10px', `color:${col}`, `font-size:${it.fontSize || 11.5}px`);
      inner = `<div class="fl-dual"><div class="fl-col" data-fl-field="text">${richHtml(it.text || '**左栏标题**\n填写要点或技能信息')}</div><div class="fl-col" data-fl-field="col2">${richHtml(it.col2 || '**右栏标题**\n填写补充指标或证书')}</div></div>`;
    } else if (it.kind === 'table') {
      const rows = Math.max(1, it.rows || 3);
      const cols = Math.max(1, it.cols || 2);
      const cells = Array.isArray(it.cells) ? it.cells : [];
      style.push(`background:${fill}`, `border-radius:${it.radius || 4}px`, `color:${col}`, `font-size:${it.fontSize || 11}px`);
      let trs = '';
      for (let r = 0; r < rows; r += 1) {
        let tds = '';
        for (let c = 0; c < cols; c += 1) {
          const idx = r * cols + c;
          const tag = r === 0 ? 'th' : 'td';
          const defVal = r === 0 ? `表头 ${c + 1}` : `内容 ${r}-${c + 1}`;
          tds += `<${tag} data-fl-cell="${idx}">${richHtml(cells[idx] !== undefined ? cells[idx] : defVal)}</${tag}>`;
        }
        trs += `<tr>${tds}</tr>`;
      }
      inner = `<table class="fl-tbl"><tbody>${trs}</tbody></table>`;
    } else if (it.kind === 'triangle') {
      inner = `<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="50,4 96,96 4,96" fill="${esc(fill)}" stroke="${esc(stroke || ac.main)}" stroke-width="${Math.max(2, (it.strokeWidth || 1.5) * 2)}"${it.dashed ? ' stroke-dasharray="8 5"' : ''}/></svg>`;
    } else if (it.kind === 'path') {
      const pts = Array.isArray(it.points) ? it.points : [];
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]} ${p[1]}`).join(' ');
      inner = `<svg width="100%" height="100%" viewBox="0 0 ${Math.max(1, it.w)} ${Math.max(1, it.h)}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="${esc(it.color || ac.main)}" stroke-width="${it.strokeWidth || 2}" stroke-linecap="round" stroke-linejoin="round"${it.dashed ? ' stroke-dasharray="8 5"' : ''}/></svg>`;
    } else if (it.kind === 'line') {
      if (it.dashed) style.push(`border-top:${Math.max(1, it.h)}px dashed ${fill}`, 'background:transparent');
      else style.push(`background:${fill}`, 'border-radius:99px');
    } else if (it.kind === 'icon') {
      style.push(`color:${it.color || ac.main}`);
      inner = inlineIconSvg(it.icon || 'star', Math.min(it.w, it.h));
    } else if (it.kind === 'image' && it.imgData) {
      inner = `<img src="${esc(it.imgData)}" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;border-radius:${it.radius || 4}px;display:block">`;
    } else {
      style.push(`background:${fill}`, `border-radius:${it.kind === 'circle' ? '50%' : `${it.radius || 4}px`}`);
      if (stroke) style.push(`border:${bWidth}px ${bStyle} ${stroke}`);
      if (it.text) inner = `<div class="fl-txt" data-fl-field="text" style="color:${col};font-size:${it.fontSize || 12}px;font-weight:${it.bold ? 700 : 400};padding:4px 8px">${richHtml(it.text)}</div>`;
    }
    const grip = loc && !it.locked ? handlesHtml : '';
    const lockTag = loc && it.locked ? '<span class="fl-lock-dot" title="已锁定（右侧属性面板可解锁）">🔒</span>' : '';
    return `<div class="fl-item fl-${it.kind}${it.locked ? ' fl-locked' : ''}${it.behind ? ' fl-behind' : ''}" data-free-id="${esc(it.id)}"${it.groupId ? ` data-free-group="${esc(it.groupId)}"` : ''} style="${style.join(';')}">${inner}${lockTag}${grip}</div>`;
  }).join('')}</div>`;
}

/** opts: { assets, mask, locatable, guide } */
function sheetHtml(resume, opts) {
  const r = opts.mask ? maskedResume(resume) : resume;
  const loc = !!opts.locatable;
  const hasTweaks = !!(r.layout && r.layout.blockTweaks && Object.keys(r.layout.blockTweaks).length);
  const attrLoc = loc || hasTweaks;
  const tpl = TEMPLATES[r.layout.template] ? r.layout.template : 'asu';
  const align = HEADER_ALIGNS[r.layout.headerAlign] ? r.layout.headerAlign : 'left';
  const isLong = r.layout.paperMode === 'long';
  const lang = r.layout.lang === 'en' ? 'en' : 'zh';
  const guide = opts.guide && !isLong ? `<div class="page-guide" id="pageGuide"><span>${lang === 'en' ? 'End of Page 1 (A4)' : 'A4 第一页到此为止'}</span></div>` : '';
  return `<main class="sheet${isLong ? ' paper-long' : ''}" data-template="${tpl}" data-header-align="${align}" data-header-style="${resolveHeaderStyle(r.layout)}" data-lang="${lang}"${densityAttrs(r.layout.density)}>${freeLayerHtml(r.layout, loc, true)}${headerHtml(r.profile, opts.assets, attrLoc, r.layout)}${r.sections.map((s, si) => sectionHtml(s, si, opts.assets, attrLoc, lang)).join('')}${freeLayerHtml(r.layout, loc, false)}${guide}</main>`;
}

/** 照片的尺寸、位置、绕排（版式里没有这几项的旧数据按默认）。 */
function photoBox(layout) {
  const w = Number.isFinite(layout.photoW) ? layout.photoW : PHOTO.defW;
  return { w, h: Math.round(w * PHOTO.ratio * 10) / 10, y: Number.isFinite(layout.photoY) ? layout.photoY : 0, wrap: layout.photoWrap !== false };
}

function extraCss(layout) {
  const accent = resolveAccent(layout);
  const font = layout.lang === 'en' && (!layout.font || layout.font === 'default')
    ? { stack: '"Inter", "Helvetica Neue", "Segoe UI", "PingFang SC", Arial, sans-serif' }
    : (FONTS[layout.font] || FONTS.default);
  const ph = photoBox(layout);
  const pg = pageBox(layout);
  const custom = layout.customCss ? sanitizeCustomCss(layout.customCss).css : '';
  const lhCss = Number.isFinite(layout.lineHeight) && layout.lineHeight >= 1.15 && layout.lineHeight <= 1.75 ? `.sheet { line-height: ${layout.lineHeight} !important; }\n` : '';
  const justCss = layout.justify ? `.sheet li, .sheet .skills-line, .sheet .edu-line { text-align: justify; text-justify: inter-ideograph; }\n` : '';
  const ink = HEX_COLOR_RE.test(str(layout.textColor)) ? layout.textColor.toLowerCase() : '#151515';
  const tp = layout.typo || {};
  const typoCss = [
    tp.namePt ? `.header-text h1 { font-size: ${tp.namePt}pt !important; }` : '',
    tp.secPt ? `.section-title { font-size: ${tp.secPt}pt !important; }` : '',
    tp.secGap != null ? `.section { margin-top: ${tp.secGap}px !important; }` : '',
    tp.entryGap != null ? `.company { margin-top: ${tp.entryGap}px !important; }` : '',
    tp.bulletGap != null ? `.sheet li { margin-top: ${tp.bulletGap}px !important; margin-bottom: ${tp.bulletGap}px !important; }` : '',
  ].filter(Boolean).join('\n');
  const longCss = layout.paperMode === 'long' ? `.sheet.paper-long { min-height: auto !important; height: auto !important; padding-bottom: 12mm !important; }\n` : '';
  const paperBg = HEX_COLOR_RE.test(str(layout.paperBg)) ? layout.paperBg.toLowerCase() : '';
  const paperW = layout.canvasPaper === 'a4h' ? 1123 : (layout.canvasPaper === 'custom' && layout.canvasW ? layout.canvasW : 0);
  const paperH = layout.canvasPaper === 'a4h' ? 794 : (layout.canvasPaper === 'custom' && layout.canvasH ? layout.canvasH : 0);
  const paperSizeCss = (paperW || paperH || paperBg)
    ? `.sheet { ${paperW ? `width: ${paperW}px !important; max-width: ${paperW}px !important;` : ''} ${paperH && layout.paperMode !== 'long' ? `min-height: ${paperH}px !important;` : ''} ${paperBg ? `background: ${paperBg} !important;` : ''} }\n`
    : '';
  const tweakCss = layout.blockTweaks && typeof layout.blockTweaks === 'object'
    ? Object.entries(layout.blockTweaks).map(([locKey, tw]) => {
      if (!BLOCK_LOC_RE.test(locKey) || !tw) return '';
      const d = [];
      if (tw.dx || tw.dy) d.push('position: relative !important', `transform: translate(${tw.dx || 0}px, ${tw.dy || 0}px)`);
      if (tw.w) d.push(`width: ${tw.w}px !important`, 'max-width: 100%', 'box-sizing: border-box');
      if (tw.fontSize) d.push(`font-size: ${tw.fontSize}px !important`);
      if (tw.pad) d.push(`padding: ${tw.pad}px !important`, 'box-sizing: border-box');
      if (tw.color) d.push(`color: ${tw.color} !important`);
      if (tw.bg) d.push(`background: ${tw.bg} !important`);
      if (tw.borderW) d.push(`border: ${tw.borderW}px solid ${tw.borderColor || accent.main} !important`, 'box-sizing: border-box');
      if (tw.radius) d.push(`border-radius: ${tw.radius}px !important`);
      return d.length ? `.sheet [data-loc="${locKey}"] { ${d.join('; ')}; }` : '';
    }).filter(Boolean).join('\n') + '\n'
    : '';
  const pageRule = layout.canvasPaper === 'a4h' ? '@page { size: A4 landscape;' : '@page { size: A4;';
  return `${pageRule} margin: ${pg.t}mm ${pg.x}mm ${pg.b}mm; }
@media screen { .sheet { padding: ${pg.t}mm ${pg.x}mm ${pg.b}mm; } }
:root { --accent-main: ${accent.main}; --accent-sub: ${accent.sub}; --accent-soft: ${accent.soft || '#eef3fc'}; --ink-body: ${ink}; }
body { font-family: ${font.stack}; font-size: ${layout.fontSize}pt; color: ${ink}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.sheet, .sheet li, .sheet .skills-line, .sheet .edu-line, .sheet .meta-row { color: ${ink}; }
${lhCss}${justCss}${longCss}${paperSizeCss}.sheet { display: flow-root; }
.header-grid { display: ${ph.wrap ? 'block' : 'flow-root'}; }
.header-text { padding-bottom: 1mm; }
.header-grid .profile-photo-slot { float: right; width: ${ph.w}mm; height: ${ph.h}mm; margin: ${ph.y}mm 0 2mm 6mm; cursor: default; }
.section-title { display: flow-root; }
.profile-photo-slot img { -webkit-user-drag: none; user-select: none; }
.profile-photo-slot::after { display: none; }
.meta-row { font-size: 11pt; margin: 1px 0; }
.company { min-height: 27px; }
.company-logo { width: 24px; height: 24px; }
.project-title { font-size: 10.8pt; color: ${accent.sub}; }
.section-title { font-size: 17pt; color: ${accent.main}; border-bottom-color: ${accent.main}; }
.edu-line { margin: 2px 0 0 2px; }
.skills-line { margin: 1px 0 0 2px; }
a.link { color: ${accent.main}; text-decoration: none; }
/* 表头居中对齐 + 压缩整合页头（整合极简 / 单行极省） */
.sheet[data-header-align="center"] .header-text { text-align: center; }
.sheet[data-header-align="center"] .meta-row { justify-content: center; flex-wrap: wrap; }
.header-compact .header-text { padding-bottom: 0; }
.header-compact h1 { font-size: 19pt; margin: 0 0 2px; line-height: 1.08; }
.header-compact .meta-row { font-size: 9.6pt; line-height: 1.32; margin: 1px 0; white-space: normal; flex-wrap: wrap; gap: 0; }
.header-compact .meta-compact-sub { font-size: 9.2pt; color: #3a4250; }
.header-compact .meta-email { color: ${accent.main}; }
.header-compact .separator { color: #8c95a3; padding: 0 5px; }
.header-inline .header-text { padding-bottom: 2px; border-bottom: 1.5px solid ${accent.main}; margin-bottom: 2px; }
.header-inline-row { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.header-inline h1 { font-size: 17pt; margin: 0; line-height: 1.08; white-space: nowrap; flex: none; color: ${accent.main}; }
.header-inline .meta-inline { flex: 1; min-width: 240px; font-size: 9pt; line-height: 1.35; text-align: right; color: #2b323d; }
.header-inline .meta-email { color: ${accent.main}; }
.header-inline .separator { color: #9aa3b2; padding: 0 4px; }
.sheet[data-header-align="center"] .header-inline-row { justify-content: center; }
.sheet[data-header-align="center"] .header-inline .meta-inline { text-align: center; }
/* 多套零位移纯 CSS 简历皮肤（打印与屏幕一致） */
.sheet[data-template="minimal"] .section-title { font-size: 15pt; letter-spacing: .04em; border-bottom-width: 1px; padding-bottom: 3px; }
.sheet[data-template="minimal"] .company { background: transparent; padding: 2px 0; min-height: 22px; border-bottom: 1px dashed #d8dde6; border-radius: 0; }
.sheet[data-template="minimal"] .project-title { font-size: 10.4pt; }
.sheet[data-template="sidebar"] { box-shadow: inset 4.5px 0 0 ${accent.main}; }
.sheet[data-template="sidebar"] .section-title { font-size: 15.5pt; border-bottom: 0; padding: 3px 9px; border-left: 3.5px solid ${accent.main}; background: ${accent.soft || '#eef3fc'}; border-radius: 0 4px 4px 0; }
.sheet[data-template="sidebar"] .company { background: transparent; padding: 2px 2px; min-height: 23px; }
.sheet[data-template="academic"] .header-text h1 { color: ${accent.main}; letter-spacing: .04em; }
.sheet[data-template="academic"] .section-title { display: flex; align-items: center; gap: 10px; font-size: 15.5pt; border-bottom: 0; }
.sheet[data-template="academic"] .section-title::before, .sheet[data-template="academic"] .section-title::after { content: ""; flex: 1; height: 1px; background: ${accent.main}; opacity: .45; }
.sheet[data-template="academic"] .company { background: transparent; padding: 2px 0; min-height: 22px; }
.sheet[data-template="pill"] .header-text h1 { color: ${accent.main}; }
.sheet[data-template="pill"] .section-title { font-size: 14.8pt; border-bottom: 0; padding: 3px 12px; display: inline-block; border-radius: 999px; background: ${accent.soft || '#eef3fc'}; margin-bottom: 5px; }
.sheet[data-template="pill"] .company { background: #f7f8fa; border-left: 3px solid ${accent.main}; border-radius: 4px; }
.sheet[data-template="banner"] .header-grid { padding: 10px 14px; margin: -2mm -2mm 3mm; border-radius: 8px; background: ${accent.main}; color: #fff; }
.sheet[data-template="banner"] .header-grid h1, .sheet[data-template="banner"] .header-grid .meta-row, .sheet[data-template="banner"] .header-grid .separator, .sheet[data-template="banner"] .header-grid a.link { color: #fff; }
.sheet[data-template="banner"] .header-grid .meta-icon { filter: brightness(0) invert(1); }
.sheet[data-template="banner"] .header-grid .profile-photo-slot { border-radius: 4px; overflow: hidden; box-shadow: 0 2px 8px rgba(0, 0, 0, .2); }
.sheet[data-template="banner"] .section-title { font-size: 16pt; border-bottom-width: 1.5px; }
.sheet[data-template="editorial"] .header-text { border-bottom: 2px solid ${accent.main}; padding-bottom: 2.5mm; margin-bottom: 1.5mm; }
.sheet[data-template="editorial"] .header-text h1 { letter-spacing: .06em; color: ${accent.main}; }
.sheet[data-template="editorial"] .section-title { font-size: 14.5pt; letter-spacing: .08em; border-bottom: 1px solid #d5dbe4; padding-bottom: 3px; }
.sheet[data-template="editorial"] .company { background: transparent; padding: 2px 0 2px 8px; border-left: 2.5px solid ${accent.main}; border-radius: 0; min-height: 22px; }
.sheet[data-template="editorial"] .project { padding-left: 8px; border-left: 1px solid #e6eaf0; }
.sheet[data-template="dualbar"] .header-text { border-bottom: 3px double ${accent.main}; padding-bottom: 2mm; margin-bottom: 1mm; }
.sheet[data-template="dualbar"] .section-title { display: flex; align-items: center; gap: 7px; font-size: 15.5pt; border-bottom: 1px solid #d8dde6; padding-bottom: 3px; }
.sheet[data-template="dualbar"] .section-title::before { content: ""; width: 7px; height: 15px; border-radius: 2px; background: ${accent.main}; flex: none; }
.sheet[data-template="dualbar"] .company { background: ${accent.soft || '#eef3fc'}; padding: 4px 8px; border-radius: 4px; }
.sheet[data-template="timeline"] .section-title { font-size: 15.5pt; border-bottom: 1.2px solid ${accent.main}; padding-bottom: 2px; }
.sheet[data-template="timeline"] .company { position: relative; background: transparent; padding: 2px 0 2px 14px; min-height: 22px; border-left: 2px solid ${accent.soft || '#d8e3f8'}; }
.sheet[data-template="timeline"] .company::before { content: ""; position: absolute; left: -5px; top: 8px; width: 8px; height: 8px; border-radius: 50%; background: ${accent.main}; }
.sheet[data-template="timeline"] .project, .sheet[data-template="timeline"] .edu-line { padding-left: 14px; border-left: 2px solid ${accent.soft || '#d8e3f8'}; margin-left: 0; }
.sheet[data-template="executive"] .header-grid { padding: 8px 12px 9px; margin-bottom: 3mm; border-top: 3.5px solid ${accent.main}; border-bottom: 1px solid #d5dbe4; background: ${accent.soft || '#f4f6fa'}; border-radius: 0 0 4px 4px; }
.sheet[data-template="executive"] .header-text h1 { color: ${accent.main}; letter-spacing: .04em; }
.sheet[data-template="executive"] .section-title { font-size: 15pt; letter-spacing: .05em; border-bottom: 1.5px solid ${accent.main}; padding-bottom: 2px; }
.sheet[data-template="executive"] .company { background: transparent; padding: 3px 0; border-bottom: 1px solid #e6eaf0; min-height: 22px; }
/* 3 套高密度极省空间模板（显著压缩页头、分区标题与经历条，多装 20%–28% 内容） */
.sheet[data-template="compact"] .header-text { text-align: center; }
.sheet[data-template="compact"] .meta-row { justify-content: center; }
.sheet[data-template="compact"] .section { margin-top: 5px; }
.sheet[data-template="compact"] .section-title { font-size: 13.5pt; border-bottom-width: 1.5px; margin-bottom: 2px; padding-bottom: 1px; }
.sheet[data-template="compact"] .company { background: transparent; padding: 1px 0; min-height: 19px; margin: 3px 0 1px; border-radius: 0; }
.sheet[data-template="compact"] .company-logo { width: 18px; height: 18px; }
.sheet[data-template="compact"] .company-name { font-size: 10.4pt; }
.sheet[data-template="compact"] .project { margin: 1px 0 2px; }
.sheet[data-template="compact"] .project-title { font-size: 9.8pt; margin: 1px 0; }
.sheet[data-template="compact"] ul { margin: 1px 0 2px 15px; }
.sheet[data-template="oneliner"] .section { margin-top: 4px; }
.sheet[data-template="oneliner"] .section-title { font-size: 12.8pt; border-bottom-width: 1.2px; margin-bottom: 2px; padding-bottom: 1px; }
.sheet[data-template="oneliner"] .company { background: ${accent.soft || '#eef3fc'}; padding: 1px 6px; min-height: 18px; margin: 2.5px 0 1px; border-radius: 3px; }
.sheet[data-template="oneliner"] .company-logo { width: 16px; height: 16px; }
.sheet[data-template="oneliner"] .company-name { font-size: 10pt; }
.sheet[data-template="oneliner"] .project { margin: 1px 0; }
.sheet[data-template="oneliner"] .project-title { font-size: 9.5pt; margin: 1px 0; }
.sheet[data-template="oneliner"] ul { margin: 0 0 1.5px 14px; }
.sheet[data-template="oneliner"] li { margin: 0; }
.sheet[data-template="atsdense"] .header-text { text-align: center; border-bottom: 1.5px double ${accent.main}; padding-bottom: 3px; margin-bottom: 2px; }
.sheet[data-template="atsdense"] .meta-row { justify-content: center; }
.sheet[data-template="atsdense"] .section { margin-top: 4.5px; }
.sheet[data-template="atsdense"] .section-title { font-size: 12.8pt; letter-spacing: .04em; border-bottom: 1px solid ${accent.main}; margin-bottom: 2px; padding-bottom: 1px; }
.sheet[data-template="atsdense"] .company { background: transparent; padding: 1px 0; min-height: 18px; margin: 2.5px 0 1px; border-radius: 0; }
.sheet[data-template="atsdense"] .company-logo { width: 16px; height: 16px; }
.sheet[data-template="atsdense"] .company-name { font-size: 10.2pt; }
.sheet[data-template="atsdense"] .project { margin: 1px 0 1.5px; }
.sheet[data-template="atsdense"] .project-title { font-size: 9.6pt; margin: 1px 0; }
.sheet[data-template="atsdense"] ul { margin: 0 0 1.5px 13px; }
.sheet[data-template="atsdense"] li { margin: 0; }
mark.hl { padding: 0 3px; border-radius: 3px; background: ${accent.soft || '#eef3fc'}; color: ${accent.sub}; font-weight: 600; }
.ri-wrap { display: inline-flex; align-items: center; vertical-align: -2px; margin-right: 2px; color: ${accent.main}; }
.ri-wrap svg { display: block; }
.free-layer-bg { position: absolute; inset: 0; pointer-events: none; z-index: 0; }
.sheet > .header-grid, .sheet > .section { position: relative; z-index: 2; }
.free-layer { position: absolute; inset: 0; pointer-events: none; z-index: 6; }
${tweakCss}
.fl-item { position: absolute; box-sizing: border-box; pointer-events: none; display: flex; align-items: center; justify-content: center; }
.fl-item.fl-text, .fl-item.fl-heading, .fl-item.fl-expCard, .fl-item.fl-dualCol, .fl-item.fl-table { justify-content: flex-start; align-items: stretch; line-height: 1.45; word-break: break-word; }
.fl-item .fl-txt { width: 100%; white-space: pre-wrap; }
.fl-card { width: 100%; display: flex; flex-direction: column; gap: 4px; }
.fl-card-hd { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.fl-card-hd span { font-size: 90%; color: #596273; white-space: nowrap; }
.fl-card-bd { white-space: pre-wrap; }
.fl-dual { width: 100%; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.fl-col { white-space: pre-wrap; }
.fl-tbl { width: 100%; height: 100%; border-collapse: collapse; table-layout: fixed; }
.fl-tbl th, .fl-tbl td { border: 1px solid #d5dbe4; padding: 4px 6px; text-align: left; vertical-align: top; }
.fl-tbl th { background: ${accent.soft || '#eef3fc'}; color: ${accent.sub}; font-weight: 700; }
.fl-item svg.ri { width: 100%; height: 100%; }
.fl-lock-dot { position: absolute; right: 2px; top: 2px; font-size: 10px; opacity: .75; pointer-events: none; }
${typoCss}
.sheet[data-fit-spacing="ultra"] .section { margin-top: 3px; }
.sheet[data-fit-spacing="ultra"] .section-title { margin-bottom: 1.5px; padding-bottom: 1px; }
.sheet[data-fit-spacing="ultra"] .company { margin: 2px 0 1px; padding: 1px 5px; min-height: 18px; }
.sheet[data-fit-spacing="ultra"] .project { margin: 1px 0; }
.sheet[data-fit-spacing="ultra"] ul { margin: 0 0 1.5px 14px; }
.sheet[data-fit-spacing="ultra"] li { margin: 0; }
.sheet[data-fit-lh="ultra"] { line-height: 1.16; }
.sheet[data-density="relaxed"] { line-height: 1.42; }
.sheet[data-density="relaxed"] .section { margin-top: 12px; }
.sheet[data-density="relaxed"] .company { margin: 8px 0 5px; }
.sheet[data-density="relaxed"] li { margin: 2px 0; }
.sheet { position: relative; }
.page-guide { position: absolute; left: 0; right: 0; top: ${297 - pg.b}mm; border-top: 1.5px dashed #9aa3b2; pointer-events: none; }
.page-guide span { position: absolute; right: 6px; top: 2px; color: #9aa3b2; font: 11px/1.2 "Microsoft YaHei", sans-serif; }
.page-guide.over { border-top-color: #e0483e; }
.page-guide.over span { color: #e0483e; }
@media screen {
  [data-loc] { cursor: pointer; border-radius: 3px; transition: background-color .15s, box-shadow .15s; }
  [data-loc]:hover { box-shadow: 0 0 0 2px rgba(36, 88, 184, .18); }
  .pf-focus { background-color: rgba(255, 214, 102, .35) !important; box-shadow: 0 0 0 2px rgba(255, 179, 0, .55) !important; }
  /* 鼠标停在左边哪张卡片 / 哪个输入框上，右边对应那块描个蓝框 */
  /* 字段还空着：虚线框指到它将来出现的地方 */
  .pf-focus.pf-near { background-color: transparent !important; box-shadow: none !important; outline: 2px dashed rgba(255, 179, 0, .9); outline-offset: 2px; }
  .pf-hover { box-shadow: 0 0 0 2px rgba(36, 88, 184, .55) !important; background-color: rgba(36, 88, 184, .06); }
  /* HR 视角：没加粗的正文淡掉，只剩公司、岗位、小标题和加粗的字（只在屏幕上，打印不带） */
  body.pf-skim li, body.pf-skim .skills-line, body.pf-skim .edu-line, body.pf-skim .project-title, body.pf-skim .company-meta { color: rgba(0, 0, 0, .16); }
  body.pf-skim li strong, body.pf-skim .skills-line strong, body.pf-skim .edu-line strong, body.pf-skim mark.hl { color: #151515; }
  body.pf-skim li .code, body.pf-skim li .link { color: inherit; background: transparent; }
  /* 原稿批注徽标（只在屏幕上，打印不带） */
  .pf-ann-pin { position: absolute; right: 2mm; min-width: 18px; height: 18px; padding: 0 4px; border: 0; border-radius: 999px; background: #596273; color: #fff; font: 700 10px/18px "Microsoft YaHei", sans-serif; text-align: center; cursor: pointer; z-index: 6; box-shadow: 0 2px 6px rgba(15, 23, 42, .22); }
  .pf-ann-pin.lv-error { background: #d93025; }
  .pf-ann-pin.lv-warn { background: #d68400; }
  .pf-ann-pin.lv-info { background: #2458b8; }
  .pf-ann-pin.done { background: #1d7a3e; opacity: .72; }
  .pf-ann-pin:hover { transform: scale(1.14); }
  .pf-ann-mark { background-color: rgba(255, 230, 150, .28); box-shadow: inset 2.5px 0 0 rgba(214, 132, 0, .75); }
  .pf-ann-mark.lv-error { background-color: rgba(253, 236, 234, .65); box-shadow: inset 2.5px 0 0 #d93025; }
  /* 刚改过的那一行闪一下：看得出“右边已经跟着变了” */
  .pf-changed { animation: pf-changed .9s ease-out; }
  @keyframes pf-changed { 0% { outline: 3px solid rgba(52, 168, 83, .85); outline-offset: 1px; } 100% { outline: 3px solid rgba(52, 168, 83, 0); outline-offset: 1px; } }
  /* 预览里拖动排序：被拖的那块变淡，蓝线标出会落在哪 */
  .drag-src { opacity: .4; }
  body.dragging-order, body.dragging-order * { cursor: grabbing !important; user-select: none; -webkit-user-select: none; }
  /* 手机上长按要点是拖动排序：别弹选字 / 复制菜单 */
  li[data-loc], .skills-line[data-loc], .company[data-loc], .section-title[data-loc] { -webkit-touch-callout: none; }
  .drop-line { position: absolute; height: 0; border-top: 3px solid var(--studio-accent, #1f6b5c); border-radius: 2px; pointer-events: none; z-index: 5; box-shadow: 0 0 0 2px var(--studio-accent-soft, rgba(31, 107, 92, .18)); }
  /* 预览里照片可以拖：停上去显示虚线框和左下角的大小手柄 */
  .profile-photo-slot[data-loc] { cursor: move; overflow: visible; touch-action: none; }
  .profile-photo-slot[data-loc]:hover, .profile-photo-slot.dragging { outline: 1.5px dashed var(--studio-accent, #1f6b5c); outline-offset: 2px; box-shadow: none !important; }
  .photo-grip { display: none; position: absolute; left: -6px; bottom: -6px; width: 12px; height: 12px; border: 2px solid #fff; border-radius: 3px; background: var(--studio-accent, #1f6b5c); box-shadow: 0 0 0 1px var(--studio-accent-soft, rgba(31, 107, 92, .5)); cursor: nesw-resize; }
  .profile-photo-slot[data-loc]:hover .photo-grip, .profile-photo-slot.dragging .photo-grip { display: block; }
  .photo-tip { position: absolute; left: 50%; top: 100%; margin-top: 6px; transform: translateX(-50%); padding: 2px 6px; border-radius: 4px; background: rgba(20, 28, 34, .9); color: #fff; font: 11px/1.4 "Microsoft YaHei", sans-serif; white-space: nowrap; pointer-events: none; }
  /* 版面微调模式：辅助网格、原稿块选中拖动与 8 点缩放 + 旋转 */
  body.free-mode .sheet.free-grid { background-image: linear-gradient(to right, var(--studio-accent-grid, rgba(31, 107, 92, .085)) 1px, transparent 1px), linear-gradient(to bottom, var(--studio-accent-grid, rgba(31, 107, 92, .085)) 1px, transparent 1px); background-size: 16px 16px; }
  body.free-mode [data-loc]:not(.profile-photo-slot):hover { outline: 1px dashed var(--studio-accent, #1f6b5c); outline-offset: 2px; cursor: grab; }
  body.free-mode [data-loc].fl-orig-sel { outline: 1.5px solid var(--studio-accent, #1f6b5c) !important; outline-offset: 2px; position: relative !important; z-index: 9 !important; box-shadow: none !important; }
  .fl-orig-rail { position: absolute; left: -11px; top: -2px; bottom: -2px; width: 6px; border-radius: 3px; background: var(--studio-accent, #1f6b5c); cursor: grab; z-index: 26; opacity: .88; box-shadow: 0 1px 4px var(--studio-accent-soft, rgba(31, 107, 92, .32)); }
  .fl-orig-rail:hover { opacity: 1; width: 7px; }
  .fl-orig-rail:active { cursor: grabbing; }
  .fl-orig-tip { position: absolute; left: 0; bottom: -22px; padding: 1px 6px; border-radius: 4px; background: rgba(20, 28, 34, .92); color: #fff; font: 600 10.5px/16px Consolas, monospace; white-space: nowrap; pointer-events: none; z-index: 28; }
  .fl-orig-rw { position: absolute; right: -6px; top: 50%; transform: translateY(-50%); width: 8px; height: 22px; border: 2px solid #fff; border-radius: 4px; background: var(--studio-accent, #1f6b5c); box-shadow: 0 0 0 1px var(--studio-accent-soft, rgba(31, 107, 92, .55)); cursor: ew-resize; z-index: 26; }
  body.free-mode .fl-item { pointer-events: auto; cursor: move; user-select: none; }
  body.free-mode .fl-item:hover { outline: 1.5px dashed var(--studio-accent, #1f6b5c); outline-offset: 2px; }
  body.free-mode .fl-item.fl-sel { outline: 2px solid var(--studio-accent, #1f6b5c); outline-offset: 2px; z-index: 10; }
  body.free-mode .fl-item.fl-grouped { outline-style: dashed; }
  body.free-mode .fl-item.fl-locked { cursor: default; }
  body.free-mode.tool-pen, body.free-mode.tool-pen * { cursor: crosshair !important; }
  body.free-mode.tool-pan, body.free-mode.tool-pan * { cursor: grab !important; }
  body.free-mode.tool-pan:active, body.free-mode.tool-pan:active * { cursor: grabbing !important; }
  .fl-marquee { position: absolute; border: 1.5px solid var(--studio-accent, #1f6b5c); background: var(--studio-accent-soft, rgba(31, 107, 92, .12)); pointer-events: none; z-index: 20; }
  .fl-guide { position: absolute; pointer-events: none; z-index: 21; background: #d9483b; }
  .fl-guide.v { width: 1px; top: 0; bottom: 0; }
  .fl-guide.h { height: 1px; left: 0; right: 0; }
  .fl-pen-preview { position: absolute; inset: 0; pointer-events: none; z-index: 22; }
  .fl-h { display: none; position: absolute; width: 8px; height: 8px; border: 1.5px solid var(--studio-accent, #1f6b5c); border-radius: 2px; background: #fff; box-shadow: 0 1px 3px rgba(15, 23, 42, .25); z-index: 24; }
  .fl-h.nw { left: -5px; top: -5px; cursor: nwse-resize; }
  .fl-h.n { left: 50%; top: -5px; transform: translateX(-50%); cursor: ns-resize; }
  .fl-h.ne { right: -5px; top: -5px; cursor: nesw-resize; }
  .fl-h.e { right: -5px; top: 50%; transform: translateY(-50%); cursor: ew-resize; }
  .fl-h.se { right: -5px; bottom: -5px; cursor: nwse-resize; }
  .fl-h.s { left: 50%; bottom: -5px; transform: translateX(-50%); cursor: ns-resize; }
  .fl-h.sw { left: -5px; bottom: -5px; cursor: nesw-resize; }
  .fl-h.w { left: -5px; top: 50%; transform: translateY(-50%); cursor: ew-resize; }
  .fl-rot { display: none; position: absolute; left: 50%; top: -22px; transform: translateX(-50%); width: 11px; height: 11px; border: 2px solid var(--studio-accent, #1f6b5c); border-radius: 50%; background: #fff; cursor: grab; z-index: 24; box-shadow: 0 1px 3px rgba(15, 23, 42, .25); }
  .fl-rot::after { content: ""; position: absolute; left: 50%; top: 9px; width: 1.5px; height: 11px; background: var(--studio-accent, #1f6b5c); transform: translateX(-50%); pointer-events: none; }
  body.free-mode .fl-item.fl-sel > .fl-h, body.free-mode .fl-item.fl-sel > .fl-rot { display: block; }
  /* 纸面双击就地编辑状态 + 页边距安全线（仅屏幕） */
  .pf-inline-edit { outline: 2px solid var(--studio-accent, #1f6b5c) !important; background: #fff !important; border-radius: 3px; cursor: text !important; box-shadow: 0 0 0 4px var(--studio-accent-soft, rgba(31, 107, 92, .18)) !important; }
  body.pf-safe-guide .sheet::after { content: ""; position: absolute; top: ${pg.t}mm; right: ${pg.x}mm; bottom: ${pg.b}mm; left: ${pg.x}mm; border: 1px dashed var(--studio-accent, #1f6b5c); opacity: .55; pointer-events: none; z-index: 7; }
}
@media print { .page-guide, .photo-grip, .photo-tip, .drop-line, .pf-ann-pin, .fl-h, .fl-rot, .fl-orig-rail, .fl-orig-tip, .fl-orig-rw, .fl-lock-dot, .fl-marquee, .fl-guide, .fl-pen-preview { display: none !important; } body.free-mode .sheet.free-grid { background-image: none !important; } body.pf-safe-guide .sheet::after { display: none !important; } .fl-orig-sel, .fl-sel, .pf-inline-edit, [data-loc]:hover { outline: none !important; box-shadow: none !important; } .pf-ann-mark { background: transparent !important; box-shadow: none !important; } .sheet { position: static; } }${custom ? `\n/* customCss */\n${custom}` : ''}`;
}

/** 完整 HTML 文档：预览 iframe 与“导出 HTML”共用。 */
function documentHtml(resume, opts) {
  const title = esc(opts.mask ? maskedFileName(resume) : exportFileName(resume));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title><style>${opts.css}\n</style><style id="extra">${extraCss(resume.layout)}</style></head><body data-page-mode="${resume.layout.paperMode === 'long' ? 'long' : 'paged'}">${sheetHtml(resume, opts)}</body></html>`;
}

/** 独立矢量 SVG 导出（通过 foreignObject 内嵌全部内联样式与数据图片，100% 离线，可用于导出 SVG 与高清 PNG）。 */
function resumeSvgMarkup(resume, opts, width, height) {
  const w = width || 794;
  const h = height || 1123;
  const body = sheetHtml(resume, Object.assign({}, opts, { locatable: false, guide: false }));
  const css = `${opts.css || ''}\n${extraCss(resume.layout)}\nhtml,body{margin:0;padding:0;background:#fff;}\n.sheet{margin:0!important;box-shadow:none!important;width:${w}px!important;min-height:${h}px!important;}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css.replace(/<\/style/gi, '<\\/style')}</style>${body}</div></foreignObject></svg>`;
}

/** 离线 Word 兼容导出（.doc HTML 格式，零依赖，Microsoft Word 与 WPS 均能直接打开与二次编辑）。 */
function wordDocHtml(resume, opts) {
  const o = opts || {};
  const r = o.mask ? maskedResume(resume) : resume;
  const p = r.profile;
  const ac = resolveAccent(r.layout);
  const pg = pageBox(r.layout);
  const lang = r.layout && r.layout.lang === 'en' ? 'en' : 'zh';
  const colon = lang === 'en' ? ': ' : '：';
  const hStyle = resolveHeaderStyle(r.layout);
  const title = esc(o.mask ? maskedFileName(resume) : exportFileName(resume));
  const contacts = [p.phone, p.email, p.city, p.homepage].filter(Boolean).map(esc).join(' &nbsp;|&nbsp; ');
  const parts = [];
  if (hStyle === 'compact' || hStyle === 'inline') {
    const merged = [p.phone, p.email, p.city, p.identity].filter(Boolean).map(esc).join(' &nbsp;|&nbsp; ');
    const subLine = [p.focus, p.homepage].filter(Boolean).map(esc).join(' &nbsp;|&nbsp; ');
    parts.push(`<div class="hd"><h1>${esc(p.name)}</h1>${merged ? `<p class="meta">${merged}</p>` : ''}${subLine ? `<p class="meta">${subLine}</p>` : ''}</div>`);
  } else {
    parts.push(`<div class="hd"><h1>${esc(p.name)}</h1>${contacts ? `<p class="meta">${contacts}</p>` : ''}${p.identity ? `<p class="meta"><b>${esc(p.identity)}</b></p>` : ''}${p.focus ? `<p class="meta"><b>${esc(p.focus)}</b></p>` : ''}</div>`);
  }
  r.sections.forEach((s) => {
    if (s.kind === 'lines') {
      const ls = s.lines.filter(shownItem);
      if (!ls.length) return;
      parts.push(`<h2>${esc(s.title)}</h2>`);
      ls.forEach((l) => parts.push(`<p class="ln">${l.label ? `<b>${esc(l.label)}${colon}</b>` : ''}${richHtml(l.text)}</p>`));
      return;
    }
    const es = visibleEntries(s);
    if (!es.length) return;
    parts.push(`<h2>${esc(s.title)}</h2>`);
    es.forEach((e) => {
      const dt = dateText(e, lang);
      parts.push(`<table class="ent" width="100%" cellspacing="0" cellpadding="0"><tr><td><b>${esc(e.org)}${e.role ? ` · ${esc(e.role)}` : ''}</b></td><td align="right" class="dt">${esc(dt)}</td></tr></table>`);
      if (e.note) parts.push(`<p class="ln">${richHtml(e.note)}</p>`);
      if (e.subtitle) parts.push(`<p class="sub">${esc(e.subtitle)}</p>`);
      const bs = e.bullets.filter(shownItem);
      if (bs.length) parts.push(`<ul>${bs.map((b) => `<li>${b.label ? `<b>${esc(b.label)}${colon}</b>` : ''}${richHtml(b.text)}</li>`).join('')}</ul>`);
    });
  });
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${title}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]--><style>
@page WordSection1{size:210mm 297mm;margin:${pg.t}mm ${pg.x}mm ${pg.b}mm ${pg.x}mm;}
div.WordSection1{page:WordSection1;}
body{font-family:${lang === 'en' ? '"Calibri","Arial","PingFang SC",sans-serif' : '"Microsoft YaHei","PingFang SC",sans-serif'};font-size:${r.layout.fontSize}pt;line-height:${r.layout.lineHeight || 1.38};color:#151515;margin:0;}
.hd{margin-bottom:6pt;${r.layout.headerAlign === 'center' || hStyle === 'compact' ? 'text-align:center;' : ''}}
h1{font-size:18pt;margin:0 0 3pt;color:${ac.main};}
.meta{margin:1pt 0;font-size:10pt;color:#333;}
h2{font-size:13pt;color:${ac.main};border-bottom:1.5pt solid ${ac.main};padding-bottom:2pt;margin:10pt 0 4pt;}
.ent{margin:5pt 0 2pt;border-collapse:collapse;background:#f4f5f7;}
.ent td{padding:2pt 4pt;font-size:${r.layout.fontSize}pt;}
.dt{color:#555;white-space:nowrap;}
.sub{margin:2pt 0;color:${ac.sub};font-weight:bold;font-size:${Math.max(9, r.layout.fontSize - 0.5)}pt;}
.ln{margin:2pt 0;}
ul{margin:2pt 0 4pt 16pt;padding:0;}
li{margin:1.5pt 0;}
.code{font-family:Consolas,monospace;background:#f2f3f5;padding:0 2pt;}
mark.hl{background:${ac.soft};color:${ac.sub};font-weight:bold;}
</style></head><body><div class="WordSection1">${parts.join('\n')}</div></body></html>`;
}

/* ---------- 文本导出 ---------- */
function bulletText(b) {
  return `${b.label ? `${b.label}：` : ''}${plain(b.text)}`;
}

function resumeMarkdown(resume, opts) {
  const r = opts && opts.mask ? maskedResume(resume, { keepLinks: opts.keepLinks }) : resume;
  const p = r.profile;
  const out = [`# ${p.name}`, ''];
  const contact = [p.phone, p.email, p.city, p.homepage].filter(Boolean).join(' | ');
  if (contact && !(opts && opts.noContact)) out.push(contact);
  if (p.identity) out.push(`**${p.identity}**`);
  if (p.focus) out.push(`**${p.focus}**`);
  r.sections.forEach((s) => {
    if (s.kind === 'lines') {
      const lines = s.lines.filter(shownItem);
      if (!lines.length) return;
      out.push('', `## ${s.title}`, '');
      lines.forEach((l) => out.push(`- ${l.label ? `**${l.label}**：` : ''}${l.text}`));
      return;
    }
    const entries = visibleEntries(s);
    if (!entries.length) return;
    out.push('', `## ${s.title}`);
    entries.forEach((e) => {
      out.push('', `### ${e.org}${e.role ? ` · ${e.role}` : ''}${dateText(e) ? `（${dateText(e)}）` : ''}`);
      if (e.note) out.push('', e.note);
      if (e.subtitle) out.push('', `*${e.subtitle}*`);
      const bullets = e.bullets.filter(shownItem);
      if (bullets.length) out.push('');
      bullets.forEach((b) => out.push(`- ${b.label ? `**${b.label}**：` : ''}${b.text}`));
    });
  });
  return `${out.join('\n')}\n`;
}

/** 纯文本简历（无 Markdown 符号）：适合直接粘贴到网申文本框或发给 HR。 */
function resumePlainText(resume, opts) {
  const r = opts && opts.mask ? maskedResume(resume, { keepLinks: opts.keepLinks }) : resume;
  const p = r.profile;
  const out = [];
  if (p.name) out.push(p.name);
  const contact = [p.phone, p.email, p.city, p.homepage].filter(Boolean).join(' | ');
  if (contact && !(opts && opts.noContact)) out.push(contact);
  if (p.identity) out.push(plain(p.identity));
  if (p.focus) out.push(plain(p.focus));
  r.sections.forEach((s) => {
    if (s.kind === 'lines') {
      const lines = s.lines.filter(shownItem);
      if (!lines.length) return;
      out.push('', `【${s.title}】`);
      lines.forEach((l) => out.push(`${l.label ? `${l.label}：` : ''}${plain(l.text)}`));
      return;
    }
    const entries = visibleEntries(s);
    if (!entries.length) return;
    out.push('', `【${s.title}】`);
    entries.forEach((e) => {
      out.push(`${e.org}${e.role ? ` · ${e.role}` : ''}${dateText(e) ? `（${dateText(e)}）` : ''}`);
      if (e.note) out.push(plain(e.note));
      if (e.subtitle) out.push(plain(e.subtitle));
      e.bullets.filter(shownItem).forEach((b, k) => out.push(`${k + 1}. ${bulletText(b)}`));
    });
  });
  return `${out.join('\n')}\n`;
}

/** 网申表单常见字段：名称 / 岗位 / 开始 / 结束 / 描述（纯文本、编号、附字数）。 */
function applicationFields(resume) {
  const items = [];
  const isoYm = (s) => (/^\d{4}\.\d{2}$/.test(s) ? s.replace('.', '-') : s);
  resume.sections.forEach((s, si) => {
    if (s.kind === 'lines') {
      const lines = s.lines.filter(shownItem);
      if (lines.length) {
        const val = lines.map((l) => `${l.label ? `${l.label}：` : ''}${plain(l.text)}`).join('\n');
        items.push({ section: s.title, title: s.title, fields: [{ label: '内容', value: val, chars: Array.from(val).length }], loc: `sections.${si}.title` });
      }
      return;
    }
    s.entries.forEach((e, j) => {
      if (e.hidden) return;
      const bullets = e.bullets.filter(shownItem);
      const desc = [];
      if (e.subtitle) desc.push(plain(e.subtitle));
      if (e.note) desc.push(plain(e.note));
      bullets.forEach((b, k) => desc.push(`${k + 1}. ${bulletText(b)}`));
      const descVal = desc.join('\n');
      items.push({
        section: s.title,
        title: `${e.org}${e.role ? ` · ${e.role}` : ''}`,
        loc: `sections.${si}.entries.${j}.org`,
        fields: [
          { label: '名称', value: e.org },
          { label: '岗位 / 专业', value: e.role },
          { label: '开始时间', value: isoYm(e.start) },
          { label: '结束时间', value: isoYm(e.end) },
          { label: '描述', value: descVal, chars: descVal ? Array.from(descVal).length : 0 },
        ].filter((f) => f.value),
      });
    });
  });
  return items;
}
