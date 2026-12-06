// Pixel Studio: projects, pixel canvas, tools and the color panel.
(function () {
  const PS = window.PS;
  const { $, $$, esc, toast, modal } = PS;
  const api = window.api;

  const TOOLS = [
    ['select', 'Select · click or drag, Shift adds (V)', 'M5 3l14 7-6 2-2 6z', 'v'],
    ['wand', 'Magic wand · same color (W)', 'M4 20L15 9M14 3v3M19 5l-2 2M21 10h-3M17 13l-1-1', 'w'],
    ['rect', 'Rectangle select (M)', 'M4 6h3M10 6h4M17 6h3v3M20 12v3M20 18h-3M14 18h-4M7 18H4v-3M4 12V9', 'm'],
    ['pencil', 'Pencil (B)', 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3', 'b'],
    ['eraser', 'Eraser (E)', 'M8 20h12M5 15l8-8 6 6-5 5H9z', 'e'],
    ['bucket', 'Fill bucket (F)', 'M5 11l7-7 7 7-7 7zM5 11h14M20 15c1 2 1.6 3 .8 3.8s-1.8 0-1.8-.8.4-1.7 1-3z', 'f'],
  ];
  const HINTS = {
    select: 'Click or drag to select · Shift adds or removes · Alt+click picks a color · Space+drag pans',
    wand: 'Click to select every pixel of that color · Shift adds',
    rect: 'Drag a rectangle to select · Shift adds',
    pencil: 'Click or drag to paint with the current color',
    eraser: 'Click or drag to make pixels transparent',
    bucket: 'Click to fill a connected area with the current color',
  };
  const FORMATS = [['PNG', 'png'], ['WEBP', 'webp'], ['JPG', 'jpg'], ['BMP', 'bmp'], ['GIF', 'gif'], ['TIFF', 'tiff'], ['ICO', 'ico'], ['SVG', 'svg'], ['PDF', 'pdf']];
  const FMT_WARN = {
    JPG: 'JPG blurs pixel edges and has no transparency (white background).',
    GIF: 'GIF is limited to 256 colors.',
    ICO: 'ICO is limited to 256×256 px.',
    PDF: 'PDF has no transparency (white background).',
    WEBP: 'Saved at maximum quality.',
    SVG: 'Vector: scales to any size without losing sharpness.',
  };

  const st = {
    projects: [], active: -1, cur: '#E8B923', tab: 'hex', tool: 'select', grid: true, auto: false,
    mixB: '#1F4FA3', ratio: 50, classic: 'pico8', fmt: 'PNG', scale: 8, lastHue: 45,
  };
  let settings = null;
  let uid = 1;
  const proj = () => st.projects[st.active] || null;

  // ================= projects =================
  function makeProject(o) {
    return Object.assign({
      id: uid++, name: 'Untitled', filePath: null, dirty: true, base: null, res: 32, nColors: 16,
      palette: [], w: 0, h: 0, px: [], edits: {}, sel: new Set(), undo: [], redo: [], classic: null,
      view: null, saveTimer: null, _img: null, tone: null,
    }, o);
  }

  async function baseImage(p) {
    if (!p._img) p._img = await PS.loadImage(p.base.dataURL);
    return p._img;
  }

  function sizeFor(p, res) {
    if (!p.base) return [res, res];
    const w = Math.max(1, Math.min(res, p.base.iw));
    return [w, Math.max(1, Math.round(w * p.base.ih / p.base.iw))];
  }

  // Rebuild pixels from the original image (keeping the palette unless asked)
  // and lay the manual edits back on top, rescaled to the new size.
  async function regenerate(p, { requantize = false } = {}) {
    const oldW = p.w, oldH = p.h, old = p.edits || {};
    const [w, h] = sizeFor(p, p.res);
    let px = new Array(w * h).fill(null);
    if (p.base) {
      const img = await baseImage(p);
      const data = PS.downscale(img, w, h);
      if (p.tone) PS.applyTone(data, p.tone);
      if (requantize || !p.palette.length) p.palette = PS.quantize(data, p.nColors);
      px = PS.cleanEdges(PS.mapToPalette(data, p.palette), w, h);
    }
    const edits = {};
    if (Object.keys(old).length) {
      if (oldW === w && oldH === h) Object.assign(edits, old);
      else {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const sx = Math.min(oldW - 1, Math.floor(x * oldW / w));
            const sy = Math.min(oldH - 1, Math.floor(y * oldH / h));
            const k = sy * oldW + sx;
            if (k in old) edits[y * w + x] = old[k];
          }
        }
      }
    }
    for (const k in edits) px[k] = edits[k];
    if (w !== oldW || h !== oldH) p.sel = new Set();
    p.w = w; p.h = h; p.px = px; p.edits = edits;
  }

  function addProject(p) {
    st.projects.push(p);
    st.active = st.projects.length - 1;
    rebuildOff();
    fitView();
    renderAll();
  }

  async function newFromDataURL(dataURL, name) {
    try {
      const img = await PS.loadImage(dataURL);
      const base = PS.shrinkToDataURL(img, 1024);
      const p = makeProject({ name: name || 'Untitled', base, res: Math.min(64, base.iw), nColors: 16 });
      await regenerate(p, { requantize: true });
      addProject(p);
      toast(`Pixelated at ${p.w}×${p.h} with ${imageColors(p).length} colors`);
    } catch (e) {
      toast(e.message || 'Could not open this image');
    }
  }

  function newBlank(n) {
    const p = makeProject({ name: `Blank ${n}×${n}`, res: n, nColors: 0, w: n, h: n, px: new Array(n * n).fill(null) });
    addProject(p);
  }

  async function openImageDialog() {
    PS.closePopovers(null);
    const r = await api.openImage();
    if (r) await newFromDataURL(r.dataURL, r.name);
  }

  async function pasteFromClipboard() {
    PS.closePopovers(null);
    const d = await api.readClipboardImage();
    if (!d) { toast('There is no image in the clipboard'); return; }
    await newFromDataURL(d, 'Pasted image');
  }

  const baseName = (fp) => fp.split(/[\\/]/).pop().replace(/\.pxstudio$/i, '');

  function serialize(p) {
    return {
      app: 'PixelStudio', version: 1, name: p.name, base: p.base, res: p.res, nColors: p.nColors,
      palette: p.palette, w: p.w, h: p.h, px: p.px, edits: p.edits, sel: [...p.sel], classic: p.classic, tone: p.tone, view: p.view,
    };
  }

  async function saveProject(p, { silent = false } = {}) {
    if (!p) { toast('Nothing to save yet'); return false; }
    clearTimeout(p.saveTimer);
    const r = await api.saveProject({ filePath: p.filePath, defaultName: (p.name || 'Untitled') + '.pxstudio', json: JSON.stringify(serialize(p)) });
    if (!r) return false;
    p.filePath = r.filePath;
    p.name = baseName(r.filePath);
    p.dirty = false;
    settings.recent = r.recent;
    renderTitle(); renderProjects(); renderRecent();
    if (!silent) toast('Saved ' + p.name + '.pxstudio');
    return true;
  }

  async function openProject(filePath) {
    PS.closePopovers(null);
    const r = await api.openProject(filePath ? { filePath } : {});
    if (!r) return;
    if (r.error) {
      toast(r.error);
      if (filePath) { settings.recent = await api.removeRecent(filePath); renderRecent(); }
      return;
    }
    settings.recent = r.recent;
    renderRecent();
    const existing = st.projects.findIndex((p) => p.filePath === r.filePath);
    if (existing >= 0) { switchTo(existing); return; }
    let d;
    try { d = JSON.parse(r.json); } catch { d = null; }
    if (!d || d.app !== 'PixelStudio') { toast('This file is not a Pixel Studio project'); return; }
    const p = makeProject({
      name: baseName(r.filePath), filePath: r.filePath, dirty: false, base: d.base || null, res: d.res,
      nColors: d.nColors, palette: d.palette || [], w: d.w, h: d.h, px: d.px, edits: d.edits || {},
      sel: new Set(d.sel || []), classic: d.classic || null, tone: d.tone || null, view: d.view || null,
    });
    st.projects.push(p);
    st.active = st.projects.length - 1;
    rebuildOff();
    if (p.view) view = { ...p.view }; else fitView();
    renderAll();
  }

  function switchTo(i) {
    const cur = proj();
    if (cur) cur.view = { ...view };
    st.active = i;
    const p = proj();
    rebuildOff();
    if (p && p.view) view = { ...p.view }; else fitView();
    renderAll();
  }

  async function closeProject(i) {
    const p = st.projects[i];
    if (p.dirty) {
      const v = await modal({
        title: `Save changes to “${p.name}”?`,
        html: '<div class="small">Your changes will be lost if you don\'t save them.</div>',
        buttons: [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'no' }, { label: 'Save…', value: 'save', primary: true }],
      });
      if (!v) return;
      if (v === 'save' && !(await saveProject(p))) return;
    }
    clearTimeout(p.saveTimer);
    st.projects.splice(i, 1);
    if (i < st.active) st.active--;
    else if (i === st.active) st.active = Math.min(i, st.projects.length - 1);
    const n = proj();
    rebuildOff();
    if (n && n.view) view = { ...n.view }; else fitView();
    renderAll();
  }

  function markDirty(p) {
    p.dirty = true;
    renderTitle();
    renderProjects();
    if (settings.autosave && p.filePath) {
      clearTimeout(p.saveTimer);
      p.saveTimer = setTimeout(() => saveProject(p, { silent: true }), 1500);
    }
  }

  // ================= undo =================
  function snap(p) {
    return { px: p.px.slice(), edits: { ...p.edits }, w: p.w, h: p.h, res: p.res, nColors: p.nColors, palette: p.palette.slice(), classic: p.classic, tone: p.tone };
  }
  function pushUndo(p) {
    p.undo.push(snap(p));
    if (p.undo.length > 60) p.undo.shift();
    p.redo = [];
  }
  function restore(p, s) {
    const sized = s.w !== p.w || s.h !== p.h;
    Object.assign(p, { px: s.px.slice(), edits: { ...s.edits }, w: s.w, h: s.h, res: s.res, nColors: s.nColors, palette: s.palette.slice(), classic: s.classic, tone: s.tone || null });
    if (sized) p.sel = new Set();
    markDirty(p);
    rebuildOff();
    if (sized) fitView();
    renderAll();
  }
  function undo() { const p = proj(); if (!p || !p.undo.length) return; p.redo.push(snap(p)); restore(p, p.undo.pop()); }
  function redo() { const p = proj(); if (!p || !p.redo.length) return; p.undo.push(snap(p)); restore(p, p.redo.pop()); }

  // ================= pixels =================
  function setPixels(p, cells, val) {
    for (const i of cells) { p.px[i] = val; p.edits[i] = val; }
    updateOff(cells);
    markDirty(p);
  }
  function flood(p, start) {
    const target = p.px[start];
    const out = [], seen = new Uint8Array(p.w * p.h), stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const k = stack.pop();
      out.push(k);
      const x = k % p.w, y = (k / p.w) | 0;
      const nb = [];
      if (x > 0) nb.push(k - 1);
      if (x < p.w - 1) nb.push(k + 1);
      if (y > 0) nb.push(k - p.w);
      if (y < p.h - 1) nb.push(k + p.w);
      for (const n of nb) if (!seen[n] && p.px[n] === target) { seen[n] = 1; stack.push(n); }
    }
    return out;
  }
  function selColorsOf(p) {
    const c = new Map();
    for (const i of p.sel) { const v = p.px[i]; if (v) c.set(v, (c.get(v) || 0) + 1); }
    return [...c.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  }
  function imageColors(p) {
    const c = new Map();
    for (const v of p.px) if (v) c.set(v, (c.get(v) || 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }

  // ================= color =================
  let autoAt = 0;
  function setColor(hex, { history = true } = {}) {
    hex = PS.normHex(hex);
    st.cur = hex;
    const hsl = PS.hexToHsl(hex);
    if (hsl[1] > 3) st.lastHue = hsl[0];
    if (history) pushHistory(hex);
    const p = proj();
    if (st.auto && p && p.sel.size) {
      const now = Date.now();
      if (now - autoAt > 800) pushUndo(p);
      autoAt = now;
      setPixels(p, [...p.sel], hex);
      afterPaint();
    }
    renderColor();
  }
  function pushHistory(hex) {
    settings.history = [hex, ...settings.history.filter((h) => h !== hex)].slice(0, 24);
    PS.persist();
    renderHistory();
  }
  function applySelection() {
    const p = proj();
    if (!p || !p.sel.size) return;
    pushUndo(p);
    setPixels(p, [...p.sel], st.cur);
    afterPaint();
  }
  function sendToPanel() {
    const p = proj();
    if (!p) return;
    const cols = selColorsOf(p);
    if (cols.length) setColor(cols[0]);
  }

  // ================= eyedropper =================
  async function startEyedropper() {
    const r = await api.startEyedropper();
    if (!r) return;
    if (r.error) { toast('Eyedropper error: ' + r.error); return; }
    if (r.hex) {
      setColor(r.hex);
      $('#lastPick').textContent = r.hex + ' · ' + PS.nameOf(r.hex);
      drawLoupePreview(r.patch || []);
    }
  }
  function drawLoupePreview(patch) {
    const c = $('#loupePreview'), x = c.getContext('2d');
    const n = Math.round(Math.sqrt(patch.length)) || 11, cs = c.width / n;
    x.clearRect(0, 0, c.width, c.height);
    patch.forEach((hex, i) => {
      x.fillStyle = hex || '#222';
      x.fillRect((i % n) * cs, Math.floor(i / n) * cs, Math.ceil(cs), Math.ceil(cs));
    });
    const m = Math.floor(n / 2) * cs;
    x.lineWidth = 3; x.strokeStyle = '#000'; x.strokeRect(m, m, cs, cs);
    x.lineWidth = 1.5; x.strokeStyle = '#fff'; x.strokeRect(m, m, cs, cs);
  }

  // ================= canvas view =================
  const stage = $('#stage');
  const cv = $('#stageCanvas');
  const ctx = cv.getContext('2d');
  const off = document.createElement('canvas');
  const octx = off.getContext('2d');
  let view = { z: 16, ox: 0, oy: 0 };
  let dpr = 1, sw = 0, sh = 0, raf = 0;
  const chk = document.createElement('canvas');
  chk.width = chk.height = 16;
  {
    const c = chk.getContext('2d');
    c.fillStyle = '#2c2c36'; c.fillRect(0, 0, 16, 16);
    c.fillStyle = '#3a3a46'; c.fillRect(0, 0, 8, 8); c.fillRect(8, 8, 8, 8);
  }
  const chkPat = ctx.createPattern(chk, 'repeat');

  function resize() {
    const r = stage.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    const first = !sw;
    sw = r.width; sh = r.height;
    cv.width = Math.max(1, Math.round(sw * dpr));
    cv.height = Math.max(1, Math.round(sh * dpr));
    if (first && proj()) fitView();
    draw();
  }
  function fitView() {
    const p = proj();
    if (!p || !sw) return;
    const z = Math.max(1, Math.min(64, Math.floor(Math.min((sw - 60) / p.w, (sh - 60) / p.h))));
    view = { z, ox: Math.round((sw - p.w * z) / 2), oy: Math.round((sh - p.h * z) / 2) };
    p.view = { ...view };
    renderZoom();
    requestDraw();
  }
  function zoomAt(mx, my, z) {
    const p = proj();
    if (!p) return;
    z = Math.max(1, Math.min(96, z));
    const cx = (mx - view.ox) / view.z, cy = (my - view.oy) / view.z;
    view = { z, ox: Math.round(mx - cx * z), oy: Math.round(my - cy * z) };
    p.view = { ...view };
    renderZoom();
    requestDraw();
  }
  function stepZoom(dir) {
    const z = view.z;
    return dir > 0 ? Math.max(z + 1, Math.ceil(z * 1.2)) : Math.min(z - 1, Math.floor(z / 1.2));
  }
  function rebuildOff() {
    const p = proj();
    if (!p) return;
    off.width = p.w; off.height = p.h;
    octx.putImageData(PS.pixelsToImageData(p.px, p.w, p.h, 1), 0, 0);
  }
  function updateOff(cells) {
    const p = proj();
    for (const i of cells) {
      const x = i % p.w, y = (i / p.w) | 0;
      octx.clearRect(x, y, 1, 1);
      if (p.px[i]) { octx.fillStyle = p.px[i]; octx.fillRect(x, y, 1, 1); }
    }
  }
  function requestDraw() {
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
  }
  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const p = proj();
    $('#emptyState').classList.toggle('hidden', !!p);
    if (!p) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { z, ox, oy } = view;
    const W = p.w * z, H = p.h * z;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 40;
    ctx.fillStyle = '#0c0c11';
    ctx.fillRect(ox - 10, oy - 10, W + 20, H + 20);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(ox, oy, W, H); ctx.clip();
    ctx.translate(ox, oy); ctx.fillStyle = chkPat; ctx.fillRect(0, 0, W, H);
    ctx.restore();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, ox, oy, W, H);
    if (st.grid && z >= 5) {
      ctx.beginPath();
      for (let x = 1; x < p.w; x++) { const X = ox + x * z + 0.5; ctx.moveTo(X, oy); ctx.lineTo(X, oy + H); }
      for (let y = 1; y < p.h; y++) { const Y = oy + y * z + 0.5; ctx.moveTo(ox, Y); ctx.lineTo(ox + W, Y); }
      ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.stroke();
    }
    if (p.sel.size) {
      const path = new Path2D();
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      for (const i of p.sel) {
        const x = i % p.w, y = (i / p.w) | 0, X = ox + x * z, Y = oy + y * z;
        ctx.fillRect(X, Y, z, z);
        if (y === 0 || !p.sel.has(i - p.w)) { path.moveTo(X, Y); path.lineTo(X + z, Y); }
        if (y === p.h - 1 || !p.sel.has(i + p.w)) { path.moveTo(X, Y + z); path.lineTo(X + z, Y + z); }
        if (x === 0 || !p.sel.has(i - 1)) { path.moveTo(X, Y); path.lineTo(X, Y + z); }
        if (x === p.w - 1 || !p.sel.has(i + 1)) { path.moveTo(X + z, Y); path.lineTo(X + z, Y + z); }
      }
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.stroke(path);
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke(path);
    }
  }

  // ================= pointer input =================
  let drag = null;
  let spaceDown = false;
  function cellAt(e) {
    const p = proj();
    const r = cv.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left - view.ox) / view.z);
    const y = Math.floor((e.clientY - r.top - view.oy) / view.z);
    if (!p || x < 0 || y < 0 || x >= p.w || y >= p.h) return -1;
    return y * p.w + x;
  }
  function rectSel(p, d, i) {
    const ax = d.a % p.w, ay = (d.a / p.w) | 0, bx = i % p.w, by = (i / p.w) | 0;
    const s = new Set(d.base);
    for (let y = Math.min(ay, by); y <= Math.max(ay, by); y++) {
      for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); x++) s.add(y * p.w + x);
    }
    p.sel = s;
  }
  function paintCell(p, i, d) {
    if (p.px[i] === d.val) return;
    p.px[i] = d.val; p.edits[i] = d.val;
    d.changed.add(i);
    updateOff([i]);
  }
  function paintLine(p, a, b, d) {
    let x0 = a % p.w, y0 = (a / p.w) | 0;
    const x1 = b % p.w, y1 = (b / p.w) | 0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      paintCell(p, y0 * p.w + x0, d);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function afterSel() { requestDraw(); renderSelection(); }
  // Painting tools work on the whole image, so switching to one clears the selection.
  function setTool(id) {
    st.tool = id;
    const p = proj();
    if (p && p.sel.size && (id === 'pencil' || id === 'eraser' || id === 'bucket')) { p.sel = new Set(); afterSel(); }
    renderTools();
  }
  function afterPaint() { requestDraw(); renderImageSections(); renderSelection(); }

  cv.addEventListener('pointerdown', (e) => {
    const p = proj();
    if (!p) return;
    cv.setPointerCapture(e.pointerId);
    if (e.button === 1 || (e.button === 0 && spaceDown)) {
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
      cv.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    const i = cellAt(e);
    if (e.altKey) { if (i >= 0 && p.px[i]) setColor(p.px[i]); return; }
    const t = st.tool;
    if (t === 'select') {
      if (i < 0) { if (!e.shiftKey) { p.sel = new Set(); afterSel(); } return; }
      if (e.shiftKey) {
        const has = p.sel.has(i);
        drag = { kind: 'sel', mode: has ? 'remove' : 'add' };
        if (has) p.sel.delete(i); else p.sel.add(i);
      } else {
        p.sel = new Set([i]);
        drag = { kind: 'sel', mode: 'add' };
      }
      afterSel();
      return;
    }
    if (t === 'wand') {
      if (i < 0) return;
      const v = p.px[i];
      const m = [];
      p.px.forEach((c, k) => { if (c === v) m.push(k); });
      if (e.shiftKey) m.forEach((k) => p.sel.add(k)); else p.sel = new Set(m);
      afterSel();
      return;
    }
    if (t === 'rect') {
      if (i < 0) return;
      drag = { kind: 'rect', a: i, base: e.shiftKey ? new Set(p.sel) : new Set() };
      rectSel(p, drag, i);
      afterSel();
      return;
    }
    if (i < 0) return;
    if (t === 'pencil' || t === 'eraser') {
      pushUndo(p);
      drag = { kind: 'paint', val: t === 'pencil' ? st.cur : null, last: i, changed: new Set() };
      paintCell(p, i, drag);
      requestDraw();
      return;
    }
    if (t === 'bucket') {
      if (p.px[i] === st.cur) return;
      pushUndo(p);
      setPixels(p, flood(p, i), st.cur);
      afterPaint();
    }
  });

  cv.addEventListener('pointermove', (e) => {
    const p = proj();
    if (!drag || !p) return;
    if (drag.kind === 'pan') {
      view.ox = drag.ox + (e.clientX - drag.sx);
      view.oy = drag.oy + (e.clientY - drag.sy);
      requestDraw();
      return;
    }
    const i = cellAt(e);
    if (i < 0) return;
    if (drag.kind === 'sel') {
      if (drag.mode === 'add') p.sel.add(i); else p.sel.delete(i);
      requestDraw();
    } else if (drag.kind === 'rect') {
      rectSel(p, drag, i);
      requestDraw();
    } else if (drag.kind === 'paint' && i !== drag.last) {
      paintLine(p, drag.last, i, drag);
      drag.last = i;
      requestDraw();
    }
  });

  const endDrag = () => {
    const p = proj();
    if (!drag || !p) { drag = null; return; }
    if (drag.kind === 'pan') { p.view = { ...view }; cv.style.cursor = ''; }
    if (drag.kind === 'sel' || drag.kind === 'rect') renderSelection();
    if (drag.kind === 'paint') {
      if (drag.changed.size) { markDirty(p); afterPaint(); } else p.undo.pop();
    }
    drag = null;
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);

  cv.addEventListener('wheel', (e) => {
    if (!proj()) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect();
    zoomAt(e.clientX - r.left, e.clientY - r.top, stepZoom(e.deltaY < 0 ? 1 : -1));
  }, { passive: false });

  // ================= rendering =================
  function renderTitle() {
    if (PS.app && PS.app.module !== 'pixel') return;
    const p = proj();
    $('#projTitle').textContent = p ? `— ${p.name}${p.dirty ? ' •' : ''}` : '';
  }
  function swatch(hex, cls = 'sw') {
    return `<button class="${cls}" data-color="${hex}" title="${hex} · ${esc(PS.nameOf(hex))}" aria-label="Use ${hex}" style="background:${hex}"></button>`;
  }
  function renderColor() {
    const c = st.cur;
    const [r, g, b] = PS.hexToRgb(c);
    const [h, s, l] = PS.hexToHsl(c);
    $('#curSwatch').style.background = c;
    $('#curName').textContent = PS.nameOf(c);
    $('#curHex').textContent = c;
    $('#curMeta').textContent = `RGB ${r}, ${g}, ${b} · HSL ${Math.round(h)}°, ${Math.round(s)}%, ${Math.round(l)}%`;
    const hi = $('#hexInput');
    if (document.activeElement !== hi) hi.value = c;
    $('#lRange').value = Math.round(l); $('#lVal').textContent = Math.round(l);
    $('#sRange').value = Math.round(s); $('#sVal').textContent = Math.round(s);
    $('#favBtn').textContent = settings.favorites.includes(c) ? '★ Saved' : '☆ Save';
    $$('.tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === st.tab));
    $$('[data-body]').forEach((b2) => b2.classList.toggle('hidden', b2.dataset.body !== st.tab));
    renderNameHits();
    const H = s > 3 ? h : st.lastHue;
    const rows = [['Complementary', [H + 180]], ['Analogous', [H - 30, H + 30]], ['Triadic', [H + 120, H + 240]], ['Split compl.', [H + 150, H + 210]]];
    $('#harmonies').innerHTML = rows.map(([lbl, hs]) => `<div class="harm-row"><span class="lbl">${lbl}</span>${swatch(c, 'sw big')}${hs.map((x) => swatch(PS.hslToHex(x, s, l), 'sw big')).join('')}</div>`).join('');
    $('#ramp').innerHTML = [12, 24, 36, 48, 60, 72, 84].map((L) => {
      const hx = PS.hslToHex(H, s, L);
      return `<button data-color="${hx}" title="${hx}" aria-label="Use ${hx}" class="${Math.abs(L - l) < 6 ? 'here' : ''}" style="background:${hx}"></button>`;
    }).join('');
    renderMix();
    $('#applySw').style.background = c;
    renderFavorites();
  }
  function mixHex() { return PS.mix(st.cur, st.mixB, st.ratio / 100); }
  function renderMix() {
    $('#mixA').style.background = st.cur;
    $('#mixB').style.background = st.mixB;
    $('#mixRange').value = st.ratio;
    $('#mixPct').textContent = st.ratio;
    const m = mixHex();
    $('#mixRes').style.background = m;
    $('#mixResHex').textContent = m;
  }
  function renderNameHits() {
    const q = $('#nameInput').value;
    const hits = q.trim() ? PS.searchNames(q, 8) : PS.nearestNames(st.cur, 6);
    $('#nameHits').innerHTML = hits.length
      ? hits.map((n) => `<button class="chip${n.hex === st.cur ? ' on' : ''}" data-color="${n.hex}"><span class="dot14" style="background:${n.hex}"></span>${esc(n.name)}</button>`).join('')
      : '<span class="small muted">No color with that name</span>';
  }
  function renderHistory() { $('#history').innerHTML = settings.history.map((c) => swatch(c)).join('') || '<span class="small muted">Colors you use appear here</span>'; }
  function renderFavorites() { $('#favorites').innerHTML = settings.favorites.map((c) => swatch(c)).join('') || '<span class="small muted">Save a color with ☆</span>'; }
  function renderImageSections() {
    const p = proj();
    const dom = p ? imageColors(p) : [];
    const total = p ? p.px.length : 1;
    $('#dominant').innerHTML = dom.length
      ? dom.slice(0, 12).map(([c, n]) => `<button class="chip${c === st.cur ? ' on' : ''}" data-color="${c}" title="${esc(PS.nameOf(c))}"><span class="dot14" style="background:${c}"></span>${Math.max(1, Math.round(n / total * 100))}%</button>`).join('')
      : '<span class="small muted">Open or draw an image</span>';
    $('#classicTabs').innerHTML = Object.keys(PS.CLASSIC).map((k) => `<button class="chip${st.classic === k ? ' on' : ''}" data-classic="${k}">${PS.CLASSIC[k].label}</button>`).join('');
    $('#classicSw').innerHTML = PS.CLASSIC[st.classic].colors.map((c) => swatch(c)).join('');
  }
  function renderSelection() {
    const p = proj();
    const n = p ? p.sel.size : 0;
    const cols = p ? selColorsOf(p) : [];
    $('#selText').textContent = n ? `${n} px selected` : 'No selection';
    $('#selColors').innerHTML = cols.slice(0, 4).map((c) => `<button class="chip" data-color="${c}" title="Send this color to the panel"><span class="dot14" style="background:${c}"></span>${c}</button>`).join('');
    $('#sendBtn').disabled = !cols.length;
    $('#applyBtn').disabled = !n;
    $('#clearSel').disabled = !n;
    $('#sendSw').style.background = cols[0] || 'transparent';
  }
  function renderTools() {
    $('#toolBtns').innerHTML = TOOLS.map(([id, label, d]) => `<button class="tool${st.tool === id ? ' on' : ''}" data-tool="${id}" title="${label}" aria-label="${label}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg></button>`).join('');
    $('#toolHint').textContent = HINTS[st.tool];
    $('#gridBtn').classList.toggle('on', st.grid);
  }
  function resLabel(p, v) {
    const [w, h] = sizeFor(p, v);
    return `${w}×${h}`;
  }
  function renderToolbar() {
    const p = proj();
    const rr = $('#resRange'), cr = $('#colRange');
    rr.disabled = !p; cr.disabled = !p || !p.base;
    if (p) {
      rr.max = p.base ? Math.min(256, p.base.iw) : 256;
      rr.value = p.res;
      $('#resVal').textContent = resLabel(p, p.res);
      const nc = p.classic ? p.palette.length : p.nColors;
      cr.value = nc || 2;
      $('#colVal').textContent = p.base ? nc : '—';
    } else {
      $('#resVal').textContent = '—'; $('#colVal').textContent = '—';
    }
    $('#undoBtn').disabled = !p || !p.undo.length;
    $('#redoBtn').disabled = !p || !p.redo.length;
    renderTools();
    renderZoom();
  }
  function renderZoom() { $('#zoomPct').textContent = proj() ? view.z * 100 + '%' : ''; }
  function renderProjects() {
    $('#projList').innerHTML = st.projects.map((p, i) => {
      const cols = imageColors(p).slice(0, 3).map((e) => e[0]);
      while (cols.length < 3) cols.push(cols[0] || '#2c2c36');
      return `<div class="proj${i === st.active ? ' on' : ''}" data-proj="${i}" role="button" tabindex="0">
        <span class="thumb">${cols.map((c) => `<span style="background:${c}"></span>`).join('')}</span>
        <span><span class="nm">${p.dirty ? '• ' : ''}${esc(p.name)}</span><span class="meta">${p.w}×${p.h} · ${p.base ? 'from image' : 'blank'}</span></span>
        <button class="x" data-close="${i}" title="Close project" aria-label="Close project">×</button></div>`;
    }).join('') || '<div class="small" style="color:#fff;text-shadow:0 1px 3px #000;padding:4px 8px">No open projects</div>';
  }
  function renderRecent() {
    const list = settings.recent || [];
    $('#recentList').innerHTML = list.length
      ? list.map((fp) => `<button class="recent" data-recent="${esc(fp)}" title="${esc(fp)}">${esc(baseName(fp))}</button>`).join('')
      : '<div class="small" style="color:#fff;text-shadow:0 1px 3px #000;padding:4px 8px">Saved projects appear here</div>';
  }
  function renderSavePop() {
    const p = proj();
    $('#fmtList').innerHTML = FORMATS.map(([f]) => `<button class="chip${st.fmt === f ? ' on' : ''}" data-fmt="${f}">${f}</button>`).join('');
    $('#scaleList').innerHTML = [1, 2, 4, 8, 16].map((n) => `<button class="chip${st.scale === n ? ' on' : ''}" data-scale="${n}">×${n}</button>`).join('');
    $('#customScale').value = st.scale;
    $('#outSize').textContent = p ? (st.fmt === 'SVG' ? 'Vector · ' : '') + `${p.w * st.scale} × ${p.h * st.scale} px · ${st.fmt}` : 'Open a project first';
    $('#fmtWarn').textContent = FMT_WARN[st.fmt] || '';
  }
  function renderAll() {
    renderTitle(); renderProjects(); renderRecent(); renderToolbar(); renderColor();
    renderImageSections(); renderSelection(); renderHistory(); renderFavorites();
    $('#autoApply').checked = st.auto;
    requestDraw();
  }

  // ================= export =================
  const toBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  async function saveImage() {
    const p = proj();
    if (!p) { toast('Nothing to save yet'); return; }
    const fmt = st.fmt, scale = st.scale;
    const ext = FORMATS.find((f) => f[0] === fmt)[1];
    const W = p.w * scale, H = p.h * scale;
    if (fmt === 'ICO' && (W > 256 || H > 256)) { toast('ICO is limited to 256×256 px. Choose a smaller scale.'); return; }
    if (fmt !== 'SVG' && (W > 16384 || H > 16384)) { toast('That is too large. Choose a smaller scale.'); return; }
    PS.closePopovers(null);
    let bytes;
    if (fmt === 'SVG') bytes = PS.encodeSVG(p.px, p.w, p.h, scale);
    else {
      const id = PS.pixelsToImageData(p.px, p.w, p.h, scale);
      if (fmt === 'PDF') {
        const r = await api.savePDF({ defaultName: `${p.name}.pdf`, w: W, h: H, rgba: id.data });
        if (r) toast('Saved ' + r.split(/[\\/]/).pop());
        return;
      }
      if (fmt === 'BMP') bytes = PS.encodeBMP(id);
      else if (fmt === 'TIFF') bytes = PS.encodeTIFF(id);
      else if (fmt === 'GIF') bytes = PS.encodeGIF(id);
      else {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const cx = c.getContext('2d');
        if (fmt === 'JPG') {
          const t = document.createElement('canvas');
          t.width = W; t.height = H;
          t.getContext('2d').putImageData(id, 0, 0);
          cx.fillStyle = '#FFFFFF'; cx.fillRect(0, 0, W, H);
          cx.drawImage(t, 0, 0);
        } else cx.putImageData(id, 0, 0);
        const mime = fmt === 'JPG' ? 'image/jpeg' : fmt === 'WEBP' ? 'image/webp' : 'image/png';
        const blob = await toBlob(c, mime, fmt === 'JPG' || fmt === 'WEBP' ? 1 : undefined);
        bytes = new Uint8Array(await blob.arrayBuffer());
        if (fmt === 'ICO') bytes = PS.encodeICO(bytes, W, H);
      }
    }
    const r = await api.saveBytes({ defaultName: `${p.name}.${ext}`, filters: [{ name: fmt, extensions: [ext] }], data: bytes });
    if (r) toast('Saved ' + r.split(/[\\/]/).pop());
  }

  async function exportPalette(kind) {
    const p = proj();
    const cols = p ? imageColors(p).map((e) => e[0]) : [];
    if (!cols.length) { toast('There are no colors to export yet'); return; }
    const name = (p.name || 'palette').replace(/[\\/:*?"<>|]/g, '_');
    let bytes;
    if (kind === 'png') {
      const c = document.createElement('canvas');
      c.width = cols.length * 32; c.height = 32;
      const x = c.getContext('2d');
      cols.forEach((h, i) => { x.fillStyle = h; x.fillRect(i * 32, 0, 32, 32); });
      bytes = new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer());
    } else {
      let text;
      if (kind === 'gpl') {
        text = `GIMP Palette\nName: ${name}\nColumns: ${Math.min(16, cols.length)}\n#\n` + cols.map((h) => {
          const [r, g, b] = PS.hexToRgb(h);
          return `${String(r).padStart(3)} ${String(g).padStart(3)} ${String(b).padStart(3)}\t${h}`;
        }).join('\n') + '\n';
      } else if (kind === 'css') {
        text = ':root {\n' + cols.map((h, i) => `  --color-${i + 1}: ${h}; /* ${PS.nameOf(h).replace('≈ ', '')} */`).join('\n') + '\n}\n';
      } else {
        text = JSON.stringify(cols.map((h) => ({ hex: h, name: PS.nameOf(h).replace('≈ ', '') })), null, 2);
      }
      bytes = new TextEncoder().encode(text);
    }
    const r = await api.saveBytes({ defaultName: `${name}-palette.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }], data: bytes });
    if (r) toast('Palette saved');
  }

  // ================= palettes & resolution =================
  async function convertClassic() {
    const p = proj();
    if (!p) return;
    const pal = PS.CLASSIC[st.classic].colors;
    pushUndo(p);
    p.palette = pal.slice();
    p.classic = st.classic;
    for (const k in p.edits) if (p.edits[k]) p.edits[k] = PS.nearestInList(p.edits[k], pal);
    await regenerate(p);
    markDirty(p); rebuildOff(); renderAll();
    toast(`Converted to the ${PS.CLASSIC[st.classic].label} palette (Ctrl+Z to undo)`);
  }
  async function resetImage() {
    const p = proj();
    if (!p) return;
    pushUndo(p);
    p.edits = {};
    p.classic = null;
    p.tone = null;
    if (p.base) await regenerate(p, { requantize: true });
    else p.px = new Array(p.w * p.h).fill(null);
    markDirty(p); rebuildOff(); renderAll();
  }
  // ================= tone: grayscale, black & white =================
  // The tone is kept with the project and applied to the original image every
  // time the pixels are rebuilt, so resolution and color changes keep it.
  async function toneSource(p) {
    if (p.base) return PS.downscale(await baseImage(p), p.w, p.h);
    return PS.pixelsToImageData(p.px, p.w, p.h, 1);
  }
  async function setTone(p, tone, msg) {
    pushUndo(p);
    p.tone = tone;
    p.classic = null;
    for (const k in p.edits) if (p.edits[k]) p.edits[k] = PS.toneHex(p.edits[k], tone);
    if (p.base) await regenerate(p, { requantize: true });
    else p.px = p.px.map((c) => PS.toneHex(c, tone));
    markDirty(p); rebuildOff(); renderAll();
    toast(msg + ' (Ctrl+Z to undo)');
  }
  async function toGrayscale() {
    const p = proj();
    if (!p) { toast('Open or draw an image first'); return; }
    if (p.tone && p.tone.mode === 'gray') { toast('This image is already in grayscale'); return; }
    // A drawing with no original image has no shades left once it is black & white.
    if (p.tone && p.tone.mode === 'bw' && !p.base) { toast('Black & white has no shades left: use Ctrl+Z first'); return; }
    await setTone(p, { mode: 'gray' }, 'Converted to grayscale');
  }
  async function toBlackWhite() {
    const p = proj();
    if (!p) { toast('Open or draw an image first'); return; }
    if (p.tone && p.tone.mode === 'bw') { toast('This image is already black & white'); return; }
    const cut = PS.otsuCut(await toneSource(p));
    await setTone(p, { mode: 'bw', cut }, 'Converted to black & white, only 2 colors');
  }

  async function changeResolution(v) {
    const p = proj();
    if (!p || v === p.res) return;
    if (v < p.res && Object.keys(p.edits).length) {
      const ok = await modal({
        title: 'Lower the resolution?',
        html: '<div class="small">Several pixels will merge into one, so your manual edits will be approximated. You can undo this.</div>',
        buttons: [{ label: 'Cancel', value: false }, { label: 'Continue', value: true, primary: true }],
      });
      if (!ok) { renderToolbar(); return; }
    }
    pushUndo(p);
    p.res = v;
    await regenerate(p);
    markDirty(p); rebuildOff(); fitView(); renderAll();
  }
  async function changeColors(v) {
    const p = proj();
    if (!p || !p.base) return;
    pushUndo(p);
    p.nColors = v;
    p.classic = null;
    await regenerate(p, { requantize: true });
    markDirty(p); rebuildOff(); renderAll();
  }

  // ================= keyboard =================
  function onKey(e) {
    const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); saveProject(proj()); return; }
    if (typing) return;
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (ctrl && k === 'a') { const p = proj(); if (p) { e.preventDefault(); p.sel = new Set(p.px.map((_, i) => i)); afterSel(); } return; }
    if (ctrl) return;
    if (e.key === ' ') { spaceDown = true; cv.style.cursor = 'grab'; e.preventDefault(); return; }
    if (e.key === 'Escape') { const p = proj(); if (p && p.sel.size) { p.sel = new Set(); afterSel(); } return; }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const p = proj();
      if (p && p.sel.size) { pushUndo(p); setPixels(p, [...p.sel], null); afterPaint(); }
      return;
    }
    const tool = TOOLS.find((t) => t[3] === k);
    if (tool) { setTool(tool[0]); return; }
    if (k === 'g') { st.grid = !st.grid; renderTools(); requestDraw(); }
  }
  function onKeyUp(e) {
    if (e.key === ' ') { spaceDown = false; cv.style.cursor = ''; }
  }

  // ================= events =================
  function bind() {
    $('#newFromImage').addEventListener('click', openImageDialog);
    $('#openImageBtn').addEventListener('click', openImageDialog);
    $('#emptyOpen').addEventListener('click', openImageDialog);
    $('#newFromClipboard').addEventListener('click', pasteFromClipboard);
    $$('[data-blank]').forEach((b) => b.addEventListener('click', () => { PS.closePopovers(null); newBlank(+b.dataset.blank); }));
    $('#emptyBlank').addEventListener('click', () => newBlank(32));
    $('#importProjBtn').addEventListener('click', () => openProject());
    $('#emptyImport').addEventListener('click', () => openProject());
    $('#saveProjBtn').addEventListener('click', () => saveProject(proj()));
    $('#saveImageBtn').addEventListener('click', saveImage);
    $('#sendToStarBtn').addEventListener('click', async () => {
      const p = proj();
      if (!p) { toast('Open or draw something first'); return; }
      const scale = Math.max(1, Math.min(16, Math.floor(512 / Math.max(p.w, p.h))));
      const id = PS.pixelsToImageData(p.px, p.w, p.h, scale);
      const c = document.createElement('canvas');
      c.width = id.width; c.height = id.height;
      c.getContext('2d').putImageData(id, 0, 0);
      PS.app.setModule('star');
      await PS.star.receiveImage(c.toDataURL('image/png'), p.name);
    });
    $('#savePop').addEventListener('popopen', renderSavePop);
    $('#fmtList').addEventListener('click', (e) => { const b = e.target.closest('[data-fmt]'); if (b) { st.fmt = b.dataset.fmt; renderSavePop(); } });
    $('#scaleList').addEventListener('click', (e) => { const b = e.target.closest('[data-scale]'); if (b) { st.scale = +b.dataset.scale; renderSavePop(); } });
    $('#customScale').addEventListener('input', (e) => {
      const v = Math.round(+e.target.value);
      if (v >= 1 && v <= 64) { st.scale = v; $('#outSize').textContent = ''; renderSavePopText(); }
    });

    $$('.tab').forEach((t) => t.addEventListener('click', () => {
      st.tab = t.dataset.tab;
      renderColor();
      if (st.tab === 'eye') startEyedropper();
    }));
    $('#pickAgain').addEventListener('click', startEyedropper);
    const hex = $('#hexInput');
    hex.addEventListener('input', () => {
      const v = hex.value.trim();
      if (/^#?[0-9a-f]{6}$/i.test(v)) setColor(v, { history: false });
    });
    hex.addEventListener('change', () => {
      if (PS.isHex(hex.value)) setColor(hex.value); else hex.value = st.cur;
    });
    $('#nameInput').addEventListener('input', renderNameHits);
    const hue = () => { const [h, s] = PS.hexToHsl(st.cur); return s > 3 ? h : st.lastHue; };
    $('#lRange').addEventListener('input', (e) => { const [, s] = PS.hexToHsl(st.cur); setColor(PS.hslToHex(hue(), s, +e.target.value), { history: false }); });
    $('#sRange').addEventListener('input', (e) => { const [, , l] = PS.hexToHsl(st.cur); setColor(PS.hslToHex(hue(), +e.target.value, l), { history: false }); });
    $('#lRange').addEventListener('change', () => pushHistory(st.cur));
    $('#sRange').addEventListener('change', () => pushHistory(st.cur));
    $('#mixRange').addEventListener('input', (e) => { st.ratio = +e.target.value; renderMix(); });
    $('#mixB').addEventListener('click', () => { st.mixB = st.cur; renderMix(); });
    $('#mixUse').addEventListener('click', () => setColor(mixHex()));
    $('#classicTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-classic]'); if (b) { st.classic = b.dataset.classic; renderImageSections(); } });
    $('#convertPal').addEventListener('click', convertClassic);
    $('#toGray').addEventListener('click', toGrayscale);
    $('#toBW').addEventListener('click', toBlackWhite);
    $('#resetImg').addEventListener('click', resetImage);
    $('#copyHex').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(st.cur); toast('Copied ' + st.cur); } catch { toast('Could not copy'); }
    });
    $('#favBtn').addEventListener('click', () => {
      const c = st.cur;
      settings.favorites = settings.favorites.includes(c) ? settings.favorites.filter((x) => x !== c) : [c, ...settings.favorites];
      PS.persist();
      renderColor();
    });
    $$('[data-palx]').forEach((b) => b.addEventListener('click', () => exportPalette(b.dataset.palx)));
    $('#pixelStudio').addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]');
      if (b) setColor(b.dataset.color);
    });
    $('#sendBtn').addEventListener('click', sendToPanel);
    $('#applyBtn').addEventListener('click', applySelection);
    $('#autoApply').addEventListener('change', (e) => { st.auto = e.target.checked; });
    $('#clearSel').addEventListener('click', () => { const p = proj(); if (p) { p.sel = new Set(); afterSel(); } });
    $('#toolBtns').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) setTool(b.dataset.tool); });
    $('#undoBtn').addEventListener('click', undo);
    $('#redoBtn').addEventListener('click', redo);
    $('#gridBtn').addEventListener('click', () => { st.grid = !st.grid; renderTools(); requestDraw(); });
    $('#zoomIn').addEventListener('click', () => zoomAt(sw / 2, sh / 2, stepZoom(1)));
    $('#zoomOut').addEventListener('click', () => zoomAt(sw / 2, sh / 2, stepZoom(-1)));
    $('#zoomFit').addEventListener('click', fitView);
    $('#resRange').addEventListener('input', (e) => { const p = proj(); if (p) $('#resVal').textContent = resLabel(p, +e.target.value); });
    $('#resRange').addEventListener('change', (e) => changeResolution(+e.target.value));
    $('#colRange').addEventListener('input', (e) => { $('#colVal').textContent = e.target.value; });
    $('#colRange').addEventListener('change', (e) => changeColors(+e.target.value));
    $('#projList').addEventListener('click', (e) => {
      const x = e.target.closest('[data-close]');
      if (x) { e.stopPropagation(); closeProject(+x.dataset.close); return; }
      const it = e.target.closest('[data-proj]');
      if (it && +it.dataset.proj !== st.active) switchTo(+it.dataset.proj);
    });
    $('#recentList').addEventListener('click', (e) => { const b = e.target.closest('[data-recent]'); if (b) openProject(b.dataset.recent); });
    new ResizeObserver(resize).observe(stage);
  }
  function renderSavePopText() {
    const p = proj();
    $$('#scaleList .chip').forEach((c) => c.classList.toggle('on', +c.dataset.scale === st.scale));
    $('#outSize').textContent = p ? `${p.w * st.scale} × ${p.h * st.scale} px · ${st.fmt}` : 'Open a project first';
  }

  function init(s) {
    settings = s;
    st.cur = (settings.history && settings.history[0]) || '#E8B923';
    bind();
    renderAll();
    drawLoupePreview(new Array(121).fill(null));
  }

  PS.pixel = {
    init, onKey, onKeyUp, newFromDataURL, openProject, saveProject, renderTitle,
    dirtyProjects: () => st.projects.filter((p) => p.dirty && (p.filePath || p.px.some(Boolean))),
    hasProjects: () => st.projects.length > 0,
    openPaths: () => st.projects.filter((p) => p.filePath).map((p) => p.filePath),
    activePath: () => (proj() && proj().filePath) || null,
    selectPath: (fp) => { const i = st.projects.findIndex((p) => p.filePath === fp); if (i >= 0) switchTo(i); },
  };
})();
