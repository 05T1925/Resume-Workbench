/* pdf.js — 直接读 PDF 简历：按版面顺序取出逐行文字（和像证件照的那张图），交给与 Word / 粘贴同一套识别。
 * 不用第三方库，按 PDF 规范实现够用的最小子集：
 *   对象 / 对象流（ObjStm）、Flate（含 PNG 预测）/ ASCII85 / ASCIIHex / LZW / RunLength 解码；
 *   字体：Type0（Identity-H、UCS2、GBK 编码）和简单字体，ToUnicode 映射表，宽度表（算出每段字的起止位置）；
 *   内容流：q/Q/cm、BT/Tf/Td/TD/Tm/T*、Tj/TJ/'/"、表单 XObject 和图片 XObject，跳过内嵌图片。
 * 文字按基线分行、行内按横坐标排序：间隔大的（右对齐的时间、表格分栏）用制表符隔开，英文单词之间补空格。
 * 读不了的如实说：加密、整页是图片（扫描件）、字体没带映射表（读出来是乱码）。
 * 纯逻辑、无 DOM 依赖（解压用浏览器 / Node 自带的 DecompressionStream）。 */

const PDF_MAX_PAGES = 6;

function pdfBin(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return s;
}
const pdfSpace = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0;
const pdfDelim = (c) => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
const PDF_ESC = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };

/* ---------- 词法：名字、字符串、数字、关键字、<< >> [ ] ---------- */
function pdfTok(L) {
  const s = L.s;
  let p = L.pos;
  for (;;) {
    while (p < s.length && pdfSpace(s.charCodeAt(p))) p += 1;
    if (s.charCodeAt(p) !== 37) break; // % 注释到行尾
    while (p < s.length && s[p] !== '\n' && s[p] !== '\r') p += 1;
  }
  if (p >= s.length) { L.pos = p; return null; }
  const c = s.charCodeAt(p);
  if (c === 47) {
    let q = p + 1;
    while (q < s.length && !pdfSpace(s.charCodeAt(q)) && !pdfDelim(s.charCodeAt(q))) q += 1;
    L.pos = q;
    return { t: 'name', v: s.slice(p + 1, q).replace(/#([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))) };
  }
  if (c === 40) {
    let depth = 1;
    let q = p + 1;
    let out = '';
    while (q < s.length) {
      const ch = s[q];
      if (ch === '\\') {
        const n = s[q + 1];
        if (PDF_ESC[n] !== undefined) { out += PDF_ESC[n]; q += 2; } else if (n >= '0' && n <= '7') {
          let k = 1;
          while (k < 3 && s[q + 1 + k] >= '0' && s[q + 1 + k] <= '7') k += 1;
          out += String.fromCharCode(parseInt(s.substr(q + 1, k), 8) & 255);
          q += 1 + k;
        } else if (n === '\r') q += s[q + 2] === '\n' ? 3 : 2;
        else if (n === '\n') q += 2;
        else { out += n || ''; q += 2; }
        continue;
      }
      if (ch === '(') depth += 1;
      else if (ch === ')') { depth -= 1; if (!depth) { q += 1; break; } }
      out += ch;
      q += 1;
    }
    L.pos = q;
    return { t: 'str', v: out };
  }
  if (c === 60) {
    if (s.charCodeAt(p + 1) === 60) { L.pos = p + 2; return { t: '<<' }; }
    const e = s.indexOf('>', p);
    const end = e < 0 ? s.length : e;
    let h = s.slice(p + 1, end).replace(/[^0-9a-fA-F]/g, '');
    if (h.length % 2) h += '0';
    let out = '';
    for (let i = 0; i < h.length; i += 2) out += String.fromCharCode(parseInt(h.substr(i, 2), 16));
    L.pos = end + 1;
    return { t: 'str', v: out };
  }
  if (c === 62 && s.charCodeAt(p + 1) === 62) { L.pos = p + 2; return { t: '>>' }; }
  if (c === 91 || c === 93 || c === 123 || c === 125) { L.pos = p + 1; return { t: s[p] }; }
  let q = p;
  while (q < s.length && !pdfSpace(s.charCodeAt(q)) && !pdfDelim(s.charCodeAt(q))) q += 1;
  if (q === p) { L.pos = p + 1; return { t: 'kw', v: s[p] }; } // 多余的 ) >
  L.pos = q;
  const w = s.slice(p, q);
  if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) return { t: 'num', v: parseFloat(w) };
  return { t: 'kw', v: w };
}

/** 读一个值：名字 → 字符串，字符串 → { s }，引用 → { r }，字典 → 对象，数组 → 数组。refs=false 用于内容流（里面没有引用）。 */
function pdfVal(L, tok, refs) {
  if (!tok) return null;
  if (tok.t === 'num') {
    if (refs && Number.isInteger(tok.v) && tok.v >= 0) {
      const save = L.pos;
      const t2 = pdfTok(L);
      if (t2 && t2.t === 'num' && Number.isInteger(t2.v)) {
        const t3 = pdfTok(L);
        if (t3 && t3.t === 'kw' && t3.v === 'R') return { r: tok.v };
      }
      L.pos = save;
    }
    return tok.v;
  }
  if (tok.t === 'name') return tok.v;
  if (tok.t === 'str') return { s: tok.v };
  if (tok.t === '[') {
    const a = [];
    for (let t = pdfTok(L); t && t.t !== ']'; t = pdfTok(L)) a.push(pdfVal(L, t, refs));
    return a;
  }
  if (tok.t === '<<') {
    const d = Object.create(null);
    for (let k = pdfTok(L); k && k.t !== '>>'; k = pdfTok(L)) {
      if (k.t !== 'name') continue;
      const v = pdfTok(L);
      if (!v || v.t === '>>') break;
      d[k.v] = pdfVal(L, v, refs);
    }
    return d;
  }
  if (tok.t === 'kw') return tok.v === 'true' ? true : tok.v === 'false' ? false : tok.v === 'null' ? null : { kw: tok.v };
  return null;
}

/* ---------- 解码 ---------- */
async function pdfInflate(u8) {
  const run = async (fmt, data) => {
    const ds = new DecompressionStream(fmt);
    const w = ds.writable.getWriter();
    w.write(data).catch(() => {});
    w.close().catch(() => {});
    const rd = ds.readable.getReader();
    const parts = [];
    let n = 0;
    try {
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(value);
        n += value.length;
      }
    } catch (e) { if (!n) throw e; } // 结尾多几个字节（不少生成器会这样）：已经解出来的照用
    const out = new Uint8Array(n);
    let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  };
  try { return await run('deflate', u8); } catch (e) { return run('deflate-raw', u8.subarray(2)); }
}
function pdfPredict(data, parm) {
  const pred = (parm && parm.Predictor) || 1;
  if (pred < 10) return data;
  const colors = parm.Colors || 1;
  const bpc = parm.BitsPerComponent || 8;
  const cols = parm.Columns || 1;
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const row = Math.ceil((colors * bpc * cols) / 8);
  const rows = Math.floor(data.length / (row + 1));
  const out = new Uint8Array(rows * row);
  let prev = new Uint8Array(row);
  for (let r = 0; r < rows; r += 1) {
    const i = r * (row + 1);
    const type = data[i];
    const cur = out.subarray(r * row, r * row + row);
    for (let k = 0; k < row; k += 1) {
      const x = data[i + 1 + k];
      const a = k >= bpp ? cur[k - bpp] : 0;
      const b = prev[k];
      const c = k >= bpp ? prev[k - bpp] : 0;
      let v = x;
      if (type === 1) v = x + a;
      else if (type === 2) v = x + b;
      else if (type === 3) v = x + ((a + b) >> 1);
      else if (type === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[k] = v & 255;
    }
    prev = cur;
  }
  return out;
}
function pdfA85(u8) {
  const out = new Uint8Array(Math.ceil((u8.length * 4) / 5) + 8 + u8.length); // 'z' 一个字节代表 4 个 0
  let o = 0;
  let tuple = 0;
  let n = 0;
  const put = (t, k) => { const b = [Math.floor(t / 16777216) & 255, Math.floor(t / 65536) & 255, Math.floor(t / 256) & 255, t & 255]; for (let i = 0; i < k; i += 1) out[o++] = b[i]; };
  for (let i = 0; i < u8.length; i += 1) {
    const c = u8[i];
    if (c === 126) break; // ~>
    if (c === 122 && n === 0) { put(0, 4); continue; }
    if (c < 33 || c > 117) continue;
    tuple = tuple * 85 + (c - 33);
    n += 1;
    if (n === 5) { put(tuple, 4); tuple = 0; n = 0; }
  }
  if (n > 1) { for (let k = n; k < 5; k += 1) tuple = tuple * 85 + 84; put(tuple, n - 1); }
  return out.subarray(0, o);
}
function pdfAHx(u8) {
  const h = pdfBin(u8).replace(/>[\s\S]*$/, '').replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(Math.ceil(h.length / 2));
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(`${h.substr(i * 2, 2)}0`.slice(0, 2), 16);
  return out;
}
function pdfLzw(u8, early) {
  const out = [];
  let dict;
  let bits;
  let prev;
  const reset = () => { dict = []; for (let i = 0; i < 256; i += 1) dict.push([i]); dict.push(null, null); bits = 9; prev = null; };
  reset();
  let buf = 0;
  let nb = 0;
  for (let i = 0; i < u8.length; i += 1) {
    buf = ((buf << 8) | u8[i]) & 0xffffff;
    nb += 8;
    while (nb >= bits) {
      const code = (buf >>> (nb - bits)) & ((1 << bits) - 1);
      nb -= bits;
      if (code === 256) { reset(); continue; }
      if (code === 257) return Uint8Array.from(out);
      let entry = code < dict.length ? dict[code] : null;
      if (!entry) { if (!prev) continue; entry = prev.concat([prev[0]]); }
      for (let k = 0; k < entry.length; k += 1) out.push(entry[k]);
      if (prev && dict.length < 4096) dict.push(prev.concat([entry[0]]));
      prev = entry;
      if (dict.length + early >= (1 << bits) && bits < 12) bits += 1;
    }
  }
  return Uint8Array.from(out);
}
function pdfRL(u8) {
  const out = [];
  for (let i = 0; i < u8.length;) {
    const n = u8[i++];
    if (n === 128) break;
    if (n < 128) { for (let k = 0; k <= n && i < u8.length; k += 1) out.push(u8[i++]); } else { const b = u8[i++]; for (let k = 0; k < 257 - n; k += 1) out.push(b); }
  }
  return Uint8Array.from(out);
}

/* ---------- 文档：对象表、对象流 ---------- */
function pdfR(doc, v) {
  let k = 0;
  while (v && typeof v === 'object' && v.r !== undefined && k < 8) { v = pdfGet(doc, v.r); k += 1; }
  return v;
}
function pdfGet(doc, num) {
  if (doc.cache.has(num)) return doc.cache.get(num);
  const off = doc.offs.get(num);
  if (off === undefined) return null;
  doc.cache.set(num, null); // 防止 /Length 自引用造成死循环
  const L = { s: doc.s, pos: off };
  pdfTok(L); pdfTok(L); pdfTok(L); // N G obj
  const v = pdfVal(L, pdfTok(L), true);
  let res = v;
  const save = L.pos;
  const t = pdfTok(L);
  if (t && t.t === 'kw' && t.v === 'stream' && v && typeof v === 'object' && !Array.isArray(v)) {
    let start = L.pos;
    if (doc.s[start] === '\r') start += 1;
    if (doc.s[start] === '\n') start += 1;
    const len = pdfR(doc, v.Length);
    let end = typeof len === 'number' && len >= 0 ? start + len : -1;
    if (end < 0 || end > doc.s.length || !/^\s*endstream/.test(doc.s.slice(end, end + 32))) {
      const e = doc.s.indexOf('endstream', start);
      end = e < 0 ? doc.s.length : e;
      if (doc.s[end - 1] === '\n') end -= 1;
      if (doc.s[end - 1] === '\r') end -= 1;
    }
    res = { dict: v, raw: doc.u8.subarray(start, Math.max(start, end)) };
  } else L.pos = save;
  doc.cache.set(num, res);
  return res;
}
async function pdfDecode(doc, st) {
  if (!st || !st.raw) return new Uint8Array(0);
  if (st.decoded) return st.decoded;
  let data = st.raw;
  const f = pdfR(doc, st.dict.Filter);
  const fl = f == null ? [] : (Array.isArray(f) ? f : [f]).map((x) => pdfR(doc, x));
  const pp = pdfR(doc, st.dict.DecodeParms || st.dict.DP);
  const pl = Array.isArray(pp) ? pp.map((x) => pdfR(doc, x)) : fl.map(() => pp);
  for (let i = 0; i < fl.length; i += 1) {
    const name = fl[i];
    const parm = pl[i] || null;
    if (name === 'FlateDecode' || name === 'Fl') data = pdfPredict(await pdfInflate(data), parm);
    else if (name === 'LZWDecode' || name === 'LZW') data = pdfPredict(pdfLzw(data, parm && parm.EarlyChange === 0 ? 0 : 1), parm);
    else if (name === 'ASCII85Decode' || name === 'A85') data = pdfA85(data);
    else if (name === 'ASCIIHexDecode' || name === 'AHx') data = pdfAHx(data);
    else if (name === 'RunLengthDecode' || name === 'RL') data = pdfRL(data);
    else { st.image = name; break; } // DCT（JPEG）等图片编码：原样交给调用方
  }
  st.decoded = data;
  return data;
}
async function pdfOpen(u8) {
  const head = pdfBin(u8.subarray(0, 1024));
  if (head.indexOf('%PDF-') < 0) throw new Error('这不是 PDF 文件（文件头不对）：换一个文件，或者打开后全选复制粘贴到上面');
  const s = pdfBin(u8);
  const doc = { u8, s, offs: new Map(), cache: new Map(), fonts: new Map() };
  const re = /(?:^|[^\d])(\d{1,7})[ \t\r\n\f\0]+(\d{1,5})[ \t\r\n\f\0]+obj\b/g;
  let m;
  while ((m = re.exec(s))) doc.offs.set(+m[1], m.index + m[0].indexOf(m[1]));
  // 交叉引用流 / 对象流：压在一起的对象拆出来（同号对象以文件里单独写出的为准）
  for (const num of [...doc.offs.keys()]) {
    const o = pdfGet(doc, num);
    if (!o || !o.dict || o.dict.Type !== 'ObjStm') continue;
    try {
      const text = pdfBin(await pdfDecode(doc, o));
      (doc.objText || (doc.objText = [])).push(text);
      const first = pdfR(doc, o.dict.First) || 0;
      const n = pdfR(doc, o.dict.N) || 0;
      const L = { s: text, pos: 0 };
      const pairs = [];
      for (let k = 0; k < n; k += 1) { const a = pdfTok(L); const b = pdfTok(L); if (!a || !b) break; pairs.push([a.v, b.v]); }
      pairs.forEach(([id, rel]) => {
        if (doc.offs.has(id) || doc.cache.has(id)) return;
        const L2 = { s: text, pos: first + rel };
        doc.cache.set(id, pdfVal(L2, pdfTok(L2), true));
      });
    } catch (e) { /* 坏掉的对象流跳过 */ }
  }
  doc.encrypted = /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(s.slice(-4096)) || /\/Encrypt\s*(?:\d+\s+\d+\s+R|<<)/.test(s.slice(0, 4096)) || [...doc.offs.keys()].some((k) => { const o = doc.cache.get(k); return o && o.dict && o.dict.Type === 'XRef' && o.dict.Encrypt; });
  if (!doc.encrypted) { const t = s.lastIndexOf('trailer'); if (t >= 0 && /\/Encrypt\b/.test(s.slice(t, t + 2048))) doc.encrypted = true; }
  return doc;
}
/** 页面树（继承 Resources / MediaBox），最多 PDF_MAX_PAGES 页。 */
function pdfPages(doc) {
  let root = null;
  const rm = doc.s.match(/\/Root\s+(\d+)\s+\d+\s+R(?![\s\S]*\/Root\s+\d+\s+\d+\s+R)/);
  if (rm) root = pdfR(doc, { r: +rm[1] });
  if (!root || !root.Pages) {
    for (const k of doc.offs.keys()) { const o = pdfGet(doc, k); if (o && o.Type === 'Catalog') { root = o; break; } }
    if (!root) for (const [, o] of doc.cache) if (o && o.Type === 'Catalog') { root = o; break; }
  }
  const pages = [];
  const seen = new Set();
  const walk = (node, inh, depth) => {
    if (!node || depth > 12 || seen.has(node) || pages.length >= PDF_MAX_PAGES) return;
    seen.add(node);
    const res = node.Resources !== undefined ? node.Resources : inh.res;
    const box = node.MediaBox !== undefined ? node.MediaBox : inh.box;
    const kids = pdfR(doc, node.Kids);
    if (Array.isArray(kids)) kids.forEach((k) => walk(pdfR(doc, k), { res, box }, depth + 1));
    else if (node.Type === 'Page' || node.Contents !== undefined) pages.push({ node, res: pdfR(doc, res), box: pdfR(doc, box) });
  };
  if (root && root.Pages) walk(pdfR(doc, root.Pages), { res: null, box: null }, 0);
  if (!pages.length) { // 页面树坏了：按文件顺序找 /Type /Page
    for (const k of [...doc.offs.keys()].sort((a, b) => doc.offs.get(a) - doc.offs.get(b))) {
      const o = pdfGet(doc, k);
      if (o && o.Type === 'Page' && pages.length < PDF_MAX_PAGES) pages.push({ node: o, res: pdfR(doc, o.Resources), box: pdfR(doc, o.MediaBox) });
    }
  }
  return pages;
}

/* ---------- 字体：字码 → 文字 + 宽度 ---------- */
function pdfCMap(t) {
  const map = new Map();
  let bytes = 0;
  const toks = (seg) => seg.match(/<[0-9a-fA-F\s]*>|\[[^\]]*\]/g) || [];
  const num = (h) => parseInt(h.replace(/[<>\s]/g, '') || '0', 16);
  const uni = (h) => {
    const x = h.replace(/[<>\s]/g, '');
    if (x.length <= 2) return String.fromCharCode(parseInt(x || '0', 16));
    let out = '';
    for (let i = 0; i + 4 <= x.length; i += 4) out += String.fromCharCode(parseInt(x.substr(i, 4), 16));
    return out;
  };
  const blocks = (kw) => { const out = []; const re = new RegExp(`begin${kw}([\\s\\S]*?)end${kw}`, 'g'); let m; while ((m = re.exec(t))) out.push(m[1]); return out; };
  blocks('codespacerange').forEach((b) => { const h = toks(b)[0]; if (h && !bytes) bytes = h.replace(/[<>\s]/g, '').length / 2; });
  blocks('bfchar').forEach((b) => { const h = toks(b); for (let i = 0; i + 1 < h.length; i += 2) map.set(num(h[i]), uni(h[i + 1])); });
  blocks('bfrange').forEach((b) => {
    const h = toks(b);
    for (let i = 0; i + 2 < h.length; i += 3) {
      const lo = num(h[i]);
      const hi = num(h[i + 1]);
      if (hi < lo || hi - lo > 0xffff) continue;
      const d = h[i + 2];
      if (d[0] === '[') {
        const list = d.match(/<[0-9a-fA-F\s]*>/g) || [];
        for (let c = lo; c <= hi && c - lo < list.length; c += 1) map.set(c, uni(list[c - lo]));
      } else {
        const base = uni(d);
        const head = base.slice(0, -1);
        const last = base.charCodeAt(base.length - 1);
        for (let c = lo; c <= hi; c += 1) map.set(c, head + String.fromCharCode(last + c - lo));
      }
    }
  });
  return { map, bytes };
}
const PDF_GLYPH = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')',
  asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6',
  seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[',
  backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~',
  bullet: '•', endash: '–', emdash: '—', quoteleft: '‘', quoteright: '’', quotedblleft: '“', quotedblright: '”', periodcentered: '·', ellipsis: '…',
  minus: '−', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', copyright: '©', registered: '®', trademark: '™', degree: '°', multiply: '×', middot: '·',
};
function pdfGlyphName(n) {
  if (PDF_GLYPH[n]) return PDF_GLYPH[n];
  if (/^[A-Za-z]$/.test(n)) return n;
  let m = n.match(/^uni([0-9A-Fa-f]{4})+$/);
  if (m) return n.slice(3).match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
  m = n.match(/^u([0-9A-Fa-f]{4,6})$/);
  if (m) return String.fromCodePoint(parseInt(m[1], 16));
  return '';
}
let PDF_WIN = null;
function pdfWinAnsi() {
  if (!PDF_WIN) { const d = new TextDecoder('windows-1252'); PDF_WIN = Array.from({ length: 256 }, (_, i) => (i < 32 ? '' : d.decode(Uint8Array.of(i)))); }
  return PDF_WIN;
}
async function pdfFont(doc, ref) {
  const key = ref && ref.r !== undefined ? ref.r : ref;
  if (doc.fonts.has(key)) return doc.fonts.get(key);
  const f = pdfR(doc, ref) || {};
  const base = String(f.BaseFont || '');
  let uni = null;
  const tu = pdfR(doc, f.ToUnicode);
  if (tu && tu.raw) { try { uni = pdfCMap(pdfBin(await pdfDecode(doc, tu))); } catch (e) { uni = null; } }
  const symbol = /Wingdings|Webdings|Symbol|ZapfDingbats|FontAwesome/i.test(base);
  const font = { bold: /bold|black|heavy|semibold|demi/i.test(base), unmapped: 0, glyphs: 0 };
  const pua = (ch) => (/[\ue000-\uf8ff]/.test(ch) || (symbol && ch && ch !== ' ') ? '•' : ch);
  if (f.Subtype === 'Type0') {
    const enc = pdfR(doc, f.Encoding);
    const encName = typeof enc === 'string' ? enc : '';
    const desc = pdfR(doc, (pdfR(doc, f.DescendantFonts) || [])[0]) || {};
    const dw = typeof desc.DW === 'number' ? desc.DW : 1000;
    const wmap = new Map();
    const W = pdfR(doc, desc.W);
    if (Array.isArray(W)) {
      for (let i = 0; i < W.length;) {
        const a = pdfR(doc, W[i]);
        const b = pdfR(doc, W[i + 1]);
        if (Array.isArray(b)) { b.forEach((w, k) => wmap.set(a + k, pdfR(doc, w))); i += 2; } else {
          const w = pdfR(doc, W[i + 2]);
          if (typeof a === 'number' && typeof b === 'number' && b - a < 70000) for (let c = a; c <= b; c += 1) wmap.set(c, w);
          i += 3;
        }
      }
    }
    const identity = !encName || /Identity/.test(encName);
    const mode = /UCS2|UTF16/.test(encName) ? 'ucs2' : /GBK|GB-EUC|GBpc|GBT|GB-H|GB-V/.test(encName) ? 'gbk' : /B5|ETen|HKscs|CNS/.test(encName) ? 'big5' : 'two';
    const dec = mode === 'gbk' ? new TextDecoder('gbk') : mode === 'big5' ? new TextDecoder('big5') : null;
    font.decode = (bin) => {
      const out = [];
      for (let i = 0; i < bin.length;) {
        let code;
        let bytes;
        if (dec && bin.charCodeAt(i) < 0x81) { code = bin.charCodeAt(i); bytes = [code]; i += 1; } else {
          code = (bin.charCodeAt(i) << 8) | (bin.charCodeAt(i + 1) || 0);
          bytes = [bin.charCodeAt(i), bin.charCodeAt(i + 1) || 0];
          i += 2;
        }
        let ch = uni && uni.map.has(code) ? uni.map.get(code) : null;
        if (ch === null) ch = mode === 'ucs2' ? String.fromCharCode(code) : dec ? dec.decode(Uint8Array.from(bytes)) : '';
        font.glyphs += 1;
        if (!ch) font.unmapped += 1;
        const w = identity ? (wmap.has(code) ? wmap.get(code) : dw) : (bytes.length === 1 || code < 0x80 ? 500 : 1000);
        out.push({ ch: pua(ch), w: typeof w === 'number' ? w : dw, space: false });
      }
      return out;
    };
  } else {
    const first = typeof f.FirstChar === 'number' ? f.FirstChar : 0;
    const widths = pdfR(doc, f.Widths) || [];
    const fm = pdfR(doc, f.FontMatrix);
    const scale = f.Subtype === 'Type3' && Array.isArray(fm) ? fm[0] * 1000 : 1;
    const table = pdfWinAnsi().slice();
    const enc = pdfR(doc, f.Encoding);
    if (enc && typeof enc === 'object' && Array.isArray(enc.Differences)) {
      let c = 0;
      enc.Differences.forEach((d) => { if (typeof d === 'number') c = d; else if (typeof d === 'string') { table[c] = pdfGlyphName(d); c += 1; } });
    }
    font.decode = (bin) => {
      const out = [];
      for (let i = 0; i < bin.length; i += 1) {
        const code = bin.charCodeAt(i);
        let ch = uni && uni.map.has(code) ? uni.map.get(code) : table[code];
        font.glyphs += 1;
        if (!ch) { ch = ''; font.unmapped += 1; }
        const w = pdfR(doc, widths[code - first]);
        out.push({ ch: pua(ch), w: (typeof w === 'number' ? w : 500) * scale, space: code === 32 });
      }
      return out;
    };
  }
  doc.fonts.set(key, font);
  return font;
}

/* ---------- 内容流：算出每段字在页面上的位置 ---------- */
const pdfMul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
async function pdfRun(doc, data, res, ctm0, out, depth) {
  const s = pdfBin(data);
  const L = { s, pos: 0 };
  const fonts = pdfR(doc, res && res.Font) || {};
  const xobjs = pdfR(doc, res && res.XObject) || {};
  let g = { ctm: ctm0, font: null, fs: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, mode: 0, fill: [0, 0, 0] };
  const cmyk = (c, m, y, k) => [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
  const color = () => { const v = ops.filter((x) => typeof x === 'number'); return v.length >= 4 ? cmyk(...v.slice(-4)) : v.length === 3 ? v : v.length === 1 ? [v[0], v[0], v[0]] : g.fill; };
  const stack = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = tm;
  let ops = [];
  const n = (k) => { const v = ops[ops.length - k]; return typeof v === 'number' ? v : 0; };
  const nextLine = (tx, ty) => { tlm = pdfMul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
  const show = (bin) => {
    const f = g.font;
    if (!f || typeof bin !== 'string') return;
    const glyphs = f.decode(bin);
    if (!glyphs.length) return;
    const unit = [g.fs * g.th, 0, 0, g.fs, 0, g.rise];
    const t0 = pdfMul(unit, pdfMul(tm, g.ctm));
    let text = '';
    glyphs.forEach((gl) => {
      text += gl.ch;
      const tx = ((gl.w / 1000) * g.fs + g.tc + (gl.space ? g.tw : 0)) * g.th;
      tm = [tm[0], tm[1], tm[2], tm[3], tm[4] + tx * tm[0], tm[5] + tx * tm[1]];
    });
    const t1 = pdfMul(unit, pdfMul(tm, g.ctm));
    const size = Math.hypot(t0[2], t0[3]);
    const colored = Math.max(...g.fill) - Math.min(...g.fill) > 0.15; // 有颜色（不是黑白灰）
    if (text) out.runs.push({ x: t0[4], y: t0[5], x2: t1[4], size, text, bold: f.bold || g.mode === 2, colored, rot: Math.abs(t0[1]) > Math.abs(t0[0]) + 0.01 || t0[0] < 0 });
  };
  for (let guard = 0; guard < 2e6; guard += 1) {
    const t = pdfTok(L);
    if (!t) break;
    if (t.t !== 'kw') { ops.push(pdfVal(L, t, false)); if (ops.length > 64) ops = ops.slice(-16); continue; }
    switch (t.v) {
      case 'q': stack.push(Object.assign({}, g)); break;
      case 'Q': if (stack.length) g = stack.pop(); break;
      case 'cm': g.ctm = pdfMul([n(6), n(5), n(4), n(3), n(2), n(1)], g.ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm; break;
      case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': out.fills = (out.fills || 0) + 1; break;
      case 'Tf': {
        const name = ops[ops.length - 2];
        g.fs = n(1);
        g.font = typeof name === 'string' && fonts[name] ? await pdfFont(doc, fonts[name]) : null;
        break;
      }
      case 'rg': case 'sc': case 'scn': g.fill = color(); break;
      case 'g': g.fill = [n(1), n(1), n(1)]; break;
      case 'k': g.fill = cmyk(n(4), n(3), n(2), n(1)); break;
      case 'Tc': g.tc = n(1); break;
      case 'Tw': g.tw = n(1); break;
      case 'Tz': g.th = n(1) / 100; break;
      case 'TL': g.tl = n(1); break;
      case 'Ts': g.rise = n(1); break;
      case 'Tr': g.mode = n(1); break;
      case 'Td': nextLine(n(2), n(1)); break;
      case 'TD': g.tl = -n(1); nextLine(n(2), n(1)); break;
      case 'Tm': tlm = [n(6), n(5), n(4), n(3), n(2), n(1)]; tm = tlm; break;
      case 'T*': nextLine(0, -g.tl); break;
      case 'Tj': show((ops[ops.length - 1] || {}).s); break;
      case "'": nextLine(0, -g.tl); show((ops[ops.length - 1] || {}).s); break;
      case '"': g.tw = n(3); g.tc = n(2); nextLine(0, -g.tl); show((ops[ops.length - 1] || {}).s); break;
      case 'TJ': {
        const arr = ops[ops.length - 1];
        if (Array.isArray(arr)) {
          arr.forEach((el) => {
            if (typeof el === 'number') { const tx = (-el / 1000) * g.fs * g.th; tm = [tm[0], tm[1], tm[2], tm[3], tm[4] + tx * tm[0], tm[5] + tx * tm[1]]; } else if (el && el.s !== undefined) show(el.s);
          });
        }
        break;
      }
      case 'Do': {
        const name = ops[ops.length - 1];
        const xo = typeof name === 'string' ? pdfR(doc, xobjs[name]) : null;
        if (!xo || !xo.dict) break;
        if (xo.dict.Subtype === 'Image') {
          const m = g.ctm;
          const xs = [m[4], m[4] + m[0], m[4] + m[2], m[4] + m[0] + m[2]];
          const ys = [m[5], m[5] + m[1], m[5] + m[3], m[5] + m[1] + m[3]];
          out.images.push({ obj: xo, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
        } else if (xo.dict.Subtype === 'Form' && depth < 6) {
          const fm = pdfR(doc, xo.dict.Matrix);
          const mtx = Array.isArray(fm) && fm.length === 6 ? fm.map((v) => (typeof v === 'number' ? v : 0)) : [1, 0, 0, 1, 0, 0];
          await pdfRun(doc, await pdfDecode(doc, xo), pdfR(doc, xo.dict.Resources) || res, pdfMul(mtx, g.ctm), out, depth + 1);
        }
        break;
      }
      case 'BI': { // 内嵌图片：跳过二进制数据（ID 之后到 EI）
        let k;
        for (k = pdfTok(L); k && !(k.t === 'kw' && k.v === 'ID'); k = pdfTok(L));
        let p = L.pos + 1;
        for (;;) {
          p = s.indexOf('EI', p);
          if (p < 0) { L.pos = s.length; break; }
          if (pdfSpace(s.charCodeAt(p - 1)) && (p + 2 >= s.length || pdfSpace(s.charCodeAt(p + 2)))) { L.pos = p + 2; break; }
          p += 2;
        }
        break;
      }
      default: break;
    }
    ops = [];
  }
}

/* ---------- 排成行 ---------- */
const PDF_CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/;
// 打印时浏览器加的页眉页脚、页码：不是简历内容
const PDF_CHROME_RE = /^(第\s*\d+\s*页(\s*[,，/／]?\s*共\s*\d+\s*页)?|\d{1,2}\s*[/／]\s*\d{1,2}|-\s*\d{1,2}\s*-|page\s+\d+(\s+of\s+\d+)?|\d{4}[/-]\d{1,2}[/-]\d{1,2}\s+\d{1,2}:\d{2}(:\d{2})?|file:\/\/\S*|about:blank)$/i;

function pdfLines(runs) {
  // 空格字形（Chrome、Word 都会画）也要留着参与拼接：滤掉的话“检索链路 Agent 化”会变成“检索链路Agent化”
  const rs = runs.filter((r) => !r.rot && r.text && r.size > 0.5).sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  rs.forEach((r) => {
    let line = null;
    for (let k = lines.length - 1; k >= 0 && k >= lines.length - 4; k -= 1) {
      const l = lines[k];
      if (Math.abs(l.y - r.y) < Math.min(l.size, r.size) * 0.45) { line = l; break; }
    }
    if (!line) { line = { y: r.y, size: r.size, runs: [] }; lines.push(line); }
    line.runs.push(r);
    line.size = Math.max(line.size, r.size);
  });
  lines.sort((a, b) => b.y - a.y);
  return lines.map((line) => {
    const list = line.runs.sort((a, b) => a.x - b.x);
    // 这一行里“字母挨着字母”的典型间距（中位数，按字宽算）：
    // Word 两端对齐会把英文、数字一个一个排开，字母之间都隔着约 0.2 字宽（“A g e n t”“5 5 . 6 %”）；
    // WPS 每个字形单独一段，字母之间是 0，词与词之间空 0.25 字宽、不画空格。比典型间距大出一截的才是词间空格
    const latin = (t) => t.length === 1 && !/\s/.test(t) && !PDF_CJK.test(t);
    const gaps = [];
    for (let k = 1; k < list.length; k += 1) {
      if (latin(list[k - 1].text) && latin(list[k].text)) gaps.push((list[k].x - list[k - 1].x2) / Math.max(1, list[k].size));
    }
    gaps.sort((a, b) => a - b);
    const track = gaps.length >= 3 ? Math.max(0, gaps[gaps.length >> 1]) : 0;
    let text = '';
    let prev = null;
    list.forEach((r) => {
      // 假粗体：同一段字错开一点点又画了一遍（起点落在上一段的前半截里）；挨着的两个“I”“l”不算
      if (prev && r.text === prev.text && r.x < prev.x + Math.max(0.5, (prev.x2 - prev.x) * 0.5)) return;
      if (prev) {
        const gap = r.x - prev.x2;
        const em = Math.max(1, Math.min(prev.size, r.size));
        const a = text.slice(-1);
        const b = r.text[0];
        const lim = PDF_CJK.test(a) || PDF_CJK.test(b) ? 0.6 : Math.max(0.16, track + 0.12);
        if (gap > em * 2.2) text = `${text.replace(/\s+$/, '')}\t`;
        else if (!/\s/.test(a) && !/\s/.test(b) && gap > em * lim) text += ' ';
      }
      text += prev && /\t$/.test(text) ? r.text.replace(/^\s+/, '') : r.text;
      prev = r;
    });
    const first = list.find((r) => r.text.trim()) || list[0];
    const ink = list.filter((r) => r.text.trim());
    return { text: text.replace(/^[\s\u2000-\u200b\u3000]+|[\s\u2000-\u200b\u3000]+$/g, ''), y: line.y, size: line.size, x: first.x, x2: list[list.length - 1].x2,
      bold: ink.every((r) => r.bold), colored: ink.every((r) => r.colored) };
  }).filter((l) => l.text.trim());
}

/**
 * 要点折行接回去：项目符号是悬挂缩进的（Chrome / Word 的列表），续行起点在“•”右边、和正文对齐，新的一条从“•”的位置开始。
 * 按坐标认续行，比事后靠标点猜可靠——一条要点里某一行恰好以“。”结尾，下一行也不会被当成新的一条。
 * 续行不缩进的排法（WPS 的“1.”编号常这样）不在这里接，交给识别器按标点判断。
 */
function pdfJoin(a, b) {
  return /[A-Za-z0-9,.;:)]$/.test(a) && /^[A-Za-z0-9(]/.test(b) && !PDF_CJK.test(a.slice(-1)) ? `${a} ${b}` : a + b;
}
function pdfReflow(lines) {
  const out = [];
  let chain = null; // 正在接的那条要点：“•”的横坐标和字号
  lines.forEach((l) => {
    const prev = out[out.length - 1];
    const bullet = BULLET_MARK.test(l.text);
    if (!bullet && chain && prev && !/\t/.test(l.text) && l.x > chain.x + 0.5 * l.size && l.x < chain.x + 5 * l.size
      && prev.y - l.y < 1.9 * Math.max(l.size, prev.size) && Math.abs(l.size - chain.size) < 1.2) {
      prev.text = pdfJoin(prev.text, l.text.replace(/^\s+/, ''));
      prev.y = l.y;
      return;
    }
    chain = bullet ? { x: l.x, size: l.size } : null;
    out.push(Object.assign({}, l));
  });
  return out;
}

/**
 * 经历标题下面那行“业务 | 技术栈”副标题：纯看文字和“专业综测 1% · 校一等奖学金”这种说明行分不开，
 * 版面上分得开——副标题整行加粗、带主题色（不是黑色），说明行是黑的、最多部分加粗。
 * 紧跟在经历标题（带时间、或整行加粗）后面、整行加粗又带颜色的行，写成 *副标题*（和本工具导出的 Markdown 同一种写法，识别器认它）；折成两行的先接起来。
 */
function pdfSubtitles(lines) {
  const out = [];
  lines.forEach((l) => {
    const prev = out[out.length - 1];
    const styled = l.bold && l.colored && !BULLET_MARK.test(l.text) && !RANGE_RE.test(l.text) && !sectionTitleOf(l.text);
    if (styled && prev && prev.sub && Math.abs(prev.size - l.size) < 0.6 && prev.y - l.y < 1.9 * l.size) { prev.text = pdfJoin(prev.text, l.text); prev.y = l.y; return; }
    const next = Object.assign({}, l);
    if (styled && prev && !prev.sub && (RANGE_RE.test(prev.text) || (prev.bold && !sectionTitleOf(prev.text)))) next.sub = true;
    out.push(next);
  });
  return out.map((l) => (l.sub ? Object.assign({}, l, { text: `*${l.text.replace(/^\*+|\*+$/g, '')}*` }) : l));
}

/** 文档信息（/Info）：生成工具、标题。字符串可能是 UTF-16BE（带 FE FF 开头）。 */
function pdfText(v) {
  if (!v || v.s === undefined) return '';
  const s = v.s;
  if (s.charCodeAt(0) === 254 && s.charCodeAt(1) === 255) {
    let o = '';
    for (let k = 2; k + 1 < s.length; k += 2) o += String.fromCharCode((s.charCodeAt(k) << 8) | s.charCodeAt(k + 1));
    return o;
  }
  return s;
}
function pdfInfo(doc) {
  const all = [...doc.s.matchAll(/\/Info\s+(\d+)\s+\d+\s+R/g)];
  const info = all.length ? pdfR(doc, { r: +all[all.length - 1][1] }) : null;
  const d = info && typeof info === 'object' && !info.raw ? info : {};
  return { producer: pdfText(d.Producer), creator: pdfText(d.Creator), title: pdfText(d.Title) };
}

// 读不出文字时怎么说：按原因分开说，并给出能照做的办法
const PDF_WHY = {
  encrypted: '这份 PDF 加了密（设置过打开密码或“禁止复制”），读不出文字：用浏览器打开它 → 打印 → 目标选“另存为 PDF”，再导入新存的那份；或打开后全选复制，粘贴到上面',
  msprint: '这份 PDF 是用「Microsoft Print to PDF」打印出来的：它把所有文字都变成了图形——看着一样，但招聘网站和网申系统读不出一个字，HR 也搜不到、复制不了你的电话。如果它是用简历工作台导出的，原来的内容还在「我的简历」里；重新导出时，打印窗口的「目标打印机」要选「另存为 PDF」',
  outlined: '这份 PDF 里的文字被转成了图形（轮廓），读不出文字——招聘系统和 HR 也一样读不出、复制不了：请用原来的 Word / 网页重新导出（打印时选“另存为 PDF”），或把文字粘贴到上面',
  scanned: '这份 PDF 每页是一整张图片（扫描件或截图转的 PDF），里面没有文字可读：请用原来的 Word 导入，或把文字粘贴到上面',
  garbled: '这份 PDF 的字体没带文字对照表，读出来是乱码（复制出来通常也是乱码）：请用原来的 Word / 网页重新导出，或手动粘贴',
  empty: '这份 PDF 里没读到文字：请打开后全选复制，粘贴到上面',
  nopage: '这份 PDF 里没找到页面（文件可能不完整）：请打开后全选复制，粘贴到上面',
};

/**
 * 检查一份 PDF（不抛错，只有“根本不是 PDF”才抛）：返回
 * { kind: 'text' | 'msprint' | 'outlined' | 'scanned' | 'garbled' | 'empty' | 'encrypted' | 'nopage', why, text, pages, lines, photo, doc,
 *   boxes: 每页宽高（pt）, info: { producer, creator, title }, uris: 可点的链接, size: 字节数 }。
 * kind 不是 text 时 why 是给人看的原因和办法。
 * 文字变成图形的判断：一个字都读不出，却画了几百个填充形状（每个字一个）——Microsoft Print to PDF 就是这样。
 */
async function pdfInspect(u8) {
  const doc = await pdfOpen(u8);
  const info = pdfInfo(doc);
  const uris = [...new Set([doc.s, ...(doc.objText || [])].flatMap((t) => [...t.matchAll(/\/URI\s*\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1].replace(/\\(.)/g, '$1'))))];
  const base = { doc, info, uris, size: u8.length, text: '', pages: 0, lines: 0, photo: null, boxes: [] };
  const done = (kind) => Object.assign(base, { kind, why: PDF_WHY[kind] || '' });
  if (doc.encrypted) return done('encrypted');
  const pages = pdfPages(doc);
  base.pages = pages.length;
  if (!pages.length) return done('nopage');
  const all = [];
  let images = 0;
  let fills = 0;
  let glyphs = 0;
  let unmapped = 0;
  for (let pi = 0; pi < pages.length; pi += 1) {
    const pg = pages[pi];
    const out = { runs: [], images: [], fills: 0 };
    const contents = pdfR(doc, pg.node.Contents);
    const parts = (Array.isArray(contents) ? contents : [contents]).map((c) => pdfR(doc, c)).filter((c) => c && c.raw);
    const chunks = [];
    for (const c of parts) { try { chunks.push(await pdfDecode(doc, c)); } catch (e) { /* 这一段坏了（解不开）：跳过，别的照读 */ } }
    const total = chunks.reduce((k, c) => k + c.length + 1, 0);
    const data = new Uint8Array(total);
    let o = 0;
    chunks.forEach((c) => { data.set(c, o); o += c.length; data[o++] = 10; });
    try { await pdfRun(doc, data, pg.res, [1, 0, 0, 1, 0, 0], out, 0); } catch (e) { /* 这一页的内容流坏了：已经读出的文字照用 */ }
    images += out.images.length;
    fills += out.fills;
    const box = Array.isArray(pg.box) && pg.box.length === 4 ? pg.box.map((v) => (typeof pdfR(doc, v) === 'number' ? pdfR(doc, v) : 0)) : [0, 0, 595, 842];
    base.boxes.push([Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1])]);
    const pageH = Math.abs(box[3] - box[1]) || 842;
    const top = Math.max(box[1], box[3]);
    if (pi === 0) {
      // 证件照：第一页上半部分、14–75mm 宽。竖的（高 / 宽 1.1–1.8）直接算；接近方形的（不少模板把照片裁成方的）
      // 要在页面右半边、而且不带透明通道——校徽、公司 Logo 一般是方的、带透明底，多半排在左边
      const midX = (box[0] + box[2]) / 2;
      const cands = out.images.filter((im) => {
        const k = im.h / im.w;
        if (!(im.w >= 40 && im.w <= 215 && k >= 0.9 && k <= 1.8 && im.y + im.h > top - pageH * 0.5)) return false;
        const cs = pdfR(doc, im.obj.dict.ColorSpace);
        if (Array.isArray(cs) && pdfR(doc, cs[0]) === 'Indexed') return false; // 调色板图：图标、示意图
        return k >= 1.1 || (im.x + im.w / 2 > midX && !im.obj.dict.SMask);
      });
      cands.sort((a, b) => (b.x + b.w / 2 > midX) - (a.x + a.w / 2 > midX) || b.w * b.h - a.w * a.h);
      base.photo = cands[0] || null;
    }
    const lines = pdfSubtitles(pdfReflow(pdfLines(out.runs).filter((l) => !PDF_CHROME_RE.test(l.text.trim()))));
    all.push(...lines.map((l) => l.text));
  }
  for (const f of doc.fonts.values()) { glyphs += f.glyphs; unmapped += f.unmapped; }
  base.text = all.join('\n');
  base.lines = all.length;
  const visible = base.text.replace(/\s/g, '');
  if (!visible && fills >= 200) return done(/Microsoft:?\s*Print\s*To\s*PDF/i.test(info.producer) ? 'msprint' : 'outlined');
  if (!visible && images > 0) return done('scanned');
  if (glyphs > 20 && unmapped / glyphs > 0.3) return done('garbled');
  if (!visible) return done('empty');
  return done('text');
}

/** 读 PDF 拿来导入：读不出文字就抛出说明（加密、文字变成图形、扫描件、乱码）。返回 { text, pages, lines, photo, doc }。 */
async function pdfRead(u8) {
  const r = await pdfInspect(u8);
  if (r.kind !== 'text') throw new Error(r.why);
  return { text: r.text, pages: r.pages, lines: r.lines, photo: r.photo, doc: r.doc };
}

/** 取出照片：JPEG 原样返回字节；未压缩成 JPEG 的（RGB / 灰度 / CMYK，8 位）返回像素，由界面画到 canvas 上。读不了返回 null。 */
async function pdfPhoto(doc, im) {
  if (!im || !im.obj) return null;
  const st = im.obj;
  const data = await pdfDecode(doc, st);
  if (st.image === 'DCTDecode' || st.image === 'DCT') return { mime: 'image/jpeg', bytes: data };
  if (st.image) return null; // JPX / JBIG2 等浏览器画不了
  const w = pdfR(doc, st.dict.Width);
  const h = pdfR(doc, st.dict.Height);
  const bpc = pdfR(doc, st.dict.BitsPerComponent) || 8;
  let cs = pdfR(doc, st.dict.ColorSpace);
  if (Array.isArray(cs)) {
    const kind = pdfR(doc, cs[0]);
    if (kind === 'ICCBased') { const icc = pdfR(doc, cs[1]); const nn = icc && icc.dict ? pdfR(doc, icc.dict.N) : 3; cs = nn === 1 ? 'DeviceGray' : nn === 4 ? 'DeviceCMYK' : 'DeviceRGB'; } else if (kind === 'CalRGB') cs = 'DeviceRGB';
    else if (kind === 'CalGray') cs = 'DeviceGray';
    else return null;
  }
  const comps = cs === 'DeviceGray' ? 1 : cs === 'DeviceCMYK' ? 4 : cs === 'DeviceRGB' ? 3 : 0;
  if (!comps || bpc !== 8 || !(w > 0 && h > 0) || data.length < w * h * comps) return null;
  return { width: w, height: h, comps, data };
}
