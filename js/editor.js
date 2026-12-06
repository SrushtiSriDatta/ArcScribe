// Notebook editor: pages, tools, gestures, sections, selection, undo
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const Editor = {
  nb: null, pages: [], list: [], section: null, zoom: 1, tool: 'pen',
  els: new Map(), undoS: [], redoS: [], sel: null, clip: null, edit: null, hide: null,
  dirtySet: new Set(), cur: 0, observer: null, thumbObs: null, penDown: false, act: null,
  gp: new Map(), gs: null, inertia: null,

  // ---------------- open / close ----------------
  async open(id) {
    const nb = Lib.byId(id); if (!nb) return;
    this.nb = nb;
    this.pages = await DB.pagesOf(id);
    if (!nb.sections || !nb.sections.length) nb.sections = [{ id: uid(), name: 'Section 1', color: SECTION_COLORS[0] }];
    const secIds = new Set(nb.sections.map(s => s.id));
    this.pages.forEach(p => { if (!secIds.has(p.section)) { p.section = nb.sections[0].id; this.dirtySet.add(p); } });
    this.section = secIds.has(nb.lastSection) ? nb.lastSection : nb.sections[0].id;
    this.undoS = []; this.redoS = []; this.sel = null; this.edit = null; this.hide = null;
    $('#library').classList.remove('active'); $('#editor').classList.add('active');
    $('#nbTitle').textContent = nb.name;
    $('#findPanel').classList.add('hidden');
    this.zoom = this.fitZoom();
    this.setTool(Settings.v.lastTool || 'pen');
    this.updateFinger(); this.updateUndoBtns();
    this.renderSections();
    await this.loadSection();
  },

  async close() {
    this.commitText(); this.clearSel();
    await this.flush();
    if (this.observer) this.observer.disconnect();
    this.els.forEach(el => this.releaseEl(el)); this.els.clear();
    $('#pages').innerHTML = ''; $('#thumbs').innerHTML = '';
    $('#editor').classList.remove('active'); $('#library').classList.add('active');
    this.nb = null; Lib.render();
  },

  fitZoom() {
    const w = $('#scroller').clientWidth || innerWidth;
    return clamp((w - 48) / PAGE_W, 0.4, 1.5);
  },

  // ---------------- sections ----------------
  renderSections() {
    const host = $('#sections'); host.innerHTML = '';
    this.nb.sections.forEach(s => {
      const b = document.createElement('button'); b.className = 'sec' + (s.id === this.section ? ' active' : '');
      b.innerHTML = `<span class="cd" style="background:${s.color}"></span>${esc(s.name)}`;
      b.onclick = () => s.id === this.section ? this.sectionMenu(s, b) : this.switchSection(s.id);
      b.oncontextmenu = e => { e.preventDefault(); this.sectionMenu(s, b); };
      host.appendChild(b);
    });
    const add = document.createElement('button'); add.className = 'sec add'; add.title = 'Add section';
    add.innerHTML = icon('plus'); add.onclick = () => this.addSection(); host.appendChild(add);
  },
  async switchSection(id) {
    this.commitText(); this.clearSel(); await this.flush();
    this.section = id; this.nb.lastSection = id; DB.put('items', this.nb);
    this.renderSections(); await this.loadSection();
  },
  async addSection() {
    const n = await UI.prompt('New section', `Section ${this.nb.sections.length + 1}`, 'Create'); if (!n) return;
    const s = { id: uid(), name: n, color: SECTION_COLORS[this.nb.sections.length % SECTION_COLORS.length] };
    this.nb.sections.push(s);
    const p = makePage(this.nb.id, s.id, 1, this.nb.tpl || Settings.v.tpl, this.nb.paper || Settings.v.paper);
    this.pages.push(p); await DB.put('pages', p); await Lib.save(this.nb);
    this.switchSection(s.id);
  },
  async sectionMenu(s, anchor) {
    const i = this.nb.sections.indexOf(s);
    const items = [
      { label: 'Rename section', icon: 'edit', act: 'ren' },
      { label: 'Section color', icon: 'palette', act: 'col' },
    ];
    if (i > 0) items.push({ label: 'Move left', icon: 'back', act: 'l' });
    if (i < this.nb.sections.length - 1) items.push({ label: 'Move right', icon: 'open', act: 'r' });
    items.push({ label: 'Export section as PDF', icon: 'download', act: 'pdf' });
    if (this.nb.sections.length > 1) items.push({ sep: 1 }, { label: 'Delete section', icon: 'trash', act: 'del', danger: true });
    const a = await UI.menu(anchor, items);
    if (a === 'ren') { const n = await UI.prompt('Rename section', s.name); if (n) s.name = n; }
    if (a === 'col') { const c = await UI.pickColor('Section color', s.color, SECTION_COLORS.concat(COVER_COLORS.slice(0, 4))); if (c) s.color = c; }
    if (a === 'l' || a === 'r') { const j = a === 'l' ? i - 1 : i + 1; [this.nb.sections[i], this.nb.sections[j]] = [this.nb.sections[j], this.nb.sections[i]]; }
    if (a === 'pdf') { await this.flush(); IO.exportPdf(this.nb.id, s.id); return; }
    if (a === 'del') {
      if (!await UI.confirm(`Delete section “${s.name}”?`, 'All pages in this section will be deleted permanently.')) return;
      const gone = this.pages.filter(p => p.section === s.id);
      await DB.delMany('pages', gone.map(p => p.id));
      this.pages = this.pages.filter(p => p.section !== s.id);
      this.nb.sections.splice(i, 1);
      await Lib.save(this.nb);
      return this.switchSection(this.nb.sections[Math.max(0, i - 1)].id);
    }
    if (a) { await Lib.save(this.nb); this.renderSections(); }
  },

  // ---------------- pages ----------------
  sortList() {
    this.list = this.pages.filter(p => p.section === this.section).sort((a, b) => a.order - b.order);
    // keep order numbers healthy after many inserts
    for (let i = 1; i < this.list.length; i++) if (this.list[i].order - this.list[i - 1].order < 1e-6) {
      this.list.forEach((p, k) => { p.order = k + 1; this.dirtySet.add(p); }); break;
    }
  },
  async loadSection() {
    this.sortList();
    if (!this.list.length) {
      const p = makePage(this.nb.id, this.section, 1, this.nb.tpl || Settings.v.tpl, this.nb.paper || Settings.v.paper);
      this.pages.push(p); await DB.put('pages', p); this.sortList();
    }
    this.buildPages();
    $('#scroller').scrollTop = 0; $('#scroller').scrollLeft = 0;
    this.cur = 0; this.updatePill();
    this.buildThumbs();
  },
  refreshList(scrollTo) {
    const sc = $('#scroller'), top = sc.scrollTop;
    this.commitText(); this.clearSel();
    this.sortList(); this.buildPages(); sc.scrollTop = top;
    this.buildThumbs();
    if (scrollTo != null) this.scrollToPage(scrollTo);
    this.onScroll();
  },
  buildPages() {
    this.els.forEach(el => this.releaseEl(el)); this.els.clear();
    const host = $('#pages'); host.innerHTML = '';
    if (this.observer) this.observer.disconnect();
    this.observer = new IntersectionObserver(entries => entries.forEach(en => {
      const el = this.els.get(en.target.dataset.id); if (!el) return;
      if (en.isIntersecting) this.renderPage(el); else this.releaseEl(el);
    }), { root: $('#scroller'), rootMargin: '1200px 600px' });
    this.list.forEach((p, i) => {
      const d = document.createElement('div'); d.className = 'page'; d.dataset.id = p.id;
      d.innerHTML = `<span class="pno">${i + 1}</span>`; host.appendChild(d);
      const el = { div: d, page: p, rendered: false, tok: 0, scale: 0 };
      this.els.set(p.id, el); this.sizeEl(el); this.observer.observe(d);
    });
  },
  sizeEl(el) { el.div.style.width = el.page.w * this.zoom + 'px'; el.div.style.height = el.page.h * this.zoom + 'px'; },

  renderPage(el, force) {
    const p = el.page, dpr = window.devicePixelRatio || 1;
    const s = Math.min(this.zoom * dpr, Math.sqrt(16e6 / (p.w * p.h)));
    if (!el.rendered) {
      const pno = el.div.querySelector('.pno');
      ['bg', 'ink', 'live'].forEach(k => { const c = document.createElement('canvas'); el.div.insertBefore(c, pno); el[k] = c; });
      el.rendered = true; el.scale = 0;
    }
    if (el.scale !== s || force) {
      el.scale = s; const W = Math.round(p.w * s), H = Math.round(p.h * s);
      [el.bg, el.ink, el.live].forEach(c => { c.width = W; c.height = H; });
      this.drawBg(el); this.drawInk(el);
    }
  },
  async drawBg(el) {
    const tok = ++el.tok, p = el.page, s = el.scale;
    const ctx = el.bg.getContext('2d');
    if (p.pdf) {
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, el.bg.width, el.bg.height);
      const off = document.createElement('canvas'); off.width = el.bg.width; off.height = el.bg.height;
      try { await drawPdfBg(off.getContext('2d'), p, s); } catch (e) { console.warn(e); return; }
      if (tok === el.tok && el.rendered) ctx.drawImage(off, 0, 0);
      return;
    }
    ctx.setTransform(s, 0, 0, s, 0, 0); drawPaperBg(ctx, p, s); ctx.setTransform(1, 0, 0, 1, 0, 0);
  },
  drawInk(el) {
    if (!el.rendered) return;
    const ctx = el.ink.getContext('2d'); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.ink.width, el.ink.height);
    ctx.setTransform(el.scale, 0, 0, el.scale, 0, 0);
    const skip = new Set(this.hide || []); if (this.edit && this.edit.el === el) skip.add(this.edit.o.id);
    drawObjects(ctx, el.page.objects, isDarkPaper(el.page), skip);
  },
  releaseEl(el) {
    if (!el.rendered) return;
    [el.bg, el.ink, el.live].forEach(c => { c.width = c.height = 0; c.remove(); });
    el.bg = el.ink = el.live = null; el.rendered = false; el.tok++;
  },
  liveCtx(el) {
    const c = el.live.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, el.live.width, el.live.height);
    c.setTransform(el.scale, 0, 0, el.scale, 0, 0); return c;
  },
  curEl() { return this.els.get(this.list[this.cur].id); },

  onScroll() {
    if (this._sr) return;
    this._sr = requestAnimationFrame(() => {
      this._sr = null;
      const sc = $('#scroller'), mid = sc.scrollTop + sc.clientHeight / 2;
      let best = 0;
      for (let i = 0; i < this.list.length; i++) { const d = this.els.get(this.list[i].id).div; if (d.offsetTop <= mid) best = i; else break; }
      if (best !== this.cur) { this.cur = best; this.updatePill(); this.markThumb(); }
    });
  },
  updatePill() { $('#pagePill').textContent = `${this.cur + 1} / ${this.list.length}`; },
  scrollToPage(i) {
    const el = this.els.get(this.list[clamp(i, 0, this.list.length - 1)].id);
    $('#scroller').scrollTop = el.div.offsetTop - 16;
  },

  async addPage(after) {
    const i = after == null ? this.list.length - 1 : after;
    const a = this.list[i], b = this.list[i + 1];
    const order = b ? (a.order + b.order) / 2 : a.order + 1;
    const p = makePage(this.nb.id, this.section, order, a.pdf ? (this.nb.tpl || 'lined') : a.tpl, a.pdf ? (this.nb.paper || 'white') : a.paper);
    this.pages.push(p); await DB.put('pages', p); Lib.touch(this.nb.id);
    this.refreshList(i + 1);
  },
  async duplicatePage(p) {
    const i = this.list.indexOf(p), b = this.list[i + 1];
    const c = JSON.parse(JSON.stringify(p)); c.id = uid(); c.order = b ? (p.order + b.order) / 2 : p.order + 1;
    this.pages.push(c); await DB.put('pages', c); this.refreshList(i + 1); UI.toast('Page duplicated');
  },
  async deletePage(p) {
    if (!await UI.confirm('Delete this page?', 'The page and everything on it will be deleted permanently.')) return;
    const i = this.list.indexOf(p);
    await DB.del('pages', p.id); this.dirtySet.delete(p);
    this.pages = this.pages.filter(x => x !== p);
    this.undoS = this.undoS.filter(u => u.pid !== p.id); this.redoS = this.redoS.filter(u => u.pid !== p.id); this.updateUndoBtns();
    if (this.list.length === 1) { await this.loadSection(); return; }
    this.refreshList(Math.max(0, i - 1));
  },
  async movePage(p, dir) {
    const i = this.list.indexOf(p), j = i + dir; if (j < 0 || j >= this.list.length) return;
    const q = this.list[j]; [p.order, q.order] = [q.order, p.order];
    await DB.putMany('pages', [p, q]); this.refreshList(j);
  },
  async movePageToSection(p, anchor) {
    const others = this.nb.sections.filter(s => s.id !== this.section);
    if (!others.length) return UI.toast('Add another section first');
    const a = await UI.menu(anchor, [{ head: 'Move page to' }, ...others.map(s => ({ label: s.name, act: s.id }))]);
    if (!a) return;
    const last = this.pages.filter(x => x.section === a).reduce((m, x) => Math.max(m, x.order), 0);
    p.section = a; p.order = last + 1; await DB.put('pages', p);
    const i = this.list.indexOf(p);
    if (this.list.length === 1) await this.loadSection(); else this.refreshList(Math.max(0, i - 1));
    UI.toast('Page moved to ' + this.nb.sections.find(s => s.id === a).name);
  },
  async changeTemplate(p) {
    const r = await UI.pickTemplate(p.tpl, p.paper); if (!r) return;
    const targets = r.scope === 'section' ? this.list.filter(x => !x.pdf) : [p];
    targets.forEach(x => { x.tpl = r.tpl; x.paper = r.paper; this.dirtySet.add(x); const el = this.els.get(x.id); if (el && el.rendered) { this.drawBg(el); this.drawInk(el); } });
    if (r.scope === 'section') { this.nb.tpl = r.tpl; this.nb.paper = r.paper; Lib.save(this.nb); }
    this.flush(); this.buildThumbs();
  },
  async pageMenu(p, anchor) {
    const i = this.list.indexOf(p);
    const items = [
      { label: 'Add page after', icon: 'plus', act: 'add' },
      { label: 'Duplicate page', icon: 'dup', act: 'dup' },
    ];
    if (!p.pdf) items.push({ label: 'Template & paper…', icon: 'template', act: 'tpl' });
    if (i > 0) items.push({ label: 'Move up', icon: 'up', act: 'up' });
    if (i < this.list.length - 1) items.push({ label: 'Move down', icon: 'down', act: 'down' });
    if (this.nb.sections.length > 1) items.push({ label: 'Move to section…', icon: 'section', act: 'sec' });
    items.push({ label: 'Save page as image', icon: 'image', act: 'png' }, { label: 'Clear page', icon: 'eraser', act: 'clear' }, { sep: 1 }, { label: 'Delete page', icon: 'trash', act: 'del', danger: true });
    const a = await UI.menu(anchor, items);
    if (a === 'add') this.addPage(i);
    if (a === 'dup') this.duplicatePage(p);
    if (a === 'tpl') this.changeTemplate(p);
    if (a === 'up') this.movePage(p, -1);
    if (a === 'down') this.movePage(p, 1);
    if (a === 'sec') this.movePageToSection(p, anchor);
    if (a === 'png') IO.exportPng(p, `${this.nb.name} - page ${i + 1}`);
    if (a === 'clear' && p.objects.length) { if (await UI.confirm('Clear this page?', 'Everything you wrote on this page will be removed. You can undo this.', 'Clear')) { this.change(p, []); this.redraw(p); } }
    if (a === 'del') this.deletePage(p);
  },

  // ---------------- thumbnails ----------------
  buildThumbs() {
    const host = $('#thumbs'); host.innerHTML = '';
    if (!$('#sidebar').classList.contains('open')) return;
    if (this.thumbObs) this.thumbObs.disconnect();
    this.thumbObs = new IntersectionObserver(en => en.forEach(e => {
      if (e.isIntersecting && !e.target._done) { e.target._done = true; this.drawThumb(e.target); }
    }), { root: host, rootMargin: '400px' });
    this.list.forEach((p, i) => {
      const t = document.createElement('div'); t.className = 'th' + (i === this.cur ? ' cur' : ''); t.dataset.id = p.id;
      t.innerHTML = `<div class="tc" style="aspect-ratio:${p.w}/${p.h}"></div><div class="n">${i + 1}</div><button class="tm">${icon('more')}</button>`;
      t.onclick = e => { if (e.target.closest('.tm')) return; this.scrollToPage(i); };
      $('.tm', t).onclick = e => { e.stopPropagation(); this.pageMenu(p, e.currentTarget); };
      host.appendChild(t); this.thumbObs.observe(t);
    });
  },
  async drawThumb(t) {
    const p = this.pages.find(x => x.id === t.dataset.id); if (!p) return;
    const c = document.createElement('canvas');
    await renderPageFull(c, p, 340 / p.w);
    const tc = $('.tc', t); tc.innerHTML = ''; tc.appendChild(c);
  },
  thumbLater(p) {
    if (!$('#sidebar').classList.contains('open')) return;
    clearTimeout(this._tht); this._tht = setTimeout(() => { const t = $(`.th[data-id="${p.id}"]`); if (t) this.drawThumb(t); }, 900);
  },
  markThumb() {
    $$('.th').forEach((t, i) => t.classList.toggle('cur', i === this.cur));
    const t = $$('.th')[this.cur]; if (t) { const h = $('#thumbs'); if (t.offsetTop < h.scrollTop || t.offsetTop > h.scrollTop + h.clientHeight - 100) h.scrollTop = t.offsetTop - 40; }
  },
  toggleSidebar() { $('#sidebar').classList.toggle('open'); this.buildThumbs(); },

  // ---------------- tools ----------------
  setTool(t) {
    if (t !== 'lasso') this.clearSel();
    this.commitText();
    this.tool = t; Settings.v.lastTool = t; Settings.save();
    $$('#tools [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    this.renderToolOpts();
  },
  renderToolOpts() {
    const h = $('#toolopts'), t = this.tool, S = Settings.v; h.innerHTML = '';
    const swatches = (list, cur, onPick, key) => {
      list.forEach(c => { const b = document.createElement('button'); b.className = 'sw' + (c === cur ? ' active' : ''); b.style.background = c; b.onclick = () => onPick(c); h.appendChild(b); });
      const lab = document.createElement('label'); lab.className = 'sw custom'; lab.title = 'Custom color';
      lab.innerHTML = `<input type="color" value="${cur}" style="opacity:0;width:0;height:0;position:absolute">`;
      $('input', lab).onchange = e => { const c = e.target.value; if (key && !S[key].includes(c)) { S[key][S[key].length - 1] = c; } onPick(c); };
      h.appendChild(lab);
    };
    const slider = (min, max, step, val, onCh, color) => {
      const w = document.createElement('div'); w.className = 'size';
      w.innerHTML = `<span class="sizedot"><i></i></span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}">`;
      const dot = $('i', w), inp = $('input', w);
      const upd = v => { const d = clamp(v * 1.1, 2, 22); dot.style.width = dot.style.height = d + 'px'; if (color) dot.style.background = color; };
      upd(val); inp.oninput = () => { upd(+inp.value); onCh(+inp.value); };
      h.appendChild(w);
    };
    const seg = (opts, cur, onPick) => {
      const s = document.createElement('div'); s.className = 'seg';
      opts.forEach(([v, label, ic]) => { const b = document.createElement('button'); b.className = v === cur ? 'active' : ''; b.title = label; b.innerHTML = ic ? icon(ic) : esc(label); b.onclick = () => onPick(v); s.appendChild(b); });
      h.appendChild(s);
    };
    const save = () => { Settings.save(); this.renderToolOpts(); };
    if (t === 'pen') { swatches(S.penColors, S.pen.c, c => { S.pen.c = c; save(); }, 'penColors'); slider(0.6, 12, 0.2, S.pen.w, v => { S.pen.w = v; Settings.save(); }, S.pen.c); }
    if (t === 'hl') { swatches(S.hlColors, S.hl.c, c => { S.hl.c = c; save(); }, 'hlColors'); slider(6, 44, 1, S.hl.w, v => { S.hl.w = v; Settings.save(); }, S.hl.c); }
    if (t === 'eraser') {
      seg([['stroke', 'Erase whole strokes', 'stroke'], ['precise', 'Erase precisely', 'precise']], S.eraser.mode, v => { S.eraser.mode = v; save(); });
      slider(4, 70, 1, S.eraser.w, v => { S.eraser.w = v; Settings.save(); });
    }
    if (t === 'shape') {
      seg([['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow'], ['rect', 'Rectangle', 'rect'], ['circle', 'Ellipse', 'circle'], ['triangle', 'Triangle', 'triangle']], S.shape.k, v => { S.shape.k = v; save(); });
      swatches(S.penColors, S.shape.c, c => { S.shape.c = c; save(); }, 'penColors');
      slider(0.6, 12, 0.2, S.shape.w, v => { S.shape.w = v; Settings.save(); }, S.shape.c);
    }
    if (t === 'text') {
      swatches(S.penColors, S.text.c, c => { S.text.c = c; save(); if (this.edit) { this.edit.o.c = c; this.edit.ta.style.color = c; } }, 'penColors');
      seg([[14, 'S'], [20, 'M'], [28, 'L'], [40, 'XL']], S.text.fs, v => { S.text.fs = v; save(); });
    }
    if (t === 'lasso') { const s = document.createElement('span'); s.style.cssText = 'color:var(--muted);font-size:13px'; s.textContent = this.clip ? 'Circle items to select · ' : 'Circle items to select, then move, resize, recolor or copy'; h.appendChild(s); if (this.clip) { const b = document.createElement('button'); b.className = 'btn'; b.style.height = '32px'; b.innerHTML = icon('paste') + 'Paste'; b.onclick = () => this.paste(); h.appendChild(b); } }
    this.toolDot();
  },
  toolDot() {
    $$('#tools .dot').forEach(d => d.remove());
    [['pen', Settings.v.pen.c], ['hl', Settings.v.hl.c]].forEach(([t, c]) => { const b = $(`#tools [data-tool="${t}"]`); const d = document.createElement('i'); d.className = 'dot'; d.style.background = c; b.appendChild(d); });
  },
  updateFinger() { $('#fingerBtn').classList.toggle('active', !!Settings.v.finger); },
  toggleFinger() { Settings.v.finger = !Settings.v.finger; Settings.save(); this.updateFinger(); UI.toast(Settings.v.finger ? 'Finger drawing on' : 'Finger drawing off — fingers scroll & zoom, pen writes'); },

  // ---------------- zoom ----------------
  pointAt(fx, fy) {
    const sc = $('#scroller'), y = sc.scrollTop + fy, x = sc.scrollLeft + fx;
    let el = null; for (const p of this.list) { const e = this.els.get(p.id); if (e.div.offsetTop <= y) el = e; else break; }
    el = el || this.els.get(this.list[0].id);
    return { el, x: (x - el.div.offsetLeft) / this.zoom, y: (y - el.div.offsetTop) / this.zoom };
  },
  setZoom(z, fx, fy) {
    z = clamp(z, 0.35, 5); if (Math.abs(z - this.zoom) < 1e-4) return;
    const sc = $('#scroller');
    if (fx == null) { fx = sc.clientWidth / 2; fy = sc.clientHeight / 2; }
    this.commitText();
    const pt = this.pointAt(fx, fy);
    this.zoom = z; this.els.forEach(el => this.sizeEl(el));
    sc.scrollLeft = pt.el.div.offsetLeft + pt.x * z - fx;
    sc.scrollTop = pt.el.div.offsetTop + pt.y * z - fy;
    if (this.sel) this.showSel();
    const zp = $('#zoomPill'); zp.textContent = Math.round(z * 100) + '%'; zp.classList.add('show');
    clearTimeout(this._zt); this._zt = setTimeout(() => { zp.classList.remove('show'); this.els.forEach(el => { if (el.rendered) this.renderPage(el); }); }, 220);
  },

  // ---------------- pointer input ----------------
  bind() {
    const sc = $('#scroller');
    sc.addEventListener('pointerdown', e => this.down(e));
    sc.addEventListener('pointermove', e => this.move(e));
    sc.addEventListener('pointerup', e => this.up(e, false));
    sc.addEventListener('pointercancel', e => this.up(e, true));
    sc.addEventListener('wheel', e => {
      if (e.ctrlKey) { e.preventDefault(); const r = sc.getBoundingClientRect(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); }
    }, { passive: false });
    sc.addEventListener('scroll', () => this.onScroll(), { passive: true });
    sc.addEventListener('contextmenu', e => e.preventDefault());
  },
  pt(e, el) { const r = el.div.getBoundingClientRect(); return { x: (e.clientX - r.left) / this.zoom, y: (e.clientY - r.top) / this.zoom }; },

  down(e) {
    if (e.target.closest('textarea.tedit, .selbox, .selbar')) return;
    const sc = $('#scroller'), touch = e.pointerType === 'touch';
    if (e.pointerType === 'pen') { this.penDown = true; this.stopInertia(); }
    if (touch) {
      if (this.penDown) return; // palm rejection while the pen is on the screen
      if (!Settings.v.finger || this.gp.size || (this.act && this.act.touch)) {
        if (this.act && this.act.touch) { this.gp.set(this.act.pid, { x: this.act.lx, y: this.act.ly }); this.cancelAct(); }
        return this.gestDown(e);
      }
    }
    if (this.act) return;
    if (this.edit) { this.commitText(); if (this.tool === 'text') return; }
    const pg = e.target.closest('.page');
    if (!pg) { this.clearSel(); if (touch) this.gestDown(e); return; }
    e.preventDefault();
    try { sc.setPointerCapture(e.pointerId); } catch (_) {}
    this.startAct(e, this.els.get(pg.dataset.id));
  },
  move(e) {
    if (this.gp.has(e.pointerId)) return this.gestMove(e);
    const a = this.act; if (!a || a.pid !== e.pointerId) return;
    a.lx = e.clientX; a.ly = e.clientY;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    if (a.type === 'ink') evs.forEach(ev => this.addPt(ev, e.pointerType));
    else if (a.type === 'erase') evs.forEach(ev => this.eraseTo(this.pt(ev, a.el)));
    else if (a.type === 'lasso') { const p = this.pt(e, a.el); a.poly.push(p.x, p.y); }
    else if (a.type === 'shape') { const p = this.pt(e, a.el); a.x2 = p.x; a.y2 = p.y; }
    this.live();
  },
  up(e, cancel) {
    if (e.pointerType === 'pen') this.penDown = false;
    if (this.gp.has(e.pointerId)) return this.gestUp(e);
    const a = this.act; if (!a || a.pid !== e.pointerId) return;
    this.act = null;
    if (cancel && a.type === 'ink') { if (a.el.rendered) this.liveCtx(a.el); return; }
    this.finishAct(a, e);
  },

  startAct(e, el) {
    const p = this.pt(e, el), t = this.tool, base = { el, touch: e.pointerType === 'touch', pid: e.pointerId, lx: e.clientX, ly: e.clientY };
    if (!el.rendered) this.renderPage(el);
    if (t === 'pen' || t === 'hl') {
      const o = Settings.v[t];
      this.act = Object.assign(base, { type: 'ink', o: { id: uid(), t: 's', tool: t, c: o.c, w: o.w, p: [] }, lastPr: 0.5 });
      this.addPt(e, e.pointerType);
    } else if (t === 'eraser') {
      this.act = Object.assign(base, { type: 'erase', before: el.page.objects, last: null });
      this.eraseTo(p);
    } else if (t === 'lasso') {
      this.clearSel(); this.act = Object.assign(base, { type: 'lasso', poly: [p.x, p.y] });
    } else if (t === 'shape') {
      this.act = Object.assign(base, { type: 'shape', x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    } else if (t === 'text') {
      this.act = Object.assign(base, { type: 'text', x: p.x, y: p.y });
    }
    this.live();
  },
  cancelAct() { const a = this.act; this.act = null; if (a && a.el.rendered) this.liveCtx(a.el); if (a && a.type === 'erase') { a.el.page.objects = a.before; this.drawInk(a.el); } },

  addPt(ev, type) {
    const a = this.act, p = this.pt(ev, a.el), pts = a.o.p;
    let pr = type === 'pen' ? (ev.pressure || 0.5) : 0.5;
    pr = pts.length ? a.lastPr * 0.55 + pr * 0.45 : pr; a.lastPr = pr;
    const n = pts.length;
    if (n && Math.hypot(pts[n - 3] - p.x, pts[n - 2] - p.y) < 0.6 / Math.max(1, this.zoom)) return;
    pts.push(Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(pr * 100) / 100);
  },

  eraseTo(p) {
    const a = this.act, r = Settings.v.eraser.w / 2;
    const steps = []; if (a.last) { const d = Math.hypot(p.x - a.last.x, p.y - a.last.y), k = Math.ceil(d / (r / 2)); for (let i = 1; i <= k; i++) steps.push({ x: a.last.x + (p.x - a.last.x) * i / k, y: a.last.y + (p.y - a.last.y) * i / k }); } else steps.push(p);
    a.last = p;
    let objs = a.el.page.objects, changed = false;
    steps.forEach(q => {
      if (Settings.v.eraser.mode === 'stroke') {
        const n = objs.filter(o => !((o.t === 's' || o.t === 'sh') && hitObject(o, q.x, q.y, r)));
        if (n.length !== objs.length) { objs = n; changed = true; }
      } else {
        const out = [];
        objs.forEach(o => {
          if (o.t === 's') { const b = bbox(o); if (q.x < b.x - r || q.x > b.x + b.w + r || q.y < b.y - r || q.y > b.y + b.h + r) { out.push(o); return; } const sp = splitStroke(o, q.x, q.y, r); if (sp) { out.push(...sp); changed = true; } else out.push(o); }
          else if (o.t === 'sh' && hitObject(o, q.x, q.y, r)) changed = true;
          else out.push(o);
        });
        objs = out;
      }
    });
    if (changed) { a.el.page.objects = objs; this.drawInk(a.el); }
  },

  live() {
    if (this._lf) return;
    this._lf = requestAnimationFrame(() => {
      this._lf = null; const a = this.act; if (!a || !a.el.rendered) return;
      const ctx = this.liveCtx(a.el);
      if (a.type === 'ink') drawStroke(ctx, a.o, isDarkPaper(a.el.page));
      else if (a.type === 'erase' && a.last) { ctx.lineWidth = 1.2 / this.zoom; ctx.strokeStyle = 'rgba(100,116,139,.9)'; ctx.fillStyle = 'rgba(148,163,184,.15)'; ctx.beginPath(); ctx.arc(a.last.x, a.last.y, Settings.v.eraser.w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (a.type === 'lasso') { ctx.setLineDash([6 / this.zoom, 5 / this.zoom]); ctx.lineWidth = 1.5 / this.zoom; ctx.strokeStyle = '#0ea5e9'; ctx.fillStyle = 'rgba(14,165,233,.07)'; ctx.beginPath(); for (let i = 0; i < a.poly.length; i += 2) i ? ctx.lineTo(a.poly[i], a.poly[i + 1]) : ctx.moveTo(a.poly[i], a.poly[i + 1]); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (a.type === 'shape') { const S = Settings.v.shape; drawShape(ctx, { k: S.k, x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, c: S.c, w: S.w }); }
    });
  },

  finishAct(a) {
    const el = a.el, p = el.page;
    if (el.rendered) this.liveCtx(el);
    if (a.type === 'ink') {
      if (!a.o.p.length) return;
      const before = p.objects; this.change(p, [...before, a.o], before);
      if (a.o.tool === 'hl' || p.objects.some(o => o.t === 'tx')) this.drawInk(el);
      else if (el.rendered) { const ctx = el.ink.getContext('2d'); ctx.setTransform(el.scale, 0, 0, el.scale, 0, 0); drawStroke(ctx, a.o, isDarkPaper(p)); }
    } else if (a.type === 'erase') {
      if (p.objects !== a.before) this.change(p, p.objects, a.before);
    } else if (a.type === 'lasso') {
      if (a.poly.length < 6) return;
      const ids = p.objects.filter(o => inLasso(o, a.poly)).map(o => o.id);
      if (ids.length) this.setSel(el, ids);
    } else if (a.type === 'shape') {
      if (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < 3) return;
      const S = Settings.v.shape;
      this.change(p, [...p.objects, { id: uid(), t: 'sh', k: S.k, x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, c: S.c, w: S.w }]);
      this.drawInk(el);
    } else if (a.type === 'text') {
      const hit = [...p.objects].reverse().find(o => o.t === 'tx' && hitObject(o, a.x, a.y, 4));
      this.editText(el, hit, a.x, a.y);
    }
  },

  // ---------------- finger gestures: scroll / pinch zoom ----------------
  gestDown(e) {
    const sc = $('#scroller'); try { sc.setPointerCapture(e.pointerId); } catch (_) {}
    this.stopInertia();
    this.gp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.gs = this.gestState();
    this.vel = { x: 0, y: 0, t: performance.now() };
  },
  gestState() {
    const pts = [...this.gp.values()];
    if (pts.length >= 2) { const [a, b] = pts; return { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: this.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; }
    return { pinch: false };
  },
  gestMove(e) {
    const sc = $('#scroller'), prev = this.gp.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY }; this.gp.set(e.pointerId, cur);
    if (this.gs.pinch && this.gp.size >= 2) {
      const [a, b] = [...this.gp.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const r = sc.getBoundingClientRect();
      this.setZoom(this.gs.z0 * d / this.gs.d0, mx - r.left, my - r.top);
      sc.scrollLeft -= mx - this.gs.mx; sc.scrollTop -= my - this.gs.my;
      this.gs.mx = mx; this.gs.my = my;
    } else if (!this.gs.pinch) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      sc.scrollLeft -= dx; sc.scrollTop -= dy;
      const now = performance.now(), dt = Math.max(1, now - this.vel.t);
      this.vel = { x: this.vel.x * 0.6 + (dx / dt) * 0.4, y: this.vel.y * 0.6 + (dy / dt) * 0.4, t: now };
    }
  },
  gestUp(e) {
    this.gp.delete(e.pointerId);
    if (this.gp.size === 0) {
      if (!this.gs.pinch && performance.now() - this.vel.t < 80) this.startInertia(this.vel.x * 16, this.vel.y * 16);
      this.gs = null;
    } else { this.gs = { pinch: false, after: true }; this.vel = { x: 0, y: 0, t: performance.now() }; }
  },
  startInertia(vx, vy) {
    const sc = $('#scroller');
    const step = () => {
      vx *= 0.94; vy *= 0.94;
      if (Math.abs(vx) < 0.3 && Math.abs(vy) < 0.3) { this.inertia = null; return; }
      sc.scrollLeft -= vx; sc.scrollTop -= vy; this.inertia = requestAnimationFrame(step);
    };
    this.inertia = requestAnimationFrame(step);
  },
  stopInertia() { if (this.inertia) cancelAnimationFrame(this.inertia); this.inertia = null; },

  // ---------------- history ----------------
  change(p, objs, before) {
    const b = before || p.objects; p.objects = objs;
    this.undoS.push({ pid: p.id, b, a: objs }); if (this.undoS.length > 300) this.undoS.shift();
    this.redoS = []; this.dirty(p); this.updateUndoBtns();
  },
  undo() { this.commitText(); const u = this.undoS.pop(); if (!u) return; this.redoS.push(u); this.applyHist(u.pid, u.b); },
  redo() { this.commitText(); const u = this.redoS.pop(); if (!u) return; this.undoS.push(u); this.applyHist(u.pid, u.a); },
  async applyHist(pid, objs) {
    this.clearSel();
    const p = this.pages.find(x => x.id === pid); if (!p) return this.updateUndoBtns();
    p.objects = objs; this.dirty(p); this.updateUndoBtns();
    if (p.section !== this.section) { await this.switchSection(p.section); }
    const i = this.list.indexOf(p); const el = this.els.get(pid);
    if (el) { if (el.rendered) this.drawInk(el); const sc = $('#scroller'); if (el.div.offsetTop > sc.scrollTop + sc.clientHeight || el.div.offsetTop + el.div.offsetHeight < sc.scrollTop) this.scrollToPage(i); }
  },
  updateUndoBtns() { $('#undoBtn').disabled = !this.undoS.length; $('#redoBtn').disabled = !this.redoS.length; },
  redraw(p) { const el = this.els.get(p.id); if (el && el.rendered) this.drawInk(el); },
  dirty(p) {
    p.updated = Date.now(); this.dirtySet.add(p);
    clearTimeout(this._st); this._st = setTimeout(() => this.flush(), 600);
    this.thumbLater(p);
  },
  async flush() {
    clearTimeout(this._st);
    const l = [...this.dirtySet]; this.dirtySet.clear();
    if (l.length) { await DB.putMany('pages', l); if (this.nb) await Lib.touch(this.nb.id); }
  },

  // ---------------- lasso selection ----------------
  setSel(el, ids) { this.sel = { el, ids: new Set(ids) }; this.showSel(); },
  selObjs() { return this.sel ? this.sel.el.page.objects.filter(o => this.sel.ids.has(o.id)) : []; },
  clearSel() { $$('.selbox,.selbar').forEach(x => x.remove()); this.sel = null; this.hide = null; },
  showSel() {
    $$('.selbox,.selbar').forEach(x => x.remove());
    const objs = this.selObjs(); if (!objs.length) { this.sel = null; return; }
    const el = this.sel.el, z = this.zoom, b = unionBox(objs);
    const box = document.createElement('div'); box.className = 'selbox';
    Object.assign(box.style, { left: b.x * z - 4 + 'px', top: b.y * z - 4 + 'px', width: b.w * z + 8 + 'px', height: b.h * z + 8 + 'px' });
    box.innerHTML = '<div class="hnd"></div>';
    const bar = document.createElement('div'); bar.className = 'selbar';
    bar.innerHTML = [['del', 'trash', 'Delete'], ['cut', 'cut', 'Cut'], ['copy', 'copy', 'Copy'], ['dup', 'dup', 'Duplicate'], ['color', 'palette', 'Color']].map(([a, i, l]) => `<button data-a="${a}">${icon(i)}${l}</button>`).join('');
    bar.style.left = Math.max(0, b.x * z) + 'px';
    if (b.y * z < 60) { bar.style.top = (b.y + b.h) * z + 16 + 'px'; bar.style.transform = 'none'; bar.style.marginTop = '0'; }
    else bar.style.top = b.y * z - 4 + 'px';
    el.div.appendChild(box); el.div.appendChild(bar);
    $$('button', bar).forEach(btn => btn.onclick = e => { e.stopPropagation(); this.selAction(btn.dataset.a, btn); });
    bar.onpointerdown = e => e.stopPropagation();
    this.bindSelDrag(box, b);
  },
  bindSelDrag(box, b) {
    let st = null;
    box.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      if (e.pointerType === 'pen') this.penDown = true;
      box.setPointerCapture(e.pointerId);
      const el = this.sel.el; if (!el.rendered) this.renderPage(el);
      st = { x: e.clientX, y: e.clientY, scale: !!e.target.closest('.hnd'), el, objs: this.selObjs(), dx: 0, dy: 0, s: 1 };
      this.hide = [...this.sel.ids]; this.drawInk(el);
    });
    box.addEventListener('pointermove', e => {
      if (!st) return;
      const dx = (e.clientX - st.x) / this.zoom, dy = (e.clientY - st.y) / this.zoom;
      if (st.scale) { st.s = Math.max(0.1, ((b.w + dx) / b.w + (b.h + dy) / b.h) / 2); } else { st.dx = dx; st.dy = dy; }
      const ctx = this.liveCtx(st.el);
      drawObjects(ctx, st.objs.map(o => transformObj(o, st.dx, st.dy, st.s, b.x, b.y)), isDarkPaper(st.el.page));
      box.style.transform = st.scale ? '' : `translate(${dx * this.zoom}px,${dy * this.zoom}px)`;
      if (st.scale) { box.style.width = b.w * st.s * this.zoom + 8 + 'px'; box.style.height = b.h * st.s * this.zoom + 8 + 'px'; }
      const bar = $('.selbar'); if (bar) bar.style.visibility = 'hidden';
    });
    const end = e => {
      if (e.pointerType === 'pen') this.penDown = false;
      if (!st) return; const s = st; st = null;
      this.hide = null; this.liveCtx(s.el);
      if (s.dx || s.dy || s.s !== 1) {
        const p = s.el.page, ids = this.sel.ids;
        this.change(p, p.objects.map(o => ids.has(o.id) ? transformObj(o, s.dx, s.dy, s.s, b.x, b.y) : o));
      }
      this.drawInk(s.el); this.showSel();
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  },
  async selAction(a, btn) {
    const el = this.sel.el, p = el.page, ids = this.sel.ids, objs = this.selObjs();
    if (a === 'copy' || a === 'cut') { this.clip = JSON.parse(JSON.stringify(objs)); UI.toast(a === 'cut' ? 'Cut — use Paste in the lasso tool or ⋯ menu' : 'Copied'); }
    if (a === 'del' || a === 'cut') { this.change(p, p.objects.filter(o => !ids.has(o.id))); this.clearSel(); this.drawInk(el); this.renderToolOpts(); return; }
    if (a === 'dup') {
      const cp = objs.map(o => Object.assign(transformObj(o, 24, 24), { id: uid() }));
      this.change(p, [...p.objects, ...cp]); this.drawInk(el); this.setSel(el, cp.map(o => o.id));
    }
    if (a === 'color') {
      const c = await UI.pickColor('Change color', objs[0].c, Settings.v.penColors.concat(Settings.v.hlColors));
      if (c) { this.change(p, p.objects.map(o => ids.has(o.id) && o.t !== 'im' ? Object.assign({}, o, { c }) : o)); this.drawInk(el); this.showSel(); }
    }
    this.renderToolOpts();
  },
  paste() {
    if (!this.clip) return UI.toast('Nothing to paste');
    const el = this.curEl(); if (!el.rendered) this.renderPage(el);
    const cp = this.clip.map(o => Object.assign(transformObj(o, 20, 20), { id: uid() }));
    this.clip = JSON.parse(JSON.stringify(cp));
    this.change(el.page, [...el.page.objects, ...cp]); this.drawInk(el);
    if (this.tool !== 'lasso') this.setTool('lasso');
    this.setSel(el, cp.map(o => o.id));
  },

  // ---------------- text boxes ----------------
  editText(el, obj, x, y) {
    const p = el.page, T = Settings.v.text, z = this.zoom;
    const o = obj ? Object.assign({}, obj) : { id: uid(), t: 'tx', x, y: y - T.fs * 0.6, w: Math.max(120, Math.min(440, p.w - x - 24)), s: '', c: T.c, fs: T.fs };
    const ta = document.createElement('textarea'); ta.className = 'tedit'; ta.value = o.s; ta.spellcheck = true;
    Object.assign(ta.style, { left: o.x * z + 'px', top: o.y * z + 'px', width: o.w * z + 'px', fontSize: o.fs * z + 'px', color: o.c, minHeight: o.fs * 1.3 * z + 'px', paddingTop: o.fs * 0.12 * z + 'px' });
    el.div.appendChild(ta);
    this.edit = { el, o, isNew: !obj, ta };
    this.drawInk(el);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.oninput = grow; ta.onblur = () => this.commitText();
    ta.onkeydown = e => { if (e.key === 'Escape') ta.blur(); e.stopPropagation(); };
    setTimeout(() => { ta.focus(); grow(); }, 0);
  },
  commitText() {
    const ed = this.edit; if (!ed) return; this.edit = null;
    const { el, o, ta, isNew } = ed, p = el.page, s = ta.value.replace(/\s+$/, '');
    ta.remove();
    if (!s) { if (!isNew) this.change(p, p.objects.filter(x => x.id !== o.id)); }
    else { const n = Object.assign({}, o, { s }); n.h = measureText(n); if (isNew) this.change(p, [...p.objects, n]); else if (s !== o.s || n.c !== o.c) this.change(p, p.objects.map(x => x.id === o.id ? n : x)); }
    this.drawInk(el);
  },

  // ---------------- images ----------------
  async insertImage(file) {
    let blob = file, bm = await createImageBitmap(file);
    const MAX = 2200;
    if (Math.max(bm.width, bm.height) > MAX) {
      const k = MAX / Math.max(bm.width, bm.height), c = document.createElement('canvas');
      c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); bm = await createImageBitmap(blob);
    }
    const id = uid(); await DB.put('blobs', { id, data: blob, type: blob.type }); ImgCache.m.set(id, bm);
    const el = this.curEl(), p = el.page; if (!el.rendered) this.renderPage(el);
    const w = Math.min(p.w * 0.6, bm.width), h = w * bm.height / bm.width;
    const sc = $('#scroller'), cy = (sc.scrollTop + sc.clientHeight / 2 - el.div.offsetTop) / this.zoom;
    const o = { id: uid(), t: 'im', x: (p.w - w) / 2, y: clamp(cy - h / 2, 20, Math.max(20, p.h - h - 20)), w, h, b: id };
    this.change(p, [...p.objects, o]); this.drawInk(el);
    this.setTool('lasso'); this.setSel(el, [o.id]);
    UI.toast('Drag to move · corner to resize');
  },

  // ---------------- find ----------------
  find(q) {
    const host = $('#findResults'); q = q.trim().toLowerCase(); host.innerHTML = '';
    if (!q) return;
    const res = [];
    this.nb.sections.forEach(s => {
      const pages = this.pages.filter(p => p.section === s.id).sort((a, b) => a.order - b.order);
      pages.forEach((p, i) => p.objects.forEach(o => { if (o.t === 'tx' && o.s.toLowerCase().includes(q)) res.push({ s, i, p, o }); }));
    });
    if (!res.length) { host.innerHTML = '<div class="none">No typed text matches. (Handwriting is not searchable.)</div>'; return; }
    res.slice(0, 200).forEach(r => {
      const b = document.createElement('button');
      const k = r.o.s.toLowerCase().indexOf(q), snip = r.o.s.slice(Math.max(0, k - 20), k + q.length + 30);
      b.innerHTML = `${esc(snip)}<small>${esc(r.s.name)} · page ${r.i + 1}</small>`;
      b.onclick = async () => {
        if (r.s.id !== this.section) await this.switchSection(r.s.id);
        const el = this.els.get(r.p.id); $('#scroller').scrollTop = el.div.offsetTop + r.o.y * this.zoom - 120;
        if (this.tool !== 'lasso') this.setTool('lasso');
        this.renderPage(el); this.setSel(el, [r.o.id]);
      };
      host.appendChild(b);
    });
  },

  // ---------------- menus ----------------
  async moreMenu(anchor) {
    const p = this.list[this.cur];
    const items = [
      { label: 'Add page after this one', icon: 'plus', act: 'add' },
    ];
    if (!p.pdf) items.push({ label: 'Page template & paper…', icon: 'template', act: 'tpl' });
    items.push({ label: 'Insert PDF pages…', icon: 'pdf', act: 'ipdf' });
    if (this.clip) items.push({ label: 'Paste', icon: 'paste', act: 'paste' });
    items.push({ sep: 1 },
      { label: 'Fit page width', icon: 'move', act: 'fit' },
      { label: 'Zoom 100%', icon: 'search', act: 'z100' },
      { sep: 1 },
      { label: 'Export notebook as PDF', icon: 'download', act: 'pdf' },
      { label: 'Export this section as PDF', icon: 'download', act: 'spdf' },
      { label: 'Save this page as image', icon: 'image', act: 'png' },
      { sep: 1 },
      { label: 'Page options…', icon: 'more', act: 'page' });
    const a = await UI.menu(anchor, items);
    if (a === 'add') this.addPage(this.cur);
    if (a === 'tpl') this.changeTemplate(p);
    if (a === 'ipdf') $('#pdfAppendInput').click();
    if (a === 'paste') this.paste();
    if (a === 'fit') this.setZoom(this.fitZoom());
    if (a === 'z100') this.setZoom(1);
    if (a === 'pdf') { await this.flush(); IO.exportPdf(this.nb.id); }
    if (a === 'spdf') { await this.flush(); IO.exportPdf(this.nb.id, this.section); }
    if (a === 'png') IO.exportPng(p, `${this.nb.name} - page ${this.cur + 1}`);
    if (a === 'page') this.pageMenu(p, anchor);
  },

  async appendPdf(file) {
    const pages = await IO.pdfToPages(file, this.nb.id, this.section, this.list[this.list.length - 1].order);
    if (!pages) return;
    this.pages.push(...pages); this.refreshList(this.list.length);
    UI.toast(`Added ${pages.length} PDF page${pages.length === 1 ? '' : 's'}`);
  },

  keys(e) {
    if (!$('#editor').classList.contains('active') || e.target.matches('input,textarea')) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); }
    else if (mod && k === 'y') { e.preventDefault(); this.redo(); }
    else if (mod && k === 'c' && this.sel) this.selAction('copy');
    else if (mod && k === 'x' && this.sel) this.selAction('cut');
    else if (mod && k === 'v') this.paste();
    else if ((k === 'delete' || k === 'backspace') && this.sel) this.selAction('del');
    else if (k === 'escape') this.clearSel();
    else if (!mod) { const m = { p: 'pen', h: 'hl', e: 'eraser', l: 'lasso', s: 'shape', t: 'text' }[k]; if (m) this.setTool(m); }
  },
};

window.onImageLoaded = b => Editor.els.forEach(el => { if (el.rendered && el.page.objects.some(o => o.t === 'im' && o.b === b)) Editor.drawInk(el); });
