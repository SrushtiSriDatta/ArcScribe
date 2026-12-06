// Small UI kit: menus, dialogs, toast
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const COVER_COLORS = ['#0ea5e9', '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#334155'];

const UI = {
  overlay: null,
  closeFn: null,
  init() { this.overlay = $('#overlay'); },

  close() {
    const f = this.closeFn; this.closeFn = null;
    this.overlay.className = 'overlay hidden'; this.overlay.innerHTML = '';
    if (f) f();
  },

  toast(msg, ms = 2200) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove('show'), ms);
  },

  // items: [{label, icon, act, danger, check, sep, head}]
  menu(anchor, items) {
    return new Promise(resolve => {
      this.overlay.className = 'overlay'; this.overlay.innerHTML = '';
      const m = document.createElement('div'); m.className = 'menu';
      items.forEach(it => {
        if (it.sep) { m.appendChild(document.createElement('hr')); return; }
        if (it.head) { const h = document.createElement('div'); h.className = 'mh'; h.textContent = it.head; m.appendChild(h); return; }
        if (it.card) { const c = document.createElement('div'); c.className = 'mcard'; c.innerHTML = `<div class="mth"></div><div><b>${esc(it.card.title)}</b><small>${esc(it.card.sub || '')}</small></div>`; if (it.card.canvas) c.firstChild.appendChild(it.card.canvas); m.appendChild(c); return; }
        if (it.row) {
          const r = document.createElement('div'); r.className = 'mrow';
          it.row.forEach(x => { const b = document.createElement('button'); b.innerHTML = icon(x.icon) + `<span>${esc(x.label)}</span>`; b.onclick = e => { e.stopPropagation(); this.closeFn = null; this.close(); resolve(x.act); }; r.appendChild(b); });
          m.appendChild(r); return;
        }
        const b = document.createElement('button');
        if (it.danger) b.className = 'danger';
        b.innerHTML = (it.icon ? icon(it.icon) : '<span style="width:20px"></span>') + `<span>${esc(it.label)}</span>` + (it.check ? `<span class="chk">${icon('check')}</span>` : '');
        b.onclick = e => { e.stopPropagation(); this.closeFn = null; this.close(); resolve(it.act); };
        m.appendChild(b);
      });
      this.overlay.appendChild(m);
      const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
      const mw = m.offsetWidth, mh = m.offsetHeight;
      let x = r.right - mw; if (x < 8) x = Math.min(r.left, innerWidth - mw - 8);
      let y = r.bottom + 6; if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
      m.style.left = Math.max(8, x) + 'px'; m.style.top = y + 'px';
      this.closeFn = () => resolve(null);
      this.overlay.onpointerdown = e => { if (e.target === this.overlay) this.close(); };
    });
  },

  dialog(html, setup) {
    return new Promise(resolve => {
      this.overlay.className = 'overlay dim';
      this.overlay.innerHTML = `<div class="modal">${html}</div>`;
      hydrateIcons(this.overlay);
      const m = $('.modal', this.overlay);
      const done = v => { this.closeFn = null; this.close(); resolve(v); };
      this.closeFn = () => resolve(null);
      this.overlay.onpointerdown = e => { if (e.target === this.overlay) this.close(); };
      setup && setup(m, done);
    });
  },

  prompt(title, value = '', ok = 'Save') {
    return this.dialog(`<h3>${esc(title)}</h3><input type="text" id="dlgIn" value="${esc(value)}">
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>${esc(ok)}</button></div>`,
      (m, done) => {
        const inp = $('#dlgIn', m); setTimeout(() => { inp.focus(); inp.select(); }, 50);
        const go = () => { const v = inp.value.trim(); if (v) done(v); };
        $('[data-ok]', m).onclick = go; $('[data-x]', m).onclick = () => done(null);
        inp.onkeydown = e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') done(null); };
      });
  },

  confirm(title, msg, ok = 'Delete', danger = true) {
    return this.dialog(`<h3>${esc(title)}</h3><p>${esc(msg)}</p>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(ok)}</button></div>`,
      (m, done) => { $('[data-ok]', m).onclick = () => done(true); $('[data-x]', m).onclick = () => done(false); });
  },

  pickColor(title, current, colors = COVER_COLORS) {
    return this.dialog(`<h3>${esc(title)}</h3><div class="colors">${colors.map(c => `<button class="sw ${c === current ? 'active' : ''}" style="background:${c}" data-c="${c}"></button>`).join('')}
      <label class="sw custom" title="Custom"><input type="color" value="${current && current[0] === '#' ? current : '#000000'}" style="opacity:0;width:0;height:0"></label></div>
      <div class="actions"><button class="btn" data-x>Close</button></div>`,
      (m, done) => {
        $$('[data-c]', m).forEach(b => b.onclick = () => done(b.dataset.c));
        $('input[type=color]', m).onchange = e => done(e.target.value);
        $('[data-x]', m).onclick = () => done(null);
      });
  },

  // New notebook dialog: name, cover color, template, paper
  newNotebook(defName = 'Untitled notebook') {
    let color = COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)];
    let tpl = Settings.v.tpl, paper = Settings.v.paper, orient = Settings.v.orient || 'portrait';
    return this.dialog(`<h3>New notebook</h3>
      <input type="text" id="nbName" value="${esc(defName)}">
      <div class="lbl2">Cover</div><div class="colors" id="nbCols"></div>
      <div class="lbl2">Page template</div><div class="tplgrid" id="nbTpl"></div>
      <div class="lbl2">Paper</div><div class="seg" id="nbPaper"></div>
      <div class="lbl2">Page</div><div class="seg" id="nbOr"><button data-o="portrait">Portrait</button><button data-o="landscape">Landscape</button></div>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Create</button></div>`,
      (m, done) => {
        const cols = $('#nbCols', m);
        const drawCols = () => { cols.innerHTML = COVER_COLORS.map(c => `<button class="sw ${c === color ? 'active' : ''}" style="background:${c}" data-c="${c}"></button>`).join(''); $$('[data-c]', cols).forEach(b => b.onclick = () => { color = b.dataset.c; drawCols(); }); };
        drawCols();
        const tg = $('#nbTpl', m);
        const drawTpl = () => { UI.fillTemplates(tg, tpl, paper, v => { tpl = v; drawTpl(); }); };
        drawTpl();
        const pp = $('#nbPaper', m);
        const drawPaper = () => { pp.innerHTML = Object.keys(PAPERS).map(k => `<button data-p="${k}" class="${k === paper ? 'active' : ''}">${PAPERS[k].name}</button>`).join(''); $$('[data-p]', pp).forEach(b => b.onclick = () => { paper = b.dataset.p; drawPaper(); drawTpl(); }); };
        drawPaper();
        const drawOr = () => $$('[data-o]', m).forEach(b => { b.classList.toggle('active', b.dataset.o === orient); b.onclick = () => { orient = b.dataset.o; drawOr(); }; });
        drawOr();
        const inp = $('#nbName', m); setTimeout(() => { inp.focus(); inp.select(); }, 50);
        $('[data-ok]', m).onclick = () => done({ name: inp.value.trim() || defName, color, tpl, paper, orient });
        $('[data-x]', m).onclick = () => done(null);
        inp.onkeydown = e => { if (e.key === 'Enter') $('[data-ok]', m).click(); };
      });
  },

  fillTemplates(el, cur, paper, onPick) {
    el.innerHTML = '';
    Object.keys(TEMPLATES).forEach(k => {
      const b = document.createElement('button'); b.className = 'tpl' + (k === cur ? ' active' : '');
      const c = document.createElement('canvas'); c.width = 120; c.height = 160;
      const ctx = c.getContext('2d'); const s = 120 / PAGE_W;
      ctx.scale(s, s); drawPaperBg(ctx, { tpl: k, paper, w: PAGE_W, h: PAGE_H }, s);
      b.appendChild(c); b.appendChild(document.createTextNode(TEMPLATES[k]));
      b.onclick = () => onPick(k); el.appendChild(b);
    });
  },

  pickTemplate(cur, paper) {
    let tpl = cur, pap = paper;
    return this.dialog(`<h3>Page template</h3><div class="tplgrid" id="tg"></div>
      <div class="lbl2">Paper</div><div class="seg" id="pp"></div>
      <div class="lbl2">Apply to</div><div class="seg" id="scope"><button data-s="page" class="active">This page</button><button data-s="section">Whole section</button></div>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Apply</button></div>`,
      (m, done) => {
        let scope = 'page';
        const tg = $('#tg', m), pp = $('#pp', m);
        const draw = () => {
          UI.fillTemplates(tg, tpl, pap, v => { tpl = v; draw(); });
          pp.innerHTML = Object.keys(PAPERS).map(k => `<button data-p="${k}" class="${k === pap ? 'active' : ''}">${PAPERS[k].name}</button>`).join('');
          $$('[data-p]', pp).forEach(b => b.onclick = () => { pap = b.dataset.p; draw(); });
        };
        draw();
        $$('[data-s]', m).forEach(b => b.onclick = () => { scope = b.dataset.s; $$('[data-s]', m).forEach(x => x.classList.toggle('active', x === b)); });
        $('[data-ok]', m).onclick = () => done({ tpl, paper: pap, scope });
        $('[data-x]', m).onclick = () => done(null);
      });
  },

  busy(msg) {
    this.overlay.className = 'overlay dim';
    this.overlay.innerHTML = `<div class="modal busy"><div class="spin"></div><div id="busyMsg">${esc(msg)}</div></div>`;
    this.overlay.onpointerdown = null; this.closeFn = null;
    return { set: t => { const e = $('#busyMsg'); if (e) e.textContent = t; }, done: () => this.close() };
  },
};
