// App start-up and global wiring
function applyTheme() {
  const t = Settings.v.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#111318' : '#f4f5f7';
}

async function openSettings() {
  let est = null; try { est = await navigator.storage.estimate(); } catch (e) {}
  let persisted = false; try { persisted = await navigator.storage.persisted(); } catch (e) {}
  const mb = n => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : (n / 1e6).toFixed(1) + ' MB';
  const T = Settings.v.theme;
  await UI.dialog(`<h3>Settings</h3>
    <div class="setrow"><div>Theme</div><div class="seg" id="thSeg">
      ${[['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button data-v="${v}" class="${v === T ? 'active' : ''}">${l}</button>`).join('')}</div></div>
    <div class="setrow"><div><div>Draw with finger</div><div class="d">Off: fingers scroll and pinch-zoom, only the stylus writes (palm rejection).</div></div><button class="toggle ${Settings.v.finger ? 'on' : ''}" id="fgT"></button></div>
    <div class="setrow"><div style="flex:1"><div>Storage</div><div class="d">${est ? `${mb(est.usage || 0)} used of ${mb(est.quota || 0)} available on this device` : 'Unknown'}${persisted ? ' · protected from auto-cleanup' : ''}</div>
      ${est ? `<div class="bar"><i style="width:${Math.max(1, Math.min(100, (est.usage / est.quota) * 100))}%"></i></div>` : ''}</div></div>
    <div class="setrow"><div><div>Toolbar</div><div class="d">Show, hide and reorder the drawing tools.</div></div><button class="btn" id="tbB">${icon('toolbar')}Customize</button></div>
    <div class="setrow"><div><div>Backup</div><div class="d">Save everything to one file, or restore from a backup file.</div></div>
      <div style="display:flex;gap:6px"><button class="btn" id="bkB">${icon('download')}Backup</button><button class="btn" id="rsB">${icon('upload')}Restore</button></div></div>
    <p style="margin:16px 0 0;font-size:12.5px">ArcScribe · free and offline. Your notes stay on this device. Uninstalling the app deletes them, so keep a backup.</p>
    <div class="actions"><button class="btn primary" data-x>Done</button></div>`, (m, done) => {
    $$('#thSeg button', m).forEach(b => b.onclick = () => { Settings.v.theme = b.dataset.v; Settings.save(); applyTheme(); $$('#thSeg button', m).forEach(x => x.classList.toggle('active', x === b)); });
    $('#fgT', m).onclick = e => { Settings.v.finger = !Settings.v.finger; Settings.save(); e.currentTarget.classList.toggle('on', Settings.v.finger); Editor.updateFinger(); };
    $('#bkB', m).onclick = () => { done(); IO.backup(); };
    $('#tbB', m).onclick = () => { done(); Editor.customizeToolbar(); };
    $('#rsB', m).onclick = () => { done(); $('#restoreInput').click(); };
    $('[data-x]', m).onclick = () => done();
  });
}

async function start() {
  Settings.load(); applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  UI.init(); hydrateIcons();
  await DB.open(); await Lib.load(); Lib.render();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}

  // home
  $('#newBtn').onclick = e => Lib.newMenu(e.currentTarget);
  $('#homeMore').onclick = e => Lib.moreMenu(e.currentTarget);
  $('#settingsBtn').onclick = openSettings;
  $('#navSettings').onclick = openSettings;
  $('#navPdf').onclick = () => $('#pdfInput').click();
  $('#homeBack').onclick = () => Lib.up();
  $$('.flt').forEach(b => b.onclick = () => Lib.setFilter(b.dataset.f));
  const sp = $('#searchPill'), si = $('#libSearch');
  $('#searchBtn').onclick = () => { const open = !sp.classList.contains('open'); sp.classList.toggle('open', open); if (open) si.focus(); else { si.value = ''; Lib.query = ''; Lib.render(); } };
  si.oninput = () => { Lib.query = si.value; Lib.render(); };

  // files
  $('#pdfInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) IO.importPdfNotebook(f); };
  $('#pdfAppendInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) Editor.appendPdf(f); };
  $('#imgInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) Editor.insertImage(f).catch(() => UI.toast('Could not load that image')); };
  $('#restoreInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) IO.restore(f); };

  // editor
  Editor.bind();
  $('#backBtn').onclick = () => Editor.close();
  $('#sidebarBtn').onclick = () => Editor.toggleSidebar();
  $('#sbClose').onclick = () => Editor.toggleSidebar(false);
  $('#overviewBtn').onclick = () => Editor.overview();
  $('#addPageBtn').onclick = () => Editor.addPage(Editor.cur);
  $('#tplBtn').onclick = () => { const p = Editor.list[Editor.cur]; if (p.pdf) UI.toast('PDF pages keep their own background'); else Editor.changeTemplate(p); };
  $('#layoutBtn').onclick = () => Editor.layoutDialog();
  $('#undoBtn').onclick = () => Editor.undo();
  $('#redoBtn').onclick = () => Editor.redo();
  $('#fingerBtn').onclick = () => Editor.toggleFinger();
  $('#collapseBtn').onclick = () => Editor.collapse(true);
  $('#expandBtn').onclick = () => Editor.collapse(false);
  $('#readBtn').onclick = () => Editor.toggleRead();
  $('#edMenuBtn').onclick = e => Editor.moreMenu(e.currentTarget);
  $('#prevPage').onclick = () => Editor.scrollToPage(Editor.cur - 1, true);
  $('#nextPage').onclick = () => Editor.scrollToPage(Editor.cur + 1, true);
  $('#pagePill').onclick = () => Editor.goToPage();
  $('#zoomPill').onclick = async e => {
    const a = await UI.menu(e.currentTarget, [{ head: 'Zoom' }, { label: 'Fit width', act: 'fit' }, { label: '100%', act: '1' }, { label: '150%', act: '1.5' }, { label: '200%', act: '2' }]);
    if (a) Editor.setZoom(a === 'fit' ? Editor.fitZoom() : +a);
  };
  $('#findBtn').onclick = () => { const p = $('#findPanel'); p.classList.toggle('hidden'); if (!p.classList.contains('hidden')) $('#findInput').focus(); };
  $('#findInput').oninput = e => Editor.find(e.target.value);
  document.addEventListener('keydown', e => Editor.keys(e));

  // save when the app is hidden / closed
  document.addEventListener('visibilitychange', () => { if (document.hidden) { Editor.commitText(); Editor.flush(); } });
  addEventListener('pagehide', () => Editor.flush());

  // Android back button: close dialogs, leave the notebook, go up a folder, then exit
  const goBack = () => {
    if (!$('#overlay').classList.contains('hidden')) { UI.close(); return true; }
    if (Editor.edit) { Editor.commitText(); return true; }
    if ($('#editor').classList.contains('active')) { Editor.close(); return true; }
    if (document.querySelector('.overview')) { Editor._ovClose && Editor._ovClose(); return true; }
    if (Editor.nb && $('#sidebar').classList.contains('open')) { Editor.toggleSidebar(false); return true; }
    if (Lib.query) { Lib.query = ''; $('#libSearch').value = ''; $('#searchPill').classList.remove('open'); Lib.render(); return true; }
    if (Lib.up()) return true;
    return false;
  };
  const Cap = window.Capacitor, native = Cap && Cap.isNativePlatform && Cap.isNativePlatform();
  if (native && Cap.Plugins.App) {
    Cap.Plugins.App.addListener('backButton', () => { if (!goBack()) Cap.Plugins.App.exitApp(); });
    Cap.Plugins.App.addListener('pause', () => { Editor.commitText(); Editor.flush(); });
  } else {
    history.pushState({ a: 1 }, '');
    addEventListener('popstate', () => { if (goBack()) history.pushState({ a: 1 }, ''); else history.back(); });
  }

  if (!native && 'serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();
