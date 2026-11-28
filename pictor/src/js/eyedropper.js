// Fullscreen picker shown over a screenshot. Only the center pixel of the loupe is picked.
(async function () {
  const api = window.api;
  const shotC = document.getElementById('shot');
  const over = document.getElementById('over');
  const sctx = shotC.getContext('2d');
  const octx = over.getContext('2d');

  const data = await api.getShot();
  if (!data) { api.sendEyedropperResult(null); return; }
  const { w, h } = data;
  const src = data.data;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h * 4; i += 4) { // BGRA -> RGBA
    rgba[i] = src[i + 2]; rgba[i + 1] = src[i + 1]; rgba[i + 2] = src[i]; rgba[i + 3] = 255;
  }
  shotC.width = over.width = w;
  shotC.height = over.height = h;
  sctx.putImageData(new ImageData(rgba, w, h), 0, 0);

  const scale = w / window.innerWidth; // screenshot pixels per CSS pixel
  let px = Math.floor(w / 2), py = Math.floor(h / 2);
  let n = 11; // cells across the loupe (odd)

  const hexAt = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const i = (y * w + x) * 4;
    return '#' + [rgba[i], rgba[i + 1], rgba[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  };

  function draw() {
    octx.clearRect(0, 0, w, h);
    const D = Math.round(154 * scale);
    const cs = Math.max(2, Math.floor(D / n));
    const size = cs * n;
    const half = Math.floor(n / 2);
    const left = px - Math.floor(size / 2), top = py - Math.floor(size / 2);
    octx.save();
    octx.beginPath();
    octx.arc(left + size / 2, top + size / 2, size / 2, 0, Math.PI * 2);
    octx.clip();
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        octx.fillStyle = hexAt(px + dx, py + dy) || '#111';
        octx.fillRect(left + (dx + half) * cs, top + (dy + half) * cs, cs, cs);
      }
    }
    octx.strokeStyle = 'rgba(0,0,0,.18)';
    octx.lineWidth = 1;
    octx.beginPath();
    for (let i = 1; i < n; i++) {
      octx.moveTo(left + i * cs + 0.5, top); octx.lineTo(left + i * cs + 0.5, top + size);
      octx.moveTo(left, top + i * cs + 0.5); octx.lineTo(left + size, top + i * cs + 0.5);
    }
    octx.stroke();
    octx.restore();
    octx.lineWidth = 3 * scale; octx.strokeStyle = '#fff';
    octx.beginPath(); octx.arc(left + size / 2, top + size / 2, size / 2, 0, Math.PI * 2); octx.stroke();
    octx.lineWidth = 1 * scale; octx.strokeStyle = '#000';
    octx.beginPath(); octx.arc(left + size / 2, top + size / 2, size / 2 + 2 * scale, 0, Math.PI * 2); octx.stroke();
    const cx = left + half * cs, cy = top + half * cs;
    octx.lineWidth = 3 * scale; octx.strokeStyle = '#000'; octx.strokeRect(cx, cy, cs, cs);
    octx.lineWidth = 1.5 * scale; octx.strokeStyle = '#fff'; octx.strokeRect(cx, cy, cs, cs);
    const hex = hexAt(px, py) || '';
    octx.font = `${Math.round(13 * scale)}px Consolas, monospace`;
    const tw = octx.measureText(hex).width;
    const bx = left + size / 2 - tw / 2 - 8 * scale, by = top + size + 10 * scale;
    octx.fillStyle = 'rgba(12,12,18,.92)';
    octx.fillRect(bx, by, tw + 16 * scale, 24 * scale);
    octx.fillStyle = '#fff';
    octx.fillText(hex, bx + 8 * scale, by + 17 * scale);
  }

  function pick() {
    const half = 5, patch = [];
    for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) patch.push(hexAt(px + dx, py + dy));
    api.sendEyedropperResult({ hex: hexAt(px, py), patch });
  }

  window.addEventListener('mousemove', (e) => {
    px = Math.max(0, Math.min(w - 1, Math.floor(e.clientX * scale)));
    py = Math.max(0, Math.min(h - 1, Math.floor(e.clientY * scale)));
    draw();
  });
  window.addEventListener('wheel', (e) => {
    n = Math.max(5, Math.min(31, n + (e.deltaY < 0 ? -2 : 2)));
    draw();
  });
  window.addEventListener('mousedown', (e) => { if (e.button === 0) pick(); });
  window.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'Escape') { api.sendEyedropperResult(null); return; }
    if (k === 'Enter') { pick(); return; }
    const d = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k];
    if (d) {
      e.preventDefault();
      px = Math.max(0, Math.min(w - 1, px + d[0]));
      py = Math.max(0, Math.min(h - 1, py + d[1]));
      draw();
    }
  });
  window.focus();
  draw();
})();
