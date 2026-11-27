// Color math, color names and classic palettes.
(function () {
  const PS = (window.PS = window.PS || {});

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function hexToRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (mx + mn) / 2;
    if (mx !== mn) {
      const d = mx - mn;
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }
  function hslToHex(h, s, l) {
    h = ((h % 360) + 360) % 360; s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
  }
  const hexToHsl = (h) => rgbToHsl(...hexToRgb(h));

  function rgbToLab(r, g, b) {
    const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    const R = lin(r), G = lin(g), B = lin(b);
    let x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
    let y = R * 0.2126 + G * 0.7152 + B * 0.0722;
    let z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    x = f(x); y = f(y); z = f(z);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const labDist = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const hexToLab = (h) => rgbToLab(...hexToRgb(h));

  // CSS / X11 color names (English).
  const RAW = 'Alice Blue F0F8FF,Antique White FAEBD7,Aqua 00FFFF,Aquamarine 7FFFD4,Azure F0FFFF,Beige F5F5DC,Bisque FFE4C4,Black 000000,Blanched Almond FFEBCD,Blue 0000FF,Blue Violet 8A2BE2,Brown A52A2A,Burlywood DEB887,Cadet Blue 5F9EA0,Chartreuse 7FFF00,Chocolate D2691E,Coral FF7F50,Cornflower Blue 6495ED,Cornsilk FFF8DC,Crimson DC143C,Cyan 00FFFF,Dark Blue 00008B,Dark Cyan 008B8B,Dark Goldenrod B8860B,Dark Gray A9A9A9,Dark Green 006400,Dark Khaki BDB76B,Dark Magenta 8B008B,Dark Olive Green 556B2F,Dark Orange FF8C00,Dark Orchid 9932CC,Dark Red 8B0000,Dark Salmon E9967A,Dark Sea Green 8FBC8F,Dark Slate Blue 483D8B,Dark Slate Gray 2F4F4F,Dark Turquoise 00CED1,Dark Violet 9400D3,Deep Pink FF1493,Deep Sky Blue 00BFFF,Dim Gray 696969,Dodger Blue 1E90FF,Firebrick B22222,Floral White FFFAF0,Forest Green 228B22,Fuchsia FF00FF,Gainsboro DCDCDC,Ghost White F8F8FF,Gold FFD700,Goldenrod DAA520,Gray 808080,Green 008000,Green Yellow ADFF2F,Honeydew F0FFF0,Hot Pink FF69B4,Indian Red CD5C5C,Indigo 4B0082,Ivory FFFFF0,Khaki F0E68C,Lavender E6E6FA,Lavender Blush FFF0F5,Lawn Green 7CFC00,Lemon Chiffon FFFACD,Light Blue ADD8E6,Light Coral F08080,Light Cyan E0FFFF,Light Goldenrod FAFAD2,Light Gray D3D3D3,Light Green 90EE90,Light Pink FFB6C1,Light Salmon FFA07A,Light Sea Green 20B2AA,Light Sky Blue 87CEFA,Light Slate Gray 778899,Light Steel Blue B0C4DE,Light Yellow FFFFE0,Lime 00FF00,Lime Green 32CD32,Linen FAF0E6,Maroon 800000,Medium Aquamarine 66CDAA,Medium Blue 0000CD,Medium Orchid BA55D3,Medium Purple 9370DB,Medium Sea Green 3CB371,Medium Slate Blue 7B68EE,Medium Spring Green 00FA9A,Medium Turquoise 48D1CC,Medium Violet Red C71585,Midnight Blue 191970,Mint Cream F5FFFA,Misty Rose FFE4E1,Moccasin FFE4B5,Navajo White FFDEAD,Navy 000080,Old Lace FDF5E6,Olive 808000,Olive Drab 6B8E23,Orange FFA500,Orange Red FF4500,Orchid DA70D6,Pale Goldenrod EEE8AA,Pale Green 98FB98,Pale Turquoise AFEEEE,Pale Violet Red DB7093,Papaya Whip FFEFD5,Peach Puff FFDAB9,Peru CD853F,Pink FFC0CB,Plum DDA0DD,Powder Blue B0E0E6,Purple 800080,Rebecca Purple 663399,Red FF0000,Rosy Brown BC8F8F,Royal Blue 4169E1,Saddle Brown 8B4513,Salmon FA8072,Sandy Brown F4A460,Sea Green 2E8B57,Seashell FFF5EE,Sienna A0522D,Silver C0C0C0,Sky Blue 87CEEB,Slate Blue 6A5ACD,Slate Gray 708090,Snow FFFAFA,Spring Green 00FF7F,Steel Blue 4682B4,Tan D2B48C,Teal 008080,Thistle D8BFD8,Tomato FF6347,Turquoise 40E0D0,Violet EE82EE,Wheat F5DEB3,White FFFFFF,White Smoke F5F5F5,Yellow FFFF00,Yellow Green 9ACD32,'
    + 'Amber FFBF00,Apricot FBCEB1,Burgundy 800020,Charcoal 36454F,Cobalt 0047AB,Cream FFFDD0,Emerald 50C878,Jade 00A86B,Lilac C8A2C8,Mauve E0B0FF,Mint 98FF98,Mustard FFDB58,Ochre CC7722,Peach FFE5B4,Rust B7410E,Sapphire 0F52BA,Scarlet FF2400,Terracotta E2725B,Ultramarine 3F00FF,Vermilion E34234';
  const NAMES = RAW.split(',').filter(Boolean).map((s) => {
    const i = s.lastIndexOf(' ');
    const hex = '#' + s.slice(i + 1);
    return { name: s.slice(0, i), hex, lab: hexToLab(hex) };
  });

  function nameOf(hex) {
    const lab = hexToLab(hex);
    let best = NAMES[0], bd = Infinity;
    for (const n of NAMES) {
      const d = labDist(lab, n.lab);
      if (d < bd) { bd = d; best = n; }
    }
    return bd < 1 ? best.name : '≈ ' + best.name;
  }
  function nearestNames(hex, count) {
    const lab = hexToLab(hex);
    return NAMES.slice().sort((a, b) => labDist(lab, a.lab) - labDist(lab, b.lab)).slice(0, count);
  }
  function searchNames(q, count) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const starts = NAMES.filter((n) => n.name.toLowerCase().startsWith(q));
    const has = NAMES.filter((n) => !n.name.toLowerCase().startsWith(q) && n.name.toLowerCase().includes(q));
    return [...starts, ...has].slice(0, count);
  }
  function nearestInList(hex, list) {
    const lab = hexToLab(hex);
    let best = list[0], bd = Infinity;
    for (const c of list) {
      const d = labDist(lab, hexToLab(c));
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  function mix(a, b, t) {
    const x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex(x[0] * t + y[0] * (1 - t), x[1] * t + y[1] * (1 - t), x[2] * t + y[2] * (1 - t));
  }
  const isHex = (s) => /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.test(String(s).trim());
  function normHex(s) {
    s = String(s).trim().replace('#', '');
    if (s.length === 3) s = s.split('').map((c) => c + c).join('');
    return '#' + s.toUpperCase();
  }
  function textOn(hex) {
    const [r, g, b] = hexToRgb(hex);
    return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#16161C' : '#FFFFFF';
  }

  const CLASSIC = {
    gameboy: { label: 'Game Boy', colors: ['#0F380F', '#306230', '#8BAC0F', '#9BBC0F'] },
    nes: { label: 'NES', colors: ['#000000', '#FCFCFC', '#BCBCBC', '#7C7C7C', '#A80020', '#F83800', '#FCA044', '#F8B800', '#00A800', '#58D854', '#0058F8', '#3CBCFC', '#6844FC', '#D800CC', '#F878F8', '#AC7C00'] },
    pico8: { label: 'PICO-8', colors: ['#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F', '#C2C3C7', '#FFF1E8', '#FF004D', '#FFA300', '#FFEC27', '#00E436', '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA'] },
  };

  Object.assign(PS, {
    clamp, hexToRgb, rgbToHex, rgbToHsl, hslToHex, hexToHsl, rgbToLab, hexToLab, labDist,
    NAMES, nameOf, nearestNames, searchNames, nearestInList, mix, isHex, normHex, textOn, CLASSIC,
  });
})();
