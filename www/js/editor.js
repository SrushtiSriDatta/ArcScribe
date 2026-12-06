// Notebook editor: pages, tools, gestures, sections, selection, undo
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TOOL_DEFS = {
  pen: ['pen', 'Pen', 'mode'], hl: ['highlighter', 'Highlighter', 'mode'], eraser: ['eraser', 'Eraser', 'mode'],
  lasso: ['lasso', 'Lasso select', 'mode'], shape: ['shape', 'Shapes', 'mode'], text: ['text', 'Text box', 'mode'],
  sticky: ['sticky', 'Sticky note', 'mode'], tape: ['tape', 'Tape (hide answers)', 'mode'], table: ['table', 'Table', 'mode'],
  image: ['image', 'Insert image', 'action'], sticker: ['sticker', 'Stickers', 'action'], laser: ['laser', 'Laser pointer', 'mode'],
  ruler: ['ruler', 'Ruler', 'toggle'], zoombox: ['zoombox', 'Zoom box', 'toggle'],
};
const TOOL_ORDER = Object.keys(TOOL_DEFS);
const BRUSHES = [['ball', 'Ballpoint'], ['fountain', 'Fountain pen'], ['pencil', 'Pencil'], ['marker', 'Marker'], ['calli', 'Calligraphy'], ['water', 'Watercolor']];
const STICKY_COLORS = ['#fef08a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#fed7aa', '#e9d5ff'];
const TAPE_COLORS = ['#94a3b8', '#f59e0b', '#3b82f6', '#ec4899', '#22c55e', '#1f2937'];
const STICKERS = '⭐ ✅ ❌ ❗ ❓ 💡 📌 📎 📝 📚 📖 ✏️ 📅 ⏰ 🔥 💯 🎯 🏆 👍 👎 👏 🙌 💪 🤝 😀 😂 😍 🤔 😎 😴 😭 😡 ❤️ 💙 💚 💛 💜 🧡 ✨ 🌟 🌈 ☀️ 🌙 ⚡ ❄️ 🌸 🌻 🍀 🍎 ☕ 🎉 🎈 🎵 📷 💻 📱 🔬 🧪 🧠 ⚙️ 🔑 🚀 ✈️ 🏠 ⚠️ ➡️ ⬅️ ⬆️ ⬇️ 🔴 🟢 🔵 🟡'.split(' ');
const ZB_SCALE = 2.6;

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
    const edEl = $('#editor'); edEl.classList.remove('anim-in'); void edEl.offsetWidth; edEl.classList.add('anim-in');
    $('#findPanel').classList.add('hidden');
    this.horiz = nb.layout === 'h'; this.reading = false;
    const ed = $('#editor'); ed.classList.toggle('layout-h', this.horiz); ed.classList.remove('reading', 'collapsed'); $('#expandBtn').classList.add('hidden');
    this.list = this.pages.filter(p => p.section === this.section);
    this.zoom = nb.zoom || this.fitZoom();
    this.renderToolbar();
    this.setTool(TOOL_DEFS[Settings.v.lastTool] && TOOL_DEFS[Settings.v.lastTool][2] === 'mode' ? Settings.v.lastTool : 'pen');
    this.updateFinger(); this.updateUndoBtns();
    this.renderSections();
    await this.loadSection();
    this.matchInkToPaper();
  },
  // white ink on dark paper, dark ink on light paper
  matchInkToPaper() {
    const p = this.list[0]; if (!p || p.pdf) return;
    const lum = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16 & 255) * 0.299 + (n >> 8 & 255) * 0.587 + (n & 255) * 0.114) / 255; };
    const pen = Settings.v.pen, c = pen.c && pen.c[0] === '#' && pen.c.length === 7 ? pen.c : '#111827';
    if (isDarkPaper(p) && lum(c) < 0.25) pen.c = '#ffffff';
    else if (!isDarkPaper(p) && lum(c) > 0.9) pen.c = '#111827';
    else return;
    Settings.save(); this.renderToolOpts();
  },

  async close() {
    this.commitText(); this.clearSel();
    if (this.zb) this.toggleZoombox(false);
    if (this.ruler && this.ruler.on) this.toggleRuler(false);
    this.hideLassoHint(); this.toggleSidebar(false);
    this.nb.zoom = this.zoom; DB.put('items', this.nb);
    await this.flush();
    if (this.observer) this.observer.disconnect();
    this.els.forEach(el => this.releaseEl(el)); this.els.clear();
    $('#pages').innerHTML = ''; $('#thumbs').innerHTML = '';
    $('#editor').classList.remove('active'); $('#library').classList.add('active');
    const lb = $('#library'); lb.classList.remove('anim-back'); void lb.offsetWidth; lb.classList.add('anim-back');
    this.nb = null; Lib.render();
  },

  fitZoom() {
    const sc = $('#scroller'), w = sc.clientWidth || innerWidth, h = sc.clientHeight || innerHeight;
    const p0 = this.list && this.list[0], pw = p0 ? p0.w : PAGE_W, ph = p0 ? p0.h : PAGE_H;
    if (this.horiz) return clamp((h - 170) / ph, 0.3, 2);
    if (h > w) return clamp(w * 0.74 / pw, 0.35, 2);            // upright tablet: page about 3/4 of the width
    return clamp(Math.min((h - 30) / ph, (w - 40) / pw), 0.35, 2); // sideways: the whole page height fits
  },
  // ---------------- sections ----------------
  renderSections() {
    const host = $('#sections'); host.innerHTML = '';
    this.nb.sections.forEach(s => {
      const b = document.createElement('button'); b.className = 'sec' + (s.id === this.section ? ' active' : '');
      const n = this.pages.filter(p => p.section === s.id).length;
      b.innerHTML = `<span class="cd" style="background:${s.color}"></span><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</span><small style="color:var(--muted);font-weight:500">${n}</small>`;
      b.onclick = () => s.id === this.section ? this.sectionMenu(s, b) : this.switchSection(s.id);
      b.oncontextmenu = e => { e.preventDefault(); this.sectionMenu(s, b); };
      host.appendChild(b);
    });
    const add = document.createElement('button'); add.className = 'sec add';
    add.innerHTML = `${icon('plus')}<span>Add section</span>`; add.onclick = () => this.addSection(); host.appendChild(add);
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
    const p = styledPage(this.nb.id, s.id, 1, this.nb.style || defaultStyle());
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
      const p = styledPage(this.nb.id, this.section, 1, this.nb.style || defaultStyle());
      this.pages.push(p); await DB.put('pages', p); this.sortList();
    }
    this.buildPages();
    $('#scroller').scrollTop = 0; $('#scroller').scrollLeft = 0;
    this.cur = 0; this.vis = null; this.updatePill(); this.renderSections();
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
    const fab = document.createElement('button'); fab.className = 'addpage-fab'; fab.title = 'Add page'; fab.innerHTML = icon('plus');
    fab.onclick = () => this.addPage(); host.appendChild(fab);
  },
  sizeEl(el) { el.div.style.width = el.page.w * this.zoom + 'px'; el.div.style.height = el.page.h * this.zoom + 'px'; },

  renderPage(el, force) {
    const p = el.page, dpr = window.devicePixelRatio || 1;
    const s = Math.min(this.zoom * dpr, Math.sqrt(16e6 / (p.w * p.h)));
    if (!el.rendered) {
      const pno = el.div.querySelector('.pno');
      ['bg', 'ink', 'live'].forEach(k => { const c = document.createElement('canvas'); if (k === 'live') { try { c.getContext('2d', { desynchronized: true }); } catch (e) {} } el.div.insertBefore(c, pno); el[k] = c; });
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
    const skip = new Set(this.hide || []); if (this.edit && this.edit.el === el && this.edit.kind !== 'cell') skip.add(this.edit.o.id);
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
      this._sr = null; if (!this.nb) return;
      const sc = $('#scroller'), H = this.horiz;
      const a = H ? sc.scrollLeft : sc.scrollTop, len = H ? sc.clientWidth : sc.clientHeight, mid = a + len / 2;
      let best = 0, first = -1, last = -1;
      for (let i = 0; i < this.list.length; i++) {
        const e = this.els.get(this.list[i].id); if (!e) continue; const d = e.div;
        const s0 = H ? d.offsetLeft : d.offsetTop, s1 = s0 + (H ? d.offsetWidth : d.offsetHeight);
        if (s0 <= mid) best = i;
        if (s1 > a + 60 && s0 < a + len - 60) { if (first < 0) first = i; last = i; }
      }
      this.vis = [first < 0 ? best : first, last < 0 ? best : last];
      if (best !== this.cur) { this.cur = best; this.markThumb(); if (this.zb && !this.act) this.zbFollow(); }
      this.updatePill();
    });
  },
  updatePill() {
    const [a, b] = this.vis || [this.cur, this.cur];
    $('#piCur').textContent = a === b ? `${a + 1}` : `${a + 1}-${b + 1}`; $('#piTot').textContent = this.list.length;
    $('#zoomPill').textContent = Math.round(this.zoom * 100) + '%';
    $('#prevPage').disabled = this.cur <= 0; $('#nextPage').disabled = this.cur >= this.list.length - 1;
  },
  scrollToPage(i, smooth) {
    i = clamp(i, 0, this.list.length - 1);
    const el = this.els.get(this.list[i].id), sc = $('#scroller');
    const opt = this.horiz ? { left: el.div.offsetLeft - Math.max(20, (sc.clientWidth - el.div.offsetWidth) / 2) } : { top: el.div.offsetTop - 140 };
    if (smooth) sc.scrollTo(Object.assign({ behavior: 'smooth' }, opt)); else { if (this.horiz) sc.scrollLeft = opt.left; else sc.scrollTop = opt.top; }
    this.cur = i; this.onScroll();
  },
  async addPage(after) {
    const i = after == null ? this.list.length - 1 : after;
    const a = this.list[i], b = this.list[i + 1];
    const order = b ? (a.order + b.order) / 2 : a.order + 1;
    const p = styledPage(this.nb.id, this.section, order, a.pdf ? (this.nb.style || defaultStyle()) : styleOf(a));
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
    if (p.pdf) return UI.toast('PDF pages keep their own background');
    const r = await TemplatePicker.open(styleOf(p)); if (!r) return;
    const st = r.style, nb = this.nb;
    if (r.scope === 'default') {
      Object.assign(Settings.v, { tpl: st.tpl, paper: st.paper, dens: st.dens, lw: st.lw, size: st.size, orient: st.orient, bgImg: st.bgImg }); Settings.save();
      UI.toast('New notes will use this template'); r.scope = 'page';
    }
    const targets = (r.scope === 'section' ? this.list : r.scope === 'note' ? this.pages : [p]).filter(x => !x.pdf);
    const [w, h] = sizeDims(st.size, st.orient); let resized = false;
    targets.forEach(x => {
      x.tpl = st.tpl; x.paper = st.paper; x.dens = st.dens; x.lw = st.lw;
      if (st.bgImg) x.bgImg = st.bgImg; else delete x.bgImg;
      if (x.w !== w || x.h !== h) { x.w = w; x.h = h; resized = true; }
      this.dirtySet.add(x);
    });
    nb.style = st; nb.tpl = st.tpl; nb.paper = st.paper; await Lib.save(nb);
    await this.flush();
    if (resized) this.refreshList(this.cur);
    else targets.forEach(x => { const el = this.els.get(x.id); if (el && el.rendered) { this.drawBg(el); this.drawInk(el); } });
    if (this.zb) this.drawZb();
    this.buildThumbs();
  },
  async pageMenu(p, anchor) {
    const i = this.list.indexOf(p);
    const items = [
      { label: p.bm ? 'Remove bookmark' : 'Bookmark page', icon: p.bm ? 'bookmark-fill' : 'bookmark', act: 'bm' },
      { label: 'Add page after', icon: 'plus', act: 'add' },
      { label: 'Duplicate page', icon: 'dup', act: 'dup' },
    ];
    if (!p.pdf) items.push({ label: 'Template & paper…', icon: 'template', act: 'tpl' }, { label: p.w > p.h ? 'Make portrait' : 'Make landscape', icon: 'rotate', act: 'rot' });
    if (i > 0) items.push({ label: 'Move up', icon: 'up', act: 'up' });
    if (i < this.list.length - 1) items.push({ label: 'Move down', icon: 'down', act: 'down' });
    if (this.nb.sections.length > 1) items.push({ label: 'Move to section…', icon: 'section', act: 'sec' });
    items.push({ label: 'Save page as image', icon: 'image', act: 'png' }, { label: 'Clear page', icon: 'eraser', act: 'clear' }, { sep: 1 }, { label: 'Delete page', icon: 'trash', act: 'del', danger: true });
    const a = await UI.menu(anchor, items);
    if (a === 'bm') { p.bm = !p.bm; await DB.put('pages', p); UI.toast(p.bm ? 'Bookmarked' : 'Bookmark removed', 900); }
    if (a === 'add') this.addPage(i);
    if (a === 'dup') this.duplicatePage(p);
    if (a === 'tpl') this.changeTemplate(p);
    if (a === 'rot') { [p.w, p.h] = [p.h, p.w]; await DB.put('pages', p); this.refreshList(i); }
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
  toggleSidebar(force) {
    const sb = $('#sidebar'), open = force != null ? force : !sb.classList.contains('open');
    sb.classList.toggle('open', open); if (open) { this.renderSections(); this.buildThumbs(); }
  },

  // ---------------- tools ----------------
  setTool(t) {
    if (t !== 'lasso') this.clearSel();
    this.commitText();
    this.tool = t; Settings.v.lastTool = t; Settings.save();
    $$('#tools [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    this.renderToolOpts();
  },
  toolbarCfg() {
    const c = (Settings.v.toolbar || []).filter(x => TOOL_DEFS[x.id]);
    TOOL_ORDER.forEach(id => { if (!c.find(x => x.id === id)) c.push({ id, on: true }); });
    return c;
  },
  renderToolbar() {
    const host = $('#tools'); host.innerHTML = '';
    this.toolbarCfg().filter(x => x.on).forEach(({ id }) => {
      const [ic, label, kind] = TOOL_DEFS[id];
      const b = document.createElement('button'); b.className = 'ib'; b.title = label; b.innerHTML = icon(ic);
      if (kind === 'mode') { b.dataset.tool = id; b.onclick = () => this.tool === id ? this.openToolPanel(id) : this.setTool(id); }
      else { b.dataset.act = id; b.onclick = () => this.toolAction(id); }
      host.appendChild(b);
    });
    $$('#tools [data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === this.tool));
    this.updateToggles(); this.updateUndoBtns(); this.toolDot();
  },
  openToolPanel(t) { if (['pen', 'hl', 'eraser', 'shape'].includes(t)) PenPanel.open(t); },
  updateToggles() {
    const r = $('#tools [data-act=ruler]'); if (r) r.classList.toggle('active', !!(this.ruler && this.ruler.on));
    const z = $('#tools [data-act=zoombox]'); if (z) z.classList.toggle('active', !!this.zb);
  },
  toolAction(id) {
    if (id === 'image') $('#imgInput').click();
    if (id === 'sticker') this.pickSticker();
    if (id === 'ruler') this.toggleRuler();
    if (id === 'zoombox') this.toggleZoombox();
  },
  customizeToolbar() {
    let cfg = this.toolbarCfg();
    return UI.dialog(`<h3>Customize toolbar</h3><p>Show, hide and reorder tools.</p><div id="tbl"></div>
      <div class="actions"><button class="btn" data-r>Reset</button><button class="btn primary" data-x>Done</button></div>`, (m, done) => {
      const draw = () => {
        $('#tbl', m).innerHTML = cfg.map((c, i) => `<div class="tbrow"><div class="nm">${icon(TOOL_DEFS[c.id][0])}${esc(TOOL_DEFS[c.id][1])}</div>
          <button class="btn ghost icon sm" data-u="${i}" ${i ? '' : 'disabled'}>${icon('up')}</button><button class="btn ghost icon sm" data-d="${i}" ${i < cfg.length - 1 ? '' : 'disabled'}>${icon('down')}</button>
          <button class="toggle ${c.on ? 'on' : ''}" data-t="${i}"></button></div>`).join('');
        $$('[data-u]', m).forEach(b => b.onclick = () => { const i = +b.dataset.u; [cfg[i - 1], cfg[i]] = [cfg[i], cfg[i - 1]]; save(); });
        $$('[data-d]', m).forEach(b => b.onclick = () => { const i = +b.dataset.d; [cfg[i + 1], cfg[i]] = [cfg[i], cfg[i + 1]]; save(); });
        $$('[data-t]', m).forEach(b => b.onclick = () => { const i = +b.dataset.t; cfg[i].on = !cfg[i].on; if (!cfg.some(x => x.on)) cfg[i].on = true; save(); });
      };
      const save = () => { Settings.v.toolbar = cfg; Settings.save(); if (this.nb) this.renderToolbar(); draw(); };
      draw();
      $('[data-r]', m).onclick = () => { cfg = TOOL_ORDER.map(id => ({ id, on: true })); save(); };
      $('[data-x]', m).onclick = () => done();
    });
  },
  renderToolOpts() {
    const h = $('#quickbar'), t = this.tool, S = Settings.v; h.innerHTML = '';
    const save = () => { Settings.save(); this.renderToolOpts(); };
    const add = (html, title, fn, cls) => { const b = document.createElement('button'); b.className = 'qb ' + (cls || ''); b.title = title; b.innerHTML = html; b.onclick = fn; h.appendChild(b); return b; };
    const sep = () => h.insertAdjacentHTML('beforeend', '<span class="qsep"></span>');
    const sizes = (cfg, max) => (cfg.sizes || []).forEach(w => add(`<span class="bar" style="height:${clamp(w / max * 11, 2.5, 11)}px"></span>`, 'Thickness ' + w, () => { cfg.w = w; save(); }, Math.abs(cfg.w - w) < 0.01 ? 'sel' : ''));
    const colors = (list, cur, onPick, editable) => {
      const shown = editable ? list.slice(0, 5) : list;
      if (editable && cur && !shown.includes(cur)) shown[shown.length - 1] = cur;
      shown.forEach(c => add(`<span class="sw" style="background:${c}"></span>`, c, () => onPick(c), c === cur ? 'sel' : ''));
      if (editable) {
        add(icon('plusc'), 'More colors', e => this.colorPop(e.currentTarget, list, cur, onPick, false));
        add(icon('pencil2'), 'Edit colors', e => this.colorPop(e.currentTarget, list, cur, onPick, true));
      }
    };
    const fontSel = () => {
      const sel = document.createElement('select'); sel.className = 'qsel'; sel.title = 'Font';
      FONTS.forEach(f => { const o = document.createElement('option'); o.value = f; o.textContent = f === 'System' ? 'Default font' : f; o.style.fontFamily = famOf(f); if (f === S.text.ff) o.selected = true; sel.appendChild(o); });
      sel.onchange = () => { S.text.ff = sel.value; save(); if (this.edit && this.edit.kind !== 'cell') { this.edit.o.ff = sel.value; this.edit.ta.style.fontFamily = famOf(sel.value); } };
      h.appendChild(sel);
    };
    const fsizes = () => [[14, 'S'], [20, 'M'], [28, 'L'], [40, 'XL']].forEach(([v, l]) => add(l, 'Text size', () => { S.text.fs = v; save(); }, S.text.fs === v ? 'sel' : ''));
    const hint = txt => h.insertAdjacentHTML('beforeend', `<span class="qhint">${esc(txt)}</span>`);
    const more = () => { sep(); add(icon('sliders'), 'More settings', () => PenPanel.open(t)); };
    const dashIc = { '': 'curve', dashed: 'dashed', dotted: 'dotted' };
    if (t === 'pen') {
      add(icon(dashIc[S.pen.dash || '']), 'Line type', () => { const o = ['', 'dashed', 'dotted']; S.pen.dash = o[(o.indexOf(S.pen.dash || '') + 1) % 3]; save(); UI.toast(S.pen.dash ? (S.pen.dash === 'dashed' ? 'Dashed line' : 'Dotted line') : 'Solid line', 900); });
      sep(); sizes(S.pen, 8); sep();
      colors(S.pen.favs, S.pen.c, c => { S.pen.c = c; save(); }, true); more();
    }
    if (t === 'hl') {
      add(icon(S.hl.straight ? 'solid' : 'curve'), S.hl.straight ? 'Straight lines' : 'Freehand', () => { S.hl.straight = !S.hl.straight; save(); UI.toast(S.hl.straight ? 'Straight highlighter' : 'Freehand highlighter', 900); });
      sep(); sizes(S.hl, 36); sep();
      colors(S.hl.favs, S.hl.c, c => { S.hl.c = c; save(); }, true); more();
    }
    if (t === 'eraser') {
      add('Stroke', 'Erase whole strokes', () => { S.eraser.mode = 'stroke'; save(); }, S.eraser.mode === 'stroke' ? 'sel' : '');
      add('Precise', 'Erase only where you rub', () => { S.eraser.mode = 'precise'; save(); }, S.eraser.mode === 'precise' ? 'sel' : '');
      sep(); sizes(S.eraser, 50); sep();
      add(S.eraser.hlOnly ? 'Highlighter only ✓' : 'Highlighter only', 'Erase only highlighter', () => { S.eraser.hlOnly = !S.eraser.hlOnly; save(); }, S.eraser.hlOnly ? 'sel' : '');
      add('Clear page', 'Clear this page', async () => { const p = this.list[this.cur]; if (p.objects.length && await UI.confirm('Clear this page?', 'Everything on this page will be removed. You can undo this.', 'Clear')) { this.change(p, []); this.redraw(p); } });
    }
    if (t === 'lasso') { hint('Circle what you want to select'); if (this.clip) add(`${icon('paste')}&nbsp;Paste`, 'Paste', () => this.paste()); }
    if (t === 'shape') {
      [['line', 'Line'], ['arrow', 'Arrow'], ['rect', 'Rectangle'], ['circle', 'Ellipse'], ['triangle', 'Triangle']].forEach(([k, l]) => add(icon(k), l, () => { S.shape.k = k; save(); }, S.shape.k === k ? 'sel' : ''));
      sep(); sizes(S.shape, 8); sep(); colors(S.pen.favs, S.shape.c, c => { S.shape.c = c; save(); }, true);
    }
    if (t === 'text') { fontSel(); sep(); fsizes(); sep(); colors(S.pen.favs, S.text.c, c => { S.text.c = c; save(); if (this.edit && this.edit.kind !== 'cell') { this.edit.o.c = c; this.edit.ta.style.color = c; } }, true); }
    if (t === 'sticky') { colors(STICKY_COLORS, S.sticky.c, c => { S.sticky.c = c; save(); }); sep(); fontSel(); sep(); fsizes(); }
    if (t === 'table') { hint('Tap the page to add a table'); sep(); fontSel(); sep(); fsizes(); }
    if (t === 'tape') { colors(TAPE_COLORS, S.tape.c, c => { S.tape.c = c; save(); }); sep(); sizes(S.tape, 60); sep(); add('Show / hide all', 'Show or hide all tape', () => this.toggleAllTapes()); }
    if (t === 'laser') { colors(['#ef4444', '#22c55e', '#3b82f6', '#a855f7'], S.laser.c, c => { S.laser.c = c; save(); }); sep(); hint('Fades away — great for presenting'); }
    this.toolDot();
  },
  toolDot() {
    $$('#tools .dot').forEach(d => d.remove());
    [['pen', Settings.v.pen.c], ['hl', Settings.v.hl.c]].forEach(([t, c]) => { const b = $(`#tools [data-tool="${t}"]`); if (!b) return; const d = document.createElement('i'); d.className = 'dot'; d.style.background = c; b.appendChild(d); });
  },
  updateFinger() { $('#fingerBtn').classList.toggle('active', !!Settings.v.finger); },
  toggleFinger() { Settings.v.finger = !Settings.v.finger; Settings.save(); this.updateFinger(); UI.toast(Settings.v.finger ? 'Finger drawing on' : 'Finger drawing off — fingers scroll & zoom, pen writes'); },

  // ---------------- zoom ----------------
  pointAt(fx, fy) {
    const sc = $('#scroller'), y = sc.scrollTop + fy, x = sc.scrollLeft + fx;
    let el = null;
    for (const p of this.list) { const e = this.els.get(p.id); if ((this.horiz ? e.div.offsetLeft : e.div.offsetTop) <= (this.horiz ? x : y)) el = e; else break; }
    el = el || this.els.get(this.list[0].id);
    return { el, x: (x - el.div.offsetLeft) / this.zoom, y: (y - el.div.offsetTop) / this.zoom };
  },
  setZoom(z, fx, fy) {
    z = clamp(z, 0.35, 5); if (Math.abs(z - this.zoom) < 1e-4) return;
    const sc = $('#scroller');
    if (fx == null) { fx = sc.clientWidth / 2; fy = sc.clientHeight / 2; }
    if (this.horiz) { this.zoom = z; this.els.forEach(el => this.sizeEl(el)); this.scrollToPage(this.cur); this.updatePill(); clearTimeout(this._zt); this._zt = setTimeout(() => this.els.forEach(el => { if (el.rendered) this.renderPage(el); }), 220); return; }
    this.commitText();
    const pt = this.pointAt(fx, fy);
    this.zoom = z; this.els.forEach(el => this.sizeEl(el));
    sc.scrollLeft = pt.el.div.offsetLeft + pt.x * z - fx;
    sc.scrollTop = pt.el.div.offsetTop + pt.y * z - fy;
    if (this.sel) this.showSel();
    if (this.zb) { const r = $('.zbregion'); if (r) { const { w, h } = this.zbSize(); Object.assign(r.style, { left: this.zb.x * z + 'px', top: this.zb.y * z + 'px', width: Math.min(w, this.zb.el.page.w) * z + 'px', height: Math.min(h, this.zb.el.page.h) * z + 'px' }); } }
    this.updatePill();
    clearTimeout(this._zt); this._zt = setTimeout(() => { this.els.forEach(el => { if (el.rendered) this.renderPage(el); }); this.onScroll(); }, 220);
  },

  // ---------------- pointer input ----------------
  bind() {
    const sc = $('#scroller');
    sc.addEventListener('pointerdown', e => this.down(e));
    sc.addEventListener('pointermove', e => this.move(e));
    if ('onpointerrawupdate' in window) sc.addEventListener('pointerrawupdate', e => this.rawMove(e));
    sc.addEventListener('pointerup', e => this.up(e, false));
    sc.addEventListener('pointercancel', e => this.up(e, true));
    sc.addEventListener('wheel', e => {
      if (e.ctrlKey) { e.preventDefault(); const r = sc.getBoundingClientRect(); this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top); }
    }, { passive: false });
    sc.addEventListener('scroll', () => this.onScroll(), { passive: true });
    sc.addEventListener('contextmenu', e => e.preventDefault());
  },
  pt(e, el) { return this.ptc(e.clientX, e.clientY, el); },
  ptc(cx, cy, el) { const r = el.div.getBoundingClientRect(); return { x: (cx - r.left) / this.zoom, y: (cy - r.top) / this.zoom }; },

  down(e) {
    if (e.target.closest('textarea.tedit, .selbox, .selbar, .tblbar, .lassohint, .addpage-fab')) return;
    const sc = $('#scroller'), touch = e.pointerType === 'touch';
    if (this.reading) return this.gestDown(e);
    if (e.pointerType === 'pen') { this.penDown = true; this.stopInertia(); }
    if (touch) {
      if (this.penDown) return; // palm rejection while the pen is on the screen
      if (!Settings.v.finger || this.gp.size || (this.act && this.act.touch)) {
        if (this.act && this.act.touch) { this.gp.set(this.act.pid, { x: this.act.lx, y: this.act.ly }); this.cancelAct(); }
        return this.gestDown(e);
      }
    }
    if (this.act) return;
    if (this.edit) { this.commitText(); if (['text', 'sticky', 'table'].includes(this.tool)) return; }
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
    if (a.type === 'ink') {
      if (a.shape) { if (a.shape.k === 'line' || a.shape.k === 'arrow') { const q = this.pt(e, a.el); a.shape.x2 = q.x; a.shape.y2 = q.y; } this.live(); return; }
      if (!a.raw2) evs.forEach(ev => this.addPt(ev, e.pointerType));
      if (!a.zb && e.getPredictedEvents) { const pr = e.getPredictedEvents(); a.pred = pr.length ? pr.slice(-2).map(ev => this.pt(ev, a.el)) : null; }
      if (a.o.tool === 'pen' && Settings.v.pen.hold || a.o.tool === 'hl' && Settings.v.hl.hold) {
        if (Math.hypot(e.clientX - a.anchor.x, e.clientY - a.anchor.y) > 5) { a.anchor = { x: e.clientX, y: e.clientY }; clearTimeout(a.holdT); a.holdT = setTimeout(() => this.holdShape(a), 520); }
      }
    }
    else if (a.type === 'erase') evs.forEach(ev => this.eraseTo(this.pt(ev, a.el)));
    else if (a.type === 'lasso') { const p = this.pt(e, a.el); a.poly.push(p.x, p.y); }
    else if (a.type === 'shape' || a.type === 'tape') { const p = this.pt(e, a.el); a.x2 = p.x; a.y2 = p.y; }
    else if (a.type === 'laser') { evs.forEach(ev => this.laserAdd(a.el, this.pt(ev, a.el))); return; }
    this.live();
  },
  // pointerrawupdate arrives sooner than pointermove: use it for ink points
  rawMove(e) {
    const a = this.act; if (!a || a.pid !== e.pointerId || a.type !== 'ink' || a.shape) return;
    a.raw2 = true;
    const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
    evs.forEach(ev => this.addPt(ev, e.pointerType));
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
    clearTimeout(this._zbAdv); this.hideLassoHint();
    if (this.sel && t !== 'lasso') this.clearSel();
    if (t === 'pen' || t === 'hl') {
      this.act = Object.assign(base, { type: 'ink', o: this.newStroke(t), lastPr: 0.5, snap: this.rulerSnap(e.clientX, e.clientY), stab: Settings.v[t].stab || 0, anchor: { x: e.clientX, y: e.clientY } });
      this.addPt(e, e.pointerType);
    } else if (t === 'eraser') {
      this.act = Object.assign(base, { type: 'erase', before: el.page.objects, last: null });
      this.eraseTo(p);
    } else if (t === 'lasso') {
      this.clearSel(); this.act = Object.assign(base, { type: 'lasso', poly: [p.x, p.y] });
    } else if (t === 'shape') {
      this.act = Object.assign(base, { type: 'shape', x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    } else if (t === 'text' || t === 'sticky' || t === 'table') {
      this.act = Object.assign(base, { type: t, x: p.x, y: p.y });
    } else if (t === 'tape') {
      this.act = Object.assign(base, { type: 'tape', x1: p.x, y1: p.y, x2: p.x, y2: p.y });
    } else if (t === 'laser') {
      this.laserAdd(el, p);
      this.act = Object.assign(base, { type: 'laser' });
    }
    this.live();
  },
  cancelAct() { const a = this.act; this.act = null; if (a && a.el.rendered) this.liveCtx(a.el); if (a && a.type === 'erase') { a.el.page.objects = a.before; this.drawInk(a.el); } },

  newStroke(t) {
    const o = Settings.v[t], st = { id: uid(), t: 's', tool: t, c: o.c, w: o.w, p: [] };
    if (t === 'pen') { st.br = o.br || 'natural'; if (st.br === 'natural') st.ps = o.ps == null ? 5 : o.ps; if (o.dash) st.dash = o.dash; }
    return st;
  },
  addPt(ev, type) {
    const a = this.act, pts = a.o.p;
    let cx = ev.clientX, cy = ev.clientY;
    if (a.snap) { const S = a.snap, d = (cx - S.cx) * S.ux + (cy - S.cy) * S.uy; cx = S.cx + S.nx * S.off + S.ux * d; cy = S.cy + S.ny * S.off + S.uy * d; }
    let p;
    if (a.zb) { const r = $('#zbCanvas').getBoundingClientRect(); p = { x: this.zb.x + (cx - r.left) / ZB_SCALE, y: this.zb.y + (cy - r.top) / ZB_SCALE }; a.zbx = (cx - r.left) / r.width; }
    else p = this.ptc(cx, cy, a.el);
    a.raw = p;
    if (a.stab) { if (a.sm) { const k = 1 - Math.min(0.88, a.stab * 0.088); a.sm = { x: a.sm.x + (p.x - a.sm.x) * k, y: a.sm.y + (p.y - a.sm.y) * k }; } else a.sm = p; p = a.sm; }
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
        const hlOnly = Settings.v.eraser.hlOnly, can = o => hlOnly ? (o.t === 's' && o.tool === 'hl') : (o.t === 's' || o.t === 'sh' || o.t === 'tp');
        const n = objs.filter(o => !(can(o) && hitObject(o, q.x, q.y, r)));
        if (n.length !== objs.length) { objs = n; changed = true; }
      } else {
        const out = [];
        objs.forEach(o => {
          if (Settings.v.eraser.hlOnly && !(o.t === 's' && o.tool === 'hl')) { out.push(o); return; }
          if (o.t === 's') { const b = bbox(o); if (q.x < b.x - r || q.x > b.x + b.w + r || q.y < b.y - r || q.y > b.y + b.h + r) { out.push(o); return; } const sp = splitStroke(o, q.x, q.y, r); if (sp) { out.push(...sp); changed = true; } else out.push(o); }
          else if ((o.t === 'sh' || o.t === 'tp') && hitObject(o, q.x, q.y, r)) changed = true;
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
      this._lf = null; const a = this.act; if (!a) return;
      if (!a.el.rendered) { if (a.type === 'ink' && this.zb) this.drawZb(a.o); return; }
      const ctx = this.liveCtx(a.el);
      if (a.type === 'ink') {
        if (a.shape) { drawShape(ctx, a.shape); return; }
        const o = a.pred ? Object.assign({}, a.o, { p: a.o.p.concat(...a.pred.map(q => [q.x, q.y, a.lastPr])) }) : a.o;
        drawStroke(ctx, o, isDarkPaper(a.el.page), true); if (this.zb && this.zb.el === a.el) this.drawZb(a.o);
      }
      else if (a.type === 'tape' && Math.hypot(a.x2 - a.x1, a.y2 - a.y1) > 2) drawTape(ctx, { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, w: Settings.v.tape.w, c: Settings.v.tape.c });
      else if (a.type === 'erase' && a.last) { ctx.lineWidth = 1.2 / this.zoom; ctx.strokeStyle = 'rgba(100,116,139,.9)'; ctx.fillStyle = 'rgba(148,163,184,.15)'; ctx.beginPath(); ctx.arc(a.last.x, a.last.y, Settings.v.eraser.w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      else if (a.type === 'lasso') { ctx.setLineDash([6 / this.zoom, 5 / this.zoom]); ctx.lineWidth = 1.5 / this.zoom; ctx.strokeStyle = '#0ea5e9'; ctx.fillStyle = 'rgba(14,165,233,.07)'; ctx.beginPath(); for (let i = 0; i < a.poly.length; i += 2) i ? ctx.lineTo(a.poly[i], a.poly[i + 1]) : ctx.moveTo(a.poly[i], a.poly[i + 1]); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      else if (a.type === 'shape') { const S = Settings.v.shape; drawShape(ctx, { k: S.k, x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, c: S.c, w: S.w }); }
    });
  },

  finishAct(a) {
    const el = a.el, p = el.page;
    if (el.rendered) this.liveCtx(el);
    if (a.type === 'ink') {
      clearTimeout(a.holdT);
      if (a.shape) { this.change(p, [...p.objects, a.shape]); this.drawInk(el); return; }
      if (!a.o.p.length) return;
      if (a.stab && a.raw) { const n = a.o.p.length; a.o.p.push(a.raw.x, a.raw.y, a.o.p[n - 1]); }
      if (a.o.tool === 'hl' && Settings.v.hl.straight && a.o.p.length > 3) { const q = a.o.p, n = q.length; let x2 = q[n - 3], y2 = q[n - 2]; if (Math.abs(y2 - q[1]) < Math.abs(x2 - q[0]) * 0.12) y2 = q[1]; a.o.p = [q[0], q[1], 0.5, x2, y2, 0.5]; }
      if (a.o.tool === 'pen' && Settings.v.pen.scribble && isScribble(a.o)) {
        const q = a.o.p, r = Math.max(4, a.o.w), hit = new Set();
        p.objects.forEach(o => { if (o.t !== 's' && o.t !== 'sh') return; for (let i = 0; i < q.length; i += 9) if (hitObject(o, q[i], q[i + 1], r)) { hit.add(o.id); break; } });
        if (hit.size) { this.change(p, p.objects.filter(o => !hit.has(o.id))); this.drawInk(el); return; }
      }
      const before = p.objects; this.change(p, [...before, a.o], before);
      if (a.o.tool === 'pen' && Settings.v.pen.circle && !a.zb && isLoop(a.o)) this.showLassoHint(el, a.o);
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
    } else if (a.type === 'text' || a.type === 'sticky' || a.type === 'table') {
      const tb = [...p.objects].reverse().find(o => o.t === 'tb' && cellAt(o, a.x, a.y));
      if (tb && a.type !== 'sticky') { const c = cellAt(tb, a.x, a.y); return this.editCell(el, tb, c.r, c.c); }
      const hit = [...p.objects].reverse().find(o => o.t === 'tx' && hitObject(o, a.x, a.y, 4));
      if (a.type === 'table' && !hit) return this.insertTable(el, a.x, a.y);
      this.editText(el, hit, a.x, a.y, a.type === 'sticky');
    } else if (a.type === 'tape') {
      if (Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < 6) return this.toggleTapeAt(el, a.x1, a.y1);
      const T = Settings.v.tape;
      this.change(p, [...p.objects, { id: uid(), t: 'tp', x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, w: T.w, c: T.c, open: false }]);
      this.drawInk(el);
    }
    if (a.zb && a.type === 'ink') { this.drawZb(); if (a.zbx > 0.8) this._zbAdv = setTimeout(() => this.zbMove('right'), 1100); }
  },

  holdShape(a) {
    if (this.act !== a || a.shape) return;
    const sh = recognizeShape(a.o); if (!sh) return;
    a.shape = sh; if (navigator.vibrate) try { navigator.vibrate(12); } catch (e) {}
    this.live();
  },
  showLassoHint(el, stroke) {
    this.hideLassoHint();
    const b = bbox(stroke), d = document.createElement('div'); d.className = 'lassohint';
    d.style.left = (b.x + b.w / 2) * this.zoom + 'px'; d.style.top = (b.y + b.h / 2) * this.zoom + 'px';
    d.innerHTML = `<button>${icon('lasso')}Select</button>`;
    d.firstChild.onclick = e => {
      e.stopPropagation(); this.hideLassoHint();
      const p = el.page, poly = []; for (let i = 0; i < stroke.p.length; i += 3) poly.push(stroke.p[i], stroke.p[i + 1]);
      const rest = p.objects.filter(o => o.id !== stroke.id);
      this.change(p, rest); this.drawInk(el);
      const ids = rest.filter(o => inLasso(o, poly)).map(o => o.id);
      if (ids.length) this.setSel(el, ids); else UI.toast('Nothing inside the circle');
    };
    el.div.appendChild(d); this._lh = d; this._lht = setTimeout(() => this.hideLassoHint(), 3500);
  },
  hideLassoHint() { clearTimeout(this._lht); if (this._lh) { this._lh.remove(); this._lh = null; } },

  // ---------------- tape ----------------
  toggleTapeAt(el, x, y) {
    const p = el.page, t = [...p.objects].reverse().find(o => o.t === 'tp' && hitObject(o, x, y, 6));
    if (!t) return false;
    this.change(p, p.objects.map(o => o === t ? Object.assign({}, o, { open: !o.open }) : o)); this.drawInk(el);
    return true;
  },
  toggleAllTapes() {
    const el = this.curEl(), p = el.page, tapes = p.objects.filter(o => o.t === 'tp');
    if (!tapes.length) return UI.toast('No tape on this page');
    const open = !tapes.every(t => t.open);
    this.change(p, p.objects.map(o => o.t === 'tp' ? Object.assign({}, o, { open }) : o)); this.drawInk(el);
  },

  // ---------------- laser pointer ----------------
  laserAdd(el, p) {
    if (!el.rendered) return;
    if (!this.laser || this.laser.el !== el) { if (this.laser && this.laser.el.rendered) this.liveCtx(this.laser.el); this.laser = { el, pts: [] }; }
    this.laser.pts.push({ x: p.x, y: p.y, t: performance.now(), br: !this.act || this.act.type !== 'laser' });
    if (!this._laf) this._laf = requestAnimationFrame(() => this.laserFrame());
  },
  laserFrame() {
    this._laf = null; const L = this.laser; if (!L || !L.el.rendered) return;
    const now = performance.now(), life = 700;
    L.pts = L.pts.filter(q => now - q.t < life);
    const ctx = this.liveCtx(L.el), k = ctx.getTransform().a;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = Settings.v.laser.c; ctx.shadowColor = Settings.v.laser.c; ctx.shadowBlur = 12 * k;
    for (let i = 1; i < L.pts.length; i++) {
      const a = L.pts[i - 1], b = L.pts[i]; if (b.br) continue;
      ctx.globalAlpha = 1 - (now - b.t) / life; ctx.lineWidth = 5 / this.zoom * 1.2;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    if (L.pts.length) { const q = L.pts[L.pts.length - 1]; ctx.globalAlpha = 1; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q.x, q.y, 3 / this.zoom * 1.4, 0, Math.PI * 2); ctx.fill(); }
    if (L.pts.length) this._laf = requestAnimationFrame(() => this.laserFrame()); else this.laser = null;
  },

  // ---------------- finger gestures: scroll / pinch zoom ----------------
  gestDown(e) {
    const sc = $('#scroller'); try { sc.setPointerCapture(e.pointerId); } catch (_) {}
    this.stopInertia();
    this.gp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.gs = this.gestState();
    this.tap = this.gp.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now(), ok: true } : null;
    if (this.gp.size === 2) this.mtap = { t: performance.now(), n: 2, ok: true, z: this.zoom };
    else if (this.gp.size === 3 && this.mtap) this.mtap.n = 3;
    this.vel = { x: 0, y: 0, t: performance.now() };
  },
  gestState() {
    const pts = [...this.gp.values()];
    if (pts.length >= 2) {
      const [a, b] = pts, sc = $('#scroller'), r = sc.getBoundingClientRect();
      const gs = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: this.zoom, z: this.zoom, mx0: (a.x + b.x) / 2, my0: (a.y + b.y) / 2, tx: 0, ty: 0 };
      gs.fx = gs.mx0 - r.left; gs.fy = gs.my0 - r.top;
      // zoom the whole page column with a GPU transform while the fingers move, resize once at the end
      this.commitText();
      const pg = $('#pages'); pg.style.transformOrigin = `${sc.scrollLeft + gs.fx}px ${sc.scrollTop + gs.fy}px`; pg.style.willChange = 'transform';
      return gs;
    }
    return { pinch: false };
  },
  endPinch() {
    const gs = this.gs; if (!gs || !gs.pinch || gs.done) return; gs.done = true;
    const pg = $('#pages'), sc = $('#scroller'); pg.style.transform = ''; pg.style.willChange = '';
    if (Math.abs(gs.z - this.zoom) > 0.001) this.setZoom(gs.z, gs.fx, gs.fy);
    sc.scrollLeft -= gs.tx; sc.scrollTop -= gs.ty;
  },
  gestMove(e) {
    const sc = $('#scroller'), prev = this.gp.get(e.pointerId);
    const cur = { x: e.clientX, y: e.clientY }; this.gp.set(e.pointerId, cur);
    if (this.tap && Math.hypot(cur.x - this.tap.x, cur.y - this.tap.y) > 8) this.tap.ok = false;
    if (this.mtap && Math.hypot(cur.x - prev.x, cur.y - prev.y) > 6) this.mtap.ok = false;
    if (this.gs.pinch && this.gp.size >= 2) {
      const [a, b] = [...this.gp.values()], gs = this.gs;
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      gs.z = clamp(gs.z0 * d / gs.d0, 0.35, 5); gs.tx = mx - gs.mx0; gs.ty = my - gs.my0;
      $('#pages').style.transform = `translate(${gs.tx}px,${gs.ty}px) scale(${gs.z / gs.z0})`;
      $('#zoomPill').textContent = Math.round(gs.z * 100) + '%';
    } else if (!this.gs.pinch) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      sc.scrollLeft -= dx; sc.scrollTop -= dy;
      const now = performance.now(), dt = Math.max(1, now - this.vel.t);
      this.vel = { x: this.vel.x * 0.6 + (dx / dt) * 0.4, y: this.vel.y * 0.6 + (dy / dt) * 0.4, t: now };
    }
  },
  gestUp(e) {
    this.gp.delete(e.pointerId);
    if (this.gs && this.gs.pinch && this.gp.size < 2) this.endPinch();
    if (this.gp.size === 0 && this.mtap) {
      const m = this.mtap; this.mtap = null;
      if (m.ok && performance.now() - m.t < 320 && Settings.v.tapUndo !== false && !this.reading) {
        if (Math.abs(this.zoom - m.z) > 0.001) this.setZoom(m.z);
        m.n === 3 ? this.redo() : this.undo(); UI.toast(m.n === 3 ? 'Redo' : 'Undo', 700);
      }
    }
    if (this.gp.size === 0) {
      if (this.tap && this.tap.ok && performance.now() - this.tap.t < 350) {
        const pg = document.elementFromPoint(e.clientX, e.clientY); const pd = pg && pg.closest('.page');
        if (pd) { const el = this.els.get(pd.dataset.id), q = this.pt(e, el); this.toggleTapeAt(el, q.x, q.y); }
      }
      this.tap = null;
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
    if (this.zb && this.zb.el.page === p && !(this.act && this.act.zb)) requestAnimationFrame(() => this.drawZb());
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
      const c = await UI.pickColor('Change color', objs[0].bg || objs[0].c, objs.every(o => o.bg) ? STICKY_COLORS : Settings.v.pen.favs.concat(Settings.v.hl.favs, TAPE_COLORS.slice(0, 2)));
      if (c) { this.change(p, p.objects.map(o => !ids.has(o.id) || o.t === 'im' || o.t === 'sk' ? o : Object.assign({}, o, o.bg ? { bg: c } : { c }))); this.drawInk(el); this.showSel(); }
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

  // ---------------- text boxes & sticky notes ----------------
  editText(el, obj, x, y, sticky) {
    const p = el.page, T = Settings.v.text, z = this.zoom;
    let o;
    if (obj) o = Object.assign({}, obj);
    else if (sticky) o = { id: uid(), t: 'tx', x: clamp(x - 110, 20, p.w - 260), y: clamp(y - 30, 20, p.h - 230), w: 220, mh: 190, s: '', c: '#1f2937', fs: T.fs, ff: T.ff, bg: Settings.v.sticky.c };
    else o = { id: uid(), t: 'tx', x, y: y - T.fs * 0.6, w: Math.max(120, Math.min(440, p.w - x - 24)), s: '', c: T.c, fs: T.fs, ff: T.ff };
    const ta = document.createElement('textarea'); ta.className = 'tedit'; ta.value = o.s; ta.spellcheck = true;
    const pad = o.bg ? STICKY_PAD : 0;
    Object.assign(ta.style, { left: (o.x - pad) * z + 'px', top: (o.y - pad) * z + 'px', width: (o.w + 2 * pad) * z + 'px', fontSize: o.fs * z + 'px', color: o.c, fontFamily: famOf(o.ff),
      minHeight: ((o.bg ? Math.max(o.mh || 0, o.fs * 1.3) : o.fs * 1.3) + 2 * pad) * z + 'px', padding: o.bg ? pad * z + 'px' : `${o.fs * 0.12 * z}px 0 0 0` });
    if (o.bg) { ta.style.background = o.bg; ta.style.border = 'none'; ta.style.boxShadow = '0 3px 12px rgba(0,0,0,.2)'; ta.style.borderRadius = 6 * z + 'px'; }
    el.div.appendChild(ta);
    this.edit = { el, o, isNew: !obj, ta };
    this.drawInk(el);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.oninput = grow; ta.onblur = () => this.commitText();
    ta.onkeydown = e => { if (e.key === 'Escape') ta.blur(); e.stopPropagation(); };
    ta.focus({ preventScroll: true }); grow(); setTimeout(() => { if (document.activeElement !== ta && ta.isConnected) ta.focus({ preventScroll: true }); grow(); }, 0);
  },
  commitText() {
    const ed = this.edit; if (!ed) return; this.edit = null;
    const { el, o, ta, isNew } = ed, p = el.page;
    if (ed.bar) ed.bar.remove();
    ta.remove();
    if (ed.kind === 'cell') {
      const cur = p.objects.find(x => x.id === o.id); if (!cur) return;
      if ((cur.cells[ed.r][ed.c] || '') !== ta.value) {
        const n = Object.assign({}, cur, { cells: cur.cells.map(r => r.slice()) }); n.cells[ed.r][ed.c] = ta.value.replace(/\s+$/, '');
        this.change(p, p.objects.map(x => x.id === o.id ? n : x));
      }
      this.drawInk(el); return;
    }
    const s = ta.value.replace(/\s+$/, '');
    if (!s && !o.bg) { if (!isNew) this.change(p, p.objects.filter(x => x.id !== o.id)); }
    else { const n = Object.assign({}, o, { s }); n.h = measureText(n); if (isNew) this.change(p, [...p.objects, n]); else if (s !== o.s || n.c !== o.c || n.ff !== o.ff) this.change(p, p.objects.map(x => x.id === o.id ? n : x)); }
    this.drawInk(el);
  },

  // ---------------- tables ----------------
  insertTable(el, x, y) {
    let rows = 3, cols = 3, hd = true;
    UI.dialog(`<h3>Insert table</h3>
      <div class="lbl2">Rows</div><div class="seg" id="tr"></div>
      <div class="lbl2">Columns</div><div class="seg" id="tc"></div>
      <div class="setrow" style="border:none"><div>Header row</div><button class="toggle on" id="th"></button></div>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Insert</button></div>`, (m, done) => {
      const segs = () => {
        $('#tr', m).innerHTML = [2, 3, 4, 5, 6, 8, 10].map(n => `<button data-n="${n}" class="${n === rows ? 'active' : ''}">${n}</button>`).join('');
        $('#tc', m).innerHTML = [2, 3, 4, 5, 6].map(n => `<button data-n="${n}" class="${n === cols ? 'active' : ''}">${n}</button>`).join('');
        $$('#tr button', m).forEach(b => b.onclick = () => { rows = +b.dataset.n; segs(); });
        $$('#tc button', m).forEach(b => b.onclick = () => { cols = +b.dataset.n; segs(); });
      };
      segs();
      $('#th', m).onclick = e => { hd = !hd; e.currentTarget.classList.toggle('on', hd); };
      $('[data-ok]', m).onclick = () => done(true); $('[data-x]', m).onclick = () => done(false);
    }).then(ok => {
      if (!ok) return;
      const p = el.page, T = Settings.v.text, w = Math.min(cols * 150, p.w - 60);
      const o = { id: uid(), t: 'tb', x: clamp(x, 30, p.w - w - 30), y: clamp(y, 30, p.h - 100), w, cols, cells: Array.from({ length: rows }, () => Array(cols).fill('')), fs: Math.min(T.fs, 20), ff: T.ff, c: T.c, hd };
      this.change(p, [...p.objects, o]); this.drawInk(el);
      this.editCell(el, o, 0, 0);
    });
  },
  editCell(el, tb, r, c) {
    const z = this.zoom, L = tableLayout(tb);
    let y = tb.y; for (let i = 0; i < r; i++) y += L.rh[i];
    const ta = document.createElement('textarea'); ta.className = 'tedit cell'; ta.value = tb.cells[r][c] || '';
    Object.assign(ta.style, { left: (tb.x + c * L.cw) * z + 'px', top: y * z + 'px', width: L.cw * z + 'px', minHeight: L.rh[r] * z + 'px', fontSize: tb.fs * z + 'px', color: tb.c, fontFamily: famOf(tb.ff), fontWeight: tb.hd && r === 0 ? 700 : 400, padding: `${(L.pad + tb.fs * 0.12) * z}px ${L.pad * z}px` });
    const bar = document.createElement('div'); bar.className = 'tblbar';
    bar.innerHTML = [['row+', '+ Row'], ['col+', '+ Column'], ['row-', '− Row'], ['col-', '− Column'], ['hd', 'Header'], ['del', 'Delete table']].map(([a, l]) => `<button data-a="${a}">${l}</button>`).join('');
    bar.style.left = tb.x * z + 'px'; bar.style.top = tb.y * z + 'px';
    el.div.appendChild(ta); el.div.appendChild(bar);
    this.edit = { kind: 'cell', el, o: tb, r, c, ta, bar };
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    ta.oninput = grow; ta.onblur = () => this.commitText();
    ta.onkeydown = e => {
      e.stopPropagation();
      if (e.key === 'Escape') ta.blur();
      if (e.key === 'Tab') { e.preventDefault(); const n = r * tb.cols + c + (e.shiftKey ? -1 : 1); const cur = this.commitAndGet(el, tb.id); if (cur && n >= 0 && n < cur.cells.length * cur.cols) this.editCell(el, cur, Math.floor(n / cur.cols), n % cur.cols); }
    };
    $$('button', bar).forEach(b => { b.onpointerdown = e => { e.preventDefault(); e.stopPropagation(); }; b.onclick = e => { e.stopPropagation(); this.tableOp(el, tb.id, b.dataset.a, r, c); }; });
    bar.onpointerdown = e => e.stopPropagation();
    ta.focus({ preventScroll: true }); grow(); setTimeout(() => { if (document.activeElement !== ta && ta.isConnected) ta.focus({ preventScroll: true }); grow(); }, 0);
  },
  commitAndGet(el, id) { this.commitText(); return el.page.objects.find(o => o.id === id); },
  tableOp(el, id, op, r, c) {
    const cur = this.commitAndGet(el, id); if (!cur) return;
    const p = el.page, n = Object.assign({}, cur, { cells: cur.cells.map(x => x.slice()) });
    if (op === 'del') { this.change(p, p.objects.filter(o => o.id !== id)); this.drawInk(el); return; }
    if (op === 'row+') { n.cells.splice(r + 1, 0, Array(n.cols).fill('')); r++; }
    if (op === 'row-' && n.cells.length > 1) { n.cells.splice(r, 1); r = Math.min(r, n.cells.length - 1); }
    if (op === 'col+' && n.cols < 10) { n.cells.forEach(row => row.splice(c + 1, 0, '')); n.cols++; c++; n.w = Math.min(n.w + n.w / (n.cols - 1), p.w - n.x - 20); }
    if (op === 'col-' && n.cols > 1) { n.cells.forEach(row => row.splice(c, 1)); n.w = n.w * (n.cols - 1) / n.cols; n.cols--; c = Math.min(c, n.cols - 1); }
    if (op === 'hd') n.hd = !n.hd;
    this.change(p, p.objects.map(o => o.id === id ? n : o)); this.drawInk(el);
    this.editCell(el, n, r, c);
  },

  // ---------------- stickers ----------------
  pickSticker() {
    UI.dialog(`<h3>Stickers</h3><div class="stk-grid">${STICKERS.map(e => `<button data-e="${e}">${e}</button>`).join('')}</div>
      <div class="actions"><button class="btn" data-x>Close</button></div>`, (m, done) => {
      $$('[data-e]', m).forEach(b => b.onclick = () => done(b.dataset.e)); $('[data-x]', m).onclick = () => done(null);
    }).then(e => {
      if (!e) return;
      const el = this.curEl(), p = el.page; if (!el.rendered) this.renderPage(el);
      const sc = $('#scroller'), cy = (sc.scrollTop + sc.clientHeight / 2 - el.div.offsetTop) / this.zoom;
      const o = { id: uid(), t: 'sk', x: p.w / 2 - 40, y: clamp(cy - 40, 20, p.h - 100), sz: 72, e };
      this.change(p, [...p.objects, o]); this.drawInk(el);
      this.setTool('lasso'); this.setSel(el, [o.id]);
    });
  },

  // ---------------- ruler ----------------
  toggleRuler(force) {
    const R = this.ruler = this.ruler || { on: false, x: null, y: null, a: 0 };
    R.on = force != null ? force : !R.on;
    const el = $('#ruler'); el.classList.toggle('hidden', !R.on);
    if (R.on) {
      const b = $('.ed-body').getBoundingClientRect();
      if (R.x == null) { R.x = b.width / 2; R.y = b.height * 0.45; }
      this.placeRuler();
      if (!el._bound) this.bindRuler(el);
    }
    this.updateToggles();
  },
  placeRuler() { const R = this.ruler, el = $('#ruler'); el.style.left = R.x + 'px'; el.style.top = R.y + 'px'; el.style.transform = `rotate(${R.a}deg)`; $('.rangle', el).textContent = Math.round(((R.a % 360) + 360) % 360) + '°'; },
  bindRuler(el) {
    el._bound = true; const pts = new Map(); let st = null;
    const snapA = a => { const r = Math.round(a / 15) * 15; return Math.abs(a - r) < 2.5 ? r : a; };
    el.addEventListener('pointerdown', e => {
      if (e.pointerType === 'pen') return; e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); st = { R: Object.assign({}, this.ruler), pts: new Map([...pts].map(([k, v]) => [k, Object.assign({}, v)])) };
    });
    el.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId) || !st) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const now = [...pts.values()], was = [...st.pts.values()];
      if (now.length >= 2 && was.length >= 2) {
        const a0 = Math.atan2(was[1].y - was[0].y, was[1].x - was[0].x), a1 = Math.atan2(now[1].y - now[0].y, now[1].x - now[0].x);
        this.ruler.a = snapA(st.R.a + (a1 - a0) * 180 / Math.PI);
        this.ruler.x = st.R.x + ((now[0].x + now[1].x) - (was[0].x + was[1].x)) / 2; this.ruler.y = st.R.y + ((now[0].y + now[1].y) - (was[0].y + was[1].y)) / 2;
      } else { this.ruler.x = st.R.x + now[0].x - was[0].x; this.ruler.y = st.R.y + now[0].y - was[0].y; }
      this.placeRuler();
    });
    const end = e => { pts.delete(e.pointerId); st = { R: Object.assign({}, this.ruler), pts: new Map([...pts].map(([k, v]) => [k, Object.assign({}, v)])) }; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', e => { e.preventDefault(); this.ruler.a = snapA(this.ruler.a + (e.deltaY > 0 ? 3 : -3)); this.placeRuler(); }, { passive: false });
  },
  // returns snap info if a stroke starting at (cx,cy) is next to a ruler edge
  rulerSnap(cx, cy) {
    const R = this.ruler; if (!R || !R.on) return null;
    const b = $('#ruler').getBoundingClientRect(), Cx = b.left + b.width / 2, Cy = b.top + b.height / 2;
    const a = R.a * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), nx = -Math.sin(a), ny = Math.cos(a), h2 = 37;
    const d = (cx - Cx) * nx + (cy - Cy) * ny, along = (cx - Cx) * ux + (cy - Cy) * uy;
    if (Math.abs(along) > 340 || Math.abs(d) < h2 - 12 || Math.abs(d) > h2 + 40) return null;
    return { cx: Cx, cy: Cy, ux, uy, nx, ny, off: Math.sign(d) * (h2 + 1 + Settings.v[this.tool === 'hl' ? 'hl' : 'pen'].w * this.zoom / 2) };
  },

  // ---------------- zoom box ----------------
  toggleZoombox(force) {
    const on = force != null ? force : !this.zb;
    if (!on) { $('#zoombox').classList.add('hidden'); $('#editor').classList.remove('zb-open'); $$('.zbregion').forEach(x => x.remove()); this.zb = null; this.updateToggles(); return; }
    const el = this.curEl(), sc = $('#scroller');
    this.zb = { el, x: 40, y: clamp((sc.scrollTop - el.div.offsetTop) / this.zoom + 120, 40, el.page.h - 150) };
    $('#zoombox').classList.remove('hidden'); $('#editor').classList.add('zb-open');
    if (!this._zbBound) this.bindZb();
    this.sizeZb(); this.placeZb(); this.updateToggles();
  },
  zbSize() { const c = $('#zbCanvas'); return { w: c.clientWidth / ZB_SCALE, h: c.clientHeight / ZB_SCALE }; },
  sizeZb() { const c = $('#zbCanvas'), d = devicePixelRatio || 1; c.width = Math.round(c.clientWidth * d); c.height = Math.round(c.clientHeight * d); },
  placeZb() {
    const Z = this.zb; if (!Z) return;
    const { w, h } = this.zbSize(), p = Z.el.page;
    Z.x = clamp(Z.x, 0, Math.max(0, p.w - w)); Z.y = clamp(Z.y, 0, Math.max(0, p.h - h));
    $$('.zbregion').forEach(x => x.remove());
    const r = document.createElement('div'); r.className = 'zbregion'; r.style.pointerEvents = 'none';
    Object.assign(r.style, { left: Z.x * this.zoom + 'px', top: Z.y * this.zoom + 'px', width: Math.min(w, p.w) * this.zoom + 'px', height: Math.min(h, p.h) * this.zoom + 'px' });
    Z.el.div.appendChild(r);
    const sc = $('#scroller'), top = Z.el.div.offsetTop + Z.y * this.zoom, vh = sc.clientHeight;
    if (top < sc.scrollTop + 20 || top + h * this.zoom > sc.scrollTop + vh - 20) sc.scrollTop = top - vh * 0.3;
    this.drawZb();
  },
  drawZb(extra) {
    const Z = this.zb; if (!Z) return;
    const c = $('#zbCanvas'), ctx = c.getContext('2d'), d = devicePixelRatio || 1, p = Z.el.page, s = ZB_SCALE * d;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#e2e8f0'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(s, 0, 0, s, -Z.x * s, -Z.y * s);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, p.w, p.h); ctx.clip();
    if (p.pdf) { if (Z.el.rendered && Z.el.bg.width) ctx.drawImage(Z.el.bg, 0, 0, p.w, p.h); else { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, p.w, p.h); } }
    else drawPaperBg(ctx, p, s);
    drawObjects(ctx, p.objects, isDarkPaper(p));
    if (extra) drawStroke(ctx, extra, isDarkPaper(p), true);
    ctx.restore();
    // guide where the box will auto-advance
    const { w } = this.zbSize(); ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.fillStyle = 'rgba(14,165,233,.07)'; ctx.fillRect(w * ZB_SCALE * 0.8, 0, w * ZB_SCALE * 0.2, c.height / d);
  },
  zbMove(dir) {
    const Z = this.zb; if (!Z) return;
    const { w, h } = this.zbSize(), p = Z.el.page, margin = p.tpl === 'lined' ? 90 : 40;
    if (dir === 'left') Z.x -= w * 0.75;
    if (dir === 'right') { if (Z.x + w >= p.w - 2) dir = 'enter'; else Z.x = Math.min(Z.x + w * 0.75, p.w - w); }
    if (dir === 'enter') {
      Z.x = margin; Z.y += h * 0.85;
      if (Z.y + h > p.h) { const i = this.list.indexOf(p); if (i < this.list.length - 1) { Z.el = this.els.get(this.list[i + 1].id); Z.y = 40; if (!Z.el.rendered) this.renderPage(Z.el); } else Z.y = p.h - h; }
    }
    this.placeZb();
  },
  zbFollow() { const el = this.curEl(); if (this.zb && el !== this.zb.el) { this.zb.el = el; this.zb.y = 40; this.placeZb(); } },
  bindZb() {
    this._zbBound = true; const c = $('#zbCanvas');
    $('#zbLeft').onclick = () => this.zbMove('left'); $('#zbRight').onclick = () => this.zbMove('right');
    $('#zbEnter').onclick = () => this.zbMove('enter'); $('#zbClose').onclick = () => this.toggleZoombox(false);
    let pan = null;
    c.addEventListener('pointerdown', e => {
      e.preventDefault(); c.setPointerCapture(e.pointerId); clearTimeout(this._zbAdv);
      if (e.pointerType === 'pen') this.penDown = true;
      const touch = e.pointerType === 'touch';
      if (touch && (this.penDown || !Settings.v.finger)) { pan = { x: e.clientX, y: e.clientY, zx: this.zb.x, zy: this.zb.y, id: e.pointerId }; return; }
      if (this.act || (this.tool !== 'pen' && this.tool !== 'hl')) { if (this.tool !== 'pen' && this.tool !== 'hl') UI.toast('Zoom box writes with the pen or highlighter'); return; }
      const t = this.tool, o = Settings.v[t], el = this.zb.el; if (!el.rendered) this.renderPage(el);
      this.act = { type: 'ink', el, zb: true, touch, pid: e.pointerId, lx: e.clientX, ly: e.clientY, o: this.newStroke(t), lastPr: 0.5, stab: o.stab || 0, anchor: { x: e.clientX, y: e.clientY } };
      this.addPt(e, e.pointerType); this.live();
    });
    c.addEventListener('pointermove', e => {
      if (pan && pan.id === e.pointerId) { this.zb.x = pan.zx - (e.clientX - pan.x) / ZB_SCALE; this.zb.y = pan.zy - (e.clientY - pan.y) / ZB_SCALE; this.placeZb(); return; }
      this.move(e);
    });
    const end = (e, cancel) => { if (pan && pan.id === e.pointerId) { pan = null; return; } this.up(e, cancel); };
    c.addEventListener('pointerup', e => end(e, false)); c.addEventListener('pointercancel', e => end(e, true));
    addEventListener('resize', () => { if (this.zb) { this.sizeZb(); this.placeZb(); } });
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
    const nb = this.nb, p = this.list[this.cur], total = this.pages.length;
    const thumb = document.createElement('canvas'); renderPageFull(thumb, this.list[0], 112 / this.list[0].w).catch(() => {});
    const a = await UI.menu(anchor, [
      { card: { canvas: thumb, title: nb.name, sub: `${total} page${total === 1 ? '' : 's'}` } },
      { row: [{ label: 'Export', icon: 'export', act: 'export' }, { label: 'Rename', icon: 'edit', act: 'ren' }, { label: 'Favorites', icon: nb.fav ? 'star-fill' : 'star', act: 'fav' }] },
      { label: 'Move to', icon: 'move', act: 'move' },
      { label: 'Go to page', icon: 'goto', act: 'goto' },
      { label: 'Change template', icon: 'template', act: 'tpl', hidden: !!p.pdf },
      { label: 'Scroll and layout', icon: 'scroll', act: 'layout' },
      { label: 'Stylus & finger', icon: 'stylus', act: 'stylus' },
      { label: 'Add PDF pages', icon: 'pdf', act: 'ipdf' },
      { label: 'Paste', icon: 'paste', act: 'paste', hidden: !this.clip },
      { label: 'Customize toolbar', icon: 'toolbar', act: 'tb' },
      { label: 'Settings', icon: 'settings', act: 'set' },
      { label: 'Details', icon: 'info', act: 'det' },
      { sep: 1 },
      { label: 'Delete note', icon: 'trash', act: 'del', danger: true },
    ].filter(x => !x.hidden));
    if (a === 'export') this.exportMenu(anchor);
    if (a === 'ren') { const n = await UI.prompt('Rename note', nb.name); if (n) { nb.name = n; await Lib.save(nb); } }
    if (a === 'fav') { nb.fav = !nb.fav; await DB.put('items', nb); UI.toast(nb.fav ? 'Added to favorites' : 'Removed from favorites'); }
    if (a === 'move') { const d = await Lib.pickFolder(nb); if (d !== undefined) { nb.parent = d; await Lib.save(nb); UI.toast('Moved'); } }
    if (a === 'goto') this.goToPage();
    if (a === 'tpl') this.changeTemplate(p);
    if (a === 'layout') this.layoutDialog();
    if (a === 'stylus') this.stylusDialog();
    if (a === 'ipdf') $('#pdfAppendInput').click();
    if (a === 'paste') this.paste();
    if (a === 'tb') this.customizeToolbar();
    if (a === 'set') openSettings();
    if (a === 'det') this.details();
    if (a === 'del' && await UI.confirm(`Delete “${nb.name}”?`, 'It moves to the trash on the home screen. You can restore it for 30 days.', 'Delete')) { const n = nb; await this.close(); await Lib.trash(n); Lib.render(); UI.toast('Moved to trash'); }
  },
  async exportMenu(anchor) {
    const p = this.list[this.cur];
    const a = await UI.menu(anchor, [
      { head: 'Export' },
      { label: 'Whole note as PDF', icon: 'pdf', act: 'pdf' },
      { label: 'This section as PDF', icon: 'sections', act: 'spdf', hidden: this.nb.sections.length < 2 },
      { label: 'This page as image', icon: 'image', act: 'png' },
    ].filter(x => !x.hidden));
    await this.flush();
    if (a === 'pdf') IO.exportPdf(this.nb.id);
    if (a === 'spdf') IO.exportPdf(this.nb.id, this.section);
    if (a === 'png') IO.exportPng(p, `${this.nb.name} - page ${this.cur + 1}`);
  },
  async goToPage() {
    const v = await UI.prompt(`Go to page (1–${this.list.length})`, String(this.cur + 1), 'Go');
    const n = parseInt(v, 10); if (n) this.scrollToPage(n - 1);
  },
  layoutDialog() {
    UI.dialog(`<h3>Scroll and layout</h3>
      <div class="lbl2">Scroll direction</div><div class="seg" id="ld"><button data-v="v">${icon('scroll')}&nbsp;Vertical</button><button data-v="h">${icon('right')}&nbsp;Horizontal</button></div>
      <div class="lbl2">Zoom</div><div class="seg" id="lz"><button data-z="fit">Fit width</button><button data-z="1">100%</button><button data-z="1.5">150%</button><button data-z="2">200%</button></div>
      <div class="actions"><button class="btn primary" data-x>Done</button></div>`, (m, done) => {
      const mark = () => $$('#ld button', m).forEach(b => b.classList.toggle('active', (b.dataset.v === 'h') === !!this.horiz));
      mark();
      $$('#ld button', m).forEach(b => b.onclick = () => { this.setLayout(b.dataset.v === 'h'); mark(); });
      $$('#lz button', m).forEach(b => b.onclick = () => { this.setZoom(b.dataset.z === 'fit' ? this.fitZoom() : +b.dataset.z); });
      $('[data-x]', m).onclick = () => done();
    });
  },
  setLayout(h) {
    if (!!this.horiz === h) return;
    const cur = this.cur; this.horiz = h; this.nb.layout = h ? 'h' : 'v'; DB.put('items', this.nb);
    $('#editor').classList.toggle('layout-h', h);
    this.zoom = this.fitZoom(); this.els.forEach(el => this.sizeEl(el));
    requestAnimationFrame(() => { this.els.forEach(el => { if (el.rendered) this.renderPage(el); }); this.scrollToPage(cur); });
  },
  stylusDialog() {
    UI.dialog(`<h3>Stylus & finger</h3>
      <div class="setrow"><div><div>Draw with finger</div><div class="d">Off: only the stylus writes; fingers scroll and pinch to zoom (palm rejection).</div></div><button class="toggle ${Settings.v.finger ? 'on' : ''}" id="t1"></button></div>
      <div class="setrow"><div><div>Two-finger tap to undo</div><div class="d">Three-finger tap redoes.</div></div><button class="toggle ${Settings.v.tapUndo !== false ? 'on' : ''}" id="t2"></button></div>
      <div class="actions"><button class="btn primary" data-x>Done</button></div>`, (m, done) => {
      $('#t1', m).onclick = e => { this.toggleFinger(); e.currentTarget.classList.toggle('on', Settings.v.finger); };
      $('#t2', m).onclick = e => { Settings.v.tapUndo = Settings.v.tapUndo === false; Settings.save(); e.currentTarget.classList.toggle('on', Settings.v.tapUndo); };
      $('[data-x]', m).onclick = () => done();
    });
  },
  details() {
    const nb = this.nb, f = nb.parent && Lib.byId(nb.parent);
    const row = (k, v) => `<div class="setrow"><div>${k}</div><div style="color:var(--muted);text-align:right">${esc(v)}</div></div>`;
    UI.dialog(`<h3>Details</h3>${row('Name', nb.name)}${row('Pages', String(this.pages.length))}${row('Sections', String(nb.sections.length))}${row('Folder', f ? f.name : 'Home')}${row('Created', new Date(nb.created).toLocaleString())}${row('Modified', new Date(nb.updated).toLocaleString())}
      <div class="actions"><button class="btn primary" data-x>Close</button></div>`, (m, done) => { $('[data-x]', m).onclick = () => done(); });
  },
  // ---------------- reading / toolbar ----------------
  toggleRead() {
    this.commitText(); this.clearSel(); this.reading = !this.reading;
    $('#editor').classList.toggle('reading', this.reading); $('#findPanel').classList.add('hidden');
    UI.toast(this.reading ? 'Read mode: tap the eye to edit again' : 'Editing', 1300);
  },
  collapse(on) { $('#editor').classList.toggle('collapsed', on); $('#expandBtn').classList.toggle('hidden', !on); },
  // ---------------- page overview ----------------
  overview() {
    const back = document.createElement('div'); back.className = 'ap-back';
    const ap = document.createElement('div'); ap.className = 'allpages';
    document.body.appendChild(back); document.body.appendChild(ap);
    let mode = 'all', selecting = false; const sel = new Set();
    const close = () => { back.remove(); ap.remove(); this._ovClose = null; };
    this._ovClose = close; back.onclick = close;
    const render = () => {
      const items = this.list.map((p, i) => ({ p, i })).filter(x => mode === 'all' || x.p.bm);
      ap.innerHTML = `<div class="ap-head"><button class="ap-title" id="apT">${icon('grid4')}${mode === 'all' ? 'All pages' : 'Bookmarks'}${icon('chev')}</button><span class="grow"></span>
        <button class="ib" id="apAdd" title="Add page">${icon('plus')}</button><button class="ib ${selecting ? 'active' : ''}" id="apSel" title="Select pages">${icon('checkc')}</button><button class="ib x" id="apX">${icon('close')}</button></div>
        <div class="ap-grid"></div>${selecting ? `<div class="ap-foot"><button class="btn" id="apDup" ${sel.size ? '' : 'disabled'}>${icon('dup')}Duplicate</button><button class="btn danger" id="apDel" ${sel.size ? '' : 'disabled'}>${icon('trash')}Delete${sel.size ? ` (${sel.size})` : ''}</button></div>` : ''}`;
      const g = $('.ap-grid', ap);
      if (!items.length) g.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--muted);padding:40px 10px">No bookmarked pages yet.<br>Tap the bookmark on a page to add it here.</div>`;
      const obs = new IntersectionObserver(en => en.forEach(e => { if (e.isIntersecting && !e.target._done) { e.target._done = true; this.drawThumb(e.target); } }), { root: g, rootMargin: '300px' });
      items.forEach(({ p, i }) => {
        const t = document.createElement('div'); t.className = 'ap-th' + (i === this.cur ? ' cur' : '') + (sel.has(p.id) ? ' sel' : ''); t.dataset.id = p.id;
        t.innerHTML = `<div class="tc" style="aspect-ratio:${p.w}/${p.h}"></div>${selecting ? '<span class="ck"></span>' : `<button class="bm ${p.bm ? 'on' : ''}" title="Bookmark">${icon(p.bm ? 'bookmark-fill' : 'bookmark')}</button>`}<button class="ap-n">${i + 1}${icon('chev')}</button>`;
        t.onclick = e => {
          if (e.target.closest('.bm')) { p.bm = !p.bm; DB.put('pages', p); render(); return; }
          if (e.target.closest('.ap-n')) { close(); this.scrollToPage(i); this.pageMenu(p, $('#overviewBtn')); return; }
          if (selecting) { sel.has(p.id) ? sel.delete(p.id) : sel.add(p.id); render(); return; }
          close(); this.scrollToPage(i);
        };
        g.appendChild(t); obs.observe(t);
      });
      $('#apX', ap).onclick = close;
      $('#apAdd', ap).onclick = async () => { await this.addPage(); render(); setTimeout(() => { g.scrollTop = g.scrollHeight; }, 50); };
      $('#apSel', ap).onclick = () => { selecting = !selecting; sel.clear(); render(); };
      $('#apT', ap).onclick = async e => { const a = await UI.menu(e.currentTarget, [{ label: 'All pages', icon: 'grid4', act: 'all', check: mode === 'all' }, { label: 'Bookmarks', icon: 'bookmark', act: 'bm', check: mode === 'bm' }]); if (a) { mode = a; render(); } };
      const del = $('#apDel', ap);
      if (del) del.onclick = async () => {
        if (!sel.size || !await UI.confirm(`Delete ${sel.size} page${sel.size === 1 ? '' : 's'}?`, 'They will be deleted permanently.')) return;
        await DB.delMany('pages', [...sel]); this.pages = this.pages.filter(p => !sel.has(p.id));
        this.undoS = this.undoS.filter(u => !sel.has(u.pid)); this.redoS = this.redoS.filter(u => !sel.has(u.pid)); this.updateUndoBtns();
        sel.clear(); selecting = false;
        if (!this.pages.some(p => p.section === this.section)) await this.loadSection(); else this.refreshList(Math.min(this.cur, this.list.length - 1));
        render();
      };
      const dup = $('#apDup', ap);
      if (dup) dup.onclick = async () => {
        const chosen = this.list.filter(p => sel.has(p.id));
        for (const p of chosen) { const i = this.list.indexOf(p), nx = this.list[i + 1]; const c = JSON.parse(JSON.stringify(p)); c.id = uid(); delete c.bm; c.order = nx ? (p.order + nx.order) / 2 : p.order + 1; this.pages.push(c); await DB.put('pages', c); this.sortList(); }
        sel.clear(); selecting = false; this.refreshList(this.cur); render(); UI.toast('Pages duplicated');
      };
    };
    render();
  },
  // Notewise-style colour popover
  colorPop(anchor, list, cur, onPick, edit) {
    const ov = UI.overlay; ov.className = 'overlay'; ov.innerHTML = ''; UI.closeFn = null;
    const p = document.createElement('div'); p.className = 'colpop'; ov.appendChild(p);
    ov.onpointerdown = e => { if (e.target === ov) UI.close(); };
    const pick = c => { const i = list.indexOf(c); if (i > 0) { list.splice(i, 1); list.unshift(c); } else if (i < 0) { list.unshift(c); if (list.length > 16) list.pop(); } Settings.save(); UI.close(); onPick(c); };
    const draw = () => {
      p.innerHTML = `<div class="cp-h">Color<span class="grow"></span><label class="ib" title="Add color">${icon('plus')}<input type="color" id="cpAdd" value="${cur && cur[0] === '#' ? cur : '#000000'}" style="position:absolute;opacity:0;width:0;height:0"></label><button class="ib ${edit ? 'active' : ''}" id="cpEdit" title="Edit colors">${icon('listic')}</button></div>
        <div class="cp-row">${list.map((c, i) => `<button class="sw ${c === cur ? 'active' : ''}" data-i="${i}" style="background:${c}">${edit && list.length > 1 ? '<span class="rm">×</span>' : ''}</button>`).join('')}<label class="sw rainbow" title="Custom color"><input type="color" id="cpRb" value="${cur && cur[0] === '#' ? cur : '#000000'}" style="position:absolute;opacity:0;width:0;height:0"></label></div>`;
      $$('[data-i]', p).forEach(b => b.onclick = () => { const c = list[+b.dataset.i]; if (edit) { if (list.length > 1) { list.splice(+b.dataset.i, 1); Settings.save(); this.renderToolOpts(); draw(); } } else pick(c); });
      $('#cpAdd', p).onchange = e => pick(e.target.value);
      $('#cpRb', p).onchange = e => pick(e.target.value);
      $('#cpEdit', p).onclick = () => { edit = !edit; draw(); };
    };
    draw();
    const r = anchor.getBoundingClientRect(), w = p.offsetWidth;
    p.style.left = clamp(r.left + r.width / 2 - w / 2, 12, innerWidth - w - 12) + 'px'; p.style.top = r.bottom + 10 + 'px';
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
    else if (!mod) { const m = { p: 'pen', h: 'hl', e: 'eraser', l: 'lasso', s: 'shape', t: 'text', n: 'sticky', k: 'tape', b: 'table', x: 'laser' }[k]; if (m) this.setTool(m); if (k === 'r') this.toggleRuler(); if (k === 'z') this.toggleZoombox(); }
  },
};

window.onImageLoaded = b => Editor.els.forEach(el => {
  if (!el.rendered) return;
  if (el.page.bgImg === b) Editor.drawBg(el);
  if (el.page.objects.some(o => o.t === 'im' && o.b === b)) Editor.drawInk(el);
});

window.onFontLoaded = () => { Editor.els.forEach(el => { if (el.rendered) Editor.drawInk(el); }); if (Editor.zb) Editor.drawZb(); };
