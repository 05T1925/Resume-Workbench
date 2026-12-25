/* ui-preview.js — 预览渲染挂载、纸面直编、拖拽排序、版面微调交互、A4 空间测量、缩放与联动滚动。依赖 app.js。 */

/* =================== 预览 =================== */
function mountPreview() {
  state.previewReady = false;
  iframe.onload = () => {
    let doc = null;
    try { doc = iframe.contentDocument; } catch (e) { doc = null; }
    // 读不到预览文档（沙箱拦截）：保持“没就绪”，后面的更新、高亮、联动都跳过，不反复报错
    if (!doc || !doc.body) { state.previewReady = false; previewBroken(); return; }
    state.previewReady = true;
    doc.addEventListener('click', (ev) => {
      // 刚拖完（照片、或拖动排序）松手时浏览器还会补一个 click：那不是“点了这一行”，别跳到左边
      if (state.previewDragged) { state.previewDragged = false; ev.preventDefault(); return; }
      const pin = ev.target.closest('.pf-ann-pin[data-ann-loc]');
      if (pin) {
        ev.preventDefault();
        const loc = pin.dataset.annLoc;
        showHelper();
        setTab('lint');
        renderAssistant();
        locate(loc);
        const row = $('pane-lint').querySelector(`.issue[data-loc="${loc}"]`);
        if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
        return;
      }
      const el = ev.target.closest('[data-loc]');
      if (!el) return;
      if (state.editorMode === 'free') return;
      if (el.isContentEditable) return;
      ev.preventDefault();
      locate(el.dataset.loc);
      // 第一次在预览里点某一行：告诉一句还能直接拖动排序（只说一次）
      if (!state.prefs.dragHint && DRAG_KINDS.some((k) => el.matches(k.sel) && k.re.test(el.dataset.loc))) {
        state.prefs.dragHint = 1;
        savePrefs();
        const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
        setTimeout(() => toast(coarse ? '小提示：在预览里长按一条要点、一段经历的标题栏或分区标题，再上下拖，可以直接调整顺序' : '小提示：在右边按住一条要点、一段经历的标题栏或分区标题上下拖，可以直接调整顺序；双击任意正文可直接就地改字'), 400);
      }
    });
    bindInlinePaperEdit(doc);
    bindFreeCanvas(doc);
    bindPhotoDrag(doc);
    bindReorderDrag(doc);
    bindFileDrop(doc); // 文件拖到预览上：和拖到别处一样处理，不让它在预览框里打开
    // 点过纸面空白处，焦点就在预览里：快捷键也要照常（否则 Ctrl+S 变成浏览器的“网页另存为”）
    doc.addEventListener('keydown', onKey);
    // 在纸面上滚滚轮，滚动的是外面的预览区：也算“人在滚预览”，左边跟着走
    watchUserScroll(doc, 'preview');
    doc.addEventListener('mousedown', () => { lastPointerSide = 'preview'; }, true);
    doc.addEventListener('pointerdown', () => closeDrawer(), true);
    applyFreeBodyMode();
    applySafeGuide();
    if (typeof syncPreviewStudioAccent === 'function') syncPreviewStudioAccent();
    afterPaint();
  };
  iframe.srcdoc = documentHtml(R(), previewOpts());
}

/** 纸面双击就地编辑（WYSIWYG）：双击预览中任意文字直接改写，失焦或回车同步回左侧表单并入撤销栈。 */
function bindInlinePaperEdit(doc) {
  doc.addEventListener('dblclick', (ev) => {
    if (state.readonly) return;
    if (ev.target.closest && ev.target.closest('.fl-item, .fl-orig-drag, .fl-orig-rw')) return;
    const el = ev.target.closest && ev.target.closest('[data-loc]');
    if (!el || el.isContentEditable) return;
    const loc = el.dataset.loc;
    if (!ORIG_EDITABLE_RE.test(loc)) return;
    ev.preventDefault();
    ev.stopPropagation();
    el.querySelectorAll('.fl-orig-rail, .fl-orig-tip, .fl-orig-rw').forEach((n) => n.remove());
    const rawVal = origBlockText(R(), loc);
    const origHtml = el.innerHTML;
    el.contentEditable = 'true';
    el.classList.add('pf-inline-edit');
    el.textContent = rawVal;
    el.focus();
    const sel = doc.getSelection();
    if (sel) { const rng = doc.createRange(); rng.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rng); }
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      el.removeEventListener('blur', onBlur);
      el.removeEventListener('keydown', onKd);
      el.contentEditable = 'false';
      el.classList.remove('pf-inline-edit');
      const nextText = str(el.textContent).replace(/\r?\n+/g, ' ').trim();
      if (!commit || nextText === rawVal) { el.innerHTML = origHtml; applyFreeBodyMode(); return; }
      setOrigBlockText(R(), loc, nextText);
      state.focusLoc = loc;
      state.editLoc = loc;
      changed(true);
      toast('已在纸面更新内容（Ctrl+Z 可撤销）', { label: '撤销', run: () => commands.undo() });
    };
    const onBlur = () => finish(true);
    const onKd = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    };
    el.addEventListener('blur', onBlur);
    el.addEventListener('keydown', onKd);
  });
}

/** 自由画布交互：选择/框选、智能磁吸参考线、双击就地改字、画笔手绘(P)、抓手平移(H)、编组(Ctrl+G)与方向键微调。 */
function bindFreeCanvas(doc) {
  const snap = (v) => (state.freeSnap ? Math.round(v / 8) * 8 : Math.round(v));
  const clearGuides = () => doc.querySelectorAll('.fl-guide').forEach((n) => n.remove());
  const addGuide = (sheet, axis, pos) => {
    const g = doc.createElement('div');
    g.className = `fl-guide ${axis}`;
    g.style[axis === 'v' ? 'left' : 'top'] = `${Math.round(pos)}px`;
    sheet.appendChild(g);
  };
  doc.addEventListener('dblclick', (ev) => {
    if (state.editorMode !== 'free' || state.readonly) return;
    const itemEl = ev.target.closest && ev.target.closest('.fl-item[data-free-id]');
    if (!itemEl) return;
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const it = items.find((x) => x.id === itemEl.dataset.freeId);
    if (!it || it.locked) return;
    const cellEl = ev.target.closest('[data-fl-cell]');
    const fieldEl = ev.target.closest('[data-fl-field]');
    const targetEl = cellEl || fieldEl;
    if (!targetEl || targetEl.isContentEditable) return;
    ev.preventDefault();
    ev.stopPropagation();
    const isCell = !!cellEl;
    const cellIdx = isCell ? Number(cellEl.dataset.flCell) : -1;
    const fieldKey = !isCell ? fieldEl.dataset.flField : '';
    const rawVal = isCell ? (Array.isArray(it.cells) && it.cells[cellIdx] !== undefined ? it.cells[cellIdx] : targetEl.textContent) : str(it[fieldKey]);
    const origHtml = targetEl.innerHTML;
    targetEl.contentEditable = 'true';
    targetEl.classList.add('pf-inline-edit');
    targetEl.textContent = rawVal;
    targetEl.focus();
    const sel = doc.getSelection();
    if (sel) { const rng = doc.createRange(); rng.selectNodeContents(targetEl); sel.removeAllRanges(); sel.addRange(rng); }
    let done = false;
    const finish = (commit) => {
      if (done) return;
      done = true;
      targetEl.removeEventListener('blur', onBlur);
      targetEl.removeEventListener('keydown', onKd);
      targetEl.contentEditable = 'false';
      targetEl.classList.remove('pf-inline-edit');
      const next = str(targetEl.textContent).trim();
      if (!commit || next === rawVal) { targetEl.innerHTML = origHtml; return; }
      if (isCell) {
        const total = (it.rows || 3) * (it.cols || 2);
        if (!Array.isArray(it.cells)) it.cells = [];
        for (let k = 0; k < total; k += 1) if (it.cells[k] === undefined) it.cells[k] = k < (it.cols || 2) ? `表头 ${k + 1}` : `内容 ${Math.floor(k / (it.cols || 2))}-${(k % (it.cols || 2)) + 1}`;
        it.cells[cellIdx] = next;
      } else {
        it[fieldKey] = next;
      }
      changed(true);
    };
    const onBlur = () => finish(true);
    const onKd = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
    };
    targetEl.addEventListener('blur', onBlur);
    targetEl.addEventListener('keydown', onKd);
  });
  doc.addEventListener('keydown', (ev) => {
    if (state.editorMode !== 'free' || state.readonly) return;
    if (ev.target && ev.target.isContentEditable) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const key = ev.key.toLowerCase();
    if (!mod && key === 'v') { state.freeTool = 'select'; applyFreeBodyMode(); return; }
    if (!mod && key === 'p') { state.freeTool = 'pen'; applyFreeBodyMode(); return; }
    if (!mod && key === 'h') { state.freeTool = 'pan'; applyFreeBodyMode(); return; }
    if (ev.key === 'Escape') {
      if (state.freeSelected.size || state.freeOrigLoc) {
        state.freeSelected.clear();
        state.freeOrigLoc = '';
        applyFreeBodyMode();
        renderFreeRightPane();
      }
      return;
    }
    if (mod && key === 'c' && state.freeSelected.size) {
      ev.preventDefault();
      const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
      state.freeClipboard = items.filter((x) => state.freeSelected.has(x.id)).map((x) => clone(x));
      if (state.freeClipboard.length) toast(`已复制 ${state.freeClipboard.length} 个画布元素（Ctrl+V 粘贴）`);
      return;
    }
    if (mod && key === 'v' && state.freeClipboard && state.freeClipboard.length) {
      ev.preventDefault();
      const r = R();
      if (!Array.isArray(r.layout.freeItems)) r.layout.freeItems = [];
      state.freeSelected.clear();
      state.freeOrigLoc = '';
      state.freeClipboard.forEach((src) => {
        if (r.layout.freeItems.length >= 80) return;
        const copy = Object.assign(clone(src), { id: uid('fl'), x: Math.min(1200, src.x + 16), y: Math.min(2400, src.y + 16), groupId: '' });
        delete copy.locked;
        r.layout.freeItems.push(copy);
        state.freeSelected.add(copy.id);
      });
      changed(true);
      toast(`已粘贴 ${state.freeSelected.size} 个画布元素（可撤销）`);
      return;
    }
    if (mod && key === 'd' && state.freeSelected.size) { ev.preventDefault(); runFreeOp('dup'); return; }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.freeSelected.size) {
      ev.preventDefault();
      runFreeOp('del');
    } else if (mod && key === 'g') {
      ev.preventDefault();
      runFreeOp(ev.shiftKey ? 'ungroup' : 'group');
    } else if ((state.freeSelected.size || state.freeOrigLoc) && /^Arrow(Up|Down|Left|Right)$/.test(ev.key)) {
      ev.preventDefault();
      const step = ev.shiftKey ? 8 : 1;
      const dx = ev.key === 'ArrowLeft' ? -step : ev.key === 'ArrowRight' ? step : 0;
      const dy = ev.key === 'ArrowUp' ? -step : ev.key === 'ArrowDown' ? step : 0;
      if (state.freeOrigLoc && !state.freeSelected.size) {
        const tw = getBlockTweak(R(), state.freeOrigLoc, true);
        if (tw) {
          tw.dx = Math.max(-400, Math.min(400, (tw.dx || 0) + dx));
          tw.dy = Math.max(-600, Math.min(600, (tw.dy || 0) + dy));
          pruneBlockTweak(R(), state.freeOrigLoc);
          changed(true);
        }
        return;
      }
      const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
      items.forEach((x) => {
        if (!state.freeSelected.has(x.id) || x.locked) return;
        x.x = Math.max(0, Math.min(1300, x.x + dx));
        x.y = Math.max(0, Math.min(2500, x.y + dy));
      });
      changed(true);
    }
  });
  doc.addEventListener('pointerdown', (ev) => {
    if (state.editorMode !== 'free' || ev.button !== 0 || state.readonly) return;
    if (ev.target && ev.target.isContentEditable) return;
    const sheet = doc.querySelector('.sheet');
    if (!sheet) return;
    // 工具：抓手平移画布
    if (state.freeTool === 'pan') {
      ev.preventDefault();
      const wrap = $('previewCanvas');
      const sx = ev.screenX;
      const sy = ev.screenY;
      const sl = wrap.scrollLeft;
      const st = wrap.scrollTop;
      const onM = (e) => { wrap.scrollLeft = sl - (e.screenX - sx); wrap.scrollTop = st - (e.screenY - sy); };
      const onU = () => { doc.removeEventListener('pointermove', onM); doc.removeEventListener('pointerup', onU); };
      doc.addEventListener('pointermove', onM);
      doc.addEventListener('pointerup', onU);
      return;
    }
    // 工具：手绘画笔 (P)
    if (state.freeTool === 'pen') {
      ev.preventDefault();
      const sr = sheet.getBoundingClientRect();
      const pts = [[Math.round((ev.clientX - sr.left)), Math.round((ev.clientY - sr.top))]];
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'fl-pen-preview');
      svg.setAttribute('width', String(sheet.offsetWidth));
      svg.setAttribute('height', String(sheet.offsetHeight));
      const poly = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', resolveAccent(R().layout).main);
      poly.setAttribute('stroke-width', '2.2');
      poly.setAttribute('stroke-linecap', 'round');
      poly.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(poly);
      sheet.appendChild(svg);
      const onM = (e) => {
        const px = Math.round(e.clientX - sr.left);
        const py = Math.round(e.clientY - sr.top);
        const last = pts[pts.length - 1];
        if (Math.hypot(px - last[0], py - last[1]) < 3) return;
        pts.push([px, py]);
        poly.setAttribute('points', pts.map((p) => `${p[0]},${p[1]}`).join(' '));
      };
      const onU = () => {
        doc.removeEventListener('pointermove', onM);
        doc.removeEventListener('pointerup', onU);
        svg.remove();
        if (pts.length < 2) return;
        const minX = Math.min(...pts.map((p) => p[0]));
        const minY = Math.min(...pts.map((p) => p[1]));
        const maxX = Math.max(...pts.map((p) => p[0]));
        const maxY = Math.max(...pts.map((p) => p[1]));
        const w = Math.max(16, maxX - minX + 8);
        const h = Math.max(16, maxY - minY + 8);
        const rel = pts.map(([px, py]) => [px - minX + 4, py - minY + 4]);
        const r = R();
        if (!Array.isArray(r.layout.freeItems)) r.layout.freeItems = [];
        const item = { id: uid('fl'), kind: 'path', x: Math.max(0, minX - 4), y: Math.max(0, minY - 4), w, h, text: '', fill: 'transparent', stroke: '', color: resolveAccent(r.layout).main, fontSize: 12, opacity: 1, radius: 0, icon: 'star', points: rel, strokeWidth: 2, groupId: '' };
        r.layout.freeItems.push(item);
        state.freeSelected.clear();
        state.freeSelected.add(item.id);
        changed(true);
      };
      doc.addEventListener('pointermove', onM);
      doc.addEventListener('pointerup', onU);
      return;
    }
    const itemEl = ev.target.closest && ev.target.closest('.fl-item[data-free-id]');
    // 1. 选中 / 拖动 / 调整原稿简历块（姓名、分区标题、公司条、要点、技能行等）
    const origDragEl = ev.target.closest && ev.target.closest('[data-orig-drag]');
    const origRwEl = ev.target.closest && ev.target.closest('[data-orig-rw]');
    const origBlock = !itemEl ? (ev.target.closest && ev.target.closest('[data-loc]:not(.profile-photo-slot)')) : null;
    if (!itemEl && (origDragEl || origRwEl || origBlock)) {
      const targetBlock = (origDragEl || origRwEl) ? (origDragEl || origRwEl).closest('[data-loc]') : origBlock;
      if (targetBlock && targetBlock.dataset.loc) {
        ev.preventDefault();
        ev.stopPropagation();
        const loc = targetBlock.dataset.loc;
        state.freeSelected.clear();
        state.freeOrigLoc = loc;
        applyFreeBodyMode();
        renderFreeRightPane();
        const isResizeW = !!origRwEl;
        const tw = getBlockTweak(R(), loc, true);
        const startDx = tw.dx || 0;
        const startDy = tw.dy || 0;
        const startW = tw.w || Math.round(targetBlock.getBoundingClientRect().width);
        const sx = ev.clientX;
        const sy = ev.clientY;
        let moved = false;
        let rafId = 0;
        let lastPt = null;
        let tipEl = null;
        const showTip = (txt) => {
          if (!tipEl) { tipEl = doc.createElement('span'); tipEl.className = 'fl-orig-tip'; targetBlock.appendChild(tipEl); }
          tipEl.textContent = txt;
        };
        const applyOrigPt = (pt) => {
          const dx = (pt.x - sx) / zoom;
          const dy = (pt.y - sy) / zoom;
          if (!moved && Math.hypot(dx, dy) < 3) return;
          moved = true;
          if (isResizeW) {
            tw.w = Math.max(80, Math.min(1100, snap(startW + dx)));
            targetBlock.style.width = `${tw.w}px`;
            showTip(`宽 ${tw.w}px`);
          } else {
            tw.dx = Math.max(-400, Math.min(400, snap(startDx + dx)));
            tw.dy = Math.max(-600, Math.min(600, snap(startDy + dy)));
            targetBlock.style.position = 'relative';
            targetBlock.style.transform = `translate(${tw.dx}px, ${tw.dy}px)`;
            showTip(`偏移 ${tw.dx >= 0 ? `+${tw.dx}` : tw.dx}, ${tw.dy >= 0 ? `+${tw.dy}` : tw.dy}`);
          }
        };
        const onM = (e) => {
          lastPt = { x: e.clientX, y: e.clientY };
          if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; if (lastPt) { const pt = lastPt; lastPt = null; applyOrigPt(pt); } });
        };
        const onU = () => {
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
          if (lastPt) { applyOrigPt(lastPt); lastPt = null; }
          if (tipEl) { tipEl.remove(); tipEl = null; }
          doc.removeEventListener('pointermove', onM);
          doc.removeEventListener('pointerup', onU);
          doc.removeEventListener('pointercancel', onU);
          pruneBlockTweak(R(), loc);
          if (moved) {
            state.previewDragged = true;
            setTimeout(() => { state.previewDragged = false; }, 60);
            changed(true);
          }
        };
        doc.addEventListener('pointermove', onM);
        doc.addEventListener('pointerup', onU);
        doc.addEventListener('pointercancel', onU);
        return;
      }
    }
    // 2. 点击空白处：拉框多选 (Marquee Selection)
    if (!itemEl) {
      ev.preventDefault();
      const sr = sheet.getBoundingClientRect();
      const ox = ev.clientX - sr.left;
      const oy = ev.clientY - sr.top;
      let box = null;
      let dragged = false;
      const onM = (e) => {
        const cx = e.clientX - sr.left;
        const cy = e.clientY - sr.top;
        if (!dragged && Math.hypot(cx - ox, cy - oy) < 5) return;
        dragged = true;
        if (!box) { box = doc.createElement('div'); box.className = 'fl-marquee'; sheet.appendChild(box); }
        Object.assign(box.style, { left: `${Math.min(ox, cx)}px`, top: `${Math.min(oy, cy)}px`, width: `${Math.abs(cx - ox)}px`, height: `${Math.abs(cy - oy)}px` });
      };
      const onU = (e) => {
        doc.removeEventListener('pointermove', onM);
        doc.removeEventListener('pointerup', onU);
        if (box) box.remove();
        if (!dragged) {
          if (state.freeSelected.size || state.freeOrigLoc) {
            state.freeSelected.clear();
            state.freeOrigLoc = '';
            applyFreeBodyMode();
            renderFreeRightPane();
          }
          return;
        }
        const cx = e.clientX - sr.left;
        const cy = e.clientY - sr.top;
        const x1 = Math.min(ox, cx); const y1 = Math.min(oy, cy);
        const x2 = Math.max(ox, cx); const y2 = Math.max(oy, cy);
        const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
        state.freeOrigLoc = '';
        if (!ev.shiftKey) state.freeSelected.clear();
        items.forEach((it) => {
          if (it.locked || it.hidden) return;
          if (it.x + it.w >= x1 && it.x <= x2 && it.y + it.h >= y1 && it.y <= y2) state.freeSelected.add(it.id);
        });
        applyFreeBodyMode();
        renderFreeRightPane();
      };
      doc.addEventListener('pointermove', onM);
      doc.addEventListener('pointerup', onU);
      return;
    }
    // 3. 选中 / 拖动 / 8 方向缩放 / 旋转自由叠层元素
    ev.preventDefault();
    ev.stopPropagation();
    const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
    const id = itemEl.dataset.freeId;
    const clicked = items.find((x) => x.id === id);
    if (!clicked) return;
    state.freeOrigLoc = '';
    const groupMembers = clicked.groupId ? items.filter((x) => x.groupId === clicked.groupId).map((x) => x.id) : [id];
    if (ev.shiftKey) {
      const hasAll = groupMembers.every((m) => state.freeSelected.has(m));
      groupMembers.forEach((m) => { if (hasAll) state.freeSelected.delete(m); else state.freeSelected.add(m); });
    } else if (!state.freeSelected.has(id)) {
      state.freeSelected.clear();
      groupMembers.forEach((m) => state.freeSelected.add(m));
    }
    applyFreeBodyMode();
    if (clicked.locked) { renderFreeRightPane(); return; }
    const rotHandle = ev.target.closest('[data-fl-rot]');
    const dirHandle = ev.target.closest('[data-fl-dir]');
    const resizeDir = dirHandle ? dirHandle.dataset.flDir : '';
    const moving = (rotHandle || resizeDir) ? [clicked] : items.filter((x) => state.freeSelected.has(x.id) && !x.locked);
    const others = items.filter((x) => !moving.includes(x) && !x.hidden);
    const sheetMidX = Math.round(sheet.offsetWidth / 2);
    const starts = moving.map((m) => ({ m, x: m.x, y: m.y, w: m.w, h: m.h, rot: m.rotate || 0, el: doc.querySelector(`.fl-item[data-free-id="${m.id}"]`) }));
    const sr = sheet.getBoundingClientRect();
    const centerX = sr.left + (clicked.x + clicked.w / 2);
    const centerY = sr.top + (clicked.y + clicked.h / 2);
    const sx = ev.clientX;
    const sy = ev.clientY;
    let moved = false;
    let rafId = 0;
    let lastPt = null;
    try { itemEl.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
    const applyPt = (pt) => {
      if (rotHandle) {
        moved = true;
        const rad = Math.atan2(pt.y - centerY, pt.x - centerX);
        let deg = Math.round((rad * 180) / Math.PI) + 90;
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;
        if (pt.shift) deg = Math.round(deg / 15) * 15;
        clicked.rotate = deg;
        if (starts[0].el) {
          const fl = (clicked.flipX || clicked.flipY) ? ` scale(${clicked.flipX ? -1 : 1},${clicked.flipY ? -1 : 1})` : '';
          starts[0].el.style.transform = `rotate(${deg}deg)${fl}`;
        }
        return;
      }
      const dx = (pt.x - sx) / zoom;
      const dy = (pt.y - sy) / zoom;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      clearGuides();
      if (resizeDir) {
        const s = starts[0];
        const minH = s.m.kind === 'line' ? 2 : 16;
        let nx = s.x; let ny = s.y; let nw = s.w; let nh = s.h;
        if (resizeDir.includes('e')) nw = Math.max(12, Math.min(1300, snap(s.w + dx)));
        if (resizeDir.includes('s')) nh = Math.max(minH, Math.min(1200, snap(s.h + dy)));
        if (resizeDir.includes('w')) {
          const nextW = Math.max(12, Math.min(1300, snap(s.w - dx)));
          nx = Math.max(0, s.x + (s.w - nextW));
          nw = nextW;
        }
        if (resizeDir.includes('n')) {
          const nextH = Math.max(minH, Math.min(1200, snap(s.h - dy)));
          ny = Math.max(0, s.y + (s.h - nextH));
          nh = nextH;
        }
        s.m.x = nx; s.m.y = ny; s.m.w = nw; s.m.h = nh;
        if (s.el) { s.el.style.left = `${nx}px`; s.el.style.top = `${ny}px`; s.el.style.width = `${nw}px`; s.el.style.height = `${nh}px`; }
        return;
      }
      let snapDx = snap(dx);
      let snapDy = snap(dy);
      if (state.freeSnap && starts.length === 1) {
        const s = starts[0];
        const rawX = Math.round(s.x + dx);
        const rawY = Math.round(s.y + dy);
        const xCands = [sheetMidX - Math.round(s.w / 2)];
        const yCands = [];
        others.forEach((o) => {
          xCands.push(o.x, o.x + o.w - s.w, Math.round(o.x + o.w / 2 - s.w / 2));
          yCands.push(o.y, o.y + o.h - s.h, Math.round(o.y + o.h / 2 - s.h / 2));
        });
        for (const cx of xCands) {
          if (Math.abs(rawX - cx) <= 5) {
            snapDx = cx - s.x;
            addGuide(sheet, 'v', cx === sheetMidX - Math.round(s.w / 2) ? sheetMidX : cx);
            break;
          }
        }
        for (const cy of yCands) {
          if (Math.abs(rawY - cy) <= 5) {
            snapDy = cy - s.y;
            addGuide(sheet, 'h', cy);
            break;
          }
        }
      }
      starts.forEach((s) => {
        s.m.x = Math.max(0, Math.min(1300, s.x + snapDx));
        s.m.y = Math.max(0, Math.min(2500, s.y + snapDy));
        if (s.el) { s.el.style.left = `${s.m.x}px`; s.el.style.top = `${s.m.y}px`; }
      });
    };
    const onMove = (e) => {
      lastPt = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
      if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; if (lastPt) { const pt = lastPt; lastPt = null; applyPt(pt); } });
    };
    const onUp = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (lastPt) { applyPt(lastPt); lastPt = null; }
      clearGuides();
      itemEl.removeEventListener('pointermove', onMove);
      itemEl.removeEventListener('pointerup', onUp);
      itemEl.removeEventListener('pointercancel', onUp);
      if (moved) {
        state.previewDragged = true;
        setTimeout(() => { state.previewDragged = false; }, 60);
        changed(true);
      } else {
        renderFreeRightPane();
      }
    };
    itemEl.addEventListener('pointermove', onMove);
    itemEl.addEventListener('pointerup', onUp);
    itemEl.addEventListener('pointercancel', onUp);
  });
}

function smartFreeY(bs, itemH, fallback) {
  try {
    const doc = iframe.contentDocument;
    const sheet = doc && doc.querySelector('.sheet');
    if (sheet) {
      const sr = sheet.getBoundingClientRect();
      let maxB = 0;
      sheet.querySelectorAll('.header-grid, .section').forEach((el) => {
        maxB = Math.max(maxB, el.getBoundingClientRect().bottom - sr.top);
      });
      if (maxB > 80 && maxB + 22 + itemH < bs.h - 28) return Math.round((maxB + 22) / 8) * 8;
    }
  } catch (e) { /* 降级用估算值 */ }
  return Math.max(48, Math.min(bs.h - itemH - 32, fallback));
}

function addFreeItem(kind, extra) {
  if (refuseReadonly()) return;
  if (kind === 'image' && !extra) { $('freeImgInput').click(); return; }
  const r = R();
  if (!Array.isArray(r.layout.freeItems)) r.layout.freeItems = [];
  if (r.layout.freeItems.length >= 80) { toast('画布装饰元素已达 80 个上限'); return; }
  const ac = resolveAccent(r.layout);
  const n = r.layout.freeItems.length;
  const off = (n % 6) * 24;
  if (kind === 'kpiStrip') {
    const kpis = extractResumeKpis(r);
    const bs = paperBaseSize(r.layout);
    const pw = bs.w;
    const w = Math.min(680, pw - 96);
    const smartY = smartFreeY(bs, 66, 180 + off);
    const item = {
      id: uid('fl'), kind: 'table', x: Math.max(24, Math.round((pw - w) / 2)), y: smartY, w, h: 66,
      text: '', fill: '#ffffff', stroke: ac.main, color: r.layout.textColor || '#151515',
      fontSize: 11.5, opacity: 1, radius: 6, icon: 'star',
      rows: 2, cols: 3, cells: [...kpis.map((k) => k.label), ...kpis.map((k) => `**${k.value}**`)],
      groupId: '',
    };
    r.layout.freeItems.push(item);
    state.freeOrigLoc = '';
    state.freeSelected.clear();
    state.freeSelected.add(item.id);
    state.freeTool = 'select';
    changed(true);
    toast('已根据当前简历量化数字生成「数据亮点条」（双击任意单元格可改字）');
    return;
  }
  if (kind === 'skillPills') {
    const skills = extractResumeSkills(r);
    if (r.layout.freeItems.length + skills.length > 80) { toast('画布装饰元素已达上限'); return; }
    const bs = paperBaseSize(r.layout);
    const gid = uid('grp');
    const smartY = smartFreeY(bs, 28, 180 + off);
    const widths = skills.map((sk) => Math.max(58, Math.min(132, Math.round(Array.from(sk).reduce((a, ch) => a + (/[\x00-\x7f]/.test(ch) ? 7.4 : 12.5), 24)))));
    const totalW = widths.reduce((a, b) => a + b, 0) + (skills.length - 1) * 8;
    let curX = Math.max(44, Math.round((bs.w - totalW) / 2));
    state.freeOrigLoc = '';
    state.freeSelected.clear();
    skills.forEach((sk, idx) => {
      const w = widths[idx];
      if (curX + w > bs.w - 40) return;
      const pill = {
        id: uid('fl'), kind: 'text', x: curX, y: Math.max(44, smartY), w, h: 26,
        text: sk, fill: ac.soft, stroke: ac.main, strokeWidth: 1, color: ac.sub,
        fontSize: 11, bold: true, align: 'center', opacity: 1, radius: 99, icon: 'star', groupId: gid,
      };
      r.layout.freeItems.push(pill);
      state.freeSelected.add(pill.id);
      curX += w + 8;
    });
    state.freeTool = 'select';
    changed(true);
    toast(`已根据你的简历生成 ${state.freeSelected.size} 枚技能胶囊并编组（可整体拖动，点「解组」可单独移动）`);
    return;
  }
  if (kind === 'topRibbon') {
    const bs = paperBaseSize(r.layout);
    const item = {
      id: uid('fl'), kind: 'band', x: 0, y: 0, w: bs.w, h: 6,
      text: '', fill: ac.main, stroke: '', color: ac.main, fontSize: 12,
      opacity: 1, radius: 0, behind: true, icon: 'star', groupId: '',
    };
    r.layout.freeItems.push(item);
    state.freeOrigLoc = '';
    state.freeSelected.clear();
    state.freeSelected.add(item.id);
    state.freeTool = 'select';
    changed(true);
    toast('已在纸面顶端置入主题色装饰彩条（置于正文后方，不遮挡内容）');
    return;
  }
  const rows = kind === 'table' ? Math.max(1, Math.min(12, Number(($('freeTblRows') && $('freeTblRows').value) || 3))) : 3;
  const cols = kind === 'table' ? Math.max(1, Math.min(8, Number(($('freeTblCols') && $('freeTblCols').value) || 2))) : 2;
  const cells = [];
  if (kind === 'table') {
    for (let rr = 0; rr < rows; rr += 1) for (let cc = 0; cc < cols; cc += 1) cells.push(rr === 0 ? `表头 ${cc + 1}` : `内容 ${rr}-${cc + 1}`);
  }
  const wMap = { line: 240, band: 710, icon: 28, image: 96, circle: 56, triangle: 64, expCard: 520, dualCol: 520, table: Math.min(640, cols * 160) };
  const hMap = { line: 3, band: 16, icon: 28, image: 96, circle: 56, triangle: 56, heading: 32, expCard: 96, dualCol: 88, table: Math.max(76, rows * 32) };
  const item = {
    id: uid('fl'),
    kind,
    x: ['band', 'expCard', 'dualCol', 'table'].includes(kind) ? 48 : 420 + (n % 3) * 32,
    y: 190 + off,
    w: wMap[kind] || 180,
    h: hMap[kind] || 34,
    text: kind === 'heading' ? '自定义标题' : kind === 'text' ? '双击就地编辑文字' : kind === 'expCard' ? '公司 / 项目名称 · 岗位角色' : kind === 'dualCol' ? '**左栏标题**\n填写技能或经历要点' : '',
    fill: ['band', 'rect', 'circle', 'triangle'].includes(kind) ? ac.soft : kind === 'line' ? ac.main : ['expCard', 'dualCol', 'table'].includes(kind) ? '#ffffff' : 'transparent',
    stroke: ['rect', 'circle', 'triangle'].includes(kind) ? ac.main : ['expCard', 'dualCol', 'table'].includes(kind) ? '#d8dde6' : '',
    color: kind === 'heading' || kind === 'icon' ? ac.main : (r.layout.textColor || '#151515'),
    fontSize: kind === 'heading' ? 18 : ['expCard', 'dualCol', 'table'].includes(kind) ? 11.5 : 12,
    opacity: 1,
    radius: kind === 'circle' ? 99 : 4,
    icon: kind === 'icon' && extra ? extra : 'star',
    ...(kind === 'image' && extra ? { imgData: extra } : {}),
    ...(kind === 'expCard' ? { subtext: '2026.03 - 2026.06', col2: '核心动作与量化成果：双击可直接修改这一段内容' } : {}),
    ...(kind === 'dualCol' ? { subtext: '', col2: '**右栏标题**\n填写补充指标或证书' } : {}),
    ...(kind === 'table' ? { rows, cols, cells } : {}),
    groupId: '',
  };
  r.layout.freeItems.push(item);
  state.freeSelected.clear();
  state.freeSelected.add(item.id);
  state.freeTool = 'select';
  changed(true);
}

function alignFreeSelected(dir) {
  if (refuseReadonly()) return;
  const items = Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
  const chosen = items.filter((x) => state.freeSelected.has(x.id) && !x.locked);
  if (chosen.length < 2) { toast('请先选择至少 2 个未锁定的画布元素'); return; }
  if (dir === 'distH' || dir === 'distV') {
    if (chosen.length < 3) { toast('等距分布需要选中至少 3 个元素'); return; }
    const axis = dir === 'distH' ? 'x' : 'y';
    const dim = dir === 'distH' ? 'w' : 'h';
    const sorted = chosen.slice().sort((a, b) => a[axis] - b[axis]);
    const totalSpan = (sorted[sorted.length - 1][axis] + sorted[sorted.length - 1][dim]) - sorted[0][axis];
    const sumSize = sorted.reduce((acc, m) => acc + m[dim], 0);
    const gap = (totalSpan - sumSize) / (sorted.length - 1);
    let cur = sorted[0][axis];
    sorted.forEach((m) => { m[axis] = Math.max(0, Math.round(cur)); cur += m[dim] + gap; });
    changed(true);
    toast(`已将 ${chosen.length} 个元素${dir === 'distH' ? '水平' : '垂直'}等距分布`);
    return;
  }
  const minX = Math.min(...chosen.map((x) => x.x));
  const maxX = Math.max(...chosen.map((x) => x.x + x.w));
  const minY = Math.min(...chosen.map((x) => x.y));
  const maxY = Math.max(...chosen.map((x) => x.y + x.h));
  const midX = Math.round((minX + maxX) / 2);
  const midY = Math.round((minY + maxY) / 2);
  chosen.forEach((m) => {
    if (dir === 'left') m.x = minX;
    else if (dir === 'cx') m.x = Math.max(0, midX - Math.round(m.w / 2));
    else if (dir === 'right') m.x = Math.max(0, maxX - m.w);
    else if (dir === 'top') m.y = minY;
    else if (dir === 'cy') m.y = Math.max(0, midY - Math.round(m.h / 2));
    else if (dir === 'bottom') m.y = Math.max(0, maxY - m.h);
  });
  changed(true);
  toast(`已对齐选中的 ${chosen.length} 个元素（可撤销）`);
}

function runFreeOp(op) {
  if (op === 'toggleHelper') {
    state.freeShowHelper = !state.freeShowHelper;
    applyFreeBodyMode();
    return;
  }
  if (op === 'deselectOrig') {
    state.freeOrigLoc = '';
    applyFreeBodyMode();
    renderFreeRightPane();
    return;
  }
  if (refuseReadonly()) return;
  const r = R();
  const items = Array.isArray(r.layout.freeItems) ? r.layout.freeItems : [];
  const sel = [...state.freeSelected];
  if (op === 'resetOrig') {
    if (state.freeOrigLoc && r.layout.blockTweaks) {
      delete r.layout.blockTweaks[state.freeOrigLoc];
      if (!Object.keys(r.layout.blockTweaks).length) delete r.layout.blockTweaks;
      changed(true);
      toast('已复原该原稿块的默认位置与样式');
    }
    return;
  }
  if (op === 'resetAllOrig') {
    delete r.layout.blockTweaks;
    changed(true);
    toast('已恢复全部原稿段落的默认排版（Ctrl+Z 可撤销）', { label: '撤销', run: () => commands.undo() });
    return;
  }
  if (op === 'pullSafe') {
    const audit = auditFreeCanvas(r.layout);
    const b = audit.bounds;
    let fixed = 0;
    items.forEach((it) => {
      if (!audit.outOfBounds.includes(it.id)) return;
      const maxW = Math.max(24, b.right - b.left);
      if (it.w > maxW) it.w = maxW;
      it.x = Math.max(b.left, Math.min(b.right - it.w, it.x));
      if (r.layout.paperMode === 'long') it.y = Math.max(b.top, it.y);
      else it.y = Math.max(b.top, Math.min(b.bottom - it.h, it.y));
      fixed += 1;
    });
    if (fixed) { changed(true); toast(`已将 ${fixed} 个越界叠层拉回打印安全区内（可撤销）`); }
    return;
  }
  if (op === 'sendBehindAll') {
    const audit = auditFreeCanvas(r.layout);
    let fixed = 0;
    items.forEach((it) => {
      if (audit.coveringText.includes(it.id)) { it.behind = true; fixed += 1; }
    });
    if (fixed) { changed(true); toast(`已将 ${fixed} 个前景图形置于正文后方，避免遮挡文字`); }
    return;
  }
  if (op === 'resetPaper') {
    delete r.layout.canvasPaper;
    delete r.layout.canvasW;
    delete r.layout.canvasH;
    delete r.layout.paperBg;
    changed(true);
    toast('已恢复默认 A4 竖版纯白纸张');
    return;
  }
  if (op === 'resetAll') {
    delete r.layout.freeItems;
    delete r.layout.blockTweaks;
    delete r.layout.canvasPaper;
    delete r.layout.canvasW;
    delete r.layout.canvasH;
    delete r.layout.paperBg;
    state.freeSelected.clear();
    state.freeOrigLoc = '';
    changed(true);
    toast('已恢复原排版并清空自由叠层（Ctrl+Z 可撤销）', { label: '撤销', run: () => commands.undo() });
    return;
  }
  if (op === 'clear') {
    if (!items.length) return;
    delete r.layout.freeItems;
    state.freeSelected.clear();
    changed(true);
    toast('已清空自由画布叠层（Ctrl+Z 可撤销）', { label: '撤销', run: () => commands.undo() });
    return;
  }
  if (!sel.length) return;
  const first = items.find((x) => x.id === sel[0]);
  if (op === 'centerSheet') {
    const pw = paperBaseSize(r.layout).w;
    const chosen = items.filter((x) => state.freeSelected.has(x.id) && !x.locked);
    if (!chosen.length) { toast('选中元素已锁定，请先解锁'); return; }
    const minX = Math.min(...chosen.map((x) => x.x));
    const maxX = Math.max(...chosen.map((x) => x.x + x.w));
    const dx = Math.round((pw - (maxX - minX)) / 2) - minX;
    chosen.forEach((m) => { m.x = Math.max(0, Math.min(1300, m.x + dx)); });
    changed(true);
    toast('已水平居中到纸面（可撤销）');
  } else if (op === 'lock') {
    if (!first) return;
    if (first.locked) delete first.locked; else first.locked = true;
    changed(true);
    toast(first.locked ? '已锁定该元素（不可误拖）' : '已解锁该元素');
  } else if (op === 'toggleBehind') {
    if (!first) return;
    if (first.behind) delete first.behind; else first.behind = true;
    changed(true);
    toast(first.behind ? '已置于简历正文后方（适合做底色/装饰）' : '已置于简历正文前方');
  } else if (op === 'toggleDashed') {
    if (!first) return;
    if (first.dashed) delete first.dashed; else first.dashed = true;
    changed(true);
  } else if (op === 'toggleBold') {
    if (!first) return;
    if (first.bold) delete first.bold; else first.bold = true;
    changed(true);
  } else if (op === 'toggleItalic') {
    if (!first) return;
    if (first.italic) delete first.italic; else first.italic = true;
    changed(true);
  } else if (op === 'toggleUnderline') {
    if (!first) return;
    if (first.underline) delete first.underline; else first.underline = true;
    changed(true);
  } else if (op === 'flipX' || op === 'flipY') {
    if (!first) return;
    if (first[op]) delete first[op]; else first[op] = true;
    changed(true);
  } else if (op === 'del') {
    r.layout.freeItems = items.filter((x) => !state.freeSelected.has(x.id));
    if (!r.layout.freeItems.length) delete r.layout.freeItems;
    state.freeSelected.clear();
    changed(true);
    toast('已删除选中的画布元素（可撤销）', { label: '撤销', run: () => commands.undo() });
  } else if (op === 'dup') {
    const copies = items.filter((x) => state.freeSelected.has(x.id));
    if (!copies.length || items.length >= 80) return;
    state.freeSelected.clear();
    copies.forEach((src) => {
      if (items.length >= 80) return;
      const copy = Object.assign(clone(src), { id: uid('fl'), x: Math.min(1200, src.x + 16), y: Math.min(2400, src.y + 16), groupId: '' });
      delete copy.locked;
      items.push(copy);
      state.freeSelected.add(copy.id);
    });
    changed(true);
  } else if (op === 'group') {
    if (sel.length < 2) return;
    const gid = uid('grp');
    items.forEach((x) => { if (state.freeSelected.has(x.id)) x.groupId = gid; });
    changed(true);
    toast(`已将 ${sel.length} 个元素编为一组`);
  } else if (op === 'ungroup') {
    if (sel.length === 1 && first && !first.groupId && ['table', 'expCard', 'dualCol'].includes(first.kind)) {
      runFreeOp('splitComposite');
      return;
    }
    items.forEach((x) => { if (state.freeSelected.has(x.id)) x.groupId = ''; });
    changed(true);
    toast('已解散编组');
  } else if (op === 'splitComposite') {
    if (!first || !['table', 'expCard', 'dualCol'].includes(first.kind)) return;
    const idx = items.indexOf(first);
    const created = [];
    const mkText = (x, y, w, h, text, extra = {}) => Object.assign({
      id: uid('fl'), kind: 'text', x: Math.round(x), y: Math.round(y), w: Math.max(24, Math.round(w)), h: Math.max(20, Math.round(h)),
      text, fill: '#ffffff', stroke: '#d8dde6', color: first.color || '#151515', fontSize: first.fontSize || 11.5, opacity: first.opacity != null ? first.opacity : 1, radius: 3, icon: 'star', groupId: '',
    }, extra);
    if (first.kind === 'table') {
      const rows = Math.max(1, first.rows || 2);
      const cols = Math.max(1, first.cols || 2);
      const cw = first.w / cols;
      const ch = first.h / rows;
      const ac = resolveAccent(r.layout);
      for (let rr = 0; rr < rows; rr += 1) {
        for (let cc = 0; cc < cols; cc += 1) {
          const val = (first.cells && first.cells[rr * cols + cc]) || (rr === 0 ? `表头 ${cc + 1}` : `内容 ${rr}-${cc + 1}`);
          created.push(mkText(first.x + cc * cw, first.y + rr * ch, cw, ch, val, rr === 0 ? { fill: ac.soft, bold: true, color: ac.sub } : {}));
        }
      }
    } else if (first.kind === 'expCard') {
      created.push(mkText(first.x, first.y, first.w * 0.68, 28, first.text || '公司 / 项目名称', { bold: true, fill: 'transparent', stroke: '' }));
      created.push(mkText(first.x + first.w * 0.68, first.y, first.w * 0.32, 28, first.subtext || '2026.03 - 2026.06', { align: 'right', fill: 'transparent', stroke: '' }));
      created.push(mkText(first.x, first.y + 30, first.w, Math.max(36, first.h - 30), first.col2 || '核心动作与量化成果', { fill: 'transparent', stroke: '' }));
    } else if (first.kind === 'dualCol') {
      const hw = (first.w - 10) / 2;
      created.push(mkText(first.x, first.y, hw, first.h, first.text || '左栏内容'));
      created.push(mkText(first.x + hw + 10, first.y, hw, first.h, first.col2 || '右栏内容'));
    }
    if (items.length - 1 + created.length > 80) { toast('拆分后将超过 80 个元素上限'); return; }
    items.splice(idx, 1, ...created);
    state.freeSelected.clear();
    created.forEach((c) => state.freeSelected.add(c.id));
    changed(true);
    toast(`已拆分为 ${created.length} 个独立可拖动元素（可 Ctrl+G 重新编组，Ctrl+Z 撤销）`);
  } else if (op === 'front' || op === 'back' || op === 'up' || op === 'down') {
    const idx = items.findIndex((x) => x.id === sel[0]);
    if (idx < 0) return;
    const [m] = items.splice(idx, 1);
    if (op === 'front') items.push(m);
    else if (op === 'back') items.unshift(m);
    else if (op === 'up') items.splice(Math.min(items.length, idx + 1), 0, m);
    else items.splice(Math.max(0, idx - 1), 0, m);
    changed(true);
  } else if (op === 'nofill') {
    if (!first) return;
    first.fill = 'transparent';
    changed(true);
  } else if (op === 'nostroke') {
    if (!first) return;
    first.stroke = '';
    delete first.strokeWidth;
    changed(true);
  }
}

/**
 * 在预览里直接拖照片：拖照片本身 = 上下挪（0–40mm），拖左下角的小方块 = 改大小（宽 16–36mm，比例固定 25:32）。
 * 拖的过程中只换样式（不重排整页，跟手），正文实时绕着照片重排；松手才算一次修改（可撤销、自动保存）。
 * 位移不到 3px 当作单击：照常跳到左边的照片设置。
 */
function bindPhotoDrag(doc) {
  doc.addEventListener('pointerdown', (ev) => {
    const slot = ev.target.closest && ev.target.closest('.profile-photo-slot[data-loc]');
    if (!slot || ev.button !== 0) return;
    if (state.readonly) return;
    ev.preventDefault(); // 不选中文字、不触发图片的原生拖拽
    const resize = !!ev.target.closest('.photo-grip');
    const l = R().layout;
    const box = photoBox(l);
    const start = { x: ev.clientX, y: ev.clientY, w: box.w, top: box.y };
    let moved = false;
    let rafId = 0;
    let pendingPt = null;
    try { slot.setPointerCapture(ev.pointerId); } catch (e) { /* 拿不到捕获也能拖，只是鼠标出了预览就停 */ }
    const tip = () => {
      let t = slot.querySelector('.photo-tip');
      if (!t) { t = doc.createElement('span'); t.className = 'photo-tip'; slot.appendChild(t); }
      const b = photoBox(l);
      t.textContent = resize ? `${b.w} × ${b.h} mm` : `往下 ${b.y} mm`;
    };
    const applyPt = (pt) => {
      const dx = pt.x - start.x;
      const dy = pt.y - start.y;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) { moved = true; slot.classList.add('dragging'); }
      if (resize) {
        // 左下角往左下拉 = 变大：把鼠标位移投到 (-25, 32) 这条对角线上
        const len = Math.hypot(25, 32);
        const along = (-dx * 25 + dy * 32) / len;
        l.photoW = clampHalf(start.w + (along * 25 / len) / PX_PER_MM, PHOTO.minW, PHOTO.maxW);
      } else {
        l.photoY = clampHalf(start.top + dy / PX_PER_MM, 0, PHOTO.maxY);
      }
      doc.getElementById('extra').textContent = extraCss(l);
      tip();
    };
    const onMove = (e) => {
      pendingPt = { x: e.clientX, y: e.clientY };
      if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; if (pendingPt) { const pt = pendingPt; pendingPt = null; applyPt(pt); } });
    };
    const onUp = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (pendingPt) { applyPt(pendingPt); pendingPt = null; }
      slot.removeEventListener('pointermove', onMove);
      slot.removeEventListener('pointerup', onUp);
      slot.removeEventListener('pointercancel', onUp);
      slot.classList.remove('dragging');
      const t = slot.querySelector('.photo-tip');
      if (t) t.remove();
      if (!moved) return;
      state.previewDragged = true;
      setTimeout(() => { state.previewDragged = false; }, 80);
      const b = photoBox(l);
      if (b.w === start.w && b.y === start.top) return;
      changed(false);
      toast(resize ? `照片改成 ${b.w} × ${b.h} mm（可撤销）` : `照片往下挪了 ${b.y} mm（可撤销）`, { label: '撤销', run: () => commands.undo() });
    };
    slot.addEventListener('pointermove', onMove);
    slot.addEventListener('pointerup', onUp);
    slot.addEventListener('pointercancel', onUp);
  });
}

/**
 * 在预览里直接拖动排序：按住一条要点 / 一行技能、一段经历的标题栏、或分区标题上下拖，松手就换到那个位置。
 * 只在同一组里挪（要点在本段经历里、经历在本分区里、分区在整份简历里），蓝线标出会落在哪。
 * 竖着拖过 6px 才算拖（单击照常跳到左边）；松手才算一次修改（可撤销）。隐藏的经历、空着的分区不显示，顺序里照样保留。
 */
const DRAG_KINDS = [
  { sel: 'li[data-loc]', re: /^(sections\.\d+\.entries\.\d+\.bullets)\.(\d+)\.text$/, sib: (list) => `li[data-loc^="${list}."]`, box: (el) => el, what: '这条要点', loc: (list, i) => `${list}.${i}.text` },
  { sel: '.skills-line[data-loc]', re: /^(sections\.\d+\.lines)\.(\d+)\.text$/, sib: (list) => `.skills-line[data-loc^="${list}."]`, box: (el) => el, what: '这一行', loc: (list, i) => `${list}.${i}.text` },
  { sel: '.company[data-loc]', re: /^(sections\.\d+\.entries)\.(\d+)\.org$/, sib: (list) => `.company[data-loc^="${list}."]`, box: null, what: '这段经历', loc: (list, i) => `${list}.${i}.org` },
  { sel: 'h2.section-title[data-loc]', re: /^(sections)\.(\d+)\.title$/, sib: () => 'h2.section-title[data-loc]', box: (el) => el.closest('section') || el, what: '这个分区', loc: (list, i) => `sections.${i}.title` },
];
// 正在进行的那一次拖动排序（同一时间只有一次）。新的按下、在预览框外松手、指针被收回、取消：都把它作废，
// 不然它会“卡”在半空，下一次在预览里随手一点才落下来，莫名其妙换了顺序
let reorderSession = null;
// 鼠标在预览框外松开：松手事件到不了预览里——作废这次拖动（不排序）
window.addEventListener('pointerup', () => { if (reorderSession) reorderSession.abort(); });

function bindReorderDrag(doc) {
  // 拖动中屏蔽长按菜单（手机长按会弹“复制 / 选择”）
  doc.addEventListener('contextmenu', (ev) => { if (state.dragArmed) ev.preventDefault(); });
  // 触屏：长按进入拖动后不让页面跟着滚。监听要一开始就挂好（浏览器在手指按下时就决定这次滑动能不能拦），平时不拦
  doc.addEventListener('touchmove', (ev) => { if (state.dragArmed && ev.cancelable) ev.preventDefault(); }, { passive: false });
  doc.addEventListener('lostpointercapture', (ev) => { if (reorderSession && reorderSession.id === ev.pointerId && reorderSession.on()) reorderSession.abort(); });
  doc.addEventListener('pointerdown', (ev) => {
    if (state.editorMode === 'free') return;
    if (reorderSession) reorderSession.abort();
    if (ev.button !== 0 || ev.defaultPrevented || !ev.target.closest || ev.target.closest('.profile-photo-slot')) return;
    let kind = null;
    let el = null;
    for (const k of DRAG_KINDS) { el = ev.target.closest(k.sel); if (el && k.re.test(el.dataset.loc)) { kind = k; break; } }
    if (!kind || state.readonly) return;
    const [, list, from] = kind.re.exec(el.dataset.loc);
    const i = Number(from);
    const id = ev.pointerId;
    const startX = ev.clientX;
    const startY = ev.clientY;
    // 鼠标：竖着拖过 6px 就开始。触摸 / 笔：手指一放上去多半是要滚动页面——长按约 0.4 秒不动才开始拖，期间一动就当滚动
    const touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
    let on = false;
    let line = null;
    let lastSlot = null;
    let timer = 0;
    let rafId = 0;
    let pendingY = null;
    // 同组的各项：竖直范围（经历 = 本段标题栏顶到下一段标题栏顶）
    const items = () => {
      const els = [...doc.querySelectorAll(kind.sib(list))].filter((x) => kind.re.exec(x.dataset.loc)[1] === list);
      return els.map((x, n) => {
        const r = (kind.box ? kind.box(x) : x).getBoundingClientRect();
        let bottom = r.bottom;
        if (!kind.box) { const next = els[n + 1]; const sec = x.closest('section'); bottom = next ? next.getBoundingClientRect().top : (sec ? sec.getBoundingClientRect().bottom : r.bottom); }
        return { idx: Number(kind.re.exec(x.dataset.loc)[2]), top: r.top, bottom, left: r.left, right: r.right };
      });
    };
    const begin = () => {
      on = true;
      state.dragArmed = true;
      try { el.setPointerCapture(id); } catch (e) { /* 没有捕获也能拖 */ }
      (kind.box ? kind.box(el) : el).classList.add('drag-src');
      doc.body.classList.add('dragging-order');
      doc.getSelection().removeAllRanges();
      line = doc.createElement('div');
      line.className = 'drop-line';
      line.style.display = 'none';
      doc.body.appendChild(line);
      if (touch && navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* 不支持就算了 */ } }
    };
    // 收尾：撤掉监听和拖动的样子。apply=false 就是作废（不排序）
    const finish = (apply) => {
      clearTimeout(timer);
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (apply && on && pendingY !== null) { updateDrop(pendingY); pendingY = null; }
      doc.removeEventListener('pointermove', onMove);
      doc.removeEventListener('pointerup', onUp);
      doc.removeEventListener('pointercancel', onCancel);
      if (reorderSession === session) reorderSession = null;
      state.dragArmed = false;
      const was = on;
      on = false;
      if (!was) return;
      state.previewDragged = true;
      setTimeout(() => { state.previewDragged = false; }, 80);
      doc.querySelectorAll('.drag-src').forEach((x) => x.classList.remove('drag-src'));
      doc.body.classList.remove('dragging-order');
      if (line) line.remove();
      if (!apply || !lastSlot) return;
      const arr = getPath(R(), list);
      const order = reorderTo(arr.length, i, lastSlot.slot, lastSlot.last);
      if (!order) return; // 放回原处
      const moved = order.indexOf(i);
      const next = order.map((k) => arr[k]);
      arr.splice(0, arr.length, ...next);
      state.editLoc = kind.loc(list, moved);
      state.focusLoc = state.editLoc;
      changed(true);
      toast(`已把${kind.what}移到第 ${moved + 1} 个（可撤销）`, { label: '撤销', run: () => commands.undo() });
    };
    const updateDrop = (y) => {
      const its = items();
      if (!its.length) return;
      const before = its.find((it) => y < (it.top + it.bottom) / 2);
      lastSlot = { slot: before ? before.idx : null, last: its[its.length - 1].idx };
      // 放回原处时不画蓝线：一眼看出“松手不会动”
      const moves = reorderTo(getPath(R(), list).length, i, lastSlot.slot, lastSlot.last);
      const at = before ? before.top : its[its.length - 1].bottom;
      Object.assign(line.style, { display: moves ? '' : 'none', top: `${at + doc.defaultView.scrollY - 2}px`, left: `${Math.min(...its.map((x) => x.left))}px`, width: `${Math.max(...its.map((x) => x.right)) - Math.min(...its.map((x) => x.left))}px` });
      // 拖到预览区上下边缘时自动滚动（每帧最多步进一次，不受高回报率鼠标放大）
      const wrap = $('previewCanvas');
      const pageY = iframe.getBoundingClientRect().top + y * zoom;
      const wr = wrap.getBoundingClientRect();
      if (pageY < wr.top + 40) wrap.scrollTop -= 14; else if (pageY > wr.bottom - 40) wrap.scrollTop += 14;
    };
    function onMove(e) {
      if (e.pointerId !== id) return; // 只认开始拖的那根手指 / 那个鼠标
      if (!on) {
        if (touch) { if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) finish(false); return; } // 手指动了：是在滚动
        if (Math.abs(e.clientY - startY) < 6) return;
        begin();
      }
      e.preventDefault();
      pendingY = e.clientY;
      if (!rafId) rafId = requestAnimationFrame(() => { rafId = 0; if (on && pendingY !== null) { const y = pendingY; pendingY = null; updateDrop(y); } });
    }
    function onUp(e) { if (e.pointerId === id) finish(true); }
    function onCancel(e) { if (e.pointerId === id) finish(false); } // 浏览器接管了（滚动、系统手势）：作废
    const session = { id, abort: () => finish(false), on: () => on };
    reorderSession = session;
    doc.addEventListener('pointermove', onMove);
    doc.addEventListener('pointerup', onUp);
    doc.addEventListener('pointercancel', onCancel);
    if (touch) timer = setTimeout(begin, 400);
  });
}

function paperBaseSize(layout) {
  const l = layout || {};
  if (l.canvasPaper === 'a4h') return { w: 1123, h: 794 };
  if (l.canvasPaper === 'custom' && l.canvasW && l.canvasH) return { w: l.canvasW, h: l.canvasH };
  return { w: 794, h: 1123 };
}

/** 预览的高度只跟内容有关，先按当前纸张高度排队；多页时再按实际内容加高。 */
function setPreviewHeight() {
  let doc = null;
  try { doc = iframe.contentDocument; } catch (e) { doc = null; }
  if (!doc || !doc.documentElement) return;
  const base = state.library ? paperBaseSize(R().layout) : { w: 794, h: 1123 };
  const h = Math.max(base.h, doc.documentElement.scrollHeight || 0);
  if (Math.abs(iframe.offsetHeight - h) > 2) iframe.style.height = `${h}px`;
}

/** 浏览器不让嵌这个预览（沙箱、策略拦截）时，至少告诉用户怎么办，别只剩一条白边。 */
function previewBroken() {
  const wrap = $('previewCanvas');
  if (wrap.querySelector('.preview-broken')) return;
  const box = document.createElement('div');
  box.className = 'preview-broken';
  box.innerHTML = `<b>这个窗口里嵌不了预览</b>浏览器的沙箱策略挡住了内嵌页面。左边照常能改，右上角也能看体检；想看整页，请
    <a href="${attr(location.href)}" target="_blank" rel="noopener">在新标签页打开工作台</a>。`;
  wrap.appendChild(box);
}

// 预览区宽度由布局决定，但第一次测量时它可能是 0（隐藏或还没排版）：
// 用 ResizeObserver 兜住，宽度一变就重新算缩放，不依赖某一次调用时机。
if (window.ResizeObserver) {
  let roRaf = 0;
  const ro = new ResizeObserver(() => {
    if (!roRaf) roRaf = requestAnimationFrame(() => { roRaf = 0; fitZoom(); });
  });
  ro.observe($('previewCanvas'));
}

// 重绘一次约 10ms：防抖 50ms，敲一个字右边几乎立刻跟上；连续快打时也不会每个键都重排
function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 50);
}

function updatePreview() {
  if (!state.previewReady) return;
  const doc = iframe.contentDocument;
  const css = extraCss(R().layout);
  const html = sheetHtml(R(), previewOpts());
  // 改的是不上简历的东西（备注、自我介绍、JD、口述稿…）：预览一个字都没变，就不重排整页，只刷新助手。
  // 判断挂在 .sheet 元素上：「压回一页」试排、别处重写过预览时，那个元素换了，照常重画
  const sheet = doc.querySelector('.sheet');
  if (sheet && sheet.__pfHtml === html && doc.getElementById('extra').textContent === css) {
    doc.title = fileBase(); // 导出文件名（打印时的默认名）可能换了：照样跟上
    state.editLoc = '';
    scheduleAssistant();
    return;
  }
  doc.getElementById('extra').textContent = css;
  doc.body.innerHTML = html;
  const fresh = doc.querySelector('.sheet');
  if (fresh) fresh.__pfHtml = html;
  doc.title = fileBase();
  // 先按新内容定好高度和缩放，再算“那一行在哪”：贴进一大段文字时，旧的高度会让位置算偏、那一行停在视野外
  setPreviewHeight();
  fitZoom();
  // 正在改的那一行：保持高亮、保持在看得见的地方（内容变长、版面挪动后也不跑出去），并闪一下表示“已经跟着变了”
  highlightPreview(state.focusLoc, !!state.editLoc);
  if (state.editLoc) {
    const el = doc.querySelector(`[data-loc="${state.editLoc}"]`);
    if (el) el.classList.add('pf-changed');
    state.editLoc = '';
  }
  applyHover();
  applySkim();
  applyFreeBodyMode();
  applySafeGuide();
  afterPaint(true);
}
function applySafeGuide() {
  try { iframe.contentDocument.body.classList.toggle('pf-safe-guide', !!state.safeGuide); } catch (e) { /* 预览未就绪 */ }
}
function applyFreeBodyMode() {
  const on = state.editorMode === 'free';
  document.body.classList.toggle('in-free-mode', on);
  document.body.classList.toggle('free-show-helper', on && !!state.freeShowHelper);
  const items = state.library && Array.isArray(R().layout.freeItems) ? R().layout.freeItems : [];
  const selIds = [...state.freeSelected].filter((id) => items.some((x) => x.id === id));
  const firstSel = selIds.length === 1 ? items.find((x) => x.id === selIds[0]) : null;
  const canUngroup = selIds.some((id) => { const it = items.find((x) => x.id === id); return !!(it && it.groupId); }) || !!(firstSel && ['table', 'expCard', 'dualCol'].includes(firstSel.kind));
  if ($('ftSelect')) $('ftSelect').classList.toggle('on', state.freeTool === 'select');
  if ($('ftPen')) $('ftPen').classList.toggle('on', state.freeTool === 'pen');
  if ($('ftPan')) $('ftPan').classList.toggle('on', state.freeTool === 'pan');
  if ($('ftCenter')) $('ftCenter').disabled = !selIds.length;
  if ($('ftDup')) $('ftDup').disabled = !selIds.length;
  if ($('ftDel')) $('ftDel').disabled = !selIds.length;
  if ($('ftGroup')) $('ftGroup').disabled = selIds.length < 2;
  if ($('ftUngroup')) $('ftUngroup').disabled = !canUngroup;
  if ($('ftSnap')) $('ftSnap').checked = !!state.freeSnap;
  if ($('ftGrid')) $('ftGrid').checked = !!state.freeGrid;
  if ($('ftHelperToggle')) $('ftHelperToggle').textContent = state.freeShowHelper ? '属性' : '助手';
  if ($('ftStatus')) {
    if (state.freeOrigLoc && !selIds.length) {
      const tw = (state.library && R().layout.blockTweaks && R().layout.blockTweaks[state.freeOrigLoc]) || {};
      $('ftStatus').textContent = `原稿 · ${tw.dx || 0},${tw.dy || 0}`;
    } else if (selIds.length) {
      $('ftStatus').textContent = `已选 ${selIds.length} 项`;
    } else {
      $('ftStatus').textContent = items.length ? `叠层 ${items.length}` : '纸面就绪';
    }
  }
  try {
    const doc = iframe.contentDocument;
    if (!doc || !doc.body) return;
    doc.body.classList.toggle('free-mode', on);
    doc.body.classList.toggle('tool-pen', on && state.freeTool === 'pen');
    doc.body.classList.toggle('tool-pan', on && state.freeTool === 'pan');
    const sheet = doc.querySelector('.sheet');
    if (sheet) sheet.classList.toggle('free-grid', on && !!state.freeGrid);
    doc.querySelectorAll('.fl-item').forEach((el) => {
      el.classList.toggle('fl-sel', on && state.freeSelected.has(el.dataset.freeId));
      el.classList.toggle('fl-grouped', !!(on && el.dataset.freeGroup));
    });
    doc.querySelectorAll('.fl-orig-rail, .fl-orig-tip, .fl-orig-rw').forEach((n) => n.remove());
    doc.querySelectorAll('.fl-orig-sel').forEach((n) => n.classList.remove('fl-orig-sel'));
    if (on && state.freeOrigLoc && !state.freeSelected.size) {
      const ob = doc.querySelector(`[data-loc="${state.freeOrigLoc}"]`);
      if (ob && !ob.isContentEditable) {
        ob.classList.add('fl-orig-sel');
        const rail = doc.createElement('span');
        rail.className = 'fl-orig-rail';
        rail.dataset.origDrag = '1';
        rail.title = '按住拖动调整位置（不遮挡上一行文字）';
        const rw = doc.createElement('span');
        rw.className = 'fl-orig-rw';
        rw.dataset.origRw = '1';
        rw.title = '左右拖动调整块宽';
        ob.appendChild(rail);
        ob.appendChild(rw);
      }
    }
  } catch (e) { /* 预览未就绪 */ }
}
/** HR 视角开着：预览的 body 加 pf-skim（样式在 extraCss 的 @media screen 里，打印不带）。 */
function applySkim() {
  try { iframe.contentDocument.body.classList.toggle('pf-skim', !!state.skim); } catch (e) { /* 预览没就绪 */ }
}

function afterPaint(sized) {
  let doc = null;
  try { doc = iframe.contentDocument; } catch (e) { doc = null; }
  if (!doc || !doc.querySelector('.sheet')) { previewBroken(); return; }
  // 先摆好版面和助手，不等图片：图片慢、或者某张图一直不回调时，界面也不会卡在“只剩一条缝”
  // （从 updatePreview 来的已经定过高度和缩放，不再重复量一次）
  if (!sized) { setPreviewHeight(); fitZoom(); }
  scheduleAssistant();
  const pending = [...doc.images].filter((i) => !i.complete);
  const loaded = pending.length
    ? Promise.all(pending.map((i) => new Promise((ok) => { i.onload = i.onerror = ok; })))
    : Promise.resolve();
  // 用 setTimeout 而不是 rAF：面板在后台、或被 WorkBuddy/IDE 收起来时 rAF 不触发，
  // 预览就会一直停在“没排过版”的样子
  Promise.race([loaded, new Promise((ok) => setTimeout(ok, 1200))]).then(() => setTimeout(() => {
    setPreviewHeight();
    measure();
    fitZoom();
    scheduleAssistant();
  }, 0));
}

/**
 * 窄屏只看“编辑”时预览是隐藏的，里面的元素量不出尺寸（一页占用会算成 0、自动一页挑错字号）：
 * 量的时候让它临时参与排版（看不见、在屏幕外），量完还原。可以嵌套调用。
 */
function withLayout(fn) {
  const hidden = !iframe.getClientRects().length && !document.body.classList.contains('measuring');
  if (hidden) document.body.classList.add('measuring');
  try { return fn(); } finally { if (hidden) document.body.classList.remove('measuring'); }
}

function fillRatio() {
  return withLayout(fillRatioRaw);
}
function fillRatioRaw() {
  const doc = iframe.contentDocument;
  const sheet = doc.querySelector('.sheet');
  if (!sheet) return null;
  const st = doc.defaultView.getComputedStyle(sheet);
  const top = sheet.getBoundingClientRect().top + parseFloat(st.paddingTop);
  const printable = sheetPrintablePx(sheet, st);
  let bottom = top;
  sheet.querySelectorAll('h1, .meta-row, .section-title, .company, .edu-line, .project-title, li, .skills-line, .profile-photo-slot').forEach((el) => {
    bottom = Math.max(bottom, el.getBoundingClientRect().bottom);
  });
  return (bottom - top) / printable;
}
/** 纸面上能排内容的高度（px）：A4 高减去上下页边距（纸面的上下内边距就是页边距）。 */
function sheetPrintablePx(sheet, st) {
  const v = 297 * PX_PER_MM - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom);
  return v > 100 ? v : PRINTABLE_MM * PX_PER_MM;
}

/**
 * 版面几何：第一屏（前 1/3 页）里有没有带数字的成果、最后一页用了多少。
 * 这两件事只有排完版才知道，所以放在 measure 里算，再交给体检。
 */
function sheetGeom(ratio) {
  const doc = iframe.contentDocument;
  const sheet = doc.querySelector('.sheet');
  if (!sheet) return null;
  const st = doc.defaultView.getComputedStyle(sheet);
  const sheetRect = sheet.getBoundingClientRect();
  const top = sheetRect.top + parseFloat(st.paddingTop);
  const printable = sheetPrintablePx(sheet, st);
  const cut = top + printable / 3;
  const heads = [...sheet.querySelectorAll('li, .skills-line, .project-title, .company, .edu-line')];
  const inFirst = heads.filter((el) => el.getBoundingClientRect().bottom <= cut);
  const figLi = inFirst.filter((el) => el.tagName === 'LI' && /\d/.test(el.textContent));
  // 渲染级越界检测与破损图片检查
  const overflows = [];
  sheet.querySelectorAll('[data-loc]').forEach((el) => {
    if (el.classList.contains('profile-photo-slot')) return;
    const r = el.getBoundingClientRect();
    const over = Math.max(el.scrollWidth - el.clientWidth, r.right - sheetRect.right, sheetRect.left - r.left);
    if (over > 3) overflows.push({ loc: el.dataset.loc, overPx: Math.round(over) });
  });
  const brokenImgs = [];
  sheet.querySelectorAll('img').forEach((img) => {
    if (img.complete && img.naturalWidth === 0) brokenImgs.push(img.alt || '自定义图片');
  });
  // A4 空间预算拆解：实时测量页头、每个分区与每段经历在纸面上的真实毫米高度与占比
  const totalMm = printable / PX_PER_MM;
  const toMm = (px) => Math.max(0, Math.round((px / PX_PER_MM) * 10) / 10);
  const toPct = (px) => Math.max(0, Math.round((px / printable) * 1000) / 10);
  const hdr = sheet.querySelector('.header-grid');
  const headerPx = hdr ? hdr.getBoundingClientRect().height : 0;
  const secBudgets = [];
  sheet.querySelectorAll('section.section').forEach((sec) => {
    const h2 = sec.querySelector('.section-title[data-loc]');
    const m = h2 ? h2.dataset.loc.match(/^sections\.(\d+)\.title$/) : null;
    if (!m) return;
    const si = Number(m[1]);
    const sr = sec.getBoundingClientRect();
    const entries = [];
    const kids = [...sec.children];
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids[i];
      if (!k.classList.contains('company') || !k.dataset.loc) continue;
      const em = k.dataset.loc.match(/^sections\.(\d+)\.entries\.(\d+)\.org$/);
      if (!em) continue;
      const ei = Number(em[2]);
      const eTop = k.getBoundingClientRect().top;
      let eBot = k.getBoundingClientRect().bottom;
      let j = i + 1;
      while (j < kids.length && !kids[j].classList.contains('company')) {
        eBot = Math.max(eBot, kids[j].getBoundingClientRect().bottom);
        j += 1;
      }
      const ePx = Math.max(0, eBot - eTop);
      entries.push({ ei, loc: k.dataset.loc, mm: toMm(ePx), pct: toPct(ePx) });
    }
    secBudgets.push({ si, title: h2.textContent.trim(), loc: h2.dataset.loc, mm: toMm(sr.height), pct: toPct(sr.height), entries });
  });
  return {
    ratio,
    widows: widowLines(doc),
    overflows,
    brokenImgs,
    budget: {
      totalMm: Math.round(totalMm * 10) / 10,
      usedMm: Math.round(ratio * totalMm * 10) / 10,
      overMm: ratio > 1 ? Math.round((ratio - 1) * totalMm * 10) / 10 : 0,
      headerMm: toMm(headerPx),
      headerPct: toPct(headerPx),
      sections: secBudgets,
    },
    pages: Math.max(1, Math.ceil(ratio - 1e-6)),
    firstThirdMm: Math.round(printable / PX_PER_MM / 3),
    firstItems: inFirst.length,
    firstFigures: figLi.length,
    lastFill: ratio <= 1 ? 1 : ratio - Math.floor(ratio),
  };
}

/**
 * “孤行”：一条要点 / 技能行的最后一行只剩几个字（≤ 8 个汉字宽，英文数字按半个算），却白占一整行。
 * 这一条任意处精简这么多字就省一行——压回一页时比删掉整条划算得多。只有排完版才知道，所以在预览里量：
 * 从末尾一个字一个字往前看它在第几行，碰到上一行就停（最后一行稍长就提前放弃，量 20 多条只要几毫秒）。
 * 返回 [{ loc, chars, mm, text }]：loc 是那一条在左边的位置，chars 要精简几个字，mm 省出的高度，text 最后一行的字。
 */
function widowLines(doc) {
  const out = [];
  const range = doc.createRange();
  doc.querySelectorAll('.sheet li[data-loc], .sheet .skills-line[data-loc]').forEach((el) => {
    const texts = [];
    const tw = doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (tw.nextNode()) texts.push(tw.currentNode);
    let lastTop = null;
    let prevTop = null;
    let count = 0;
    let weight = 0;
    let tail = '';
    for (let t = texts.length - 1; t >= 0 && prevTop === null; t -= 1) {
      const node = texts[t];
      for (let i = node.data.length - 1; i >= 0; i -= 1) {
        const ch = node.data[i];
        if (/\s/.test(ch)) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getClientRects()[0];
        if (!r || !r.width) continue;
        if (lastTop === null) lastTop = r.top;
        if (r.top < lastTop - 2) { prevTop = r.top; break; }
        count += 1;
        weight += /[\x00-\x7f]/.test(ch) ? 0.5 : 1;
        tail = ch + tail;
        if (weight > 8) return; // 最后一行不算短
      }
    }
    if (prevTop === null || !count) return; // 只有一行
    out.push({ loc: el.dataset.loc, chars: count, mm: Math.round(((lastTop - prevTop) / PX_PER_MM) * 10) / 10, text: tail });
  });
  return out;
}

function measure() {
  if (!state.previewReady) return;
  withLayout(measureRaw);
}
function measureRaw() {
  const ratio = fillRatio();
  if (ratio === null) return;
  state.fill = ratio;
  state.geom = sheetGeom(ratio);
  const doc = iframe.contentDocument;
  const badge = $('fill');
  const guide = doc.getElementById('pageGuide');
  const full = ratio > 1.0
    ? `超出一页 ${Math.ceil((ratio - 1) * printableMm(R().layout))}mm`
    : `一页占用 ${Math.round(ratio * 100)}%${ratio < 0.82 ? '（偏空）' : ratio > 0.96 ? '（偏满）' : ''}`;
  if (ratio > 1.0) {
    badge.className = 'badge warn';
    if (guide) guide.classList.add('over');
  } else {
    badge.className = `badge ${ratio < 0.82 ? 'low' : 'ok'}`;
    if (guide) guide.classList.remove('over');
  }
  // 窄屏顶栏只有一行宽，只留数字，完整说明放 title
  badge.textContent = isNarrow() && ratio <= 1.0 ? `一页 ${Math.round(ratio * 100)}%` : full;
  badge.title = `${full}（点击打开极速裁切板，按毫米精调一页占用）`;
  if ($('pageBadge')) {
    const pages = Math.max(1, Math.ceil(ratio - 1e-6));
    const l = R().layout;
    const isLong = l.paperMode === 'long';
    const bs = paperBaseSize(l);
    const paperTag = l.canvasPaper === 'a4h' ? 'A4 横版' : l.canvasPaper === 'custom' ? `自定义 ${bs.w}×${bs.h}` : 'A4 分页';
    $('pageBadge').innerHTML = isLong
      ? `<b>无限长纸</b> · 约 ${Math.round(ratio * 100)}% A4 高`
      : `<b>第 1 页 / 共 ${pages} 页</b> · ${paperTag}`;
  }
  setPreviewHeight();
  if ($('tplFillBadge')) {
    $('tplFillBadge').className = badge.className;
    $('tplFillBadge').textContent = full;
  }
  if ($('tailorDlg') && $('tailorDlg').open) renderTailorDlg();
}

let zoom = 1;
function fitZoom() {
  const wrap = $('previewCanvas');
  if (!wrap || !wrap.clientWidth) return;
  const cs = getComputedStyle(wrap);
  const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const baseW = (state.library ? paperBaseSize(R().layout).w : 794) + 36;
  iframe.style.width = `${baseW}px`;
  // 上限 1.1（自动适应时）：放大太多会让 iframe 里的文字发虚；用户手动缩放允许 0.5–1.8
  const autoZ = Math.min(1.1, Math.max(0.3, (wrap.clientWidth - pad) / baseW));
  zoom = state.manualZoom ? Math.min(1.8, Math.max(0.5, state.manualZoom)) : autoZ;
  const pct = Math.round(zoom * 100);
  if ($('zoomRange') && document.activeElement !== $('zoomRange')) $('zoomRange').value = String(Math.min(180, Math.max(50, pct)));
  if ($('zoomFitBtn')) $('zoomFitBtn').textContent = state.manualZoom ? `${pct}%` : `自动 ${pct}%`;
  // 缩放加在 iframe 自己身上：外层盒子只负责“占位”，否则盒宽与缩放叠乘，右边会多出一截空白
  const box = $('previewScale');
  iframe.style.transform = `scale(${zoom})`;
  iframe.style.transformOrigin = 'top left';
  box.style.width = `${baseW * zoom}px`;
  box.style.height = `${iframe.offsetHeight * zoom}px`;
  // 版面变短（隐藏经历、切版本）后，滚动位置可能停在空白里：夹回有效范围，
  // 已经滚过整张纸的就回到顶部，避免“中间只剩一条缝、下面全是灰”
  const maxTop = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
  if (wrap.scrollTop > maxTop) wrap.scrollTop = maxTop;
  const boxRect = box.getBoundingClientRect();
  const wrapRect = wrap.getBoundingClientRect();
  if (wrap.scrollTop > 0 && boxRect.bottom < wrapRect.top + 24) wrap.scrollTop = 0;
}
function setManualZoom(val) {
  state.manualZoom = val == null ? null : Math.min(1.8, Math.max(0.5, Math.round(val * 20) / 20));
  fitZoom();
}
$('zoomBar').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-zoom]');
  if (!b) return;
  if (b.dataset.zoom === 'fit') setManualZoom(null);
  else if (b.dataset.zoom === 'in') setManualZoom((state.manualZoom || zoom) + 0.1);
  else if (b.dataset.zoom === 'out') setManualZoom((state.manualZoom || zoom) - 0.1);
});
$('zoomRange').addEventListener('input', (ev) => setManualZoom(Number(ev.target.value) / 100));
$('previewCanvas').addEventListener('wheel', (ev) => {
  if (!(ev.ctrlKey || ev.metaKey)) return;
  ev.preventDefault();
  setManualZoom((state.manualZoom || zoom) + (ev.deltaY < 0 ? 0.1 : -0.1));
}, { passive: false });

// 放不下三栏时（含 WorkBuddy / IDE 侧边预览）改成单栏，用顶栏切换
const isNarrow = () => window.matchMedia('(max-width: 860px)').matches;
// 中等宽度：两栏（编辑 + 预览），助手是抽屉
const isMid = () => window.matchMedia('(min-width: 861px) and (max-width: 1399px)').matches;
const layoutMode = () => (isNarrow() ? 'narrow' : isMid() ? 'mid' : 'wide');

/** 收起时竖条上写着要紧的事有几件：抽屉收着也知道今天有事。 */
function panelToggleText(open) {
  if (open) return '收起 ⇥';
  if (layoutMode() !== 'mid') return '⇤';
  const n = (state.nextActs || []).filter((a) => a.level !== 'blue').length;
  return n ? `⇤ 助手 · 今天 ${n} 件要紧` : '⇤ 助手（体检 · JD · 投递）';
}

/** 打开 / 收起助手栏。宽屏和中等宽度分开记：中等宽度默认收起（不挤预览），宽屏默认打开。 */
function setPanel(open, save) {
  const p = $('panel');
  p.classList.toggle('collapsed', !open);
  document.body.classList.toggle('helper-open', open);
  $('panelToggle').textContent = panelToggleText(open);
  $('panelToggle').title = open ? '收起助手' : '打开助手：体检、JD 匹配、面试准备、投递、网申';
  if (save) {
    if (layoutMode() === 'mid') state.prefs.panelMid = open; else state.prefs.panel = open;
    savePrefs();
  }
  if (typeof syncStudioRail === 'function') syncStudioRail();
  setTimeout(fitZoom, 0);
}

/** 中等宽度下助手抽屉盖着预览时收起它（Esc、在预览上按一下）。收起了返回 true。 */
function closeDrawer() {
  if (isNarrow() || layoutMode() !== 'mid' || $('panel').classList.contains('collapsed')) return false;
  setPanel(false, true);
  return true;
}
// 抽屉盖住了大半个预览：在露出来的预览上（灰色边上或纸面上）按一下就收起，这一下原本要做的事（跳到那一行、拖动）照常
$('previewWrap').addEventListener('pointerdown', () => closeDrawer(), true);

/** 要把助手里的某一页亮给用户看：单栏切到“助手”，两栏把抽屉打开（临时打开，不改记住的偏好）。 */
function showHelper() {
  if (isNarrow()) setView('helper');
  else if ($('panel').classList.contains('collapsed')) setPanel(true, false);
}

/** 窗口宽度跨过分界时换版式：中等宽度按它自己的偏好收起 / 打开助手；变成单栏时确保有一块在显示。 */
let lastMode = '';
function applyLayoutMode(force) {
  const mode = layoutMode();
  if (mode === lastMode && !force) return;
  lastMode = mode;
  if (mode === 'narrow') {
    // 单栏时助手占满一屏：中等宽度收起的状态不能带过来，否则点「助手」是一片空白
    $('panel').classList.remove('collapsed');
    document.body.classList.remove('helper-open');
    if (!document.body.dataset.view) setView(state.prefs.viewSet && state.prefs.view ? state.prefs.view : 'preview', false);
    return;
  }
  setPanel(mode === 'mid' ? state.prefs.panelMid === true : state.prefs.panel !== false, false);
}

function setView(view, save = true) {
  if (!['edit', 'preview', 'helper'].includes(view)) return;
  state.view = view;
  if (save) state.viewSet = true;
  document.body.dataset.view = view;
  document.querySelectorAll('#viewbar .vbtn').forEach((b) => {
    const on = b.dataset.view === view;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  });
  if (save) savePrefs();
  // 切回预览：重新量一页占用，并把正在改的那一行滚到眼前（在编辑页时预览是隐藏的，没法跟着滚）
  if (view === 'preview') setTimeout(() => { fitZoom(); measure(); if (state.focusLoc) highlightPreview(state.focusLoc, true); }, 0);
}

document.getElementById('viewbar').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-view]');
  if (b) setView(b.dataset.view);
});

// 编辑器字段路径 → 预览元素的定位键
function previewLocFor(path) {
  let m;
  if (/^profile\.(email|city)$/.test(path)) return 'profile.phone';
  if ((m = path.match(/^(sections\.\d+\.entries\.\d+)\.(role|start|end|logo|org)$/))) return `${m[1]}.org`;
  if ((m = path.match(/^(sections\.\d+\.(?:entries\.\d+\.bullets|lines)\.\d+)\.(label|memo|text)$/))) return `${m[1]}.text`;
  return path;
}

/**
 * 预览里找这个位置；字段还空着（没打印出来）或这段经历隐藏了，就退到它所在的地方：
 * 经历里的字段 → 这段经历的标题行 → 分区标题；技能行 → 分区标题；抬头的字段 → 联系方式行 / 姓名。
 * 返回 { el, near }，near 表示是退一步找到的（右边画虚线框：“填了会出现在这里”）。
 */
function previewTarget(loc) {
  if (!state.previewReady || !loc) return { el: null, near: false };
  const doc = iframe.contentDocument;
  const find = (l) => doc.querySelector(`[data-loc="${l}"]`);
  const exact = find(loc);
  if (exact) return { el: exact, near: false };
  const chain = [];
  let m = loc.match(/^(sections\.(\d+))\.entries\.(\d+)\./);
  if (m) chain.push(`${m[1]}.entries.${m[3]}.org`, `${m[1]}.title`);
  m = loc.match(/^(sections\.\d+)\.lines\./);
  if (m) chain.push(`${m[1]}.title`);
  if (/^profile\./.test(loc)) chain.push('profile.phone', 'profile.name');
  for (const l of chain) { const el = find(l); if (el) return { el, near: true }; }
  return { el: null, near: false };
}

function highlightPreview(loc, scroll) {
  if (!state.previewReady) return;
  const doc = iframe.contentDocument;
  doc.querySelectorAll('.pf-focus').forEach((el) => el.classList.remove('pf-focus', 'pf-near'));
  state.focusLoc = loc || '';
  if (!loc) return;
  const { el, near } = previewTarget(loc);
  if (!el) return;
  el.classList.add('pf-focus');
  if (near) el.classList.add('pf-near');
  if (scroll && !isNarrowHidden()) {
    // 只在看不见时才滚：已经在视野里就别动，免得打字时右边一跳一跳
    const wrap = $('previewCanvas');
    const pos = previewPos(el);
    // 直接跳过去，不用平滑滚动：Chromium 同一时间只跑一个程序发起的平滑滚动，
    // 点右边一行时左边正在平滑滚到输入框，这里再平滑一次会把左边那次打断（停在半路、输入框看不见）
    if (pos.top < wrap.scrollTop + 8 || pos.bottom > wrap.scrollTop + wrap.clientHeight - 24) scrollPreviewTo(pos.top - wrap.clientHeight / 3, false);
  }
}

/* =================== 左右对应：位置换算、联动滚动、悬停描框 =================== */
// 窄屏单栏时预览不在屏幕上，不做联动
const isNarrowHidden = () => isNarrow() && state.view !== 'preview';
const previewEl = (loc) => (state.previewReady && loc ? iframe.contentDocument.querySelector(`[data-loc="${loc}"]`) : null);

/** 预览里某个元素在预览区滚动坐标里的上下沿（已按缩放换算）。 */
function previewPos(el) {
  const wrap = $('previewCanvas');
  const wr = wrap.getBoundingClientRect();
  const fr = iframe.getBoundingClientRect();
  const tr = el.getBoundingClientRect();
  const top = fr.top - wr.top + wrap.scrollTop + tr.top * zoom;
  return { top, bottom: top + tr.height * zoom };
}

// 一边被程序滚动时，短时间内不让它反过来带动另一边，避免左右互相推来推去
const syncLock = { side: '', until: 0 };
const lockSync = (side, ms) => { syncLock.side = side; syncLock.until = Date.now() + ms; };
const syncLocked = (side) => syncLock.side === side && Date.now() < syncLock.until;
// 仅在「表单」模式下启用左右联动滚动：版面微调与 Markdown 模式下左右并非一一对应，独立滚动更顺手
const syncOn = () => state.prefs.syncScroll !== false && !isNarrow() && state.editorMode === 'form';

function scrollPreviewTo(top, smooth) {
  const wrap = $('previewCanvas');
  const t = Math.max(0, Math.min(top, wrap.scrollHeight - wrap.clientHeight));
  if (Math.abs(wrap.scrollTop - t) < 2) return;
  lockSync('preview', smooth ? 700 : 160);
  wrap.scrollTo({ top: t, behavior: smooth ? 'smooth' : 'auto' });
}

/** 编辑器里能对应到预览的元素：输入框、分区标题、折叠着的经历标题行。 */
const EDITOR_ANCHORS = 'input[data-path], textarea[data-path], [data-anchor]';

/**
 * 左右对应点 [{ e, p }]：e 是左边编辑区的滚动位置，p 是右边预览区的滚动位置——左边滚到某个输入框贴着顶，
 * 右边就滚到对应那一行贴着顶。同一行预览只取左边第一个对应的输入框；只留两边都往下走的点，再补上两端
 * （顶对顶、底对底）。中间按比例插值，滚动连续、不会来回倒退。两边都滚不动时返回 null。
 */
function syncPairs() {
  const wrap = $('previewCanvas');
  const eMax = Math.max(0, editorEl.scrollHeight - editorEl.clientHeight);
  const pMax = Math.max(0, wrap.scrollHeight - wrap.clientHeight);
  if (!eMax || !pMax) return null;
  const er = editorEl.getBoundingClientRect();
  const seen = new Set();
  const pts = [];
  editorEl.querySelectorAll(EDITOR_ANCHORS).forEach((a) => {
    if (!a.getClientRects().length) return;
    const loc = previewLocFor(a.dataset.path || a.dataset.anchor);
    if (seen.has(loc)) return;
    const el = previewEl(loc);
    if (!el) return;
    seen.add(loc);
    pts.push({ e: a.getBoundingClientRect().top - er.top + editorEl.scrollTop - 8, p: previewPos(el).top - 8 });
  });
  pts.sort((x, y) => x.e - y.e);
  const out = [{ e: 0, p: 0 }];
  pts.forEach((pt) => {
    const last = out[out.length - 1];
    if (pt.e > last.e && pt.p > last.p && pt.e < eMax && pt.p < pMax) out.push(pt);
  });
  out.push({ e: eMax, p: pMax });
  return out;
}
/** 在对应点之间按比例换算：from 是 'e' 或 'p'，to 是另一个。 */
function mapSync(pairs, from, to, x) {
  for (let i = 1; i < pairs.length; i += 1) {
    const a = pairs[i - 1];
    const b = pairs[i];
    if (x <= b[from] || i === pairs.length - 1) {
      const span = b[from] - a[from];
      const f = span > 0 ? Math.max(0, Math.min(1, (x - a[from]) / span)) : 0;
      return a[to] + f * (b[to] - a[to]);
    }
  }
  return 0;
}

/** 左边滚到哪，右边就跟到哪。 */
function syncFromEditor() {
  if (!syncOn() || !state.previewReady) return;
  const pairs = syncPairs();
  if (pairs) scrollPreviewTo(mapSync(pairs, 'e', 'p', editorEl.scrollTop), false);
}

/** 预览里的位置 → 编辑器里最接近的输入框（经历折叠着就落到经历标题行）。 */
function editorElFor(loc) {
  const direct = editorEl.querySelector(`[data-path="${loc}"]`) || editorEl.querySelector(`[data-anchor="${loc}"]`);
  if (direct && direct.getClientRects().length) return direct;
  const m = loc.match(/^(sections\.\d+\.entries\.\d+)\./);
  return m ? editorEl.querySelector(`[data-anchor="${m[1]}.org"]`) : null;
}

/** 右边滚到哪，左边也跟到哪。 */
function syncFromPreview() {
  if (!syncOn() || !state.previewReady) return;
  const pairs = syncPairs();
  if (!pairs) return;
  const target = Math.round(mapSync(pairs, 'p', 'e', $('previewCanvas').scrollTop));
  if (Math.abs(editorEl.scrollTop - target) < 2) return;
  lockSync('editor', 160);
  editorEl.scrollTop = target;
}

// 滚动时按帧节流：跟手，但不每个像素都算一遍
function throttle(fn, ms) {
  let last = 0;
  let timer = 0;
  return () => {
    const now = Date.now();
    clearTimeout(timer);
    if (now - last >= ms) { last = now; fn(); } else timer = setTimeout(() => { last = Date.now(); fn(); }, ms - (now - last));
  };
}
// 只跟“人在滚”的那一边：滚轮、触摸板、拖滚动条、键盘翻页。
// 程序滚的（点输入框后右边滑到对应行、点右边后左边跳到输入框）不带动另一边——否则平滑滚动还没停，
// 另一边又被拉回去，刚点的输入框就跑出了视野
const userScrollAt = { editor: 0, preview: 0 }; // 最近一次“人在滚”的输入（滚轮、触摸、翻页键）
const scrollSeenAt = { editor: 0, preview: 0 }; // 这之后还在连续滚动的最后时刻（平滑滚动的动画尾巴）
// 开始滚这一边：另一边就不再算“人在滚”（否则另一边被带着滚时，会以为人还在滚它，反过来把这边拉回去）
const markUserScroll = (side) => () => {
  const other = side === 'editor' ? 'preview' : 'editor';
  userScrollAt[side] = Date.now();
  scrollSeenAt[side] = 0;
  userScrollAt[other] = 0;
  scrollSeenAt[other] = 0;
  settleSoon(side);
};
/* 滚轮的监听是被动的：浏览器可能先把页面滚完、再把 wheel 事件交给脚本——scroll 事件先到时还没认出“人在滚”，
   滚到底了也不会再有 scroll 事件。所以认出“人在滚”、以及每次滚动之后，都在停下 150ms 时再对齐一次。 */
const settleTimers = { editor: 0, preview: 0 };
function settleSoon(side) {
  clearTimeout(settleTimers[side]);
  settleTimers[side] = setTimeout(() => {
    if (!userScrolling(side) || syncLocked(side)) return;
    if (side === 'editor') syncFromEditor(); else syncFromPreview();
  }, 150);
}
/** 结束“人在滚”：点了内容、聚焦了输入框，接下来的滚动都是程序发起的（滑到输入框、对齐高亮行）。 */
function endUserScroll() { userScrollAt.editor = 0; userScrollAt.preview = 0; scrollSeenAt.editor = 0; scrollSeenAt.preview = 0; }
const dragging = { editor: false, preview: false }; // 正按着滚动条拖：拖多久都算人在滚
function userScrolling(side) {
  if (dragging[side]) return true;
  const now = Date.now();
  if (now - userScrollAt[side] < 700) return true;
  // 滚轮停了以后动画还会滚一阵：还在连续滚、且离最后一次滚轮不到 2.5 秒，仍算人在滚
  return now - userScrollAt[side] < 2500 && now - scrollSeenAt[side] < 200;
}
const NAV_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);
const isEditable = (t) => !!(t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]'));
function watchUserScroll(target, side) {
  ['wheel', 'touchmove'].forEach((t) => target.addEventListener(t, markUserScroll(side), { passive: true }));
  // 只有不在输入框里按翻页键才是滚动；在输入框里打字、移动光标不算（否则打字时另一边跟着乱跳）
  target.addEventListener('keydown', (ev) => { if (NAV_KEYS.has(ev.key) && !isEditable(ev.target)) markUserScroll(side)(); }, { passive: true });
  // 按在滚动区本身（拖滚动条）算滚动；按在内容上（点输入框、点简历里的一行）就结束滚动状态
  target.addEventListener('mousedown', (ev) => {
    lastPointerSide = side;
    if (ev.target === target) { dragging[side] = true; markUserScroll(side)(); } else endUserScroll();
  }, { passive: true });
}
let lastPointerSide = 'editor';
// 松开鼠标：拖滚动条结束，滚动的尾巴照样跟
const stopDrag = () => { ['editor', 'preview'].forEach((s) => { if (dragging[s]) { dragging[s] = false; markUserScroll(s)(); } }); };
window.addEventListener('mouseup', stopDrag);
window.addEventListener('blur', stopDrag);
// 焦点不在任何输入框（点过两栏之间的空白）时按 PageDown：浏览器滚的是最近点过的那一栏
document.addEventListener('keydown', (ev) => {
  if (!NAV_KEYS.has(ev.key) || isEditable(ev.target)) return;
  const t = ev.target;
  if (ev.key === ' ' && t.closest && t.closest('button, a, [role="button"]')) return; // 空格是按按钮
  const side = editorEl.contains(t) ? 'editor' : $('previewWrap').contains(t) ? 'preview' : (t === document.body || t === document.documentElement) ? lastPointerSide : '';
  if (side) markUserScroll(side)();
}, true);
watchUserScroll(editorEl, 'editor');
watchUserScroll($('previewCanvas'), 'preview');
// 鼠标移进另一栏：原来那一栏的“人在滚”到此为止（它晚到的对齐不能再去挪鼠标底下这一栏）
function stopSide(side) { userScrollAt[side] = 0; scrollSeenAt[side] = 0; clearTimeout(settleTimers[side]); }
editorEl.addEventListener('pointerenter', () => stopSide('preview'));
$('previewWrap').addEventListener('pointerenter', () => stopSide('editor'));
// 「面试准备」里技术点的展开状态：面板经常整块重画，记下来重画时恢复
$('pane-prep').addEventListener('toggle', (ev) => {
  const d = ev.target;
  if (!d.matches || !d.matches('details.topic')) return;
  state.openTopics = state.openTopics || new Set();
  if (d.open) state.openTopics.add(d.dataset.tp); else state.openTopics.delete(d.dataset.tp);
  // 复习题的一组：题目列表收着时不生成，点开这一刻再填
  const ol = d.open ? d.querySelector('ol[data-drill-list]') : null;
  if (ol && !ol.children.length) ol.innerHTML = drillListHtml(ol.dataset.drillList);
}, true);
/** 某一边滚动时：是人在滚，就让另一边跟上。滚轮停了以后平滑滚动的动画还会滚一阵，只要还在连续滚，就继续算“人在滚”，
 *  否则动画后半段不带动另一边，另一边停在半路。 */
function onScrollOf(side, sync) {
  const run = throttle(() => { if (userScrolling(side) && !syncLocked(side)) sync(); }, 40);
  return () => {
    if (syncLocked(side)) return; // 程序在滚这一边（被另一边带着）：不带动回去，也不算人还在滚
    if (!userScrolling(side)) return;
    scrollSeenAt[side] = Date.now();
    run();
    settleSoon(side);
  };
}
editorEl.addEventListener('scroll', onScrollOf('editor', syncFromEditor), { passive: true });
$('previewCanvas').addEventListener('scroll', onScrollOf('preview', syncFromPreview), { passive: true });

// 鼠标停在左边哪里，右边对应那块描个蓝框：字段 → 那一行；经历标题 / 经历空白处 → 整段经历；分区标题 → 整个分区
let hoverSel = '';
function hoverTarget(t) {
  const field = t.closest('input[data-path], textarea[data-path], select[data-path]');
  if (field) {
    // 空着的字段：描它将来会出现的那块（经历标题行 / 分区标题 / 联系方式行）
    const { el } = previewTarget(previewLocFor(field.dataset.path));
    return el ? `[data-loc="${el.dataset.loc}"]` : '';
  }
  const item = t.closest('.item');
  if (item) { const f = item.querySelector('textarea[data-path$=".text"]'); return f ? `[data-loc="${previewLocFor(f.dataset.path)}"]` : ''; }
  const entry = t.closest('.entry');
  if (entry) { const h = entry.querySelector('[data-anchor]'); return h ? `[data-loc^="${h.dataset.anchor.replace(/\.org$/, '.')}"]` : ''; }
  const head = t.closest('.card-head');
  if (head) { const ti = head.querySelector('.section-title-input'); return ti ? `[data-loc^="${ti.dataset.path.replace(/\.title$/, '.')}"]` : ''; }
  const photo = t.closest('[data-anchor]');
  return photo ? `[data-loc="${photo.dataset.anchor}"]` : '';
}
function applyHover() {
  if (!state.previewReady) return;
  const doc = iframe.contentDocument;
  doc.querySelectorAll('.pf-hover').forEach((el) => el.classList.remove('pf-hover'));
  if (hoverSel) doc.querySelectorAll(hoverSel).forEach((el) => el.classList.add('pf-hover'));
}
editorEl.addEventListener('mouseover', (ev) => {
  if (isNarrow()) return;
  const sel = hoverTarget(ev.target);
  if (sel === hoverSel) return;
  hoverSel = sel;
  applyHover();
});
editorEl.addEventListener('mouseleave', () => { hoverSel = ''; applyHover(); });

/** 定位到编辑器字段：展开对应经历 / 备注，滚动、聚焦并闪烁。 */
let locateTimer = 0;
function locate(path) {
  if (!path) return;
  // 投递岗位、导出文件名、JD 在右边「JD 匹配」里
  if (/^target\./.test(path)) {
    if (isNarrow() && state.view !== 'helper') setView('helper', false);
    setTab('jd');
    const t = document.querySelector(`#pane-jd [data-path="${path}"]`);
    if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); if (t.select) t.select(); }
    return;
  }
  // 接下来左边是程序在滚（滑到输入框），不是人在滚：别让它反过来带动右边
  endUserScroll();
  if (isNarrow() && state.view !== 'edit') setView('edit', false);
  const r = R();
  const m = path.match(/^sections\.(\d+)\.entries\.(\d+)/);
  let rerender = false;
  if (state.editorMode === 'md') { state.editorMode = 'form'; state.mdDraft = null; rerender = true; }
  if (m) {
    const e = r.sections[+m[1]] && r.sections[+m[1]].entries[+m[2]];
    if (e && !state.openEntries.has(e.id)) { state.openEntries.add(e.id); rerender = true; }
  }
  const memo = path.match(/^(sections\.\d+\.(?:entries\.\d+\.bullets\.\d+|lines\.\d+|entries\.\d+))\.memo$/);
  if (memo) {
    const item = getPath(r, memo[1]);
    if (item && !state.openMemos.has(item.id)) { state.openMemos.add(item.id); rerender = true; }
  }
  if (rerender) renderEditor();
  let el = editorEl.querySelector(`[data-path="${path}"]`) || editorEl.querySelector(`[data-anchor="${path}"]`);
  if (!el && /\.text$/.test(path)) el = editorEl.querySelector(`[data-path="${path.replace(/\.text$/, '.label')}"]`);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // 平滑滚动会被还没停下的滚轮动画吞掉（刚用滚轮滚完左边、马上点右边一行）：过一会儿还没到位就直接跳过去
  clearTimeout(locateTimer);
  locateTimer = setTimeout(() => {
    if (!el.isConnected || !el.getClientRects().length) return;
    const r = el.getBoundingClientRect();
    const er = editorEl.getBoundingClientRect();
    if (r.top < er.top || r.bottom > er.bottom) el.scrollIntoView({ block: 'center' });
  }, 450);
  if (el.focus) el.focus({ preventScroll: true });
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
  highlightPreview(previewLocFor(path), true);
}

