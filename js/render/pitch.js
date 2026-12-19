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
let crowd = null, crowdRows = 0, crowdStride = CW + VW;
let boards = null, boardRows = 0, boardStride = BW + VW;
let rowInv = null, rowInP = null, cA = null, cB = null, aA = null, aB = null;
let wasH = -1;

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const shade32 = (c, f) => pack(((c & 255) * f) | 0, (((c >> 8) & 255) * f) | 0, (((c >> 16) & 255) * f) | 0);
const mod = (a, n) => ((a % n) + n) % n;

// Call after setHeight(): rebuilds per-row tables and the crowd/board strips.
export function initPitch() {
  const { VH, TOP, BOT, roofEnd, crowdEnd, boardEnd } = geo;
  wasH = VH;
  rowInv = new Float32Array(VH); rowInP = new Uint8Array(VH);
  cA = new Uint32Array(VH); cB = new Uint32Array(VH); aA = new Uint32Array(VH); aB = new Uint32Array(VH);
  const g1 = hex32('#45a34b'), g2 = hex32('#3c9443'), p1 = hex32('#358a3c'), p2 = hex32('#30803a');
  for (let y = boardEnd; y < VH; y++) {
    const wy = (y - TOP) / (BOT - TOP) * PD;
    rowInv[y] = 1 / (PPM * SC(wy));
    rowInP[y] = (wy >= 0 && wy <= PD) ? 1 : 0;
    const d = y < TOP - 2 ? 1 - 0.12 * (TOP - 2 - y) / 6 * (VH / 118) : 1;
    cA[y] = shade32(g1, d); cB[y] = shade32(g2, d); aA[y] = shade32(p1, d); aB[y] = shade32(p2, d);
  }
  // crowd
  crowdRows = Math.max(1, crowdEnd - roofEnd);
  crowd = new Uint32Array(crowdStride * crowdRows);
  const cols = ['#e8423a', '#2f6bff', '#ffffff', '#ffd23f', '#f1c39b', '#8a5a3a', '#3a2614', '#c0c8d8'].map(hex32);
  const r = rng(11);
  for (let y = 0; y < crowdRows; y++) {
    const dark = 0.78 + 0.22 * (1 - Math.abs(y / crowdRows - 0.45));
    for (let x = 0; x < CW; x++) {
      const v = r(), k = r();
      const c = v < 0.62 ? cols[(k * cols.length) | 0] : COL.seat;
      crowd[y * crowdStride + x] = shade32(c, dark);
    }
    for (let x = 0; x < VW; x++) crowd[y * crowdStride + CW + x] = crowd[y * crowdStride + x];
  }
  // ad boards
  boardRows = Math.max(1, boardEnd - crowdEnd);
  boards = new Uint32Array(boardStride * boardRows);
  const bd = [['#e8423a', '#ffffff'], ['#14204a', '#ffd23f'], ['#ffffff', '#2f6bff'], ['#ffd23f', '#14204a']].map(p => p.map(hex32));
  const t0 = Math.round(boardRows / 3), t1 = Math.round(boardRows * 5 / 6);
  for (let y = 0; y < boardRows; y++) {
    for (let x = 0; x < BW; x++) {
      const bb = bd[((x / 56) | 0) % 4], lx = x % 56;
      const t = y >= t0 && y < t1 && lx > 8 && lx < 48 && ((lx / 3) | 0) % 3 !== 2;
      boards[y * boardStride + x] = lx < 1 ? COL.seat : t ? bb[1] : bb[0];
    }
    for (let x = 0; x < VW; x++) boards[y * boardStride + BW + x] = boards[y * boardStride + x];
  }
}

export function drawBackground(buf, cam, time, bounce) {
  const { VH, roofEnd, crowdEnd, boardEnd, TOP } = geo;
  if (wasH !== VH) initPitch();
  buf.fill(COL.roof, 0, roofEnd * VW);
  const co = mod(Math.floor(cam * PPM * 0.45), CW);
  const b = bounce ? (Math.floor(time * 7) & 1) : 0;
  for (let y = roofEnd; y < crowdEnd; y++) {
    const r = y - roofEnd, sr = Math.min(crowdRows - 1, r + b) * crowdStride + co;
    buf.set(crowd.subarray(sr, sr + VW), y * VW);
  }
  const bo = mod(Math.floor(cam * PPM * 0.55), BW);
  for (let y = crowdEnd; y < boardEnd; y++) {
    const sr = (y - crowdEnd) * boardStride + bo;
    buf.set(boards.subarray(sr, sr + VW), y * VW);
  }
  for (let y = boardEnd; y < VH; y++) {
    const inv = rowInv[y], rowIn = rowInP[y];
    const a = cA[y], bb = cB[y], pa = aA[y], pb = aB[y];
    let o = y * VW;
    const base = cam - (VW / 2) * inv + 400;
    for (let x = 0; x < VW; x++, o++) {
      const wx = base + x * inv;
      const st = ((wx / 5) | 0) & 1;
      const inP = rowIn && wx >= 400 && wx <= 400 + PL;
      buf[o] = inP ? (st ? a : bb) : (st ? pa : pb);
    }
  }
}

const tmpA = [0, 0], tmpB = [0, 0];
// Line between two world points (view coords) with heights; samples in world space so perspective is right.
export function wline(buf, cam, x0, y0, z0, x1, y1, z1, col, al) {
  const a = worldToScreen(cam, x0, y0, z0, tmpA), ax = a[0], ay = a[1];
  const b = worldToScreen(cam, x1, y1, z1, tmpB), bx = b[0], by = b[1];
  if ((ax < -40 && bx < -40) || (ax > VW + 40 && bx > VW + 40)) return;
  const n = Math.min(700, Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 1.6 + 2) | 0;
  let px = -9999, py = -9999;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = worldToScreen(cam, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z0 + (z1 - z0) * t, tmpA);
    if (s[0] !== px || s[1] !== py) { putA(buf, s[0], s[1], col, al); px = s[0]; py = s[1]; }
  }
}

function warc(buf, cam, cx, cy, rad, a0, a1) {
  const n = 70;
  let px = -9999, py = -9999;
  for (let i = 0; i <= n; i++) {
    const a = a0 + (a1 - a0) * i / n;
    const s = worldToScreen(cam, cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, 0, tmpA);
    if (s[0] !== px || s[1] !== py) { putA(buf, s[0], s[1], COL.white, 0.93); px = s[0]; py = s[1]; }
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
    const s = worldToScreen(cam, x + 9 * d, 24, 0, tmpA); put(buf, s[0], s[1], W); put(buf, s[0] + 1, s[1], W);
  }
  const c0 = worldToScreen(cam, PL / 2, PD / 2, 0, tmpA); put(buf, c0[0], c0[1], W); put(buf, c0[0] + 1, c0[1], W);
}

export function onScreen(cam, x, margin = 22) { return Math.abs(x - cam) < VW / 2 / PPM + margin; }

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
  for (let i = 0; i <= n; i++) { const yy = Math.round(ay + (by - ay) * i / n), xx = Math.min(ax, bx) + i; put(buf, xx, yy, COL.white); put(buf, xx, yy - 1, COL.white); }
}
function post(buf, cam, x, y) {
  const a = worldToScreen(cam, x, y, 0, tmpA), ax = a[0], ay = a[1];
  const t = worldToScreen(cam, x, y, GH, tmpB)[1];
  for (let yy = t; yy <= ay; yy++) { put(buf, ax, yy, COL.white); put(buf, ax + 1, yy, COL.white); }
}

export function drawFlag(buf, cam, x, y) {
  if (!onScreen(cam, x, 4)) return;
  const s = worldToScreen(cam, x, y, 0, tmpA), a = s[0], b = s[1];
  for (let i = 0; i < 9; i++) put(buf, a, b - i, COL.flagPole);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) put(buf, a + 1 + j, b - 8 + i, COL.flag);
}
