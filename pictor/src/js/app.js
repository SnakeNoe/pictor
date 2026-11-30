// App shell: settings, backgrounds, module switch, close prompt, paste and drop.
(function () {
  const PS = window.PS;
  const { $, $$, esc, toast, modal } = PS;
  const api = window.api;

  let settings = null;
  let backgrounds = [];
  const app = (PS.app = { module: 'pixel', setModule: (m) => setModule(m) });

  // Save the renderer-owned settings shortly after a change.
  let persistTimer = null;
  PS.persist = () => {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      api.setSettings({
        autosave: settings.autosave, background: settings.background, dim: settings.dim,
        surface: settings.surface, history: settings.history, favorites: settings.favorites,
        reopenLast: settings.reopenLast !== false, autoSync: settings.autoSync === true,
        planetWide: settings.planetWide !== false,
        showNames: settings.showNames === true,
      });
    }, 400);
  };

  // ---------- backgrounds and surface ----------
  function applyLook() {
    const b = backgrounds.find((x) => x.id === settings.background) || backgrounds[0];
    const body = $('#body');
    if (b) {
      body.style.backgroundColor = b.color || '#1c1c24';
      body.style.backgroundImage = b.url ? `url("${b.url.replace(/"/g, '%22')}")` : 'none';
      body.classList.toggle('pixelated', !!b.pixelated);
    }
    $('#dim').style.background = `rgba(0,0,0,${(settings.dim || 0) / 100})`;
    $('#app').classList.toggle('surface-dark', settings.surface !== 'light');
    $('#app').classList.toggle('surface-light', settings.surface === 'light');
    $$('[data-surface]').forEach((c) => c.classList.toggle('on', c.dataset.surface === (settings.surface || 'dark')));
    $('#dimRange').value = settings.dim || 0;
  }
  function renderBgGrid() {
    $('#bgGrid').innerHTML = backgrounds.map((b) => `
      <button class="bg-opt${b.id === settings.background ? ' on' : ''}" data-bg="${b.id}">
        <span class="thumb" style="background-color:${b.color || '#1c1c24'};${b.url ? `background-image:url('${b.url.replace(/'/g, '%27')}')` : ''}"></span>
        <span class="lbl">${esc(b.name)}</span>
        ${b.builtin ? '' : `<span class="rm" data-bgrm="${b.id}" role="button" aria-label="Remove background" title="Remove">×</span>`}
      </button>`).join('') + '<button class="bg-add" id="bgAdd">+ Add your own…<br><span class="small" style="color:#8d8c9c">PNG, JPG, WEBP, SVG</span></button>';
  }
  function bindBackgrounds() {
    $('#bgGrid').addEventListener('click', async (e) => {
      const rm = e.target.closest('[data-bgrm]');
      if (rm) {
        e.stopPropagation();
        const r = await api.removeBackground(rm.dataset.bgrm);
        backgrounds = r.list; settings.background = r.background;
        applyLook(); renderBgGrid();
        return;
      }
      if (e.target.closest('#bgAdd')) {
        const r = await api.addBackground();
        if (r) { backgrounds = r.list; settings.background = r.id; applyLook(); renderBgGrid(); }
        return;
      }
      const b = e.target.closest('[data-bg]');
      if (b) { settings.background = b.dataset.bg; PS.persist(); applyLook(); renderBgGrid(); }
    });
    $('#dimRange').addEventListener('input', (e) => { settings.dim = +e.target.value; applyLook(); PS.persist(); });
    $$('[data-surface]').forEach((c) => c.addEventListener('click', () => { settings.surface = c.dataset.surface; applyLook(); PS.persist(); }));
  }

  // ---------- module switch ----------
  function setModule(m) {
    app.module = m;
    const pix = m === 'pixel';
    $('#pixelStudio').classList.toggle('hidden', !pix);
    $('#starboard').classList.toggle('hidden', pix);
    $('#psMenu').classList.toggle('hidden', !pix);
    $('#sbMenu').classList.toggle('hidden', pix);
    $('#logoPixel').classList.toggle('hidden', !pix);
    $('#logoStar').classList.toggle('hidden', pix);
    $('#appName').textContent = pix ? 'Pixel Studio' : 'Starboard';
    $('#switchLabel').textContent = pix ? 'Switch to Ideas' : 'Switch to Pixel Studio';
    $('#switchBtn').classList.toggle('reverse', !pix);
    document.title = pix ? 'Pictor · Pixel Studio' : 'Pictor · Starboard';
    PS.closePopovers(null);
    if (pix) PS.pixel.renderTitle(); else { $('#projTitle').textContent = ''; PS.star.activate(); PS.star.renderTitle(); }
    PS.star.renderSyncDot();
  }

  // ---------- autosave switch ----------
  function bindAutosave() {
    const t = $('#autosaveToggle');
    t.checked = settings.autosave !== false;
    t.addEventListener('change', () => {
      settings.autosave = t.checked;
      PS.persist();
      toast(t.checked ? 'Autosave on: projects you have saved once are saved automatically' : 'Autosave off');
    });
  }

  // ---------- reopen projects on start ----------
  // Only file locations are kept in the app settings; the projects stay where the user saved them.
  function saveSession() {
    const session = {
      module: app.module,
      pixel: PS.pixel.openPaths(), pixelActive: PS.pixel.activePath(),
      star: PS.star.openPaths(), starActive: PS.star.activePath(),
    };
    settings.session = session;
    return api.setSettings({ session });
  }
  PS.saveSession = saveSession;
  async function restoreSession() {
    const s = settings.session;
    if (settings.reopenLast === false || !s) return;
    for (const fp of s.pixel || []) if (await api.fileExists(fp)) await PS.pixel.openProject(fp);
    for (const fp of s.star || []) if (await api.fileExists(fp)) await PS.star.openBoard(fp);
    if (s.pixelActive) PS.pixel.selectPath(s.pixelActive);
    if (s.starActive) PS.star.selectPath(s.starActive);
    if (s.module === 'star') setModule('star');
  }
  function bindReopen() {
    $$('[data-reopen]').forEach((c) => {
      c.checked = settings.reopenLast !== false;
      c.addEventListener('change', () => {
        settings.reopenLast = c.checked;
        $$('[data-reopen]').forEach((o) => { o.checked = c.checked; });
        PS.persist();
        toast(c.checked ? 'Pictor will reopen your saved projects next time' : 'Pictor will start empty next time');
      });
    });
  }

  // ---------- hidden menu: shared-folder auto-sync (Ctrl+Alt+Shift+S) ----------
  function openSyncMenu() {
    modal({
      title: 'Shared folder sync',
      html: `<label class="check-row"><input type="checkbox" id="autoSyncToggle" ${settings.autoSync ? 'checked' : ''}>
        <span><b>Auto-sync Starboard boards</b><br><span class="small muted">For boards saved in a shared network folder: reloads them when they are saved on the other PC, stops you from overwriting newer work, and warns when a board is open on the other PC.</span></span></label>`,
      buttons: [{ label: 'Done', value: true, primary: true }],
      onOpen: (el) => el.querySelector('#autoSyncToggle').addEventListener('change', (e) => {
        settings.autoSync = e.target.checked;
        PS.persist();
        PS.star.syncSettingChanged();
      }),
    });
  }

  // ---------- closing with unsaved work ----------
  let closing = false;
  async function onCloseRequest() {
    if (closing) return;
    closing = true;
    try {
      const dirty = [...PS.pixel.dirtyProjects().map((p) => ({ kind: 'pixel', p, name: p.name })), ...PS.star.dirtyBoards().map((p) => ({ kind: 'star', p, name: p.name }))];
      if (!dirty.length) { await saveSession(); await PS.star.releaseLocks(); api.confirmClose(); return; }
      const v = await modal({
        title: dirty.length === 1 ? `Save changes to “${dirty[0].name}”?` : `Save changes to ${dirty.length} projects?`,
        html: '<div class="small">Your changes will be lost if you don\'t save them.</div>',
        buttons: [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'no' }, { label: 'Save…', value: 'save', primary: true }],
      });
      if (!v) return;
      if (v === 'save') {
        for (const d of dirty) {
          const ok = d.kind === 'pixel' ? await PS.pixel.saveProject(d.p) : await PS.star.saveBoard(d.p);
          if (!ok) return;
        }
      }
      await saveSession();
      await PS.star.releaseLocks();
      api.confirmClose();
    } finally {
      closing = false;
    }
  }

  // ---------- paste and drop ----------
  const readAsDataURL = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(file);
  });
  function bindPasteDrop() {
    document.addEventListener('paste', async (e) => {
      if ($('#modalRoot').children.length) return;
      if (app.module === 'star') { PS.star.onPaste(e); return; }
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const item = Array.from(e.clipboardData ? e.clipboardData.items : []).find((i) => i.type.startsWith('image/'));
      if (!item) return;
      e.preventDefault();
      const file = item.getAsFile();
      if (file) await PS.pixel.newFromDataURL(await readAsDataURL(file), 'Pasted image');
    });
    const body = $('#body');
    body.addEventListener('dragover', (e) => { e.preventDefault(); body.classList.add('drop-hint'); });
    body.addEventListener('dragleave', (e) => { if (e.target === body) body.classList.remove('drop-hint'); });
    body.addEventListener('drop', async (e) => {
      e.preventDefault();
      body.classList.remove('drop-hint');
      const file = e.dataTransfer && e.dataTransfer.files[0];
      if (!file) return;
      if (/\.(pxstudio|starboard)$/i.test(file.name)) {
        const fp = api.pathForFile(file);
        if (fp) await openPath(fp);
        return;
      }
      if (app.module === 'star') {
        const paths = Array.from(e.dataTransfer.files).map((f) => api.pathForFile(f)).filter(Boolean);
        if (paths.length) await PS.star.onDropFiles(paths);
        return;
      }
      if (!file.type.startsWith('image/')) { toast('Drop an image (PNG, JPG, WEBP, BMP, GIF), a .pxstudio project or a .starboard board'); return; }
      setModule('pixel');
      await PS.pixel.newFromDataURL(await readAsDataURL(file), file.name.replace(/\.[^.]+$/, ''));
    });
  }

  async function openPath(fp) {
    if (/\.starboard$/i.test(fp)) { setModule('star'); await PS.star.openBoard(fp); }
    else { setModule('pixel'); await PS.pixel.openProject(fp); }
  }

  // ---------- start ----------
  async function start() {
    settings = await api.getSettings();
    settings.history = settings.history || [];
    settings.favorites = settings.favorites || [];
    settings.recentBoards = settings.recentBoards || [];
    settings.autoSync = settings.autoSync === true;
    backgrounds = await api.listBackgrounds();
    applyLook();
    renderBgGrid();
    bindBackgrounds();
    $('#bgPop').addEventListener('popopen', renderBgGrid);
    PS.pixel.init(settings);
    PS.star.init(settings);
    $('#switchBtn').addEventListener('click', () => setModule(app.module === 'pixel' ? 'star' : 'pixel'));
    bindAutosave();
    bindReopen();
    // Ctrl + wheel must never zoom the whole window.
    window.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    api.onCloseRequest(onCloseRequest);
    bindPasteDrop();
    document.addEventListener('keydown', (e) => {
      if ($('#modalRoot').children.length) return;
      if (e.ctrlKey && e.altKey && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); openSyncMenu(); return; }
      if (app.module === 'pixel') PS.pixel.onKey(e); else PS.star.onKey(e);
    });
    document.addEventListener('keyup', (e) => PS.pixel.onKeyUp(e));
    api.onOpenPath((p) => openPath(p));
    await restoreSession();
    const pending = await api.pendingOpen();
    if (pending) openPath(pending);
  }
  start().catch((err) => {
    console.error(err);
    toast('Startup error: ' + err.message, 10000);
  });
})();
