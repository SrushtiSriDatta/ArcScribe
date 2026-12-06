// Full tool settings panel (opens from the sliders button, or by tapping the active tool again)
const PEN_TYPES = [['natural', 'Natural', 'pen'], ['ball', 'Ball', 'highlighter'], ['calli', 'Calligraphy', 'lasso'], ['fountain', 'Fountain', 'pen'], ['pencil', 'Pencil', 'edit'], ['marker', 'Marker', 'highlighter'], ['water', 'Watercolor', 'palette']];
const PEN_TYPE_ICONS = {
  natural: '<path d="M14 4l6 6-9.5 9.5H5v-5.5z"/><path d="M12.5 5.5l6 6"/>',
  ball: '<path d="M15 3l6 6-11 11-6 1 1-6z"/><circle cx="7" cy="17" r="1"/>',
  calli: '<path d="M12 3l7 7-4 4-3 7-3-7-4-4z"/><path d="M12 10v6"/>',
  fountain: '<path d="M12 3c3 3 5 6 5 9l-5 9-5-9c0-3 2-6 5-9z"/><path d="M12 12v9"/>',
  pencil: '<path d="M16 3l5 5L9 20H4v-5z"/><path d="M14 5l5 5"/>',
  marker: '<rect x="8" y="3" width="8" height="12" rx="2"/><path d="M9 15l-1 6h8l-1-6"/>',
  water: '<path d="M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z"/>',
};
const TOOL_TITLES = { pen: 'Pen', hl: 'Highlighter', eraser: 'Eraser', shape: 'Shapes' };

const PenPanel = {
  open(tool) {
    const S = Settings.v, cfg = S[tool], ov = UI.overlay;
    ov.className = 'overlay'; ov.innerHTML = '';
    const p = document.createElement('div'); p.className = 'penpanel'; ov.appendChild(p);
    UI.closeFn = () => Editor.renderToolOpts();
    ov.onpointerdown = e => { if (e.target === ov) UI.close(); };
    const save = () => { Settings.save(); Editor.renderToolOpts(); draw(); };
    const toggle = (label, key, tip, obj = cfg) => `<div class="pp-row"><div class="l">${label}${tip ? `<span class="i" title="${esc(tip)}">${icon('info')}</span>` : ''}</div><button class="toggle ${obj[key] ? 'on' : ''}" data-tg="${key}"></button></div>`;
    const stepper = (label, key, tip) => `<div class="pp-row"><div class="l">${label}${tip ? `<span class="i" title="${esc(tip)}">${icon('info')}</span>` : ''}</div><div class="stepper"><button data-st="${key}" data-d="-1">−</button><span id="v_${key}">${cfg[key] || 0}</span><button data-st="${key}" data-d="1">+</button></div></div>`;
    const ranges = { pen: [0.6, 12, 0.2], hl: [6, 44, 1], eraser: [4, 70, 1], shape: [0.6, 12, 0.2] }[tool];
    let html = `<div class="pp-head">${TOOL_TITLES[tool]}<button class="ib" id="ppX">${icon('close')}</button></div>`;
    if (tool !== 'eraser') html += `<div class="pp-prev"><canvas id="ppPrev"></canvas></div>`;
    if (tool === 'pen') html += `<div class="pp-types">${PEN_TYPES.map(([k, l]) => `<button class="pp-type ${cfg.br === k ? 'active' : ''}" data-br="${k}"><svg viewBox="0 0 24 24">${PEN_TYPE_ICONS[k]}</svg>${l}</button>`).join('')}</div>`;
    if (tool === 'eraser') html += `<div class="pp-row"><div class="l">Mode</div><div class="seg" id="ppMode"><button data-m="stroke" class="${cfg.mode === 'stroke' ? 'active' : ''}">Whole stroke</button><button data-m="precise" class="${cfg.mode === 'precise' ? 'active' : ''}">Precise</button></div></div>`;
    if (tool === 'shape') html += `<div class="pp-row"><div class="l">Shape</div><div class="seg" id="ppKind">${['line', 'arrow', 'rect', 'circle', 'triangle'].map(k => `<button data-k="${k}" class="${cfg.k === k ? 'active' : ''}">${icon(k)}</button>`).join('')}</div></div>`;
    html += `<div class="pp-row"><div class="l">${tool === 'eraser' ? 'Size' : 'Thickness'}</div><div class="pp-val" id="ppW">${fmt(cfg.w)}</div></div>
      <div class="pp-slider"><button id="ppMinus">−</button><input type="range" id="ppRange" min="${ranges[0]}" max="${ranges[1]}" step="${ranges[2]}" value="${cfg.w}"><button id="ppPlus">+</button></div>`;
    if (tool === 'pen') {
      html += `<div class="pp-row"><div class="l">Line type</div><div class="seg" id="ppDash">${[['', 'solid'], ['dashed', 'dashed'], ['dotted', 'dotted']].map(([v, ic]) => `<button data-d="${v}" class="${(cfg.dash || '') === v ? 'active' : ''}">${icon(ic)}</button>`).join('')}</div></div>`;
      html += toggle('Hold to draw shape', 'hold', 'Draw a shape and keep the pen still for a moment: it turns into a clean line, arrow, rectangle, circle or triangle.');
      html += toggle('Scribble to erase', 'scribble', 'Scribble back and forth over ink to erase it.');
      html += toggle('Circle to lasso', 'circle', 'Draw a closed circle, then tap Select to pick up what is inside.');
      if (cfg.br === 'natural') html += stepper('Pressure sensitivity', 'ps', 'How much harder pressure makes the line thicker. 0 = always the same width.');
      html += stepper('Stabilization', 'stab', 'Smooths shaky lines. Higher = smoother but follows the pen a little behind.');
    }
    if (tool === 'hl') {
      html += toggle('Straight lines', 'straight', 'Highlighter always draws a straight line from where you start to where you lift.');
      html += toggle('Hold to draw shape', 'hold', 'Hold still at the end of a stroke to turn it into a shape.');
      html += stepper('Stabilization', 'stab', 'Smooths shaky lines.');
    }
    if (tool === 'eraser') html += toggle('Erase highlighter only', 'hlOnly', 'The eraser leaves pen ink alone.');
    if (tool !== 'eraser') {
      const list = tool === 'hl' ? S.hl.favs : S.pen.favs;
      html += `<div class="pp-row"><div class="l">Color</div><label class="ib" title="Add color">${icon('plus')}<input type="color" id="ppAdd" value="${cfg.c}" style="position:absolute;opacity:0;width:0;height:0"></label></div>
        <div class="pp-colors">${list.map(c => `<button class="sw ${c === cfg.c ? 'active' : ''}" style="background:${c}" data-c="${c}" title="Long-press to remove"></button>`).join('')}</div>`;
    }
    p.innerHTML = html;
    // place under the quick bar, centred
    const qb = $('#quickbar').getBoundingClientRect(), pw = p.offsetWidth;
    p.style.top = Math.max(70, (qb.bottom || 120) + 8) + 'px';
    p.style.left = clamp((qb.width ? qb.left + qb.width / 2 : innerWidth / 2) - pw / 2, 12, innerWidth - pw - 12) + 'px';

    $('#ppX', p).onclick = () => UI.close();
    const rg = $('#ppRange', p);
    const setW = v => {
      v = clamp(Math.round(v / ranges[2]) * ranges[2], ranges[0], ranges[1]); v = Math.round(v * 10) / 10;
      const i = (cfg.sizes || []).findIndex(x => Math.abs(x - cfg.w) < 0.01); if (i >= 0) cfg.sizes[i] = v;
      cfg.w = v; rg.value = v; $('#ppW', p).textContent = fmt(v); save();
    };
    rg.oninput = () => setW(+rg.value);
    $('#ppMinus', p).onclick = () => setW(cfg.w - ranges[2] * (tool === 'pen' || tool === 'shape' ? 1 : 2));
    $('#ppPlus', p).onclick = () => setW(cfg.w + ranges[2] * (tool === 'pen' || tool === 'shape' ? 1 : 2));
    $$('[data-br]', p).forEach(b => b.onclick = () => { cfg.br = b.dataset.br; save(); this.open(tool); });
    $$('#ppDash button', p).forEach(b => b.onclick = () => { cfg.dash = b.dataset.d; $$('#ppDash button', p).forEach(x => x.classList.toggle('active', x === b)); save(); });
    $$('#ppMode button', p).forEach(b => b.onclick = () => { cfg.mode = b.dataset.m; $$('#ppMode button', p).forEach(x => x.classList.toggle('active', x === b)); save(); });
    $$('#ppKind button', p).forEach(b => b.onclick = () => { cfg.k = b.dataset.k; $$('#ppKind button', p).forEach(x => x.classList.toggle('active', x === b)); save(); });
    $$('[data-tg]', p).forEach(b => b.onclick = () => { const k = b.dataset.tg; cfg[k] = !cfg[k]; b.classList.toggle('on', cfg[k]); save(); });
    $$('[data-st]', p).forEach(b => b.onclick = () => { const k = b.dataset.st; cfg[k] = clamp((cfg[k] || 0) + (+b.dataset.d), 0, 10); $('#v_' + k, p).textContent = cfg[k]; save(); });
    const favs = tool === 'hl' ? S.hl.favs : S.pen.favs;
    $$('[data-c]', p).forEach(b => {
      let lp;
      b.onpointerdown = () => { lp = setTimeout(() => { lp = 'done'; if (favs.length > 1) { favs.splice(favs.indexOf(b.dataset.c), 1); Settings.save(); this.open(tool); Editor.renderToolOpts(); } }, 600); };
      b.onpointerup = b.onpointerleave = () => { if (lp !== 'done') clearTimeout(lp); };
      b.onclick = () => { if (lp === 'done') return; cfg.c = b.dataset.c; $$('[data-c]', p).forEach(x => x.classList.toggle('active', x === b)); save(); };
    });
    const add = $('#ppAdd', p);
    if (add) add.onchange = () => { const c = add.value; if (!favs.includes(c)) { favs.push(c); if (favs.length > 12) favs.shift(); } cfg.c = c; save(); this.open(tool); };
    const draw = () => {
      const c = $('#ppPrev', p); if (!c) return;
      const d = devicePixelRatio || 1, W = c.clientWidth, H = c.clientHeight; c.width = W * d; c.height = H * d;
      const ctx = c.getContext('2d'); ctx.scale(d, d);
      if (tool === 'shape') { drawShape(ctx, { k: cfg.k, x1: W / 2 - 60, y1: 22, x2: W / 2 + 60, y2: H - 22, c: cfg.c, w: cfg.w }); return; }
      const st = Editor.newStroke(tool); st.p = [];
      for (let i = 0; i <= 60; i++) { const t = i / 60; st.p.push(30 + t * (W - 60), H / 2 + Math.sin(t * Math.PI * 2) * H * 0.26, 0.15 + 0.8 * Math.sin(t * Math.PI)); }
      if (tool === 'hl' && cfg.straight) st.p = [30, H / 2, .5, W - 30, H / 2, .5];
      drawStroke(ctx, st, false);
    };
    requestAnimationFrame(draw);
  },
};
function fmt(v) { return Math.round(v * 10) / 10; }
