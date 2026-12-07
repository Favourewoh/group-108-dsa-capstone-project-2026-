// Pure-JS QR code generator (Byte mode, Low ECC, Versions 1-10) returning an SVG element.
// No external dependencies or network requests (safe under strict CSP).

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const msg = [...data, ...new Array(ecLen).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

// [version, totalCodewords, ecCodewordsPerBlock, numBlocks] for ECC Level L
const VERSION_TABLE = [
  [1, 26, 7, 1],
  [2, 44, 10, 1],
  [3, 70, 15, 1],
  [4, 100, 20, 1],
  [5, 134, 26, 1],
  [6, 172, 18, 2],
  [7, 196, 20, 2],
  [8, 242, 24, 2],
  [9, 292, 30, 2],
  [10, 346, 18, 4],
];

function selectVersion(byteLen) {
  for (const [ver, totalCw, ecCw, blocks] of VERSION_TABLE) {
    const dataCw = totalCw - ecCw * blocks;
    const countBits = ver < 10 ? 8 : 16;
    // 4 bits mode (0100) + countBits + 8*byteLen + 4 bits terminator
    const neededBits = 4 + countBits + byteLen * 8 + 4;
    if (Math.ceil(neededBits / 8) <= dataCw) {
      return { ver, totalCw, ecCw, blocks, dataCw, countBits };
    }
  }
  throw new Error('Ticket payload too long for QR versions 1-10');
}

function buildCodewords(text) {
  const bytes = new TextEncoder().encode(text);
  const spec = selectVersion(bytes.length);
  const bits = [];

  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.countBits);
  for (const b of bytes) pushBits(b, 8);

  const capacityBits = spec.dataCw * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  if (termLen > 0) pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let cw = 0;
    for (let j = 0; j < 8; j++) cw = (cw << 1) | bits[i + j];
    dataCodewords.push(cw);
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (dataCodewords.length < spec.dataCw) {
    dataCodewords.push(pads[padIdx % 2]);
    padIdx++;
  }

  const shortBlockLen = Math.floor(spec.dataCw / spec.blocks);
  const longBlocks = spec.dataCw % spec.blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let b = 0; b < spec.blocks; b++) {
    const len = shortBlockLen + (b >= spec.blocks - longBlocks ? 1 : 0);
    const block = dataCodewords.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, spec.ecCw));
  }

  const interleaved = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecCw; i++) {
    for (const block of ecBlocks) {
      interleaved.push(block[i]);
    }
  }

  const finalBits = [];
  for (const cw of interleaved) {
    for (let i = 7; i >= 0; i--) finalBits.push((cw >> i) & 1);
  }
  const remBits = spec.totalCw * 8 - finalBits.length;
  for (let i = 0; i < remBits; i++) finalBits.push(0);

  return { ver: spec.ver, bits: finalBits };
}

const ALIGN_CENTERS = {
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

function createBaseMatrix(ver) {
  const size = ver * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(null));
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));

  const placeFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r;
        const cc = c0 + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const onBorder = r === -1 || r === 7 || c === -1 || c === 7;
        const inOuter = r === 0 || r === 6 || c === 0 || c === 6;
        const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[rr][cc] = !onBorder && (inOuter || inCenter);
        reserved[rr][cc] = true;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const val = i % 2 === 0;
    if (!reserved[6][i]) {
      grid[6][i] = val;
      reserved[6][i] = true;
    }
    if (!reserved[i][6]) {
      grid[i][6] = val;
      reserved[i][6] = true;
    }
  }

  // Alignment patterns
  const centers = ALIGN_CENTERS[ver] || [];
  for (const r of centers) {
    for (const c of centers) {
      if (reserved[r][c]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const isEdge = Math.abs(dr) === 2 || Math.abs(dc) === 2;
          const isCenter = dr === 0 && dc === 0;
          grid[r + dr][c + dc] = isEdge || isCenter;
          reserved[r + dr][c + dc] = true;
        }
      }
    }
  }

  // Dark module
  grid[size - 8][8] = true;
  reserved[size - 8][8] = true;

  // Reserve format info areas
  for (let i = 0; i < 9; i++) {
    if (i < size) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  return { grid, reserved, size };
}

// Precomputed 15-bit format strings for ECC L (01) and masks 0..7
const FORMAT_BITS_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

function applyFormatInfo(grid, size, maskId) {
  const info = FORMAT_BITS_L[maskId];
  const bitAt = (idx) => ((info >> (14 - idx)) & 1) === 1;

  for (let i = 0; i <= 5; i++) grid[8][i] = bitAt(i);
  grid[8][7] = bitAt(6);
  grid[8][8] = bitAt(7);
  grid[7][8] = bitAt(8);
  for (let i = 9; i <= 14; i++) grid[14 - i][8] = bitAt(i);

  for (let i = 0; i <= 7; i++) grid[size - 1 - i][8] = bitAt(i);
  for (let i = 8; i <= 14; i++) grid[8][size - 15 + i] = bitAt(i);
}

function maskCondition(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function penaltyScore(grid, size) {
  let score = 0;

  // Rule 1: adjacent same-color modules in rows/cols
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (grid[r][c] === grid[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (grid[r][c] === grid[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  return score;
}

export function renderQr(payload) {
  const { ver, bits } = buildCodewords(String(payload));
  const { grid: baseGrid, reserved, size } = createBaseMatrix(ver);

  // Fill data bits in zig-zag columns from right to left (skipping column 6)
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (!reserved[r][c]) {
          baseGrid[r][c] = bitIdx < bits.length ? bits[bitIdx] === 1 : false;
          bitIdx++;
        }
      }
    }
    upward = !upward;
  }

  let bestGrid = null;
  let bestScore = Infinity;

  for (let maskId = 0; maskId < 8; maskId++) {
    const candidate = baseGrid.map((row) => [...row]);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!reserved[r][c] && maskCondition(maskId, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    applyFormatInfo(candidate, size, maskId);
    const score = penaltyScore(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  const quietZone = 4;
  const totalModules = size + quietZone * 2;
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${totalModules} ${totalModules}`);
  svg.setAttribute('width', '220');
  svg.setAttribute('height', '220');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code');
  svg.classList.add('qr-svg');

  const bg = document.createElementNS(svgNs, 'rect');
  bg.setAttribute('x', '0');
  bg.setAttribute('y', '0');
  bg.setAttribute('width', String(totalModules));
  bg.setAttribute('height', String(totalModules));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (bestGrid[r][c]) {
        const rect = document.createElementNS(svgNs, 'rect');
        rect.setAttribute('x', String(c + quietZone));
        rect.setAttribute('y', String(r + quietZone));
        rect.setAttribute('width', '1');
        rect.setAttribute('height', '1');
        rect.setAttribute('fill', '#0f172a');
        svg.appendChild(rect);
      }
    }
  }

  return svg;
}

export default renderQr;