/* ui-studio.js — 模板画廊、主题与取色板、分栏拖拽、自动一页、查找替换、命令面板、ATS 模拟、排版矩阵、趋势自检与活动栏。依赖 app.js / ui-preview.js。 */

/* =================== 版式、深色主题、模板画廊、取色板、分栏拖拽与自定义 CSS =================== */
const THEME_ICON_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
const THEME_ICON_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>';
const sysDarkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
let themeTransitioning = false;

function syncPreviewStudioAccent(hex) {
  if (!state.previewReady || !iframe || !iframe.contentDocument) return;
  const col = HEX_COLOR_RE.test(str(hex)) ? hex : resolveUiTheme(state.prefs, state.library && activeDoc() ? R().layout : null, !!(sysDarkQuery && sysDarkQuery.matches)).accent;
  const r = parseInt(col.slice(1, 3), 16);
  const g = parseInt(col.slice(3, 5), 16);
  const b = parseInt(col.slice(5, 7), 16);
  const root = iframe.contentDocument.documentElement;
  if (!root) return;
  root.style.setProperty('--studio-accent', col);
  root.style.setProperty('--studio-accent-soft', `rgba(${r}, ${g}, ${b}, .18)`);
  root.style.setProperty('--studio-accent-grid', `rgba(${r}, ${g}, ${b}, .09)`);
}

function applyAppearance(animate) {
  const apply = () => {
    const layout = state.library && activeDoc() ? R().layout : null;
    const th = resolveUiTheme(state.prefs, layout, !!(sysDarkQuery && sysDarkQuery.matches));
    const root = document.documentElement;
    root.dataset.theme = th.isDark ? 'dark' : 'light';
    root.dataset.uiCompact = state.prefs.uiCompact ? '1' : '0';
    Object.entries(th.vars).forEach(([k, v]) => root.style.setProperty(k, v));
    syncPreviewStudioAccent(th.accent);
    const btn = $('themeBtn');
    if (btn) {
      btn.innerHTML = `${th.isDark ? THEME_ICON_SUN : THEME_ICON_MOON}<span>${th.isDark ? '浅色' : '深色'}</span>`;
      btn.title = th.isDark ? '快速切换到浅色界面（简历纸面保持纯白）' : '快速切换到深色界面（简历纸面保持纯白）';
      btn.setAttribute('aria-label', th.isDark ? '切换到浅色模式' : '切换到深色模式');
    }
    if ($('appearanceDlg') && $('appearanceDlg').open) renderAppearanceDlg();
  };
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (animate && !themeTransitioning && document.startViewTransition && !reduced && !document.hidden) {
    try {
      themeTransitioning = true;
      const vt = document.startViewTransition(apply);
      vt.finished.finally(() => { themeTransitioning = false; });
      return;
    } catch (e) { themeTransitioning = false; }
  }
  apply();
}
function applyTheme(dark, animate) {
  state.prefs.themeMode = dark ? 'dark' : 'light';
  state.prefs.theme = state.prefs.themeMode;
  applyAppearance(animate);
}
if (sysDarkQuery && sysDarkQuery.addEventListener) {
  sysDarkQuery.addEventListener('change', () => {
    if (state.prefs && state.prefs.themeMode === 'auto') applyAppearance(false);
  });
}

function renderAppearanceDlg() {
  const body = $('appearanceBody');
  if (!body) return;
  const p = state.prefs || {};
  const layout = state.library && activeDoc() ? R().layout : null;
  const th = resolveUiTheme(p, layout, !!(sysDarkQuery && sysDarkQuery.matches));
  const cards = Object.entries(UI_THEMES).map(([k, v]) => {
    const active = th.key === k;
    const railBg = p.railStyle === 'light' ? (th.isDark ? v.darkSidebar : v.sidebar) : (th.isDark ? v.railDark : v.rail);
    const deskBg = th.isDark ? v.darkBg : v.bg;
    const sideBg = th.isDark ? v.darkSidebar : v.sidebar;
    const barCol = th.isDark ? v.darkAccent : v.accent;
    return `<button type="button" class="theme-card${active ? ' on' : ''}" data-ui-theme="${k}">
      <div class="theme-preview">
        <div class="tp-rail" style="background:${railBg}"></div>
        <div class="tp-side" style="background:${sideBg}"><span class="tp-bar" style="background:${barCol};width:75%"></span><span class="tp-ln"></span><span class="tp-ln" style="width:60%"></span></div>
        <div class="tp-desk" style="background:${deskBg}"><div class="tp-sheet"><span class="tp-bar" style="background:${barCol}"></span><span class="tp-ln"></span><span class="tp-ln" style="width:72%"></span></div></div>
      </div>
      <b><span>${esc(v.label)}</span>${active ? '<span class="tpl-check">✓</span>' : ''}</b>
      <small>${esc(v.desc)}</small>
    </button>`;
  }).join('');
  const curHex = HEX_COLOR_RE.test(str(p.uiAccentHex)) ? p.uiAccentHex.toLowerCase() : th.accent;
  body.innerHTML = `
    <div class="sub-title" style="margin-top:0">选择工作台画风（6 套原创配色，简历打印纸面始终纯白）</div>
    <div class="theme-grid">${cards}</div>
    <div class="app-sec">
      <div class="app-sec-row">
        <div><b>明暗模式</b><div class="muted">可跟随操作系统自动切换深浅色</div></div>
        <div class="app-seg" role="group" aria-label="明暗模式">
          <button type="button" class="${th.mode === 'light' ? 'on' : ''}" data-ui-mode="light">浅色</button>
          <button type="button" class="${th.mode === 'dark' ? 'on' : ''}" data-ui-mode="dark">深色</button>
          <button type="button" class="${th.mode === 'auto' ? 'on' : ''}" data-ui-mode="auto">跟随系统</button>
        </div>
      </div>
    </div>
    <div class="app-sec">
      <div class="app-sec-row">
        <div><b>左侧活动栏风格</b><div class="muted">喜欢通透明亮可选「浅色通透」，喜欢沉稳聚焦可选「深色沉稳」</div></div>
        <div class="app-seg" role="group" aria-label="活动栏风格">
          <button type="button" class="${th.railStyle === 'tinted' ? 'on' : ''}" data-ui-rail="tinted">深色沉稳</button>
          <button type="button" class="${th.railStyle === 'light' ? 'on' : ''}" data-ui-rail="light">浅色通透</button>
        </div>
      </div>
    </div>
    <div class="app-sec">
      <div class="app-sec-row">
        <div><b>自定义工作台主色</b><div class="muted">任意十六进制取色，或开启「跟随简历主题色」随当前简历自动协调</div></div>
        <div class="row">
          <label class="chk"><input type="checkbox" id="uiFollowResumeChk" ${p.uiFollowResume ? 'checked' : ''}>跟随简历主题色</label>
          <input type="color" id="uiAccentPicker" value="${curHex}" ${p.uiFollowResume ? 'disabled' : ''} style="width:32px;height:26px;padding:1px;border:1px solid var(--line-strong);border-radius:6px;background:transparent;cursor:pointer">
          <input type="text" id="uiAccentHex" value="${curHex}" maxlength="7" ${p.uiFollowResume ? 'disabled' : ''} style="width:76px;height:26px;padding:0 6px;font-family:Consolas,monospace;font-size:12px">
          ${p.uiAccentHex ? '<button type="button" class="btn mini ghost" data-ui-clear-hex="1">恢复画风色</button>' : ''}
        </div>
      </div>
    </div>
    <div class="app-sec" style="margin-bottom:0">
      <div class="app-sec-row">
        <div><b>界面紧凑度</b><div class="muted">13 寸笔记本或内容较多时，紧凑模式可在单屏展示更多表单与检查项</div></div>
        <div class="app-seg" role="group" aria-label="界面紧凑度">
          <button type="button" class="${!p.uiCompact ? 'on' : ''}" data-ui-compact="0">标准舒适</button>
          <button type="button" class="${p.uiCompact ? 'on' : ''}" data-ui-compact="1">高密紧凑</button>
        </div>
      </div>
    </div>`;
}
function openAppearanceDlg() {
  renderAppearanceDlg();
  if (!$('appearanceDlg').open) $('appearanceDlg').showModal();
}
if ($('appearanceBody')) {
  $('appearanceBody').addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-ui-theme]');
    if (t) { state.prefs.uiTheme = t.dataset.uiTheme; delete state.prefs.uiAccentHex; state.prefs.uiFollowResume = false; savePrefs(); applyAppearance(true); return; }
    const m = ev.target.closest('[data-ui-mode]');
    if (m) { state.prefs.themeMode = m.dataset.uiMode; state.prefs.theme = m.dataset.uiMode === 'dark' ? 'dark' : 'light'; savePrefs(); applyAppearance(true); return; }
    const r = ev.target.closest('[data-ui-rail]');
    if (r) { state.prefs.railStyle = r.dataset.uiRail; savePrefs(); applyAppearance(false); return; }
    const c = ev.target.closest('[data-ui-compact]');
    if (c) { state.prefs.uiCompact = c.dataset.uiCompact === '1'; savePrefs(); applyAppearance(false); setTimeout(fitZoom, 0); return; }
    if (ev.target.closest('[data-ui-clear-hex]')) { delete state.prefs.uiAccentHex; savePrefs(); applyAppearance(false); }
  });
  $('appearanceBody').addEventListener('change', (ev) => {
    if (ev.target && ev.target.id === 'uiFollowResumeChk') {
      state.prefs.uiFollowResume = ev.target.checked;
      savePrefs();
      applyAppearance(false);
    } else if (ev.target && ev.target.id === 'uiAccentHex') {
      const v = ev.target.value.trim();
      if (HEX_COLOR_RE.test(v)) { state.prefs.uiAccentHex = v.toLowerCase(); state.prefs.uiFollowResume = false; savePrefs(); applyAppearance(false); }
      else toast('请输入 6 位十六进制颜色，如 #2858a8');
    }
  });
  $('appearanceBody').addEventListener('input', (ev) => {
    if (ev.target && ev.target.id === 'uiAccentPicker') {
      state.prefs.uiAccentHex = ev.target.value.toLowerCase();
      state.prefs.uiFollowResume = false;
      savePrefs();
      applyAppearance(false);
    }
  });
}
if ($('appearanceResetBtn')) {
  $('appearanceResetBtn').addEventListener('click', () => {
    delete state.prefs.uiTheme;
    delete state.prefs.uiAccentHex;
    delete state.prefs.uiFollowResume;
    delete state.prefs.railStyle;
    delete state.prefs.uiCompact;
    state.prefs.themeMode = 'light';
    state.prefs.theme = 'light';
    savePrefs();
    applyAppearance(true);
    setTimeout(fitZoom, 0);
    toast('已恢复默认工作台外观');
  });
}

const STYLE_PRESETS_KEY = 'resume-studio.presets.v1';
function loadStylePresets() {
  try { const a = JSON.parse(STORE.getItem(STYLE_PRESETS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function saveStylePresets(list) {
  try { STORE.setItem(STYLE_PRESETS_KEY, JSON.stringify(list.slice(0, 12))); } catch (e) { /* ignore */ }
}
function renderStylePresets() {
  const bar = $('stylePresetBar');
  if (!bar) return;
  const list = loadStylePresets();
  bar.hidden = !list.length;
  if (!list.length) return;
  bar.innerHTML = `<span class="muted" style="font-weight:650">我的样式预设：</span>${list.map((p, i) => `<span class="preset-chip" data-preset-apply="${i}" title="一键套用「${attr(p.name)}」"><i style="background:${attr(p.color || '#2458b8')}"></i><span>${esc(p.name)}</span><button type="button" class="del-p" data-preset-del="${i}" title="删除预设">×</button></span>`).join('')}`;
}
$('stylePresetBar').addEventListener('click', (ev) => {
  const del = ev.target.closest('[data-preset-del]');
  if (del) {
    ev.stopPropagation();
    const list = loadStylePresets();
    list.splice(Number(del.dataset.presetDel), 1);
    saveStylePresets(list);
    renderStylePresets();
    toast('已删除该样式预设');
    return;
  }
  const ap = ev.target.closest('[data-preset-apply]');
  if (!ap || refuseReadonly()) return;
  const p = loadStylePresets()[Number(ap.dataset.presetApply)];
  if (!p || !p.layout) return;
  const cur = R().layout;
  ['template', 'accent', 'accentHex', 'textColor', 'font', 'fontSize', 'density', 'lineHeight', 'justify', 'headerAlign', 'headerStyle', 'typo', 'marginT', 'marginB', 'marginX'].forEach((k) => {
    if (p.layout[k] !== undefined) cur[k] = clone(p.layout[k]); else delete cur[k];
  });
  changed(false);
  renderTplGallery();
  toast(`已套用我的样式「${p.name}」（可撤销）`);
});

function renderTplGallery() {
  const grid = $('tplGrid');
  if (!grid || !state.library) return;
  renderStylePresets();
  if ($('tplFillBadge') && $('fill')) {
    $('tplFillBadge').className = $('fill').className;
    $('tplFillBadge').textContent = $('fill').textContent;
  }
  const l = R().layout;
  const cur = TEMPLATES[l.template] ? l.template : 'asu';
  const ac = resolveAccent(l);
  const cat = state.tplCat || 'all';
  if ($('tplFilter')) $('tplFilter').querySelectorAll('[data-tpl-cat]').forEach((b) => b.classList.toggle('on', b.dataset.tplCat === cat));
  const list = Object.entries(TEMPLATES).filter(([, v]) => cat === 'all' || v.cat === cat);
  grid.innerHTML = list.map(([k, v]) => {
    const active = k === cur;
    return `<button type="button" class="tpl-card${active ? ' active' : ''}" data-tpl="${k}">
      <div class="mini-sheet m-${k}" style="--t-accent:${ac.main};--t-soft:${ac.soft}">
        <div class="ms-h"><span class="ms-name"></span><span class="ms-meta"></span></div>
        <div class="ms-sec"></div><div class="ms-band"></div><div class="ms-ln"></div><div class="ms-ln s"></div>
        <div class="ms-sec"></div><div class="ms-band"></div><div class="ms-ln"></div><div class="ms-ln s"></div>
      </div>
      <div class="tpl-head"><span>${esc(v.label)}</span>${active ? '<span class="tpl-check" aria-label="当前使用">✓</span>' : ''}</div>
      <div class="tpl-desc">${esc(v.hint)}</div>
    </button>`;
  }).join('');
}
$('tplFilter').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-tpl-cat]');
  if (!b) return;
  state.tplCat = b.dataset.tplCat;
  renderTplGallery();
});
$('tplGrid').addEventListener('click', (ev) => {
  const card = ev.target.closest('[data-tpl]');
  if (!card || refuseReadonly()) return;
  const k = card.dataset.tpl;
  if (k === 'asu') delete R().layout.template; else R().layout.template = k;
  changed(false);
  renderTplGallery();
  toast(`已切换为「${TEMPLATES[k].label}」（所有经历、备注与页边距均保持不变）`);
});

function renderColorPopover() {
  const box = $('colorSwatches');
  if (!box || !state.library) return;
  const l = R().layout;
  const ac = resolveAccent(l);
  const customHex = HEX_COLOR_RE.test(str(l.accentHex).trim());
  box.innerHTML = Object.entries(ACCENTS).map(([k, v]) => `<button type="button" class="swatch-btn${!customHex && l.accent === k ? ' on' : ''}" data-accent-key="${k}" title="${esc(v.label)}"><i style="background:${v.main}"></i><span>${esc(v.label)}</span></button>`).join('');
  if ($('accentHexPicker') && document.activeElement !== $('accentHexPicker')) $('accentHexPicker').value = ac.main;
  if ($('accentHexInput') && document.activeElement !== $('accentHexInput')) $('accentHexInput').value = ac.main;
}
function closeColorPopover() {
  const pop = $('colorPopover');
  if (pop) pop.classList.remove('open');
}
function toggleColorPopover() {
  const pop = $('colorPopover');
  const btn = $('colorTriggerBtn');
  if (!pop || !btn) return;
  if (pop.classList.contains('open')) { closeColorPopover(); return; }
  renderColorPopover();
  pop.classList.add('open');
  const br = btn.getBoundingClientRect();
  const pw = pop.offsetWidth || 252;
  const ph = pop.offsetHeight || 220;
  const left = Math.max(8, Math.min(br.left, window.innerWidth - pw - 8));
  const top = br.bottom + 6 + ph <= window.innerHeight ? br.bottom + 6 : Math.max(8, br.top - ph - 6);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}
$('colorTriggerBtn').addEventListener('click', (ev) => { ev.stopPropagation(); toggleColorPopover(); });
$('colorCloseBtn').addEventListener('click', () => closeColorPopover());
$('colorSwatches').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-accent-key]');
  if (!b || refuseReadonly()) return;
  R().layout.accent = b.dataset.accentKey;
  delete R().layout.accentHex;
  changed(false);
  renderColorPopover();
});
$('accentHexPicker').addEventListener('input', (ev) => {
  if (refuseReadonly()) return;
  const hex = ev.target.value.toLowerCase();
  $('accentHexInput').value = hex;
  if (HEX_COLOR_RE.test(hex)) { R().layout.accentHex = hex; changed(false); }
});
function applyCustomHex() {
  if (refuseReadonly()) return;
  let v = str($('accentHexInput').value).trim().toLowerCase();
  if (/^[0-9a-f]{6}$/.test(v)) v = `#${v}`;
  if (!HEX_COLOR_RE.test(v)) { toast('请输入 6 位十六进制颜色，例如 #1f5c4e'); $('accentHexInput').focus(); return; }
  R().layout.accentHex = v;
  $('accentHexPicker').value = v;
  $('accentHexInput').value = v;
  changed(false);
  renderColorPopover();
  toast(`已应用自定义主题色 ${v}`);
}
$('accentHexApply').addEventListener('click', applyCustomHex);
$('accentHexInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !composing(ev)) { ev.preventDefault(); applyCustomHex(); } });

function applySavedPaneWidths() {
  if (layoutMode() !== 'wide') { editorEl.style.width = ''; $('panel').style.width = ''; return; }
  if (state.prefs.editorW) editorEl.style.width = `${Math.max(300, Math.min(680, Number(state.prefs.editorW)))}px`;
  if (state.prefs.panelW && !$('panel').classList.contains('collapsed')) $('panel').style.width = `${Math.max(290, Math.min(560, Number(state.prefs.panelW)))}px`;
}
function initPaneResizers() {
  const bind = (id, side) => {
    const bar = $(id);
    if (!bar) return;
    bar.addEventListener('dblclick', () => {
      if (side === 'left') { editorEl.style.width = ''; delete state.prefs.editorW; }
      else { $('panel').style.width = ''; delete state.prefs.panelW; }
      savePrefs();
      fitZoom();
      toast('已恢复默认栏宽');
    });
    bar.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || isNarrow()) return;
      if (side === 'right' && (layoutMode() !== 'wide' || $('panel').classList.contains('collapsed'))) return;
      ev.preventDefault();
      bar.classList.add('active');
      document.body.style.cursor = 'col-resize';
      iframe.style.pointerEvents = 'none';
      try { bar.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      const target = side === 'left' ? editorEl : $('panel');
      const startX = ev.clientX;
      const startW = target.getBoundingClientRect().width;
      let rafId = 0;
      let lastW = startW;
      const onMove = (e) => {
        const dx = e.clientX - startX;
        const raw = side === 'left' ? startW + dx : startW - dx;
        const maxW = side === 'left' ? Math.min(680, Math.round(window.innerWidth * 0.56)) : Math.min(560, Math.round(window.innerWidth * 0.46));
        const minW = side === 'left' ? 300 : 290;
        lastW = Math.round(Math.max(minW, Math.min(maxW, raw)));
        if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; target.style.width = `${lastW}px`; fitZoom(); });
      };
      const onUp = () => {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        bar.removeEventListener('pointermove', onMove);
        bar.removeEventListener('pointerup', onUp);
        bar.removeEventListener('pointercancel', onUp);
        bar.classList.remove('active');
        document.body.style.cursor = '';
        iframe.style.pointerEvents = '';
        target.style.width = `${lastW}px`;
        if (side === 'left') state.prefs.editorW = lastW; else state.prefs.panelW = lastW;
        savePrefs();
        fitZoom();
      };
      bar.addEventListener('pointermove', onMove);
      bar.addEventListener('pointerup', onUp);
      bar.addEventListener('pointercancel', onUp);
    });
  };
  bind('resizerLeft', 'left');
  bind('resizerRight', 'right');
}

function renderBackupBar() {
  const bar = $('backupBar');
  if (!bar || !state.library) return;
  const last = state.prefs.lastBackupAt || 0;
  const snooze = state.prefs.backupSnoozeUntil || 0;
  const now = Date.now();
  const days = last ? Math.floor((now - last) / 86400000) : null;
  const pristine = isPristine(state.library, SEED);
  const due = !state.backupDismissed && !state.wsHandle && !pristine && snooze <= now && (days === null ? !!state.prefs.firstEditAt && (now - state.prefs.firstEditAt) >= 3 * 86400000 : days >= 14);
  if (!pristine && !state.prefs.firstEditAt) { state.prefs.firstEditAt = now; savePrefs(); }
  bar.classList.toggle('show', due);
  if (due) {
    $('backupBarText').textContent = days === null
      ? '你已经在工作台里编辑过内容，但还没有下载过全部备份：浏览器清理缓存或换设备后数据会丢失，建议立即备份一份 JSON。'
      : `距离上次下载全部备份已经过去 ${days} 天：建议定期留一份 JSON 备份，换电脑或清缓存都不怕。`;
  }
}

function fillSelects() {
  $('tplSkin').innerHTML = Object.entries(TEMPLATES).map(([k, v]) => `<option value="${k}" title="${v.hint}">${v.label}</option>`).join('');
  $('fontFace').innerHTML = Object.entries(FONTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('headerAlign').innerHTML = Object.entries(HEADER_ALIGNS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  if ($('headerStyle')) $('headerStyle').innerHTML = Object.entries(HEADER_STYLES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('density').innerHTML = Object.entries(DENSITIES).map(([k, v]) => `<option value="${k}" title="${v.hint}">${v.label}</option>`).join('');
  $('accent').innerHTML = Object.entries(ACCENTS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
  $('targetStage').innerHTML = Object.entries(STAGES).map(([k, v]) => `<option value="${k}" title="${attr(v.hint)}">${v.label}</option>`).join('');
  $('targetTone').innerHTML = Object.entries(REVIEW_TONES).map(([k, v]) => `<option value="${k}" title="${attr(v.hint)}">${v.label}</option>`).join('');
  $('channelList').innerHTML = CHANNELS.map((c) => `<option value="${c}"></option>`).join('');
}
$('tplSkin').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (v === 'asu') delete R().layout.template; else R().layout.template = v;
  changed(false);
});
$('fontFace').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (v === 'default') delete R().layout.font; else R().layout.font = v;
  changed(false);
});
$('headerAlign').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (v === 'left') delete R().layout.headerAlign; else R().layout.headerAlign = v;
  changed(false);
});
$('headerStyle').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (v === 'auto') delete R().layout.headerStyle; else R().layout.headerStyle = v;
  changed(false);
});
$('targetStage').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (!v) delete R().target.stage; else R().target.stage = v;
  changed(false);
});
$('targetTone').addEventListener('change', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const v = ev.target.value;
  if (v === 'classic') delete R().target.tone; else R().target.tone = v;
  changed(false);
});
$('cssInput').addEventListener('input', () => {
  const res = sanitizeCustomCss($('cssInput').value);
  $('cssError').textContent = res.error;
});
$('cssApplyBtn').addEventListener('click', () => {
  if (refuseReadonly()) return;
  const raw = $('cssInput').value.trim();
  const res = sanitizeCustomCss(raw);
  if (res.error) { $('cssError').textContent = res.error; return; }
  if (raw) R().layout.customCss = raw; else delete R().layout.customCss;
  changed(false);
  $('cssDlg').close();
  toast(raw ? '已应用自定义 CSS（仅作用于简历纸张，可撤销）' : '已清空自定义 CSS');
});
$('cssResetBtn').addEventListener('click', () => {
  if (refuseReadonly()) return;
  $('cssInput').value = '';
  $('cssError').textContent = '';
  delete R().layout.customCss;
  changed(false);
  toast('已恢复默认样式');
});
$('fontSize').addEventListener('change', (ev) => { R().layout.fontSize = Number(ev.target.value); changed(false); });
$('syncScroll').addEventListener('change', (ev) => {
  state.prefs.syncScroll = ev.target.checked;
  savePrefs();
  if (ev.target.checked) syncFromEditor();
  toast(ev.target.checked ? '已打开左右联动滚动' : '已关闭左右联动滚动：两边各滚各的，点输入框时右边仍会指到对应那一行');
});
$('density').addEventListener('change', (ev) => { R().layout.density = ev.target.value; changed(false); });
$('accent').addEventListener('change', (ev) => { R().layout.accent = ev.target.value; delete R().layout.accentHex; changed(false); });
$('lhRange').addEventListener('input', (ev) => {
  if (refuseReadonly()) { syncToolbar(); return; }
  R().layout.lineHeight = Math.round(Number(ev.target.value) * 100) / 100;
  changed(false);
});
$('lhReset').addEventListener('click', () => {
  if (refuseReadonly()) return;
  delete R().layout.lineHeight;
  changed(false);
  toast('行距已恢复跟随密度');
});
$('photoWrapMenu').addEventListener('change', (ev) => { if (refuseReadonly()) { ev.target.checked = !ev.target.checked; return; } R().layout.photoWrap = ev.target.checked; changed(true); });
/** 页边距滑块：拖的时候右边纸面跟着变，读数显示毫米；与默认不同时「复原」可点。 */
function syncMargins() {
  const m = pageBox(R().layout);
  const val = { marginT: m.t, marginB: m.b, marginX: m.x };
  document.querySelectorAll('[data-margin]').forEach((el) => { if (document.activeElement !== el) el.value = val[el.dataset.margin]; });
  document.querySelectorAll('[data-margin-val]').forEach((el) => { el.textContent = `${val[el.dataset.marginVal]} mm`; });
  $('marginReset').disabled = m.t === MARGIN.t.def && m.b === MARGIN.b.def && m.x === MARGIN.x.def;
}
$('marginCtl').addEventListener('input', (ev) => {
  const k = ev.target.dataset && ev.target.dataset.margin;
  if (!k) return;
  if (refuseReadonly()) { syncMargins(); return; }
  const lim = MARGIN_KEYS[k];
  R().layout[k] = clampHalf(Number(ev.target.value), lim.min, lim.max);
  changed(false);
});
$('marginReset').addEventListener('click', () => {
  if (refuseReadonly()) return;
  Object.assign(R().layout, { marginT: MARGIN.t.def, marginB: MARGIN.b.def, marginX: MARGIN.x.def });
  changed(false);
  toast('页边距已复原：上 7、下 8、左右 10 mm');
});

/**
 * 按“字号大优先、间距松优先”依次试排，取第一个放得进一页的组合（留 1% 余量给打印误差）。
 * 宁可 10pt 占满 98%，也不为了留白降到 9.5pt。
 */
function autoFit() {
  if (!state.previewReady) return;
  const doc = iframe.contentDocument;
  const candidates = [[11, 'relaxed'], [10.5, 'relaxed'], [10.5, 'standard'], [10, 'standard'], [10.5, 'compact'], [10, 'compact'], [9.5, 'standard'], [9.5, 'compact']];
  const deepCandidates = [[9.5, 'ultra'], [9, 'compact'], [9, 'ultra']];
  const base = R();
  let last = null;
  const tryList = (list, extra) => {
    for (const [fontSize, density] of list) {
      const layout = Object.assign({}, base.layout, extra, { fontSize, density });
      doc.getElementById('extra').textContent = extraCss(layout);
      doc.body.innerHTML = sheetHtml(Object.assign({}, base, { layout }), previewOpts());
      const ratio = fillRatio();
      if (ratio <= 0.99) return { layout, ratio };
      last = { layout, ratio };
    }
    return null;
  };
  document.body.classList.add('measuring-pending');
  let chosen = tryList(candidates, {});
  const fallback = last;
  const pg = pageBox(base.layout);
  const tight = { marginT: Math.min(pg.t, 5), marginB: Math.min(pg.b, 5), marginX: Math.min(pg.x, 8) };
  let narrowed = false;
  let squeezedHeader = '';
  if (!chosen && (tight.marginT < pg.t || tight.marginB < pg.b || tight.marginX < pg.x)) {
    chosen = tryList(candidates, tight);
    narrowed = !!chosen;
  }
  // 仍超出：先尝试压缩页头（整合极简 / 单行极省）再叠加「极密」间距与 9pt，避免直接删经历
  if (!chosen) {
    const hCompact = Object.assign({}, tight, { headerStyle: 'compact' });
    chosen = tryList([[9.5, 'compact'], ...deepCandidates], hCompact);
    if (chosen) { narrowed = true; squeezedHeader = '整合极简页头'; }
  }
  if (!chosen) {
    const hInline = Object.assign({}, tight, { headerStyle: 'inline' });
    chosen = tryList([[9.5, 'ultra'], [9, 'ultra']], hInline);
    if (chosen) { narrowed = true; squeezedHeader = '单行极省页头'; }
  }
  document.body.classList.remove('measuring-pending');
  const pick = chosen || fallback;
  const same = ['fontSize', 'density', 'headerStyle', 'marginT', 'marginB', 'marginX'].every((k) => pick.layout[k] === base.layout[k]);
  base.layout = pick.layout;
  if (!same) changed(false); else updatePreview();
  const label = `${pick.layout.fontSize}pt · ${DENSITIES[pick.layout.density].label}`;
  const m = pageBox(pick.layout);
  if (chosen) toast(`已调整为 ${label}${squeezedHeader ? ` + ${squeezedHeader}` : ''}${narrowed ? `，页边距上 ${m.t} / 下 ${m.b} / 左右 ${m.x} mm` : ''}，一页占用 ${Math.round(pick.ratio * 100)}%${pick.ratio > 0.96 ? '（偏满但放得下）' : ''}`);
  else toast(`最紧凑的 ${label} 仍超出一页约 ${Math.ceil((pick.ratio - 1) * printableMm(pick.layout))}mm：看「体检」里的「一页压行建议」，精简孤行或隐藏次要经历`);
}

/* =================== 查找 =================== */
let findIndex = 0;

function openFind() {
  if (!$('findDlg').open) $('findDlg').showModal();
  const inp = $('findInput');
  inp.focus();
  inp.select();
}

function findHits() {
  return searchResume(R(), $('findInput').value);
}

function markHit(text, q) {
  const t = esc(text);
  const needle = esc(q);
  if (!needle) return t;
  const i = t.toLowerCase().indexOf(needle.toLowerCase());
  return i < 0 ? t : `${t.slice(0, i)}<mark>${t.slice(i, i + needle.length)}</mark>${t.slice(i + needle.length)}`;
}

function renderFind() {
  const q = $('findInput').value.trim();
  const box = $('findList');
  if (!q) {
    box.innerHTML = `<p class="hint">输入关键词，会在这份简历的正文和备注里找。<br>面试前想确认“我到底写没写过 Kafka”，比在打印稿上翻快。</p>`;
    findIndex = 0;
    return;
  }
  const hits = findHits();
  if (!hits.length) { box.innerHTML = `<p class="hint">没找到「${esc(q)}」。注意：只在当前这份简历里找，隐藏的经历也会找出来。</p>`; findIndex = 0; return; }
  const KIND = { section: '分区', entry: '经历', memo: '备注', line: '技能行', profile: '基本信息' };
  box.innerHTML = `<p class="hint" style="margin-top:0">找到 ${hits.length} 处，↑↓ 选择、Enter 跳过去。</p>${hits.map((h, i) => `<div class="find-hit${i === findIndex ? ' on' : ''}" data-loc="${attr(h.path)}">
      <div class="find-where">${esc(h.where)}${KIND[h.kind] ? `<span class="find-kind">${KIND[h.kind]}</span>` : ''}</div>
      <div class="find-snip">${markHit(h.snippet, q)}</div></div>`).join('')}`;
}

function moveFind(step) {
  const hits = findHits();
  if (!hits.length) return;
  findIndex = (findIndex + step + hits.length) % hits.length;
  renderFind();
  const row = $('findList').querySelectorAll('.find-hit')[findIndex];
  if (row) row.scrollIntoView({ block: 'nearest' });
}

function openFindHit(i) {
  const hits = findHits();
  const hit = hits[Number.isInteger(i) ? i : findIndex];
  if (!hit) return;
  $('findDlg').close();
  locate(hit.path);
}

$('findInput').addEventListener('input', () => { findIndex = 0; renderFind(); });
$('findInput').addEventListener('keydown', (ev) => {
  if (composing(ev)) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); moveFind(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); moveFind(-1); }
  else if (ev.key === 'Enter') { ev.preventDefault(); openFindHit(); }
});
$('findList').addEventListener('click', (ev) => {
  const row = ev.target.closest('[data-loc]');
  if (row) openFindHit([...$('findList').querySelectorAll('.find-hit')].indexOf(row));
});
$('replaceOneBtn').addEventListener('click', () => {
  if (refuseReadonly()) return;
  const q = $('findInput').value;
  const rep = $('replaceInput').value;
  const hits = findHits();
  const hit = hits[findIndex];
  if (!q || !hit) { toast('请先输入查找词并选中命中项'); return; }
  const res = replaceInResume(R(), q, rep, hit.path);
  if (!res.count) { toast('该位置未找到匹配内容'); return; }
  changed(true);
  renderFind();
  toast(`已替换当前项中的 ${res.count} 处（Ctrl+Z 可撤销）`, { label: '撤销', run: () => commands.undo() });
});
$('replaceAllBtn').addEventListener('click', () => {
  if (refuseReadonly()) return;
  const q = $('findInput').value;
  const rep = $('replaceInput').value;
  if (!q) { toast('请先输入要查找的词'); $('findInput').focus(); return; }
  const res = replaceInResume(R(), q, rep);
  if (!res.count) { toast(`没有找到「${q}」`); return; }
  changed(true);
  renderFind();
  toast(`已全部替换 ${res.count} 处（涉及 ${res.paths.length} 个字段，Ctrl+Z 可撤销）`, { label: '撤销', run: () => commands.undo() });
});

$('panel').addEventListener('keydown', (ev) => {
  const it = ev.target.closest && ev.target.closest('[data-next]');
  if (it && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); runNext(Number(it.dataset.next)); }
});



/* =================== 命令面板 (Ctrl+K)、ATS 机读模拟与交互式引导 =================== */
let cmdIndex = 0;
function cmdItems() {
  const base = [
    { cat: '版式', label: '打开模板画廊（13 套皮肤，含 3 套极省高密排版）', kw: 'template skin gallery dense 模板 皮肤 极省 压缩', run: () => commands.tplGallery() },
    { cat: '版式', label: '页头压缩：整合极简（居中/两行，省约 18mm）', kw: 'header compact 页头 压缩 整合 省空间', run: () => { if (refuseReadonly()) return; R().layout.headerStyle = 'compact'; changed(false); toast('已切换为「整合极简」压缩页头'); } },
    { cat: '版式', label: '页头压缩：单行极省（姓名与联系同行，省约 25mm）', kw: 'header inline oneliner 页头 单行 极限 压缩', run: () => { if (refuseReadonly()) return; R().layout.headerStyle = 'inline'; changed(false); toast('已切换为「单行极省」压缩页头'); } },
    { cat: '版式', label: '切换主题色 / 自定义十六进制色', kw: 'color accent hex 颜色 配色', run: () => toggleColorPopover() },
    { cat: '版式', label: '打开 极速裁切板（按毫米查看各段高度，快速显隐与排分区）', kw: 'tailor budget cut hide reorder 裁切 空间 预算 隐藏 排序', run: () => commands.quickTailor() },
    { cat: '版式', label: '自动一页（智能调字号与间距）', kw: 'autofit onepage 自动 一页', run: () => commands.autofit() },
    { cat: '版式', label: '切换页头居中 / 靠左对齐', kw: 'align center header 对齐 居中', run: () => commands.toggleHeaderAlign() },
    { cat: '版式', label: '切换正文两端对齐', kw: 'justify 两端 对齐', run: () => commands.toggleJustify() },
    { cat: '版式', label: '自定义 CSS（高级样式微调）', kw: 'css style 自定义', run: () => commands.customCss() },
    { cat: '编辑', label: '切换 表单编辑 / Markdown 直编', kw: 'markdown md form 模式', run: async () => { if (!(await ensureMdSynced(true))) return; state.editorMode = state.editorMode === 'md' ? 'form' : 'md'; state.mdDraft = state.editorMode === 'md' ? resumeMarkdown(R()) : null; renderEditor(); syncToolbar(); } },
    { cat: '编辑', label: '一键全文排版清洗（标点空格 / 箭头 / 机械格式）', kw: 'polish clean fix lint format 清洗 标点 空格 格式', run: () => commands.polishText() },
    { cat: '编辑', label: '在简历与备注中查找', kw: 'find search 查找 搜索', kbd: 'Ctrl+F', run: () => commands.find() },
    { cat: '视图', label: '切换 专注模式（隐藏右侧助手栏）', kw: 'zen focus 专注 全屏', run: () => commands.toggleZen() },
    { cat: '视图', label: '打开 工作台外观与画风设置（6 套主题 / 浅色活动栏 / 自定义配色）', kw: 'appearance theme palette color rail 外观 画风 颜色 配色 主题 活动栏', run: () => commands.appearance() },
    { cat: '视图', label: '切换 浅色 / 深色界面主题', kw: 'dark light theme 深色 暗色 浅色', run: () => commands.toggleTheme() },
    { cat: '视图', label: '切换 HR 6 秒扫读视角', kw: 'skim hr 扫读 视角', run: () => commands.skim() },
    { cat: '视图', label: '打开 ATS 机读解析模拟', kw: 'ats parser 机读 招聘系统', run: () => commands.atsSim() },
    { cat: '视图', label: '切换 预览原稿右侧体检批注', kw: 'annotate pin 批注 标记', run: () => commands.toggleAnnotate() },
    { cat: '视图', label: '切换 脱敏分享模式', kw: 'mask privacy 脱敏 隐私', run: () => commands.mask() },
    { cat: 'AI', label: '打开 AI 改写与事实护栏', kw: 'ai rewrite api deepseek openai 改写', run: () => commands.aiResume() },
    { cat: '导出', label: '导出 PDF（含导出前检查）', kw: 'pdf print 导出 打印', kbd: 'Ctrl+P', run: () => commands.pdf() },
    { cat: '导出', label: '导出 Word 兼容版（.doc）', kw: 'word doc docx 导出', run: () => commands.wordDoc() },
    { cat: '导出', label: '导出 杂志风离线 HTML 诊断报告', kw: 'report html 诊断 报告', run: () => commands.reportHtml() },
    { cat: '导出', label: '导出 单文件 HTML 简历', kw: 'html 网页', run: () => commands.html() },
    { cat: '导出', label: '导出 Markdown 文本', kw: 'md markdown', run: () => commands.md() },
    { cat: '导出', label: '导出 纯文本简历（.txt，无 Markdown 符号）', kw: 'txt plain text 纯文本 网申', run: () => commands.plainTxt() },
    { cat: '投递', label: '打开 Offer 薪资与总包横向对比', kw: 'offer salary package compare 薪资 总包 对比', run: () => commands.offerCompare() },
    { cat: '导出', label: '下载全部数据备份（JSON）', kw: 'backup json 备份', run: () => commands.backup() },
    { cat: '助手', label: '切换到 体检 / JD 匹配 / 面试准备 / 投递 / 网申', kw: 'tab jd prep apps apply 助手', run: () => { showHelper(); setTab('jd'); savePrefs(); renderAssistant(); } },
    { cat: '文档', label: '立即保存一版带名称的里程碑快照', kw: 'snapshot milestone backup history 快照 里程碑 存档', run: () => commands.manualSnap() },
    { cat: '文档', label: '同步基本信息与证件照到全部简历版本', kw: 'sync profile photo multi docs 同步 基本信息 证件照 多版本', run: () => commands.syncProfileAll() },
    { cat: '文档', label: '运行 工作台健康与数据完整性自检', kw: 'diagnostics storage health audit 自检 诊断 存储', run: () => commands.diagnostics() },
    { cat: '文档', label: '管理我的简历（切换 / 复制 / 新建）', kw: 'docs resume 简历 多版本', run: () => { state.docsView = 'list'; commands.docs(); } },
    { cat: '文档', label: '打开 多版本经历矩阵（跨版本一键开关或导入经历）', kw: 'matrix multi version experience 矩阵 经历 多版本', run: () => { state.docsView = 'matrix'; commands.docs(); } },
    { cat: '文档', label: '导入旧简历（Word / PDF / 文本）', kw: 'import docx pdf 导入', run: () => commands.importOpen() },
    { cat: '版式', label: '打开精细排版与正文墨色矩阵', kw: 'typo spacing margin ink 间距 字号 颜色', run: () => commands.typoModal() },
    { cat: '版式', label: '打开原创矢量图标库（:star: / :github:）', kw: 'icon svg 图标', run: () => commands.iconModal() },
    { cat: '版式', label: '切换 A4 分页 / 无限长纸模式', kw: 'paper long paged 长纸 分页', run: () => commands.togglePaperMode() },
    { cat: '版式', label: '切换 中文 / EN 双语简历排版模式', kw: 'lang english zh en 英文 双语', run: () => commands.toggleLang() },
    { cat: '视图', label: '显示 / 隐藏打印页边距安全线', kw: 'safe margin guide 安全线 页边距', run: () => { state.safeGuide = !state.safeGuide; syncToolbar(); applySafeGuide(); } },
    { cat: '版式', label: '将当前版式保存为「我的样式预设」', kw: 'preset save style 样式 预设', run: () => commands.saveStylePreset() },
    { cat: '编辑', label: '切换到 版面微调模式（直接拖动原稿段落 / 纸张规格）', kw: 'free canvas layout 微调 拖动', run: async () => { if (!(await ensureMdSynced(true))) return; state.editorMode = state.editorMode === 'free' ? 'form' : 'free'; state.mdDraft = null; renderEditor(); syncToolbar(); } },
    { cat: '视图', label: '收起 / 展开左侧编辑区', kw: 'collapse editor sidebar 折叠 编辑区', run: () => commands.toggleEditor() },
    { cat: '视图', label: '查看 评分迭代趋势与成就勋章墙', kw: 'trend medal insights 趋势 勋章', run: () => commands.insights() },
    { cat: '导出', label: '导出 高清 PNG 图片（2x DPI）', kw: 'png image 图片 导出', run: () => commands.exportPng() },
    { cat: '导出', label: '导出 矢量 SVG 图片', kw: 'svg vector 矢量 导出', run: () => commands.exportSvg() },
    { cat: '帮助', label: '启动 5 步交互式新手引导', kw: 'tour guide 新手 引导', run: () => commands.tour() },
    { cat: '帮助', label: '打开完整使用说明与快捷键', kw: 'help 说明 快捷键', kbd: '?', run: () => commands.help() },
  ];
  Object.entries(TEMPLATES).forEach(([k, v]) => {
    base.push({
      cat: '皮肤', label: `切换模板：${v.label}`, kw: `template skin ${k} ${v.label} ${v.hint}`,
      run: () => { if (refuseReadonly()) return; if (k === 'asu') delete R().layout.template; else R().layout.template = k; changed(false); toast(`已切换为「${v.label}」`); },
    });
  });
  return base;
}
function filteredCmds() {
  const q = str($('cmdInput') && $('cmdInput').value).trim().toLowerCase();
  const all = cmdItems();
  if (!q) return all.slice(0, 14);
  return all.filter((c) => `${c.cat} ${c.label} ${c.kw}`.toLowerCase().includes(q)).slice(0, 18);
}
function renderCmdList() {
  const list = filteredCmds();
  if (cmdIndex >= list.length) cmdIndex = 0;
  $('cmdList').innerHTML = list.length
    ? list.map((c, i) => `<button type="button" class="cmd-row${i === cmdIndex ? ' on' : ''}" data-cmd-idx="${i}"><span class="cmd-cat">${esc(c.cat)}</span><span class="grow">${esc(c.label)}</span>${c.kbd ? `<kbd class="cmd-kbd">${esc(c.kbd)}</kbd>` : ''}</button>`).join('')
    : '<p class="hint" style="padding:12px">未找到匹配命令，试试输入「模板」「Word」「ATS」「深色」「一页」。</p>';
}
function openCmdPalette() {
  cmdIndex = 0;
  $('cmdInput').value = '';
  renderCmdList();
  if (!$('cmdDlg').open) $('cmdDlg').showModal();
  $('cmdInput').focus();
}
function runCmdIdx(idx) {
  const item = filteredCmds()[idx];
  if (!item) return;
  $('cmdDlg').close();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  setTimeout(() => item.run(), 40);
}
$('cmdInput').addEventListener('input', () => { cmdIndex = 0; renderCmdList(); });
$('cmdInput').addEventListener('keydown', (ev) => {
  if (composing(ev)) return;
  const n = filteredCmds().length;
  if (!n) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); ev.stopPropagation(); cmdIndex = (cmdIndex + 1) % n; renderCmdList(); const r = $('cmdList').querySelector('.cmd-row.on'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); ev.stopPropagation(); cmdIndex = (cmdIndex - 1 + n) % n; renderCmdList(); const r = $('cmdList').querySelector('.cmd-row.on'); if (r) r.scrollIntoView({ block: 'nearest' }); }
  else if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); runCmdIdx(cmdIndex); }
});
$('cmdList').addEventListener('click', (ev) => {
  const row = ev.target.closest('[data-cmd-idx]');
  if (row) runCmdIdx(Number(row.dataset.cmdIdx));
});

function openAtsSim() {
  const ats = atsSimulate(R());
  const cls = ats.score >= 85 ? 'ok' : ats.score >= 70 ? 'warn' : 'bad';
  const fieldsHtml = ats.fields.map((f) => `<div class="ats-field${f.ok ? '' : ' bad'}"><b>${esc(f.label)} ${f.ok ? '✓' : '⚠'}</b><span>${esc(f.value || '未识别到')}</span></div>`).join('');
  const warnHtml = ats.warnings.length
    ? ats.warnings.map((w) => `<div class="issue"><span class="lv ${w.level}">${LV[w.level]}</span><span class="grow">${esc(w.msg)}</span></div>`).join('')
    : '<p class="ok-text" style="margin:4px 0 10px">✓ 未发现 ATS 机读解析障碍：姓名、联系方式、学历届别与纯文本顺序均清晰可识别。</p>';
  $('atsBody').innerHTML = `
    <div class="ats-head"><div><b style="font-size:14.5px">${esc(ats.verdict)}</b><div class="muted" style="margin-top:3px">模拟企业招聘系统（北森 / Moka / Greenhouse）抽取单栏纯文本与结构化字段</div></div><div class="ats-score ${cls}">${ats.score}<small style="font-size:12px;color:var(--muted)"> / 100</small></div></div>
    <div class="sub-title" style="margin-top:0">结构化字段抽取结果</div>
    <div class="ats-fields">${fieldsHtml}</div>
    <div class="sub-title">机读风险提示</div>
    ${warnHtml}
    <div class="row" style="margin-top:12px"><div class="sub-title" style="margin:0">ATS 线性纯文本流（与文字型 PDF 抽取顺序一致）</div><span class="grow"></span><button class="btn mini" type="button" id="atsCopyBtn">复制纯文本</button></div>
    <pre class="ats-pre">${esc(ats.linearText)}</pre>`;
  $('atsCopyBtn').onclick = () => copyAndTell(ats.linearText, '已复制 ATS 纯文本流');
  $('atsDlg').showModal();
  $('atsCopyBtn').focus();
}

const TOUR_STEPS = [
  { sel: '#editor .editor-sticky', title: '表单 / Markdown / 版面微调 + 极速裁切', desc: '顶部随时切换表单、带行号 Markdown 与版面微调；点「裁切」或顶栏占用率即可按毫米查看各段高度并快速显隐经历。' },
  { sel: '#previewBar', title: '13 套零位移皮肤 + 页头压缩与精调', desc: '点「模板画廊」预览 13 套纯 CSS 皮肤（含 3 套极省高密模板），支持独立页头整合/单行压缩、极密间距、「自动一页」与「精调 ▾」。' },
  { sel: '#panel', title: '五维健康度 + A4 空间预算分析仪', desc: '实时拆解页头与各分区毫米占比，提供一页压行建议、一键排版清洗、原稿侧边批注与离线诊断报告导出。' },
  { sel: '#cmdBtn', title: '⌘K / Ctrl+K 全局命令面板与专注模式', desc: '随时按 Ctrl+K 快速切换皮肤、极速裁切、全文清洗、开启 ATS 机读模拟或切换深色模式；点右侧「专注」可全神精修。' },
  { sel: '[data-cmd="pdf"]', title: '多格式离线导出 + 投递与面试闭环', desc: '支持 PDF、Word(.doc)、PNG、SVG、纯文本与里程碑快照；右侧「投递」「面试准备」可冻结版本、核算 Offer 与口述演练。' },
];
let tourIdx = 0;
function renderTourStep() {
  const layer = $('tourLayer');
  const step = TOUR_STEPS[tourIdx];
  if (!layer || !step) { closeTour(); return; }
  const target = document.querySelector(step.sel);
  const ring = $('tourRing');
  const card = $('tourCard');
  $('tourStep').textContent = `STEP ${tourIdx + 1} / ${TOUR_STEPS.length}`;
  $('tourTitle').textContent = step.title;
  $('tourDesc').textContent = step.desc;
  $('tourPrev').disabled = tourIdx === 0;
  $('tourNext').textContent = tourIdx === TOUR_STEPS.length - 1 ? '开始使用' : '下一步';
  if (target && target.getClientRects().length) {
    const r = target.getBoundingClientRect();
    const pad = 4;
    Object.assign(ring.style, { display: 'block', left: `${Math.max(2, r.left - pad)}px`, top: `${Math.max(2, r.top - pad)}px`, width: `${Math.min(window.innerWidth - 4, r.width + pad * 2)}px`, height: `${Math.min(window.innerHeight - 4, r.height + pad * 2)}px` });
    const cw = Math.min(340, window.innerWidth - 24);
    const ch = card.offsetHeight || 175;
    let left = Math.max(12, Math.min(r.left, window.innerWidth - cw - 12));
    let top = r.bottom + 14;
    if (top + ch > window.innerHeight - 12) top = Math.max(12, r.top - ch - 14);
    Object.assign(card.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
  } else {
    ring.style.display = 'none';
    Object.assign(card.style, { left: `${Math.round((window.innerWidth - 340) / 2)}px`, top: '20vh' });
  }
}
function startTour() {
  if (state.zen) commands.toggleZen();
  tourIdx = 0;
  $('tourLayer').classList.add('open');
  renderTourStep();
}
function closeTour() {
  const layer = $('tourLayer');
  if (layer) layer.classList.remove('open');
}
$('tourSkip').addEventListener('click', closeTour);
$('tourBackdrop').addEventListener('click', closeTour);
$('tourPrev').addEventListener('click', () => { if (tourIdx > 0) { tourIdx -= 1; renderTourStep(); } });
$('tourNext').addEventListener('click', () => { if (tourIdx < TOUR_STEPS.length - 1) { tourIdx += 1; renderTourStep(); } else closeTour(); });

/* =================== 顶栏直改名、精细排版矩阵、图标库与趋势勋章墙 =================== */
$('docTitleInline').addEventListener('change', () => {
  if (refuseReadonly()) { syncToolbar(); return; }
  const next = $('docTitleInline').value.trim();
  if (!next) { syncToolbar(); return; }
  activeDoc().name = next;
  persist();
  syncToolbar();
  toast(`已重命名为「${next}」`);
});
$('docTitleInline').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && !composing(ev)) { ev.preventDefault(); $('docTitleInline').blur(); }
});

function renderTypoDlg() {
  const l = R().layout;
  const tp = l.typo || {};
  $('typoGrid').innerHTML = Object.entries(TYPO_SPEC).map(([k, sp]) => {
    const val = tp[k] != null ? tp[k] : sp.def;
    return `<div class="typo-row"><div class="tr-top"><b>${esc(sp.label)}</b><span data-typo-val="${k}">${val} ${sp.unit}</span></div><input type="range" data-typo-key="${k}" min="${sp.min}" max="${sp.max}" step="${sp.step}" value="${val}"></div>`;
  }).join('');
  const curInk = (l.textColor || '#151515').toLowerCase();
  $('inkSwatches').innerHTML = Object.entries(TEXT_COLORS).map(([, v]) => `<button type="button" class="ink-btn${curInk === v.hex ? ' on' : ''}" data-ink="${v.hex}"><i style="background:${v.hex}"></i><span>${esc(v.label)}</span></button>`).join('')
    + `<label class="ink-btn" title="自定义正文颜色"><input type="color" id="inkCustomPicker" value="${curInk}" style="width:18px;height:18px;padding:0;border:0;background:transparent;cursor:pointer"><span>自选</span></label>`;
}
$('typoGrid').addEventListener('input', (ev) => {
  const k = ev.target && ev.target.dataset && ev.target.dataset.typoKey;
  if (!k || refuseReadonly()) return;
  const sp = TYPO_SPEC[k];
  const v = Number(ev.target.value);
  const l = R().layout;
  if (!l.typo) l.typo = {};
  if (v === sp.def) delete l.typo[k]; else l.typo[k] = v;
  if (!Object.keys(l.typo).length) delete l.typo;
  const lab = $('typoGrid').querySelector(`[data-typo-val="${k}"]`);
  if (lab) lab.textContent = `${v} ${sp.unit}`;
  changed(false);
});
$('inkSwatches').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-ink]');
  if (!b || refuseReadonly()) return;
  const hex = b.dataset.ink;
  if (hex === '#151515') delete R().layout.textColor; else R().layout.textColor = hex;
  changed(false);
  renderTypoDlg();
});
$('inkSwatches').addEventListener('input', (ev) => {
  if (ev.target && ev.target.id === 'inkCustomPicker' && !refuseReadonly()) {
    const hex = ev.target.value.toLowerCase();
    if (hex === '#151515') delete R().layout.textColor; else R().layout.textColor = hex;
    changed(false);
  }
});
$('typoResetBtn').addEventListener('click', () => {
  if (refuseReadonly()) return;
  delete R().layout.typo;
  delete R().layout.textColor;
  changed(false);
  renderTypoDlg();
  toast('已恢复默认字号、段间距与正文墨色');
});

function renderIconDlg() {
  $('iconDlgGrid').innerHTML = Object.entries(INLINE_ICONS).map(([k, v]) => `<button type="button" class="icon-pick-btn" data-pick-icon="${k}" title="点击插入 :${k}:">${inlineIconSvg(k, 18)}<span>${esc(v.label)}</span><small class="muted">:${k}:</small></button>`).join('');
}
$('iconDlgGrid').addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-pick-icon]');
  if (!b) return;
  const k = b.dataset.pickIcon;
  $('iconDlg').close();
  if (state.editorMode === 'free') { addFreeItem('icon', k); toast(`已添加「${INLINE_ICONS[k].label}」图标到纸面`); return; }
  const token = `:${k}: `;
  const ta = state.lastFocusedPath ? editorEl.querySelector(`[data-path="${state.lastFocusedPath}"]`) : null;
  if (ta && !refuseReadonly()) {
    const s = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const e = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
    ta.value = ta.value.slice(0, s) + token + ta.value.slice(e);
    setPath(R(), state.lastFocusedPath, ta.value);
    if (ta.tagName === 'TEXTAREA') autoGrow(ta);
    changed(false);
    ta.focus();
    toast(`已插入图标短码 :${k}:（可撤销）`);
  } else {
    await copyAndTell(`:${k}:`, `已复制图标短码 :${k}:，粘贴到任意要点或技能行即可显示图标`);
  }
});

function renderInsightsDlg() {
  const issues = state.lastIssues && state.lastIssues.length ? state.lastIssues : lintResume(R(), { fill: state.fill, mask: false, geom: state.geom });
  const ctx = { fill: state.fill, geom: state.geom, avail: lib().avail };
  const h = resumeHealth(R(), issues, ctx);
  const hist = activeDoc() ? getScoreHistory(activeDoc().id) : [];
  const badges = resumeBadges(R(), issues, h, ctx);
  let trendBlock = '<p class="hint">随着你持续修改和精修简历，这里会自动记录每次体检快照并绘制健康度演进曲线。</p>';
  if (hist.length >= 2) {
    const w = 720;
    const ht = 120;
    const pts = hist.map((p, idx) => {
      const x = Math.round((idx / (hist.length - 1)) * (w - 40) + 20);
      const y = Math.round(ht - 22 - (Math.max(0, Math.min(100, p.total)) / 100) * (ht - 42));
      return { x, y, total: p.total, ts: p.ts };
    });
    const delta = hist[hist.length - 1].total - hist[0].total;
    const sign = delta > 0 ? `+${delta}` : String(delta);
    trendBlock = `<div class="ver-box"><div class="row" style="justify-content:space-between;margin-bottom:6px"><b>健康度演进曲线（最近 ${hist.length} 次快照）</b><span class="pill ${delta >= 0 ? 'tone-green' : 'tone-amber'}">${hist[0].total} → ${hist[hist.length - 1].total}（${sign} 分）</span></div>
      <svg viewBox="0 0 ${w} ${ht}" style="width:100%;height:120px;display:block"><polyline fill="none" stroke="var(--blue)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}"/>${pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="var(--blue)"/><text x="${p.x}" y="${p.y - 8}" text-anchor="middle" fill="var(--muted)" font-size="11">${p.total}</text>`).join('')}</svg></div>`;
  }
  const earnedN = badges.filter((b) => b.earned).length;
  const medalsHtml = `<div class="medal-grid">${badges.map((b) => `<div class="medal-card${b.earned ? ' earned' : ''}"><div class="medal-ico">${b.earned ? '✓' : '○'}</div><div><b>${esc(b.title)}</b><small>${esc(b.desc)}</small></div></div>`).join('')}</div>`;
  $('insightsBody').innerHTML = `<div class="sub-title" style="margin-top:0">当前健康度：${h.total} / 100 · 已达成 ${earnedN} / ${badges.length} 枚客观勋章</div>${trendBlock}<div class="sub-title">客观里程碑勋章墙</div>${medalsHtml}`;
}

$('fill').addEventListener('click', () => commands.quickTailor());
editorEl.addEventListener('click', (ev) => {
  const bAct = ev.target.closest('[data-budget-act]');
  if (bAct) { applyBudgetQuickAct(bAct.dataset.budgetAct); }
});
const STAR_VERBS = [
  ['架构与设计', ['设计', '重构', '搭建', '抽象', '拆分', '封装']],
  ['性能与成本', ['优化', '压缩', '削峰', '缓存', '异步化', '降本']],
  ['稳定与排障', ['定位', '根治', '兜底', '限流', '幂等化', '压测验证']],
  ['AI 与数据', ['构建', '微调', '评测', '检索增强', '编排', '量化对比']],
  ['推进与增长', ['主导', '推动上线', '沉淀', '打通', '提升转化', '复盘']],
];
const STAR_TEMPLATES = [
  ['瓶颈 → 机制 → 量化结果', '针对【核心瓶颈】，引入【关键机制/架构】，将【核心指标】由 **【原值】** 优化至 **【新值】**。'],
  ['0→1 工程落地与可靠性', '独立设计并落地【模块/服务】，通过【并发/容错机制】保障一致性，核心链路补齐 **【N】项** 自动化测试。'],
  ['AI / Agent 评测闭环', '整理 **【N】条** 真实评测集，结合【规则校验/检索优化】逐项对比，将【错误/幻觉指标】由 **【A】** 降至 **【B】**。'],
  ['故障定位与稳定性治理', '定位线上【具体故障/超时原因】，通过【排查手段与修复方案】消除隐患，P99 延迟稳定在 **【X】ms** 以内。'],
];
let starTargetPath = '';
let starTab = 'verbs';

function closeStarPopover() {
  const pop = $('starPopover');
  if (pop) pop.classList.remove('open');
  starTargetPath = '';
}
function renderStarPopover() {
  const pop = $('starPopover');
  if (!pop) return;
  const body = starTab === 'verbs'
    ? `<p class="hint" style="margin:0 0 6px">尽量少用「参与、负责、协助」等弱动词，点选强动作词直接插入光标处：</p>${STAR_VERBS.map(([g, list]) => `<div class="star-group"><b>${esc(g)}</b><div class="star-verbs">${list.map((v) => `<button type="button" data-star-ins="${attr(v)}">${esc(v)}</button>`).join('')}</div></div>`).join('')}`
    : `<p class="hint" style="margin:0 0 4px">点击插入高密度 STAR 骨架，带【】的占位符会自动由体检追踪直到替换成真实数据：</p>${STAR_TEMPLATES.map(([lb, txt]) => `<button type="button" class="star-tpl-btn" data-star-ins="${attr(txt)}"><small>${esc(lb)}</small>${esc(txt)}</button>`).join('')}`;
  pop.innerHTML = `<div class="star-head"><div class="app-seg" role="tablist"><button type="button" class="${starTab === 'verbs' ? 'on' : ''}" data-star-tab="verbs">强动词</button><button type="button" class="${starTab === 'tpl' ? 'on' : ''}" data-star-tab="tpl">成果句式</button></div><button type="button" class="btn mini ghost" data-star-close="1">×</button></div>${body}`;
}
function openStarPopover(anchorBtn, path) {
  const pop = $('starPopover');
  if (!pop) return;
  if (pop.classList.contains('open') && starTargetPath === path) { closeStarPopover(); return; }
  starTargetPath = path;
  renderStarPopover();
  const r = anchorBtn.getBoundingClientRect();
  const w = Math.min(390, window.innerWidth - 20);
  pop.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - w - 10))}px`;
  pop.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 280)}px`;
  pop.classList.add('open');
}
if ($('starPopover')) {
  $('starPopover').addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (ev.target.closest('[data-star-close]')) { closeStarPopover(); return; }
    const tb = ev.target.closest('[data-star-tab]');
    if (tb) { starTab = tb.dataset.starTab; renderStarPopover(); return; }
    const ins = ev.target.closest('[data-star-ins]');
    if (!ins || !starTargetPath || refuseReadonly()) return;
    const ta = editorEl.querySelector(`[data-path="${starTargetPath}"]`);
    if (!ta) { closeStarPopover(); return; }
    const txt = ins.dataset.starIns;
    const s = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const e = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
    ta.value = ta.value.slice(0, s) + txt + ta.value.slice(e);
    setPath(R(), starTargetPath, ta.value);
    autoGrow(ta);
    const pill = editorEl.querySelector(`.bullet-pill[data-bullet-meta="${starTargetPath}"]`);
    if (pill) {
      const c = bulletCraftInfo(ta.value);
      pill.className = `bullet-pill${c.cls ? ` ${c.cls}` : ''}`;
      pill.textContent = c.label;
      pill.title = c.title;
    }
    changed(false);
    ta.focus();
    const pos = s + txt.length;
    try { ta.setSelectionRange(pos, pos); } catch (err) { /* ignore */ }
    closeStarPopover();
  });
}

$('tailorBody').addEventListener('click', (ev) => {
  const bAct = ev.target.closest('[data-budget-act]');
  if (bAct) { applyBudgetQuickAct(bAct.dataset.budgetAct); return; }
  const pw = ev.target.closest('[data-plan-widow]');
  if (pw) {
    $('tailorDlg').close();
    locate(pw.dataset.planWidow);
    if (pw.dataset.planTail) selectTail(pw.dataset.planWidow, Number(pw.dataset.planTail));
    return;
  }
  const ph = ev.target.closest('[data-plan-hide]');
  if (ph) {
    if (refuseReadonly()) return;
    const [si, ei] = ph.dataset.planHide.split(':').map(Number);
    const sec = R().sections[si];
    const e = sec && sec.entries && sec.entries[ei];
    if (!e) return;
    e.hidden = true;
    changed(true);
    renderTailorDlg();
    toast(`已本版隐藏「${e.org || '该段经历'}」（Ctrl+Z 可撤销）`);
    return;
  }
  const bJump = ev.target.closest('[data-budget-jump]');
  if (bJump) { $('tailorDlg').close(); locate(bJump.dataset.budgetJump); return; }
  const jmp = ev.target.closest('[data-tailor-jump]');
  if (jmp) { $('tailorDlg').close(); locate(jmp.dataset.tailorJump); return; }
  const mv = ev.target.closest('[data-tailor-sec-move]');
  if (mv) {
    if (refuseReadonly()) return;
    const [siStr, dStr] = mv.dataset.tailorSecMove.split(':');
    const si = Number(siStr);
    const delta = Number(dStr);
    const secs = R().sections;
    const next = si + delta;
    if (next < 0 || next >= secs.length) return;
    const [moved] = secs.splice(si, 1);
    secs.splice(next, 0, moved);
    changed(true);
    renderTailorDlg();
    toast(`已调整「${moved.title}」顺序（Ctrl+Z 可撤销）`);
  }
});
$('tailorBody').addEventListener('change', (ev) => {
  const chk = ev.target.closest('[data-tailor-entry]');
  if (!chk) return;
  if (refuseReadonly()) { renderTailorDlg(); return; }
  const [si, ei] = chk.dataset.tailorEntry.split(':').map(Number);
  const s = R().sections[si];
  const e = s && s.entries && s.entries[ei];
  if (!e) return;
  e.hidden = !chk.checked;
  changed(true);
  renderTailorDlg();
  toast(e.hidden ? `已隐藏「${e.org || '该段经历'}」（内容与备注保留，Ctrl+Z 可撤销）` : `已重新显示「${e.org || '该段经历'}」`);
});

async function openDiagnostics() {
  const body = $('diagBody');
  if (!body || !state.library) return;
  const info = auditLibraryIntegrity(state.library);
  const usedBytes = storageUsage(STORE);
  const usedKb = Math.max(1, Math.round(usedBytes / 1024));
  const quotaPct = Math.max(1, Math.round((usedBytes / STORAGE_QUOTA_CHARS) * 100));
  let idbOk = false;
  let histN = 0;
  try {
    const hs = await listHistory(activeDoc().id);
    idbOk = true;
    histN = hs.length;
  } catch (e) { idbOk = false; }
  const mdDirty = state.editorMode === 'md' && state.mdDraft != null && state.mdDraft.trim() !== resumeMarkdown(R()).trim();
  const lastBk = state.prefs.lastBackupAt;
  const bkDays = lastBk ? Math.floor((Date.now() - lastBk) / 86400000) : null;
  const rows = [
    ['本地存储（localStorage）', STORE.ok ? '正常可写' : '受限（仅内存）', STORE.ok ? 'tone-green' : 'tone-red', `${usedKb} KB · 占浏览器配额 ${quotaPct}%`],
    ['历史数据库（IndexedDB）', idbOk ? '正常' : '不可用', idbOk ? 'tone-green' : 'tone-amber', idbOk ? `当前简历保留 ${histN} 版历史快照` : '无法保存自动历史，请定期下载备份'],
    ['图片去重资产库', info.assetCount ? `已去重 ${info.assetCount} 张` : '暂无外置图片', 'tone-blue', '证件照、经历图标与纸面插图多版本共享同一份编码'],
    ['简历库引用完整性', info.healthy ? '完整无孤立项' : `发现 ${info.orphanSnaps.length} 份孤立快照`, info.healthy ? 'tone-green' : 'tone-amber', `共 ${info.docCount} 份简历 · ${info.appCount} 条投递 · ${info.snapCount} 份冻结版`],
    ['编辑区草稿状态', mdDirty ? '有未同步 Markdown 草稿' : '全部已同步', mdDirty ? 'tone-amber' : 'tone-green', mdDirty ? '保存、切换或导出前会自动提示同步' : '表单 / Markdown / 预览三方数据一致'],
    ['最近离线备份', lastBk ? (bkDays ? `${bkDays} 天前` : '今天已备份') : '尚未下载备份', !lastBk || bkDays >= 7 ? 'tone-amber' : 'tone-green', '换电脑或清浏览器缓存前建议保留一份 JSON 备份'],
  ];
  body.innerHTML = `<div class="diag-grid">
      <div class="diag-card"><b>${usedKb} KB</b><span>本机存储占用（${quotaPct}%）</span></div>
      <div class="diag-card"><b>${info.docCount} 份 / ${info.appCount} 条</b><span>简历版本 / 投递记录</span></div>
      <div class="diag-card"><b>${histN} 版</b><span>当前简历历史快照</span></div>
    </div>
    <div>${rows.map(([k, st, tone, sub]) => `<div class="diag-row"><b style="width:168px;flex:none">${esc(k)}</b><span class="pill ${tone}">${esc(st)}</span><span class="muted grow">${esc(sub)}</span></div>`).join('')}</div>
    <div class="row" style="margin-top:14px;justify-content:flex-end;gap:8px">
      ${info.orphanSnaps.length ? `<button class="btn mini" type="button" data-diag-act="prune">清理 ${info.orphanSnaps.length} 份孤立快照</button>` : ''}
      <button class="btn mini" type="button" data-diag-act="snap">立即存一版里程碑快照</button>
      <button class="btn mini primary" type="button" data-diag-act="backup">下载完整备份（JSON）</button>
    </div>`;
  if (!$('diagDlg').open) $('diagDlg').showModal();
}
$('diagBody').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-diag-act]');
  if (!b) return;
  const act = b.dataset.diagAct;
  if (act === 'prune') {
    if (refuseReadonly()) return;
    const n = pruneOrphanSnaps(state.library);
    persist();
    openDiagnostics();
    toast(n ? `已清理 ${n} 份未被投递记录引用的孤立快照` : '没有需要清理的孤立快照');
  } else if (act === 'snap') {
    $('diagDlg').close();
    commands.manualSnap();
  } else if (act === 'backup') {
    commands.backup();
    setTimeout(() => { if ($('diagDlg').open) openDiagnostics(); }, 100);
  }
});

function syncStudioRail() {
  const rail = $('studioRail');
  if (!rail) return;
  const panelOpen = !state.zen && !$('panel').classList.contains('collapsed');
  rail.querySelectorAll('[data-rail-mode]').forEach((b) => {
    b.classList.toggle('on', !state.editorCollapsed && b.dataset.railMode === state.editorMode);
  });
  rail.querySelectorAll('[data-rail-tab]').forEach((b) => {
    b.classList.toggle('on', panelOpen && b.dataset.railTab === state.tab);
  });
  const lb = $('railLintBadge');
  if (lb) {
    const n = (state.lastIssues || []).filter((i) => i.level !== 'info').length;
    lb.hidden = !n;
    lb.textContent = n > 9 ? '9+' : String(n);
  }
  const ab = $('railAppsBadge');
  if (ab && state.library) {
    const n = (state.library.apps || []).length;
    ab.hidden = !n;
    ab.textContent = n > 99 ? '99+' : String(n);
  }
}

if ($('studioRail')) {
  $('studioRail').addEventListener('click', async (ev) => {
    const modeBtn = ev.target.closest('[data-rail-mode]');
    if (modeBtn) {
      const next = modeBtn.dataset.railMode;
      if (state.editorCollapsed) {
        state.editorCollapsed = false;
        document.body.classList.remove('editor-collapsed');
      }
      if (next !== state.editorMode) {
        if (!(await ensureMdSynced(true))) return;
        state.editorMode = next;
        state.mdDraft = next === 'md' ? resumeMarkdown(R()) : null;
        renderEditor();
      }
      syncToolbar();
      setTimeout(fitZoom, 0);
      return;
    }
    const tabBtn = ev.target.closest('[data-rail-tab]');
    if (tabBtn) {
      const t = tabBtn.dataset.railTab;
      if (state.zen) { state.zen = false; document.body.classList.remove('zen-mode'); }
      const panelCollapsed = $('panel').classList.contains('collapsed');
      if (!panelCollapsed && state.tab === t && !(state.editorMode === 'free' && !state.freeShowHelper)) {
        setPanel(false, true);
      } else {
        if (state.editorMode === 'free') { state.freeShowHelper = true; applyFreeBodyMode(); }
        if (panelCollapsed) setPanel(true, true);
        setTab(t);
        savePrefs();
        renderAssistant();
      }
      syncStudioRail();
      setTimeout(fitZoom, 0);
    }
  });
}

function renderAll() {
  renderEditor();
  syncToolbar();
  setSaveState();
  schedulePreview();
}
