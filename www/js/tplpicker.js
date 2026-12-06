// Notewise-style template sheet: paper color, density, line width, size and template gallery
const SIZE_PX = { a4: '2480 x 3508', letter: '2550 x 3300', a5: '1748 x 2480', a3: '3508 x 4961', square: '2700 x 2700', wide: '1920 x 1080' };

// size key + orientation -> page width/height in page units
function sizeDims(size, orient) {
  const s = PAGE_SIZES.find(x => x[0] === size) || PAGE_SIZES[0];
  let w = s[2], h = s[3];
  if (size !== 'square' && size !== 'wide' && orient === 'landscape') [w, h] = [h, w];
  return [w, h];
}
function sizeOfPage(p) {
  const a = Math.min(p.w, p.h), b = Math.max(p.w, p.h);
  const m = PAGE_SIZES.find(s => Math.abs(Math.min(s[2], s[3]) - a) < 3 && Math.abs(Math.max(s[2], s[3]) - b) < 3);
  return m ? m[0] : 'a4';
}
// a new page that follows a style {tpl, paper, dens, lw, size, orient, bgImg}
function styledPage(nb, section, order, st) {
  const [w, h] = sizeDims(st.size || 'a4', st.orient);
  const p = makePage(nb, section, order, st.tpl, st.paper, 'portrait');
  p.w = w; p.h = h; p.dens = st.dens || 5; p.lw = st.lw || 5; if (st.bgImg) p.bgImg = st.bgImg;
  return p;
}
function styleOf(p) { return { tpl: p.tpl, paper: p.paper, dens: p.dens || 5, lw: p.lw || 5, size: sizeOfPage(p), orient: p.w > p.h ? 'landscape' : 'portrait', bgImg: p.bgImg || null }; }
function defaultStyle() { const v = Settings.v; return { tpl: v.tpl, paper: v.paper, dens: v.dens || 5, lw: v.lw || 5, size: v.size || 'a4', orient: v.orient || 'portrait', bgImg: v.bgImg || null }; }

const TemplatePicker = {
  // mode 'apply' (inside a note) or 'create' (new note). Resolves to {style, scope} or null.
  open(start, mode = 'apply') {
    const st = Object.assign({}, start);
    let tab = st.bgImg ? 'custom' : 'built', collapsed = new Set(Settings.v.tplCollapsed || []);
    return new Promise(resolve => {
      UI.dialog('<div id="tp"></div>', (m, done) => {
        m.classList.add('tplmodal');
        const finish = v => { done(v); };
        UI.closeFn = () => resolve(null);
        const render = () => {
          const host = $('#tp', m);
          const sizeOpts = PAGE_SIZES.map(([k, l]) => `<option value="${k}" ${k === st.size ? 'selected' : ''}>Size: ${l} (${SIZE_PX[k]})</option>`).join('');
          host.innerHTML = `
            <div class="tp-head">Template<button class="ib" data-x>${icon('close')}</button></div>
            <div class="tp-tabs">
              <button class="tp-tab ${tab === 'built' ? 'active' : ''}" data-tab="built">${tab === 'built' ? icon('check') : ''}Built-in</button>
              <button class="tp-tab ${tab === 'custom' ? 'active' : ''}" data-tab="custom">${tab === 'custom' ? icon('check') : ''}Custom</button>
              <select class="tp-size" id="tpSize">${sizeOpts}</select>
              ${st.size === 'square' || st.size === 'wide' ? '' : `<div class="seg tp-or"><button data-o="portrait" class="${st.orient !== 'landscape' ? 'active' : ''}" title="Portrait">▯</button><button data-o="landscape" class="${st.orient === 'landscape' ? 'active' : ''}" title="Landscape">▭</button></div>`}
            </div>
            <div class="tp-papers">${Object.entries(PAPERS).filter(([, P]) => !P.hidden).map(([k, P]) => `<button class="tp-paper ${k === st.paper ? 'active' : ''}" data-p="${k}" title="${P.name}" style="background:${P.bg}"></button>`).join('')}</div>
            ${tab === 'built' ? `
            <div class="tp-sl"><span>Density</span><input type="range" min="1" max="10" step="1" value="${st.dens}" id="tpD"><b id="tpDv">${st.dens}</b></div>
            <div class="tp-sl"><span>Line width</span><input type="range" min="1" max="10" step="1" value="${st.lw}" id="tpL"><b id="tpLv">${st.lw}</b></div>
            ${TEMPLATE_GROUPS.map(([g, list]) => `
              <div class="tp-group"><button class="tp-gh" data-g="${g}">${g}${list.some(([k]) => k === st.tpl) && !st.bgImg ? '<i class="tp-dot"></i>' : ''}<span class="grow"></span>${icon(collapsed.has(g) ? 'down' : 'up')}</button>
              ${collapsed.has(g) ? '' : `<div class="tp-grid">${list.map(([k, l]) => `<button class="tp-item ${k === st.tpl && !st.bgImg ? 'active' : ''}" data-t="${k}"><span class="tp-th" data-th="${k}"></span><span class="tp-l">${l}</span></button>`).join('')}</div>`}</div>`).join('')}` : `
            <p class="tp-note">Use any picture as the page background, such as a planner, a worksheet or a photo of your own template.</p>
            <div class="tp-grid">
              <button class="tp-item" id="tpAdd"><span class="tp-th tp-addth">${icon('plus')}</span><span class="tp-l">Add image</span></button>
              ${(Settings.v.customTpls || []).map(b => `<button class="tp-item ${st.bgImg === b ? 'active' : ''}" data-img="${b}"><span class="tp-th" data-ith="${b}"></span><span class="tp-l">Custom</span></button>`).join('')}
            </div>`}
            <div class="tp-foot">
              <div class="tp-apply"><button class="tp-go" id="tpGo">${mode === 'create' ? 'Create note' : 'Apply to current page'}</button>${mode === 'create' ? '' : `<span class="tp-div"></span><button class="tp-more" id="tpMore">${icon('up')}</button>`}</div>
            </div>`;
          // thumbnails
          const [pw, ph] = sizeDims(st.size, st.orient);
          $$('[data-th]', host).forEach(el => {
            const c = document.createElement('canvas'), sc = 124 / pw; c.width = 124 * 2; c.height = Math.round(ph * sc) * 2;
            const ctx = c.getContext('2d'); ctx.scale(sc * 2, sc * 2); drawPaperBg(ctx, { tpl: el.dataset.th, paper: st.paper, dens: st.dens, lw: st.lw, w: pw, h: ph }, sc * 2);
            el.appendChild(c);
          });
          $$('[data-ith]', host).forEach(async el => {
            const rec = await DB.get('blobs', el.dataset.ith); if (!rec) return;
            const img = document.createElement('img'); img.src = URL.createObjectURL(rec.data); el.appendChild(img);
          });
          host.querySelectorAll('.tp-th').forEach(el => { el.style.aspectRatio = `${pw}/${ph}`; });
          // events
          $('[data-x]', host).onclick = () => finish(null);
          $$('[data-tab]', host).forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
          $('#tpSize', host).onchange = e => { st.size = e.target.value; render(); };
          $$('[data-o]', host).forEach(b => b.onclick = () => { st.orient = b.dataset.o; render(); });
          $$('[data-p]', host).forEach(b => b.onclick = () => { st.paper = b.dataset.p; render(); });
          const sl = (id, key, lab) => { const r = $(id, host); if (!r) return; r.oninput = () => { $(lab, host).textContent = r.value; }; r.onchange = () => { st[key] = +r.value; render(); }; };
          sl('#tpD', 'dens', '#tpDv'); sl('#tpL', 'lw', '#tpLv');
          $$('[data-g]', host).forEach(b => b.onclick = () => { const g = b.dataset.g; collapsed.has(g) ? collapsed.delete(g) : collapsed.add(g); Settings.v.tplCollapsed = [...collapsed]; Settings.save(); render(); });
          $$('[data-t]', host).forEach(b => b.onclick = () => { st.tpl = b.dataset.t; st.bgImg = null; render(); });
          $$('[data-img]', host).forEach(b => {
            b.onclick = () => { st.bgImg = b.dataset.img; render(); };
            b.oncontextmenu = async e => { e.preventDefault(); if (await UI.confirm('Remove this custom template?', 'Pages already using it keep it.', 'Remove')) { Settings.v.customTpls = Settings.v.customTpls.filter(x => x !== b.dataset.img); Settings.save(); } };
          });
          const add = $('#tpAdd', host);
          if (add) add.onclick = () => {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = async () => {
              const f = inp.files[0]; if (!f) return;
              const id = uid(); await DB.put('blobs', { id, data: f, type: f.type });
              Settings.v.customTpls = [id, ...(Settings.v.customTpls || [])]; Settings.save();
              st.bgImg = id; render();
            };
            inp.click();
          };
          $('#tpGo', host).onclick = () => finish({ style: Object.assign({}, st), scope: 'page' });
          const more = $('#tpMore', host);
          if (more) more.onclick = async e => {
            const a = await UI.menu(e.currentTarget, [
              { head: 'Apply to' },
              { label: 'Current page', icon: 'template', act: 'page' },
              { label: 'All pages in this section', icon: 'sections', act: 'section' },
              { label: 'Whole note', icon: 'book', act: 'note' },
              { sep: 1 },
              { label: 'Use for new notes', icon: 'star', act: 'default' },
            ]);
            // the menu closed our sheet; reopen if nothing was chosen
            if (!a) { TemplatePicker.open(st, mode).then(resolve); return; }
            resolve({ style: Object.assign({}, st), scope: a });
          };
        };
        render();
      }).then(v => { if (v !== undefined) resolve(v); });
    });
  },
};
