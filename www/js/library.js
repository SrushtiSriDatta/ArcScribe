// Home screen: folders & notes, favorites, trash
const SECTION_COLORS = ['#3b82f6', '#f97316', '#22c55e', '#a855f7', '#ef4444', '#eab308', '#14b8a6', '#ec4899'];
const FOLDER_COLORS = ['#5b8def', '#7c6cf0', '#22a06b', '#e5484d', '#f08c2e', '#d9a400', '#0ea5a4', '#d6409f', '#475569'];
const TRASH_DAYS = 30;

function makePage(nb, section, order, tpl, paper, orient) {
  const land = orient === 'landscape';
  return { id: uid(), nb, section, order, tpl: tpl || 'lined', paper: paper || 'white', w: land ? PAGE_H : PAGE_W, h: land ? PAGE_W : PAGE_H, objects: [], pdf: null, updated: Date.now() };
}

function niceDate(t) {
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  const day0 = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day0(now) - day0(d)) / 864e5);
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  if (diff < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${time}`;
  const opt = d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' };
  return `${d.toLocaleDateString(undefined, opt)}, ${time}`;
}

const Lib = {
  items: [], folder: null, query: '', filter: 'all',

  async load() {
    this.items = await DB.all('items');
    // migrate old "pinned" to favorites
    this.items.forEach(i => { if (i.pinned && !i.fav) { i.fav = true; delete i.pinned; DB.put('items', i); } });
    // empty trash older than 30 days
    const old = this.items.filter(i => i.trashed && Date.now() - i.trashed > TRASH_DAYS * 864e5);
    for (const it of old) await this.destroy(it);
  },
  byId(id) { return this.items.find(i => i.id === id); },
  children(pid) { return this.items.filter(i => (i.parent || null) === (pid || null) && !i.trashed); },
  descendants(id) { const out = []; const walk = p => this.items.filter(i => i.parent === p).forEach(c => { out.push(c); if (c.type === 'folder') walk(c.id); }); walk(id); return out; },
  pathOf(id) { const path = []; let cur = this.byId(id); while (cur) { path.unshift(cur); cur = cur.parent ? this.byId(cur.parent) : null; } return path; },
  isLive(it) { let c = it; while (c) { if (c.trashed) return false; c = c.parent ? this.byId(c.parent) : null; } return true; },

  async save(item) { item.updated = Date.now(); await DB.put('items', item); if (!this.byId(item.id)) this.items.push(item); },
  async touch(id) { const it = this.byId(id); if (it) { it.updated = Date.now(); await DB.put('items', it); } },

  async createFolder(name, color) {
    const f = { id: uid(), type: 'folder', name, color: color || FOLDER_COLORS[0], parent: this.folder, created: Date.now(), updated: Date.now() };
    await this.save(f); return f;
  },
  async createNotebook(opts, firstPages) {
    const sec = { id: uid(), name: 'Section 1', color: SECTION_COLORS[0] };
    const style = { tpl: opts.tpl || 'lined', paper: opts.paper || 'white', dens: opts.dens || 5, lw: opts.lw || 5, size: opts.size || 'a4', orient: opts.orient || 'portrait', bgImg: opts.bgImg || null };
    const nb = { id: uid(), type: 'notebook', name: opts.name, color: opts.color || FOLDER_COLORS[0], parent: this.folder, sections: [sec], tpl: style.tpl, paper: style.paper, orient: style.orient, style, created: Date.now(), updated: Date.now() };
    await this.save(nb);
    const pages = firstPages ? firstPages(nb, sec) : [styledPage(nb.id, sec.id, 1, style)];
    await DB.putMany('pages', pages);
    return nb;
  },

  // Move to trash (can be restored for 30 days)
  async trash(item) { item.trashed = Date.now(); await DB.put('items', item); },
  async restore(item) {
    delete item.trashed;
    if (item.parent && !this.isLive(this.byId(item.parent) || {})) item.parent = null; // parent folder is gone
    await this.save(item);
  },
  // Permanently delete (with everything inside)
  async destroy(item) {
    const all = [item, ...(item.type === 'folder' ? this.descendants(item.id) : [])];
    for (const it of all) {
      if (it.type === 'notebook') {
        const pages = await DB.pagesOf(it.id);
        const blobs = new Set();
        pages.forEach(p => { if (p.pdf) blobs.add(p.pdf.b); p.objects.forEach(o => o.t === 'im' && blobs.add(o.b)); });
        await DB.delMany('pages', pages.map(p => p.id));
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
  // kept for older callers
  async remove(item) { return this.destroy(item); },

  async duplicate(nb) {
    const copy = JSON.parse(JSON.stringify(nb));
    copy.id = uid(); copy.name = nb.name + ' (copy)'; copy.created = copy.updated = Date.now(); delete copy.fav;
    const secMap = {}; copy.sections.forEach(s => { const n = uid(); secMap[s.id] = n; s.id = n; });
    const pages = (await DB.pagesOf(nb.id)).map(p => Object.assign({}, p, { id: uid(), nb: copy.id, section: secMap[p.section] }));
    await DB.putMany('pages', pages); await this.save(copy);
  },

  // ---------- view ----------
  setFilter(f) { this.filter = f; this.folder = null; $$('.flt').forEach(b => b.classList.toggle('active', b.dataset.f === f)); this.render(); },

  render() {
    const grid = $('#grid'); grid.innerHTML = '';
    const q = this.query.trim().toLowerCase();
    let list;
    if (this.filter === 'trash') list = this.items.filter(i => i.trashed);
    else if (q) list = this.items.filter(i => this.isLive(i) && i.name.toLowerCase().includes(q));
    else if (this.filter === 'fav') list = this.items.filter(i => i.fav && this.isLive(i));
    else list = this.children(this.folder);
    const s = Settings.v.sort;
    list.sort((a, b) => {
      if (a.type !== b.type && s === 'name') return a.type === 'folder' ? -1 : 1;
      if (s === 'name') return a.name.localeCompare(b.name, undefined, { numeric: true });
      if (s === 'created') return b.created - a.created;
      return b.updated - a.updated;
    });
    const f = this.folder ? this.byId(this.folder) : null;
    $('#homeTitle').textContent = 'Hello';
    $('#homeSub').textContent = this.filter === 'trash' ? `Trash: items are deleted forever after ${TRASH_DAYS} days.` : 'What’s been on your mind?';
    $('#homeBack').classList.add('hidden');
    // inside a folder: show ⌂ › Folder › Sub-folder instead of the tabs
    const inF = !!f && this.filter === 'all' && !q, cr = $('#crumbs');
    $('.filters').classList.toggle('infolder', inF); cr.classList.toggle('hidden', !inF);
    if (inF) {
      cr.innerHTML = '';
      const btn = (html, id, cls) => { const b = document.createElement('button'); b.innerHTML = html; if (cls) b.className = cls; b.onclick = () => { this.folder = id; this.render(); }; cr.appendChild(b); };
      btn(icon('home'), null, 'home');
      this.pathOf(f.id).forEach(x => { cr.insertAdjacentHTML('beforeend', `<span class="sl">${icon('chev')}</span>`); btn(esc(x.name), x.id); });
    }
    const empty = !list.length;
    $('#emptyLib').classList.toggle('hidden', !empty);
    if (empty) {
      $('#emptyTitle').textContent = q ? 'No results' : this.filter === 'trash' ? 'Trash is empty' : this.filter === 'fav' ? 'No favorites yet' : f ? 'This folder is empty' : 'No notes yet';
      $('#emptyText').textContent = q ? `Nothing matches “${this.query}”.` : this.filter === 'fav' ? 'Tap ⋯ on a note and choose Favorites.' : this.filter === 'trash' ? '' : 'Tap + to create a note, or import a PDF.';
    }
    list.forEach(it => grid.appendChild(this.card(it, !!q || this.filter !== 'all')));
  },

  card(it, showPath) {
    const el = document.createElement('div'); el.className = 'card ' + it.type + (it.trashed ? ' trashed' : '');
    const path = showPath && it.parent && this.byId(it.parent) ? `<div class="path">in ${esc(this.pathOf(it.parent).map(p => p.name).join(' / '))}</div>` : '';
    const head = `<div class="ch"><div class="t"><div class="date">${esc(niceDate(it.updated))}</div><div class="name">${esc(it.name)}</div>${path}</div><button class="more">${icon('more-h')}</button></div>`;
    if (it.type === 'folder') {
      const n = this.children(it.id).length;
      el.style.background = it.color || FOLDER_COLORS[0];
      el.innerHTML = head + `<div class="fshape"></div><div class="fbody"></div><div class="cnt">${n} item${n === 1 ? '' : 's'}</div>${it.fav ? `<span class="badge" style="top:auto;bottom:14px;right:14px;z-index:3">${icon('star-fill')}</span>` : ''}`;
    } else {
      el.innerHTML = head + `<div class="prev">${it.fav ? `<span class="pinb">${icon('star-fill')}</span>` : ''}</div>`;
      this.coverThumb(it, $('.prev', el));
    }
    el.onclick = e => { if (e.target.closest('.more')) return; if (it.trashed) return this.itemMenu(it, $('.more', el)); this.open(it); };
    $('.more', el).onclick = e => { e.stopPropagation(); this.itemMenu(it, e.currentTarget); };
    let lp; el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; lp = setTimeout(() => this.itemMenu(it, $('.more', el)), 550); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => el.addEventListener(ev, () => clearTimeout(lp)));
    el.addEventListener('pointermove', e => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clearTimeout(lp); });
    el.oncontextmenu = e => { e.preventDefault(); this.itemMenu(it, $('.more', el)); };
    return el;
  },

  async firstPage(nb) {
    const pages = await DB.pagesOf(nb.id);
    const secs = nb.sections || [];
    const inFirst = secs.length ? pages.filter(p => p.section === secs[0].id) : pages;
    return (inFirst.length ? inFirst : pages).sort((a, b) => a.order - b.order)[0];
  },
  async coverThumb(nb, host) {
    const first = await this.firstPage(nb); if (!first) return;
    const c = document.createElement('canvas');
    try { await renderPageFull(c, first, 300 / first.w); host.appendChild(c); host.style.background = (PAPERS[first.paper] || PAPERS.white).bg; } catch (e) {}
  },

  open(it) {
    if (it.type === 'folder') { this.folder = it.id; this.query = ''; $('#libSearch').value = ''; if (this.filter !== 'all') { this.filter = 'all'; $$('.flt').forEach(b => b.classList.toggle('active', b.dataset.f === 'all')); } this.render(); $('#homeScroll').scrollTop = 0; }
    else Editor.open(it.id);
  },
  up() {
    if (this.filter !== 'all' && !this.folder) { this.setFilter('all'); return true; }
    if (this.folder) { const f = this.byId(this.folder); this.folder = f && f.parent && this.byId(f.parent) ? f.parent : null; this.render(); return true; }
    return false;
  },

  async itemMenu(it, anchor) {
    if (it.trashed) {
      const a = await UI.menu(anchor, [
        { label: 'Restore', icon: 'restore', act: 'res' },
        { sep: 1 }, { label: 'Delete forever', icon: 'trash', act: 'del', danger: true },
      ]);
      if (a === 'res') { await this.restore(it); this.render(); UI.toast('Restored'); }
      if (a === 'del' && await UI.confirm(`Delete “${it.name}” forever?`, 'This can’t be undone.')) { await this.destroy(it); this.render(); }
      return;
    }
    const items = [];
    if (it.type === 'notebook') items.push({ label: 'Open', icon: 'open', act: 'open' });
    items.push(
      { label: it.fav ? 'Remove from favorites' : 'Add to favorites', icon: it.fav ? 'star-fill' : 'star', act: 'fav' },
      { label: 'Rename', icon: 'edit', act: 'rename' },
      { label: 'Move to', icon: 'move', act: 'move' },
    );
    if (it.type === 'folder') items.push({ label: 'Folder color', icon: 'palette', act: 'color' });
    if (it.type === 'notebook') items.push({ label: 'Duplicate', icon: 'dup', act: 'dup' }, { label: 'Export as PDF', icon: 'export', act: 'pdf' });
    items.push({ sep: 1 }, { label: 'Move to trash', icon: 'trash', act: 'del', danger: true });
    const a = await UI.menu(anchor, items);
    if (a === 'open') this.open(it);
    if (a === 'fav') { it.fav = !it.fav; await DB.put('items', it); this.render(); }
    if (a === 'rename') { const n = await UI.prompt('Rename', it.name); if (n) { it.name = n; await this.save(it); this.render(); } }
    if (a === 'color') { const c = await UI.pickColor('Folder color', it.color, FOLDER_COLORS); if (c) { it.color = c; await this.save(it); this.render(); } }
    if (a === 'move') { const dest = await this.pickFolder(it); if (dest !== undefined) { it.parent = dest; await this.save(it); this.render(); UI.toast('Moved'); } }
    if (a === 'dup') { await this.duplicate(it); this.render(); UI.toast('Duplicated'); }
    if (a === 'pdf') IO.exportPdf(it.id);
    if (a === 'del') { await this.trash(it); this.render(); UI.toast('Moved to trash'); }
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
        fl.innerHTML = `<button data-id="" class="${sel === null ? 'active' : ''}">${icon('home')}Home</button>` +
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
      { label: 'Note', icon: 'edit', act: 'note' },
      { label: 'Note with template…', icon: 'template', act: 'nb' },
      { label: 'Folder', icon: 'folder', act: 'folder' },
      { label: 'Import PDF', icon: 'pdf', act: 'pdf' },
    ]);
    if (a === 'note') this.quickNote();
    if (a === 'nb') this.newNotebook();
    if (a === 'folder') this.newFolder();
    if (a === 'pdf') $('#pdfInput').click();
  },
  async quickNote() {
    if (this.filter !== 'all') this.setFilter('all');
    const d = new Date(), name = `New note ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const nb = await this.createNotebook(Object.assign({ name }, defaultStyle()));
    Editor.open(nb.id);
  },
  async newNotebook() {
    const r = await TemplatePicker.open(defaultStyle(), 'create'); if (!r) return;
    if (this.filter !== 'all') this.setFilter('all');
    const d = new Date(), name = `New note ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const nb = await this.createNotebook(Object.assign({ name }, r.style)); Editor.open(nb.id);
  },
  async newFolder() {
    const n = await UI.prompt('New folder', 'New folder', 'Create'); if (!n) return;
    if (this.filter !== 'all') this.setFilter('all');
    await this.createFolder(n); this.render();
  },

  async moreMenu(anchor) {
    const s = Settings.v.sort;
    const items = [
      { head: 'Sort by' },
      { label: 'Last modified', act: 's:recent', check: s === 'recent' },
      { label: 'Name', act: 's:name', check: s === 'name' },
      { label: 'Date created', act: 's:created', check: s === 'created' },
      { sep: 1 },
      { label: 'New folder', icon: 'folder', act: 'folder' },
      { label: 'Import PDF', icon: 'pdf', act: 'pdf' },
      { label: 'Backup & restore', icon: 'download', act: 'backup' },
      { label: 'Settings', icon: 'settings', act: 'set' },
    ];
    if (this.filter === 'trash' && this.items.some(i => i.trashed)) items.push({ sep: 1 }, { label: 'Empty trash', icon: 'trash', act: 'empty', danger: true });
    const a = await UI.menu(anchor, items);
    if (!a) return;
    if (a.startsWith('s:')) { Settings.v.sort = a.slice(2); Settings.save(); this.render(); }
    if (a === 'folder') this.newFolder();
    if (a === 'pdf') $('#pdfInput').click();
    if (a === 'backup' || a === 'set') openSettings();
    if (a === 'empty' && await UI.confirm('Empty trash?', 'Everything in the trash will be deleted forever.')) { for (const it of this.items.filter(i => i.trashed)) await this.destroy(it); this.render(); }
  },
};
