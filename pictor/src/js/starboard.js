// Starboard: boards of ideas connected like a family tree, with four zoom levels.
(function () {
  const PS = window.PS;
  const { $, $$, esc, toast, modal } = PS;
  const api = window.api;

  const CW = 170, CH = 58;
  const TAGS = {
    none: ['No tag', '#9AA0B8'], coral: ['Coral', '#FF7A59'], gold: ['Gold', '#F2C14E'], blue: ['Blue', '#4F86C6'],
    green: ['Green', '#79A88F'], purple: ['Purple', '#A77BD6'], pink: ['Pink', '#E86FA6'],
  };
  const PIN = { none: '#C62828', coral: '#E2553A', gold: '#E2A21B', blue: '#2F6FD6', green: '#3A9D5D', purple: '#8A4FC6', pink: '#D93A8A' };
  const STATUS = { idea: 'Idea', progress: 'In progress', done: 'Done' };
  const LEVELS = [['universe', 'Universe'], ['galaxy', 'Galaxy'], ['solar', 'Solar System'], ['planet', 'Planet']];
  const THEMES = {
    galaxy: ['Galaxy', 'Deep space, faint lines, bright stars'],
    cork: ['Corkboard', 'Detective board: pins and red string'],
    sketch: ['Sketchbook', 'Wobbly pencil lines, hand-drawn everything'],
  };

  const st = { boards: [], active: -1, level: 'solar', exists: {}, light: null };
  let settings = null;
  let uid = 1;
  const board = () => st.boards[st.active] || null;
  const levelIdx = () => LEVELS.findIndex((l) => l[0] === st.level);

  // ---------- small utils ----------
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }
  function rng(seed) { let x = seed || 7; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return (x % 100000) / 100000; }; }
  const f1 = (n) => n.toFixed(1);
  const baseName = (fp) => fp.split(/[\\/]/).pop().replace(/\.starboard$/i, '');

  // ---------- data model ----------
  function makeBoard(name) {
    return {
      id: uid++, name, filePath: null, dirty: true, undo: [], redo: [], sel: 'r', cam: null, saveTimer: null, media: null,
      data: {
        app: 'Starboard', version: 1, theme: 'galaxy', nid: 1, strings: [], trash: [],
        ideas: [{ id: 'r', title: name, text: '', tag: 'none', status: 'idea', parents: [], x: 0, y: 0, collapsed: false, blocks: [] }],
      },
    };
  }
  // True when the board holds anything the user would not want to lose.
  function hasContent(b) {
    const ideas = b.data.ideas;
    if (ideas.length > 1) return true;
    if ((b.data.strings || []).length || (b.data.trash || []).length) return true;
    const r = ideas[0];
    return !!(r && (r.text || (r.blocks || []).length));
  }
  function newIdea(b, o) {
    const id = 'i' + b.data.nid++;
    const idea = Object.assign({ id, title: 'New idea', text: '', tag: 'none', status: 'idea', parents: [], x: null, y: null, collapsed: false, blocks: [] }, o);
    b.data.ideas.push(idea);
    return idea;
  }
  const byId = (b) => { const m = {}; b.data.ideas.forEach((i) => { m[i.id] = i; }); return m; };
  const kidsOf = (b) => { const k = {}; b.data.ideas.forEach((i) => { const p = i.parents[0]; if (p) (k[p] = k[p] || []).push(i.id); }); return k; };
  const isLoose = (i) => i.id !== 'r' && !i.parents.length;
  function primaryDesc(id, kids) {
    const out = [], stack = [...(kids[id] || [])];
    while (stack.length) { const c = stack.pop(); out.push(c); (kids[c] || []).forEach((x) => stack.push(x)); }
    return out;
  }
  function anyDesc(b, id) {
    const out = new Set(), stack = [id];
    while (stack.length) {
      const k = stack.pop();
      b.data.ideas.forEach((i) => { if (i.parents.includes(k) && !out.has(i.id)) { out.add(i.id); stack.push(i.id); } });
    }
    return out;
  }
  function ancestors(id, m) {
    const out = new Set(), stack = [id];
    while (stack.length) { const n = m[stack.pop()]; if (!n) continue; n.parents.forEach((p) => { if (!out.has(p)) { out.add(p); stack.push(p); } }); }
    return out;
  }
  function pathOf(id, m) {
    const p = [], seen = new Set();
    let cur = m[id];
    while (cur && !seen.has(cur.id)) { seen.add(cur.id); p.unshift(cur.id); cur = m[cur.parents[0]]; }
    return p;
  }
  function hiddenSet(b, kids, m) {
    const hidden = new Set();
    b.data.ideas.forEach((i) => { if (i.collapsed) primaryDesc(i.id, kids).forEach((d) => hidden.add(d)); });
    return hidden;
  }
  const canBeParent = (b, parentId, childId) => parentId !== childId && !anyDesc(b, childId).has(parentId);

  // ---------- undo ----------
  function snap(b) {
    const d = b.data;
    return JSON.stringify({ ideas: d.ideas, strings: d.strings, trash: d.trash, theme: d.theme, nid: d.nid, sel: b.sel });
  }
  function pushUndo(b) { b.undo.push(snap(b)); if (b.undo.length > 100) b.undo.shift(); b.redo = []; }
  function restore(b, s) {
    const o = JSON.parse(s);
    Object.assign(b.data, { ideas: o.ideas, strings: o.strings, trash: o.trash, theme: o.theme, nid: o.nid });
    b.sel = byId(b)[o.sel] ? o.sel : 'r';
    markDirty(b);
    renderAll();
  }
  function undo() { const b = board(); if (!b || !b.undo.length) return; b.redo.push(snap(b)); restore(b, b.undo.pop()); }
  function redo() { const b = board(); if (!b || !b.redo.length) return; b.undo.push(snap(b)); restore(b, b.redo.pop()); }

  function markDirty(b) {
    b.dirty = true;
    renderTitle();
    renderBoards();
    if (settings.autosave !== false && b.filePath) {
      clearTimeout(b.saveTimer);
      b.saveTimer = setTimeout(() => saveBoard(b, { silent: true }), 1500);
    }
  }
  // Wrap an edit: snapshot for undo, change, mark dirty, redraw.
  function edit(fn, { render = true } = {}) {
    const b = board();
    if (!b) return;
    pushUndo(b);
    fn(b);
    markDirty(b);
    if (render) renderAll();
  }

  // ---------- layout ----------
  // Organic fan below the root; spacing fixed by a simple overlap relaxation.
  function relax(ctr, movable, iterations = 140) {
    const ids = Object.keys(ctr);
    const MX = CW + 40, MY = CH + 44;
    for (let it = 0; it < iterations; it++) {
      let moved = false;
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = ids[i], b = ids[j];
          const ma = movable.has(a), mb = movable.has(b);
          if (!ma && !mb) continue;
          const A = ctr[a], B = ctr[b];
          const dx = B[0] - A[0], dy = B[1] - A[1];
          const ox = MX - Math.abs(dx), oy = MY - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            moved = true;
            const fa = ma && mb ? 0.5 : ma ? 1 : 0, fb = 1 - fa;
            if (ox / MX < (oy / MY) * 0.5) { const s = (dx >= 0 ? 1 : -1) * ox; A[0] -= s * fa; B[0] += s * fb; }
            else { const s = (dy >= 0 ? 1 : -1) * oy; A[1] -= s * fa; B[1] += s * fb; }
          }
        }
      }
      if (!moved) break;
    }
  }
  function autoLayout(b, all) {
    const m = byId(b), kids = kidsOf(b);
    const leaves = {};
    const lc = (id) => {
      if (leaves[id] != null) return leaves[id];
      const ch = kids[id] || [];
      return (leaves[id] = ch.length ? ch.reduce((a, c) => a + lc(c), 0) : 1);
    };
    const RX = [0, 250, 430, 600, 760, 910, 1060], RY = [0, 190, 370, 540, 700, 850, 1000];
    const fan = {};
    const place = (id, a0, a1, d, idx) => {
      const am = (a0 + a1) / 2;
      const r = rng(hash(id));
      if (d === 0) fan[id] = [m.r.x || 0, m.r.y || 0];
      else {
        const k = Math.min(d, RX.length - 1);
        const stg = d >= 2 ? (idx % 2 ? 80 : -25) : 0;
        fan[id] = [fan.r[0] + Math.cos(am) * (RX[k] + stg) + (r() - 0.5) * 40, fan.r[1] + Math.sin(am) * (RY[k] + stg) + (r() - 0.5) * 30];
      }
      const ch = kids[id] || [];
      const tot = ch.reduce((a, c) => a + lc(c), 0);
      let a = a0;
      ch.forEach((c, i) => { const sp = (a1 - a0) * lc(c) / tot; place(c, a, a + sp, d + 1, i); a += sp; });
    };
    place('r', 0.2, Math.PI - 0.2, 0, 0);
    const ctr = {}, movable = new Set();
    let maxY = 0;
    b.data.ideas.forEach((i) => {
      if (!all && i.x != null) ctr[i.id] = [i.x, i.y];
      else if (fan[i.id]) { ctr[i.id] = fan[i.id].slice(); if (i.id !== 'r') movable.add(i.id); }
      if (ctr[i.id]) maxY = Math.max(maxY, ctr[i.id][1]);
    });
    // ideas outside the tree (loose, or whose primary chain is broken)
    let n = 0;
    b.data.ideas.forEach((i) => {
      if (ctr[i.id]) return;
      ctr[i.id] = [(m.r.x || 0) - 300 + (n % 4) * 200, maxY + 180 + Math.floor(n / 4) * 90];
      movable.add(i.id);
      n++;
    });
    relax(ctr, movable);
    b.data.ideas.forEach((i) => { if (ctr[i.id]) { i.x = Math.round(ctr[i.id][0]); i.y = Math.round(ctr[i.id][1]); } });
  }
  // Place a new idea next to its parent, pointing away from the grandparent.
  function placeNear(b, idea, parent) {
    const m = byId(b);
    let ang = Math.PI / 2;
    const gp = m[parent.parents[0]];
    if (gp) ang = Math.atan2(parent.y - gp.y, parent.x - gp.x);
    const sib = (kidsOf(b)[parent.id] || []).length;
    ang += ((sib % 5) - 2) * 0.45;
    const ctr = {};
    b.data.ideas.forEach((i) => { if (i.x != null) ctr[i.id] = [i.x, i.y]; });
    ctr[idea.id] = [parent.x + Math.cos(ang) * 230, parent.y + Math.sin(ang) * 170];
    relax(ctr, new Set([idea.id]));
    idea.x = Math.round(ctr[idea.id][0]);
    idea.y = Math.round(ctr[idea.id][1]);
  }
  function ensureLayout(b) {
    if (b.data.ideas.some((i) => i.x == null)) autoLayout(b, false);
  }

  // ---------- camera (solar system) ----------
  const main = $('#sbMain');
  const world = $('#sbWorld');
  function mainSize() { const r = main.getBoundingClientRect(); return { w: r.width || 800, h: r.height || 600 }; }
  function cam() {
    const b = board();
    if (!b.cam) { const { w } = mainSize(); const r = byId(b).r; b.cam = { s: 1, tx: w / 2 - r.x, ty: 120 - r.y }; }
    return b.cam;
  }
  function applyCam(glide) {
    const c = cam();
    world.classList.toggle('glide', !!glide);
    world.style.transform = `translate(${c.tx}px, ${c.ty}px) scale(${c.s})`;
    drawMini();
  }
  function centerOn(id, glide = true) {
    const b = board(); const i = byId(b)[id]; if (!i) return;
    const c = cam(); const { w, h } = mainSize();
    c.tx = w / 2 - i.x * c.s; c.ty = h / 2 - i.y * c.s;
    applyCam(glide);
  }
  function zoomAt(mx, my, s) {
    const c = cam();
    s = Math.max(0.3, Math.min(2.2, s));
    const wx = (mx - c.tx) / c.s, wy = (my - c.ty) / c.s;
    c.s = s; c.tx = mx - wx * s; c.ty = my - wy * s;
    applyCam(false);
  }

  // ---------- drawing helpers ----------
  function edgePoint(P, Q, pad) {
    const dx = Q[0] - P[0], dy = Q[1] - P[1];
    const tx = Math.abs(dx) > 0.01 ? (CW / 2 + pad) / Math.abs(dx) : 1e9;
    const ty = Math.abs(dy) > 0.01 ? (CH / 2 + pad) / Math.abs(dy) : 1e9;
    const t = Math.min(tx, ty, 0.45);
    return [P[0] + dx * t, P[1] + dy * t];
  }
  function pencil(A, B, seed) {
    const r = rng(seed);
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const a = 3 + r() * 6, b2 = 4 + r() * 8;
    const s0 = [A[0] - ux * a, A[1] - uy * a], e0 = [B[0] + ux * b2, B[1] + uy * b2];
    const bow = (r() - 0.5) * L * 0.09;
    const mx = (s0[0] + e0[0]) / 2 - uy * bow, my = (s0[1] + e0[1]) / 2 + ux * bow;
    const out = [`M${f1(s0[0])} ${f1(s0[1])} Q${f1(mx)} ${f1(my)} ${f1(e0[0])} ${f1(e0[1])}`];
    if (r() < 0.3) out.push(`M${f1(s0[0] + ux * 8 + 1.5)} ${f1(s0[1] + uy * 8 + 1)} Q${f1(mx + 2)} ${f1(my - 1.5)} ${f1(e0[0] - ux * 14)} ${f1(e0[1] - uy * 14 + 1)}`);
    return out;
  }
  function scribble(cx, cy, rx, ry, seed) {
    const r = rng(seed); const a0 = r() * 6.28; const pts = [];
    for (let i = 0; i <= 34; i++) { const t = a0 + i / 34 * Math.PI * 2.25; const k = (0.9 + i / 34 * 0.16) * (1 + (r() - 0.5) * 0.08); pts.push(f1(cx + Math.cos(t) * rx * k) + ' ' + f1(cy + Math.sin(t) * ry * k)); }
    return 'M' + pts.join(' L');
  }
  function skStar(sz, seed) {
    const r = rng(seed); const R = sz * 0.9, ri = R * (0.36 + r() * 0.14); const a0 = -Math.PI / 2 + (r() - 0.5) * 0.6; const pts = [];
    for (let i = 0; i <= 10; i++) { const a = a0 + i * Math.PI / 5 + (r() - 0.5) * 0.2; const rad = (i % 2 ? ri : R) * (1 + (r() - 0.5) * 0.28); pts.push([sz + Math.cos(a) * rad, sz + Math.sin(a) * rad]); }
    pts[10] = [pts[10][0] + (r() - 0.5) * sz * 0.35, pts[10][1] + (r() - 0.5) * sz * 0.3];
    return 'M' + pts.map((p) => f1(p[0]) + ' ' + f1(p[1])).join(' L');
  }
  function pinSVG(c, w = 18) {
    const h = Math.round(w * 34 / 24);
    return `<svg width="${w}" height="${h}" viewBox="0 0 24 34" style="overflow:visible;display:block" aria-hidden="true"><ellipse cx="17" cy="31.5" rx="5" ry="1.6" fill="rgba(0,0,0,.28)"/><path d="M12.2 19.5L15.6 31" stroke="#8E959C" stroke-width="1.3" stroke-linecap="round"/><g transform="rotate(14 12 12)"><rect x="4.5" y="15.5" width="15" height="4.5" rx="2.2" fill="${c}"/><rect x="8.5" y="7.5" width="7" height="9" rx="1.2" fill="${c}"/><rect x="3.5" y="1.5" width="17" height="7" rx="3" fill="${c}"/><rect x="12.5" y="7.5" width="3" height="9" fill="rgba(0,0,0,.18)"/><rect x="3.5" y="5.5" width="17" height="3" rx="1.5" fill="rgba(0,0,0,.16)"/><rect x="4.5" y="17.5" width="15" height="2.5" rx="1.2" fill="rgba(0,0,0,.18)"/><rect x="5.5" y="2.6" width="6" height="1.8" rx=".9" fill="#fff" opacity=".6"/></g></svg>`;
  }

  // Meteor rings around galaxy-theme cards: pre-built SVG backgrounds.
  function ringURL(seed, palette, glow) {
    const r = rng(seed); const W = CW + 28, H = CH + 28; const hw = CW / 2 + 7, hh = CH / 2 + 7; let parts = '';
    for (let k = 0; k < 64; k++) {
      const t = k / 64 * Math.PI * 2 + r() * 0.09; const c = Math.cos(t), s = Math.sin(t);
      const x = hw * Math.sign(c) * Math.pow(Math.abs(c), 0.35), y = hh * Math.sign(s) * Math.pow(Math.abs(s), 0.35);
      const L = Math.hypot(x, y) || 1, off = (r() - 0.5) * 10;
      const px = W / 2 + x + x / L * off, py = H / 2 + y + y / L * off;
      const sz = r() < 0.12 ? 1.6 + r() * 1.2 : 0.5 + r() * 0.9;
      const col = palette[Math.floor(r() * palette.length)];
      const op = (0.5 + r() * 0.5).toFixed(2);
      if (r() < 0.16) parts += `<circle cx="${f1(px)}" cy="${f1(py)}" r="${f1(sz * 2.4)}" fill="${glow}" opacity=".25"/>`;
      parts += `<ellipse cx="${f1(px)}" cy="${f1(py)}" rx="${f1(sz)}" ry="${f1(sz * (0.7 + r() * 0.5))}" fill="${col}" opacity="${op}"/>`;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts}</svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }
  function buildRingStyles() {
    let css = '';
    for (let v = 0; v < 4; v++) {
      css += `.theme-galaxy .sb-card.ring${v}::before{background-image:${ringURL(100 + v, ['#7D8196', '#A3A9C2', '#6B6576', '#C9BDA2'], '#C8D2FF')}}\n`;
      css += `.theme-galaxy .sb-card.ring${v}.onpath::before{background-image:${ringURL(100 + v, ['#AEB8E6', '#C7D0F5', '#9AA6D8'], '#D8E0FF')}}\n`;
      css += `.theme-galaxy .sb-card.ring${v}.sel::before{background-image:${ringURL(100 + v, ['#C7D2FF', '#E2E8FF', '#9FB3FF'], '#9FB3FF')}}\n`;
    }
    const el = document.createElement('style');
    el.textContent = css;
    document.head.appendChild(el);
  }
  function buildStars() {
    const r = rng(42); let html = '';
    for (let i = 0; i < 150; i++) {
      const x = r() * 100, y = r() * 100, z = r(), s = z > 0.9 ? 2.4 : 1.3;
      html += `<span class="star${z > 0.8 ? ' twk' : ''}" style="left:${f1(x)}%;top:${f1(y)}%;width:${s}px;height:${s}px;opacity:${(0.2 + z * 0.6).toFixed(2)};animation-delay:${(z * 3).toFixed(2)}s"></span>`;
    }
    for (let i = 0; i < 40; i++) {
      const x = r() * 100, y = r() * 100, z = r();
      html += `<span class="mark" style="left:${f1(x)}%;top:${f1(y)}%;font-size:${(14 + z * 10).toFixed(0)}px;opacity:${(0.15 + z * 0.25).toFixed(2)};transform:rotate(${(z * 40 - 20).toFixed(0)}deg)">${z > 0.5 ? '+' : '·'}</span>`;
    }
    $('#sbStars').innerHTML = html;
  }

  // ================= rendering =================
  const sec = $('#starboard');
  function theme() { const b = board(); return b ? b.data.theme : 'galaxy'; }
  function renderTitle() {
    renderSyncDot();
    if (!PS.app || PS.app.module !== 'star') return;
    const b = board();
    $('#projTitle').textContent = b ? `— ${b.name}${b.dirty ? ' •' : ''}` : '';
  }
  function renderBoards() {
    const orb = (b) => b.data.theme === 'galaxy' ? 'radial-gradient(circle,#fff 0%,#9FB3FF 35%,rgba(0,0,0,0) 72%)' : b.data.theme === 'cork' ? '#b98a5a' : '#f5f0e4';
    $('#sbBoards').innerHTML = st.boards.map((b, i) => `<div class="sb-board${i === st.active ? ' on' : ''}" data-board="${i}" role="button" tabindex="0">
      <span class="orb" style="background:${orb(b)}"></span>
      <span><span class="nm">${b.dirty ? '• ' : ''}${esc(b.name)}</span><span class="meta">${b.data.ideas.length} ideas</span></span>
      <button class="x" data-closeboard="${i}" title="Close board" aria-label="Close board">×</button></div>`).join('')
      || '<div class="sb-note">No open boards</div>';
    const rec = (settings.recentBoards || []);
    $('#sbRecent').innerHTML = rec.length ? rec.map((fp) => `<button class="sb-recent" data-recent="${esc(fp)}" title="${esc(fp)}">${esc(baseName(fp))}</button>`).join('') : '<div class="sb-note">Saved boards appear here</div>';
  }
  function renderMenu() {
    const b = board();
    $('#sbTrashBtn').textContent = `Trash (${b ? b.data.trash.reduce((a, t) => a + t.ideas.length, 0) : 0})`;
  }
  function renderThemePop() {
    const names = showNames();
    $('#sbThemePop').innerHTML = Object.keys(THEMES).map((k) => `<button class="theme-opt${theme() === k ? ' on' : ''}" data-theme="${k}"><span class="sw ${k}"></span><span><b>${THEMES[k][0]}</b><small>${THEMES[k][1]}</small></span></button>`).join('')
      + `<div class="pop-title">Options</div><button class="pop-item${names ? ' on' : ''}" data-shownames="1">${names ? '✓ ' : ''}Show file names<small>Under each photo and beside each audio or video, here and in anything you export</small></button>`;
  }
  function renderTrashPop() {
    const b = board();
    const items = b ? b.data.trash : [];
    $('#sbTrashPop').innerHTML = '<div class="pop-title">Trash</div>' + (items.length
      ? items.map((t, i) => `<div class="trash-item"><span class="grow">${esc(t.ideas[0].title || 'Untitled idea')}${t.ideas.length > 1 ? ` <span style="opacity:.6">+${t.ideas.length - 1}</span>` : ''}</span><button class="chip" data-restore="${i}">Restore</button></div>`).join('') + '<button class="chip" id="sbEmptyTrash" style="align-self:flex-end;margin-top:4px">Empty trash…</button>'
      : '<div class="small muted">The trash is empty</div>');
  }

  function renderAll() {
    const b = board();
    sec.classList.remove('theme-galaxy', 'theme-cork', 'theme-sketch');
    sec.classList.add('theme-' + theme());
    sec.classList.toggle('lvl-universe', st.level === 'universe');
    const li = levelIdx();
    sec.classList.toggle('no-insp', !b || li < 2);
    $('#sbEmpty').classList.toggle('hidden', !!b || st.level === 'universe');
    ['universe', 'galaxy', 'solar', 'planet'].forEach((l) => $('#sb' + l[0].toUpperCase() + l.slice(1)).classList.toggle('hidden', st.level !== l || (!b && l !== 'universe')));
    $('#sbTop').classList.toggle('hidden', !b || li < 2 || !b.sel);
    $('#sbMini').classList.toggle('hidden', !b || st.level !== 'solar');
    renderTitle(); renderBoards(); renderMenu(); renderZoom();
    if (st.level === 'universe') renderUniverse();
    if (!b) return;
    if (st.level === 'galaxy') renderGalaxy();
    if (st.level === 'solar') renderSolar();
    if (st.level === 'planet') renderPlanet();
    renderCrumbs();
    if (li >= 2) renderInspector();
    if (st.level !== 'planet' && st.light) st.light = null;
    renderLight();
  }

  function renderZoom() {
    const li = levelIdx();
    $('#sbZoom').innerHTML = `<button class="z" data-zoom="-1" aria-label="Zoom out">−</button>` + LEVELS.map(([id, l], i) => `<button data-level="${id}" class="${i === li ? 'on' : ''}">${l}</button>`).join('') + `<button class="z" data-zoom="1" aria-label="Zoom in">+</button>`;
  }
  function renderCrumbs() {
    const b = board(); const m = byId(b);
    const path = b.sel ? pathOf(b.sel, m) : [];
    $('#sbCrumbs').innerHTML = path.map((id, i) => `<button data-go="${id}" class="${id === b.sel ? 'on' : ''}">${esc(m[id].title || 'Untitled idea')}</button>${i < path.length - 1 ? '<span>›</span>' : ''}`).join('');
    $('#sbPlay').textContent = playTimer ? '■ Stop' : '▶ Play path';
  }

  // ---------- solar system ----------
  function renderSolar() {
    const b = board();
    ensureLayout(b);
    const th = theme();
    const m = byId(b), kids = kidsOf(b), hidden = hiddenSet(b, kids, m);
    const anc = ancestors(b.sel, m);
    const onPath = (id) => id === b.sel || anc.has(id);
    const vis = b.data.ideas.filter((i) => !hidden.has(i.id));
    let html = '';
    vis.forEach((i) => {
      const h = hash(i.id);
      const kc = (kids[i.id] || []).length;
      const rot = th === 'cork' ? ((h % 5) - 2) * 0.9 : th === 'sketch' ? ((h % 5) - 2) * 0.8 : 0;
      const nb = (i.blocks || []).length;
      const meta = STATUS[i.status] + (kc ? ` · ${kc} ${kc > 1 ? 'children' : 'child'}` : '') + (nb ? ` · ${nb} item${nb > 1 ? 's' : ''}` : '') + (i.parents.length > 1 ? ' · 2 parents' : '') + (i.collapsed ? ' · folded' : '');
      html += `<div class="sb-card f${h % 4} ring${h % 4}${i.id === b.sel ? ' sel' : ''}${onPath(i.id) ? ' onpath' : ''}${isLoose(i) ? ' loose' : ''}" data-id="${i.id}" style="left:${i.x - CW / 2}px;top:${i.y - CH / 2}px;--rot:${rot}deg;animation-delay:-${(h % 60) / 10}s">`
        + (th === 'cork' ? `<span class="sb-pin">${pinSVG(PIN[i.tag])}</span>` : '')
        + `<div class="sb-t"><span class="sb-dot" style="background:${TAGS[i.tag][1]}"></span><span class="sb-ttl">${esc(i.title || 'Untitled idea')}</span></div>`
        + `<div class="sb-m">${esc(meta)}</div>`
        + (kc ? `<button class="sb-fold" data-fold="${i.id}" title="${i.collapsed ? 'Expand' : 'Collapse'} branch" aria-label="${i.collapsed ? 'Expand' : 'Collapse'} branch">${i.collapsed ? '+' : '−'}</button>` : '')
        + `<span class="sb-handle" data-handle="${i.id}" title="Drag onto another idea to connect, or onto empty space to create a child"></span></div>`;
    });
    const visSet = new Set(vis.map((i) => i.id));
    b.data.strings.forEach((s) => {
      if (!visSet.has(s.a) || !visSet.has(s.b) || !s.label) return;
      const A = m[s.a], B = m[s.b];
      html += `<span class="sb-strlabel" style="left:${(A.x + B.x) / 2}px;top:${(A.y + B.y) / 2 + 18}px">${esc(s.label)}</span>`;
    });
    $('#sbCards').innerHTML = html;
    drawLines(b, m, visSet, onPath);
    applyCam(false);
  }
  function drawLines(b, m, visSet, onPath) {
    const th = theme();
    const mk = th === 'galaxy' ? 'rgba(210,220,255,.75)' : th === 'cork' ? '#3E2410' : '#2B2B2B';
    let out = `<defs><marker id="sbArr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1 1.5L8.5 5L1 8.5" fill="none" stroke="${mk}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;
    b.data.ideas.forEach((i) => {
      if (!visSet.has(i.id)) return;
      i.parents.forEach((p, pi) => {
        if (!visSet.has(p)) return;
        const P = [m[p].x, m[p].y], Q = [i.x, i.y];
        const A = edgePoint(P, Q, th === 'galaxy' ? 14 : 8), B = edgePoint(Q, P, th === 'galaxy' ? 16 : 12);
        const on = onPath(i.id) && onPath(p);
        const dash = pi > 0 ? ' stroke-dasharray="6 5"' : '';
        if (th === 'galaxy') {
          out += `<path d="M${f1(A[0])} ${f1(A[1])} L${f1(B[0])} ${f1(B[1])}" stroke="${on ? 'rgba(205,215,255,.75)' : 'rgba(190,200,255,.3)'}" stroke-width="${on ? 1.6 : 1.1}" fill="none"${dash} marker-end="url(#sbArr)"/>`;
        } else if (th === 'cork') {
          const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2 + 18;
          out += `<path d="M${f1(A[0])} ${f1(A[1])} Q${f1(mx)} ${f1(my)} ${f1(B[0])} ${f1(B[1])}" stroke="${on ? '#3E2410' : 'rgba(70,45,22,.8)'}" stroke-width="${on ? 2 : 1.5}" fill="none"${dash} marker-end="url(#sbArr)"/>`;
        } else {
          pencil(A, B, hash(i.id + p)).forEach((d, k) => {
            out += `<path d="${d}" stroke="#2B2B2B" stroke-width="${k ? 0.9 : 1.5}" opacity="${k ? 0.6 : 0.9}" fill="none" stroke-linecap="round"${dash}${k ? '' : ' marker-end="url(#sbArr)"'}/>`;
          });
        }
      });
    });
    const red = th === 'galaxy' ? 'rgba(255,100,100,.6)' : th === 'cork' ? '#C81E1E' : '#B3261E';
    b.data.strings.forEach((s) => {
      if (!visSet.has(s.a) || !visSet.has(s.b)) return;
      const P = [m[s.a].x, m[s.a].y], Q = [m[s.b].x, m[s.b].y];
      const M = [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2 + 36];
      out += `<path d="M${f1(P[0])} ${f1(P[1])} Q${f1(M[0])} ${f1(M[1])} ${f1(Q[0])} ${f1(Q[1])}" stroke="${red}" stroke-width="${th === 'cork' ? 2.2 : 1.4}" fill="none"/>`;
    });
    $('#sbLines').innerHTML = out;
  }
  function drawMini() {
    const cvs = $('#sbMini');
    const b = board();
    if (!b || st.level !== 'solar') return;
    const ctx = cvs.getContext('2d');
    const W = cvs.width, H = cvs.height;
    ctx.clearRect(0, 0, W, H);
    const ideas = b.data.ideas.filter((i) => i.x != null);
    if (!ideas.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    ideas.forEach((i) => { x0 = Math.min(x0, i.x); y0 = Math.min(y0, i.y); x1 = Math.max(x1, i.x); y1 = Math.max(y1, i.y); });
    x0 -= 200; y0 -= 150; x1 += 200; y1 += 150;
    const k = Math.min(W / (x1 - x0), H / (y1 - y0));
    const ox = (W - (x1 - x0) * k) / 2, oy = (H - (y1 - y0) * k) / 2;
    b.mini = { x0, y0, k, ox, oy };
    ideas.forEach((i) => {
      ctx.fillStyle = i.id === b.sel ? '#9FB3FF' : TAGS[i.tag][1];
      ctx.fillRect(ox + (i.x - x0) * k - 6, oy + (i.y - y0) * k - 3, 12, 6);
    });
    const c = cam(); const { w, h } = mainSize();
    ctx.strokeStyle = '#9FB3FF'; ctx.lineWidth = 2;
    ctx.strokeRect(ox + (-c.tx / c.s - x0) * k, oy + (-c.ty / c.s - y0) * k, (w / c.s) * k, (h / c.s) * k);
  }

  // ---------- galaxy ----------
  function galaxyPositions(b, w, h) {
    const m = byId(b), kids = kidsOf(b);
    const cx = w / 2, cy = h / 2 + 10;
    const R = Math.min(w, h);
    const pos = { r: [cx, cy] };
    const top = kids.r || [];
    const walk = (id, ang, spread, d) => {
      const ch = kids[id] || [];
      ch.forEach((c, j) => {
        const a = ang + (ch.length > 1 ? (j - (ch.length - 1) / 2) * spread / ch.length : 0);
        const r = rng(hash(c));
        const rad = R * (0.16 + d * 0.11) + (r() - 0.5) * R * 0.04;
        pos[c] = [cx + Math.cos(a) * rad * 1.25, cy + Math.sin(a) * rad];
        walk(c, a, spread * 0.6, d + 1);
      });
    };
    top.forEach((id, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / top.length;
      const r = rng(hash(id));
      const rad = R * 0.16 + (r() - 0.5) * R * 0.03;
      pos[id] = [cx + Math.cos(a) * rad * 1.25, cy + Math.sin(a) * rad];
      walk(id, a, Math.min(1.6, 5 / Math.max(1, top.length)), 2);
    });
    let n = 0;
    b.data.ideas.forEach((i) => {
      if (pos[i.id]) return;
      const a = n * 2.4 + 0.5; n++;
      pos[i.id] = [cx + Math.cos(a) * R * 0.58, cy + Math.sin(a) * R * 0.44];
    });
    Object.values(pos).forEach((p) => { p[0] = Math.max(30, Math.min(w - 30, p[0])); p[1] = Math.max(70, Math.min(h - 70, p[1])); });
    return { pos, kids, m, top, cx, cy };
  }
  function renderGalaxy() {
    const b = board(); const th = theme();
    const { w, h } = mainSize();
    const { pos, kids, m, top, cx, cy } = galaxyPositions(b, w, h);
    const anc = ancestors(b.sel, m);
    const onPath = (id) => id === b.sel || anc.has(id);
    let neb = '', lines = '', stars = '';
    if (th === 'galaxy') {
      top.forEach((id) => {
        const p = pos[id]; const col = TAGS[m[id].tag][1];
        neb += `<span class="sb-neb" style="left:${p[0] - 170}px;top:${p[1] - 140}px;width:340px;height:280px;background:radial-gradient(ellipse at center,${m[id].tag === 'none' ? '#7F8FD6' : col}30 0%,rgba(0,0,0,0) 70%)"></span>`;
      });
    }
    b.data.ideas.forEach((i) => i.parents.forEach((p, pi) => {
      if (!pos[p]) return;
      const A = pos[p], B = pos[i.id]; const on = onPath(i.id) && onPath(p);
      const dash = pi > 0 ? ' stroke-dasharray="4 5"' : '';
      if (th === 'galaxy') lines += `<path d="M${f1(A[0])} ${f1(A[1])} L${f1(B[0])} ${f1(B[1])}" stroke="${on ? 'rgba(190,205,255,.4)' : 'rgba(255,255,255,.08)'}" stroke-width="${on ? 1.2 : 0.8}" fill="none"${dash}/>`;
      else if (th === 'cork') lines += `<path d="M${f1(A[0])} ${f1(A[1])} Q${f1((A[0] + B[0]) / 2)} ${f1((A[1] + B[1]) / 2 + 14)} ${f1(B[0])} ${f1(B[1])}" stroke="${on ? '#3E2410' : 'rgba(70,45,22,.75)'}" stroke-width="${on ? 1.8 : 1.3}" fill="none"${dash}/>`;
      else pencil(A, B, hash(i.id + p)).forEach((d, k) => { lines += `<path d="${d}" stroke="#333" stroke-width="${k ? 0.8 : 1.3}" fill="none"${dash}/>`; });
    }));
    if (th === 'sketch') top.forEach((id) => { const p = pos[id]; lines += `<path d="${scribble(p[0] + (p[0] - cx) * 0.5, p[1] + (p[1] - cy) * 0.5, 150, 105, hash(id))}" stroke="rgba(50,50,50,.35)" stroke-width="1.1" fill="none"/>`; });
    const red = th === 'galaxy' ? 'rgba(255,110,110,.28)' : th === 'cork' ? '#C81E1E' : '#B3261E';
    b.data.strings.forEach((s) => { const A = pos[s.a], B = pos[s.b]; if (A && B) lines += `<path d="M${f1(A[0])} ${f1(A[1])} Q${f1((A[0] + B[0]) / 2)} ${f1((A[1] + B[1]) / 2 + 36)} ${f1(B[0])} ${f1(B[1])}" stroke="${red}" stroke-width="${th === 'cork' ? 1.8 : 1}" fill="none"/>`; });
    b.data.ideas.forEach((i, ni) => {
      const p = pos[i.id]; const d = primaryDesc(i.id, kids).length; const col = TAGS[i.tag][1]; const sel = i.id === b.sel; const lo = isLoose(i);
      let inner;
      if (th === 'galaxy') { const sz = Math.min(28, 6 + d * 1.6 + (i.id === 'r' ? 6 : 0)); inner = `<span style="display:block;width:${sz}px;height:${sz}px;border-radius:50%;background:radial-gradient(circle,#fff 0%,${col} 55%,rgba(0,0,0,0) 75%);box-shadow:0 0 ${f1(sz * 1.6)}px ${f1(sz * 0.35)}px ${col}${lo ? '33' : '88'};opacity:${lo ? 0.45 : 1}"></span>`; }
      else if (th === 'cork') { const pw = Math.round(20 + Math.min(d, 8) * 2 + (i.id === 'r' ? 6 : 0)); inner = pinSVG(PIN[i.tag], pw); }
      else {
        const sz = 7 + Math.min(d, 8) * 2 + (i.id === 'r' ? 5 : 0);
        let paths = `<path d="${skStar(sz, hash(i.id))}" stroke="#333" stroke-width="1.4" opacity=".9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
        if (sel) paths += `<path d="${scribble(sz, sz, sz * 1.1, sz * 1.1, hash(i.id) + 9)}" stroke="#333" stroke-width="1.2" fill="none"/>`;
        inner = `<svg width="${sz * 2}" height="${sz * 2}" viewBox="0 0 ${sz * 2} ${sz * 2}" style="overflow:visible" aria-hidden="true">${paths}</svg>`;
      }
      const showLabel = th === 'cork' || d > 0 || sel || i.id === 'r';
      const rot = th === 'sketch' ? (hash(i.id) % 7) - 3 : th === 'cork' ? (hash(i.id) % 5) - 2 : 0;
      stars += `<button class="sb-star${sel ? ' sel' : ''}${th === 'galaxy' ? ' g' : ''}" data-star="${i.id}" title="${esc(i.title)}" aria-label="${esc(i.title)}" style="left:${f1(p[0])}px;top:${f1(p[1])}px;animation-delay:-${ni % 9}s">${inner}${showLabel ? `<span class="lbl" style="transform:translateX(-50%) rotate(${rot}deg)">${esc(i.title || 'Untitled idea')}</span>` : ''}</button>`;
    });
    $('#sbGalaxy').innerHTML = `${neb}<svg id="sbGLines" xmlns="http://www.w3.org/2000/svg">${lines}</svg>${stars}<div class="sb-head">${esc(b.name)} · overview</div><div class="sb-sub">Brighter stars hold more ideas · click to select · double-click to open the map there</div>`;
  }

  // ---------- universe ----------
  async function renderUniverse() {
    const { w, h } = mainSize();
    const th = theme();
    const items = st.boards.map((b, i) => ({ name: b.name, n: b.data.ideas.length, open: i, path: b.filePath }));
    (settings.recentBoards || []).forEach((fp) => { if (!st.boards.some((b) => b.filePath === fp)) items.push({ name: baseName(fp), n: 10, open: -1, path: fp, closed: true }); });
    const pending = items.filter((it) => it.closed && !(it.path in st.exists));
    if (pending.length) {
      await Promise.all(pending.map(async (it) => { st.exists[it.path] = await api.fileExists(it.path); }));
    }
    const cols = Math.max(1, Math.ceil(Math.sqrt(items.length * 1.6)));
    const rows = Math.max(1, Math.ceil(items.length / cols));
    const cellW = w / cols, cellH = (h - 90) / rows;
    const hues = ['#9FB3FF', '#FF8FB1', '#79D3A8', '#F2C14E', '#C49BFF', '#7FD6E0'];
    let html = `<div class="sb-head">All your boards</div>`;
    if (!items.length) html += `<div class="sb-sub">Create or open a board and it appears here</div>`;
    items.forEach((it, idx) => {
      const r = rng(hash(it.name + idx));
      const cx = cellW * (idx % cols + 0.5) + (r() - 0.5) * cellW * 0.25;
      const cy = 60 + cellH * (Math.floor(idx / cols) + 0.5) + (r() - 0.5) * cellH * 0.2;
      const missing = it.closed && st.exists[it.path] === false;
      const meta = missing ? 'File not found' : it.closed ? 'Not open' : `${it.n} ideas`;
      const hue = hues[idx % hues.length];
      const data = `data-uopen="${it.open}" data-upath="${esc(it.path || '')}"`;
      if (th === 'galaxy') {
        const R = Math.min(cellW, cellH) * 0.28 * (0.8 + Math.min(it.n, 60) / 120); const S = R * 2.4; const tilt = r() * 70 - 35;
        let dots = '';
        const N = 150 + Math.min(it.n, 80) * 2;
        for (let k = 0; k < N; k++) {
          let x, y, sz, op, c;
          if (k % 4 === 3) { const a = r() * 6.28, rad = Math.pow(r(), 0.6) * R * 1.1; x = Math.cos(a) * rad; y = Math.sin(a) * rad; sz = 0.7 + r() * 1.1; op = 0.12 + r() * 0.25; c = '#CFD6FF'; }
          else { const arm = k % 2, t = Math.pow(r(), 0.75), ang = t * 5.4 + arm * Math.PI, rad = 5 + t * R, sc = (1 - t) * 5 + 4; x = Math.cos(ang) * rad + (r() - 0.5) * sc * 2; y = Math.sin(ang) * rad + (r() - 0.5) * sc * 2; sz = (1 - t) * 2.2 + 0.6 + r() * 0.9; op = 0.3 + (1 - t) * 0.65; c = ['#FFFFFF', '#DDE4FF', hue, '#FFE9C7', '#FFFFFF'][Math.floor(r() * 5)]; }
          dots += `<span style="position:absolute;left:${f1(S / 2 + x)}px;top:${f1(S / 2 + y)}px;width:${f1(sz)}px;height:${f1(sz)}px;border-radius:50%;background:${c};opacity:${(missing ? op * 0.3 : op).toFixed(2)}"></span>`;
        }
        html += `<button class="sb-gal" ${data} aria-label="Open ${esc(it.name)}" style="left:${f1(cx - S / 2)}px;top:${f1(cy - S / 2)}px;width:${f1(S)}px;height:${f1(S)}px;animation:sbFloat ${14 + idx * 3}s ease-in-out infinite">
          <span style="position:absolute;left:${f1(S / 2 - R * 1.2)}px;top:${f1(S / 2 - R * 1.2)}px;width:${f1(R * 2.4)}px;height:${f1(R * 2.4)}px;border-radius:50%;background:radial-gradient(circle,${hue}1F 0%,rgba(0,0,0,0) 62%)"></span>
          <span style="position:absolute;inset:0;transform:rotate(${tilt.toFixed(0)}deg) scaleY(.5)"><span style="position:absolute;left:${f1(S / 2 - R * 0.6)}px;top:${f1(S / 2 - R * 0.6)}px;width:${f1(R * 1.2)}px;height:${f1(R * 1.2)}px;border-radius:50%;background:radial-gradient(circle,rgba(255,250,235,.95) 0%,${hue}AA 14%,${hue}2A 42%,rgba(0,0,0,0) 70%);opacity:${missing ? 0.15 : 1}"></span>${dots}</span>
          <span class="lbl" style="top:${f1(S / 2 + R * 0.55)}px;color:#E8EAF6;font-size:13px;text-shadow:0 0 8px #000">${esc(it.name)}<small>${meta}</small></span></button>`;
      } else if (th === 'cork') {
        const bw = Math.min(cellW * 0.7, 140 + Math.min(it.n, 60) * 2), bh = bw * 0.7, rot = (r() - 0.5) * 5;
        let minis = '';
        const k = Math.min(10, 3 + Math.round(Math.min(it.n, 60) / 5));
        for (let i = 0; i < k; i++) { const pc = ['#D33', '#2F6FD6', '#E2A21B', '#3A9D5D'][Math.floor(r() * 4)]; minis += `<span style="position:absolute;left:${(8 + r() * (bw - 52)).toFixed(0)}px;top:${(8 + r() * (bh - 42)).toFixed(0)}px;width:${(22 + r() * 16).toFixed(0)}px;height:${(16 + r() * 12).toFixed(0)}px;background:${r() > 0.3 ? '#FFFDF5' : '#FFF3A8'};box-shadow:0 1px 2px rgba(0,0,0,.35);transform:rotate(${((r() - 0.5) * 16).toFixed(0)}deg);border-top:3px solid ${pc}"></span>`; }
        html += `<button class="sb-gal" ${data} aria-label="Open ${esc(it.name)}" style="left:${f1(cx - bw / 2)}px;top:${f1(cy - bh / 2)}px;width:${f1(bw)}px;height:${f1(bh)}px;box-sizing:content-box;border:10px solid #8A5A2E;border-radius:4px;box-shadow:0 16px 26px rgba(0,0,0,.22);transform:rotate(${rot.toFixed(1)}deg);opacity:${missing ? 0.45 : 1};background-color:#b98a5a;background-image:radial-gradient(rgba(90,55,25,.35) 1px,transparent 1.6px);background-size:9px 9px">${minis}
          <span class="lbl" style="top:calc(100% + 18px);padding:4px 10px;background:#fff;box-shadow:0 2px 4px rgba(0,0,0,.2);font-size:12px;color:#2A1C10">${esc(it.name)}<small>${meta}</small></span></button>`;
      } else {
        const bw = Math.min(cellW * 0.55, 110 + Math.min(it.n, 60) * 1.4), bh = bw * 1.35, rot = (r() - 0.5) * 18;
        const cv = ['#2F5D8A', '#E0B13A', '#3F7D5A', '#7A4A8F', '#C2553A'][idx % 5];
        html += `<button class="sb-gal" ${data} aria-label="Open ${esc(it.name)}" style="left:${f1(cx - bw / 2)}px;top:${f1(cy - bh / 2)}px;width:${f1(bw)}px;height:${f1(bh)}px;border-radius:4px 12px 12px 4px;background:${cv};box-shadow:0 18px 26px rgba(0,0,0,.45),inset -3px 0 0 rgba(0,0,0,.15);transform:rotate(${rot.toFixed(1)}deg);opacity:${missing ? 0.5 : 1}">
          <span style="position:absolute;left:0;top:0;bottom:0;width:16px;background:rgba(0,0,0,.22);border-radius:4px 0 0 4px"></span>
          <span style="position:absolute;right:-5px;top:6px;bottom:6px;width:6px;background:repeating-linear-gradient(#F4EFE2 0 2px,#D8D0BD 2px 3px);border-radius:0 3px 3px 0"></span>
          <span style="position:absolute;right:${f1(bw * 0.14)}px;top:-2px;bottom:-2px;width:7px;background:#1B1B1B;border-radius:2px"></span>
          <span class="lbl" style="left:20%;top:18%;transform:rotate(${(-rot * 0.2).toFixed(1)}deg);width:56%;padding:8px 6px;background:#FBF8EF;font-size:${Math.min(22, 14 + bw / 16) | 0}px;line-height:1.05;color:#222;box-shadow:0 1px 2px rgba(0,0,0,.2);white-space:normal">${esc(it.name)}<small style="font-size:.7em">${meta}</small></span></button>`;
      }
    });
    $('#sbUniverse').innerHTML = html;
    const head = $('#sbUniverse .sb-head');
    if (head) head.style.color = th === 'galaxy' ? '#E8EAF6' : th === 'cork' ? '#2A1C10' : '#FBEFE6';
  }

  // ---------- planet ----------
  function renderPlanet() {
    const b = board(); const m = byId(b);
    if (!m[b.sel]) b.sel = 'r';
    const i = m[b.sel]; const kids = kidsOf(b);
    const path = pathOf(i.id, m).map((id) => esc(m[id].title || 'Untitled idea')).join('  ›  ');
    const nav = [
      ...i.parents.filter((p) => m[p]).map((p) => `<button class="pl-go" data-go="${p}">↑ ${esc(m[p].title || 'Untitled idea')}</button>`),
      ...(kids[i.id] || []).map((c) => `<button class="pl-go" data-go="${c}" style="border-color:var(--sb-accent)">↓ ${esc(m[c].title || 'Untitled idea')}</button>`),
    ].join('');
    const blocks = i.blocks || [];
    const wide = settings.planetWide !== false;
    $('#sbPlanet').innerHTML = `<article class="sb-planet${wide ? ' wide' : ''}">
      <div class="pl-head"><div class="pl-path">${path}</div><button class="pl-go" data-plwidth="1" title="How much of the window this idea uses">${wide ? 'Full width' : 'Compact'}</button></div>
      <input class="pl-title" id="plTitle" value="${esc(i.title)}" placeholder="Idea title" aria-label="Idea title">
      <div class="row gap6 wrap"><span class="pl-chip" style="border-color:${TAGS[i.tag][1]}"><span class="dot14" style="background:${TAGS[i.tag][1]}"></span>${TAGS[i.tag][0]}</span><span class="pl-chip">${STATUS[i.status]}</span></div>
      <textarea class="pl-text" id="plText" rows="1" placeholder="Write about this idea…" aria-label="Idea text">${esc(i.text)}</textarea>
      ${blocks.map((blk, n) => blockHTML(b, blk, n, blocks.length)).join('')}
      ${addBarHTML('pl')}
      <div class="pl-nav"><span style="font-size:12px;opacity:.7;margin-right:4px">Go to</span>${nav || '<span style="font-size:12px;opacity:.6">No connected ideas yet</span>'}<span style="flex:1"></span><button class="pl-go" data-back="1">← Back to the map</button></div>
    </article>`;
    autoGrow($('#plText'));
    document.querySelectorAll('#sbPlanet .gal-txt-in').forEach((t) => autoGrow(t, 30));
  }
  // Text starts one line tall and grows with what is written in it.
  function autoGrow(t, min) { if (!t) return; t.style.height = 'auto'; t.style.height = Math.max(min || 44, t.scrollHeight + 4) + 'px'; }

  // ---------- inspector ----------
  function renderInspector() {
    const b = board(); const m = byId(b); const kids = kidsOf(b);
    const i = m[b.sel];
    if (!i) {
      $('#sbInsp').innerHTML = `<div class="h"><span>Idea</span></div><div class="hint">Nothing selected. Click an idea to edit it.</div>
        <div class="hint">With nothing selected, pasting (Ctrl+V) or dropping a file creates a new unattached idea.</div>
        <button class="act" id="sbiNewLoose">+ New unattached idea</button>`;
      return;
    }
    const desc = anyDesc(b, i.id);
    const options = b.data.ideas.filter((o) => o.id !== i.id && !desc.has(o.id) && !i.parents.includes(o.id)).map((o) => `<option value="${o.id}">${esc(o.title || 'Untitled idea')}</option>`).join('');
    const strOpts = b.data.ideas.filter((o) => o.id !== i.id).map((o) => `<option value="${o.id}">${esc(o.title || 'Untitled idea')}</option>`).join('');
    const strings = b.data.strings.filter((s) => s.a === i.id || s.b === i.id);
    const loose = isLoose(i);
    // In Planet the idea is open in the middle with its own title, text and Add
    // bar, so the panel leaves those out.
    const pl = st.level === 'planet';
    const ch = kids[i.id] || [];
    $('#sbInsp').innerHTML = `
      <div class="h"><span>Idea</span>${i.id === 'r' ? '<span style="font-size:11px;opacity:.6;font-weight:400">Start of the board</span>' : ''}</div>
      ${pl ? '' : `<label class="lbl" for="sbiTitle">Title</label>
      <input class="fld" id="sbiTitle" value="${esc(i.title)}" placeholder="Every idea needs a title">
      <label class="lbl" for="sbiText">Text</label>
      <textarea class="fld" id="sbiText" rows="1" placeholder="Write about this idea…">${esc(i.text)}</textarea>`}
      ${pl && ch.length > 1 ? `<div class="lbl">${i.id === 'r' ? 'Chapter order' : 'Order of its children'}</div>
      <div class="hint">The web page shows them in this order, and so does Tidy up.</div>
      ${ch.map((c, n) => `<div class="row-item"><span style="opacity:.6;font-size:11px;min-width:16px">${n + 1}</span><span class="grow">${esc(m[c].title || 'Untitled idea')}</span><button class="tiny" data-kid-move="${c}:-1" ${n === 0 ? 'disabled' : ''} aria-label="Move earlier" title="Move earlier">↑</button><button class="tiny" data-kid-move="${c}:1" ${n === ch.length - 1 ? 'disabled' : ''} aria-label="Move later" title="Move later">↓</button></div>`).join('')}` : ''}
      <div class="lbl">Content</div>
      ${(i.blocks || []).map((blk, n) => `<div class="row-item"><span class="grow">${esc(blockLabel(blk))}</span><button class="tiny" data-blk-up="${blk.id}" ${n === 0 ? 'disabled' : ''} aria-label="Move up" title="Move up">↑</button><button class="tiny" data-blk-down="${blk.id}" ${n === i.blocks.length - 1 ? 'disabled' : ''} aria-label="Move down" title="Move down">↓</button><button class="tiny" data-blk-rm="${blk.id}" aria-label="Remove" title="Remove">×</button></div>`).join('') || `<div class="hint">${pl ? 'Nothing yet. Add images, videos, audio, voice notes, checklists or links in the middle.' : 'Add images, videos, audio, voice notes, checklists or links. Double-click the idea to see them big.'}</div>`}
      ${pl ? '' : addBarHTML('insp')}
      <div class="lbl">Status</div>
      <div class="pills">${Object.keys(STATUS).map((k) => `<button class="pill${i.status === k ? ' on' : ''}" data-status="${k}">${STATUS[k]}</button>`).join('')}</div>
      <div class="lbl">Tag</div>
      <div class="pills">${Object.keys(TAGS).map((k) => `<button class="pill${i.tag === k ? ' on' : ''}" data-tag="${k}"><span class="dot14" style="background:${TAGS[k][1]};width:10px;height:10px;border-radius:50%"></span>${TAGS[k][0]}</button>`).join('')}</div>
      ${i.id === 'r' ? '' : `<div class="lbl">Parents</div>
      ${loose ? '<div class="warn">Unattached idea: attach it below or drag it onto another idea.</div>' : ''}
      ${i.parents.map((p, k) => `<div class="row-item"><span class="grow">${esc(m[p] ? m[p].title : '?')}</span><span style="opacity:.65;font-size:11px">${k === 0 ? 'Primary' : 'Second parent'}</span><button class="tiny" data-rmparent="${p}" aria-label="Remove parent" title="Remove this parent">×</button></div>`).join('')}
      <label class="lbl" for="sbiAddParent">${loose ? 'Attach to' : 'Add a parent'}</label>
      <select class="fld" id="sbiAddParent"><option value="">Choose an idea…</option>${options}</select>`}
      <div class="lbl">Red strings</div>
      ${strings.map((s) => { const o = m[s.a === i.id ? s.b : s.a]; return `<div class="row-item"><span style="width:14px;height:2px;background:#C81E1E"></span><span class="grow">${esc(s.label || 'connected')} → ${esc(o ? o.title : '?')}</span><button class="tiny" data-rmstring="${s.id}" aria-label="Remove red string" title="Remove">×</button></div>`; }).join('') || '<div class="hint">None yet</div>'}
      <div class="row gap6"><select class="fld" id="sbiStrTarget" style="flex:1"><option value="">Connect to…</option>${strOpts}</select></div>
      <div class="row gap6"><input class="fld" id="sbiStrLabel" placeholder="Label (optional)" style="flex:1"><button class="act" id="sbiStrAdd">Add</button></div>
      <div class="lbl">Grow</div>
      <div class="row gap6"><button class="act" id="sbiChild">+ Child</button><button class="act" id="sbiSib" ${i.id === 'r' || loose ? 'disabled' : ''}>+ Sibling</button></div>
      <div class="box hidden" id="sbiSibBox"><b>New sibling of “${esc(i.title || 'Untitled idea')}”</b><span class="hint">Also parent of:</span>
        ${(kids[i.id] || []).map((c) => `<label class="row gap8 small"><input type="checkbox" data-sibkid="${c}">${esc(m[c].title || 'Untitled idea')}</label>`).join('') || '<span class="hint">This idea has no children yet</span>'}
        <button class="act" id="sbiSibMake">Create sibling</button></div>
      <div class="hint">Drag the dot under an idea onto another idea to connect them, or onto empty space to create a child. Double-click an idea to open it.</div>
      <button class="danger" id="sbiTrash" ${i.id === 'r' ? 'disabled' : ''}>Move to Trash</button>`;
    if (!pl) autoGrow($('#sbiText'), 34);
  }

  // ================= actions =================
  function select(id, { center = false } = {}) {
    const b = board(); if (!b) return;
    b.sel = id;
    renderAll();
    if (center && st.level === 'solar') centerOn(id);
  }
  function setLevel(l, opts = {}) {
    const prev = st.level;
    if (l === prev) return;
    st.level = l;
    renderAll();
    const el = $('#sb' + l[0].toUpperCase() + l.slice(1));
    el.classList.remove('anim'); void el.offsetWidth; el.classList.add('anim');
    if (l === 'solar' && opts.center) centerOn(opts.center, false);
  }
  function stepLevel(dir) {
    const i = Math.max(0, Math.min(3, levelIdx() + dir));
    const l = LEVELS[i][0];
    if (!board() && l !== 'universe') return;
    setLevel(l, { center: l === 'solar' && levelIdx() < 2 ? board().sel : null });
  }

  async function newBoard({ template = null } = {}) {
    PS.closePopovers(null);
    let tpl = template;
    if (!tpl) {
      tpl = await modal({
        title: 'New board',
        html: '<div class="small" style="line-height:1.5">Choose how to start: Blank (the default, Enter) or a template. You can change the theme later.<br><b>Mind map</b> · ideas around a goal &nbsp; <b>Detective board</b> · corkboard and red string<br><b>Storyboard</b> · scenes in order &nbsp; <b>Moodboard</b> · colors, textures, references</div>',
        buttons: [{ label: 'Cancel', value: null }, { label: 'Mind map', value: 'mind' }, { label: 'Detective board', value: 'detective' }, { label: 'Storyboard', value: 'story' }, { label: 'Moodboard', value: 'mood' }, { label: 'Blank', value: 'blank', primary: true }],
      });
      if (!tpl) return null;
    }
    const n = st.boards.length + 1;
    const names = { blank: n === 1 ? 'My first board' : `Board ${n}`, mind: 'Mind map', detective: 'The case', story: 'My story', mood: 'Moodboard' };
    const b = makeBoard(names[tpl] || `Board ${n}`);
    b.media = await api.mediaSession();
    applyTemplate(b, tpl);
    st.boards.push(b);
    st.active = st.boards.length - 1;
    st.level = 'solar';
    renderAll();
    centerOn('r', false);
    if (tpl === 'blank') focusTitle();
    return b;
  }
  function applyTemplate(b, tpl) {
    const add = (title, parent, o = {}) => newIdea(b, { title, parents: parent ? [parent] : [], ...o });
    if (tpl === 'mind') {
      ['Goals', 'Questions', 'Resources', 'Next steps'].forEach((t, k) => add(t, 'r', { tag: ['coral', 'gold', 'blue', 'green'][k] }));
    } else if (tpl === 'detective') {
      b.data.theme = 'cork';
      const ids = ['Suspects', 'Evidence', 'Places', 'Timeline'].map((t) => add(t, 'r').id);
      add('Suspect 1', ids[0]); add('Clue 1', ids[1]);
      b.data.strings.push({ id: 's' + b.data.nid++, a: ids[0], b: ids[1], label: 'linked?' });
    } else if (tpl === 'story') {
      b.data.theme = 'sketch';
      let prev = 'r';
      ['Opening', 'Scene 1', 'Scene 2', 'Scene 3', 'Ending'].forEach((t) => { prev = add(t, prev).id; });
    } else if (tpl === 'mood') {
      ['Colors', 'Textures', 'References', 'Words'].forEach((t, k) => add(t, 'r', { tag: ['pink', 'gold', 'blue', 'purple'][k] }));
    }
    if (tpl !== 'blank') autoLayout(b, true);
  }
  function addChild(parentId, at) {
    let created = null;
    edit((b) => {
      const m = byId(b); const p = m[parentId];
      created = newIdea(b, { parents: [p.id], tag: p.id === 'r' ? 'none' : p.tag });
      if (at) { created.x = Math.round(at[0]); created.y = Math.round(at[1]); } else placeNear(b, created, p);
      p.collapsed = false;
      b.sel = created.id;
    });
    focusTitle();
    return created;
  }
  function addLoose(title, text) {
    let created = null;
    edit((b) => {
      const c = cam(); const { w, h } = mainSize();
      created = newIdea(b, { title: title || 'New idea', text: text || '' });
      created.x = Math.round((w / 2 - c.tx) / c.s + (Math.random() - 0.5) * 120);
      created.y = Math.round((h / 2 - c.ty) / c.s + (Math.random() - 0.5) * 80);
      b.sel = created.id;
    });
    if (st.level !== 'solar' && st.level !== 'planet') setLevel('solar');
    if (!title) focusTitle();
  }
  function focusTitle() {
    const t = st.level === 'planet' ? $('#plTitle') : $('#sbiTitle');
    if (t) { t.focus(); t.select(); }
  }
  function makeSibling() {
    const b = board(); const m = byId(b); const i = m[b.sel];
    if (!i || !i.parents[0]) return;
    const picked = $$('#sbiSibBox [data-sibkid]').filter((c) => c.checked).map((c) => c.dataset.sibkid);
    edit((bb) => {
      const mm = byId(bb); const p = mm[i.parents[0]];
      const s = newIdea(bb, { parents: [p.id], tag: i.tag, title: 'New sibling' });
      placeNear(bb, s, p);
      picked.forEach((k) => { if (mm[k] && !mm[k].parents.includes(s.id)) mm[k].parents.push(s.id); });
      bb.sel = s.id;
    });
    focusTitle();
  }
  function trashIdea(id) {
    if (id === 'r') return;
    edit((b) => {
      const kids = kidsOf(b);
      const gone = new Set([id, ...primaryDesc(id, kids)]);
      const ideas = b.data.ideas.filter((i) => gone.has(i.id));
      const strings = b.data.strings.filter((s) => gone.has(s.a) || gone.has(s.b));
      const parent = ideas[0] && b.data.ideas.find((i) => i.id === id).parents[0];
      b.data.trash.push({ at: Date.now(), ideas: JSON.parse(JSON.stringify(ideas)), strings });
      b.data.ideas = b.data.ideas.filter((i) => !gone.has(i.id));
      b.data.ideas.forEach((i) => { i.parents = i.parents.filter((p) => !gone.has(p)); });
      b.data.strings = b.data.strings.filter((s) => !gone.has(s.a) && !gone.has(s.b));
      b.sel = parent && !gone.has(parent) ? parent : 'r';
    });
    toast('Moved to the Trash. Restore it from Trash in the menu, or press Ctrl+Z.');
  }
  function restoreTrash(idx) {
    edit((b) => {
      const t = b.data.trash.splice(idx, 1)[0];
      const have = new Set(b.data.ideas.map((i) => i.id));
      t.ideas.forEach((i) => { if (!have.has(i.id)) { b.data.ideas.push(i); have.add(i.id); } });
      b.data.ideas.forEach((i) => { i.parents = i.parents.filter((p) => have.has(p)); });
      t.strings.forEach((s) => { if (have.has(s.a) && have.has(s.b)) b.data.strings.push(s); });
      b.sel = t.ideas[0].id;
    });
    PS.closePopovers(null);
  }
  async function emptyTrash() {
    const b = board(); if (!b || !b.data.trash.length) return;
    PS.closePopovers(null);
    const ok = await modal({ title: 'Empty the trash?', html: '<div class="small">The ideas in the trash are deleted for good. This cannot be undone.</div>', buttons: [{ label: 'Cancel', value: false }, { label: 'Empty trash', value: true, primary: true }] });
    if (!ok) return;
    b.data.trash = [];
    b.undo = b.undo.map((s) => { const o = JSON.parse(s); o.trash = []; return JSON.stringify(o); });
    markDirty(b);
    renderAll();
  }
  function connect(aId, bId, kind, label) {
    edit((b) => {
      const m = byId(b);
      if (kind === 'parent') {
        if (!m[bId].parents.includes(aId)) m[bId].parents.push(aId);
      } else {
        b.data.strings.push({ id: 's' + b.data.nid++, a: aId, b: bId, label: label || '' });
      }
    });
  }

  // ---------- play path ----------
  let playTimer = null;
  function playPath() {
    if (playTimer) { clearInterval(playTimer); playTimer = null; renderCrumbs(); return; }
    const b = board();
    if (!b.sel) { toast('Select an idea first'); return; }
    const path = pathOf(b.sel, byId(b));
    if (st.level !== 'solar') setLevel('solar');
    let i = 0;
    const step = () => {
      if (i >= path.length) { clearInterval(playTimer); playTimer = null; renderCrumbs(); return; }
      b.sel = path[i++];
      renderAll();
      centerOn(b.sel);
    };
    playTimer = setInterval(step, 1200);
    step();
  }

  // ---------- save / open ----------
  function serialize(b) {
    const d = b.data;
    return { app: 'Starboard', version: 3, theme: d.theme, nid: d.nid, ideas: d.ideas, strings: d.strings, trash: d.trash, sel: b.sel, view: b.cam };
  }
  function mediaFiles(b) {
    const out = [];
    const scan = (ideas) => ideas.forEach((i) => (i.blocks || []).forEach((x) => {
      if (x.file) out.push(x.file);
      if (x.k === 'gallery') (x.items || []).forEach((it) => { if (it.file) out.push(it.file); });
    }));
    scan(b.data.ideas);
    b.data.trash.forEach((t) => scan(t.ideas));
    return out;
  }
  async function saveBoard(b, { silent = false, force = false } = {}) {
    if (!b) { toast('There is no board to save yet'); return false; }
    clearTimeout(b.saveTimer);
    if (!force) {
      const chk = await sharedSaveCheck(b);
      if (chk === false) return false;
      if (chk === 'conflict') { if (silent) { toast(`“${b.name}” was saved on another PC. Click the yellow circle to decide.`, 6000); return false; } return resolveConflict(b); }
    }
    const r = await api.saveProject({ kind: 'star', filePath: b.filePath, defaultName: b.name + '.starboard', json: JSON.stringify(serialize(b)), mediaId: b.media && b.media.id, media: mediaFiles(b) });
    if (!r) return false;
    const wasPath = b.filePath;
    b.filePath = r.filePath; b.name = baseName(r.filePath); b.dirty = false;
    b.diskMtime = r.mtimeMs || null; b.syncState = 'ok';
    if (syncOn() && wasPath !== b.filePath) api.syncLock({ filePath: b.filePath, on: true });
    renderSyncDot();
    settings.recentBoards = r.recent;
    st.exists[r.filePath] = true;
    renderTitle(); renderBoards();
    if (st.level === 'universe') renderUniverse();
    if (!silent) toast('Saved ' + b.name + '.starboard');
    return true;
  }
  async function openBoard(filePath) {
    PS.closePopovers(null);
    const r = await api.openProject({ kind: 'star', filePath });
    if (!r) return;
    if (r.error) {
      toast(r.error);
      if (filePath) { st.exists[filePath] = false; settings.recentBoards = await api.removeRecent(filePath, 'star'); renderAll(); }
      return;
    }
    settings.recentBoards = r.recent;
    const existingIdx = st.boards.findIndex((b) => b.filePath === r.filePath);
    if (existingIdx < 0 && !(await lockCheckOnOpen(r.filePath))) return;
    const existing = existingIdx;
    if (existing >= 0) { st.active = existing; if (st.level === 'universe') st.level = 'galaxy'; renderAll(); return; }
    let d = null;
    try { d = JSON.parse(r.json); } catch { d = null; }
    if (!d || d.app !== 'Starboard' || !Array.isArray(d.ideas)) { toast('This file is not a Starboard board'); return; }
    const b = makeBoard(baseName(r.filePath));
    b.filePath = r.filePath; b.dirty = false; b.cam = d.view || null; b.sel = d.sel || 'r';
    b.media = { id: r.mediaId, base: r.mediaBase };
    b.diskMtime = r.mtimeMs || null;
    if (syncOn()) api.syncLock({ filePath: b.filePath, on: true });
    Object.assign(b.data, { theme: THEMES[d.theme] ? d.theme : 'galaxy', nid: d.nid || 1, ideas: d.ideas, strings: d.strings || [], trash: d.trash || [] });
    if (!b.data.ideas.some((i) => i.id === 'r')) b.data.ideas.unshift({ id: 'r', title: b.name, text: '', tag: 'none', status: 'idea', parents: [], x: 0, y: 0, collapsed: false, blocks: [] });
    migrateBlocks(b.data.ideas);
    (b.data.trash || []).forEach((t) => migrateBlocks(t.ideas));
    if (!byId(b)[b.sel]) b.sel = 'r';
    st.boards.push(b);
    st.active = st.boards.length - 1;
    if (st.level === 'universe') st.level = 'galaxy';
    renderAll();
  }
  async function closeBoard(i) {
    const b = st.boards[i];
    if (b.dirty) {
      const v = await modal({ title: `Save changes to “${b.name}”?`, html: '<div class="small">Your changes will be lost if you don\'t save them.</div>', buttons: [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'no' }, { label: 'Save…', value: 'save', primary: true }] });
      if (!v) return;
      if (v === 'save' && !(await saveBoard(b))) return;
    }
    clearTimeout(b.saveTimer);
    if (b.filePath) api.syncLock({ filePath: b.filePath, on: false });
    st.boards.splice(i, 1);
    if (i < st.active) st.active--;
    else if (i === st.active) st.active = Math.min(i, st.boards.length - 1);
    renderAll();
  }

  // ================= pointer input (solar) =================
  const solar = $('#sbSolar');
  let drag = null;
  const worldPt = (e) => { const r = main.getBoundingClientRect(); const c = cam(); return [(e.clientX - r.left - c.tx) / c.s, (e.clientY - r.top - c.ty) / c.s]; };
  const cardUnder = (e) => { const el = document.elementFromPoint(e.clientX, e.clientY); const c = el && el.closest('.sb-card'); return c && !c.classList.contains('dragging') ? c.dataset.id : null; };

  solar.addEventListener('pointerdown', (e) => {
    const b = board(); if (!b || e.button !== 0) return;
    hideConnect();
    if (e.target.closest('.sb-fold')) return;
    const handle = e.target.closest('[data-handle]');
    const card = e.target.closest('.sb-card');
    solar.setPointerCapture(e.pointerId);
    if (handle) {
      drag = { kind: 'link', from: handle.dataset.handle, start: worldPt(e) };
      return;
    }
    if (card) {
      const id = card.dataset.id;
      if (b.sel !== id) { b.sel = id; renderAll(); }
      const kids = kidsOf(b);
      const ids = e.shiftKey ? [id] : [id, ...primaryDesc(id, kids)];
      drag = { kind: 'move', id, ids, sx: e.clientX, sy: e.clientY, moved: false, orig: ids.map((x) => { const i = byId(b)[x]; return [x, i.x, i.y]; }) };
      return;
    }
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: cam().tx, ty: cam().ty, moved: false };
    solar.classList.add('panning');
  });
  solar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const b = board(); const c = cam();
    if (drag.kind === 'pan') {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4) drag.moved = true;
      c.tx = drag.tx + (e.clientX - drag.sx); c.ty = drag.ty + (e.clientY - drag.sy);
      applyCam(false);
      return;
    }
    if (drag.kind === 'move') {
      const dx = (e.clientX - drag.sx) / c.s, dy = (e.clientY - drag.sy) / c.s;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.moved) {
        drag.moved = true;
        pushUndo(b);
        drag.ids.forEach((x) => { const el = $(`.sb-card[data-id="${x}"]`); if (el) el.classList.add('dragging'); });
      }
      const m = byId(b);
      drag.orig.forEach(([x, ox, oy]) => {
        m[x].x = Math.round(ox + dx); m[x].y = Math.round(oy + dy);
        const el = $(`.sb-card[data-id="${x}"]`);
        if (el) { el.style.left = (m[x].x - CW / 2) + 'px'; el.style.top = (m[x].y - CH / 2) + 'px'; }
      });
      const kids = kidsOf(b); const hidden = hiddenSet(b, kids, m); const anc = ancestors(b.sel, m);
      drawLines(b, m, new Set(b.data.ideas.filter((i) => !hidden.has(i.id)).map((i) => i.id)), (id) => id === b.sel || anc.has(id));
      const target = cardUnder(e);
      $$('.sb-card.hit').forEach((el) => el.classList.remove('hit'));
      if (target && isLoose(m[drag.id]) && canBeParent(b, target, drag.id)) { const t = $(`.sb-card[data-id="${target}"]`); if (t) t.classList.add('hit'); }
      return;
    }
    if (drag.kind === 'link') {
      const P = worldPt(e);
      const m = byId(b); const a = m[drag.from];
      const extra = `<path d="M${a.x} ${a.y + CH / 2} L${f1(P[0])} ${f1(P[1])}" stroke="${theme() === 'galaxy' ? '#9FB3FF' : theme() === 'cork' ? '#C81E1E' : '#2B2B2B'}" stroke-width="2" stroke-dasharray="6 4" fill="none"/>`;
      const svg = $('#sbLines');
      const old = svg.querySelector('[data-temp]'); if (old) old.remove();
      svg.insertAdjacentHTML('beforeend', extra.replace('<path', '<path data-temp="1"'));
      $$('.sb-card.hit').forEach((el) => el.classList.remove('hit'));
      const target = cardUnder(e);
      if (target && target !== drag.from) { const t = $(`.sb-card[data-id="${target}"]`); if (t) t.classList.add('hit'); }
    }
  });
  const endDrag = (e) => {
    if (!drag) return;
    const b = board(); const d = drag; drag = null;
    solar.classList.remove('panning');
    $$('.sb-card.hit').forEach((el) => el.classList.remove('hit'));
    if (d.kind === 'pan') { if (!d.moved && b.sel) { b.sel = null; renderAll(); } drawMini(); return; }
    if (d.kind === 'move') {
      const target = d.moved ? cardUnder(e) : null;
      $$('.sb-card.dragging').forEach((el) => el.classList.remove('dragging'));
      if (!d.moved) return;
      const m = byId(b);
      if (target && isLoose(m[d.id]) && canBeParent(b, target, d.id)) {
        const it = m[d.id], ox = it.x, oy = it.y;
        it.parents = [target];
        placeNear(b, it, m[target]);
        d.ids.forEach((x) => { if (x !== d.id) { m[x].x += it.x - ox; m[x].y += it.y - oy; } });
        toast(`Attached to “${m[target].title}”`);
      }
      markDirty(b);
      renderAll();
      return;
    }
    if (d.kind === 'link') {
      const old = $('#sbLines [data-temp]'); if (old) old.remove();
      const target = cardUnder(e);
      if (target && target !== d.from) showConnect(d.from, target, e);
      else if (!target) { const P = worldPt(e); if (Math.hypot(P[0] - d.start[0], P[1] - d.start[1]) > 30) addChild(d.from, P); }
    }
  };
  solar.addEventListener('pointerup', endDrag);
  solar.addEventListener('pointercancel', () => { drag = null; solar.classList.remove('panning'); });
  // Pointer capture retargets click events to the canvas, so look up what is under the pointer.
  solar.addEventListener('dblclick', (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const card = el && el.closest('.sb-card');
    if (card && !el.closest('.sb-fold')) { board().sel = card.dataset.id; setLevel('planet'); }
  });
  solar.addEventListener('click', (e) => {
    const f = e.target.closest('[data-fold]');
    if (f) edit((b) => { const i = byId(b)[f.dataset.fold]; i.collapsed = !i.collapsed; });
  });

  // zoom with the wheel; past the limits it moves to the next level
  let wheelAcc = 0, wheelAt = 0;
  main.addEventListener('wheel', (e) => {
    const b = board();
    const now = Date.now();
    // Ctrl + wheel always jumps one level: Universe ↔ Galaxy ↔ Solar System ↔ Planet.
    if (e.ctrlKey) {
      e.preventDefault();
      if (now - wheelAt < 350) return;
      wheelAt = now;
      const dir = e.deltaY < 0 ? 1 : -1;
      if (!b) { if (dir < 0) setLevel('universe'); return; }
      if (st.level === 'solar' && dir > 0) {
        const under = cardUnder(e);
        if (under) b.sel = under; else if (!b.sel) b.sel = 'r';
        setLevel('planet');
      } else if (st.level === 'galaxy' && dir > 0) { cam().s = 0.8; setLevel('solar', { center: b.sel || 'r' }); }
      else if (st.level === 'planet' && dir < 0) setLevel('solar', { center: b.sel });
      else stepLevel(dir);
      return;
    }
    if (st.level === 'planet') return;
    e.preventDefault();
    if (st.level === 'solar' && b) {
      const c = cam(); const r = main.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      if (c.s >= 2.2 && e.deltaY < 0) {
        const under = cardUnder(e);
        if (now - wheelAt > 500) { wheelAt = now; if (under) b.sel = under; setLevel('planet'); }
        return;
      }
      if (c.s <= 0.3 && e.deltaY > 0) { if (now - wheelAt > 500) { wheelAt = now; setLevel('galaxy'); } return; }
      zoomAt(e.clientX - r.left, e.clientY - r.top, c.s * factor);
      return;
    }
    if (now - wheelAt < 450) return;
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) > 60) {
      wheelAt = now;
      const dir = wheelAcc < 0 ? 1 : -1;
      wheelAcc = 0;
      if (st.level === 'galaxy' && dir > 0) { const c = cam(); c.s = 0.45; setLevel('solar', { center: b.sel }); }
      else stepLevel(dir);
    }
  }, { passive: false });

  // ---------- connect menu ----------
  function showConnect(aId, bId, e) {
    const b = board(); const m = byId(b);
    const menu = $('#sbConnect');
    const r = main.getBoundingClientRect();
    const canParent = canBeParent(b, aId, bId) && !m[bId].parents.includes(aId) && bId !== 'r';
    const hasParent = m[bId].parents.length > 0;
    menu.innerHTML = `<div class="pop-title">Connect “${esc(m[aId].title)}” → “${esc(m[bId].title)}”</div>
      ${canParent ? `<button class="pop-item" data-cn="parent">${hasParent ? `Add “${esc(m[aId].title)}” as a second parent` : `Make it a child of “${esc(m[aId].title)}”`}<small>${hasParent ? 'It keeps its current parent as the primary one' : 'It joins the tree under this idea'}</small></button>` : `<div class="small muted">${bId === 'r' ? 'The start of the board cannot have parents.' : 'A parent link here would create a loop.'}</div>`}
      <div class="pop-label">Red string</div>
      <div class="row gap6"><input class="sb-menu-input grow" id="cnLabel" placeholder="Label, e.g. inspires"><button class="chip" data-cn="string">Add</button></div>
      <button class="pop-item" data-cn="cancel">Cancel</button>`;
    menu.style.left = Math.min(r.width - 290, Math.max(8, e.clientX - r.left)) + 'px';
    menu.style.top = Math.min(r.height - 220, Math.max(8, e.clientY - r.top)) + 'px';
    menu.classList.add('open');
    menu.dataset.a = aId; menu.dataset.b = bId;
  }
  function hideConnect() { $('#sbConnect').classList.remove('open'); }
  $('#sbConnect').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cn]'); if (!btn) return;
    const menu = $('#sbConnect'); const k = btn.dataset.cn;
    if (k === 'parent') connect(menu.dataset.a, menu.dataset.b, 'parent');
    if (k === 'string') connect(menu.dataset.a, menu.dataset.b, 'string', $('#cnLabel').value.trim());
    hideConnect();
  });
  $('#sbConnect').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'cnLabel') { const menu = $('#sbConnect'); connect(menu.dataset.a, menu.dataset.b, 'string', e.target.value.trim()); hideConnect(); } });

  // ================= other events =================
  let typingUndo = null;
  function liveEdit(field, value) {
    const b = board(); const i = byId(b)[b.sel]; if (!i) return;
    const key = b.sel + field;
    if (typingUndo !== key) { pushUndo(b); typingUndo = key; }
    i[field] = value;
    markDirty(b);
    const mirror = { title: ['#sbiTitle', '#plTitle'], text: ['#sbiText', '#plText'] }[field] || [];
    mirror.forEach((sel) => { const el = $(sel); if (el && el !== document.activeElement) { el.value = value; if (el.tagName === 'TEXTAREA') autoGrow(el, sel === '#sbiText' ? 34 : 44); } });
    if (field === 'title') {
      if (i.id === 'r' && !b.filePath) { b.name = value || 'Untitled board'; renderTitle(); renderBoards(); }
      const el = $(`.sb-card[data-id="${i.id}"] .sb-ttl`); if (el) el.textContent = value || 'Untitled idea';
      renderCrumbs();
    }
  }
  function bind() {
    $('#sbNew').addEventListener('click', () => newBoard());
    $('#sbNewSide').addEventListener('click', () => newBoard());
    $('#sbEmptyNew').addEventListener('click', () => newBoard());
    $('#sbImport').addEventListener('click', () => openBoard());
    $('#sbEmptyImport').addEventListener('click', () => openBoard());
    $('#sbSave').addEventListener('click', () => saveBoard(board()));
    $('#sbAddIdea').addEventListener('click', async () => { if (!board()) await newBoard(); else addLoose(); });
    $('#sbThemePop').addEventListener('popopen', renderThemePop);
    $('#sbThemePop').addEventListener('click', (e) => {
      const t = e.target.closest('[data-theme]');
      if (t && board()) { edit((b) => { b.data.theme = t.dataset.theme; }); renderThemePop(); return; }
      if (e.target.closest('[data-shownames]')) { settings.showNames = !showNames(); PS.persist(); renderThemePop(); renderAll(); }
    });
    $('#sbTrashPop').addEventListener('popopen', renderTrashPop);
    $('#sbTrashPop').addEventListener('click', (e) => {
      const r = e.target.closest('[data-restore]'); if (r) { restoreTrash(+r.dataset.restore); return; }
      if (e.target.closest('#sbEmptyTrash')) emptyTrash();
    });
    const search = $('#sbSearch'), hits = $('#sbHits');
    search.addEventListener('input', () => {
      const b = board(); const q = search.value.trim().toLowerCase();
      if (!b || !q) { hits.classList.remove('open'); return; }
      const res = b.data.ideas.filter((i) => (i.title || '').toLowerCase().includes(q) || (i.text || '').toLowerCase().includes(q)).slice(0, 8);
      hits.innerHTML = res.length ? res.map((i) => { const inT = (i.title || '').toLowerCase().includes(q); const at = (i.text || '').toLowerCase().indexOf(q); return `<button class="hit-item" data-hit="${i.id}"><b>${esc(i.title || 'Untitled idea')}</b><small>${inT ? 'Title match' : 'Text: “…' + esc(i.text.slice(Math.max(0, at - 20), at + 40)) + '…”'}</small></button>`; }).join('') : '<div class="small muted" style="padding:6px">No idea matches</div>';
      hits.classList.add('open');
    });
    hits.addEventListener('click', (e) => {
      const h = e.target.closest('[data-hit]'); if (!h) return;
      const b = board(); b.sel = h.dataset.hit;
      const m = byId(b); pathOf(b.sel, m).forEach((id) => { if (id !== b.sel) m[id].collapsed = false; });
      search.value = ''; hits.classList.remove('open');
      if (st.level === 'planet') renderAll();
      else { setLevel('solar'); renderAll(); centerOn(b.sel); }
    });
    $('#sbBoards').addEventListener('click', (e) => {
      const x = e.target.closest('[data-closeboard]'); if (x) { e.stopPropagation(); closeBoard(+x.dataset.closeboard); return; }
      const it = e.target.closest('[data-board]'); if (it) { st.active = +it.dataset.board; if (st.level === 'universe') st.level = 'galaxy'; renderAll(); }
    });
    $('#sbRecent').addEventListener('click', (e) => { const r = e.target.closest('[data-recent]'); if (r) openBoard(r.dataset.recent); });
    $('#sbZoom').addEventListener('click', (e) => {
      const z = e.target.closest('[data-zoom]'); if (z) { stepLevel(+z.dataset.zoom); return; }
      const l = e.target.closest('[data-level]'); if (l) { if (!board() && l.dataset.level !== 'universe') return; setLevel(l.dataset.level, { center: l.dataset.level === 'solar' ? board().sel : null }); }
    });
    $('#sbCrumbs').addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) select(g.dataset.go, { center: true }); });
    $('#sbPlay').addEventListener('click', playPath);
    $('#sbMini').addEventListener('click', (e) => {
      const b = board(); if (!b || !b.mini) return;
      const r = e.currentTarget.getBoundingClientRect();
      const k = e.currentTarget.width / r.width;
      const wx = ((e.clientX - r.left) * k - b.mini.ox) / b.mini.k + b.mini.x0, wy = ((e.clientY - r.top) * k - b.mini.oy) / b.mini.k + b.mini.y0;
      const c = cam(); const { w, h } = mainSize();
      c.tx = w / 2 - wx * c.s; c.ty = h / 2 - wy * c.s;
      applyCam(true);
    });
    $('#sbGalaxy').addEventListener('click', (e) => { const s = e.target.closest('[data-star]'); if (s) select(s.dataset.star); });
    $('#sbGalaxy').addEventListener('dblclick', (e) => { const s = e.target.closest('[data-star]'); if (s) { board().sel = s.dataset.star; cam().s = 1; setLevel('solar', { center: s.dataset.star }); } });
    $('#sbUniverse').addEventListener('click', (e) => {
      const g = e.target.closest('.sb-gal'); if (!g) return;
      const i = +g.dataset.uopen;
      if (i >= 0) { st.active = i; setLevel('galaxy'); return; }
      const p = g.dataset.upath;
      if (st.exists[p] === false) { toast('This board was moved or deleted. Use Import board to find it.'); return; }
      openBoard(p);
    });
    $('#sbPlanet').addEventListener('input', (e) => {
      if (e.target.id === 'plTitle') liveEdit('title', e.target.value);
      if (e.target.id === 'plText') { liveEdit('text', e.target.value); autoGrow(e.target); }
    });
    $('#sbPlanet').addEventListener('click', (e) => {
      const g = e.target.closest('[data-go]'); if (g) { board().sel = g.dataset.go; renderAll(); return; }
      if (e.target.closest('[data-back]')) setLevel('solar', { center: board().sel });
    });
    const insp = $('#sbInsp');
    insp.addEventListener('input', (e) => {
      if (e.target.id === 'sbiTitle') liveEdit('title', e.target.value);
      if (e.target.id === 'sbiText') { liveEdit('text', e.target.value); autoGrow(e.target, 34); }
    });
    insp.addEventListener('focusout', (e) => { if (e.target.id === 'sbiTitle' || e.target.id === 'sbiText') { typingUndo = null; renderSolarIfVisible(); } });
    insp.addEventListener('change', (e) => {
      if (e.target.id === 'sbiAddParent' && e.target.value) {
        const v = e.target.value; const b = board(); const m = byId(b); const loose = isLoose(m[b.sel]);
        edit((bb) => { const i = byId(bb)[bb.sel]; if (!i.parents.includes(v) && canBeParent(bb, v, i.id)) i.parents.push(v); });
        toast(loose ? `Attached to “${m[v].title}”` : `“${m[v].title}” is now also a parent`);
      }
    });
    insp.addEventListener('click', (e) => {
      const t = e.target;
      const s = t.closest('[data-status]'); if (s) { edit((b) => { byId(b)[b.sel].status = s.dataset.status; }); return; }
      const g = t.closest('[data-tag]'); if (g) { edit((b) => { byId(b)[b.sel].tag = g.dataset.tag; }); return; }
      const rp = t.closest('[data-rmparent]'); if (rp) { edit((b) => { const i = byId(b)[b.sel]; i.parents = i.parents.filter((p) => p !== rp.dataset.rmparent); }); return; }
      const rs = t.closest('[data-rmstring]'); if (rs) { edit((b) => { b.data.strings = b.data.strings.filter((x) => x.id !== rs.dataset.rmstring); }); return; }
      if (t.closest('#sbiStrAdd')) { const target = $('#sbiStrTarget').value; if (!target) { toast('Choose an idea to connect to'); return; } connect(board().sel, target, 'string', $('#sbiStrLabel').value.trim()); return; }
      if (t.closest('#sbiChild')) { addChild(board().sel); return; }
      if (t.closest('#sbiSib')) { $('#sbiSibBox').classList.toggle('hidden'); return; }
      if (t.closest('#sbiSibMake')) { makeSibling(); return; }
      if (t.closest('#sbiTrash')) trashIdea(board().sel);
    });
    window.addEventListener('resize', () => { if (PS.app && PS.app.module === 'star' && st.level !== 'solar') renderAll(); });
  }
  function renderSolarIfVisible() { if (st.level === 'solar') renderSolar(); }

  // ---------- keyboard and paste ----------
  function onKey(e) {
    const typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT');
    const ctrl = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); saveBoard(board()); return; }
    if (ctrl && k === 'f') { e.preventDefault(); $('#sbSearch').focus(); return; }
    if (st.light) {
      if (e.key === 'Escape') { e.preventDefault(); closeLight(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); lightStep(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); lightStep(1); return; }
    }
    if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (ctrl && k === 'n') { e.preventDefault(); newBoard(); return; }
    if (e.key === ' ' && rec) { e.preventDefault(); rec.mr.stop(); return; }
    const b = board(); if (!b) return;
    if (e.key === 'Escape') { hideConnect(); if (st.level === 'planet') setLevel('solar', { center: b.sel }); else if (b.sel) { b.sel = null; renderAll(); } return; }
    if (e.key === 'Delete') { if (b.sel) trashIdea(b.sel); return; }
    if (e.key === 'F2') { e.preventDefault(); focusTitle(); }
  }
  async function onPaste(e) {
    const t = e.target;
    const typing = !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA'));
    const items = Array.from(e.clipboardData ? e.clipboardData.items : []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    // A screenshot has nowhere to go in a text field, so it is taken even while typing.
    // Anything carrying text is left to the field, which is what the cursor is asking for.
    if (typing && (!imgItem || (text && text.trim()))) return;
    if (!imgItem && (!text || !text.trim())) return;
    e.preventDefault();
    if (!board()) await newBoard({ template: 'blank' });
    const b = board(); const sel = b.sel && st.level !== 'universe' && st.level !== 'galaxy' ? b.sel : null;
    if (imgItem) {
      const file = imgItem.getAsFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ext = (imgItem.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const info = await api.addMediaData({ id: b.media.id, data: bytes, ext, name: 'Pasted image' });
      addMediaBlocks(sel, [info]);
      toast(sel ? 'Image pasted into the idea' : 'New unattached idea with the image');
      return;
    }
    if (sel) {
      edit((bb) => { const i = byId(bb)[sel]; i.text = (i.text ? i.text + '\n' : '') + text.trim(); });
      toast(`Pasted into “${byId(b)[sel].title}”`);
    } else {
      const lines = text.trim().split(/\r?\n/);
      addLoose(lines[0].slice(0, 80), lines.slice(1).join('\n'));
      toast('New unattached idea from the clipboard');
    }
  }

  // ================= content blocks =================
  const mediaURL = (b, file) => (b.media ? b.media.base : '') + encodeURIComponent(file);
  const GAL_W = 320;            // default width of a photo in an image box, in px
  const GAL_GAP = 10;
  const GAPS = [[4, 'Tight'], [10, 'Normal'], [18, 'Loose']];
  // Images live inside image boxes. Older boards kept one block per image: merge runs of them.
  function migrateBlocks(ideas) {
    (ideas || []).forEach((i) => {
      if (!i.blocks || !i.blocks.some((x) => x.k === 'image')) return;
      const out = [];
      i.blocks.forEach((blk) => {
        if (blk.k !== 'image') { out.push(blk); return; }
        const last = out[out.length - 1];
        const item = { file: blk.file, name: blk.name, w: 0 };
        if (last && last.k === 'gallery') last.items.push(item);
        else out.push({ id: blk.id, k: 'gallery', gap: GAL_GAP, items: [item] });
      });
      i.blocks = out;
    });
  }
  function galItemHTML(b, blk, it, k) {
    const id = `${blk.id}:${k}`;
    const brk = it.br ? '<div class="gal-br"></div>' : '';
    const rowBtn = `<button class="${it.br ? 'on' : ''}" data-gal-br="${id}" title="${it.br ? 'Let it sit on the row above' : 'Start a new row here'}">↵</button>`;
    const rm = `<button data-gal-rm="${id}" aria-label="Remove" title="Remove">×</button>`;
    const handles = ['nw', 'ne', 'sw', 'se'].map((c) => `<button class="gal-h ${c}" data-gal-rs="${id}:${c}" aria-label="Resize ${esc(it.name || 'item')}" title="Drag to resize"></button>`).join('');
    // Text grows as tall as its lines; only its width changes, from the right edge.
    if (it.t === 'text') {
      return `${brk}<figure class="gal-it gal-txt" data-gi="${id}" style="width:${it.w ? Math.round(it.w) + 'px' : '100%'}">
        <span class="gal-grip" title="Drag to move" aria-hidden="true">⠿</span>
        <textarea class="gal-txt-in" data-gt="${id}" rows="1" placeholder="Title or note…" aria-label="Text in the image box">${esc(it.text || '')}</textarea>
        <span class="gal-tools"><button data-gal-full="${id}" title="Make it fill the row">Full row</button>${rowBtn}${rm}</span>
        <button class="gal-h e" data-gal-rs="${id}:e" aria-label="Change the width of the text" title="Drag to the left to make it narrower"></button></figure>`;
    }
    return `${brk}<figure class="gal-it" data-gi="${id}" style="width:${Math.round(it.w || GAL_W)}px">
      <img src="${mediaURL(b, it.file)}" alt="${esc(it.name || '')}" draggable="false">
      ${showNames() ? `<figcaption class="gal-cap">${esc(it.name || '')}</figcaption>` : ''}
      <span class="gal-tools"><button data-gal-full="${id}" title="Make it fill the row">Full row</button>${rowBtn}${rm}</span>${handles}</figure>`;
  }
  const galParts = (s) => { const p = String(s).split(':'); return { blkId: p[0], idx: +p[1], corner: p[2] }; };
  const showNames = () => settings.showNames === true;
  function blockLabel(blk) {
    if (blk.k === 'gallery') { const n = (blk.items || []).length; return `Image box · ${n} image${n === 1 ? '' : 's'}`; }
    if (!showNames() && (blk.k === 'image' || blk.k === 'audio' || blk.k === 'video')) {
      return blk.k === 'image' ? 'Image' : (blk.k === 'video' ? 'Video' : (blk.voice ? 'Voice note' : 'Audio'));
    }
    if (blk.k === 'image') return 'Image · ' + (blk.name || 'image');
    if (blk.k === 'video') return 'Video · ' + (blk.name || 'video');
    if (blk.k === 'audio') return (blk.voice ? 'Voice note · ' : 'Audio · ') + (blk.name || 'audio');
    if (blk.k === 'list') { const d = blk.items.filter((x) => x.done).length; return `Checklist · ${d}/${blk.items.length}`; }
    if (blk.k === 'link') return 'Link · ' + (blk.label || blk.url);
    return blk.k;
  }
  function addBarHTML(where) {
    const recording = rec ? ' on' : '';
    return `<div class="sb-addbar" data-where="${where}"><span class="sb-addlbl">Add</span>
      <button data-add="image">Image</button><button data-add="video">Video</button><button data-add="audio">Audio file</button>
      <button data-add="record" class="${recording}">${rec ? '■ Stop recording' : '● Voice note'}</button><button data-add="list">Checklist</button><button data-add="link">Link</button></div>`;
  }
  function blockHTML(b, blk, n, total) {
    const tools = `<span class="pl-btools">${blk.k === 'link' ? `<button data-link-edit="${blk.id}" aria-label="Edit link" title="Edit link">✎</button>` : ''}<button data-blk-up="${blk.id}" ${n === 0 ? 'disabled' : ''} aria-label="Move up" title="Move up">↑</button><button data-blk-down="${blk.id}" ${n === total - 1 ? 'disabled' : ''} aria-label="Move down" title="Move down">↓</button><button data-blk-rm="${blk.id}" aria-label="Remove" title="Remove">×</button></span>`;
    const src = blk.file ? mediaURL(b, blk.file) : '';
    let body = '';
    if (blk.k === 'gallery') {
      const gap = blk.gap == null ? GAL_GAP : blk.gap;
      const items = blk.items || [];
      const bar = `<div class="gal-bar"><span class="gal-lbl">Gap</span>${GAPS.map(([v, t]) => `<button class="gal-chip${gap === v ? ' on' : ''}" data-gal-gap="${blk.id}:${v}">${t}</button>`).join('')}<span class="grow"></span><button class="gal-chip" data-gal-even="${blk.id}" ${items.filter((x) => x.t !== 'text').length < 2 ? 'disabled' : ''}>Even sizes</button><button class="gal-chip" data-gal-text="${blk.id}">+ Add text</button><button class="gal-chip" data-gal-add="${blk.id}">+ Add images</button></div>`;
      const grid = items.length
        ? `<div class="gal" data-gal="${blk.id}" style="gap:${gap}px">${items.map((it, k) => galItemHTML(b, blk, it, k)).join('')}</div>`
        : '<div class="hint">This image box is empty. Use “+ Add images”.</div>';
      body = grid + bar;
    } else if (blk.k === 'image') body = `<img src="${src}" alt="${esc(blk.name || '')}" class="pl-img"><div class="pl-cap">${esc(blk.name || '')}<span class="grow"></span><button class="pl-go" data-blk-pixel="${blk.id}">Open in Pixel Studio</button></div>`;
    else if (blk.k === 'video') body = `<video src="${src}" controls preload="metadata" class="pl-video"></video><div class="pl-cap">${esc(blk.name || '')}</div>`;
    else if (blk.k === 'audio') body = `<div class="pl-audio"><span class="pl-audio-ico" aria-hidden="true">${blk.voice ? '●' : '♪'}</span><audio src="${src}" controls preload="metadata"></audio><span class="pl-cap">${esc(blk.name || '')}</span></div>`;
    else if (blk.k === 'list') {
      body = `<div class="pl-list">${blk.items.map((it, k) => `<div class="pl-li"><input type="checkbox" ${it.done ? 'checked' : ''} data-li-toggle="${blk.id}:${k}" aria-label="Done"><input class="pl-li-text${it.done ? ' done' : ''}" value="${esc(it.t)}" placeholder="Item" data-li-edit="${blk.id}:${k}"><button class="tiny-x" data-li-rm="${blk.id}:${k}" aria-label="Remove item">×</button></div>`).join('')}
        <button class="pl-go" data-li-add="${blk.id}">+ Item</button></div>`;
    } else if (blk.k === 'link') body = `<div class="pl-link"><button class="pl-linkbtn" data-open="${esc(blk.url)}">${esc(blk.label || blk.url)}</button><span class="pl-cap">${esc(blk.url)}</span></div>`;
    return `<section class="pl-block" data-block="${blk.id}"><div class="pl-bhead"><span>${esc(blockLabel(blk).split(' · ')[0])}</span>${tools}</div>${body}</section>`;
  }
  function blockOwner(b, blkId) { return b.data.ideas.find((i) => (i.blocks || []).some((x) => x.id === blkId)); }
  function addMediaBlocks(ideaId, infos, { voice = false, into = null } = {}) {
    const ok = infos.filter((x) => x && !x.error);
    infos.filter((x) => x && x.error).forEach((x) => toast(x.error));
    if (!ok.length) return null;
    let target = null;
    edit((b) => {
      let i = ideaId ? byId(b)[ideaId] : null;
      if (!i) {
        const c = cam(); const { w, h } = mainSize();
        i = newIdea(b, { title: ok[0].name || 'New idea' });
        i.x = Math.round((w / 2 - c.tx) / c.s + (Math.random() - 0.5) * 120);
        i.y = Math.round((h / 2 - c.ty) / c.s + (Math.random() - 0.5) * 80);
      }
      i.blocks = i.blocks || [];
      ok.forEach((x) => {
        const kind = voice ? 'audio' : x.kind;
        if (kind !== 'image') { i.blocks.push({ id: 'b' + b.data.nid++, k: kind, file: x.file, name: x.name, voice }); return; }
        let box = into ? i.blocks.find((z) => z.id === into && z.k === 'gallery') : null;
        if (!box) { const last = i.blocks[i.blocks.length - 1]; if (last && last.k === 'gallery') box = last; }
        if (!box) { box = { id: 'b' + b.data.nid++, k: 'gallery', gap: GAL_GAP, items: [] }; i.blocks.push(box); }
        box.items.push({ file: x.file, name: x.name, w: 0 });
      });
      b.sel = i.id;
      target = i.id;
    });
    return target;
  }
  async function addFromPicker(kind) {
    const b = board(); if (!b) return;
    const res = await api.pickMedia({ id: b.media.id, kind });
    if (res.length) addMediaBlocks(b.sel, res);
  }
  function blockEdit(blkId, fn, opts) {
    edit((b) => { const i = blockOwner(b, blkId); if (!i) return; const blk = i.blocks.find((x) => x.id === blkId); fn(blk, i); }, opts);
  }
  function moveBlock(blkId, dir) {
    edit((b) => { const i = blockOwner(b, blkId); const k = i.blocks.findIndex((x) => x.id === blkId); const j = k + dir; if (j < 0 || j >= i.blocks.length) return; [i.blocks[k], i.blocks[j]] = [i.blocks[j], i.blocks[k]]; });
  }
  function removeBlock(blkId) {
    edit((b) => { const i = blockOwner(b, blkId); i.blocks = i.blocks.filter((x) => x.id !== blkId); });
  }
  function addChecklist() {
    const b = board(); let id = null;
    if (!b.sel) { addLoose('Checklist'); }
    edit((bb) => { const i = byId(bb)[bb.sel]; i.blocks = i.blocks || []; id = 'b' + bb.data.nid++; i.blocks.push({ id, k: 'list', items: [{ t: '', done: false }] }); });
    const el = $(`[data-li-edit="${id}:0"]`); if (el) el.focus();
  }
  // Asks for a web address and a name; returns { url, label } or null.
  async function linkDialog(title, okLabel, url = '', label = '') {
    linkModal = null;
    const v = await modal({
      title,
      html: `<label class="small">Web address<input id="lkUrl" class="sb-menu-input" style="width:100%;margin-top:4px" placeholder="https://…" value="${esc(url)}"></label><label class="small" style="display:block;margin-top:10px">Name (optional)<input id="lkLabel" class="sb-menu-input" style="width:100%;margin-top:4px" value="${esc(label)}"></label>`,
      buttons: [{ label: 'Cancel', value: null }, { label: okLabel, value: 'ok', primary: true }],
      onOpen: (el) => {
        const u = el.querySelector('#lkUrl'), l = el.querySelector('#lkLabel');
        el.dataset.url = u.value; el.dataset.label = l.value;
        u.focus(); u.select();
        el.addEventListener('input', () => { el.dataset.url = u.value; el.dataset.label = l.value; });
        linkModal = el;
      },
    });
    if (v !== 'ok' || !linkModal) return null;
    let u = (linkModal.dataset.url || '').trim();
    if (!u) return null;
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    return { url: u, label: (linkModal.dataset.label || '').trim() };
  }
  async function addLink() {
    const b = board(); if (!b) return;
    const r = await linkDialog('Add a link', 'Add link');
    if (!r) return;
    if (!b.sel) addLoose(r.label || r.url);
    edit((bb) => { const i = byId(bb)[bb.sel]; i.blocks = i.blocks || []; i.blocks.push({ id: 'b' + bb.data.nid++, k: 'link', url: r.url, label: r.label }); });
  }
  async function editLink(blkId) {
    const b = board(); if (!b) return;
    const i = blockOwner(b, blkId); if (!i) return;
    const blk = i.blocks.find((x) => x.id === blkId); if (!blk) return;
    const r = await linkDialog('Edit link', 'Save', blk.url || '', blk.label || '');
    if (!r) return;
    blockEdit(blkId, (x) => { x.url = r.url; x.label = r.label; });
  }
  // Moves an idea before or after its neighbour among its parent's children.
  // Children keep the order they have in the board's list of ideas.
  function moveChild(id, dir) {
    edit((b) => {
      const p = byId(b)[id].parents[0];
      const sibs = kidsOf(b)[p] || [];
      const other = sibs[sibs.indexOf(id) + dir];
      if (!other) return;
      const list = b.data.ideas;
      const idea = list.splice(list.findIndex((x) => x.id === id), 1)[0];
      const at = list.findIndex((x) => x.id === other);
      list.splice(dir < 0 ? at : at + 1, 0, idea);
    });
  }
  let linkModal = null;

  // ---------- voice notes ----------
  let rec = null;
  async function toggleRecording() {
    if (rec) { rec.mr.stop(); return; }
    const b = board(); if (!b) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
      const mr = new MediaRecorder(stream, { mimeType: type });
      const chunks = [];
      const ideaId = b.sel;
      mr.ondataavailable = (ev) => { if (ev.data.size) chunks.push(ev.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const cancelled = rec && rec.cancel;
        clearInterval(rec && rec.timer);
        rec = null;
        renderRecBar();
        if (cancelled || !chunks.length) { renderAll(); return; }
        const bytes = new Uint8Array(await new Blob(chunks, { type: 'audio/webm' }).arrayBuffer());
        const d = new Date();
        const info = await api.addMediaData({ id: b.media.id, data: bytes, ext: 'webm', name: `Voice note ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` });
        addMediaBlocks(ideaId, [info], { voice: true });
        toast('Voice note saved in the idea');
      };
      mr.start();
      rec = { mr, start: Date.now(), timer: setInterval(renderRecBar, 500), cancel: false };
      renderRecBar();
      renderAll();
    } catch (err) {
      toast('Could not use the microphone: ' + (err && err.message ? err.message : err));
    }
  }
  function renderRecBar() {
    const bar = $('#sbRec');
    if (!rec) { bar.classList.add('hidden'); return; }
    const s = Math.floor((Date.now() - rec.start) / 1000);
    $('#sbRecTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    bar.classList.remove('hidden');
  }

  // ---------- drop files ----------
  async function onDropFiles(paths) {
    if (!board()) await newBoard({ template: 'blank' });
    const b = board();
    const infos = [];
    for (const fp of paths) infos.push(await api.addMediaPath({ id: b.media.id, filePath: fp }));
    addMediaBlocks(b.sel && st.level !== 'galaxy' && st.level !== 'universe' ? b.sel : null, infos);
  }

  // ---------- exchange with Pixel Studio ----------
  function dataURLToBytes(url) {
    const bin = atob(url.split(',')[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  async function receiveImage(dataURL, name) {
    if (!board()) await newBoard({ template: 'blank' });
    const b = board();
    const info = await api.addMediaData({ id: b.media.id, data: dataURLToBytes(dataURL), ext: 'png', name: name || 'Pixel art' });
    const sel = b.sel && st.level !== 'galaxy' && st.level !== 'universe' ? b.sel : null;
    addMediaBlocks(sel, [info]);
    if (st.level !== 'solar' && st.level !== 'planet') setLevel('solar');
    toast(sel ? 'Pixel art added to the selected idea' : 'Pixel art added as a new unattached idea');
  }
  async function toPixel(blkId) {
    const b = board(); const i = blockOwner(b, blkId); const blk = i && i.blocks.find((x) => x.id === blkId);
    if (!blk) return;
    const url = await api.mediaDataURL({ id: b.media.id, file: blk.file });
    if (!url) { toast('The image file is missing'); return; }
    PS.app.setModule('pixel');
    PS.pixel.newFromDataURL(url, blk.name || i.title);
  }

  // ---------- image box ----------
  function galItem(b, ref) {
    const { blkId, idx } = galParts(ref);
    const owner = blockOwner(b, blkId); if (!owner) return null;
    const blk = owner.blocks.find((x) => x.id === blkId);
    const it = blk && blk.items ? blk.items[idx] : null;
    return it ? { owner, blk, it, idx } : null;
  }
  async function addToGallery(blkId) {
    const b = board(); if (!b) return;
    const owner = blockOwner(b, blkId); if (!owner) return;
    const res = await api.pickMedia({ id: b.media.id, kind: 'image' });
    if (res.length) addMediaBlocks(owner.id, res, { into: blkId });
  }
  function galSetGap(blkId, gap) { blockEdit(blkId, (blk) => { blk.gap = gap; }); }
  function galAddText(blkId) {
    blockEdit(blkId, (blk) => { blk.items.push({ t: 'text', text: '', w: 0, br: true }); });
    const row = $(`[data-gal="${blkId}"]`);
    const last = row ? row.querySelector('.gal-it:last-of-type .gal-txt-in') : null;
    if (last) last.focus();
  }
  function galBreak(ref) {
    const b = board(); const g = galItem(b, ref); if (!g) return;
    edit(() => { g.it.br = !g.it.br; });
  }
  function galEven(blkId) {
    const row = $(`[data-gal="${blkId}"]`);
    const width = row ? row.getBoundingClientRect().width : 0;
    blockEdit(blkId, (blk) => {
      const gap = blk.gap == null ? GAL_GAP : blk.gap;
      const per = width ? Math.max(120, Math.floor((width - gap * 2) / 3)) : GAL_W;
      blk.items.forEach((it) => { if (it.t !== 'text') it.w = per; });
    });
  }
  function galFull(ref) {
    const { blkId } = galParts(ref);
    const row = $(`[data-gal="${blkId}"]`);
    const width = row ? Math.round(row.getBoundingClientRect().width) : 0;
    const b = board(); const g = galItem(b, ref); if (!g) return;
    edit(() => { g.it.w = g.it.t === 'text' ? 0 : (width || GAL_W * 2); });
  }
  function galRemove(ref) {
    const b = board(); const g = galItem(b, ref); if (!g) return;
    edit(() => { g.blk.items.splice(g.idx, 1); if (!g.blk.items.length) g.owner.blocks = g.owner.blocks.filter((x) => x.id !== g.blk.id); });
  }
  async function galToPixel(ref) {
    const b = board(); const g = galItem(b, ref); if (!g) return;
    const url = await api.mediaDataURL({ id: b.media.id, file: g.it.file });
    if (!url) { toast('The image file is missing'); return; }
    PS.app.setModule('pixel');
    PS.pixel.newFromDataURL(url, g.it.name || g.owner.title);
  }
  // Photos flow left to right and wrap, so a resize or a move reflows the rest while the
  // pointer is down. The DOM is moved live and the model is written once, on release.
  function galPointerDown(e) {
    if (e.button) return;
    const handle = e.target.closest('.gal-h');
    if (handle) { galResize(e, handle); return; }
    const grip = e.target.closest('.gal-grip');
    if (grip) { galMove(e, grip.closest('.gal-it')); return; }
    const img = e.target.closest('.gal-it img');
    if (img) galMove(e, img.closest('.gal-it'));
  }
  function galDrag(onMove, onUp) {
    const move = (ev) => onMove(ev);
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      onUp(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function galResize(e, handle) {
    e.preventDefault();
    const ref = handle.dataset.galRs;
    const { corner } = galParts(ref);
    const fig = handle.closest('.gal-it'); const row = fig.parentElement;
    const r = fig.getBoundingClientRect();
    const max = Math.round(row.getBoundingClientRect().width);
    const isText = fig.classList.contains('gal-txt');
    const ratio = r.height ? r.width / r.height : 1;
    const sx = corner === 'e' || corner[1] === 'e' ? 1 : -1; const sy = corner[0] === 's' ? 1 : -1;
    const x0 = e.clientX; const y0 = e.clientY;
    const badge = document.createElement('span');
    badge.className = 'gal-badge';
    fig.appendChild(badge); fig.classList.add('sizing');
    let w = r.width;
    const show = () => { badge.textContent = isText ? `${Math.round(w)} px` : `${Math.round(w)} × ${Math.round(w / ratio)}`; };
    show();
    galDrag((ev) => {
      const dx = ev.clientX - x0; const dy = ev.clientY - y0;
      const byX = r.width + dx * sx;
      const byY = (r.height + dy * sy) * ratio;
      w = Math.max(isText ? 120 : 80, Math.min(max, isText || Math.abs(dx) >= Math.abs(dy) ? byX : byY));
      fig.style.width = Math.round(w) + 'px';
      show();
    }, () => {
      badge.remove(); fig.classList.remove('sizing');
      const b = board(); const g = galItem(b, ref); if (!g) return;
      edit(() => { g.it.w = Math.round(w); });
    });
  }
  // Moving an item: the box stays still while you drag, a copy follows the
  // pointer and a bar shows where it will land. Nothing reflows until you let go,
  // so the places under the pointer never jump around.
  function galMove(e, fig) {
    e.preventDefault();
    const row = fig.parentElement;
    const ref = fig.dataset.gi;
    const x0 = e.clientX; const y0 = e.clientY;
    const scroller = $('#sbPlanet');
    let far = 0, ghost = null, bar = null, drop = null, px = x0, py = y0, raf = 0;

    // Where would the item land for a pointer at (x, y)? Returns the index to
    // insert at (in the list without the dragged item) and where to draw the bar.
    const target = (x, y) => {
      const rr = row.getBoundingClientRect();
      const its = Array.prototype.filter.call(row.querySelectorAll('.gal-it'), (el) => el !== fig)
        .map((el) => ({ el, r: el.getBoundingClientRect(), k: galParts(el.dataset.gi).idx }));
      if (!its.length) return null;
      // group items into visual rows by their top edge
      const lines = [];
      its.forEach((o, n) => {
        const L = lines[lines.length - 1];
        if (L && Math.abs(o.r.top - L.top) < 4) { L.items.push({ ...o, n }); L.bottom = Math.max(L.bottom, o.r.bottom); }
        else lines.push({ top: o.r.top, bottom: o.r.bottom, items: [{ ...o, n }] });
      });
      // the row under the pointer, or the nearest one
      let L = lines.find((l) => y >= l.top - 6 && y <= l.bottom + 6);
      if (!L) L = lines.reduce((a, l) => (Math.min(Math.abs(y - l.top), Math.abs(y - l.bottom)) < Math.min(Math.abs(y - a.top), Math.abs(y - a.bottom)) ? l : a));
      const wide = L.items.length === 1 && L.items[0].r.width > rr.width * 0.6;
      if (wide) {
        // a full-width item (often a title): above or below it
        const o = L.items[0]; const before = y < (o.r.top + o.r.bottom) / 2;
        return { at: before ? o.n : o.n + 1, rowStart: before, line: 'h', x: rr.left, y: before ? o.r.top - 3 : o.r.bottom + 3, w: rr.width };
      }
      let o = L.items.find((it) => x < it.r.left + it.r.width / 2);
      if (o) {
        return { at: o.n, rowStart: o === L.items[0], line: 'v', x: o.r.left - 4, y: L.top, h: L.bottom - L.top };
      }
      o = L.items[L.items.length - 1];
      return { at: o.n + 1, rowStart: false, line: 'v', x: o.r.right + 4, y: L.top, h: L.bottom - L.top };
    };
    const showBar = (t) => {
      if (!bar) { bar = document.createElement('div'); bar.className = 'gal-drop'; document.body.appendChild(bar); }
      if (!t) { bar.style.display = 'none'; return; }
      bar.style.display = 'block';
      if (t.line === 'h') Object.assign(bar.style, { left: t.x + 'px', top: (t.y - 2) + 'px', width: t.w + 'px', height: '4px' });
      else Object.assign(bar.style, { left: (t.x - 2) + 'px', top: t.y + 'px', width: '4px', height: t.h + 'px' });
    };
    const update = () => {
      if (ghost) { ghost.style.left = px + 'px'; ghost.style.top = py + 'px'; }
      drop = target(px, py);
      showBar(drop);
    };
    // near the top or bottom edge, the page scrolls by itself
    // (only once the pointer has been away from the edges, so starting a drag
    // near the bottom does not scroll the page away from under you)
    let armed = false;
    const autoScroll = () => {
      raf = 0;
      if (!ghost || !scroller) return;
      const r = scroller.getBoundingClientRect(), edge = 70;
      if (!armed) { armed = py > r.top + edge && py < r.bottom - edge; if (!armed) return; }
      let v = 0;
      if (py < r.top + edge) v = -Math.ceil((r.top + edge - py) / 4);
      else if (py > r.bottom - edge) v = Math.ceil((py - (r.bottom - edge)) / 4);
      if (v) { scroller.scrollTop += v; update(); raf = requestAnimationFrame(autoScroll); }
    };
    galDrag((ev) => {
      px = ev.clientX; py = ev.clientY;
      far = Math.max(far, Math.abs(px - x0) + Math.abs(py - y0));
      if (far < 6) return;
      if (!ghost) {
        fig.classList.add('dragging');
        ghost = document.createElement('div');
        ghost.className = 'gal-ghost';
        const img = fig.querySelector('img');
        if (img) { const c = img.cloneNode(); ghost.appendChild(c); }
        else ghost.textContent = (fig.querySelector('.gal-txt-in') || {}).value || 'Text';
        document.body.appendChild(ghost);
        document.body.classList.add('gal-moving');
      }
      update();
      if (!raf) raf = requestAnimationFrame(autoScroll);
    }, () => {
      if (raf) cancelAnimationFrame(raf);
      fig.classList.remove('dragging');
      document.body.classList.remove('gal-moving');
      if (ghost) ghost.remove();
      if (bar) bar.remove();
      if (far < 6) { if (!fig.classList.contains('gal-txt')) openLight(ref); return; }
      if (!drop) return;
      const { blkId, idx } = galParts(ref);
      blockEdit(blkId, (blk) => {
        const items = blk.items;
        const it = items[idx];
        // the item that followed it keeps its row where it was
        if (it.br && items[idx + 1] && !items[idx + 1].br && items[idx + 1].t !== 'text') items[idx + 1].br = true;
        const rest = items.filter((_, k) => k !== idx);
        const next = rest[drop.at];
        if (it.t === 'text') {
          it.br = true;
        } else if (drop.line === 'h') {
          // above or below a full-width item: it opens the row that starts there
          it.br = true;
          if (next && next.t !== 'text' && !drop.rowStart) next.br = false;
        } else if (drop.rowStart && next) {
          // at the start of a row: it opens that row
          it.br = !!next.br;
          next.br = false;
        } else {
          it.br = false;
        }
        rest.splice(drop.at, 0, it);
        blk.items = rest;
      });
    });
  }
  // ---------- maximized photo ----------
  function openLight(ref) { st.light = ref; renderLight(); }
  function closeLight() { st.light = null; renderLight(); }
  function lightStep(dir) {
    const b = board(); const g = st.light && galItem(b, st.light); if (!g) return;
    const n = g.blk.items.length;
    st.light = `${g.blk.id}:${(g.idx + dir + n) % n}`;
    renderLight();
  }
  function renderLight() {
    let el = $('#sbLight');
    const b = board();
    const g = st.light && b ? galItem(b, st.light) : null;
    if (!g) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'sbLight';
      el.addEventListener('click', (ev) => {
        if (ev.target === el || ev.target.closest('[data-light-close]')) { closeLight(); return; }
        if (ev.target.closest('[data-light-prev]')) { lightStep(-1); return; }
        if (ev.target.closest('[data-light-next]')) { lightStep(1); return; }
        if (ev.target.closest('[data-light-pixel]')) { const r = st.light; closeLight(); galToPixel(r); return; }
        if (ev.target.closest('[data-light-rm]')) { const r = st.light; closeLight(); galRemove(r); }
      });
      document.body.appendChild(el);
    }
    const many = g.blk.items.length > 1;
    const shown = showNames() ? (g.it.name || 'Image') : 'Image';
    el.innerHTML = `<img src="${mediaURL(b, g.it.file)}" alt="${esc(g.it.name || '')}">
      <div class="light-bar">
        <button data-light-prev="1" ${many ? '' : 'disabled'}>← Previous</button>
        <span class="light-name">${esc(shown)}${many ? ` · ${g.idx + 1} of ${g.blk.items.length}` : ''}</span>
        <button data-light-next="1" ${many ? '' : 'disabled'}>Next →</button>
        <button data-light-pixel="1">Open in Pixel Studio</button>
        <button data-light-rm="1">Remove</button>
        <button data-light-close="1">Close</button>
      </div>`;
  }

  // ---------- layouts ----------
  function layoutTree(b, mode) {
    const m = byId(b), kids = kidsOf(b);
    const r0 = [m.r.x || 0, m.r.y || 0];
    const order = []; const depth = {};
    const walk = (id, d) => { depth[id] = d; const ch = kids[id] || []; if (!ch.length) order.push(id); ch.forEach((c) => walk(c, d + 1)); };
    walk('r', 0);
    const leafPos = {}; order.forEach((id, k) => { leafPos[id] = k; });
    const pos = {};
    const place = (id) => {
      const ch = kids[id] || [];
      ch.forEach(place);
      const t = ch.length ? (pos[ch[0]].t + pos[ch[ch.length - 1]].t) / 2 : leafPos[id];
      pos[id] = { t, d: depth[id] };
    };
    place('r');
    const n = Math.max(1, order.length);
    const rt = pos.r.t;
    Object.keys(pos).forEach((id) => {
      const { t, d } = pos[id]; const i = m[id];
      if (mode === 'down') { i.x = Math.round(r0[0] + (t - rt) * 205); i.y = Math.round(r0[1] + d * 150); }
      else if (mode === 'right') { i.x = Math.round(r0[0] + d * 250); i.y = Math.round(r0[1] + (t - rt) * 92); }
      else { const a = (t / n) * Math.PI * 2 - Math.PI / 2; const rad = d * 230; i.x = Math.round(r0[0] + Math.cos(a) * rad * 1.2); i.y = Math.round(r0[1] + Math.sin(a) * rad); }
    });
    let maxY = Math.max(...b.data.ideas.filter((i) => pos[i.id]).map((i) => i.y));
    let k = 0;
    b.data.ideas.forEach((i) => { if (!pos[i.id]) { i.x = r0[0] - 300 + (k % 4) * 200; i.y = maxY + 180 + Math.floor(k / 4) * 90; k++; } });
    if (mode === 'radial') {
      const ctr = {}; b.data.ideas.forEach((i) => { ctr[i.id] = [i.x, i.y]; });
      relax(ctr, new Set(b.data.ideas.filter((i) => i.id !== 'r').map((i) => i.id)));
      b.data.ideas.forEach((i) => { i.x = Math.round(ctr[i.id][0]); i.y = Math.round(ctr[i.id][1]); });
    }
  }
  function tidy(mode) {
    PS.closePopovers(null);
    if (!board()) return;
    edit((b) => { if (mode === 'organic') autoLayout(b, true); else layoutTree(b, mode); });
    setTimeout(() => centerOn('r'), 30);
  }

  // ---------- export ----------
  const THEME_EXPORT = {
    galaxy: { bg: '#04050B', card: '#121528', cardStroke: '#3A4170', text: '#E8EAF6', muted: '#9AA0C0', line: '#8C98D0', red: '#E05A5A', font: 'Segoe UI, Inter, sans-serif' },
    cork: { bg: '#B98A5A', card: '#FFFDF5', cardStroke: '#D9CFBF', text: '#2A211A', muted: '#6B5A48', line: '#5A3B22', red: '#C81E1E', font: 'Segoe UI, Inter, sans-serif' },
    sketch: { bg: '#F5F0E4', card: '#FFFDF6', cardStroke: '#2B2B2B', text: '#222222', muted: '#555555', line: '#2B2B2B', red: '#B3261E', font: 'Ink Free, Segoe Print, Comic Sans MS, cursive' },
  };
  function mapSVG(b) {
    ensureLayout(b);
    const T = THEME_EXPORT[b.data.theme] || THEME_EXPORT.galaxy;
    const m = byId(b);
    const xs = b.data.ideas.map((i) => i.x), ys = b.data.ideas.map((i) => i.y);
    const x0 = Math.min(...xs) - CW / 2 - 60, y0 = Math.min(...ys) - CH / 2 - 60;
    const W = Math.max(...xs) + CW / 2 + 60 - x0, H = Math.max(...ys) + CH / 2 + 60 - y0;
    const X = (v) => f1(v - x0), Y = (v) => f1(v - y0);
    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W)}" height="${Math.round(H)}" viewBox="0 0 ${Math.round(W)} ${Math.round(H)}" font-family="${T.font}">`;
    out += `<defs><marker id="a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1.5L8.5 5L1 8.5" fill="none" stroke="${T.line}" stroke-width="1.6"/></marker></defs>`;
    out += `<rect width="100%" height="100%" fill="${T.bg}"/>`;
    b.data.ideas.forEach((i) => i.parents.forEach((p, k) => {
      if (!m[p]) return;
      const A = edgePoint([m[p].x, m[p].y], [i.x, i.y], 8), B = edgePoint([i.x, i.y], [m[p].x, m[p].y], 12);
      out += `<path d="M${X(A[0])} ${Y(A[1])} L${X(B[0])} ${Y(B[1])}" stroke="${T.line}" stroke-width="1.5" fill="none" marker-end="url(#a)"${k ? ' stroke-dasharray="6 5"' : ''}/>`;
    }));
    b.data.strings.forEach((s) => {
      const A = m[s.a], B = m[s.b]; if (!A || !B) return;
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2 + 36;
      out += `<path d="M${X(A.x)} ${Y(A.y)} Q${X(mx)} ${Y(my)} ${X(B.x)} ${Y(B.y)}" stroke="${T.red}" stroke-width="2" fill="none"/>`;
      if (s.label) out += `<text x="${X(mx)}" y="${Y((A.y + B.y) / 2 + 22)}" fill="${T.red}" font-size="12" text-anchor="middle">${esc(s.label)}</text>`;
    });
    b.data.ideas.forEach((i) => {
      const t = (i.title || 'Untitled idea'); const short = t.length > 24 ? t.slice(0, 23) + '…' : t;
      out += `<rect x="${X(i.x - CW / 2)}" y="${Y(i.y - CH / 2)}" width="${CW}" height="${CH}" rx="10" fill="${T.card}" stroke="${T.cardStroke}" stroke-width="1.5"/>`;
      out += `<circle cx="${X(i.x - CW / 2 + 16)}" cy="${Y(i.y - 6)}" r="4" fill="${TAGS[i.tag][1]}"/>`;
      out += `<text x="${X(i.x - CW / 2 + 26)}" y="${Y(i.y - 2)}" fill="${T.text}" font-size="13" font-weight="600">${esc(short)}</text>`;
      out += `<text x="${X(i.x - CW / 2 + 14)}" y="${Y(i.y + 16)}" fill="${T.muted}" font-size="11">${esc(STATUS[i.status])}</text>`;
    });
    return { svg: out + '</svg>', W: Math.round(W), H: Math.round(H) };
  }
  function markdown(b) {
    const m = byId(b), kids = kidsOf(b);
    const lines = [`# ${b.name}`, ''];
    const fmt = (i, d) => {
      const pad = '  '.repeat(d);
      const extra = i.parents.slice(1).map((p) => m[p] ? m[p].title : '').filter(Boolean);
      lines.push(`${pad}- **${i.title || 'Untitled idea'}** _(${STATUS[i.status]}${i.tag !== 'none' ? ', ' + TAGS[i.tag][0] : ''})_${extra.length ? ` · also under: ${extra.join(', ')}` : ''}`);
      (i.text || '').split(/\r?\n/).filter((l) => l.trim()).forEach((l) => lines.push(`${pad}  ${l}`));
      (i.blocks || []).forEach((x) => {
        if (x.k === 'gallery') (x.items || []).forEach((it) => lines.push(`${pad}  Image · ${it.name || 'image'} (media/${it.file})`));
        else if (x.k === 'list') x.items.forEach((it) => lines.push(`${pad}  - [${it.done ? 'x' : ' '}] ${it.t}`));
        else if (x.k === 'link') lines.push(`${pad}  [${x.label || x.url}](${x.url})`);
        else lines.push(`${pad}  ${blockLabel(x)} (media/${x.file})`);
      });
      (kids[i.id] || []).forEach((c) => fmt(m[c], d + 1));
    };
    fmt(m.r, 0);
    const loose = b.data.ideas.filter(isLoose);
    if (loose.length) { lines.push('', '## Unattached ideas', ''); loose.forEach((i) => fmt(i, 0)); }
    if (b.data.strings.length) { lines.push('', '## Red strings', ''); b.data.strings.forEach((s) => { if (m[s.a] && m[s.b]) lines.push(`- ${m[s.a].title} → ${m[s.b].title}${s.label ? ` (${s.label})` : ''}`); }); }
    return lines.join('\n') + '\n';
  }
  function svgToCanvas(svg, W, H, scale) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = Math.round(W * scale); c.height = Math.round(H * scale);
        const x = c.getContext('2d'); x.scale(scale, scale); x.drawImage(img, 0, 0);
        URL.revokeObjectURL(url); resolve(c);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not draw the map')); };
      img.src = url;
    });
  }
  // ---------- the whole board as a PDF, one idea per page ----------
  const PG = { w: 1240, h: 1754, m: 92 };   // A4 at 150 dpi, in canvas pixels
  const GAL_REF = 900;                      // the image box width the stored photo sizes assume
  function bookOrder(b) {
    const kids = kidsOf(b); const out = []; const seen = new Set();
    const walk = (id) => { if (seen.has(id)) return; seen.add(id); out.push(id); (kids[id] || []).forEach(walk); };
    walk('r');
    b.data.ideas.forEach((i) => walk(i.id));
    return out;
  }
  // A photo read straight off the disk would taint the canvas and block the export,
  // so the bytes come through the main process as data URLs instead.
  async function loadImages(b, m) {
    const want = new Set();
    b.data.ideas.forEach((i) => (i.blocks || []).forEach((x) => {
      if (x.k === 'image' && x.file) want.add(x.file);
      if (x.k === 'gallery') (x.items || []).forEach((it) => { if (it.file) want.add(it.file); });
    }));
    const pairs = await Promise.all(Array.from(want).map(async (f) => {
      const url = await api.mediaDataURL({ id: b.media.id, file: f });
      if (!url) return [f, null];
      return new Promise((res) => {
        const im = new Image();
        im.onload = () => res([f, im]);
        im.onerror = () => res([f, null]);
        im.src = url;
      });
    }));
    const out = {};
    pairs.forEach(([f, im]) => { if (im) out[f] = im; });
    return out;
  }
  async function exportPlanets() {
    PS.closePopovers(null);
    const b = board(); if (!b) { toast('Open a board first'); return; }
    const m = byId(b); const kids = kidsOf(b); const order = bookOrder(b);
    toast('Building the PDF…');
    const pics = await loadImages(b, m);
    const M = PG.m; const CW = PG.w - M * 2; const BOT = PG.h - M - 26;
    const k = CW / GAL_REF;
    const pages = []; const firstPage = {};
    let g = null; let y = M;
    const newPage = () => {
      const c = document.createElement('canvas'); c.width = PG.w; c.height = PG.h;
      g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, PG.w, PG.h);
      g.textBaseline = 'top';
      pages.push({ canvas: c, ctx: g, links: [] });
      y = M;
    };
    const link = (x0, y0, w, h, target) => pages[pages.length - 1].links.push(Object.assign({ x: x0, y: y0, w, h }, target));
    const font = (sz, wt) => { g.font = `${wt || 400} ${sz}px "Segoe UI", system-ui, sans-serif`; };
    const room = (h) => { if (y + h > BOT) newPage(); };
    const wrap = (text, width) => {
      const out = [];
      String(text == null ? '' : text).split(/\r?\n/).forEach((raw) => {
        const words = raw.split(/\s+/).filter(Boolean);
        if (!words.length) { out.push(''); return; }
        let line = words[0];
        for (let w = 1; w < words.length; w++) {
          const t = line + ' ' + words[w];
          if (g.measureText(t).width <= width) line = t; else { out.push(line); line = words[w]; }
        }
        out.push(line);
      });
      return out;
    };
    const para = (text, sz, wt, color, after) => {
      font(sz, wt);
      const lead = Math.round(sz * 1.45);
      wrap(text, CW).forEach((ln) => { room(lead); font(sz, wt); g.fillStyle = color; g.fillText(ln, M, y); y += lead; });
      y += after || 0;
    };
    const roundRect = (x0, y0, w, h, r) => {
      g.beginPath();
      g.moveTo(x0 + r, y0); g.arcTo(x0 + w, y0, x0 + w, y0 + h, r); g.arcTo(x0 + w, y0 + h, x0, y0 + h, r);
      g.arcTo(x0, y0 + h, x0, y0, r); g.arcTo(x0, y0, x0 + w, y0, r); g.closePath();
    };
    const card = (h, fill) => { room(h); g.fillStyle = fill || '#f4f5fa'; roundRect(M, y, CW, h, 10); g.fill(); };

    order.forEach((id) => {
      const i = m[id]; if (!i) return;
      newPage();
      firstPage[id] = pages.length - 1;
      // where this idea sits
      font(17, 400); g.fillStyle = '#8a8fa8';
      g.fillText(wrap(pathOf(id, m).map((p) => m[p].title).join('  ›  '), CW)[0] || '', M, y); y += 30;
      para(i.title || 'Untitled', 42, 700, '#15172a', 6);
      font(16, 600); g.fillStyle = '#6f748d';
      g.fillText(`${(TAGS[i.tag] || TAGS.none)[0]}   ·   ${STATUS[i.status] || STATUS.idea}`, M, y);
      y += 34;
      // jump to the ideas around this one
      const parent = i.parents[0] ? m[i.parents[0]] : null;
      const chips = [];
      if (parent) chips.push({ t: '↑  ' + parent.title, id: parent.id });
      (kids[id] || []).forEach((c) => chips.push({ t: '↓  ' + m[c].title, id: c }));
      (parent ? (kids[parent.id] || []) : []).forEach((s) => { if (s !== id) chips.push({ t: '→  ' + m[s].title, id: s }); });
      if (chips.length) {
        font(16, 600);
        let cx = M;
        chips.forEach((ch) => {
          const label = ch.t.length > 38 ? ch.t.slice(0, 37) + '…' : ch.t;
          const w = Math.round(g.measureText(label).width) + 26;
          if (cx + w > M + CW) { cx = M; y += 38; }
          room(38);
          font(16, 600);
          g.fillStyle = '#eef0fb'; roundRect(cx, y, w, 30, 15); g.fill();
          g.fillStyle = '#39406e'; g.fillText(label, cx + 13, y + 7);
          link(cx, y, w, 30, { idea: ch.id });
          cx += w + 8;
        });
        y += 46;
      }
      if (i.text && i.text.trim()) para(i.text, 21, 400, '#2a2d44', 20);

      (i.blocks || []).forEach((blk) => {
        if (blk.k === 'gallery') {
          const gap = Math.round((blk.gap == null ? GAL_GAP : blk.gap) * k);
          const items = blk.items || [];
          let row = []; let rowW = 0;
          const sized = (it) => {
            if (it.t === 'text') {
              const w = Math.min(CW, it.w ? Math.round(it.w * k) : CW);
              font(20, 700);
              const lines = wrap(it.text || '', w);
              return { it, w, h: Math.max(28, lines.length * 29), lines };
            }
            const im = pics[it.file];
            const w = Math.min(CW, Math.round((it.w || GAL_W) * k));
            const ar = im ? im.naturalWidth / Math.max(1, im.naturalHeight) : 1.5;
            return { it, w, h: Math.round(w / ar), im };
          };
          // A row is never cut in half: it shrinks a little to use the space left on the
          // page, and only moves to the next page when too little is left.
          const flush = () => {
            if (!row.length) return;
            let hi = Math.max.apply(null, row.map((s) => s.h));
            const full = BOT - M - 12;
            let scale = 1;
            if (hi > BOT - y - 12) {
              const left = BOT - y - 12;
              if (left >= full * 0.55) { scale = left / hi; hi = left; }
              else { newPage(); if (hi > full) { scale = full / hi; hi = full; } }
            }
            let cx = M;
            row.forEach((s) => {
              const w = Math.round(s.w * scale); const h = Math.round(s.h * scale);
              if (s.it.t === 'text') {
                font(Math.round(20 * scale), 700); g.fillStyle = '#15172a';
                s.lines.forEach((ln, n) => g.fillText(ln, cx, y + n * Math.round(29 * scale)));
              } else if (s.im) {
                g.drawImage(s.im, cx, y, w, h);
              } else {
                g.fillStyle = '#eceef6'; roundRect(cx, y, w, h, 8); g.fill();
                font(15, 600); g.fillStyle = '#8a8fa8'; g.fillText('Image missing', cx + 12, y + 12);
              }
              cx += w + gap;
            });
            y += hi + 12;
            row = []; rowW = 0;
          };
          items.forEach((it) => {
            const s = sized(it);
            if (it.br) flush();
            if (row.length && rowW + gap + s.w > CW) flush();
            row.push(s); rowW += (row.length > 1 ? gap : 0) + s.w;
          });
          flush();
          y += 10;
          return;
        }
        if (blk.k === 'image') {
          const im = pics[blk.file];
          if (!im) return;
          const w = Math.min(CW, Math.round(GAL_W * k));
          const h = Math.round(w / (im.naturalWidth / Math.max(1, im.naturalHeight)));
          room(h + 12); g.drawImage(im, M, y, w, h); y += h + 12;
          return;
        }
        if (blk.k === 'list') {
          (blk.items || []).forEach((it) => {
            room(32);
            g.strokeStyle = '#8a8fa8'; g.lineWidth = 2; roundRect(M + 1, y + 3, 20, 20, 5); g.stroke();
            if (it.done) {
              g.strokeStyle = '#2f7d4f'; g.lineWidth = 3;
              g.beginPath(); g.moveTo(M + 6, y + 13); g.lineTo(M + 10, y + 18); g.lineTo(M + 17, y + 8); g.stroke();
            }
            font(19, 400); g.fillStyle = it.done ? '#7a7f96' : '#2a2d44';
            g.fillText(wrap(it.t || '', CW - 36)[0] || '', M + 34, y + 3);
            y += 30;
          });
          y += 12;
          return;
        }
        if (blk.k === 'link') {
          room(34);
          font(19, 600); g.fillStyle = '#2b49c9';
          const label = wrap(blk.label || blk.url || '', CW)[0] || '';
          g.fillText(label, M, y);
          const w = Math.round(g.measureText(label).width);
          g.fillRect(M, y + 24, w, 1);
          link(M, y - 2, w, 30, { url: blk.url || '' });
          y += 38;
          return;
        }
        if (blk.k === 'audio' || blk.k === 'video') {
          card(56);
          font(17, 600); g.fillStyle = '#4a4f6b';
          const what = blk.k === 'audio' ? (blk.voice ? 'Voice note' : 'Audio') : 'Video';
          g.fillText(showNames() ? `${what} · ${blk.name || blk.file}` : what, M + 46, y + 19);
          g.fillStyle = '#6f748d';
          g.beginPath(); g.moveTo(M + 20, y + 18); g.lineTo(M + 34, y + 27); g.lineTo(M + 20, y + 36); g.closePath(); g.fill();
          y += 68;
        }
      });
    });

    // footers, then the link targets, which are only known once every page exists
    const total = pages.length;
    pages.forEach((p, n) => {
      const x = p.ctx;
      x.font = '400 15px "Segoe UI", system-ui, sans-serif';
      x.fillStyle = '#a0a4b8'; x.textBaseline = 'alphabetic';
      x.fillText(b.name, M, PG.h - 40);
      const t = `${n + 1} / ${total}`;
      x.fillText(t, PG.w - M - x.measureText(t).width, PG.h - 40);
    });
    const out = [];
    for (let n = 0; n < pages.length; n++) {
      const p = pages[n];
      const blob = await new Promise((res) => p.canvas.toBlob(res, 'image/jpeg', 0.9));
      out.push({
        w: PG.w, h: PG.h, wpt: 595.28, hpt: 841.89, jpeg: new Uint8Array(await blob.arrayBuffer()),
        links: p.links.map((L) => (L.idea ? { x: L.x, y: L.y, w: L.w, h: L.h, page: firstPage[L.idea] } : L))
          .filter((L) => L.url || L.page != null),
      });
    }
    const name = b.name.replace(/[\\/:*?"<>|]/g, '_');
    const r = await api.savePDFPages({ defaultName: `${name} planets.pdf`, pages: out });
    if (r) toast(`Exported ${total} pages to ${r.split(/[\\/]/).pop()}`);
  }

  // ---------- the whole board as one web page ----------
  // Everything travels inside the file, so it opens from a phone with no Pictor and no network.
  function videoPoster(url) {
    return new Promise((res) => {
      const v = document.createElement('video');
      v.preload = 'auto'; v.muted = true; v.playsInline = true;
      let done = false;
      const finish = (val) => { if (done) return; done = true; v.removeAttribute('src'); res(val); };
      v.onloadeddata = () => { try { v.currentTime = Math.min(1.5, (v.duration || 3) / 3); } catch (err) { finish(null); } };
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas');
          const vw = v.videoWidth || 640; const vh = v.videoHeight || 360;
          c.width = Math.min(720, vw); c.height = Math.round(c.width * vh / vw);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          finish(c.toDataURL('image/jpeg', 0.82));
        } catch (err) { finish(null); }
      };
      v.onerror = () => finish(null);
      setTimeout(() => finish(null), 20000);
      v.src = url;
    });
  }
  const PAGE_CSS = `
:root{--bg:#f5f4f0;--bg2:#ecebe5;--card:#fff;--ink:#1d1f2b;--soft:#5d6176;--faint:#8b8fa3;--line:#e2e1da;--acc:#5b5bd6;--acc2:#e8735a;--chip:#efeefa;--chip-ink:#3c3d8a;--shadow:0 1px 2px rgba(20,20,40,.05),0 8px 28px rgba(20,20,40,.07);color-scheme:light}
[data-theme=dark]{--bg:#060714;--bg2:rgba(120,130,255,.08);--card:rgba(16,18,38,.78);--panel:#0c0e22;--ink:#eceeff;--soft:#b0b4d4;--faint:#7f84a8;--line:rgba(150,160,255,.14);--acc:#a5a3ff;--acc2:#ff9ec4;--chip:rgba(125,120,255,.16);--chip-ink:#d5d4ff;--shadow:0 1px 2px rgba(0,0,0,.4),0 14px 40px rgba(0,0,0,.45);color-scheme:dark}
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.65 "Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,sans-serif;transition:background .3s,color .3s}
.sky{position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;display:none}
[data-theme=dark] .sky{display:block}
[data-theme=dark] body{background:#060714}
[data-theme=dark] .hero{border-bottom-color:transparent;background:linear-gradient(180deg,transparent 60%,rgba(6,7,20,.6))}
[data-theme=dark] .hero:before{background:#5b3fd0;opacity:.32}
[data-theme=dark] .hero:after{background:#c23f8a;opacity:.22}
[data-theme=dark] .hero h1{text-shadow:0 0 28px rgba(165,163,255,.45),0 0 2px rgba(255,255,255,.5)}
[data-theme=dark] .eyebrow{color:#cfc9ff;text-shadow:0 0 12px rgba(165,163,255,.8)}
[data-theme=dark] .stats li{background:rgba(16,18,38,.6);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
[data-theme=dark] section.idea{border-color:var(--line)}
[data-theme=dark] section.idea.root{background:linear-gradient(135deg,rgba(91,63,208,.28),rgba(16,18,38,.78) 65%)}
[data-theme=dark] .chap .num,[data-theme=dark] .chgrid .n{filter:drop-shadow(0 0 14px rgba(190,150,255,.55))}
[data-theme=dark] .chgrid a{background:rgba(16,18,38,.6)}
[data-theme=dark] .chgrid a:hover{box-shadow:0 0 0 1px var(--acc),0 0 24px rgba(165,163,255,.25)}
[data-theme=dark] .pn a:hover{box-shadow:0 0 22px rgba(165,163,255,.18)}
[data-theme=dark] .progress i{box-shadow:0 0 10px var(--acc)}
[data-theme=dark] .totop{box-shadow:0 0 24px rgba(200,150,255,.5)}
a{color:var(--acc)}
.progress{position:fixed;top:0;left:0;right:0;height:3px;z-index:30}
.progress i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--acc),var(--acc2))}
.bar{position:sticky;top:0;z-index:20;display:flex;align-items:center;gap:10px;height:56px;padding:0 16px;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.bar .brand{font-weight:700;color:var(--ink);text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar .grow{flex:1}
.ic{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);cursor:pointer;flex:none}
.ic:hover{border-color:var(--acc)}
.ic svg{width:20px;height:20px}
.menu{display:none}
.theme .sun{display:none}[data-theme=dark] .theme .sun{display:block}[data-theme=dark] .theme .moon{display:none}
.hero{position:relative;overflow:hidden;padding:64px 20px 56px;text-align:center;border-bottom:1px solid var(--line)}
.hero:before,.hero:after{content:"";position:absolute;border-radius:50%;filter:blur(60px);opacity:.45;pointer-events:none}
.hero:before{width:420px;height:420px;left:-120px;top:-180px;background:var(--acc)}
.hero:after{width:380px;height:380px;right:-120px;bottom:-220px;background:var(--acc2)}
[data-theme=dark] .hero:before,[data-theme=dark] .hero:after{opacity:.28}
.hero-in{position:relative;max-width:760px;margin:0 auto}
.eyebrow{margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:.22em;text-transform:uppercase;color:var(--acc)}
.hero h1{margin:0 0 14px;font-size:clamp(32px,6vw,54px);line-height:1.1;letter-spacing:-.02em}
.stats{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:0 0 10px;padding:0;list-style:none}
.stats li{padding:5px 13px;border-radius:999px;background:var(--card);border:1px solid var(--line);font-size:14px;color:var(--soft)}
.stats b{color:var(--ink)}
.date{margin:8px 0 0;font-size:13px;color:var(--faint)}
.layout{display:grid;grid-template-columns:clamp(240px,17vw,300px) minmax(0,1fr);gap:clamp(20px,2vw,32px);padding:28px clamp(12px,1.6vw,28px) 120px}
.toc{position:sticky;top:76px;align-self:start;max-height:calc(100vh - 96px);overflow:auto;padding:4px 6px 20px 0;font-size:14px;scrollbar-width:thin}
.toc-h{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--faint);margin:0 0 10px 10px}
.toc a{display:block;padding:5px 10px;border-radius:8px;color:var(--soft);text-decoration:none;line-height:1.35}
.toc a:hover{background:var(--bg2);color:var(--ink)}
.toc a.on{background:var(--chip);color:var(--chip-ink);font-weight:600}
.toc details{margin:2px 0;border-radius:10px}
.toc summary{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:10px;cursor:pointer;list-style:none;color:var(--ink);font-weight:600}
.toc summary::-webkit-details-marker{display:none}
.toc summary:hover{background:var(--bg2)}
.toc summary .n{flex:none;width:28px;height:28px;border-radius:9px;display:grid;place-items:center;font-size:12px;background:var(--bg2);color:var(--soft);font-variant-numeric:tabular-nums}
.toc details.on summary .n{background:linear-gradient(135deg,var(--acc),var(--acc2));color:#fff}
.toc summary .tt{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.toc summary .c{font-size:12px;color:var(--faint);font-weight:500}
.toc ol{list-style:none;margin:2px 0 8px 23px;padding:0 0 0 12px;border-left:2px solid var(--line)}
.toc ol a{display:flex;gap:8px}.toc ol .k{flex:none;min-width:18px;color:var(--faint);font-size:12px;font-variant-numeric:tabular-nums;padding-top:1px}
.toc ol .d2 a{padding-left:24px}.toc ol .d3 a{padding-left:38px}
.chgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:6px 0 4px}
.chgrid a{display:grid;grid-template-columns:auto 1fr;grid-template-rows:auto auto;column-gap:12px;align-items:center;padding:12px 14px;border-radius:14px;border:1px solid var(--line);background:var(--card);color:var(--ink);text-decoration:none;transition:transform .2s,border-color .2s}
.chgrid a:hover{transform:translateY(-2px);border-color:var(--acc)}
.chgrid .n{grid-row:span 2;font-size:26px;font-weight:800;letter-spacing:-.03em;background:linear-gradient(135deg,var(--acc),var(--acc2));-webkit-background-clip:text;background-clip:text;color:transparent}
.chgrid b{font-size:15px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chgrid small{color:var(--faint);font-size:12px}
.scrim{display:none}
.content{min-width:0}
.chap{display:flex;align-items:center;gap:20px;margin:56px 0 22px;padding-top:10px}
.chap:first-child{margin-top:0}
.chap .num{flex:none;font-size:64px;line-height:1;font-weight:800;letter-spacing:-.04em;background:linear-gradient(135deg,var(--acc),var(--acc2));-webkit-background-clip:text;background-clip:text;color:transparent}
.chap p{margin:0;font-size:13px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--faint)}
.chap h2{margin:2px 0 0;font-size:28px;line-height:1.2;letter-spacing:-.01em}
section.idea{position:relative;background:var(--card);border:1px solid var(--line);border-radius:20px;padding:26px 28px 22px;margin:0 0 20px;box-shadow:var(--shadow);overflow:hidden}
section.idea:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--tag,transparent)}
section.idea.root{border:0;background:linear-gradient(135deg,color-mix(in srgb,var(--acc) 12%,var(--card)),var(--card) 60%)}
.kick{display:flex;flex-wrap:wrap;gap:6px 14px;margin-bottom:6px;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--acc)}
.kick span+span{color:var(--faint)}
section.idea h3.t{margin:0 0 10px;font-size:26px;line-height:1.25;letter-spacing:-.01em}
.pills{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 14px}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;border:1px solid var(--line);font-size:12.5px;font-weight:600;color:var(--soft)}
.pill i{width:8px;height:8px;border-radius:50%}
.pill.done{color:#2f8a5b;border-color:color-mix(in srgb,#2f8a5b 40%,transparent)}
.pill.progress{color:#b9822a;border-color:color-mix(in srgb,#b9822a 40%,transparent)}
.crumb{color:var(--faint);font-size:13px;margin:-6px 0 12px}
.body{white-space:pre-wrap;margin:0 0 18px;max-width:90ch}
.gal{display:flex;flex-wrap:wrap;align-items:flex-start;margin:0 0 18px}
.gal .it{flex:none;max-width:100%;margin:0}
.gal .it img{display:block;width:100%;height:auto;border-radius:12px;cursor:zoom-in;transition:transform .25s,box-shadow .25s}
.gal .it img:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(0,0,0,.18)}
.gal .cap{color:var(--faint);font-size:12px;margin-top:5px;word-break:break-word}
.gal .txt{display:flex;align-items:center}
.gal .txt h4{margin:6px 0;font-size:19px}
.br{flex:0 0 100%;width:100%;height:0}
.ck{display:flex;gap:10px;align-items:flex-start;margin:6px 0;padding:8px 12px;border-radius:12px;background:var(--bg2);cursor:pointer}
.ck input{width:20px;height:20px;margin:2px 0 0;accent-color:var(--acc);flex:none}
.ck.on span{color:var(--faint);text-decoration:line-through}
.lnk{display:inline-flex;align-items:center;gap:8px;margin:6px 8px 6px 0;padding:8px 14px;border-radius:12px;background:var(--chip);color:var(--chip-ink);font-weight:600;text-decoration:none;word-break:break-all}
.lnk:after{content:"↗"}
.media{margin:14px 0}
.media audio,.media video{width:100%;max-width:600px;display:block;border-radius:12px}
.media .lbl{color:var(--soft);font-size:13px;font-weight:600;margin-bottom:6px}
.vidoff img{width:100%;max-width:600px;border-radius:12px;display:block}
.vidoff .note{color:#8a6a3a;background:#fdf3e2;border-radius:8px;padding:6px 10px;font-size:13px;display:inline-block;margin-top:6px}
.miss{color:var(--faint);font-size:13px}
.links{margin:6px 0 4px}
.links .h{font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--faint);margin-bottom:6px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-block;padding:5px 12px;border-radius:999px;background:var(--chip);color:var(--chip-ink);font-size:14px;font-weight:600;text-decoration:none}
.chip:hover{filter:brightness(1.06)}
.pn{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:20px;padding-top:16px;border-top:1px solid var(--line)}
.pn a{display:block;padding:10px 14px;border-radius:14px;border:1px solid var(--line);text-decoration:none;color:var(--ink);min-width:0}
.pn a:hover{border-color:var(--acc);background:var(--bg2)}
.pn small{display:block;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
.pn b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.pn .next{grid-column:2;text-align:right}
.reveal{opacity:0;transform:translateY(14px);transition:opacity .55s ease,transform .55s ease}
.reveal.in{opacity:1;transform:none}
.totop{position:fixed;right:20px;bottom:20px;z-index:15;width:46px;height:46px;border-radius:50%;border:0;background:linear-gradient(135deg,var(--acc),var(--acc2));color:#fff;font-size:20px;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.25);opacity:0;pointer-events:none;transition:opacity .25s}
.totop.show{opacity:1;pointer-events:auto}
.lb{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:rgba(6,7,14,.92)}
.lb[hidden]{display:none}
.lb img{max-width:92vw;max-height:84vh;border-radius:10px;box-shadow:0 20px 60px rgba(0,0,0,.6)}
.lb .cap{position:absolute;left:0;right:0;bottom:18px;text-align:center;color:#c9cbe0;font-size:14px}
.lb button{position:absolute;width:48px;height:48px;border-radius:50%;border:0;background:rgba(255,255,255,.12);color:#fff;font-size:24px;cursor:pointer}
.lb button:hover{background:rgba(255,255,255,.22)}
.lb .x{top:16px;right:16px}.lb .p{left:16px;top:50%;margin-top:-24px}.lb .n{right:16px;top:50%;margin-top:-24px}
.foot{margin:60px 0 0;text-align:center;color:var(--faint);font-size:13px}
@media (max-width:980px){
  .menu{display:inline-flex}
  .layout{display:block;padding:24px 14px 100px}
  .toc{position:fixed;top:0;bottom:0;left:0;z-index:40;width:min(320px,86vw);max-height:none;padding:20px 12px;background:var(--panel,var(--card));border-right:1px solid var(--line);transform:translateX(-105%);transition:transform .25s ease;box-shadow:var(--shadow)}
  body.toc-open .toc{transform:none}
  body.toc-open .scrim{display:block;position:fixed;inset:0;z-index:35;background:rgba(0,0,0,.45)}
  .content{margin:0 auto}
}
@media (max-width:560px){
  body{font-size:16px}
  section.idea{padding:20px 18px 18px;border-radius:16px}
  section.idea h3.t{font-size:22px}
  .chap .num{font-size:46px}.chap h2{font-size:23px}
  .pn{grid-template-columns:1fr}.pn .next{grid-column:1}
}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.reveal{opacity:1;transform:none;transition:none}}
@media print{.sky,.bar,.progress,.toc,.totop,.pn,.lb,.scrim{display:none!important}.layout{display:block}section.idea{break-inside:avoid;box-shadow:none}.reveal{opacity:1;transform:none}}
`;
  // Runs in the exported page. No template literals in here: it is written into one.
  const PAGE_JS = `
(function(){
  var doc=document.documentElement;
  function store(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}}
  // night mode
  var tb=document.querySelector('.theme');
  if(tb)tb.addEventListener('click',function(){var t=doc.dataset.theme==='dark'?'light':'dark';doc.dataset.theme=t;store('pictor:theme',t)});
  // checklists remember their ticks on this device
  var key='pictor:'+document.title+':checks';
  var saved={};
  try{saved=JSON.parse(store(key)||'{}')}catch(e){}
  var boxes=document.querySelectorAll('input[type=checkbox][data-k]');
  for(var i=0;i<boxes.length;i++){(function(b){
    if(Object.prototype.hasOwnProperty.call(saved,b.dataset.k)) b.checked=!!saved[b.dataset.k];
    b.parentNode.classList.toggle('on',b.checked);
    b.addEventListener('change',function(){b.parentNode.classList.toggle('on',b.checked);saved[b.dataset.k]=b.checked;store(key,JSON.stringify(saved))});
  })(boxes[i]);}
  // contents drawer on small screens
  var body=document.body;
  var mb=document.querySelector('.menu');
  if(mb)mb.addEventListener('click',function(){body.classList.toggle('toc-open')});
  var scrim=document.querySelector('.scrim');
  if(scrim)scrim.addEventListener('click',function(){body.classList.remove('toc-open')});
  document.querySelectorAll('.toc a').forEach(function(a){a.addEventListener('click',function(){body.classList.remove('toc-open')})});
  // reading progress and back to top
  var bar=document.querySelector('.progress i'),top=document.querySelector('.totop');
  function onScroll(){var h=doc.scrollHeight-innerHeight;var p=h>0?scrollY/h:0;if(bar)bar.style.width=(p*100).toFixed(2)+'%';if(top)top.classList.toggle('show',scrollY>600)}
  addEventListener('scroll',onScroll,{passive:true});onScroll();
  if(top)top.addEventListener('click',function(){scrollTo({top:0})});
  // the contents follow what you are reading
  var links={};document.querySelectorAll('.toc a[href^="#idea-"]').forEach(function(a){links[a.getAttribute('href').slice(1)]=a});
  var cur=null;
  function mark(id){var a=links[id];if(!a||a===cur)return;if(cur)cur.classList.remove('on');cur=a;a.classList.add('on');
    document.querySelectorAll('.toc details.on').forEach(function(d){d.classList.remove('on')});
    var d=a.closest('details');if(d){d.classList.add('on');d.open=true}
    var toc=document.querySelector('.toc');if(toc&&getComputedStyle(toc).position==='sticky'){var r=a.getBoundingClientRect(),tr=toc.getBoundingClientRect();if(r.top<tr.top||r.bottom>tr.bottom)toc.scrollTop+=r.top-tr.top-tr.height/3}}
  var secs=document.querySelectorAll('section.idea');
  if('IntersectionObserver' in window){
    var spy=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)mark(e.target.id)})},{rootMargin:'-30% 0px -60% 0px'});
    var rev=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');rev.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px'});
    secs.forEach(function(s){spy.observe(s);rev.observe(s)});
  } else secs.forEach(function(s){s.classList.add('in')});
  // photo viewer
  var lb=document.querySelector('.lb'),lbImg=lb.querySelector('img'),lbCap=lb.querySelector('.cap'),list=[],at=0;
  function show(){var im=list[at];lbImg.src=im.src;lbImg.alt=im.alt;lbCap.textContent=(im.alt?im.alt+'  ·  ':'')+(at+1)+' / '+list.length;
    lb.querySelector('.p').style.display=lb.querySelector('.n').style.display=list.length>1?'':'none'}
  function open(img){list=Array.prototype.slice.call(img.closest('section').querySelectorAll('.gal img'));at=Math.max(0,list.indexOf(img));show();lb.hidden=false;body.style.overflow='hidden'}
  function close(){lb.hidden=true;lbImg.removeAttribute('src');body.style.overflow=''}
  function step(d){at=(at+d+list.length)%list.length;show()}
  document.addEventListener('click',function(e){var im=e.target.closest('.gal img');if(im)open(im)});
  lb.querySelector('.x').addEventListener('click',close);
  lb.querySelector('.p').addEventListener('click',function(e){e.stopPropagation();step(-1)});
  lb.querySelector('.n').addEventListener('click',function(e){e.stopPropagation();step(1)});
  lb.addEventListener('click',function(e){if(e.target===lb)close()});
  document.addEventListener('keydown',function(e){if(lb.hidden){if(e.key==='Escape')body.classList.remove('toc-open');return}
    if(e.key==='Escape')close();else if(e.key==='ArrowLeft')step(-1);else if(e.key==='ArrowRight')step(1)});
  var tx=null;
  lb.addEventListener('touchstart',function(e){tx=e.touches[0].clientX},{passive:true});
  lb.addEventListener('touchend',function(e){if(tx==null)return;var dx=e.changedTouches[0].clientX-tx;tx=null;if(Math.abs(dx)>50)step(dx<0?1:-1)});
  // night sky: nebulas, twinkling stars in three depths that drift as you scroll,
  // and now and then a shooting star. Only drawn in night mode.
  var sky=document.querySelector('.sky');
  if(sky&&sky.getContext){
    var g=sky.getContext('2d'),W=0,H=0,dpr=1,stars=[],neb=null,shoot=null,nextShoot=0,last=-1;
    var still=matchMedia('(prefers-reduced-motion: reduce)').matches;
    var tints=['255,255,255','255,255,255','255,255,255','200,215,255','255,225,200','225,205,255'];
    function rnd(a,b){return a+Math.random()*(b-a)}
    function build(){
      dpr=Math.min(2,devicePixelRatio||1);W=innerWidth;H=innerHeight;
      sky.width=Math.round(W*dpr);sky.height=Math.round(H*dpr);g.setTransform(dpr,0,0,dpr,0,0);
      stars=[];var n=Math.min(700,Math.round(W*H/2600));
      for(var i=0;i<n;i++){var z=Math.random();z=z<.6?.25:z<.9?.55:1;
        stars.push({x:Math.random()*W,y:Math.random()*H,z:z,r:z===1?rnd(.9,1.7):z===.55?rnd(.6,1.1):rnd(.35,.7),a:rnd(.45,1),sp:rnd(.6,2.2),ph:rnd(0,6.3),c:tints[(Math.random()*tints.length)|0],big:z===1&&Math.random()<.12})}
      neb=document.createElement('canvas');neb.width=Math.round(W*dpr);neb.height=Math.round(H*1.6*dpr);
      var ng=neb.getContext('2d');ng.scale(dpr,dpr);
      var clouds=[[.18,.22,'91,63,208',.2],[.82,.38,'194,63,138',.13],[.55,.75,'40,150,200',.11],[.12,.95,'120,70,220',.14],[.88,1.25,'60,90,220',.12],[.4,1.45,'200,80,160',.09]];
      clouds.forEach(function(c){var x=c[0]*W,y=c[1]*H,r=Math.max(W,H)*rnd(.35,.55);
        for(var k=0;k<3;k++){var ox=x+rnd(-.12,.12)*W,oy=y+rnd(-.1,.1)*H,rr=r*rnd(.5,1);
          var gr=ng.createRadialGradient(ox,oy,0,ox,oy,rr);gr.addColorStop(0,'rgba('+c[2]+','+c[3]+')');gr.addColorStop(.5,'rgba('+c[2]+','+(c[3]*.35)+')');gr.addColorStop(1,'rgba('+c[2]+',0)');
          ng.fillStyle=gr;ng.fillRect(0,0,W,H*1.6)}});
      last=-1;
    }
    function sparkle(x,y,r,a,c){
      var l=r*7;g.strokeStyle='rgba('+c+','+(a*.55)+')';g.lineWidth=.8;
      g.beginPath();g.moveTo(x-l,y);g.lineTo(x+l,y);g.moveTo(x,y-l);g.lineTo(x,y+l);g.stroke();
      var gr=g.createRadialGradient(x,y,0,x,y,r*6);gr.addColorStop(0,'rgba('+c+','+(a*.5)+')');gr.addColorStop(1,'rgba('+c+',0)');
      g.fillStyle=gr;g.beginPath();g.arc(x,y,r*6,0,6.3);g.fill();
    }
    function draw(t){
      if(doc.dataset.theme!=='dark'){if(last!==-2){g.clearRect(0,0,W,H);last=-2}return}
      var sy=scrollY;g.clearRect(0,0,W,H);
      var noff=((sy*.05)%(H*1.6));g.drawImage(neb,0,noff*dpr,W*dpr,H*dpr,0,0,W,H);
      for(var i=0;i<stars.length;i++){var s=stars[i];
        var y=((s.y-sy*s.z*.12)%H+H)%H;
        var a=still?s.a:s.a*(.6+.4*Math.sin(t/1000*s.sp+s.ph));
        g.fillStyle='rgba('+s.c+','+a.toFixed(3)+')';g.beginPath();g.arc(s.x,y,s.r,0,6.3);g.fill();
        if(s.big)sparkle(s.x,y,s.r,a,s.c)}
      if(still)return;
      if(!shoot&&t>nextShoot){if(nextShoot){var ang=rnd(.35,.6);shoot={x:rnd(.1,.8)*W,y:rnd(0,.45)*H,dx:Math.cos(ang),dy:Math.sin(ang),t0:t,len:rnd(120,220),sp:rnd(.7,1.1)}}nextShoot=t+rnd(5000,11000)}
      if(shoot){var k=(t-shoot.t0)/900;if(k>1)shoot=null;else{
        var hx=shoot.x+shoot.dx*k*shoot.sp*500,hy=shoot.y+shoot.dy*k*shoot.sp*500,tx2=hx-shoot.dx*shoot.len,ty2=hy-shoot.dy*shoot.len,fa=Math.sin(k*Math.PI);
        var lg=g.createLinearGradient(hx,hy,tx2,ty2);lg.addColorStop(0,'rgba(255,255,255,'+fa+')');lg.addColorStop(1,'rgba(180,170,255,0)');
        g.strokeStyle=lg;g.lineWidth=1.6;g.lineCap='round';g.beginPath();g.moveTo(hx,hy);g.lineTo(tx2,ty2);g.stroke()}}
    }
    build();
    addEventListener('resize',function(){build();if(still)draw(0)});
    if(still){draw(0);addEventListener('scroll',function(){draw(0)},{passive:true});if(tb)tb.addEventListener('click',function(){draw(0)})}
    else (function loop(t){draw(t||0);requestAnimationFrame(loop)})();
  }
})();
`;
  // Sets light or dark before the page paints, so it never flashes the wrong one.
  const PAGE_HEAD_JS = "(function(){var t=null;try{t=localStorage.getItem('pictor:theme')}catch(e){}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')})();";
  const ICONS = {
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    moon: '<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>',
    sun: '<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  };

  // Photos from a phone weigh several MB each. For the page they are redrawn at
  // most PAGE_PHOTO px on their long side, which keeps a board full of photos
  // light enough to open on a phone. GIFs (they may move) and SVGs stay as they are.
  const PAGE_PHOTO = 1600;
  function lighterPhoto(dataURL) {
    if (!dataURL || /^data:image\/(gif|svg)/i.test(dataURL)) return Promise.resolve(dataURL);
    return new Promise((res) => {
      const im = new Image();
      im.onload = () => {
        try {
          const k = Math.min(1, PAGE_PHOTO / Math.max(im.naturalWidth, im.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
          const cx = c.getContext('2d');
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(im, 0, 0, c.width, c.height);
          const out = c.toDataURL('image/webp', 0.84);
          res(out.startsWith('data:image/webp') && out.length < dataURL.length ? out : dataURL);
        } catch (err) { res(dataURL); }
      };
      im.onerror = () => res(dataURL);
      im.src = dataURL;
    });
  }

  async function exportPage() {
    PS.closePopovers(null);
    const b = board(); if (!b) { toast('Open a board first'); return; }
    let withVideo = true, lighter = true;
    const go = await modal({
      title: 'Export as a web page',
      html: `<div class="small">One .html file that holds the whole board: photos, voice notes, checklists and links, with chapters, a contents list and night mode. It opens in any browser, on this PC or on a phone, with no Pictor and no internet.</div>
        <label class="exopt"><input type="checkbox" id="exLight" checked> Make photos lighter<small>Photos are resized to ${PAGE_PHOTO} px on their long side for the page. They still look sharp on any screen and the file can be many times smaller. The photos in the board are not touched.</small></label>
        <label class="exopt"><input type="checkbox" id="exVid" checked> Include the videos<small>They travel inside the file, so it grows by about a third of what they weigh. Left out, each video shows a still frame instead.</small></label>`,
      onOpen: (back) => {
        const c = back.querySelector('#exVid'); c.addEventListener('change', () => { withVideo = c.checked; });
        const l = back.querySelector('#exLight'); l.addEventListener('change', () => { lighter = l.checked; });
      },
      buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: 'go', primary: true }],
    });
    if (!go) return;
    toast('Building the web page…', 600000);
    const m = byId(b); const kids = kidsOf(b); const order = bookOrder(b);
    const photoCache = new Map();
    const photo = async (file) => {
      if (!photoCache.has(file)) {
        const raw = await api.mediaDataURL({ id: b.media.id, file });
        photoCache.set(file, lighter ? await lighterPhoto(raw) : raw);
      }
      return photoCache.get(file);
    };
    const url = (file, as) => api.mediaDataURL({ id: b.media.id, file, as });
    const names = showNames();
    const lbl = (what, n) => (names && n ? `${what} · ${esc(n)}` : what);
    const title = esc(b.name);
    const T = (i) => esc((i && i.title) || 'Untitled');

    // Chapters: each idea that hangs from the start opens one, and everything
    // below it belongs to it. Ideas outside the tree go to a last group.
    const chapters = (kids.r || []).map((id) => ({ id, ideas: [] }));
    const chOf = {};
    chapters.forEach((c, n) => { c.n = n + 1; chOf[c.id] = c; });
    const other = { id: null, n: 0, ideas: [] };
    const chapterOf = {};
    order.forEach((id) => {
      if (id === 'r') return;
      const path = pathOf(id, m);
      const c = path[0] === 'r' && path.length > 1 ? chOf[path[1]] : other;
      c.ideas.push(id); chapterOf[id] = c;
    });
    const pad = (n) => String(n).padStart(2, '0');
    const nPhotos = b.data.ideas.reduce((a, i) => a + (i.blocks || []).reduce((x, k) => x + (k.k === 'image' ? 1 : k.k === 'gallery' ? (k.items || []).filter((it) => it.file).length : 0), 0), 0);

    // The page is kept as a list of pieces and never joined into one huge
    // string, so a board with hundreds of photos does not run out of memory.
    const out = [];
    out.push(`<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${title}</title>\n<script>${PAGE_HEAD_JS}<\/script>\n<style>${PAGE_CSS}</style>\n</head>\n<body>`);
    out.push(`<canvas class="sky" aria-hidden="true"></canvas>
<div class="progress"><i></i></div>
<header class="bar"><button class="ic menu" aria-label="Contents">${ICONS.menu}</button><a class="brand" href="#top">${title}</a><span class="grow"></span><button class="ic theme" aria-label="Night mode" title="Night mode">${ICONS.moon}${ICONS.sun}</button></header>
<div class="hero" id="top"><div class="hero-in"><p class="eyebrow">Starboard</p><h1>${title}</h1><ul class="stats">${chapters.length ? `<li><b>${chapters.length}</b> chapter${chapters.length === 1 ? '' : 's'}</li>` : ''}<li><b>${order.length}</b> idea${order.length === 1 ? '' : 's'}</li>${nPhotos ? `<li><b>${nPhotos}</b> photo${nPhotos === 1 ? '' : 's'}</li>` : ''}</ul><p class="date">Exported from Pictor on ${esc(new Date().toLocaleDateString())}</p></div></div>
<div class="layout">`);
    // contents
    // A straight path stays one flat list; only side branches step in.
    const lane = {};
    const laneOf = (id) => {
      if (lane[id] != null) return lane[id];
      const p = m[id].parents[0];
      if (!p || !m[p] || p === 'r' || (chapterOf[p] !== chapterOf[id])) return (lane[id] = 0);
      return (lane[id] = Math.min(2, laneOf(p) + ((kids[p] || [])[0] === id ? 0 : 1)));
    };
    const tocList = (c) => c.ideas.map((id, n) => `<li class="d${laneOf(id) + 1}"><a href="#idea-${esc(id)}"><span class="k">${n + 1}</span>${T(m[id])}</a></li>`).join('');
    out.push('<aside class="toc" aria-label="Contents"><div class="toc-h">Contents</div>');
    out.push(`<a href="#idea-r">${T(m.r)}</a>`);
    [...chapters, ...(other.ideas.length ? [other] : [])].forEach((c) => {
      const label = c.id ? T(m[c.id]) : 'Other ideas';
      out.push(`<details${c.n === 1 ? ' open' : ''}><summary><span class="n">${c.id ? pad(c.n) : '·'}</span><span class="tt">${label}</span><span class="c">${c.ideas.length}</span></summary><ol>${tocList(c)}</ol></details>`);
    });
    out.push('</aside><div class="scrim"></div><main class="content">');

    let done = 0;
    for (let k = 0; k < order.length; k++) {
      const id = order[k];
      const i = m[id];
      const c = chapterOf[id];
      if (c && c.ideas[0] === id) {
        out.push(c.id
          ? `<div class="chap"><span class="num">${pad(c.n)}</span><div><p>Chapter ${c.n} of ${chapters.length} · ${c.ideas.length} idea${c.ideas.length === 1 ? '' : 's'}</p><h2>${T(m[c.id])}</h2></div></div>`
          : `<div class="chap"><span class="num">··</span><div><p>Outside the chapters · ${c.ideas.length} idea${c.ideas.length === 1 ? '' : 's'}</p><h2>Other ideas</h2></div></div>`);
      }
      const tag = TAGS[i.tag] || TAGS.none;
      out.push(`<section class="idea reveal${id === 'r' ? ' root' : ''}" id="idea-${esc(id)}"${i.tag && i.tag !== 'none' ? ` style="--tag:${tag[1]}"` : ''}>`);
      if (id === 'r') out.push('<div class="kick"><span>Start</span></div>');
      else if (c) out.push(`<div class="kick"><span>${c.id ? `Chapter ${c.n}` : 'Other ideas'}</span><span>${c.ideas.indexOf(id) + 1} / ${c.ideas.length}</span></div>`);
      out.push(`<h3 class="t">${T(i)}</h3>`);
      const pills = [];
      if (i.tag && i.tag !== 'none') pills.push(`<span class="pill"><i style="background:${tag[1]}"></i>${esc(tag[0])}</span>`);
      if (i.status && i.status !== 'idea') pills.push(`<span class="pill ${esc(i.status)}">${esc(STATUS[i.status] || '')}</span>`);
      if (pills.length) out.push(`<div class="pills">${pills.join('')}</div>`);
      // a short trail only when the idea sits deep inside a chapter
      const path = pathOf(id, m);
      if (path.length > 3) out.push(`<div class="crumb">${T(m[path[1]])} › ${path.length > 4 ? '… › ' : ''}${T(m[path[path.length - 2]])}</div>`);
      if (i.text && i.text.trim()) out.push(`<p class="body">${esc(i.text)}</p>`);

      for (const blk of (i.blocks || [])) {
        if (blk.k === 'gallery') {
          const gap = blk.gap == null ? GAL_GAP : blk.gap;
          out.push(`<div class="gal" style="gap:${gap}px">`);
          for (const it of (blk.items || [])) {
            if (it.br) out.push('<div class="br"></div>');
            if (it.t === 'text') {
              out.push(`<div class="it txt" style="width:${it.w ? Math.round(it.w) + 'px' : '100%'}"><h4>${esc(it.text || '')}</h4></div>`);
              continue;
            }
            const src = await photo(it.file);
            out.push(`<figure class="it" style="width:${Math.round(it.w || GAL_W)}px">${src ? `<img src="${src}" alt="${esc(it.name || '')}" loading="lazy">` : '<div class="miss">Image missing</div>'}${names ? `<figcaption class="cap">${esc(it.name || '')}</figcaption>` : ''}</figure>`);
          }
          out.push('</div>');
        } else if (blk.k === 'image') {
          const src = await photo(blk.file);
          if (src) out.push(`<div class="gal"><figure class="it" style="width:${GAL_W}px"><img src="${src}" alt="${esc(blk.name || '')}" loading="lazy"></figure></div>`);
        } else if (blk.k === 'list') {
          out.push((blk.items || []).map((it, n) => `<label class="ck${it.done ? ' on' : ''}"><input type="checkbox" data-k="${esc(id)}:${esc(blk.id)}:${n}"${it.done ? ' checked' : ''}><span>${esc(it.t || '')}</span></label>`).join(''));
        } else if (blk.k === 'link') {
          out.push(`<a class="lnk" href="${esc(blk.url || '')}" target="_blank" rel="noopener">${esc(blk.label || blk.url || '')}</a>`);
        } else if (blk.k === 'audio') {
          const src = await url(blk.file, 'audio');
          out.push(`<div class="media"><div class="lbl">${lbl(blk.voice ? 'Voice note' : 'Audio', blk.name || blk.file)}</div>${src ? `<audio controls preload="metadata" src="${src}"></audio>` : '<div class="miss">Audio missing</div>'}</div>`);
        } else if (blk.k === 'video') {
          const src = await url(blk.file, 'video');
          const poster = src ? await videoPoster(src) : null;
          if (src && withVideo) {
            out.push(`<div class="media"><div class="lbl">${lbl('Video', blk.name || blk.file)}</div><video controls preload="metadata"${poster ? ` poster="${poster}"` : ''} src="${src}"></video></div>`);
          } else {
            out.push(`<div class="media vidoff"><div class="lbl">${lbl('Video', blk.name || blk.file)}</div>${poster ? `<img src="${poster}" alt="Still frame of the video">` : '<div class="miss">No preview</div>'}<div class="note">The video itself was left out of this file. It is in the board.</div></div>`);
          }
        }
      }

      // Other connections: branches and side ideas that reading order does not
      // already reach with Previous / Next. Chapters are in the contents.
      const prev = order[k - 1], next = order[k + 1];
      if (id === 'r' && chapters.length) {
        out.push(`<div class="chgrid">${chapters.map((x) => `<a href="#idea-${esc(x.id)}"><span class="n">${pad(x.n)}</span><b>${T(m[x.id])}</b><small>${x.ideas.length} idea${x.ideas.length === 1 ? '' : 's'}</small></a>`).join('')}</div>`);
      }
      const conn = [];
      const parent = i.parents[0];
      if (parent && parent !== prev && parent !== 'r') conn.push(['↑', parent]);
      if (id !== 'r') (kids[id] || []).forEach((x) => { if (x !== next) conn.push(['↓', x]); });
      if (parent && parent !== 'r') (kids[parent] || []).forEach((x) => { if (x !== id && x !== next && x !== prev) conn.push(['→', x]); });
      if (conn.length) out.push(`<div class="links"><div class="h">Connected</div><div class="chips">${conn.map(([a, x]) => `<a class="chip" href="#idea-${esc(x)}">${a}&nbsp; ${T(m[x])}</a>`).join('')}</div></div>`);
      out.push(`<nav class="pn">${prev ? `<a class="prev" href="#idea-${esc(prev)}"><small>← Previous</small><b>${T(m[prev])}</b></a>` : ''}${next ? `<a class="next" href="#idea-${esc(next)}"><small>Next →</small><b>${T(m[next])}</b></a>` : ''}</nav>`);
      out.push('</section>');
      done++;
      if (done % 5 === 0) toast(`Building the web page… ${done} / ${order.length} ideas`, 600000);
    }
    out.push(`<p class="foot">${title} · made with Pictor</p></main></div>
<button class="totop" aria-label="Back to the top">↑</button>
<div class="lb" hidden><img alt=""><div class="cap"></div><button class="x" aria-label="Close">×</button><button class="p" aria-label="Previous photo">‹</button><button class="n" aria-label="Next photo">›</button></div>
<script>${PAGE_JS}<\/script>\n</body>\n</html>\n`);
    toast('Saving the web page…', 600000);
    let bytes;
    try {
      bytes = new Uint8Array(await new Blob(out.map((x) => x + '\n'), { type: 'text/html' }).arrayBuffer());
    } catch (err) {
      toast('The page is too large to build. Turn on "Make photos lighter" or leave the videos out.', 8000);
      return;
    }
    out.length = 0; photoCache.clear();
    const name = b.name.replace(/[\\/:*?"<>|]/g, '_');
    const r = await api.saveBytes({ defaultName: `${name}.html`, filters: [{ name: 'Web page', extensions: ['html'] }], data: bytes });
    if (r) toast(`Exported ${(bytes.length / 1048576).toFixed(1)} MB to ${r.split(/[\\/]/).pop()}`);
    else toast('Export cancelled', 2000);
  }

  async function exportMap(kind) {
    if (kind === 'planets') return exportPlanets();
    if (kind === 'page') return exportPage();
    PS.closePopovers(null);
    const b = board(); if (!b) { toast('Open a board first'); return; }
    const name = b.name.replace(/[\\/:*?"<>|]/g, '_');
    let r = null;
    if (kind === 'md') {
      r = await api.saveBytes({ defaultName: `${name}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }], data: new TextEncoder().encode(markdown(b)) });
    } else {
      const { svg, W, H } = mapSVG(b);
      if (kind === 'svg') r = await api.saveBytes({ defaultName: `${name}.svg`, filters: [{ name: 'SVG', extensions: ['svg'] }], data: new TextEncoder().encode(svg) });
      else {
        const scale = Math.min(2, 8000 / Math.max(W, H));
        const c = await svgToCanvas(svg, W, H, scale);
        if (kind === 'png') {
          const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
          r = await api.saveBytes({ defaultName: `${name}.png`, filters: [{ name: 'PNG', extensions: ['png'] }], data: new Uint8Array(await blob.arrayBuffer()) });
        } else {
          const id = c.getContext('2d').getImageData(0, 0, c.width, c.height);
          r = await api.savePDF({ defaultName: `${name}.pdf`, w: c.width, h: c.height, rgba: id.data });
        }
      }
    }
    if (r) toast('Exported ' + r.split(/[\\/]/).pop());
  }

  function bindExtras() {
    $('#sbLoadImg').addEventListener('click', () => addFromPicker('image'));
    $('#sbLoadVid').addEventListener('click', () => addFromPicker('video'));
    $('#sbRecord').addEventListener('click', toggleRecording);
    $('#sbRecStop').addEventListener('click', () => { if (rec) rec.mr.stop(); });
    $('#sbRecCancel').addEventListener('click', () => { if (rec) { rec.cancel = true; rec.mr.stop(); } });
    $('#sbExportPop').addEventListener('click', (e) => { const x = e.target.closest('[data-export]'); if (x) exportMap(x.dataset.export); });
    $('#sbTidyPop').addEventListener('click', (e) => { const x = e.target.closest('[data-layout]'); if (x) tidy(x.dataset.layout); });
    const onBlocks = (e) => {
      const t = e.target;
      const add = t.closest('[data-add]');
      if (add) {
        const k = add.dataset.add;
        if (k === 'image' || k === 'video' || k === 'audio') addFromPicker(k);
        else if (k === 'record') toggleRecording();
        else if (k === 'list') addChecklist();
        else if (k === 'link') addLink();
        return true;
      }
      const le = t.closest('[data-link-edit]'); if (le) { editLink(le.dataset.linkEdit); return true; }
      const km = t.closest('[data-kid-move]'); if (km) { const [id, d] = km.dataset.kidMove.split(':'); moveChild(id, +d); return true; }
      const up = t.closest('[data-blk-up]'); if (up) { moveBlock(up.dataset.blkUp, -1); return true; }
      const dn = t.closest('[data-blk-down]'); if (dn) { moveBlock(dn.dataset.blkDown, 1); return true; }
      const rm = t.closest('[data-blk-rm]'); if (rm) { removeBlock(rm.dataset.blkRm); return true; }
      const px = t.closest('[data-blk-pixel]'); if (px) { toPixel(px.dataset.blkPixel); return true; }
      const op = t.closest('[data-open]'); if (op) { api.openExternal(op.dataset.open); return true; }
      const la = t.closest('[data-li-add]'); if (la) { const id = la.dataset.liAdd; let k = 0; blockEdit(id, (blk) => { blk.items.push({ t: '', done: false }); k = blk.items.length - 1; }); const el = $(`[data-li-edit="${id}:${k}"]`); if (el) el.focus(); return true; }
      const lr = t.closest('[data-li-rm]'); if (lr) { const [id, k] = lr.dataset.liRm.split(':'); blockEdit(id, (blk) => { blk.items.splice(+k, 1); }); return true; }
      const ga = t.closest('[data-gal-add]'); if (ga) { addToGallery(ga.dataset.galAdd); return true; }
      const ge = t.closest('[data-gal-even]'); if (ge) { galEven(ge.dataset.galEven); return true; }
      const gt = t.closest('[data-gal-text]'); if (gt) { galAddText(gt.dataset.galText); return true; }
      const gb = t.closest('[data-gal-br]'); if (gb) { galBreak(gb.dataset.galBr); return true; }
      const gg = t.closest('[data-gal-gap]'); if (gg) { const [id, v] = gg.dataset.galGap.split(':'); galSetGap(id, +v); return true; }
      const gf = t.closest('[data-gal-full]'); if (gf) { galFull(gf.dataset.galFull); return true; }
      const gr = t.closest('[data-gal-rm]'); if (gr) { galRemove(gr.dataset.galRm); return true; }
      const pw = t.closest('[data-plwidth]'); if (pw) { settings.planetWide = settings.planetWide === false; PS.persist(); renderPlanet(); return true; }
      return false;
    };
    $('#sbPlanet').addEventListener('click', onBlocks);
    $('#sbPlanet').addEventListener('pointerdown', galPointerDown);
    // Typing in an image box writes straight to the board: redrawing here would lose the caret.
    $('#sbPlanet').addEventListener('input', (e) => {
      const el = e.target.closest('[data-gt]'); if (!el) return;
      const b = board(); const g = galItem(b, el.dataset.gt); if (!g) return;
      const key = 'gal' + el.dataset.gt;
      if (typingUndo !== key) { pushUndo(b); typingUndo = key; }
      g.it.text = el.value;
      markDirty(b);
      autoGrow(el, 30);
    });
    $('#sbInsp').addEventListener('click', (e) => { if (onBlocks(e)) e.stopImmediatePropagation(); }, true);
    $('#sbPlanet').addEventListener('change', (e) => {
      const tg = e.target.closest('[data-li-toggle]');
      if (tg) { const [id, k] = tg.dataset.liToggle.split(':'); blockEdit(id, (blk) => { blk.items[+k].done = tg.checked; }); }
    });
    let liUndo = null;
    $('#sbPlanet').addEventListener('input', (e) => {
      const ed = e.target.closest('[data-li-edit]'); if (!ed) return;
      const [id, k] = ed.dataset.liEdit.split(':');
      const b = board(); const i = blockOwner(b, id); if (!i) return;
      if (liUndo !== ed.dataset.liEdit) { pushUndo(b); liUndo = ed.dataset.liEdit; }
      i.blocks.find((x) => x.id === id).items[+k].t = ed.value;
      markDirty(b);
    });
    $('#sbPlanet').addEventListener('keydown', (e) => {
      const ed = e.target.closest('[data-li-edit]');
      if (ed && e.key === 'Enter') { e.preventDefault(); liUndo = null; const id = ed.dataset.liEdit.split(':')[0]; let k = 0; blockEdit(id, (blk) => { blk.items.splice(+ed.dataset.liEdit.split(':')[1] + 1, 0, { t: '', done: false }); k = +ed.dataset.liEdit.split(':')[1] + 1; }); const el = $(`[data-li-edit="${id}:${k}"]`); if (el) el.focus(); }
    });
    $('#sbInsp').addEventListener('click', (e) => { if (e.target.closest('#sbiNewLoose')) addLoose(); });
  }

  // ================= shared-folder sync (hidden option, Ctrl+Alt+Shift+S) =================
  // A board saved in a shared folder can be opened from both PCs. With auto-sync on,
  // Pictor notices when the file was saved from the other PC, reloads it, protects you
  // from overwriting newer work, and leaves a small lock note while the board is open.
  const LOCK_FRESH_MS = 2 * 60 * 1000;
  let syncTicks = 0;
  const syncOn = () => settings && settings.autoSync === true;
  function renderSyncDot() {
    const dot = $('#syncDot');
    const b = board();
    const show = syncOn() && PS.app && PS.app.module === 'star' && b && b.filePath;
    dot.classList.toggle('hidden', !show);
    if (!show) return;
    const stt = b.syncState || 'ok';
    dot.className = 'sync-dot no-drag ' + stt;
    dot.title = stt === 'ok' ? 'Shared board up to date · click to check now'
      : stt === 'changed' ? 'Saved on another PC while you have unsaved changes here · click to decide'
        : 'The shared folder is not reachable (is the other PC on?) · click to retry';
  }
  async function reloadBoard(b, why) {
    const r = await api.openProject({ kind: 'star', filePath: b.filePath });
    if (!r || r.error) { b.syncState = 'offline'; renderSyncDot(); return false; }
    let d = null;
    try { d = JSON.parse(r.json); } catch { d = null; }
    if (!d || !Array.isArray(d.ideas)) return false;
    Object.assign(b.data, { theme: THEMES[d.theme] ? d.theme : 'galaxy', nid: d.nid || 1, ideas: d.ideas, strings: d.strings || [], trash: d.trash || [] });
    b.media = { id: r.mediaId, base: r.mediaBase };
    b.diskMtime = r.mtimeMs;
    b.dirty = false; b.undo = []; b.redo = []; b.syncState = 'ok';
    if (!byId(b)[b.sel]) b.sel = 'r';
    if (board() === b) renderAll(); else renderBoards();
    renderSyncDot();
    if (why) toast(why);
    return true;
  }
  async function resolveConflict(b) {
    const v = await modal({
      title: `“${b.name}” was saved on another PC`,
      html: '<div class="small" style="line-height:1.5">The shared file is newer than the one you opened, and you also have unsaved changes here. Choose which version to keep.</div>',
      buttons: [{ label: 'Decide later', value: null }, { label: 'Save mine as a copy', value: 'copy' }, { label: 'Keep mine (overwrite)', value: 'mine' }, { label: 'Load theirs', value: 'theirs', primary: true }],
    });
    if (v === 'theirs') return reloadBoard(b, 'Loaded the version saved on the other PC');
    if (v === 'mine') { b.diskMtime = null; return saveBoard(b, { force: true }); }
    if (v === 'copy') {
      const keep = b.filePath; b.filePath = null;
      const ok = await saveBoard(b, { force: true });
      if (!ok) b.filePath = keep;
      return ok;
    }
    return false;
  }
  async function syncTick() {
    if (!syncOn()) return;
    syncTicks++;
    for (const b of st.boards) {
      if (!b.filePath) continue;
      const s = await api.syncStat(b.filePath);
      if (!s.ok) { b.syncState = 'offline'; continue; }
      if (syncTicks % 8 === 0) api.syncLock({ filePath: b.filePath, on: true });
      if (b.diskMtime && s.mtimeMs > b.diskMtime + 1) {
        if (!b.dirty) await reloadBoard(b, `“${b.name}” was updated from another PC`);
        else if (b.syncState !== 'changed') { b.syncState = 'changed'; toast(`“${b.name}” was saved on another PC. Click the yellow circle to decide.`, 6000); }
      } else if (b.syncState === 'offline') b.syncState = 'ok';
    }
    renderSyncDot();
  }
  async function checkNow() {
    const b = board(); if (!b || !b.filePath) return;
    if (b.syncState === 'changed') { await resolveConflict(b); return; }
    await syncTick();
    if (b.syncState === 'ok') toast('The shared board is up to date');
    if (b.syncState === 'offline') toast('The shared folder is not reachable. Is the other PC on?');
  }
  // Before saving over a shared file, make sure nobody saved it in the meantime.
  async function sharedSaveCheck(b) {
    if (!syncOn() || !b.filePath || !b.diskMtime) return true;
    const s = await api.syncStat(b.filePath);
    if (!s.ok) { b.syncState = 'offline'; renderSyncDot(); toast('The shared folder is not reachable, so the board was not saved there. Use Save board to choose another place.', 7000); return false; }
    if (s.mtimeMs > b.diskMtime + 1) { b.syncState = 'changed'; renderSyncDot(); return 'conflict'; }
    return true;
  }
  async function lockCheckOnOpen(fp) {
    if (!syncOn()) return true;
    const l = await api.syncReadLock(fp);
    if (l && !l.mine && Date.now() - l.at < LOCK_FRESH_MS) {
      const v = await modal({
        title: 'This board is open on another PC',
        html: `<div class="small" style="line-height:1.5">“${esc(baseName(fp))}” is open on <b>${esc(l.pc)}</b>. If you edit it here too, one of the two versions will have to win when you save.</div>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Open anyway', value: true, primary: true }],
      });
      return !!v;
    }
    return true;
  }
  async function releaseLocks() {
    await Promise.all(st.boards.filter((b) => b.filePath).map((b) => api.syncLock({ filePath: b.filePath, on: false })));
  }
  async function syncSettingChanged() {
    for (const b of st.boards) if (b.filePath) await api.syncLock({ filePath: b.filePath, on: syncOn() });
    renderSyncDot();
  }

  function init(s) {
    settings = s;
    settings.recentBoards = settings.recentBoards || [];
    buildRingStyles();
    buildStars();
    bind();
    bindExtras();
    $('#syncDot').addEventListener('click', checkNow);
    setInterval(syncTick, 4000);
    renderAll();
  }
  function activate() { renderAll(); if (board() && st.level === 'solar') applyCam(false); }

  PS.star = {
    init, activate, onKey, onPaste, openBoard, saveBoard, renderTitle, onDropFiles, receiveImage, newBoard,
    releaseLocks, syncSettingChanged, renderSyncDot,
    openPaths: () => st.boards.filter((b) => b.filePath).map((b) => b.filePath),
    activePath: () => (board() && board().filePath) || null,
    selectPath: (fp) => { const i = st.boards.findIndex((b) => b.filePath === fp); if (i >= 0) { st.active = i; renderAll(); } },
    dirtyBoards: () => st.boards.filter((b) => b.dirty && (b.filePath || hasContent(b))),
    _st: st,
  };
})();
