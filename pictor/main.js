// Pictor — main process
// Owns windows, native dialogs, file I/O, settings and the screen eyedropper.
const {
  app, BrowserWindow, ipcMain, dialog, screen, desktopCapturer, clipboard, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { pathToFileURL } = require('url');

let win = null;
let allowClose = false;
let pendingOpenPath = findProjectArg(process.argv);

// ---------- settings (stored in the app's own data folder) ----------
const DEFAULT_SETTINGS = {
  autosave: true,
  background: 'swirls',
  dim: 15,
  surface: 'dark',
  customBackgrounds: [],
  history: [],
  favorites: [],
  recent: [],
  recentBoards: [],
};
const settingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const bgDir = () => path.join(app.getPath('userData'), 'backgrounds');

function readSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function writeSettings(s) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(s, null, 2));
}
function patchSettings(patch) {
  const s = { ...readSettings(), ...patch };
  writeSettings(s);
  return s;
}
const KINDS = {
  pixel: { ext: 'pxstudio', label: 'Pixel Studio project', list: 'recent' },
  star: { ext: 'starboard', label: 'Starboard board', list: 'recentBoards' },
};
function addRecent(kind, filePath) {
  const s = readSettings();
  const key = KINDS[kind].list;
  s[key] = [filePath, ...(s[key] || []).filter((p) => p !== filePath)].slice(0, 12);
  writeSettings(s);
  return s[key];
}

function findProjectArg(argv) {
  return (argv || []).find((a) => typeof a === 'string' && /\.(pxstudio|starboard)$/i.test(a)) || null;
}

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    title: 'Pictor',
    backgroundColor: '#101015',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#101015', symbolColor: '#c9c8d6', height: 44 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.on('close', (e) => {
    if (allowClose) return;
    e.preventDefault();
    win.webContents.send('app:close-request');
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const p = findProjectArg(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (p) win.webContents.send('app:open-path', p);
    }
  });
  app.whenReady().then(createWindow);
}
app.on('window-all-closed', () => app.quit());

ipcMain.handle('app:pending-open', () => {
  const p = pendingOpenPath;
  pendingOpenPath = null;
  return p;
});
ipcMain.on('app:confirm-close', () => {
  allowClose = true;
  if (win) win.close();
});

// ---------- settings IPC ----------
ipcMain.handle('settings:get', () => readSettings());
ipcMain.handle('settings:set', (_e, patch) => patchSettings(patch || {}));

// ---------- images ----------
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'];
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif', svg: 'image/svg+xml' };

function fileToDataURL(filePath) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const buf = fs.readFileSync(filePath);
  return `data:${MIME[ext] || 'application/octet-stream'};base64,${buf.toString('base64')}`;
}

ipcMain.handle('dialog:open-image', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open image or photo',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: IMAGE_EXT }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const fp = r.filePaths[0];
  return { name: path.parse(fp).name, dataURL: fileToDataURL(fp) };
});

ipcMain.handle('clipboard:read-image', () => {
  const img = clipboard.readImage();
  if (!img || img.isEmpty()) return null;
  return img.toDataURL();
});

// ---------- saving files ----------
ipcMain.handle('dialog:save-bytes', async (_e, { defaultName, filters, data }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save', defaultPath: defaultName, filters });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, Buffer.from(data));
  return r.filePath;
});

ipcMain.handle('dialog:save-pdf', async (_e, { defaultName, w, h, rgba }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save PDF', defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, buildPDF(w, h, Buffer.from(rgba)));
  return r.filePath;
});

function buildPDF(w, h, rgba) {
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = rgba[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(rgba[i * 4 + c] * a + 255 * (1 - a));
  }
  const img = zlib.deflateSync(rgb);
  const pw = (w * 0.75).toFixed(2);
  const ph = (h * 0.75).toFixed(2);
  const content = Buffer.from(`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`);
  const objs = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`),
    Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Interpolate false /Filter /FlateDecode /Length ${img.length} >>\nstream\n`),
      img,
      Buffer.from('\nendstream'),
    ]),
    Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]),
  ];
  const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  const offsets = [];
  let len = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(len);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]);
    parts.push(b);
    len += b.length;
  });
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => { xref += `${String(o).padStart(10, '0')} 00000 n \n`; });
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}

// ---------- projects: .pxstudio / .starboard = gzip-compressed JSON, one file ----------
ipcMain.handle('project:save', async (_e, { kind = 'pixel', filePath, defaultName, json }) => {
  const k = KINDS[kind];
  let target = filePath;
  if (!target) {
    const r = await dialog.showSaveDialog(win, {
      title: kind === 'star' ? 'Save board' : 'Save project',
      defaultPath: defaultName,
      filters: [{ name: k.label, extensions: [k.ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, zlib.gzipSync(Buffer.from(json, 'utf8')));
  return { filePath: target, recent: addRecent(kind, target) };
});

ipcMain.handle('project:open', async (_e, opts) => {
  const kind = (opts && opts.kind) || 'pixel';
  const k = KINDS[kind];
  let fp = opts && opts.filePath;
  if (!fp) {
    const r = await dialog.showOpenDialog(win, {
      title: kind === 'star' ? 'Import board' : 'Import project',
      properties: ['openFile'],
      filters: [{ name: k.label, extensions: [k.ext] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    fp = r.filePaths[0];
  }
  if (!fs.existsSync(fp)) return { error: 'File not found: ' + fp };
  try {
    const json = zlib.gunzipSync(fs.readFileSync(fp)).toString('utf8');
    return { filePath: fp, json, recent: addRecent(kind, fp) };
  } catch (err) {
    return { error: 'Could not read this file (' + err.message + ')' };
  }
});

ipcMain.handle('file:exists', (_e, fp) => fs.existsSync(fp));

ipcMain.handle('recent:remove', (_e, fp, kind = 'pixel') => {
  const s = readSettings();
  const key = KINDS[kind].list;
  s[key] = (s[key] || []).filter((p) => p !== fp);
  writeSettings(s);
  return s[key];
});

// ---------- backgrounds ----------
const BUILTIN_BG = [
  { id: 'swirls', name: 'Starry swirls', file: 'swirls.svg', color: '#14234a' },
  { id: 'hills', name: 'Pixel hills', file: 'pixelhills.svg', color: '#ffb38a', pixelated: true },
  { id: 'cats', name: 'Cat parade', file: 'cats.svg', color: '#f7e6cf' },
  { id: 'plain', name: 'Plain dark', file: null, color: '#1c1c24' },
];
function listBackgrounds() {
  const s = readSettings();
  const builtin = BUILTIN_BG.map((b) => ({
    ...b,
    builtin: true,
    url: b.file ? pathToFileURL(path.join(__dirname, 'assets', 'backgrounds', b.file)).href : null,
  }));
  const custom = (s.customBackgrounds || [])
    .filter((b) => fs.existsSync(path.join(bgDir(), b.file)))
    .map((b) => ({ ...b, builtin: false, color: '#1c1c24', url: pathToFileURL(path.join(bgDir(), b.file)).href }));
  return [...builtin, ...custom];
}
ipcMain.handle('bg:list', () => listBackgrounds());
ipcMain.handle('bg:add', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Add a background',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'bmp'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  fs.mkdirSync(bgDir(), { recursive: true });
  const id = 'bg' + Date.now();
  const file = id + path.extname(src).toLowerCase();
  fs.copyFileSync(src, path.join(bgDir(), file));
  const s = readSettings();
  s.customBackgrounds = [...(s.customBackgrounds || []), { id, name: path.parse(src).name, file }];
  s.background = id;
  writeSettings(s);
  return { list: listBackgrounds(), id };
});
ipcMain.handle('bg:remove', (_e, id) => {
  const s = readSettings();
  const b = (s.customBackgrounds || []).find((x) => x.id === id);
  if (b) {
    try { fs.unlinkSync(path.join(bgDir(), b.file)); } catch { /* already gone */ }
  }
  s.customBackgrounds = (s.customBackgrounds || []).filter((x) => x.id !== id);
  if (s.background === id) s.background = 'swirls';
  writeSettings(s);
  return { list: listBackgrounds(), background: s.background };
});

// ---------- screen eyedropper ----------
// Minimizes the app, takes a screenshot of the display under the cursor and
// opens a fullscreen picker window over it. Resolves with {hex, patch} or null.
let shot = null;
let pickerBusy = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

ipcMain.handle('eyedropper:start', async () => {
  if (pickerBusy) return null;
  pickerBusy = true;
  const wasMax = win.isMaximized();
  try {
    const pt = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(pt);
    win.minimize();
    await wait(450);
    const sf = display.scaleFactor || 1;
    const size = { width: Math.round(display.size.width * sf), height: Math.round(display.size.height * sf) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
    if (!src) throw new Error('No screen source');
    const bmp = src.thumbnail.toBitmap(); // BGRA
    const sz = src.thumbnail.getSize();
    shot = { w: sz.width, h: sz.height, data: bmp };

    const result = await new Promise((resolve) => {
      const picker = new BrowserWindow({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        frame: false,
        resizable: false,
        movable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        backgroundColor: '#000000',
        webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
      });
      picker.setAlwaysOnTop(true, 'screen-saver');
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        ipcMain.removeListener('eyedropper:result', onResult);
        if (!picker.isDestroyed()) picker.close();
        resolve(value);
      };
      const onResult = (e, value) => {
        if (e.sender === picker.webContents) finish(value);
      };
      ipcMain.on('eyedropper:result', onResult);
      picker.on('closed', () => finish(null));
      picker.once('ready-to-show', () => {
        picker.setBounds(display.bounds);
        picker.show();
        picker.focus();
      });
      picker.loadFile(path.join(__dirname, 'src', 'eyedropper.html'));
    });
    return result;
  } catch (err) {
    return { error: String(err && err.message || err) };
  } finally {
    shot = null;
    pickerBusy = false;
    win.restore();
    if (wasMax) win.maximize();
    win.focus();
  }
});

ipcMain.handle('eyedropper:get-shot', () => {
  if (!shot) return null;
  return { w: shot.w, h: shot.h, data: new Uint8Array(shot.data.buffer, shot.data.byteOffset, shot.data.length) };
});
