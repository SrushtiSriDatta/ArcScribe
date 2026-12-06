// Library: folders & notebooks, unlimited nesting
const SECTION_COLORS = ['#0ea5e9', '#f97316', '#22c55e', '#a855f7', '#ef4444', '#eab308', '#14b8a6', '#ec4899'];

function makePage(nb, section, order, tpl, paper, orient) {
  const land = orient === 'landscape';
  return { id: uid(), nb, section, order, tpl: tpl || 'lined', paper: paper || 'white', w: land ? PAGE_H : PAGE_W, h: land ? PAGE_W : PAGE_H, objects: [], pdf: null, updated: Date.now() };
}

const Lib = {
  items: [], folder: null, query: '',

  async load() { this.items = await DB.all('items'); },
  byId(id) { return this.items.find(i => i.id === id); },
  children(pid) { return this.items.filter(i => (i.parent || null) === (pid || null)); },
  descendants(id) { const out = []; const walk = p => this.children(p).forEach(c => { out.push(c); if (c.type === 'folder') walk(c.id); }); walk(id); return out; },
  pathOf(id) { const path = []; let cur = this.byId(id); while (cur) { path.unshift(cur); cur = cur.parent ? this.byId(cur.parent) : null; } return path; },

  async save(item) { item.updated = Date.now(); await DB.put('items', item); if (!this.byId(item.id)) this.items.push(item); },
  async touch(id) { const it = this.byId(id); if (it) { it.updated = Date.now(); await DB.put('items', it); } },

  async createFolder(name, color) {
    const f = { id: uid(), type: 'folder', name, color: color || COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)], parent: this.folder, created: Date.now(), updated: Date.now() };
    await this.save(f); return f;
  },
  async createNotebook(opts, firstPages) {
    const sec = { id: uid(), name: 'Section 1', color: SECTION_COLORS[0] };
    const nb = { id: uid(), type: 'notebook', name: opts.name, color: opts.color, parent: this.folder, sections: [sec], tpl: opts.tpl, paper: opts.paper, orient: opts.orient || 'portrait', created: Date.now(), updated: Date.now() };
    await this.save(nb);
    const pages = firstPages ? firstPages(nb, sec) : [makePage(nb.id, sec.id, 1, opts.tpl, opts.paper, opts.orient)];
    await DB.putMany('pages', pages);
    return nb;
  },

  async remove(item) {
    const all = [item, ...(item.type === 'folder' ? this.descendants(item.id) : [])];
    for (const it of all) {
      if (it.type === 'notebook') {
        const pages = await DB.pagesOf(it.id);
        const blobs = new Set();
        pages.forEach(p => { if (p.pdf) blobs.add(p.pdf.b); p.objects.forEach(o => o.t === 'im' && blobs.add(o.b)); });
        await DB.delMany('pages', pages.map(p => p.id));
        // only delete blobs not used by other notebooks
        if (blobs.size) {
          const others = (await DB.all('pages')).filter(p => p.nb !== it.id);
          const used = new Set(); others.forEach(p => { if (p.pdf) used.add(p.pdf.b); p.objects.forEach(o => o.t === 'im' && used.add(o.b)); });
          await DB.delMany('blobs', [...blobs].filter(b => !used.has(b)));
        }
      }
      await DB.del('items', it.id);
    }
    const ids = new Set(all.map(a => a.id));
    this.items = this.items.filter(i => !ids.has(i.id));
  },

  async duplicate(nb) {
    const copy = JSON.parse(JSON.stringify(nb));
    copy.id = uid(); copy.name = nb.name + ' (copy)'; copy.created = copy.updated = Date.now();
    const secMap = {}; copy.sections.forEach(s => { const n = uid(); secMap[s.id] = n; s.id = n; });
    const pages = (await DB.pagesOf(nb.id)).map(p => Object.assign({}, p, { id: uid(), nb: copy.id, section: secMap[p.section] }));
    await DB.putMany('pages', pages); await this.save(copy);
  },

  // ---------- view ----------
  render() {
    const grid = $('#grid'); grid.innerHTML = '';
    const q = this.query.trim().toLowerCase();
    let list = q ? this.items.filter(i => i.name.toLowerCase().includes(q)) : this.children(this.folder);
    const s = Settings.v.sort;
    list.sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      if (s === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
      if (s === 'created') return b.created - a.created;
      return b.updated - a.updated;
    });
    $('#sortLbl').textContent = { recent: 'Recent', name: 'Name', created: 'Created' }[s];
    this.renderCrumbs(q);
    $('#emptyLib').classList.toggle('hidden', list.length > 0 || !!q);
    if (q && !list.length) grid.innerHTML = `<div style="grid-column:1/-1;color:var(--muted);padding:30px 0">No results for “${esc(this.query)}”.</div>`;
    list.forEach(it => grid.appendChild(this.card(it, !!q)));
  },

  renderCrumbs(q) {
    const c = $('#crumbs'); c.innerHTML = '';
    if (q) { c.innerHTML = `<button>Search results</button>`; return; }
    const add = (label, id) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { this.folder = id; this.render(); }; c.appendChild(b); };
    add('All notes', null);
    if (this.folder) this.pathOf(this.folder).forEach(f => { const s = document.createElement('span'); s.className = 'sl'; s.textContent = '›'; c.appendChild(s); add(f.name, f.id); });
  },

  card(it, showPath) {
    const el = document.createElement('div'); el.className = 'card ' + it.type;
    const date = new Date(it.updated).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    let sub = date;
    if (it.type === 'folder') { const n = this.children(it.id).length; sub = `${n} item${n === 1 ? '' : 's'} · ${date}`; }
    const path = showPath && it.parent ? `<div class="path">in ${esc(this.pathOf(it.parent).map(p => p.name).join(' / '))}</div>` : '';
    el.innerHTML = `<div class="cover" style="background:${it.color}">${it.type === 'folder' ? icon('folder') : '<div class="thumb"></div>'}${it.pinned ? `<span class="pinb">${icon('pin')}</span>` : ''}</div>
      <div class="meta"><div class="t"><div class="name">${esc(it.name)}</div><div class="sub">${sub}</div>${path}</div><button class="more">${icon('more')}</button></div>`;
    el.onclick = e => { if (e.target.closest('.more')) return; this.open(it); };
    $('.more', el).onclick = e => { e.stopPropagation(); this.itemMenu(it, e.currentTarget); };
    let lp; el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; lp = setTimeout(() => this.itemMenu(it, $('.more', el)), 550); });
    ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(ev => el.addEventListener(ev, e => { if (ev !== 'pointermove' || Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clearTimeout(lp); }));
    el.oncontextmenu = e => { e.preventDefault(); this.itemMenu(it, $('.more', el)); };
    if (it.type === 'notebook') this.coverThumb(it, $('.thumb', el));
    return el;
  },

  async coverThumb(nb, host) {
    const pages = (await DB.pagesOf(nb.id));
    const first = nb.sections && nb.sections.length ? pages.filter(p => p.section === nb.sections[0].id).sort((a, b) => a.order - b.order)[0] : pages[0];
    if (!first) return;
    const c = document.createElement('canvas');
    try { await renderPageFull(c, first, 0.22); host.appendChild(c); } catch (e) {}
  },

  open(it) {
    if (it.type === 'folder') { this.folder = it.id; this.query = ''; $('#libSearch').value = ''; this.render(); }
    else Editor.open(it.id);
  },

  async itemMenu(it, anchor) {
    const items = [
      { label: 'Open', icon: 'open', act: 'open' },
      { label: 'Rename', icon: 'edit', act: 'rename' },
      { label: 'Change color', icon: 'palette', act: 'color' },
      { label: 'Move to…', icon: 'move', act: 'move' },
      { label: it.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', act: 'pin' },
    ];
    if (it.type === 'notebook') items.push({ label: 'Duplicate', icon: 'dup', act: 'dup' }, { label: 'Export as PDF', icon: 'download', act: 'pdf' });
    items.push({ sep: 1 }, { label: 'Delete', icon: 'trash', act: 'del', danger: true });
    const a = await UI.menu(anchor, items);
    if (a === 'open') this.open(it);
    if (a === 'rename') { const n = await UI.prompt('Rename', it.name); if (n) { it.name = n; await this.save(it); this.render(); } }
    if (a === 'color') { const c = await UI.pickColor('Color', it.color); if (c) { it.color = c; await this.save(it); this.render(); } }
    if (a === 'move') { const dest = await this.pickFolder(it); if (dest !== undefined) { it.parent = dest; await this.save(it); this.render(); UI.toast('Moved'); } }
    if (a === 'pin') { it.pinned = !it.pinned; await DB.put('items', it); this.render(); }
    if (a === 'dup') { await this.duplicate(it); this.render(); UI.toast('Duplicated'); }
    if (a === 'pdf') IO.exportPdf(it.id);
    if (a === 'del') {
      const msg = it.type === 'folder' ? 'This folder and everything inside it will be deleted permanently.' : 'This notebook and all its pages will be deleted permanently.';
      if (await UI.confirm(`Delete “${it.name}”?`, msg)) { await this.remove(it); this.render(); UI.toast('Deleted'); }
    }
  },

  // returns folder id, null for root, or undefined when cancelled
  pickFolder(item) {
    const banned = new Set(item ? [item.id, ...(item.type === 'folder' ? this.descendants(item.id).map(d => d.id) : [])] : []);
    let sel = item ? (item.parent || null) : null;
    const rows = [];
    const walk = (pid, depth) => this.children(pid).filter(i => i.type === 'folder' && !banned.has(i.id)).sort((a, b) => a.name.localeCompare(b.name)).forEach(f => { rows.push({ f, depth }); walk(f.id, depth + 1); });
    walk(null, 1);
    return UI.dialog(`<h3>Move to</h3><div class="folderlist" id="fl"></div>
      <div class="actions"><button class="btn" data-x>Cancel</button><button class="btn primary" data-ok>Move here</button></div>`, (m, done) => {
      const fl = $('#fl', m);
      const draw = () => {
        fl.innerHTML = `<button data-id="" class="${sel === null ? 'active' : ''}">${icon('book')}All notes (top level)</button>` +
          rows.map(r => `<button data-id="${r.f.id}" class="${sel === r.f.id ? 'active' : ''}" style="padding-left:${10 + r.depth * 16}px">${icon('folder')}${esc(r.f.name)}</button>`).join('');
        $$('button', fl).forEach(b => b.onclick = () => { sel = b.dataset.id || null; draw(); });
      };
      draw();
      $('[data-ok]', m).onclick = () => done({ id: sel });
      $('[data-x]', m).onclick = () => done(null);
    }).then(v => v ? v.id : undefined);
  },

  async newMenu(anchor) {
    const a = await UI.menu(anchor, [
      { label: 'Notebook', icon: 'book', act: 'nb' },
      { label: 'Folder', icon: 'folder', act: 'folder' },
      { label: 'Import PDF', icon: 'pdf', act: 'pdf' },
    ]);
    if (a === 'nb') this.newNotebook();
    if (a === 'folder') this.newFolder();
    if (a === 'pdf') $('#pdfInput').click();
  },
  async newNotebook() {
    const o = await UI.newNotebook(); if (!o) return;
    Settings.v.tpl = o.tpl; Settings.v.paper = o.paper; Settings.v.orient = o.orient; Settings.save();
    const nb = await this.createNotebook(o); Editor.open(nb.id);
  },
  async newFolder() {
    const n = await UI.prompt('New folder', 'New folder', 'Create'); if (!n) return;
    await this.createFolder(n); this.render();
  },

  async sortMenu(anchor) {
    const s = Settings.v.sort;
    const a = await UI.menu(anchor, [
      { label: 'Last modified', act: 'recent', check: s === 'recent' },
      { label: 'Name', act: 'name', check: s === 'name' },
      { label: 'Date created', act: 'created', check: s === 'created' },
    ]);
    if (a) { Settings.v.sort = a; Settings.save(); this.render(); }
  },
};
