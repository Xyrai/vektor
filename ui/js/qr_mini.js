/* Minimal Pure-JS QR Code SVG Generator (Byte Mode, Version 1-4, EC Level L) for Vektor LAN Mobile Sync */
(function () {
  // Compact Reed-Solomon + QR matrix encoder for short LAN URLs (up to 78 ASCII chars, V1-V4 EC-L)
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];

  function gfMul(a, b) {
    return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenPoly(ecLen) {
    let g = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(g.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= gfMul(g[j], factor);
      }
      g = next;
    }
    return g;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGenPoly(ecLen);
    const out = new Uint8Array(data.length + ecLen);
    out.set(data);
    for (let i = 0; i < data.length; i++) {
      const coef = out[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          out[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return out.slice(data.length);
  }

  // Version specs for EC Level L: [version, size, totalDataBytes, ecBytes, alignCenters]
  const VERSIONS = [
    [1, 21, 19, 7, []],
    [2, 25, 34, 10, [6, 18]],
    [3, 29, 55, 15, [6, 22]],
    [4, 33, 80, 20, [6, 26]],
  ];

  function buildQrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text || "")));
    const spec = VERSIONS.find((v) => bytes.length + 2 <= v[2]) || VERSIONS[VERSIONS.length - 1];
    const [ver, size, dataCap, ecLen, aligns] = spec;
    const clamped = bytes.slice(0, dataCap - 2);

    // Bit buffer: mode 0100 (byte), 8-bit length, payload, terminator, pad bytes
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };
    pushBits(0b0100, 4);
    pushBits(clamped.length, 8);
    for (const b of clamped) pushBits(b, 8);
    pushBits(0, Math.min(4, dataCap * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const padBytes = [0xec, 0x11];
    let pi = 0;
    while (bits.length < dataCap * 8) {
      pushBits(padBytes[pi % 2], 8);
      pi++;
    }

    const dataCodewords = new Uint8Array(dataCap);
    for (let i = 0; i < dataCap; i++) {
      let v = 0;
      for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
      dataCodewords[i] = v;
    }
    const ec = rsEncode(dataCodewords, ecLen);
    const allBytes = new Uint8Array(dataCap + ecLen);
    allBytes.set(dataCodewords);
    allBytes.set(ec, dataCap);

    // Matrix: -1 = unset, 0 = light, 1 = dark; fixed[] tracks function modules
    const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const fixed = Array.from({ length: size }, () => new Uint8Array(size));

    const setMod = (r, c, val, isFixed = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = val ? 1 : 0;
      if (isFixed) fixed[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = r0 + r;
          const cc = c0 + c;
          if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
          const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const dark =
            inOuter &&
            (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
          setMod(rr, cc, dark, true);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setMod(6, i, i % 2 === 0, true);
      setMod(i, 6, i % 2 === 0, true);
    }

    // Alignment patterns (V2-V4)
    if (aligns.length) {
      for (const ar of aligns) {
        for (const ac of aligns) {
          if (fixed[ar][ac]) continue;
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
              setMod(ar + dr, ac + dc, dark, true);
            }
          }
        }
      }
    }

    // Reserve format info + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        fixed[8][i] = 1;
        fixed[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      fixed[8][size - 1 - i] = 1;
      fixed[size - 1 - i][8] = 1;
    }
    setMod(4 * ver + 9, 8, 1, true);

    // Place data bits in zig-zag columns
    let bitIdx = 0;
    const totalBits = allBytes.length * 8;
    let upward = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let i = 0; i < size; i++) {
        const row = upward ? size - 1 - i : i;
        for (let dc = 0; dc < 2; dc++) {
          const c = col - dc;
          if (fixed[row][c]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (allBytes[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          // Mask pattern 0: (row + col) % 2 === 0
          const masked = (row + c) % 2 === 0 ? bit ^ 1 : bit;
          mat[row][c] = masked;
        }
      }
      upward = !upward;
    }

    // Format info for EC Level L (01) + Mask 0 (000) => 15-bit BCH + XOR mask = 0x77c4
    const fmt = 0x77c4;
    const getF = (i) => (fmt >> i) & 1;
    for (let i = 0; i <= 5; i++) mat[8][i] = getF(14 - i);
    mat[8][7] = getF(8);
    mat[8][8] = getF(7);
    mat[7][8] = getF(6);
    for (let i = 0; i <= 5; i++) mat[5 - i][8] = getF(5 - i);
    for (let i = 0; i < 7; i++) mat[size - 1 - i][8] = getF(14 - i);
    for (let i = 0; i < 8; i++) mat[8][size - 8 + i] = getF(7 - i);

    return mat;
  }

  function renderSvg(text, px = 164) {
    const mat = buildQrMatrix(text);
    const n = mat.length;
    const quiet = 2;
    const total = n + quiet * 2;
    let rects = "";
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (mat[r][c] === 1) {
          rects += `<rect x="${c + quiet}" y="${r + quiet}" width="1" height="1"/>`;
        }
      }
    }
    return `<svg width="${px}" height="${px}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" style="border-radius:8px;background:#ffffff;display:block;"><rect width="${total}" height="${total}" fill="#ffffff"/><g fill="#08090b">${rects}</g></svg>`;
  }

  window.VektorQR = { renderSvg };
})();
