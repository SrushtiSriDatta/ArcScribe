// IndexedDB storage — no size limits beyond the device's free space.
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('arcscribe', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('items', { keyPath: 'id' });
        const p = d.createObjectStore('pages', { keyPath: 'id' });
        p.createIndex('nb', 'nb');
        d.createObjectStore('blobs', { keyPath: 'id' });
      };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  _req(store, mode, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, mode);
      const st = tx.objectStore(store);
      const rq = fn(st);
      tx.oncomplete = () => res(rq ? rq.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  },
  get(store, id) { return this._req(store, 'readonly', s => s.get(id)); },
  put(store, obj) { return this._req(store, 'readwrite', s => s.put(obj)); },
  del(store, id) { return this._req(store, 'readwrite', s => s.delete(id)); },
  all(store) { return this._req(store, 'readonly', s => s.getAll()); },
  pagesOf(nb) { return this._req('pages', 'readonly', s => s.index('nb').getAll(nb)); },
  putMany(store, list) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, 'readwrite');
      const st = tx.objectStore(store);
      list.forEach(o => st.put(o));
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
  delMany(store, ids) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, 'readwrite');
      const st = tx.objectStore(store);
      ids.forEach(id => st.delete(id));
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
    });
  },
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// Settings live in localStorage (small).
const Settings = {
  _d: {
    theme: 'system', sort: 'recent', finger: false,
    tpl: 'lined', paper: 'white',
    pen: { c: '#111827', w: 2.5, br: 'natural', ps: 5, stab: 2, dash: '', hold: false, scribble: false, circle: false, sizes: [1.5, 2.5, 4],
      favs: ['#111827', '#ffffff', '#dc2626', '#22d3ee', '#f97316', '#9333ea', '#2563eb', '#16a34a', '#facc15'] },
    hl: { c: '#fde047', w: 18, sizes: [12, 18, 28], straight: false, hold: false, stab: 0, favs: ['#fde047', '#86efac', '#93c5fd', '#f9a8d4', '#fdba74'] },
    eraser: { w: 16, mode: 'stroke', sizes: [8, 16, 36], hlOnly: false },
    shape: { c: '#2563eb', w: 2.5, k: 'rect', sizes: [1.5, 2.5, 4] }, text: { c: '#111827', fs: 20, ff: 'System' },
    sticky: { c: '#fef08a' }, tape: { c: '#94a3b8', w: 30, sizes: [20, 30, 45] }, laser: { c: '#ef4444' }, tapUndo: true,
    toolbar: null, orient: 'portrait', dens: 5, lw: 5, size: 'a4', bgImg: null, customTpls: [],
  },
  v: {},
  load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem('arcscribe.settings') || '{}'); } catch (e) {}
    const d = JSON.parse(JSON.stringify(this._d));
    for (const k in s) d[k] = (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) && s[k] && typeof s[k] === 'object') ? Object.assign(d[k], s[k]) : s[k];
    this.v = d;
    if (!d.v3) { if (d.pen.br === 'ball' || !d.pen.br) d.pen.br = 'natural'; d.v3 = true; this.save(); }
  },
  save() { try { localStorage.setItem('arcscribe.settings', JSON.stringify(this.v)); } catch (e) {} },
};
