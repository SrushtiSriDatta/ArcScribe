// Drawing of paper, ink, shapes, text and images. All coordinates are in page units (A4 = 794 x 1123).
const PAGE_W = 794, PAGE_H = 1123;
const TEMPLATE_GROUPS = [
  ['Basic', [['blank', 'Blank'], ['lined', 'Rule'], ['grid', 'Grid'], ['dotted', 'Dot']]],
  ['Education', [['hex', 'Hexagonal Grid'], ['cornell', 'Cornell A'], ['cornellb', 'Cornell B'], ['legal', 'Legal'], ['engineering', 'Engineering']]],
  ['Music', [['music', 'Music Score'], ['tab', 'Guitar Tablature'], ['guitar', 'Guitar Score']]],
];
const TEMPLATES = { narrow: 'Narrow lined' }; TEMPLATE_GROUPS.forEach(([, l]) => l.forEach(([k, n]) => TEMPLATES[k] = n));
// line colors are worked out from the paper color
const PAPERS = {
  white: { name: 'White', bg: '#ffffff' },
  cream: { name: 'Cream', bg: '#faf6ea' },
  tan: { name: 'Kraft', bg: '#d9c6a3' },
  blue: { name: 'Mist', bg: '#dfe5ef' },
  charcoal: { name: 'Charcoal', bg: '#2f2f31', dark: true },
  black: { name: 'Black', bg: '#000000', dark: true },
  // older papers, still drawn for existing pages
  gray: { name: 'Gray', bg: '#eef0f3', hidden: true },
  dark: { name: 'Dark', bg: '#1c2230', dark: true, hidden: true },
};
const PAGE_SIZES = [['a4', 'A4', 794, 1123], ['letter', 'Letter', 816, 1056], ['a5', 'A5', 559, 794], ['a3', 'A3', 1123, 1587], ['square', 'Square', 900, 900], ['wide', '16:9', 1280, 720]];
const isDarkPaper = p => !p.pdf && !!(PAPERS[p.paper || 'white'] || {}).dark;
const paperInk = P => P.dark ? { line: 'rgba(255,255,255,.17)', bold: 'rgba(255,255,255,.3)', dot: 'rgba(255,255,255,.3)', margin: 'rgba(248,113,113,.45)' }
  : { line: 'rgba(30,64,120,.17)', bold: 'rgba(30,64,120,.32)', dot: 'rgba(30,41,59,.35)', margin: 'rgba(220,38,38,.4)' };

function drawPaperBg(ctx, page, s) {
  const P = PAPERS[page.paper] || PAPERS.white, C = paperInk(P);
  const w = page.w, h = page.h;
  const k = 0.6 + (page.dens || 5) * 0.08;               // density: 1 (tight) … 10 (wide)
  const lw = Math.max(0.5 / s, (page.lw || 5) / 5);       // line width: 1 … 10
  ctx.fillStyle = P.bg; ctx.fillRect(0, 0, w, h);
  if (page.bgImg) { const bm = ImgCache.get(page.bgImg); if (bm) ctx.drawImage(bm, 0, 0, w, h); return; }
  ctx.lineWidth = lw; ctx.strokeStyle = C.line;
  const H = (gap, top, bottom = h, x0 = 0, x1 = w) => { ctx.beginPath(); for (let y = top; y < bottom - 4; y += gap) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); } ctx.stroke(); };
  const V = (x, y0 = 0, y1 = h) => { ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); };
  const gridLines = (g, x0 = 0, y0 = 0, x1 = w, y1 = h) => { ctx.beginPath(); for (let x = x0 + g; x < x1 - 0.5; x += g) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); } for (let y = y0 + g; y < y1 - 0.5; y += g) { ctx.moveTo(x0, y); ctx.lineTo(x1, y); } ctx.stroke(); };
  switch (page.tpl) {
    case 'lined': H(32 * k, 96); break;
    case 'narrow': H(26 * k, 90); ctx.strokeStyle = C.margin; V(70); break;
    case 'grid': gridLines(26 * k); break;
    case 'dotted': {
      ctx.fillStyle = C.dot; const g = 26 * k, r = Math.max(1.2, 1.4 / s) * (page.lw || 5) / 5 + 0.4;
      for (let x = g; x < w; x += g) for (let y = g; y < h; y += g) ctx.fillRect(x - r / 2, y - r / 2, r, r);
      break;
    }
    case 'hex': {
      const r = 22 * k, hw = Math.sqrt(3) * r; ctx.beginPath();
      for (let row = 0, y = 0; y < h + r; row++, y += r * 1.5) for (let x = (row % 2) * hw / 2; x < w + hw; x += hw) {
        for (let i = 0; i <= 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3, px = x + r * Math.cos(a), py = y + r * Math.sin(a); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
      }
      ctx.stroke(); break;
    }
    case 'cornell': { // A: cue column + summary box
      const top = 90, bot = h - 210, col = w * 0.3;
      H(32 * k, top + 32 * k, bot, 0, w);
      ctx.strokeStyle = C.bold; ctx.lineWidth = lw * 1.5; V(col, top, bot);
      ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w, top); ctx.moveTo(0, bot); ctx.lineTo(w, bot); ctx.stroke(); break;
    }
    case 'cornellb': { // B: narrow cue column, full-height lines, summary at the bottom
      const top = 120, bot = h - 160, col = w * 0.24;
      H(32 * k, top + 32 * k, bot, col, w);
      ctx.strokeStyle = C.bold; ctx.lineWidth = lw * 1.5; V(col, top, bot);
      ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w, top); ctx.moveTo(0, bot); ctx.lineTo(w, bot); ctx.stroke(); break;
    }
    case 'legal': H(32 * k, 110); ctx.strokeStyle = C.margin; ctx.lineWidth = lw * 1.2; V(96); V(102); break;
    case 'engineering': {
      const m = 50, g = 13 * k, x1 = m + Math.floor((w - 2 * m) / (g * 5)) * g * 5, y1 = 110 + Math.floor((h - 160) / (g * 5)) * g * 5;
      gridLines(g, m, 110, x1, y1);
      ctx.strokeStyle = C.bold; ctx.beginPath();
      for (let x = m; x <= x1 + 0.5; x += g * 5) { ctx.moveTo(x, 110); ctx.lineTo(x, y1); }
      for (let y = 110; y <= y1 + 0.5; y += g * 5) { ctx.moveTo(m, y); ctx.lineTo(x1, y); }
      ctx.stroke(); ctx.beginPath(); ctx.moveTo(m, 80); ctx.lineTo(x1, 80); ctx.stroke(); break;
    }
    case 'music': case 'tab': case 'guitar': {
      const gap = (page.tpl === 'tab' ? 10 : 9) * k, staff = (page.tpl === 'tab' ? 6 : 5) - 1;
      const groups = page.tpl === 'guitar' ? [[5, 9 * k], [6, 10 * k]] : [[staff + 1, gap]];
      const blockH = groups.reduce((t, [n, g]) => t + (n - 1) * g, 0) + (groups.length - 1) * 24 * k;
      const space = page.tpl === 'guitar' ? 70 * k : 46 * k;
      ctx.beginPath();
      for (let y = 90; y + blockH < h - 60; y += blockH + space) {
        let yy = y;
        groups.forEach(([n, g], gi) => { for (let i = 0; i < n; i++) { ctx.moveTo(56, yy + i * g); ctx.lineTo(w - 56, yy + i * g); } yy += (n - 1) * g + 24 * k; });
        if (page.tpl === 'guitar') { ctx.moveTo(56, y); ctx.lineTo(56, y + blockH); ctx.moveTo(w - 56, y); ctx.lineTo(w - 56, y + blockH); }
      }
      ctx.stroke(); break;
    }
  }
}

// ---------- caches ----------
if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';
const PdfCache = {
  docs: new Map(),
  async get(blobId) {
    if (!this.docs.has(blobId)) {
      this.docs.set(blobId, (async () => {
        const rec = await DB.get('blobs', blobId);
        const buf = await rec.data.arrayBuffer();
        return pdfjsLib.getDocument({ data: buf }).promise;
      })());
    }
    return this.docs.get(blobId);
  },
};
const ImgCache = {
  m: new Map(), loading: new Set(),
  get(b) {
    if (this.m.has(b)) return this.m.get(b);
    if (!this.loading.has(b)) {
      this.loading.add(b);
      DB.get('blobs', b).then(rec => rec ? createImageBitmap(rec.data) : null).then(bm => {
        this.loading.delete(b); if (bm) { this.m.set(b, bm); window.onImageLoaded && onImageLoaded(b); }
      }).catch(() => this.loading.delete(b));
    }
    return null;
  },
};

// Render PDF page background into ctx (already in device pixels, unscaled). Returns promise.
async function drawPdfBg(ctx, page, scale) {
  const doc = await PdfCache.get(page.pdf.b);
  const pg = await doc.getPage(page.pdf.n);
  const vp = pg.getViewport({ scale: scale * (page.w / pg.getViewport({ scale: 1 }).width) });
  ctx.save(); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  await pg.render({ canvasContext: ctx, viewport: vp }).promise;
  ctx.restore();
}

// ---------- ink ----------
const pf = pr => 0.45 + pr * 1.1; // pressure → width factor

const OUTLINES = new WeakMap();
function drawStroke(ctx, o, darkPaper, live) {
  const p = o.p, n = p.length / 3;
  if (!n) return;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (o.tool === 'hl') {
    ctx.save();
    ctx.globalAlpha = darkPaper ? 0.45 : 0.5;
    if (!darkPaper) ctx.globalCompositeOperation = 'multiply';
    ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(p[0], p[1]);
    if (n === 1) ctx.lineTo(p[0] + 0.1, p[1]);
    for (let i = 1; i < n - 1; i++) { const mx = (p[i * 3] + p[i * 3 + 3]) / 2, my = (p[i * 3 + 1] + p[i * 3 + 4]) / 2; ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], mx, my); }
    if (n > 1) ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]);
    ctx.stroke(); ctx.restore();
    return;
  }
  ctx.strokeStyle = o.c; ctx.fillStyle = o.c;
  const br = o.br || 'legacy', k = ctx.getTransform().a || 1;
  if (o.dash) { // dashed / dotted line: constant width
    ctx.save(); ctx.lineWidth = o.w; ctx.lineCap = 'round';
    ctx.setLineDash(o.dash === 'dotted' ? [0.01, o.w * 2.4] : [o.w * 4, o.w * 2.6]);
    pathPts(ctx, p, n); ctx.stroke(); ctx.restore(); return;
  }
  if (br === 'marker' || br === 'water') {
    ctx.save();
    const passes = br === 'water' ? [[2.6, 0.16, 2.2], [1.5, 0.22, 1]] : [[1.7, 0.88, 0]];
    for (const [wf, al, blur] of passes) {
      ctx.globalAlpha = al; ctx.lineWidth = o.w * wf;
      if (blur) { ctx.shadowColor = o.c; ctx.shadowBlur = o.w * blur * k; }
      pathPts(ctx, p, n); ctx.stroke();
    }
    ctx.restore(); return;
  }
  const ps = o.ps == null ? 5 : o.ps;
  if (window.PerfectFreehand && (br === 'natural' || br === 'ball' || br === 'fountain' || br === 'legacy')) {
    // smooth variable-width ink: the stroke is drawn as one filled outline
    let path = live ? null : OUTLINES.get(o);
    if (!path) {
      const pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1], p[i + 2]]);
      const thinning = br === 'ball' ? 0 : br === 'fountain' ? 0.72 : br === 'legacy' ? 0.45 : Math.min(0.85, ps * 0.085);
      const taper = br === 'fountain' ? o.w * 4 : 0;
      const out = PerfectFreehand.getStroke(pts, { size: o.w * (br === 'fountain' ? 1.25 : 1.05), thinning, smoothing: 0.62, streamline: 0.32, simulatePressure: false, last: !live, start: { taper, cap: true }, end: { taper: live ? 0 : taper, cap: true } });
      path = new Path2D();
      if (out.length) {
        path.moveTo(out[0][0], out[0][1]);
        for (let i = 1; i < out.length; i++) { const a = out[i - 1], b = out[i]; path.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
        path.closePath();
      }
      if (!live) OUTLINES.set(o, path);
    }
    ctx.fill(path);
    return;
  }
  const wf = (i, pr) => {
    if (br === 'natural') return Math.max(0.25, 1 + (pr - 0.5) * ps * 0.17);
    if (br === 'ball') return 1;
    if (br === 'fountain') return 0.2 + pr * 1.8;
    if (br === 'pencil') return 0.55 + pr * 0.6;
    if (br === 'calli') { const j = Math.min(i, n - 2), a = Math.atan2(p[j * 3 + 4] - p[j * 3 + 1], p[j * 3 + 3] - p[j * 3]); return 0.18 + 1.5 * Math.abs(Math.sin(a - Math.PI / 4)); }
    return pf(pr);
  };
  if (br === 'pencil') { ctx.save(); ctx.globalAlpha = 0.78; }
  if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], o.w * wf(0, p[2]) / 2, 0, Math.PI * 2); ctx.fill(); }
  else if (n === 2) { ctx.lineWidth = o.w * wf(0, p[2]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[3], p[4]); ctx.stroke(); }
  else {
    let px = p[0], py = p[1];
    for (let i = 1; i < n - 1; i++) {
      const x = p[i * 3], y = p[i * 3 + 1], mx = (x + p[i * 3 + 3]) / 2, my = (y + p[i * 3 + 4]) / 2;
      ctx.lineWidth = o.w * wf(i, p[i * 3 + 2]);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(x, y, mx, my); ctx.stroke();
      px = mx; py = my;
    }
    ctx.lineWidth = o.w * wf(n - 1, p[(n - 1) * 3 + 2]);
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]); ctx.stroke();
  }
  if (br === 'pencil') { // graphite grain
    ctx.globalAlpha = 0.35; ctx.lineWidth = Math.max(0.4, o.w * 0.35);
    ctx.save(); ctx.translate(o.w * 0.18, -o.w * 0.12); pathPts(ctx, p, n); ctx.stroke(); ctx.restore();
    ctx.restore();
  }
}
function pathPts(ctx, p, n) {
  ctx.beginPath(); ctx.moveTo(p[0], p[1]);
  if (n === 1) ctx.lineTo(p[0] + 0.1, p[1]);
  for (let i = 1; i < n - 1; i++) { const mx = (p[i * 3] + p[i * 3 + 3]) / 2, my = (p[i * 3 + 1] + p[i * 3 + 4]) / 2; ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], mx, my); }
  if (n > 1) ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]);
}

function drawShape(ctx, o) {
  ctx.save(); ctx.strokeStyle = o.c; ctx.lineWidth = o.w; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const { x1, y1, x2, y2 } = o; ctx.beginPath();
  switch (o.k) {
    case 'line': ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); break;
    case 'arrow': {
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      const a = Math.atan2(y2 - y1, x2 - x1), L = Math.max(12, o.w * 5);
      ctx.moveTo(x2, y2); ctx.lineTo(x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45));
      ctx.moveTo(x2, y2); ctx.lineTo(x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45)); break;
    }
    case 'rect': ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); break;
    case 'circle': ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2); break;
    case 'triangle': ctx.moveTo((x1 + x2) / 2, Math.min(y1, y2)); ctx.lineTo(Math.max(x1, x2), Math.max(y1, y2)); ctx.lineTo(Math.min(x1, x2), Math.max(y1, y2)); ctx.closePath(); break;
  }
  ctx.stroke(); ctx.restore();
}

const FONT = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';
const FONTS = ['System', 'Inter', 'Caveat', 'Patrick Hand', 'Kalam', 'Indie Flower', 'Architects Daughter', 'Dancing Script', 'Lobster', 'Merriweather', 'Playfair Display', 'Roboto Mono', 'Noto Sans Kannada'];
const famOf = ff => ff && ff !== 'System' ? `'${ff}',${FONT}` : FONT;
const fontOf = (o, bold) => `${bold ? '700 ' : ''}${o.fs}px ${famOf(o.ff)}`;
const _fontWait = new Set();
function ensureFont(f) {
  if (!document.fonts || _fontWait.has(f)) return;
  try { if (document.fonts.check(f)) return; } catch (e) { return; }
  _fontWait.add(f);
  document.fonts.load(f).then(() => window.onFontLoaded && onFontLoaded()).catch(() => {});
}
function wrapText(ctx, s, maxW) {
  const out = [];
  s.split('\n').forEach(par => {
    if (!par) { out.push(''); return; }
    let line = '';
    par.split(/(\s+)/).forEach(word => {
      const t = line + word;
      if (ctx.measureText(t).width > maxW && line.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
      else line = t;
      while (ctx.measureText(line).width > maxW && line.length > 1) { // very long word
        let k = line.length; while (k > 1 && ctx.measureText(line.slice(0, k)).width > maxW) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    });
    out.push(line);
  });
  return out;
}
const _mctx = document.createElement('canvas').getContext('2d');
function measureText(o) {
  _mctx.font = fontOf(o);
  return Math.max(o.fs * 1.3, wrapText(_mctx, o.s, o.w).length * o.fs * 1.3);
}
const STICKY_PAD = 14;
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function drawText(ctx, o) {
  const f = fontOf(o); ensureFont(f);
  if (o.bg) {
    const k = ctx.getTransform().a || 1, h = Math.max(o.mh || 0, measureText(o));
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.2)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 3 * k;
    ctx.fillStyle = o.bg; rrect(ctx, o.x - STICKY_PAD, o.y - STICKY_PAD, o.w + 2 * STICKY_PAD, h + 2 * STICKY_PAD, 6); ctx.fill(); ctx.restore();
  }
  ctx.save(); ctx.fillStyle = o.c; ctx.font = f; ctx.textBaseline = 'top';
  wrapText(ctx, o.s, o.w).forEach((ln, i) => ctx.fillText(ln, o.x, o.y + i * o.fs * 1.3 + o.fs * 0.12));
  ctx.restore();
}

// ---------- tape ----------
function drawTape(ctx, o) {
  const dx = o.x2 - o.x1, dy = o.y2 - o.y1, L = Math.hypot(dx, dy) || 1, h = o.w;
  ctx.save(); ctx.translate(o.x1, o.y1); ctx.rotate(Math.atan2(dy, dx));
  if (o.open) {
    ctx.globalAlpha = 0.2; ctx.fillStyle = o.c; ctx.fillRect(0, -h / 2, L, h); ctx.globalAlpha = 0.9;
    ctx.setLineDash([5, 4]); ctx.strokeStyle = o.c; ctx.lineWidth = 1.2; ctx.strokeRect(0, -h / 2, L, h);
  } else {
    ctx.fillStyle = o.c; ctx.fillRect(0, -h / 2, L, h);
    ctx.beginPath(); ctx.rect(0, -h / 2, L, h); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = h / 6; ctx.beginPath();
    for (let x = -h; x < L + h; x += h * 0.7) { ctx.moveTo(x, -h / 2); ctx.lineTo(x + h, h / 2); }
    ctx.stroke();
  }
  ctx.restore();
}

// ---------- sticker ----------
const EMOJI_FONT = '"Noto Color Emoji","Apple Color Emoji","Segoe UI Emoji",sans-serif';
function drawSticker(ctx, o) { ctx.save(); ctx.font = `${o.sz}px ${EMOJI_FONT}`; ctx.textBaseline = 'top'; ctx.fillText(o.e, o.x, o.y); ctx.restore(); }

// ---------- table ----------
function tableLayout(o) {
  const pad = 8, lh = o.fs * 1.3, cw = o.w / o.cols;
  const rh = o.cells.map((row, ri) => {
    _mctx.font = fontOf(o, o.hd && ri === 0);
    return Math.max(lh + 2 * pad, ...row.map(s => wrapText(_mctx, s || '', cw - 2 * pad).length * lh + 2 * pad));
  });
  return { cw, rh, h: rh.reduce((a, b) => a + b, 0), pad, lh };
}
function cellAt(o, x, y) {
  const L = tableLayout(o); if (x < o.x || x > o.x + o.w || y < o.y || y > o.y + L.h) return null;
  let yy = o.y, r = 0; for (; r < L.rh.length - 1; r++) { if (y < yy + L.rh[r]) break; yy += L.rh[r]; }
  return { r, c: clampN(Math.floor((x - o.x) / L.cw), 0, o.cols - 1), x: o.x + Math.floor((x - o.x) / L.cw) * L.cw, y: yy, w: L.cw, h: L.rh[r] };
}
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
function drawTable(ctx, o) {
  const L = tableLayout(o); ensureFont(fontOf(o));
  ctx.save();
  if (o.hd) { ctx.fillStyle = 'rgba(14,165,233,.14)'; ctx.fillRect(o.x, o.y, o.w, L.rh[0]); }
  ctx.textBaseline = 'top'; ctx.fillStyle = o.c;
  let y = o.y;
  o.cells.forEach((row, ri) => {
    ctx.font = fontOf(o, o.hd && ri === 0);
    row.forEach((s, ci) => wrapText(ctx, s || '', L.cw - 2 * L.pad).forEach((ln, li) => ctx.fillText(ln, o.x + ci * L.cw + L.pad, y + L.pad + li * L.lh + o.fs * 0.12)));
    y += L.rh[ri];
  });
  ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.rect(o.x, o.y, o.w, L.h);
  y = o.y; for (let r = 0; r < L.rh.length - 1; r++) { y += L.rh[r]; ctx.moveTo(o.x, y); ctx.lineTo(o.x + o.w, y); }
  for (let c = 1; c < o.cols; c++) { ctx.moveTo(o.x + c * L.cw, o.y); ctx.lineTo(o.x + c * L.cw, o.y + L.h); }
  ctx.stroke(); ctx.restore();
}

function drawImage(ctx, o) {
  const bm = ImgCache.get(o.b);
  if (bm) ctx.drawImage(bm, o.x, o.y, o.w, o.h);
  else { ctx.save(); ctx.fillStyle = 'rgba(148,163,184,.25)'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.restore(); }
}

function drawObjects(ctx, objs, dark, skip) {
  const ok = o => !(skip && skip.has(o.id));
  for (const o of objs) if (o.t === 'im' && ok(o)) drawImage(ctx, o);
  for (const o of objs) if (o.t === 's' && o.tool === 'hl' && ok(o)) drawStroke(ctx, o, dark);
  for (const o of objs) if (ok(o)) { if (o.t === 's' && o.tool !== 'hl') drawStroke(ctx, o, dark); else if (o.t === 'sh') drawShape(ctx, o); }
  for (const o of objs) if (ok(o)) { if (o.t === 'tb') drawTable(ctx, o); else if (o.t === 'sk') drawSticker(ctx, o); }
  for (const o of objs) if (o.t === 'tx' && o.bg && ok(o)) drawText(ctx, o);
  for (const o of objs) if (o.t === 'tx' && !o.bg && ok(o)) drawText(ctx, o);
  for (const o of objs) if (o.t === 'tp' && ok(o)) drawTape(ctx, o);
}

// Draw a full page (background + objects) into a canvas at a given scale — for thumbnails & export.
async function renderPageFull(canvas, page, scale) {
  canvas.width = Math.round(page.w * scale); canvas.height = Math.round(page.h * scale);
  const ctx = canvas.getContext('2d');
  if (page.pdf) { try { await drawPdfBg(ctx, page, scale); } catch (e) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); } }
  // make sure images are decoded before drawing (export)
  const ims = page.objects.filter(o => o.t === 'im' && !ImgCache.m.has(o.b)).concat(page.bgImg && !ImgCache.m.has(page.bgImg) ? [{ b: page.bgImg }] : []);
  if (ims.length) {
    await Promise.all(ims.map(async o => { const rec = await DB.get('blobs', o.b); if (rec) ImgCache.m.set(o.b, await createImageBitmap(rec.data)); }));
  }
  ctx.save(); ctx.scale(scale, scale);
  if (!page.pdf) drawPaperBg(ctx, page, scale);
  const fonts = new Set(); page.objects.forEach(o => { if (o.t === 'tx' || o.t === 'tb') { fonts.add(fontOf(o)); if (o.hd) fonts.add(fontOf(o, true)); } });
  if (fonts.size && document.fonts) { try { await Promise.all([...fonts].map(f => document.fonts.load(f))); } catch (e) {} }
  drawObjects(ctx, page.objects, isDarkPaper(page));
  ctx.restore();
  return canvas;
}

// ---------- geometry ----------
function bbox(o) {
  if (o.t === 's') {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; const p = o.p;
    for (let i = 0; i < p.length; i += 3) { if (p[i] < a) a = p[i]; if (p[i] > c) c = p[i]; if (p[i + 1] < b) b = p[i + 1]; if (p[i + 1] > d) d = p[i + 1]; }
    const m = o.w * (o.tool === 'hl' ? 0.5 : 0.8);
    return { x: a - m, y: b - m, w: c - a + 2 * m, h: d - b + 2 * m };
  }
  if (o.t === 'tp') { const m = o.w / 2; return { x: Math.min(o.x1, o.x2) - m, y: Math.min(o.y1, o.y2) - m, w: Math.abs(o.x2 - o.x1) + 2 * m, h: Math.abs(o.y2 - o.y1) + 2 * m }; }
  if (o.t === 'sk') return { x: o.x, y: o.y, w: o.sz * 1.2, h: o.sz * 1.2 };
  if (o.t === 'tb') return { x: o.x, y: o.y, w: o.w, h: tableLayout(o).h };
  if (o.t === 'tx' && o.bg) { const h = Math.max(o.mh || 0, o.h || measureText(o)); return { x: o.x - STICKY_PAD, y: o.y - STICKY_PAD, w: o.w + 2 * STICKY_PAD, h: h + 2 * STICKY_PAD }; }
  if (o.t === 'sh') { const m = o.w; return { x: Math.min(o.x1, o.x2) - m, y: Math.min(o.y1, o.y2) - m, w: Math.abs(o.x2 - o.x1) + 2 * m, h: Math.abs(o.y2 - o.y1) + 2 * m }; }
  if (o.t === 'tx') return { x: o.x, y: o.y, w: o.w, h: o.h || measureText(o) };
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}
function unionBox(list) {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  list.forEach(o => { const r = bbox(o); a = Math.min(a, r.x); b = Math.min(b, r.y); c = Math.max(c, r.x + r.w); d = Math.max(d, r.y + r.h); });
  return { x: a, y: b, w: c - a, h: d - b };
}
function distSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
  let t = l ? ((px - x1) * dx + (py - y1) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}
function hitObject(o, x, y, r) {
  if (o.t === 's') {
    const p = o.p, rr = r + o.w / 2;
    if (p.length === 3) return Math.hypot(p[0] - x, p[1] - y) <= rr;
    for (let i = 0; i < p.length - 3; i += 3) if (distSeg(x, y, p[i], p[i + 1], p[i + 3], p[i + 4]) <= rr) return true;
    return false;
  }
  if (o.t === 'tp') return distSeg(x, y, o.x1, o.y1, o.x2, o.y2) <= r + o.w / 2;
  if (o.t === 'sh') {
    const { x1, y1, x2, y2 } = o, rr = r + o.w / 2;
    if (o.k === 'line' || o.k === 'arrow') return distSeg(x, y, x1, y1, x2, y2) <= rr;
    const L = Math.min(x1, x2), R = Math.max(x1, x2), T = Math.min(y1, y2), B = Math.max(y1, y2);
    if (o.k === 'circle') { const cx = (L + R) / 2, cy = (T + B) / 2, a = (R - L) / 2 || 1, b = (B - T) / 2 || 1; const d = Math.hypot((x - cx) / a, (y - cy) / b); return Math.abs(d - 1) * Math.min(a, b) <= rr; }
    return distSeg(x, y, L, T, R, T) <= rr || distSeg(x, y, R, T, R, B) <= rr || distSeg(x, y, R, B, L, B) <= rr || distSeg(x, y, L, B, L, T) <= rr;
  }
  const b = bbox(o); return x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r;
}
function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 2; i < poly.length; j = i, i += 2) {
    const xi = poly[i], yi = poly[i + 1], xj = poly[j], yj = poly[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inLasso(o, poly) {
  if (o.t === 's') {
    let c = 0, n = 0; for (let i = 0; i < o.p.length; i += 3) { n++; if (pointInPoly(o.p[i], o.p[i + 1], poly)) c++; }
    return c / n >= 0.6;
  }
  const b = bbox(o); return pointInPoly(b.x + b.w / 2, b.y + b.h / 2, poly);
}
// returns transformed copy: x' = ox + (x-ox)*s + dx
function transformObj(o, dx, dy, s = 1, ox = 0, oy = 0) {
  const X = x => ox + (x - ox) * s + dx, Y = y => oy + (y - oy) * s + dy;
  const c = Object.assign({}, o);
  if (o.t === 's') { c.p = o.p.slice(); for (let i = 0; i < c.p.length; i += 3) { c.p[i] = X(c.p[i]); c.p[i + 1] = Y(c.p[i + 1]); } c.w = o.w * s; }
  else if (o.t === 'sk') { c.x = X(o.x); c.y = Y(o.y); c.sz = o.sz * s; }
  else if (o.t === 'tb') { c.x = X(o.x); c.y = Y(o.y); c.w = o.w * s; c.fs = o.fs * s; c.cells = o.cells.map(r => r.slice()); }
  else if (o.t === 'sh' || o.t === 'tp') { c.x1 = X(o.x1); c.y1 = Y(o.y1); c.x2 = X(o.x2); c.y2 = Y(o.y2); c.w = o.w * s; }
  else if (o.t === 'tx') { c.x = X(o.x); c.y = Y(o.y); c.w = o.w * s; c.fs = o.fs * s; if (o.mh) c.mh = o.mh * s; c.h = measureText(c); }
  else { c.x = X(o.x); c.y = Y(o.y); c.w = o.w * s; c.h = o.h * s; }
  return c;
}
// Precise eraser: cut the part of strokes within radius
function splitStroke(o, x, y, r) {
  const p = o.p, out = []; let cur = [];
  const rr = r + o.w * 0.3;
  for (let i = 0; i < p.length; i += 3) {
    if (Math.hypot(p[i] - x, p[i + 1] - y) <= rr) { if (cur.length) { out.push(cur); cur = []; } }
    else cur.push(p[i], p[i + 1], p[i + 2]);
  }
  if (cur.length) out.push(cur);
  if (out.length === 1 && out[0].length === p.length) return null; // untouched
  return out.filter(a => a.length >= 6 || o.tool !== 'hl').map(a => Object.assign({}, o, { id: uid(), p: a }));
}

// ---------- shape recognition (hold to draw shape) ----------
function rdp(pts, eps) { // Ramer–Douglas–Peucker on [[x,y],...]
  if (pts.length < 3) return pts;
  let dmax = 0, idx = 0; const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) { const d = distSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]); if (d > dmax) { dmax = d; idx = i; } }
  if (dmax <= eps) return [a, b];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
}
function recognizeShape(o) {
  const p = o.p, pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1]]);
  if (pts.length < 4) return null;
  const b = bbox(Object.assign({}, o, { w: 0 })), diag = Math.hypot(b.w, b.h); if (diag < 12) return null;
  const a = pts[0], z = pts[pts.length - 1], closed = Math.hypot(a[0] - z[0], a[1] - z[1]) < diag * 0.22;
  const base = { id: o.id, t: 'sh', c: o.c, w: o.w };
  if (!closed) {
    const s = rdp(pts, diag * 0.06);
    if (s.length === 2) return Object.assign(base, { k: 'line', x1: a[0], y1: a[1], x2: z[0], y2: z[1] });
    if (s.length === 3) { // arrow-ish: a line with a hook at the end becomes an arrow
      const L1 = Math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]), L2 = Math.hypot(s[2][0] - s[1][0], s[2][1] - s[1][1]);
      if (L2 < L1 * 0.35) return Object.assign(base, { k: 'arrow', x1: s[0][0], y1: s[0][1], x2: s[1][0], y2: s[1][1] });
    }
    return null;
  }
  const s = rdp(pts.concat([pts[0]]), diag * 0.09);
  const corners = s.length - 1;
  const box = { x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h };
  if (corners === 3) return Object.assign(base, { k: 'triangle' }, box);
  if (corners === 4) return Object.assign(base, { k: 'rect' }, box);
  return Object.assign(base, { k: 'circle' }, box);
}
// scribble = lots of back-and-forth in a small area
function isScribble(o) {
  const p = o.p, n = p.length / 3; if (n < 12) return false;
  let len = 0, turns = 0, pdx = 0, pdy = 0;
  for (let i = 3; i < p.length; i += 3) {
    const dx = p[i] - p[i - 3], dy = p[i + 1] - p[i - 2]; len += Math.hypot(dx, dy);
    if ((dx * pdx + dy * pdy) < 0 && Math.hypot(dx, dy) > 0.8) turns++;
    if (Math.hypot(dx, dy) > 0.8) { pdx = dx; pdy = dy; }
  }
  const b = bbox(Object.assign({}, o, { w: 0 }));
  return turns >= 4 && len > 2.6 * Math.hypot(b.w, b.h);
}
function isLoop(o) {
  const p = o.p, n = p.length / 3; if (n < 10) return false;
  const b = bbox(Object.assign({}, o, { w: 0 })), d = Math.hypot(b.w, b.h);
  return d > 40 && Math.hypot(p[0] - p[p.length - 3], p[1] - p[p.length - 2]) < d * 0.2 && !isScribble(o);
}
