// Drawing of paper, ink, shapes, text and images. All coordinates are in page units (A4 = 794 x 1123).
const PAGE_W = 794, PAGE_H = 1123;
const TEMPLATES = { blank: 'Blank', lined: 'Lined', narrow: 'Narrow lined', grid: 'Grid', dotted: 'Dotted', cornell: 'Cornell' };
const PAPERS = {
  white: { name: 'White', bg: '#ffffff', line: '#cfdcec', dot: '#b8c4d4', margin: '#f3b4b4', dark: false },
  cream: { name: 'Cream', bg: '#fbf6e9', line: '#dcd3bd', dot: '#c9bfa6', margin: '#eab3a3', dark: false },
  gray: { name: 'Gray', bg: '#eef0f3', line: '#d2d7df', dot: '#b9c0ca', margin: '#e8b4b4', dark: false },
  dark: { name: 'Dark', bg: '#1c2230', line: '#323b4e', dot: '#465068', margin: '#5b3a46', dark: true },
};
const isDarkPaper = p => !p.pdf && PAPERS[p.paper || 'white'] && PAPERS[p.paper || 'white'].dark;

function drawPaperBg(ctx, page, s) {
  const P = PAPERS[page.paper] || PAPERS.white;
  const w = page.w, h = page.h, lw = Math.max(0.6, 1 / s);
  ctx.fillStyle = P.bg; ctx.fillRect(0, 0, w, h);
  ctx.lineWidth = lw; ctx.strokeStyle = P.line;
  const hlines = (gap, top) => { ctx.beginPath(); for (let y = top; y < h - 20; y += gap) { ctx.moveTo(0, y); ctx.lineTo(w, y); } ctx.stroke(); };
  switch (page.tpl) {
    case 'lined':
      hlines(34, 120);
      ctx.strokeStyle = P.margin; ctx.beginPath(); ctx.moveTo(84, 0); ctx.lineTo(84, h); ctx.stroke(); break;
    case 'narrow':
      hlines(26, 100);
      ctx.strokeStyle = P.margin; ctx.beginPath(); ctx.moveTo(70, 0); ctx.lineTo(70, h); ctx.stroke(); break;
    case 'grid': {
      ctx.beginPath(); const g = 26;
      for (let x = g; x < w; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
      for (let y = g; y < h; y += g) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
      ctx.stroke(); break;
    }
    case 'dotted': {
      ctx.fillStyle = P.dot; const g = 26, r = Math.max(1.1, 1.2 / s);
      for (let x = g; x < w; x += g) for (let y = g; y < h; y += g) { ctx.fillRect(x - r / 2, y - r / 2, r, r); }
      break;
    }
    case 'cornell':
      hlines(34, 120);
      ctx.strokeStyle = P.margin; ctx.lineWidth = lw * 1.6; ctx.beginPath();
      ctx.moveTo(0, 96); ctx.lineTo(w, 96);
      ctx.moveTo(220, 96); ctx.lineTo(220, h - 230);
      ctx.moveTo(0, h - 230); ctx.lineTo(w, h - 230); ctx.stroke();
      ctx.fillStyle = P.bg; ctx.fillRect(0, h - 229, w, 228);
      break;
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

function drawStroke(ctx, o, darkPaper) {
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
  if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], o.w * pf(p[2]) / 2, 0, Math.PI * 2); ctx.fill(); return; }
  if (n === 2) { ctx.lineWidth = o.w * pf(p[2]); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[3], p[4]); ctx.stroke(); return; }
  let px = p[0], py = p[1];
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 3], y = p[i * 3 + 1], mx = (x + p[i * 3 + 3]) / 2, my = (y + p[i * 3 + 4]) / 2;
    ctx.lineWidth = o.w * pf(p[i * 3 + 2]);
    ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(x, y, mx, my); ctx.stroke();
    px = mx; py = my;
  }
  ctx.lineWidth = o.w * pf(p[(n - 1) * 3 + 2]);
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(p[(n - 1) * 3], p[(n - 1) * 3 + 1]); ctx.stroke();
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
  _mctx.font = `${o.fs}px ${FONT}`;
  return Math.max(o.fs * 1.3, wrapText(_mctx, o.s, o.w).length * o.fs * 1.3);
}
function drawText(ctx, o) {
  ctx.save(); ctx.fillStyle = o.c; ctx.font = `${o.fs}px ${FONT}`; ctx.textBaseline = 'top';
  wrapText(ctx, o.s, o.w).forEach((ln, i) => ctx.fillText(ln, o.x, o.y + i * o.fs * 1.3 + o.fs * 0.12));
  ctx.restore();
}

function drawImage(ctx, o) {
  const bm = ImgCache.get(o.b);
  if (bm) ctx.drawImage(bm, o.x, o.y, o.w, o.h);
  else { ctx.save(); ctx.fillStyle = 'rgba(148,163,184,.25)'; ctx.fillRect(o.x, o.y, o.w, o.h); ctx.restore(); }
}

function drawObjects(ctx, objs, dark, skip) {
  const sk = o => skip && skip.has(o.id);
  for (const o of objs) if (o.t === 'im' && !sk(o)) drawImage(ctx, o);
  for (const o of objs) if (o.t === 's' && o.tool === 'hl' && !sk(o)) drawStroke(ctx, o, dark);
  for (const o of objs) if (!sk(o)) { if (o.t === 's' && o.tool !== 'hl') drawStroke(ctx, o, dark); else if (o.t === 'sh') drawShape(ctx, o); }
  for (const o of objs) if (o.t === 'tx' && !sk(o)) drawText(ctx, o);
}

// Draw a full page (background + objects) into a canvas at a given scale — for thumbnails & export.
async function renderPageFull(canvas, page, scale) {
  canvas.width = Math.round(page.w * scale); canvas.height = Math.round(page.h * scale);
  const ctx = canvas.getContext('2d');
  if (page.pdf) { try { await drawPdfBg(ctx, page, scale); } catch (e) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); } }
  ctx.save(); ctx.scale(scale, scale);
  if (!page.pdf) drawPaperBg(ctx, page, scale);
  // make sure images are decoded before drawing (export)
  const ims = page.objects.filter(o => o.t === 'im' && !ImgCache.m.has(o.b));
  if (ims.length) {
    await Promise.all(ims.map(async o => { const rec = await DB.get('blobs', o.b); if (rec) ImgCache.m.set(o.b, await createImageBitmap(rec.data)); }));
  }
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
  else if (o.t === 'sh') { c.x1 = X(o.x1); c.y1 = Y(o.y1); c.x2 = X(o.x2); c.y2 = Y(o.y2); c.w = o.w * s; }
  else if (o.t === 'tx') { c.x = X(o.x); c.y = Y(o.y); c.w = o.w * s; c.fs = o.fs * s; c.h = measureText(c); }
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
