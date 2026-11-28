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

  const st = { boards: [], active: -1, level: 'solar', exists: {} };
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
      id: uid++, name, filePath: null, dirty: true, undo: [], redo: [], sel: 'r', cam: null, saveTimer: null,
      data: {
        app: 'Starboard', version: 1, theme: 'galaxy', nid: 1, strings: [], trash: [],
        ideas: [{ id: 'r', title: name, text: '', tag: 'none', status: 'idea', parents: [], x: 0, y: 0, collapsed: false }],
      },
    };
  }
  function newIdea(b, o) {
    const id = 'i' + b.data.nid++;
    const idea = Object.assign({ id, title: 'New idea', text: '', tag: 'none', status: 'idea', parents: [], x: null, y: null, collapsed: false }, o);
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
    $('#sbThemePop').innerHTML = Object.keys(THEMES).map((k) => `<button class="theme-opt${theme() === k ? ' on' : ''}" data-theme="${k}"><span class="sw ${k}"></span><span><b>${THEMES[k][0]}</b><small>${THEMES[k][1]}</small></span></button>`).join('');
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
    $('#sbTop').classList.toggle('hidden', !b || li < 2);
    $('#sbMini').classList.toggle('hidden', !b || st.level !== 'solar');
    renderTitle(); renderBoards(); renderMenu(); renderZoom();
    if (st.level === 'universe') renderUniverse();
    if (!b) return;
    if (st.level === 'galaxy') renderGalaxy();
    if (st.level === 'solar') renderSolar();
    if (st.level === 'planet') renderPlanet();
    renderCrumbs();
    if (li >= 2) renderInspector();
  }

  function renderZoom() {
    const li = levelIdx();
    $('#sbZoom').innerHTML = `<button class="z" data-zoom="-1" aria-label="Zoom out">−</button>` + LEVELS.map(([id, l], i) => `<button data-level="${id}" class="${i === li ? 'on' : ''}">${l}</button>`).join('') + `<button class="z" data-zoom="1" aria-label="Zoom in">+</button>`;
  }
  function renderCrumbs() {
    const b = board(); const m = byId(b);
    const path = pathOf(b.sel, m);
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
      const meta = STATUS[i.status] + (kc ? ` · ${kc} ${kc > 1 ? 'children' : 'child'}` : '') + (i.parents.length > 1 ? ' · 2 parents' : '') + (i.collapsed ? ' · folded' : '');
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
    const b = board(); const m = byId(b); const i = m[b.sel] || m.r; const kids = kidsOf(b);
    const path = pathOf(i.id, m).map((id) => esc(m[id].title || 'Untitled idea')).join('  ›  ');
    const nav = [
      ...i.parents.filter((p) => m[p]).map((p) => `<button class="pl-go" data-go="${p}">↑ ${esc(m[p].title || 'Untitled idea')}</button>`),
      ...(kids[i.id] || []).map((c) => `<button class="pl-go" data-go="${c}" style="border-color:var(--sb-accent)">↓ ${esc(m[c].title || 'Untitled idea')}</button>`),
    ].join('');
    $('#sbPlanet').innerHTML = `<article class="sb-planet">
      <div class="pl-path">${path}</div>
      <input class="pl-title" id="plTitle" value="${esc(i.title)}" placeholder="Idea title" aria-label="Idea title">
      <div class="row gap6 wrap"><span class="pl-chip" style="border-color:${TAGS[i.tag][1]}"><span class="dot14" style="background:${TAGS[i.tag][1]}"></span>${TAGS[i.tag][0]}</span><span class="pl-chip">${STATUS[i.status]}</span></div>
      <textarea class="pl-text" id="plText" placeholder="Write about this idea…" aria-label="Idea text">${esc(i.text)}</textarea>
      <div class="pl-soon">Images, videos, voice notes and checklists inside ideas arrive in the next build.</div>
      <div class="pl-nav"><span style="font-size:12px;opacity:.7;margin-right:4px">Go to</span>${nav || '<span style="font-size:12px;opacity:.6">No connected ideas yet</span>'}<span style="flex:1"></span><button class="pl-go" data-back="1">← Back to the map</button></div>
    </article>`;
    autoGrow($('#plText'));
  }
  function autoGrow(t) { t.style.height = 'auto'; t.style.height = Math.max(180, t.scrollHeight + 4) + 'px'; }

  // ---------- inspector ----------
  function renderInspector() {
    const b = board(); const m = byId(b); const i = m[b.sel] || m.r; const kids = kidsOf(b);
    const desc = anyDesc(b, i.id);
    const options = b.data.ideas.filter((o) => o.id !== i.id && !desc.has(o.id) && !i.parents.includes(o.id)).map((o) => `<option value="${o.id}">${esc(o.title || 'Untitled idea')}</option>`).join('');
    const strOpts = b.data.ideas.filter((o) => o.id !== i.id).map((o) => `<option value="${o.id}">${esc(o.title || 'Untitled idea')}</option>`).join('');
    const strings = b.data.strings.filter((s) => s.a === i.id || s.b === i.id);
    const loose = isLoose(i);
    $('#sbInsp').innerHTML = `
      <div class="h"><span>Idea</span>${i.id === 'r' ? '<span style="font-size:11px;opacity:.6;font-weight:400">Start of the board</span>' : ''}</div>
      <label class="lbl" for="sbiTitle">Title</label>
      <input class="fld" id="sbiTitle" value="${esc(i.title)}" placeholder="Every idea needs a title">
      <label class="lbl" for="sbiText">Text</label>
      <textarea class="fld" id="sbiText" placeholder="Write about this idea…">${esc(i.text)}</textarea>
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

  function newBoard() {
    PS.closePopovers(null);
    const n = st.boards.length + 1;
    const b = makeBoard(n === 1 ? 'My first board' : `Board ${n}`);
    st.boards.push(b);
    st.active = st.boards.length - 1;
    st.level = 'solar';
    renderAll();
    centerOn('r', false);
    focusTitle();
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
    const b = board(); const path = pathOf(b.sel, byId(b));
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
    return { app: 'Starboard', version: 1, theme: d.theme, nid: d.nid, ideas: d.ideas, strings: d.strings, trash: d.trash, sel: b.sel, view: b.cam };
  }
  async function saveBoard(b, { silent = false } = {}) {
    if (!b) { toast('There is no board to save yet'); return false; }
    clearTimeout(b.saveTimer);
    const r = await api.saveProject({ kind: 'star', filePath: b.filePath, defaultName: b.name + '.starboard', json: JSON.stringify(serialize(b)) });
    if (!r) return false;
    b.filePath = r.filePath; b.name = baseName(r.filePath); b.dirty = false;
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
    const existing = st.boards.findIndex((b) => b.filePath === r.filePath);
    if (existing >= 0) { st.active = existing; if (st.level === 'universe') st.level = 'galaxy'; renderAll(); return; }
    let d = null;
    try { d = JSON.parse(r.json); } catch { d = null; }
    if (!d || d.app !== 'Starboard' || !Array.isArray(d.ideas)) { toast('This file is not a Starboard board'); return; }
    const b = makeBoard(baseName(r.filePath));
    b.filePath = r.filePath; b.dirty = false; b.cam = d.view || null; b.sel = d.sel || 'r';
    Object.assign(b.data, { theme: THEMES[d.theme] ? d.theme : 'galaxy', nid: d.nid || 1, ideas: d.ideas, strings: d.strings || [], trash: d.trash || [] });
    if (!b.data.ideas.some((i) => i.id === 'r')) b.data.ideas.unshift({ id: 'r', title: b.name, text: '', tag: 'none', status: 'idea', parents: [], x: 0, y: 0, collapsed: false });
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
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, tx: cam().tx, ty: cam().ty };
    solar.classList.add('panning');
  });
  solar.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const b = board(); const c = cam();
    if (drag.kind === 'pan') {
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
    if (d.kind === 'pan') { drawMini(); return; }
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
    if (st.level === 'planet') {
      if (e.ctrlKey && e.deltaY > 0) { e.preventDefault(); setLevel('solar', { center: b.sel }); }
      return;
    }
    e.preventDefault();
    const now = Date.now();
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
    mirror.forEach((sel) => { const el = $(sel); if (el && el !== document.activeElement) el.value = value; });
    if (field === 'title') {
      if (i.id === 'r' && !b.filePath) { b.name = value || 'Untitled board'; renderTitle(); renderBoards(); }
      const el = $(`.sb-card[data-id="${i.id}"] .sb-ttl`); if (el) el.textContent = value || 'Untitled idea';
      renderCrumbs();
    }
  }
  function bind() {
    $('#sbNew').addEventListener('click', newBoard);
    $('#sbNewSide').addEventListener('click', newBoard);
    $('#sbEmptyNew').addEventListener('click', newBoard);
    $('#sbImport').addEventListener('click', () => openBoard());
    $('#sbEmptyImport').addEventListener('click', () => openBoard());
    $('#sbSave').addEventListener('click', () => saveBoard(board()));
    $('#sbAddIdea').addEventListener('click', () => { if (!board()) newBoard(); else addLoose(); });
    $('#sbTidy').addEventListener('click', () => { if (!board()) return; edit((b) => autoLayout(b, true)); setTimeout(() => centerOn('r'), 30); });
    $('#sbThemePop').addEventListener('popopen', renderThemePop);
    $('#sbThemePop').addEventListener('click', (e) => { const t = e.target.closest('[data-theme]'); if (t && board()) { edit((b) => { b.data.theme = t.dataset.theme; }); renderThemePop(); } });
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
      if (e.target.id === 'sbiText') liveEdit('text', e.target.value);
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
    if (typing) { if (e.key === 'Escape') e.target.blur(); return; }
    if (ctrl && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (ctrl && k === 'n') { e.preventDefault(); newBoard(); return; }
    const b = board(); if (!b) return;
    if (e.key === 'Escape') { hideConnect(); if (st.level === 'planet') setLevel('solar', { center: b.sel }); return; }
    if (e.key === 'Delete') { trashIdea(b.sel); return; }
    if (e.key === 'F2') { e.preventDefault(); focusTitle(); }
  }
  function onPaste(e) {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const items = Array.from(e.clipboardData ? e.clipboardData.items : []);
    if (items.some((i) => i.type.startsWith('image/'))) { e.preventDefault(); toast('Images inside ideas arrive in the next build'); return; }
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text || !text.trim()) return;
    e.preventDefault();
    if (!board()) newBoard();
    const b = board(); const sel = byId(b)[b.sel];
    if (sel && st.level !== 'universe' && st.level !== 'galaxy' && sel.id !== 'r') {
      edit((bb) => { const i = byId(bb)[bb.sel]; i.text = (i.text ? i.text + '\n' : '') + text.trim(); });
      toast(`Pasted into “${sel.title}”`);
    } else {
      const lines = text.trim().split(/\r?\n/);
      addLoose(lines[0].slice(0, 80), lines.slice(1).join('\n'));
      toast('New unattached idea from the clipboard');
    }
  }

  function init(s) {
    settings = s;
    settings.recentBoards = settings.recentBoards || [];
    buildRingStyles();
    buildStars();
    bind();
    renderAll();
  }
  function activate() { renderAll(); if (board() && st.level === 'solar') applyCam(false); }

  PS.star = {
    init, activate, onKey, onPaste, openBoard, saveBoard, renderTitle,
    dirtyBoards: () => st.boards.filter((b) => b.dirty && (b.filePath || b.data.ideas.length > 1 || b.data.ideas[0].text)),
    _st: st,
  };
})();
