// Image encoders the browser does not provide: BMP, TIFF, ICO, GIF and SVG.
(function () {
  const PS = window.PS;

  function encodeBMP(img) {
    const { width: w, height: h, data } = img;
    const headerSize = 14 + 108;
    const size = headerSize + w * h * 4;
    const buf = new ArrayBuffer(size);
    const v = new DataView(buf);
    v.setUint8(0, 0x42); v.setUint8(1, 0x4d);
    v.setUint32(2, size, true);
    v.setUint32(10, headerSize, true);
    v.setUint32(14, 108, true);
    v.setInt32(18, w, true);
    v.setInt32(22, -h, true); // top-down
    v.setUint16(26, 1, true);
    v.setUint16(28, 32, true);
    v.setUint32(30, 3, true); // BI_BITFIELDS
    v.setUint32(34, w * h * 4, true);
    v.setUint32(38, 2835, true);
    v.setUint32(42, 2835, true);
    v.setUint32(54, 0x00ff0000, true);
    v.setUint32(58, 0x0000ff00, true);
    v.setUint32(62, 0x000000ff, true);
    v.setUint32(66, 0xff000000, true);
    v.setUint32(70, 0x73524742, true); // 'sRGB'
    const out = new Uint8Array(buf);
    for (let i = 0, o = headerSize; i < data.length; i += 4, o += 4) {
      out[o] = data[i + 2]; out[o + 1] = data[i + 1]; out[o + 2] = data[i]; out[o + 3] = data[i + 3];
    }
    return out;
  }

  function encodeTIFF(img) {
    const { width: w, height: h, data } = img;
    const tags = [
      [256, 3, 1, w], [257, 3, 1, h], [258, 3, 4, 'BPS'], [259, 3, 1, 1], [262, 3, 1, 2],
      [273, 4, 1, 'DATA'], [277, 3, 1, 4], [278, 4, 1, h], [279, 4, 1, w * h * 4],
      [284, 3, 1, 1], [338, 3, 1, 2],
    ];
    const ifdOff = 8;
    const ifdSize = 2 + tags.length * 12 + 4;
    const bpsOff = ifdOff + ifdSize;
    const dataOff = bpsOff + 8;
    const buf = new ArrayBuffer(dataOff + w * h * 4);
    const v = new DataView(buf);
    v.setUint8(0, 0x49); v.setUint8(1, 0x49);
    v.setUint16(2, 42, true);
    v.setUint32(4, ifdOff, true);
    v.setUint16(ifdOff, tags.length, true);
    tags.forEach(([tag, type, count, val], i) => {
      const o = ifdOff + 2 + i * 12;
      v.setUint16(o, tag, true);
      v.setUint16(o + 2, type, true);
      v.setUint32(o + 4, count, true);
      const value = val === 'BPS' ? bpsOff : val === 'DATA' ? dataOff : val;
      if (type === 3 && count === 1) v.setUint16(o + 8, value, true);
      else v.setUint32(o + 8, value, true);
    });
    for (let i = 0; i < 4; i++) v.setUint16(bpsOff + i * 2, 8, true);
    new Uint8Array(buf, dataOff).set(data);
    return new Uint8Array(buf);
  }

  function encodeICO(pngBytes, w, h) {
    const out = new Uint8Array(22 + pngBytes.length);
    const v = new DataView(out.buffer);
    v.setUint16(2, 1, true);
    v.setUint16(4, 1, true);
    v.setUint8(6, w >= 256 ? 0 : w);
    v.setUint8(7, h >= 256 ? 0 : h);
    v.setUint16(10, 1, true);
    v.setUint16(12, 32, true);
    v.setUint32(14, pngBytes.length, true);
    v.setUint32(18, 22, true);
    out.set(pngBytes, 22);
    return out;
  }

  function lzw(indices, minCodeSize) {
    const clear = 1 << minCodeSize, eoi = clear + 1;
    let codeSize = minCodeSize + 1, next = eoi + 1;
    let table = new Map();
    const out = [];
    let cur = 0, bits = 0;
    const emit = (code) => {
      cur |= code << bits; bits += codeSize;
      while (bits >= 8) { out.push(cur & 255); cur >>>= 8; bits -= 8; }
    };
    emit(clear);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const hit = table.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        next = eoi + 1; codeSize = minCodeSize + 1; table = new Map();
      } else {
        if (next >= (1 << codeSize)) codeSize++;
        table.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) out.push(cur & 255);
    return out;
  }

  function encodeGIF(img) {
    const { width: w, height: h, data } = img;
    const counts = new Map();
    let hasT = false;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) { hasT = true; continue; }
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let colors = [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    const maxC = hasT ? 255 : 256;
    if (colors.length > maxC) colors = colors.slice(0, maxC);
    if (!colors.length) colors = [0];
    const index = new Map(colors.map((c, i) => [c, i]));
    const tIndex = hasT ? colors.length : -1;
    const total = colors.length + (hasT ? 1 : 0);
    let bitsN = 1;
    while ((1 << bitsN) < total) bitsN++;
    const idx = new Uint8Array(w * h);
    const nearest = (key) => {
      let bi = 0, bd = Infinity;
      const r = (key >> 16) & 255, g = (key >> 8) & 255, b = key & 255;
      colors.forEach((c, i) => {
        const d = (((c >> 16) & 255) - r) ** 2 + (((c >> 8) & 255) - g) ** 2 + ((c & 255) - b) ** 2;
        if (d < bd) { bd = d; bi = i; }
      });
      index.set(key, bi);
      return bi;
    };
    for (let p = 0, i = 0; p < w * h; p++, i += 4) {
      if (data[i + 3] < 128) { idx[p] = tIndex; continue; }
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      const hit = index.get(key);
      idx[p] = hit !== undefined ? hit : nearest(key);
    }
    const bytes = [];
    const u16 = (n) => bytes.push(n & 255, (n >> 8) & 255);
    'GIF89a'.split('').forEach((c) => bytes.push(c.charCodeAt(0)));
    u16(w); u16(h);
    bytes.push(0x80 | ((bitsN - 1) << 4) | (bitsN - 1), 0, 0);
    for (let i = 0; i < (1 << bitsN); i++) {
      const c = i < colors.length ? colors[i] : 0;
      bytes.push((c >> 16) & 255, (c >> 8) & 255, c & 255);
    }
    if (hasT) bytes.push(0x21, 0xf9, 0x04, 0x01, 0, 0, tIndex, 0);
    bytes.push(0x2c); u16(0); u16(0); u16(w); u16(h); bytes.push(0);
    const minCode = Math.max(2, bitsN);
    bytes.push(minCode);
    const stream = lzw(idx, minCode);
    for (let i = 0; i < stream.length; i += 255) {
      const chunk = stream.slice(i, i + 255);
      bytes.push(chunk.length, ...chunk);
    }
    bytes.push(0, 0x3b);
    return new Uint8Array(bytes);
  }

  function encodeSVG(px, w, h, scale) {
    const parts = [];
    for (let y = 0; y < h; y++) {
      let x = 0;
      while (x < w) {
        const c = px[y * w + x];
        let run = 1;
        while (x + run < w && px[y * w + x + run] === c) run++;
        if (c) parts.push(`<rect x="${x}" y="${y}" width="${run}" height="1" fill="${c}"/>`);
        x += run;
      }
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">\n${parts.join('\n')}\n</svg>\n`;
    return new TextEncoder().encode(svg);
  }

  Object.assign(PS, { encodeBMP, encodeTIFF, encodeICO, encodeGIF, encodeSVG, _lzw: lzw });
})();
