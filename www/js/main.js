// App start-up and global wiring
function applyTheme() {
  const t = Settings.v.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0b1220' : '#ffffff';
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

  // library
  $('#newBtn').onclick = e => Lib.newMenu(e.currentTarget);
  $('#sortBtn').onclick = e => Lib.sortMenu(e.currentTarget);
  $('#settingsBtn').onclick = openSettings;
  $('#libSearch').oninput = e => { Lib.query = e.target.value; Lib.render(); };
  $$('#emptyLib [data-act]').forEach(b => b.onclick = () => ({ newNotebook: () => Lib.newNotebook(), newFolder: () => Lib.newFolder(), importPdf: () => $('#pdfInput').click() })[b.dataset.act]());

  // files
  $('#pdfInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) IO.importPdfNotebook(f); };
  $('#pdfAppendInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) Editor.appendPdf(f); };
  $('#imgInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) Editor.insertImage(f).catch(() => UI.toast('Could not load that image')); };
  $('#restoreInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) IO.restore(f); };

  // editor
  Editor.bind();
  $('#backBtn').onclick = () => Editor.close();
  $('#sidebarBtn').onclick = () => Editor.toggleSidebar();
  $('#sbAdd').onclick = () => Editor.addPage(Editor.cur);
  $('#addPageFab').onclick = () => Editor.addPage();
  $('#nbTitle').onclick = async () => { const n = await UI.prompt('Rename notebook', Editor.nb.name); if (n) { Editor.nb.name = n; await Lib.save(Editor.nb); $('#nbTitle').textContent = n; } };
  $('#fingerBtn').onclick = () => Editor.toggleFinger();
  $('#edMenuBtn').onclick = e => Editor.moreMenu(e.currentTarget);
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
    if (Lib.query) { Lib.query = ''; $('#libSearch').value = ''; Lib.render(); return true; }
    if (Lib.folder) { Lib.folder = Lib.byId(Lib.folder)?.parent || null; Lib.render(); return true; }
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
