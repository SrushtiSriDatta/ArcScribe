// Import / export: PDF in, PDF/PNG out, full backup & restore
const safeName = s => (s || 'ArcScribe').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'ArcScribe';

const IO = {
  async download(blob, name) {
    const Cap = window.Capacitor;
    if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) {
      // Android app: write the file, then open the share sheet (Save to Files, Drive, WhatsApp…)
      const data = (await this.blobToDataUrl(blob)).split(',')[1];
      const r = await Cap.Plugins.Filesystem.writeFile({ path: name, data, directory: 'CACHE' });
      try { await Cap.Plugins.Share.share({ title: name, files: [r.uri], dialogTitle: 'Save or share ' + name }); } catch (e) { /* user closed the share sheet */ }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  },

  // Turn a PDF file into pages (one page per PDF page). Returns saved pages.
  async pdfToPages(file, nbId, sectionId, startOrder = 0) {
    const b = UI.busy('Reading PDF…');
    try {
      const id = uid();
      await DB.put('blobs', { id, data: file, type: 'application/pdf' });
      const doc = await PdfCache.get(id);
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 96 / 72 });
        pages.push({ id: uid(), nb: nbId, section: sectionId, order: startOrder + n, tpl: 'blank', paper: 'white', w: Math.round(vp.width), h: Math.round(vp.height), objects: [], pdf: { b: id, n }, updated: Date.now() });
        if (n % 20 === 0) b.set(`Reading PDF… ${n} / ${doc.numPages}`);
      }
      await DB.putMany('pages', pages);
      b.done(); return pages;
    } catch (e) {
      console.error(e); b.done(); UI.toast('Could not open this PDF'); return null;
    }
  },

  async importPdfNotebook(file) {
    const name = file.name.replace(/\.pdf$/i, '');
    let made = null;
    const nb = await Lib.createNotebook({ name, color: COVER_COLORS[Math.floor(Math.random() * COVER_COLORS.length)], tpl: Settings.v.tpl, paper: Settings.v.paper }, () => []);
    made = await this.pdfToPages(file, nb.id, nb.sections[0].id, 0);
    if (!made) { await Lib.remove(nb); Lib.render(); return; }
    Editor.open(nb.id);
  },

  async exportPdf(nbId, sectionId) {
    const nb = Lib.byId(nbId); if (!nb) return;
    let pages = await DB.pagesOf(nbId);
    const secOrder = nb.sections.map(s => s.id);
    pages = pages.filter(p => !sectionId || p.section === sectionId)
      .sort((a, b) => (secOrder.indexOf(a.section) - secOrder.indexOf(b.section)) || (a.order - b.order));
    if (!pages.length) return UI.toast('No pages to export');
    const bz = UI.busy('Preparing PDF…');
    try {
      const { jsPDF } = window.jspdf; let doc = null;
      const c = document.createElement('canvas');
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i]; bz.set(`Exporting page ${i + 1} of ${pages.length}…`);
        await renderPageFull(c, p, 2);
        const W = p.w * 0.75, H = p.h * 0.75, o = W > H ? 'l' : 'p';
        if (!doc) doc = new jsPDF({ orientation: o, unit: 'pt', format: [W, H], compress: true });
        else doc.addPage([W, H], o);
        doc.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, H, undefined, 'FAST');
      }
      const sec = sectionId ? ' - ' + nb.sections.find(s => s.id === sectionId).name : '';
      bz.done(); await this.download(doc.output('blob'), safeName(nb.name + sec) + '.pdf');
    } catch (e) { console.error(e); bz.done(); UI.toast('Export failed'); }
  },

  async exportPng(page, name) {
    const c = document.createElement('canvas'); await renderPageFull(c, page, 2);
    c.toBlob(b => this.download(b, safeName(name) + '.png'), 'image/png');
  },

  blobToDataUrl(b) { return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); },

  async backup() {
    await Editor.flush();
    const bz = UI.busy('Creating backup…');
    try {
      const items = await DB.all('items'), pages = await DB.all('pages'), blobs = await DB.all('blobs');
      const bl = [];
      for (const b of blobs) bl.push({ id: b.id, type: b.type, data: await this.blobToDataUrl(b.data) });
      const json = JSON.stringify({ app: 'ArcScribe', version: 1, date: new Date().toISOString(), items, pages, blobs: bl });
      const d = new Date().toISOString().slice(0, 10);
      bz.done(); await this.download(new Blob([json], { type: 'application/json' }), `ArcScribe backup ${d}.json`);
    } catch (e) { console.error(e); bz.done(); UI.toast('Backup failed'); }
  },

  async restore(file) {
    const bz = UI.busy('Restoring backup…');
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'ArcScribe') throw new Error('not a backup');
      const blobs = [];
      for (const b of data.blobs || []) blobs.push({ id: b.id, type: b.type, data: await (await fetch(b.data)).blob() });
      await DB.putMany('blobs', blobs);
      await DB.putMany('pages', data.pages || []);
      await DB.putMany('items', data.items || []);
      await Lib.load(); Lib.folder = null; Lib.render();
      bz.done(); UI.toast(`Restored ${(data.items || []).length} notebooks & folders`);
    } catch (e) { console.error(e); bz.done(); UI.toast('That file is not an ArcScribe backup'); }
  },
};
