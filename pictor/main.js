// Pictor — main process
// Owns windows, native dialogs, file I/O, settings and the screen eyedropper.
const {
  app, BrowserWindow, ipcMain, dialog, screen, desktopCapturer, clipboard, shell,
} = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const os = require('os');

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
  reopenLast: true,
  session: null,
  autoSync: false,
  planetWide: true,
  showNames: false,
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
  // Microphone for voice notes in Starboard.
  const ses = win.webContents.session;
  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'clipboard-sanitized-write');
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
  app.whenReady().then(() => {
    try { fs.rmSync(mediaRoot(), { recursive: true, force: true }); } catch { /* not there yet */ }
    createWindow();
  });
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
const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', bmp: 'image/bmp', gif: 'image/gif', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ogv: 'video/ogg',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', oga: 'audio/ogg', opus: 'audio/ogg', ogg: 'audio/ogg',
};

// `as` tells apart the containers that hold either sound or picture, such as .webm and .ogg:
// a player refuses the file outright when the type is wrong.
function fileToDataURL(filePath, as) {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  let mime = MIME[ext] || 'application/octet-stream';
  if (as === 'audio' && (ext === 'webm' || ext === 'ogg' || ext === 'ogv')) mime = 'audio/' + (ext === 'webm' ? 'webm' : 'ogg');
  if (as === 'video' && (ext === 'ogg' || ext === 'oga')) mime = 'video/ogg';
  const buf = fs.readFileSync(filePath);
  return `data:${mime};base64,${buf.toString('base64')}`;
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

ipcMain.handle('dialog:save-pdf-pages', async (_e, { defaultName, pages }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save PDF', defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, buildPDFPages(pages));
  return r.filePath;
});

// One JPEG per page, plus clickable rectangles given in page pixels from the top left.
// A link either jumps to another page of the same file or opens a URL.
function buildPDFPages(pages) {
  const n = pages.length;
  const pageNum = (i) => 3 + i * 3;
  const objs = [];
  const put = (num, body) => { objs[num - 1] = body; };
  let next = 3 + n * 3;
  const esc = (s) => String(s).replace(/[\\()]/g, (c) => '\\' + c);
  put(1, '<< /Type /Catalog /Pages 2 0 R >>');
  put(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageNum(i)} 0 R`).join(' ')}] /Count ${n} >>`);
  pages.forEach((p, i) => {
    // The caller says how big the sheet is in points (A4 is 595.28 × 841.89); the
    // bitmap is only pixels, so it is stretched onto that sheet.
    const sx = (p.wpt || p.w * 0.75) / p.w; const sy = (p.hpt || p.h * 0.75) / p.h;
    const pw = (p.w * sx).toFixed(2); const ph = (p.h * sy).toFixed(2);
    const refs = [];
    (p.links || []).forEach((L) => {
      if (L.page == null && !L.url) return;
      const x0 = (L.x * sx).toFixed(2); const x1 = ((L.x + L.w) * sx).toFixed(2);
      const y0 = ((p.h - L.y - L.h) * sy).toFixed(2); const y1 = ((p.h - L.y) * sy).toFixed(2);
      const act = L.page == null
        ? `/A << /S /URI /URI (${esc(L.url)}) >>`
        : `/Dest [${pageNum(Math.max(0, Math.min(n - 1, L.page)))} 0 R /XYZ null null null]`;
      const num = next++;
      put(num, `<< /Type /Annot /Subtype /Link /Rect [${x0} ${y0} ${x1} ${y1}] /Border [0 0 0] ${act} >>`);
      refs.push(num);
    });
    const annots = refs.length ? ` /Annots [${refs.map((x) => `${x} 0 R`).join(' ')}]` : '';
    put(pageNum(i), `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${pageNum(i) + 1} 0 R >> >> /Contents ${pageNum(i) + 2} 0 R${annots} >>`);
    const jpeg = Buffer.from(p.jpeg);
    put(pageNum(i) + 1, Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),
      jpeg,
      Buffer.from('\nendstream'),
    ]));
    const content = Buffer.from(`q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`);
    put(pageNum(i) + 2, Buffer.concat([Buffer.from(`<< /Length ${content.length} >>\nstream\n`), content, Buffer.from('\nendstream')]));
  });
  const total = objs.length;
  const parts = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  const offsets = [];
  let len = parts[0].length;
  for (let k = 0; k < total; k++) {
    const body = objs[k] == null ? Buffer.from('<< >>') : (Buffer.isBuffer(objs[k]) ? objs[k] : Buffer.from(objs[k]));
    offsets.push(len);
    const b = Buffer.concat([Buffer.from(`${k + 1} 0 obj\n`), body, Buffer.from('\nendobj\n')]);
    parts.push(b);
    len += b.length;
  }
  let xref = `xref\n0 ${total + 1}\n0000000000 65535 f \n`;
  offsets.forEach((o) => { xref += `${String(o).padStart(10, '0')} 00000 n \n`; });
  xref += `trailer\n<< /Size ${total + 1} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}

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

// ---------- media store for Starboard ----------
// Each open board gets a working folder with its images, videos and audio.
// Saving packs board.json plus those files into one .starboard (zip) file.
const mediaRoot = () => path.join(app.getPath('userData'), 'media');
function mediaDir(id) {
  if (!/^[a-z0-9]{8,40}$/i.test(String(id))) throw new Error('Invalid media id');
  const d = path.join(mediaRoot(), id);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const mediaBase = (id) => pathToFileURL(mediaDir(id) + path.sep).href;
const MEDIA = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'],
  video: ['mp4', 'webm', 'mov', 'm4v'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'weba', 'opus'],
};
function kindOf(ext) {
  ext = ext.toLowerCase();
  return Object.keys(MEDIA).find((k) => MEDIA[k].includes(ext)) || null;
}
function storeMedia(id, srcPath) {
  const ext = path.extname(srcPath).slice(1).toLowerCase();
  const kind = kindOf(ext);
  if (!kind) return { error: 'This file type is not supported: .' + ext };
  const file = crypto.randomBytes(8).toString('hex') + '.' + ext;
  fs.copyFileSync(srcPath, path.join(mediaDir(id), file));
  return { file, kind, name: path.parse(srcPath).name, size: fs.statSync(srcPath).size };
}
ipcMain.handle('media:session', () => {
  const id = crypto.randomBytes(10).toString('hex');
  return { id, base: mediaBase(id) };
});
ipcMain.handle('media:pick', async (_e, { id, kind }) => {
  const filters = kind ? [{ name: kind[0].toUpperCase() + kind.slice(1), extensions: MEDIA[kind] }]
    : [{ name: 'Images, videos and audio', extensions: [...MEDIA.image, ...MEDIA.video, ...MEDIA.audio] }];
  const r = await dialog.showOpenDialog(win, { title: 'Add to idea', properties: ['openFile', 'multiSelections'], filters });
  if (r.canceled) return [];
  return r.filePaths.map((fp) => storeMedia(id, fp));
});
ipcMain.handle('media:addPath', (_e, { id, filePath }) => {
  try { return storeMedia(id, filePath); } catch (err) { return { error: err.message }; }
});
ipcMain.handle('media:addData', (_e, { id, data, ext, name }) => {
  ext = String(ext || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const kind = kindOf(ext);
  if (!kind) return { error: 'Unsupported type' };
  const file = crypto.randomBytes(8).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(mediaDir(id), file), Buffer.from(data));
  return { file, kind, name: name || 'Untitled', size: data.length || data.byteLength };
});
ipcMain.handle('media:dataURL', (_e, { id, file, as }) => {
  const fp = path.join(mediaDir(id), path.basename(file));
  if (!fs.existsSync(fp)) return null;
  return fileToDataURL(fp, as);
});
ipcMain.handle('shell:open', (_e, url) => {
  if (/^https?:\/\//i.test(String(url))) shell.openExternal(url);
});

// ---------- minimal ZIP (store + inflate) ----------
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function zipWrite(entries) {
  const parts = [], central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const crc = crc32(e.data);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt32LE(crc, 14); h.writeUInt32LE(e.data.length, 18); h.writeUInt32LE(e.data.length, 22); h.writeUInt16LE(name.length, 26);
    parts.push(h, name, e.data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(e.data.length, 20); c.writeUInt32LE(e.data.length, 24); c.writeUInt16LE(name.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + e.data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}
function zipRead(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Not a valid board file');
  const count = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lstart = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.slice(lstart, lstart + csize);
    out.set(name, method === 8 ? zlib.inflateRawSync(raw) : raw);
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

// ---------- projects: .pxstudio (gzip JSON) and .starboard (zip with media) ----------
ipcMain.handle('project:save', async (_e, { kind = 'pixel', filePath, defaultName, json, mediaId, media }) => {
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
  if (kind === 'star') {
    const entries = [{ name: 'board.json', data: Buffer.from(json, 'utf8') }];
    if (mediaId) {
      const dir = mediaDir(mediaId);
      for (const f of new Set(media || [])) {
        const fp = path.join(dir, path.basename(f));
        if (fs.existsSync(fp)) entries.push({ name: 'media/' + path.basename(f), data: fs.readFileSync(fp) });
      }
    }
    const tmp = target + '.saving';
    fs.writeFileSync(tmp, zipWrite(entries));
    fs.renameSync(tmp, target);
    return { filePath: target, recent: addRecent(kind, target), mtimeMs: fs.statSync(target).mtimeMs };
  } else {
    fs.writeFileSync(target, zlib.gzipSync(Buffer.from(json, 'utf8')));
  }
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
    const buf = fs.readFileSync(fp);
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      const json = zlib.gunzipSync(buf).toString('utf8');
      const res = { filePath: fp, json, recent: addRecent(kind, fp), mtimeMs: fs.statSync(fp).mtimeMs };
      if (kind === 'star') { const id = crypto.randomBytes(10).toString('hex'); Object.assign(res, { mediaId: id, mediaBase: mediaBase(id) }); }
      return res;
    }
    if (kind === 'star' && buf[0] === 0x50 && buf[1] === 0x4b) {
      const files = zipRead(buf);
      const id = crypto.randomBytes(10).toString('hex');
      const dir = mediaDir(id);
      for (const [name, data] of files) {
        if (name.startsWith('media/')) fs.writeFileSync(path.join(dir, path.basename(name)), data);
      }
      const json = (files.get('board.json') || Buffer.from('')).toString('utf8');
      return { filePath: fp, json, mediaId: id, mediaBase: mediaBase(id), recent: addRecent(kind, fp), mtimeMs: fs.statSync(fp).mtimeMs };
    }
    return { error: 'This file is not a ' + k.label };
  } catch (err) {
    return { error: 'Could not read this file (' + err.message + ')' };
  }
});

ipcMain.handle('file:exists', (_e, fp) => fs.existsSync(fp));

// ---------- shared-folder sync helpers (Starboard) ----------
// The board file lives in a shared folder; these only look at that file and a small
// "<file>.lock" note that says which PC has it open. No ports, no servers.
ipcMain.handle('sync:stat', (_e, fp) => {
  try { const st = fs.statSync(fp); return { ok: true, mtimeMs: st.mtimeMs, size: st.size }; } catch { return { ok: false }; }
});
ipcMain.handle('sync:lock', (_e, { filePath, on }) => {
  const lf = filePath + '.lock';
  try {
    if (on) fs.writeFileSync(lf, JSON.stringify({ pc: os.hostname(), at: Date.now() }));
    else {
      const d = JSON.parse(fs.readFileSync(lf, 'utf8'));
      if (d.pc === os.hostname()) fs.unlinkSync(lf);
    }
    return true;
  } catch { return false; }
});
ipcMain.handle('sync:readLock', (_e, filePath) => {
  try {
    const d = JSON.parse(fs.readFileSync(filePath + '.lock', 'utf8'));
    return { pc: d.pc, at: d.at, mine: d.pc === os.hostname() };
  } catch { return null; }
});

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
