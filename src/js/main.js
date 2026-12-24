/* main.js — 启动：读取偏好与简历库、迁移旧数据、挂载预览。放在所有模块之后执行。 */

// 全局运行时异常护栏：防止偶发脚本异常中断编辑，必要时提示用户下载紧急备份
let lastErrToastAt = 0;
function handleGlobalRuntimeError(err) {
  const now = Date.now();
  if (now - lastErrToastAt < 5000) return;
  lastErrToastAt = now;
  const msg = err && err.message ? String(err.message).slice(0, 80) : '发生了未预期异常';
  try {
    if (typeof toast === 'function') {
      toast(`工作台捕获到异常（数据仍安全）：${msg}`, typeof commands === 'object' && commands.backup ? { label: '下载备份', run: () => commands.backup() } : null);
    }
  } catch (e) { /* ignore */ }
}
window.addEventListener('error', (ev) => { if (ev && ev.error) handleGlobalRuntimeError(ev.error); });
window.addEventListener('unhandledrejection', (ev) => { if (ev && ev.reason) handleGlobalRuntimeError(ev.reason); });

/** 今天或明天的面试（打开工具时最该先看到的一件事）。 */
function soonInterview() {
  return computeNext().find((a) => a.act.kind === 'brief' && a.level === 'red') || null;
}

(async function boot() {
  fillSelects();
  try { state.prefs = JSON.parse(STORE.getItem(PREFS_KEY) || '{}') || {}; } catch (e) { state.prefs = {}; }
  const prefs = state.prefs;
  applyAppearance(false);
  const firstRun = !prefs.seenTips;
  // 脱敏只在这次打开有效：下次打开默认关着，免得忘了关、把打码的简历当正式版投出去
  state.mask = false;
  setTab(prefs.tab || 'lint');
  // 窄屏（≤860px）改成单栏，默认先看预览；中等宽度两栏、助手收起；宽屏三栏
  if (isNarrow()) setView(prefs.viewSet && prefs.view ? prefs.view : 'preview', false);
  applyLayoutMode(true);
  applySavedPaneWidths();
  initPaneResizers();
  window.addEventListener('resize', () => { applyLayoutMode(); applySavedPaneWidths(); if (!isNarrow() || state.view === 'preview') fitZoom(); });
  // 跨过分界时媒体查询一定会报变化（resize 偶尔早于媒体查询生效）：两头都接，版式不会卡在上一种
  ['(max-width: 860px)', '(min-width: 861px) and (max-width: 1399px)'].forEach((q) => {
    const mq = window.matchMedia(q);
    if (mq.addEventListener) mq.addEventListener('change', () => { applyLayoutMode(); applySavedPaneWidths(); setTimeout(fitZoom, 0); });
  });
  let hadData = false;
  try { hadData = STORE.getItem(LIB_KEY) !== null; } catch (e) { hadData = false; }
  state.freshOrigin = !hadData; // 这个地址第一次打开：在预览面板里多半是换了端口，之前的数据不在这里
  const loaded = loadLibrary(STORE, SEED);
  const { library, migrated } = loaded;
  let { notice } = loaded;
  // 有认不出的数据、localStorage 又放不下原文：改存 IndexedDB（空间大得多）；还不行就不写回，免得把原数据盖掉
  // 更新版本写的数据：只读打开，备份里夹着原文
  if (loaded.newer) { state.holdRaw = loaded.raw; state.readonly = true; state.newerData = true; }
  if (loaded.raw && !loaded.kept && !loaded.newer) {
    try {
      await idbRun('readwrite', (s) => s.put(loaded.raw, `corrupt:${Date.now()}`));
      notice = notice.replace('原始数据暂时没地方留存', '原始数据已原样留存一份（在本机数据库里）')
        .replace('本机保存的数据无法识别，载入', '本机保存的数据无法识别，已原样留存一份（在本机数据库里）并载入');
    } catch (e) {
      state.holdRaw = loaded.raw;
      state.readonly = true;
    }
  }
  state.library = library;
  if (prefs.uiFollowResume) applyAppearance(false);
  state.fileHandle = await recallHandle(library.activeId, migrated);
  if (migrated && state.fileHandle) rememberHandle(library.activeId, state.fileHandle);
  resetHistory();
  renderEditor();
  renderAssistant(); // 先渲染助手：预览出问题也不会只剩空白面板
  syncToolbar();
  setSaveState();
  // 只有内容真的变了（迁移、合并故事、清掉无效字段）才写回：原样写一遍也会触发别的窗口的 storage 事件，
  // 让先打开的那个窗口误以为被改过而停止保存
  let stored = null;
  try { stored = STORE.getItem(LIB_KEY); } catch (e) { stored = null; }
  if (!state.holdRaw && (loaded.dirty || stored === null)) persist(); else updateStoreHint();
  if (!state.savedSig) state.savedSig = libSig(packLibrary(library)); // 没写回时，以载入的内容为“已存下”的基准
  state.unsaved = false;
  state.fileDirty = false;
  setSaveState();
  if (state.holdRaw) showConflict();
  else if (STORE.full) showBanner('浏览器的本机存储已经满了（同一台电脑上用 file:// 打开的网页共用这块空间）：修改可能存不进去。请先「文件 → 下载全部备份」，再删掉不用的简历或照片。');
  mountPreview();
  renderApps();
  ensureBaseline(library.activeId);
  // 同一个地址刷新时，接着用之前绑定的同步文件
  try { state.wsHandle = (await idbRun('readonly', (s) => s.get(WS_KEY))) || null; } catch (e) { state.wsHandle = null; }
  if (state.wsHandle) {
    try { state.wsMeta = (await idbRun('readonly', (s) => s.get(WS_META))) || null; } catch (e) { state.wsMeta = null; }
    state.wsSig = (state.wsMeta && state.wsMeta.sig) || '';
    // 重新打开后浏览器多半收回了写权限：先亮出来，等用户点“允许写回”
    try { state.wsNeedGrant = !state.wsHandle.queryPermission || (await state.wsHandle.queryPermission({ mode: 'readwrite' })) !== 'granted'; } catch (e) { state.wsNeedGrant = true; }
  }
  setSaveState();
  renderTempBar();
  renderBackupBar();
  // 沙箱里的预览（比如把整个 html 塞进 srcdoc 的文件预览弹窗）：存不了，多半也下载不了——直接告诉用户换个地方打开
  const sandboxed = window.origin === 'null' || location.protocol === 'about:';
  if (!STORE.ok) showBanner(sandboxed
    ? '这是一个沙箱预览窗口：工作台在这里存不下任何内容，关掉就没了，也可能下载不了文件。要正式使用，请用 Edge / Chrome 直接打开这个 html 文件，或在 WorkBuddy 右侧的预览面板里打开。'
    : '这个浏览器不让工作台在本机保存（沙箱或隐私模式）：这次改的内容关掉就没了。请先「文件 → 下载全部备份」。');
  if (notice) toast(notice);
  else if (firstRun) toast(`提示：点预览里任意一行会跳到对应输入框；投出去后在${isNarrow() ? '「助手 → 投递」' : '右侧「投递」'}记一笔，面试前能看到对方手里那一版`, { label: '看说明', run: () => commands.help() });
  else if (!prefs.seenV3) toast('新功能：右侧「投递」记录投递版本和面试问题；「面试准备」可以练习、写自我介绍、导入证据账本；「文件」里有历史版本', { label: '看说明', run: () => commands.help() });
  else if (soonInterview()) {
    const a = soonInterview();
    // 这家投的是另一份简历：准备（口径、自我介绍）要写在那一份里，问一句要不要切过去
    const app = lib().apps.find((x) => x.id === a.act.appId);
    const doc = app && app.docId !== lib().activeId ? lib().docs.find((d) => d.id === app.docId) : null;
    if (doc) toast(`${a.text}：这家投的是「${doc.name}」`, { label: '切过去并看速览', run: async () => { await switchDoc(doc.id); openBriefFor(a.act.appId); } });
    else toast(a.text, { label: '打开面试速览', run: () => openBriefFor(a.act.appId) });
  }
  else if (!prefs.seenV7) toast('新功能：「体检」最上面是「今天先做」；「面试准备」里加了行为面故事库（STAR）', { label: '看说明', run: () => commands.help() });
  else if (!prefs.seenV5) toast('新功能：Ctrl+F 查找；「投递」顶部能看到漏斗和该跟进的；「面试准备」最上面是复盘待改', { label: '看说明', run: () => commands.help() });
  if (firstRun || !prefs.seenV3) { prefs.seenV3 = true; savePrefs(); }
  if (!prefs.seenV5) { prefs.seenV5 = true; savePrefs(); }
  if (!prefs.seenV7) { prefs.seenV7 = true; savePrefs(); }
})();
