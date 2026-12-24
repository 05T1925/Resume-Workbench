/* storage.js — 本机存储：简历库（localStorage，同步写入）；历史版本与最近删除（IndexedDB）；备份与恢复；旧版迁移。
   依赖 core / journey。 */

const LIB_KEY = 'resume-studio.library.v2';
const LEGACY_CURRENT = 'resume-studio.current.v1';
const LEGACY_VERSIONS = 'resume-studio.versions.v1';
const BACKUP_KIND = 'resume-studio-backup';
const STORAGE_QUOTA_CHARS = 5 * 1000 * 1000; // 浏览器对每个来源的 localStorage 上限约 500 万字符
const HISTORY_KEEP = 40;
// 简历库的数据版本。以后给数据加字段（投递、轮次、故事……）就把它加 1：
// 旧文件打开新版本写的数据时会只读打开、原文留存，而不是悄悄把认不出的字段剥掉再写回
const LIB_VERSION = 1;
const TRASH_KEEP = 20;

/* ---------- 图片去重：同一张照片 / 图标 / 画布插图在多份简历和快照里只存一份 ---------- */
const IMAGE_KEYS = new Set(['photo', 'logoData', 'imgData']);

/** 序列化简历库：图片换成 asset:键，图片本体放进 assets。内存里的数据不变。 */
function packLibrary(library) {
  const assets = {};
  const body = JSON.stringify(library, function replacer(key, value) {
    if (!IMAGE_KEYS.has(key) || typeof value !== 'string' || !value.startsWith('data:')) return value;
    let k = hashKey(value);
    while (assets[k] && assets[k] !== value) k += '_';
    assets[k] = value;
    return `asset:${k}`;
  });
  return `{"v":${LIB_VERSION},"assets":${JSON.stringify(assets)},"lib":${body}}`;
}

/** 反序列化：兼容未打包的旧格式；找不到的图片置空（之后按“无照片”处理）。 */
function unpackLibrary(text) {
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== 'object' || !raw.lib) return raw;
  const assets = raw.assets && typeof raw.assets === 'object' ? raw.assets : {};
  const fix = (r) => {
    if (!r || typeof r !== 'object') return;
    const p = r.profile;
    if (p && typeof p.photo === 'string' && p.photo.startsWith('asset:')) p.photo = assets[p.photo.slice(6)] || '';
    (Array.isArray(r.sections) ? r.sections : []).forEach((s) => (s && Array.isArray(s.entries) ? s.entries : []).forEach((e) => {
      if (e && typeof e.logoData === 'string' && e.logoData.startsWith('asset:')) e.logoData = assets[e.logoData.slice(6)] || '';
    }));
    const fl = r.layout && Array.isArray(r.layout.freeItems) ? r.layout.freeItems : [];
    fl.forEach((it) => {
      if (it && typeof it.imgData === 'string' && it.imgData.startsWith('asset:')) it.imgData = assets[it.imgData.slice(6)] || '';
    });
  };
  (Array.isArray(raw.lib.docs) ? raw.lib.docs : []).forEach((d) => fix(d && d.resume));
  if (raw.lib.snaps && typeof raw.lib.snaps === 'object') Object.values(raw.lib.snaps).forEach(fix);
  return raw.lib;
}

/**
 * 简历库：{ activeId, docs: [{ id, name, updatedAt, resume }], apps, snaps, practice }。
 * 全部放在同一个键里一次写入，切换、删除、记录投递都不会出现半写状态。
 */
function normalizeLibrary(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.docs)) return null;
  const docs = raw.docs.map((d) => {
    if (!d || typeof d !== 'object') return null;
    const r = normalize(d.resume).value;
    if (!r) return null;
    return { id: safeId(d.id) || uid('doc'), name: str(d.name) || '未命名简历', updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : r.updatedAt, resume: r };
  }).filter(Boolean);
  if (!docs.length) return null;
  const activeId = docs.some((d) => d.id === raw.activeId) ? raw.activeId : docs[0].id;
  return Object.assign({ activeId, docs }, normJourney(raw));
}

/** 读进来时被扔掉的条数：认不出的简历、投递版。不为 0 就要先留存原文，再决定能不能写回。 */
function droppedCount(raw, lib) {
  if (!raw || !lib) return 0;
  const rawSnaps = raw.snaps && typeof raw.snaps === 'object' ? Object.keys(raw.snaps).length : 0;
  return (raw.docs.length - lib.docs.length) + Math.max(0, rawSnaps - Object.keys(lib.snaps).length);
}

/** 原样留存一份认不出的数据。localStorage 放不下时返回 false，由启动流程改存 IndexedDB 或停止写回。 */
function keepRaw(storage, raw) {
  try { storage.setItem(`resume-studio.corrupt.${Date.now()}`, raw); return true; } catch (e) { return false; }
}

function newDoc(name, resume) {
  return { id: uid('doc'), name, updatedAt: Date.now(), resume };
}

function seedLibrary(seed, name) {
  const lib = Object.assign({ activeId: '', docs: [newDoc(name || '我的简历', normalize(clone(seed)).value)] }, normJourney({}));
  lib.activeId = lib.docs[0].id;
  return lib;
}

/**
 * 读取简历库。返回 { library, notice, migrated, dirty, raw?, kept?, newer? }。
 * notice 是需要告诉用户的事；dirty 表示读进来时内容变了（迁移、合并故事、补了 id、扔掉了认不出的），需要写回；
 * 没变就不写——原样写一遍也会让另一个窗口误以为被改过。
 */
function loadLibrary(storage, seed) {
  let raw = null;
  try { raw = storage.getItem(LIB_KEY); } catch (e) { raw = null; }
  if (raw) {
    let parsed = null;
    let unpacked = null;
    let ver = 0;
    try { ver = Number(JSON.parse(raw).v) || 0; unpacked = unpackLibrary(raw); parsed = normalizeLibrary(unpacked); } catch (e) { parsed = null; }
    // 更新版本的工作台写的数据：这个旧文件认不全它的字段，只读打开，原文留存
    if (ver > LIB_VERSION) {
      const kept = keepRaw(storage, raw);
      return { library: parsed || seedLibrary(seed), notice: '本机数据是更新版本的工作台保存的，这个旧文件只读打开（不保存），免得把新版本的内容弄丢。请改用最新的简历工作台文件', migrated: false, dirty: false, raw, kept, newer: true };
    }
    if (parsed) {
      // 再规整一遍：两次结果不同说明有现生成的 id（旧数据缺 id），必须写回，否则每次打开 id 都变、投递记录对不上
      const base = packLibrary(parsed);
      let twice = '';
      try { twice = packLibrary(normalizeLibrary(unpackLibrary(raw))); } catch (e) { twice = ''; }
      // 故事库从“每份简历各一份”改为共用：多份简历都写过时提示一句，让人知道去哪看合并结果
      const multi = parsed.docs.filter((d) => BEHAVIOR_QS.some(([k]) => str(d.resume.prep.stories[k].text).trim())).length;
      const n = absorbStories(parsed);
      const dirty = n > 0 || base !== twice || packLibrary(parsed) !== base;
      let notice = n && multi > 1 ? '行为面故事改为所有简历共用：已把各份简历里写过的故事合并到一起，两边都写了的题保留了两个版本，在「面试准备」里留一个即可' : '';
      // 有一部分认不出（比如新版工作台写的数据又用旧文件打开）：不能悄悄扔掉，先把原文留一份
      const dropped = droppedCount(unpacked, parsed);
      if (dropped) {
        const kept = keepRaw(storage, raw);
        notice = `本机数据里有 ${dropped} 项认不出（可能是更新版本的工作台写的），其余正常载入；${kept ? '原始数据已原样留存一份（「文件」菜单里可以下载）' : '原始数据暂时没地方留存'}。请用最新版工作台打开，或「文件 → 恢复备份」`;
        return { library: parsed, notice, migrated: false, dirty: true, raw, kept };
      }
      return { library: parsed, notice, migrated: false, dirty };
    }
    // 损坏的数据先原样留存，再从初始简历开始，不覆盖证据；留不住就由启动流程停止写回
    const kept = keepRaw(storage, raw);
    return { library: seedLibrary(seed), notice: `本机保存的数据无法识别，${kept ? '已原样留存一份（「文件」菜单里可以下载）并' : ''}载入初始简历；有备份可以点「文件 → 恢复备份」`, migrated: false, dirty: true, raw, kept };
  }
  // v1 迁移：当前简历 + 手动保存的版本各成为一份简历；旧键保留不删
  const docs = [];
  try {
    const cur = storage.getItem(LEGACY_CURRENT);
    const r = cur ? normalize(JSON.parse(cur)).value : null;
    if (r) docs.push(newDoc('我的简历', r));
  } catch (e) { /* 旧数据损坏就跳过 */ }
  try {
    const versions = JSON.parse(storage.getItem(LEGACY_VERSIONS) || '[]');
    (Array.isArray(versions) ? versions : []).forEach((v) => {
      const r = v && normalize(v.data).value;
      if (r) docs.push(Object.assign(newDoc(str(v.name) || '旧版本', r), { updatedAt: typeof v.time === 'number' ? v.time : Date.now() }));
    });
  } catch (e) { /* 同上 */ }
  if (!docs.length) return { library: seedLibrary(seed), notice: '', migrated: false, dirty: true };
  const library = Object.assign({ activeId: docs[0].id, docs }, normJourney({}));
  absorbStories(library);
  return { library, notice: `已把旧版工作台的 ${docs.length} 份内容迁移到「我的简历」（旧数据保留未删）`, migrated: true, dirty: true };
}

/** 写入简历库，返回写入的文本；失败（如空间不足）时抛出，由界面提示用户下载备份。 */
function saveLibrary(storage, library) {
  const text = packLibrary(library);
  storage.setItem(LIB_KEY, text);
  return text;
}

/**
 * 这个页面的地址是不是“临时”的：浏览器的本机存储按“协议 + 主机 + 端口”分开，端口一变，之前存的就看不到了。
 * - 'panel'：WorkBuddy 等应用的预览面板（http://127.0.0.1:<随机端口>/static-html/…），每次重启端口都会变；
 * - 'local'：其他本机临时服务（localhost 上 49152 以上的随机端口）；
 * - ''：普通的 file:// 或固定网址，本机存储一直有效。
 */
function tempOrigin(loc) {
  const l = loc || {};
  if (!/^https?:$/.test(l.protocol || '')) return '';
  if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(l.hostname || '')) return '';
  if (/\/static-html\//.test(l.pathname || '')) return 'panel';
  return Number(l.port) >= 49152 ? 'local' : '';
}

/** 当前内容是不是还没动过的初始状态：只有初始简历、没改过，也没有投递记录、行为面故事和复习题。 */
function isPristine(library, seed) {
  if (!library || library.docs.length !== 1) return false;
  if (library.apps.length || Object.keys(library.snaps || {}).length) return false;
  if (BEHAVIOR_QS.some(([k]) => str(library.stories && library.stories[k] && library.stories[k].text).trim())) return false;
  if ((library.drills || []).length) return false;
  if (library.avail && (library.avail.days || library.avail.months || library.avail.start)) return false;
  if ((library.rehearsals || []).length) return false;
  const base = normalize(seed).value;
  return !!base && contentText(library.docs[0].resume) === contentText(base);
}

/** 全部备份（parseImport 的结果）→ 一个完整的简历库：沿用原来的 id，投递记录才能找到投递时那一份。 */
function libraryFromBackup(parsed) {
  const seen = new Set();
  const docs = parsed.docs.map((d) => {
    const id = d.id && !seen.has(d.id) ? d.id : uid('doc');
    seen.add(id);
    return { id, name: d.name, resume: d.resume };
  });
  const active = parsed.activeId && docs.some((d) => d.id === parsed.activeId) ? parsed.activeId : docs[0].id;
  const lib = normalizeLibrary(Object.assign({ activeId: active, docs }, parsed.journey));
  if (lib) absorbStories(lib);
  return lib;
}

/** 整库留一份（接回同步文件“替换”之前）：简历、投递、故事、练习都在，保留最近 5 份。 */
async function saveLibBackup(library, label) {
  const at = Date.now();
  await idbRun('readwrite', (s) => s.put({ at, label: str(label), docs: library.docs.length, apps: library.apps.length, text: packLibrary(library) }, `libbak:${tsKey(at)}`));
  const all = await idbList('libbak:');
  const extra = all.slice(0, Math.max(0, all.length - 5));
  if (extra.length) await idbRun('readwrite', (s) => { extra.forEach((x) => s.delete(x.key)); });
}
async function listLibBackups() {
  const all = await idbList('libbak:');
  return all.reverse().map(({ key, value }) => Object.assign({ key }, value));
}

/** 留存的原始数据（认不出时存的）：[{ key, text }]，新的在前。 */
function listCorrupt(storage) {
  const out = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith('resume-studio.corrupt.')) out.push({ key: k, text: storage.getItem(k) || '' });
    }
  } catch (e) { /* 读不到就当没有 */ }
  return out.sort((a, b) => b.key.localeCompare(a.key));
}

/**
 * localStorage 的兜底包装。沙箱 iframe（没有 allow-same-origin）、隐私模式、来源被重置时，
 * 一碰 localStorage 就抛 SecurityError，整个应用会连编辑器都起不来。这里降级成内存存储：
 * 这一次打开照常能用，但关掉就没了——界面会明确提示，让用户先下载备份。
 */
function safeStore() {
  try {
    const probe = '__pf_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return {
      ok: true,
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => localStorage.setItem(k, v),
      removeItem: (k) => localStorage.removeItem(k),
      key: (i) => localStorage.key(i),
      get length() { return localStorage.length; },
    };
  } catch (e) {
    // 空间满了也会在探测时抛 QuotaExceededError：这时数据其实都在、读得出来，不能当成“不让用”而显示初始简历
    const full = e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    if (full) {
      try {
        localStorage.getItem(LIB_KEY);
        return {
          ok: true, full: true,
          getItem: (k) => localStorage.getItem(k),
          setItem: (k, v) => localStorage.setItem(k, v),
          removeItem: (k) => localStorage.removeItem(k),
          key: (i) => localStorage.key(i),
          get length() { return localStorage.length; },
        };
      } catch (e2) { /* 连读都不行，按不可用处理 */ }
    }
    const mem = new Map();
    return {
      ok: false,
      reason: (e && e.name) || 'Error',
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
      removeItem: (k) => { mem.delete(k); },
      key: (i) => [...mem.keys()][i] || null,
      get length() { return mem.size; },
    };
  }
}

/** 本工作台在 localStorage 里占用的字符数。 */
function storageUsage(storage) {
  let n = 0;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith('resume-studio.')) n += k.length + (storage.getItem(k) || '').length;
    }
  } catch (e) { /* 读不到就按 0 */ }
  return n;
}

function backupBundle(library) {
  return {
    kind: BACKUP_KIND, version: 3, exportedAt: Date.now(),
    // 带上 id：恢复后投递记录还能找到“投递时用的那一份”，对比、速览里的“投递后改了什么”不断线
    docs: library.docs.map((d) => ({ id: d.id, name: d.name, updatedAt: d.updatedAt, resume: d.resume })),
    apps: library.apps, snaps: library.snaps, practice: library.practice, stories: library.stories, drills: library.drills || [], avail: library.avail || normAvail({}), rehearsals: library.rehearsals || [],
  };
}

/**
 * 解析导入的 JSON：可以是全部备份（含投递与练习记录），也可以是单份简历（工作台或小程序导出）。
 * 返回 { docs: [{ name, resume }], journey, reason }。
 */
function parseImport(text, fallbackName) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { return { docs: [], journey: normJourney({}), reason: '不是合法的 JSON' }; }
  // 本机存储的原样格式（留存的原始数据就是它）：解包后按全部备份处理
  if (raw && typeof raw === 'object' && raw.lib && Array.isArray(raw.lib.docs)) {
    let lib = null;
    try { lib = unpackLibrary(text); } catch (e) { lib = null; }
    if (lib) raw = Object.assign({ kind: BACKUP_KIND }, lib);
  }
  if (raw && raw.kind === BACKUP_KIND && Array.isArray(raw.docs)) {
    const docs = raw.docs.map((d) => ({ id: safeId(d && d.id), name: str(d && d.name) || '恢复的简历', resume: d && normalize(d.resume).value })).filter((d) => d.resume);
    // 原样存储格式（同步文件）记着当时打开的是哪一份：接回后回到那一份
    return docs.length ? { docs, journey: normJourney(raw), reason: '', backup: true, activeId: safeId(raw.activeId) } : { docs: [], journey: normJourney({}), reason: '备份里没有可识别的简历', backup: true };
  }
  const { value, reason } = normalize(raw);
  return value ? { docs: [{ name: fallbackName || '导入的简历', resume: value }], journey: normJourney({}), reason: '', backup: false } : { docs: [], journey: normJourney({}), reason, backup: false };
}

function uniqueName(library, name) {
  const names = new Set(library.docs.map((d) => d.name));
  if (!names.has(name)) return name;
  for (let i = 2; ; i += 1) if (!names.has(`${name}（${i}）`)) return `${name}（${i}）`;
}

/* ---------- IndexedDB：文件句柄、历史版本、最近删除 ---------- */
let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open('resume-studio', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

async function idbRun(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const r = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(r && r.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** 按键前缀列出记录（键升序）：[{ key, value }]。 */
async function idbList(prefix) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const out = [];
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').openCursor(IDBKeyRange.bound(prefix, `${prefix}\uffff`));
    req.onsuccess = () => { const c = req.result; if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
}

const idbDelete = (key) => idbRun('readwrite', (s) => s.delete(key));
const rememberHandle = (docId, handle) => idbRun('readwrite', (s) => s.put(handle, `fileHandle:${docId}`)).catch(() => {});
const forgetHandle = (docId) => idbRun('readwrite', (s) => s.delete(`fileHandle:${docId}`)).catch(() => {});
async function recallHandle(docId, legacyFallback) {
  try {
    const h = await idbRun('readonly', (s) => s.get(`fileHandle:${docId}`));
    if (h || !legacyFallback) return h || null;
    return (await idbRun('readonly', (s) => s.get('fileHandle'))) || null;
  } catch (e) {
    return null;
  }
}

const tsKey = (ts) => String(ts).padStart(15, '0');

/** 记一条历史版本：{ at, label, name, resume }。每份简历保留最近 HISTORY_KEEP 条。 */
async function saveHistory(docId, entry) {
  const at = entry.at || Date.now();
  await idbRun('readwrite', (s) => s.put(Object.assign({}, entry, { at, docId }), `hist:${docId}:${tsKey(at)}`));
  const all = await idbList(`hist:${docId}:`);
  const extra = all.slice(0, Math.max(0, all.length - HISTORY_KEEP));
  if (extra.length) await idbRun('readwrite', (s) => { extra.forEach((x) => s.delete(x.key)); });
}

/** 某份简历的历史版本，新的在前：[{ key, at, label, name, resume }]。 */
async function listHistory(docId) {
  const all = await idbList(`hist:${docId}:`);
  return all.reverse().map(({ key, value }) => Object.assign({ key }, value, { resume: normalize(value.resume).value })).filter((h) => h.resume);
}

/** 删除的简历先进“最近删除”，保留最近 TRASH_KEEP 份。 */
async function moveToTrash(doc) {
  const at = Date.now();
  await idbRun('readwrite', (s) => s.put({ at, doc: clone(doc) }, `trash:${tsKey(at)}:${doc.id}`));
  const all = await idbList('trash:');
  const extra = all.slice(0, Math.max(0, all.length - TRASH_KEEP));
  if (extra.length) await idbRun('readwrite', (s) => { extra.forEach((x) => s.delete(x.key)); });
}

async function listTrash() {
  const all = await idbList('trash:');
  return all.reverse().map(({ key, value }) => ({ key, at: value.at, id: safeId(value.doc && value.doc.id), name: str(value.doc && value.doc.name) || '未命名简历', resume: normalize(value.doc && value.doc.resume).value })).filter((t) => t.resume);
}

/** 本地简历库完整性与存储资产诊断（纯函数，无副作用）。 */
function auditLibraryIntegrity(library) {
  const lib = library || {};
  const docs = Array.isArray(lib.docs) ? lib.docs : [];
  const apps = Array.isArray(lib.apps) ? lib.apps : [];
  const snaps = lib.snaps && typeof lib.snaps === 'object' ? lib.snaps : {};
  const docIds = new Set();
  const dupDocIds = [];
  docs.forEach((d) => {
    if (!d || !d.id) return;
    if (docIds.has(d.id)) dupDocIds.push(d.id);
    else docIds.add(d.id);
  });
  const usedSnapIds = new Set(apps.map((a) => a && a.snapId).filter(Boolean));
  const orphanSnaps = Object.keys(snaps).filter((id) => !usedSnapIds.has(id));
  const danglingApps = apps.filter((a) => a && a.docId && !docIds.has(a.docId)).map((a) => a.id);
  let packedBytes = 0;
  let assetCount = 0;
  try {
    const packed = packLibrary(lib);
    packedBytes = packed.length;
    const raw = JSON.parse(packed);
    assetCount = raw && raw.assets ? Object.keys(raw.assets).length : 0;
  } catch (e) { /* ignore */ }
  return {
    docCount: docs.length,
    appCount: apps.length,
    snapCount: Object.keys(snaps).length,
    orphanSnaps,
    danglingApps,
    dupDocIds,
    assetCount,
    packedBytes,
    healthy: !dupDocIds.length && !orphanSnaps.length,
  };
}

/** 安全清理未被任何投递记录引用的孤立冻结快照，返回清理条数。 */
function pruneOrphanSnaps(library) {
  if (!library || !library.snaps || typeof library.snaps !== 'object') return 0;
  const info = auditLibraryIntegrity(library);
  info.orphanSnaps.forEach((id) => { delete library.snaps[id]; });
  return info.orphanSnaps.length;
}

// 全局唯一的本机存储入口；不可用时自动降级为内存（见 safeStore）
const STORE = safeStore();
