// Turning images into pixel art: downscale, find a palette, map pixels to it.
(function () {
  const PS = window.PS;

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('This image could not be read.'));
      img.src = src;
    });
  }

  // Keep a copy of the original no larger than `max` px on its long side,
  // so project files stay small.
  function shrinkToDataURL(img, max) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const k = Math.min(1, max / Math.max(iw, ih));
    const w = Math.max(1, Math.round(iw * k)), h = Math.max(1, Math.round(ih * k));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    return { dataURL: c.toDataURL('image/png'), iw: w, ih: h };
  }

  // Area-average downscale to w×h. Returns ImageData.
  function downscale(img, w, h) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const k = Math.max(1, Math.min(6, Math.floor(Math.min(iw / w, ih / h))));
    const c = document.createElement('canvas');
    c.width = w * k; c.height = h * k;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w * k, h * k);
    const src = ctx.getImageData(0, 0, w * k, h * k).data;
    const out = new ImageData(w, h);
    const W = w * k;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0, g = 0, b = 0, a = 0;
        for (let yy = 0; yy < k; yy++) {
          for (let xx = 0; xx < k; xx++) {
            const i = ((y * k + yy) * W + (x * k + xx)) * 4;
            const al = src[i + 3];
            r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al;
          }
        }
        const o = (y * w + x) * 4;
        if (a > 0) { out.data[o] = r / a; out.data[o + 1] = g / a; out.data[o + 2] = b / a; }
        out.data[o + 3] = a / (k * k);
      }
    }
    return out;
  }

  // Weighted k-means (k-means++ start) in Lab space. Returns hex colors sorted by use.
  function quantize(imageData, k) {
    const d = imageData.data;
    const counts = new Map();
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    if (!counts.size) return [];
    let pts = [...counts.entries()].map(([key, n]) => {
      const rgb = [(key >> 16) & 255, (key >> 8) & 255, key & 255];
      return { rgb, lab: PS.rgbToLab(...rgb), n };
    });
    if (pts.length <= k) {
      return pts.sort((a, b) => b.n - a.n).map((p) => PS.rgbToHex(...p.rgb));
    }
    if (pts.length > 20000) {
      pts.sort((a, b) => b.n - a.n);
      pts = pts.slice(0, 20000);
    }
    // k-means++ init (deterministic seed)
    let seed = 1234567;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const cents = [];
    let best = pts[0];
    pts.forEach((p) => { if (p.n > best.n) best = p; });
    cents.push({ lab: best.lab.slice(), rgb: best.rgb.slice() });
    const dist = pts.map((p) => PS.labDist(p.lab, best.lab));
    while (cents.length < k) {
      let total = 0;
      pts.forEach((p, i) => { total += dist[i] * p.n; });
      if (total <= 0) break;
      let t = rnd() * total, idx = 0;
      for (let i = 0; i < pts.length; i++) { t -= dist[i] * pts[i].n; if (t <= 0) { idx = i; break; } }
      const c = pts[idx];
      cents.push({ lab: c.lab.slice(), rgb: c.rgb.slice() });
      pts.forEach((p, i) => { dist[i] = Math.min(dist[i], PS.labDist(p.lab, c.lab)); });
    }
    const assign = new Int32Array(pts.length);
    for (let it = 0; it < 16; it++) {
      let changed = 0;
      pts.forEach((p, i) => {
        let bi = 0, bd = Infinity;
        for (let c = 0; c < cents.length; c++) {
          const dd = PS.labDist(p.lab, cents[c].lab);
          if (dd < bd) { bd = dd; bi = c; }
        }
        if (assign[i] !== bi) { assign[i] = bi; changed++; }
      });
      const acc = cents.map(() => [0, 0, 0, 0]);
      pts.forEach((p, i) => {
        const a = acc[assign[i]];
        a[0] += p.rgb[0] * p.n; a[1] += p.rgb[1] * p.n; a[2] += p.rgb[2] * p.n; a[3] += p.n;
      });
      cents.forEach((c, i) => {
        const a = acc[i];
        if (a[3]) { c.rgb = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; c.lab = PS.rgbToLab(...c.rgb); }
      });
      if (!changed && it > 0) break;
    }
    const use = cents.map(() => 0);
    pts.forEach((p, i) => { use[assign[i]] += p.n; });
    const hexes = [];
    cents.map((c, i) => ({ hex: PS.rgbToHex(...c.rgb), n: use[i] }))
      .filter((c) => c.n > 0)
      .sort((a, b) => b.n - a.n)
      .forEach((c) => { if (!hexes.includes(c.hex)) hexes.push(c.hex); });
    return hexes;
  }

  // Map every pixel to its nearest palette color (transparent stays null).
  function mapToPalette(imageData, palette) {
    const d = imageData.data;
    const labs = palette.map((h) => PS.hexToLab(h));
    const cache = new Map();
    const out = new Array(imageData.width * imageData.height);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      if (d[i + 3] < 128 || !palette.length) { out[p] = null; continue; }
      const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      let hex = cache.get(key);
      if (!hex) {
        const lab = PS.rgbToLab(d[i], d[i + 1], d[i + 2]);
        let bi = 0, bd = Infinity;
        for (let c = 0; c < labs.length; c++) {
          const dd = PS.labDist(lab, labs[c]);
          if (dd < bd) { bd = dd; bi = c; }
        }
        hex = palette[bi];
        cache.set(key, hex);
      }
      out[p] = hex;
    }
    return out;
  }


  // Replace anti-aliasing leftovers: rare colors that sit "between" two
  // neighboring main colors are snapped to the closer of the two.
  function cleanEdges(px, w, h) {
    const counts = new Map();
    px.forEach((c) => { if (c) counts.set(c, (counts.get(c) || 0) + 1); });
    const rare = new Set([...counts].filter(([, n]) => n / px.length < 0.03).map((e) => e[0]));
    if (!rare.size || rare.size === counts.size) return px;
    const rgb = {};
    const R = (c) => rgb[c] || (rgb[c] = PS.hexToRgb(c));
    const out = px.slice();
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (let i = 0; i < px.length; i++) {
      const c = px[i];
      if (!c || !rare.has(c)) continue;
      const x = i % w, y = (i / w) | 0;
      const nb = [];
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = px[ny * w + nx];
        if (v && v !== c && !rare.has(v) && !nb.includes(v)) nb.push(v);
      }
      if (nb.length < 2) continue;
      const P = R(c);
      let best = null, bestRes = 20;
      for (let a = 0; a < nb.length; a++) {
        for (let b = a + 1; b < nb.length; b++) {
          const A = R(nb[a]), B = R(nb[b]);
          const AB = [A[0] - B[0], A[1] - B[1], A[2] - B[2]];
          const len2 = AB[0] ** 2 + AB[1] ** 2 + AB[2] ** 2;
          if (!len2) continue;
          let t = ((P[0] - B[0]) * AB[0] + (P[1] - B[1]) * AB[1] + (P[2] - B[2]) * AB[2]) / len2;
          if (t < -0.05 || t > 1.05) continue;
          t = Math.max(0, Math.min(1, t));
          const res = Math.hypot(P[0] - (B[0] + t * AB[0]), P[1] - (B[1] + t * AB[1]), P[2] - (B[2] + t * AB[2]));
          if (res < bestRes) { bestRes = res; best = t >= 0.5 ? nb[a] : nb[b]; }
        }
      }
      if (best) out[i] = best;
    }
    return out;
  }

  // Render pixels to ImageData at a given scale.
  function pixelsToImageData(px, w, h, scale) {
    const W = w * scale, H = h * scale;
    const out = new ImageData(W, H);
    const rgbCache = {};
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = px[y * w + x];
        if (!c) continue;
        const rgb = rgbCache[c] || (rgbCache[c] = PS.hexToRgb(c));
        for (let yy = 0; yy < scale; yy++) {
          let o = ((y * scale + yy) * W + x * scale) * 4;
          for (let xx = 0; xx < scale; xx++, o += 4) {
            out.data[o] = rgb[0]; out.data[o + 1] = rgb[1]; out.data[o + 2] = rgb[2]; out.data[o + 3] = 255;
          }
        }
      }
    }
    return out;
  }

  // ---------- tone: grayscale and black & white ----------
  // A tone is null, { mode: 'gray' } (shades of gray) or { mode: 'bw', cut }
  // (only pure black and pure white, split at brightness `cut`).
  const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

  function toneRGB(r, g, b, tone) {
    const y = luma(r, g, b);
    if (tone.mode === 'bw') return y >= (tone.cut ?? 128) ? [255, 255, 255] : [0, 0, 0];
    const v = Math.round(y);
    return [v, v, v];
  }

  // Changes the ImageData in place.
  function applyTone(imageData, tone) {
    if (!tone) return imageData;
    const d = imageData.data;
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const c = toneRGB(d[i], d[i + 1], d[i + 2], tone);
      d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
    }
    return imageData;
  }

  function toneHex(hex, tone) {
    if (!hex || !tone) return hex;
    return PS.rgbToHex(...toneRGB(...PS.hexToRgb(hex), tone));
  }

  // Otsu's threshold: the brightness that best splits the picture into a dark
  // and a light group, so black & white keeps the shapes of each image.
  function otsuCut(imageData) {
    const hist = new Float64Array(256), d = imageData.data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      hist[Math.round(luma(d[i], d[i + 1], d[i + 2]))]++; n++;
    }
    if (!n) return 128;
    let sumAll = 0;
    for (let y = 0; y < 256; y++) sumAll += y * hist[y];
    let wB = 0, sumB = 0, best = -1, cut = 128;
    for (let y = 0; y < 256; y++) {
      wB += hist[y];
      if (!wB) continue;
      const wF = n - wB;
      if (!wF) break;
      sumB += y * hist[y];
      const mB = sumB / wB, mF = (sumAll - sumB) / wF;
      const between = wB * wF * (mB - mF) ** 2;
      if (between > best) { best = between; cut = y + 1; }
    }
    return cut;
  }

  Object.assign(PS, {
    loadImage, shrinkToDataURL, downscale, quantize, mapToPalette, cleanEdges, pixelsToImageData,
    applyTone, toneHex, otsuCut,
  });
})();
