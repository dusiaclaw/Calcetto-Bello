// Static pitch: crowd, boards, scanline grass, markings, goals, flags. Writes into a Uint32Array (ABGR).
import { geo, worldToScreen, SC, PL, PD, PPM, VW } from './camera.js';
import { hexToRgb } from './kits.js';

export const pack = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r);
export const hex32 = h => { const c = hexToRgb(h); return pack(c[0], c[1], c[2]); };

export function put(buf, x, y, c) {
  if (x < 0 || x >= VW || y < 0 || y >= geo.VH) return;
  buf[y * VW + x] = c;
}
export function putA(buf, x, y, c, a) {
  if (x < 0 || x >= VW || y < 0 || y >= geo.VH) return;
  const i = y * VW + x, d = buf[i];
  const dr = d & 255, dg = (d >> 8) & 255, db = (d >> 16) & 255;
  buf[i] = 0xff000000
    | (((db + ((((c >> 16) & 255) - db) * a)) | 0) << 16)
    | (((dg + ((((c >> 8) & 255) - dg) * a)) | 0) << 8)
    | ((dr + (((c & 255) - dr) * a)) | 0);
}

const CW = 1024, BW = 224;
const COL = {
  roof: hex32('#1a2030'), seat: hex32('#2b3346'), white: hex32('#f4f7f2'), net: hex32('#dfe6e2'),
  flagPole: hex32('#dddddd'), flag: hex32('#ffd23f'), black: pack(0, 0, 0),
};
// Style-dependent look of the static scene. 'classic' is the original look; the others use the S=2 world.
export const look = { style: 'classic', soft: false };
let crowd = null, crowdRows = 0, crowdStride = CW + VW, crowdW = CW;
let boards = null, boardRows = 0, boardStride = BW + VW, boardW = BW;
let rowInv = null, rowInP = null, cA = null, cB = null, aA = null, aB = null;
let wasRev = -1;

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const shade32 = (c, f) => pack(((c & 255) * f) | 0, (((c >> 8) & 255) * f) | 0, (((c >> 16) & 255) * f) | 0);
const mod = (a, n) => ((a % n) + n) % n;

// tiny 3x5 font for the ad boards
const GLYPH = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  G: '011100101101011', L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '111101101101111',
  F: '111100110100100', Z: '111001010100111', '!': '010010010000010',
  R: '110101110101101', T: '111010010010010', U: '101101101101111', Y: '101101010010010', ' ': '000000000000000',
};
const WORDS = ['CALCETTO', 'BELLO', 'FORZA', 'GOL!'];

// Call after setGeometry(): rebuilds per-row tables and the crowd/board strips.
export function initPitch() {
  const { VH, TOP, BOT, roofEnd, crowdEnd, boardEnd, S, f } = geo;
  wasRev = geo.rev;
  rowInv = new Float32Array(VH); rowInP = new Uint8Array(VH);
  cA = new Uint32Array(VH); cB = new Uint32Array(VH); aA = new Uint32Array(VH); aB = new Uint32Array(VH);
  const g1 = hex32('#45a34b'), g2 = hex32('#3c9443'), p1 = hex32('#358a3c'), p2 = hex32('#30803a');
  for (let y = boardEnd; y < VH; y++) {
    const wy = (y - TOP) / (BOT - TOP) * PD;
    rowInv[y] = 1 / (geo.PPS * SC(wy));
    rowInP[y] = (wy >= 0 && wy <= PD) ? 1 : 0;
    const d = y < TOP - 2 * S ? 1 - 0.12 * (TOP - 2 * S - y) / (6 * S) * f : 1;
    cA[y] = shade32(g1, d); cB[y] = shade32(g2, d); aA[y] = shade32(p1, d); aB[y] = shade32(p2, d);
  }
  crowdW = CW * S; boardW = BW * S;
  crowdStride = crowdW + VW; boardStride = boardW + VW;
  // crowd
  crowdRows = Math.max(1, crowdEnd - roofEnd);
  crowd = new Uint32Array(crowdStride * crowdRows);
  const cols = ['#e8423a', '#2f6bff', '#ffffff', '#ffd23f', '#f1c39b', '#8a5a3a', '#3a2614', '#c0c8d8'].map(hex32);
  const r = rng(11);
  if (S === 1) {
    for (let y = 0; y < crowdRows; y++) {
      const dark = 0.78 + 0.22 * (1 - Math.abs(y / crowdRows - 0.45));
      for (let x = 0; x < CW; x++) {
        const v = r(), k = r();
        const c = v < 0.62 ? cols[(k * cols.length) | 0] : COL.seat;
        crowd[y * crowdStride + x] = shade32(c, dark);
      }
      for (let x = 0; x < VW; x++) crowd[y * crowdStride + CW + x] = crowd[y * crowdStride + x];
    }
  } else {
    // two pixel rows per spectator: head (skin/hair) above, shirt below; seats get a darker lower row
    const heads = ['#f1c39b', '#d9a577', '#c68a5a', '#8a5a3a', '#3a2614', '#141414', '#d8a838'].map(hex32);
    for (let ly = 0; ly * 2 < crowdRows; ly++) {
      const dark = 0.78 + 0.22 * (1 - Math.abs(ly * 2 / crowdRows - 0.45));
      for (let x = 0; x < CW; x++) {
        const v = r(), k = r(), h = r();
        const px = x * S, y0 = ly * 2;
        let c0, c1, c2, c3; // top-left, top-right, bottom-left, bottom-right
        if (v < 0.62) {
          const sh = cols[(k * cols.length) | 0], hd = heads[(h * heads.length) | 0];
          c0 = shade32(hd, dark * 1.05); c1 = shade32(hd, dark * 0.8);
          c2 = shade32(sh, dark * 1.08); c3 = shade32(sh, dark * 0.82);
        } else {
          c0 = c1 = shade32(COL.seat, dark * 1.1); c2 = c3 = shade32(COL.seat, dark * 0.8);
        }
        crowd[y0 * crowdStride + px] = c0; crowd[y0 * crowdStride + px + 1] = c1;
        if (y0 + 1 < crowdRows) { crowd[(y0 + 1) * crowdStride + px] = c2; crowd[(y0 + 1) * crowdStride + px + 1] = c3; }
      }
    }
    for (let y = 0; y < crowdRows; y++) for (let x = 0; x < VW; x++) crowd[y * crowdStride + crowdW + x] = crowd[y * crowdStride + x];
  }
  // ad boards
  boardRows = Math.max(1, boardEnd - crowdEnd);
  boards = new Uint32Array(boardStride * boardRows);
  const bd = [['#e8423a', '#ffffff'], ['#14204a', '#ffd23f'], ['#ffffff', '#2f6bff'], ['#ffd23f', '#14204a']].map(p => p.map(hex32));
  if (S === 1) {
    const t0 = Math.round(boardRows / 3), t1 = Math.round(boardRows * 5 / 6);
    for (let y = 0; y < boardRows; y++) {
      for (let x = 0; x < BW; x++) {
        const bb = bd[((x / 56) | 0) % 4], lx = x % 56;
        const t = y >= t0 && y < t1 && lx > 8 && lx < 48 && ((lx / 3) | 0) % 3 !== 2;
        boards[y * boardStride + x] = lx < 1 ? COL.seat : t ? bb[1] : bb[0];
      }
      for (let x = 0; x < VW; x++) boards[y * boardStride + BW + x] = boards[y * boardStride + x];
    }
  } else {
    const PW = 56 * S, ty = Math.round((boardRows - 5) / 2) + 1;
    for (let y = 0; y < boardRows; y++) {
      for (let x = 0; x < boardW; x++) {
        const bb = bd[((x / PW) | 0) % 4], lx = x % PW;
        let c = bb[0];
        if (y === 0) c = shade32(bb[0], 1.12); else if (y >= boardRows - 2) c = shade32(bb[0], 0.78);
        if (lx < 2) c = COL.seat;
        boards[y * boardStride + x] = c;
      }
    }
    for (let p = 0; p < 4; p++) {
      const word = WORDS[p], bb = bd[p % 4], wpx = word.length * 4 - 1, x0 = p * PW + ((PW - wpx) >> 1);
      for (let i = 0; i < word.length; i++) {
        const gl = GLYPH[word[i]] || GLYPH[' '];
        for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) {
          if (gl[gy * 3 + gx] === '1') {
            const yy = ty + gy, xx = x0 + i * 4 + gx;
            if (yy < boardRows) boards[yy * boardStride + xx] = bb[1];
          }
        }
      }
    }
    // repeat the 4 panels across the whole strip (boardW = 4 panels exactly when BW*S = 224*S = 4 * 56 * S)
    for (let y = 0; y < boardRows; y++) for (let x = 0; x < VW; x++) boards[y * boardStride + boardW + x] = boards[y * boardStride + x];
  }
}

// first pixel x (>= 0) whose world x (base + x * inv) reaches thr (>= or, with strict, >)
function firstX(base, inv, thr, strict) {
  let x = Math.ceil((thr - base) / inv);
  if (x < 0) x = 0;
  const ok = v => strict ? v > thr : v >= thr;
  while (x > 0 && ok(base + (x - 1) * inv)) x--;
  while (!ok(base + x * inv)) x++;
  return x;
}

export function drawBackground(buf, cam, time, bounce) {
  const { VH, roofEnd, crowdEnd, boardEnd, TOP, S } = geo;
  if (wasRev !== geo.rev) initPitch();
  buf.fill(COL.roof, 0, roofEnd * VW);
  const co = mod(Math.floor(cam * geo.PPS * 0.45), crowdW);
  const b = bounce ? (Math.floor(time * 7) & 1) * S : 0;
  for (let y = roofEnd; y < crowdEnd; y++) {
    const r = y - roofEnd, sr = Math.min(crowdRows - 1, r + b) * crowdStride + co;
    buf.set(crowd.subarray(sr, sr + VW), y * VW);
  }
  const bo = mod(Math.floor(cam * geo.PPS * 0.55), boardW);
  for (let y = crowdEnd; y < boardEnd; y++) {
    const sr = (y - crowdEnd) * boardStride + bo;
    buf.set(boards.subarray(sr, sr + VW), y * VW);
  }
  for (let y = boardEnd; y < VH; y++) {
    const inv = rowInv[y], rowIn = rowInP[y];
    const a = cA[y], bb = cB[y], pa = aA[y], pb = aB[y];
    const base = cam - (VW / 2) * inv + 400, row = y * VW;
    // grass is drawn as runs: stripes of 5 m, and the pitch itself (400..400+PL) in a slightly different green
    let x = 0;
    const xIn0 = rowIn ? firstX(base, inv, 400, false) : VW, xIn1 = rowIn ? firstX(base, inv, 400 + PL, true) : VW;
    while (x < VW) {
      const wx = base + x * inv, k = (wx / 5) | 0, st = k & 1;
      const inP = rowIn && x >= xIn0 && x < xIn1;
      let nx = firstX(base, inv, (k + 1) * 5, false);
      if (rowIn) { if (x < xIn0) { if (xIn0 < nx) nx = xIn0; } else if (x < xIn1) { if (xIn1 < nx) nx = xIn1; } }
      if (nx > VW) nx = VW;
      if (nx <= x) nx = x + 1;
      buf.fill(inP ? (st ? a : bb) : (st ? pa : pb), row + x, row + nx);
      x = nx;
    }
  }
}

const tmpA = [0, 0], tmpB = [0, 0];
// Line between two world points (view coords) with heights; samples in world space so perspective is right.
export function wline(buf, cam, x0, y0, z0, x1, y1, z1, col, al) {
  const a = worldToScreen(cam, x0, y0, z0, tmpA), ax = a[0], ay = a[1];
  const b = worldToScreen(cam, x1, y1, z1, tmpB), bx = b[0], by = b[1];
  const m = 40 * geo.S;
  if ((ax < -m && bx < -m) || (ax > VW + m && bx > VW + m)) return;
  const n = Math.min(700 * geo.S, Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 1.6 + 2) | 0;
  let px = -9999, py = -9999;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = worldToScreen(cam, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, tmpA);
    if (s[0] !== px || s[1] !== py) { putA(buf, s[0], s[1], col, al); if (look.soft) putA(buf, s[0], s[1] + 1, col, al * 0.4); px = s[0]; py = s[1]; }
  }
}

function warc(buf, cam, cx, cy, rad, a0, a1) {
  const n = geo.S > 1 ? 520 : 70;
  let px = -9999, py = -9999;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    const s = worldToScreen(cam, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 0, tmpA);
    if (s[0] !== px || s[1] !== py) { putA(buf, s[0], s[1], COL.white, 0.93); if (look.soft) putA(buf, s[0], s[1] + 1, COL.white, 0.37); px = s[0]; py = s[1]; }
  }
}

export function drawLines(buf, cam) {
  const W = COL.white, A = 0.93;
  wline(buf, cam, 0, 0, 0, PL, 0, 0, W, A); wline(buf, cam, 0, PD, 0, PL, PD, 0, W, A);
  wline(buf, cam, 0, 0, 0, 0, PD, 0, W, A); wline(buf, cam, PL, 0, 0, PL, PD, 0, W, A);
  wline(buf, cam, PL / 2, 0, 0, PL / 2, PD, 0, W, A);
  warc(buf, cam, PL / 2, PD / 2, 6, 0, 6.2832);
  for (let e = 0; e < 2; e++) {
    const x = e ? PL : 0, d = e ? -1 : 1;
    wline(buf, cam, x, 12, 0, x + 12 * d, 12, 0, W, A); wline(buf, cam, x + 12 * d, 12, 0, x + 12 * d, 36, 0, W, A); wline(buf, cam, x + 12 * d, 36, 0, x, 36, 0, W, A);
    wline(buf, cam, x, 18, 0, x + 4 * d, 18, 0, W, A); wline(buf, cam, x + 4 * d, 18, 0, x + 4 * d, 30, 0, W, A); wline(buf, cam, x + 4 * d, 30, 0, x, 30, 0, W, A);
    const s = worldToScreen(cam, x + 9 * d, 24, 0, tmpA); spot(buf, s[0], s[1], W);
  }
  const c0 = worldToScreen(cam, PL / 2, PD / 2, 0, tmpA); spot(buf, c0[0], c0[1], W);
}
function spot(buf, x, y, c) {
  const r = geo.S;
  for (let j = 0; j < (r > 1 ? 2 : 1); j++) for (let i = 0; i < 2 * r; i++) put(buf, x + i - (r - 1), y + j, c);
}

export function onScreen(cam, x, margin = 22) { return Math.abs(x - cam) < geo.halfM + margin; }

const GY0 = 21, GY1 = 27, GH = 2.3;
// Net and far post (drawn behind players standing in the mouth).
export function drawGoalNet(buf, cam, e) {
  const x = e ? PL : 0, bk = e ? PL + 2.2 : -2.2, hb = GH * 0.4;
  if (!onScreen(cam, x, 6)) return;
  const N = COL.net;
  for (let i = 0; i <= 12; i++) { const y = GY0 + (GY1 - GY0) * i / 12; wline(buf, cam, x, y, GH, bk, y, hb, N, 0.4); }
  for (let i = 0; i <= 8; i++) { const y = GY0 + (GY1 - GY0) * i / 8; wline(buf, cam, bk, y, 0, bk, y, hb, N, 0.45); }
  for (let i = 0; i <= 4; i++) { const h = hb * i / 4; wline(buf, cam, bk, GY0, h, bk, GY1, h, N, 0.45); }
  for (let i = 0; i <= 5; i++) { const h = GH * i / 5; wline(buf, cam, x, GY0, h, bk, GY0, h * 0.4, N, 0.4); wline(buf, cam, x, GY1, h, bk, GY1, h * 0.4, N, 0.4); }
  wline(buf, cam, x, GY0, GH, bk, GY0, hb, N, 0.7); wline(buf, cam, x, GY1, GH, bk, GY1, hb, N, 0.7);
  wline(buf, cam, bk, GY0, 0, bk, GY1, 0, N, 0.7);
  post(buf, cam, x, GY0);
}
// Near post and crossbar (drawn in front of keeper).
export function drawGoalFrame(buf, cam, e) {
  const x = e ? PL : 0;
  if (!onScreen(cam, x, 6)) return;
  post(buf, cam, x, GY1);
  const a = worldToScreen(cam, x, GY0, GH, tmpA), ax = a[0], ay = a[1];
  const b = worldToScreen(cam, x, GY1, GH, tmpB), bx = b[0], by = b[1];
  const n = Math.max(1, Math.abs(bx - ax));
  const th = geo.S + 1;
  for (let i = 0; i <= n; i++) { const yy = Math.round(ay + (by - ay) * i / n), xx = Math.min(ax, bx) + i; for (let j = 0; j < th; j++) put(buf, xx, yy - j, COL.white); }
}
function post(buf, cam, x, y) {
  const a = worldToScreen(cam, x, y, 0, tmpA), ax = a[0], ay = a[1];
  const t = worldToScreen(cam, x, y, GH, tmpB)[1];
  const th = geo.S + 1;
  for (let yy = t; yy <= ay; yy++) for (let j = 0; j < th; j++) put(buf, ax + j, yy, COL.white);
}

export function drawFlag(buf, cam, x, y) {
  if (!onScreen(cam, x, 4)) return;
  const s = worldToScreen(cam, x, y, 0, tmpA), a = s[0], b = s[1];
  const S = geo.S;
  for (let i = 0; i < 9 * S; i++) for (let j = 0; j < S; j++) put(buf, a + j, b - i, COL.flagPole);
  for (let i = 0; i < 3 * S; i++) for (let j = 0; j < 3 * S - i; j++) put(buf, a + S + j, b - 8 * S + i, COL.flag);
}
