// Double-resolution player sprites: 'detailed' (procedural 28x36 16-bit look) and 'smooth' (Scale2x of the classic frames).
// Sprite containers bake frames lazily (per kit/keeper/player/number) and cache them. Per frame we only blit.
import { FRAME_NAMES, FRAMES, FRAME_SPECS, bakePlayer, makePalette, hairStyleFor, C } from './sprites.js';
import { put, putA, pack } from './pitch.js';

// ---------------------------------------------------------------- materials
const M = { none: 0, hair: 1, skin: 2, shirt: 3, shorts: 4, sock: 5, boot: 6, glove: 7, trim: 8, eyeW: 9, eye: 10, brow: 11, mouth: 12, stripe: 13, dust: 14 };
const NM = 15;
const mulc = (c, f) => pack(Math.min(255, (c & 255) * f) | 0, Math.min(255, ((c >> 8) & 255) * f) | 0, Math.min(255, ((c >> 16) & 255) * f) | 0);
const litc = (c, f) => pack(Math.min(255, (c & 255) + (255 - (c & 255)) * f) | 0, Math.min(255, ((c >> 8) & 255) + (255 - ((c >> 8) & 255)) * f) | 0, Math.min(255, ((c >> 16) & 255) + (255 - ((c >> 16) & 255)) * f) | 0);
const mix = (a, b, t) => pack(((a & 255) * (1 - t) + (b & 255) * t) | 0, (((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t) | 0, (((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t) | 0);

// tone table: tone[m * 5 + (t + 2)] for t = -2..2
function tones(pal) {
  const T = new Uint32Array(NM * 5);
  const set = (m, dd, d, b, l, ll) => { T[m * 5] = dd; T[m * 5 + 1] = d; T[m * 5 + 2] = b; T[m * 5 + 3] = l; T[m * 5 + 4] = ll; };
  const fam = (m, base, dark) => set(m, dark, mix(base, dark, 0.55), base, litc(base, 0.14), litc(base, 0.3));
  fam(M.hair, pal[C.hair], pal[C.hairD]);
  fam(M.skin, pal[C.skin], pal[C.skinD]);
  fam(M.shirt, pal[C.shirt], pal[C.shirtD]);
  fam(M.shorts, pal[C.shorts], pal[C.shortsD]);
  fam(M.sock, pal[C.sock], pal[C.sockD]);
  fam(M.stripe, pal[C.stripe], mulc(pal[C.stripe], 0.8));
  fam(M.trim, pal[C.trim], mulc(pal[C.trim], 0.8));
  fam(M.glove, pal[C.glove], mulc(pal[C.glove], 0.78));
  const bo = pal[C.boot];
  set(M.boot, mulc(bo, 0.6), bo, litc(bo, 0.1), litc(bo, 0.38), litc(bo, 0.6));
  const w = pack(244, 244, 248);
  set(M.eyeW, mulc(w, 0.8), mulc(w, 0.9), w, w, w);
  const e = pal[C.eye]; set(M.eye, e, e, e, e, e);
  const br = mulc(pal[C.hairD], 0.8); set(M.brow, br, br, br, br, br);
  const mo = mix(pal[C.skinD], pack(150, 50, 50), 0.55); set(M.mouth, mo, mo, mo, mo, mo);
  const d1 = pal[C.dust], d2 = pal[C.dustD]; set(M.dust, d2, d2, d1, d1, d1);
  return T;
}

// ---------------------------------------------------------------- grid
class G {
  constructor(w, h) { this.w = w; this.h = h; this.m = new Uint8Array(w * h); this.t = new Int8Array(w * h); this.l = new Uint8Array(w * h); this.layer = 0; }
  plot(x, y, m, t = 0) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x; this.m[i] = m; this.t[i] = t < -2 ? -2 : t > 2 ? 2 : t; this.l[i] = this.layer;
  }
  rect(x, y, w, h, m, t = 0) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.plot(x + i, y + j, m, t); }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.m[y * this.w + x]; }
}

const LIGHT = [-0.6, -0.8];
const lightTone = (ox, oy) => { const v = ox * LIGHT[0] + oy * LIGHT[1]; return v > 0.5 ? 1 : v < -0.35 ? -1 : 0; };

// Thick polyline with variable radius. fn(t, ox, oy) returns [material, tone] or null.
function stroke(g, pts, rfn, fn) {
  const segs = []; let L = 0, rmax = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], len = Math.hypot(dx, dy);
    segs.push({ x: pts[i][0], y: pts[i][1], dx, dy, len, l0: L }); L += len;
  }
  if (!segs.length) segs.push({ x: pts[0][0], y: pts[0][1], dx: 0, dy: 0, len: 0, l0: 0 });
  const Lt = Math.max(L, 1e-6);
  for (let i = 0; i <= 8; i++) rmax = Math.max(rmax, rfn(i / 8, Lt));
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  for (let y = Math.floor(y0 - rmax - 1); y <= Math.ceil(y1 + rmax + 1); y++) {
    for (let x = Math.floor(x0 - rmax - 1); x <= Math.ceil(x1 + rmax + 1); x++) {
      const px = x + 0.5, py = y + 0.5; let bd = 1e9, bt = 0, bcx = 0, bcy = 0;
      for (const s of segs) {
        let u = s.len > 0 ? ((px - s.x) * s.dx + (py - s.y) * s.dy) / (s.len * s.len) : 0;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        const cx = s.x + s.dx * u, cy = s.y + s.dy * u, d = Math.hypot(px - cx, py - cy);
        if (d < bd) { bd = d; bt = (s.l0 + u * s.len) / Lt; bcx = cx; bcy = cy; }
      }
      const r = rfn(bt, Lt);
      if (bd <= r) {
        const res = fn(bt, (px - bcx) / r, (py - bcy) / r, Lt);
        if (res) g.plot(x, y, res[0], res[1]);
      }
    }
  }
}
function disc(g, cx, cy, r, fn) {
  for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
    const ox = (x + 0.5 - cx) / r, oy = (y + 0.5 - cy) / r;
    if (ox * ox + oy * oy <= 1) { const res = fn(ox, oy); if (res) g.plot(x, y, res[0], res[1]); }
  }
}

// ---------------------------------------------------------------- number font
const DIG = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001010010', '111101111101111', '111101111001111'];

// ---------------------------------------------------------------- heads (12 x 11, facing right)
const SKULL = [[3, 8], [2, 10], [1, 10], [1, 11], [1, 11], [1, 11], [1, 11], [2, 10], [2, 10], [3, 9]]; // rows 1..10 column ranges
const HAIRS = [
  [ // short
    '...hhhhhh...', '..hhHHhhhhh.', '.hhHHhhhhhhh', '.hhhhhhhhhhh', '.hhhhhhhh...', '.hh.........', '.h..........'],
  [ // curly
    '..hhhhhhhh..', '.hHhhHhhhhh.', 'hhHHhhhHhhhh', 'hhhhhhhhhhhh', 'hhhhhhhhhh..', 'hhh.........', 'hh..........', 'h...........'],
  [], // bald
  [ // long
    '...hhhhhh...', '..hhHHhhhhh.', '.hhHHhhhhhhh', 'hhhhhhhhhhhh', 'hhhhhhhhhh..', 'hhh.........', 'hhh.........', 'hh..........', 'hh..........', 'hh..........', 'dh..........'],
  [ // mohawk
    '....hhhh....', '...hHHhhh...', '...hHhhh....', '...hhhh.....', '...hhh......'],
];
function drawHead(g, x0, y0, style) {
  g.layer = 2;
  x0 += 1;
  const P = (x, y, m, t = 0) => g.plot(x0 + x, y0 + y, m, t);
  // neck first (under the chin)
  for (let y = 9; y <= 12; y++) for (let x = 4; x <= 8; x++) P(x, y, M.skin, -1);
  for (let r = 0; r < SKULL.length; r++) {
    const [a, b] = SKULL[r], y = r + 1;
    for (let x = a; x <= b; x++) {
      let t = 0;
      if (y <= 3 && x >= 4) t = 1;
      else if (y >= 9 || x <= 2) t = -1;
      P(x, y, M.skin, t);
    }
  }
  // ear
  P(2, 5, M.skin, -1); P(3, 5, M.skin, -1); P(2, 6, M.skin, -2); P(3, 6, M.skin, -1); P(2, 7, M.skin, -1); P(3, 7, M.skin, -1);
  // face: brow, eye (white + pupil), nose, cheek, mouth, chin shade
  P(7, 4, M.brow); P(8, 4, M.brow); P(9, 4, M.brow); P(10, 4, M.brow);
  P(7, 5, M.eyeW); P(8, 5, M.eye); P(7, 6, M.eyeW); P(8, 6, M.eye);
  P(10, 5, M.eyeW); P(10, 6, M.eyeW); P(11, 5, M.eye); P(11, 6, M.eye);
  P(10, 6, M.skin, 0); P(10, 5, M.skin, 0); P(11, 5, M.skin, 0); P(11, 6, M.skin, 1);
  P(9, 7, M.skin, 1); P(10, 7, M.skin, -1); P(11, 7, M.skin, -1);
  P(8, 8, M.mouth); P(9, 8, M.mouth); P(10, 8, M.skin, -1);
  P(4, 8, M.skin, -1); P(5, 9, M.skin, -1);
  const rows = HAIRS[style];
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < 12; x++) {
    const ch = rows[y][x]; if (ch === '.') continue;
    P(x, y, M.hair, ch === 'H' ? 1 : ch === 'd' ? -1 : 0);
  }
  if (style === 2) { P(5, 1, M.skin, 2); P(6, 1, M.skin, 2); P(5, 2, M.skin, 2); }
  if (style === 4) { for (let y = 4; y < 7; y++) for (let x = 1; x < 3; x++) P(x, y, M.skin, -1); }
  // re-draw the brow so it stays visible over a fringe
  P(7, 4, M.brow); P(8, 4, M.brow); P(9, 4, M.brow);
  g.layer = 0;
}

// ---------------------------------------------------------------- limbs (classic pixel points -> hi-res)
function hiPts(pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const steep = Math.abs(b[1] - a[1]) >= Math.abs(b[0] - a[0]);
  const ox = steep ? 2 : 1, oy = steep ? 1 : 2;
  return pts.map(([x, y]) => [x * 2 + ox, y * 2 + oy]);
}
function boot(g, end, cells, near, gk) {
  const bx = end[0], by = end[1];
  const set = new Set();
  const lay = g.layer;
  for (const [dx, dy] of cells) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) set.add((2 * (bx + dx) + i) + ',' + (2 * (by + dy) + j));
  const sh = near ? 0 : -1;
  g.layer = lay;
  for (const k of set) {
    const [x, y] = k.split(',').map(Number);
    const up = !set.has(x + ',' + (y - 1)), dn = !set.has(x + ',' + (y + 1)), lf = !set.has((x - 1) + ',' + y);
    let t = 0; if (dn) t = -2; else if (!set.has(x + ',' + (y + 2))) t = -1; if (up) t = 2;
    if (up && lf) { continue; }
    g.plot(x, y, M.boot, t + sh);
  }
}
function leg(g, pts, near, bt) {
  const q = hiPts(pts), sh = near ? 0 : -1;
  const lay = g.layer; g.layer = near ? 1 : 0;
  stroke(g, q, (t, L) => t < 0.3 ? 3.0 + 0.6 * t : 2.0, (t, ox, oy, L) => {
    const al = t * L;
    if (t < 0.3) return [M.shorts, lightTone(ox, oy) + sh];
    if (al > L * 0.66 && al < L * 0.66 + 2.2) return [M.stripe, sh];
    if (t < 0.34) return [M.sock, -1 + sh];
    return [M.sock, lightTone(ox, oy) + sh];
  });
  boot(g, pts[pts.length - 1], bt || [[0, 1], [1, 1], [2, 1]], near);
  g.layer = lay;
}
function arm(g, pts, near, gk) {
  const q = hiPts(pts).map(([x, y]) => [x, y - 1.5]), sh = near ? 0 : -1, lay = g.layer; g.layer = near ? 1 : 0;
  stroke(g, q, t => t < 0.42 ? 2.2 : 1.6, (t, ox, oy) => {
    if (t < 0.4) return [M.shirt, lightTone(ox, oy) + sh];
    if (t < 0.5) return [M.trim, sh];
    return [M.skin, lightTone(ox, oy) + sh];
  });
  const e = q[q.length - 1];
  if (gk) {
    disc(g, e[0], e[1], 3.1, (ox, oy) => [M.glove, lightTone(ox, oy) + sh]);
    g.plot(Math.round(e[0] - 0.5) + 1, Math.round(e[1] - 0.5), M.trim, sh - 1); // finger line
  } else disc(g, e[0], e[1], 1.8, (ox, oy) => [M.skin, lightTone(ox, oy) + sh]);
  g.layer = lay;
}

// torso + shorts of an upright figure; returns number rect
function torsoUp(g, o) {
  const L = o.L || 0, B = o.B || 0, T = 7 + B, y0 = T * 2 - 1;
  const xs = j => 2 * (4 + Math.round(L * (3 - (Math.max(0, j - 1) >> 1)) / 3));
  for (let j = 0; j < 9; j++) {
    const x0 = xs(j);
    const a = j === 0 ? 1 : 0, b = j === 0 ? 8 : 9;
    for (let i = a; i <= b; i++) {
      let t = 0;
      if (i <= 1) t = -1; else if (i >= 8 && j < 7) t = 1;
      if (j === 8) t = -1;
      if (j <= 1 && i >= 3 && i <= 7) t = Math.max(t, 1);
      g.plot(x0 + i, y0 + j, M.shirt, t);
    }
    if (j === 0) for (let i = 3; i <= 6; i++) g.plot(x0 + i, y0 + j, M.trim, 0);
    if (j === 1) { g.plot(x0 + 4, y0 + j, M.trim, 0); g.plot(x0 + 5, y0 + j, M.trim, 0); }
  }
  // folds
  g.plot(xs(4) + 3, y0 + 4, M.shirt, -1); g.plot(xs(5) + 3, y0 + 5, M.shirt, -1); g.plot(xs(6) + 4, y0 + 6, M.shirt, -1); g.plot(xs(6) + 5, y0 + 6, M.shirt, -1);
  g.plot(xs(7) + 7, y0 + 7, M.shirt, -1); g.plot(xs(3) + 7, y0 + 3, M.shirt, 1);
  // shorts
  const sy = T * 2 + 8;
  for (let j = 0; j < 4; j++) for (let i = 0; i < 10; i++) g.plot(8 + i, sy + j, M.shorts, i <= 1 ? -1 : (i >= 8 && j < 2 ? 1 : (j === 3 ? -1 : 0)));
  g.plot(13, sy + 1, M.shorts, -1); g.plot(13, sy + 2, M.shorts, -1); g.plot(12, sy, M.shorts, -1);
  return { x: xs(4), y: y0 + 2, w: 10 };
}

function renderUp(P, ctx) {
  const o = P.spec.o, g = new G(28, 36), gk = ctx.gk;
  if (o.fa) arm(g, o.fa, false, gk);
  if (o.fl) leg(g, o.fl, false, o.fb);
  const tr = torsoUp(g, o);
  const [hx, hy] = P.head;
  drawHead(g, hx * 2, hy * 2, ctx.hair);
  if (o.nl) leg(g, o.nl, true, o.nb);
  if (o.na) arm(g, o.na, true, gk);
  g.num = tr;
  return g;
}

function torsoH(g, tx, ty) {
  for (let j = 0; j < 8; j++) for (let i = 0; i < 10; i++) {
    if ((j === 0 || j === 7) && (i === 0 || i === 9)) continue;
    let t = j <= 1 ? 1 : j >= 6 ? -1 : 0;
    if (i <= 1) t = Math.min(t, 0);
    g.plot(tx * 2 + i, ty * 2 + j, M.shirt, t);
  }
  for (let j = 1; j < 7; j++) g.plot(tx * 2 + 9, ty * 2 + j, M.trim, 0);
  g.plot(tx * 2 + 4, ty * 2 + 5, M.shirt, -1); g.plot(tx * 2 + 5, ty * 2 + 6, M.shirt, -1);
  return { x: tx * 2, y: ty * 2 + 1, w: 10 };
}
function shortsH(g, sx, sy) {
  for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) g.plot(sx * 2 + i, sy * 2 + j, M.shorts, j <= 1 ? 1 : j >= 6 ? -1 : (i === 0 ? -1 : 0));
}
function renderH(P, ctx) {
  const o = P.spec.o, g = new G(48, 28), gk = ctx.gk;
  if (o.fa) arm(g, o.fa, false, gk);
  if (o.fl) leg(g, o.fl, false, o.fb);
  const tr = torsoH(g, o.torso[0], o.torso[1]);
  shortsH(g, o.shorts[0], o.shorts[1]);
  drawHead(g, o.head[0] * 2, o.head[1] * 2, ctx.hair);
  if (o.nl) leg(g, o.nl, true, o.nb);
  if (o.na) arm(g, o.na, true, gk);
  g.num = tr;
  if (P.spec.dustPts) P.spec.dustPts.forEach(([x, y], i) => { g.layer = 0; g.rect(x * 2, y * 2, 2, 2, M.dust, i % 2 ? -1 : 0); g.dust = true; });
  return g;
}
function renderSit(P, ctx) {
  const g = new G(28, 36), gk = ctx.gk;
  arm(g, [[6, 13], [9, 14], [10, 15]], false, gk);
  leg(g, [[5, 15], [8, 14], [10, 15]], false, [[0, 1], [1, 1]]);
  for (let j = 0; j < 8; j++) {
    const x0 = j < 4 ? 10 : 8;
    for (let i = 0; i < 10; i++) g.plot(x0 + i, 24 + j, M.shirt, i <= 1 ? -1 : j === 7 ? -1 : i >= 8 ? 1 : 0);
  }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) g.plot(8 + i, 30 + j, M.shorts, i <= 1 || j === 3 ? -1 : 0);
  const num = { x: 9, y: 25, w: 10 };
  drawHead(g, 8, 12, ctx.hair);
  leg(g, [[5, 16], [9, 16], [11, 15]], true, [[0, 1], [1, 1]]);
  arm(g, [[7, 13], [8, 15], [8, 16]], true, gk);
  g.num = num;
  return g;
}

// ---------------------------------------------------------------- colour compose
function compose(g, T, mirror, numStr) {
  const { w, h } = g;
  const m = mirror ? new Uint8Array(w * h) : g.m, t = mirror ? new Int8Array(w * h) : g.t, l = mirror ? new Uint8Array(w * h) : g.l;
  if (mirror) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const a = y * w + x, b = y * w + (w - 1 - x); m[a] = g.m[b]; t[a] = g.t[b]; l[a] = g.l[b]; }
  // number (painted after mirroring so it stays readable) only over shirt pixels
  if (numStr && g.num) {
    const nw = numStr.length * 4 - 1, nx = g.num.x + 1, ny = g.num.y;
    for (let d = 0; d < numStr.length; d++) {
      const gl = DIG[numStr.charCodeAt(d) - 48];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (gl[j * 3 + i] === '1') {
        const x = nx + d * 4 + i, y = ny + j;
        const xx = mirror ? w - 1 - x : x;
        if (xx < 0 || xx >= w || y < 0 || y >= h) continue;
        const idx = y * w + xx;
        if (m[idx] === M.shirt) { m[idx] = M.trim; t[idx] = 0; }
      }
    }
  }
  const col = new Uint32Array(w * h);
  for (let i = 0; i < w * h; i++) if (m[i]) col[i] = T[m[i] * 5 + t[i] + 2];
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i]) {
      let c = col[i];
      const li = l[i];
      if (li && m[i] !== M.dust) { // darker contour where a front part meets a part behind it
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
        for (const q of nb) if (q >= 0 && m[q] && l[q] !== li && m[q] !== M.dust) { c = mulc(c, 0.62); break; }
      }
      out[i] = c; continue;
    }
    // outline from the darkened colour of an adjacent opaque pixel
    let q = -1;
    if (y > 0 && m[i - w] && m[i - w] !== M.dust) q = i - w;
    else if (x > 0 && m[i - 1] && m[i - 1] !== M.dust) q = i - 1;
    else if (x < w - 1 && m[i + 1] && m[i + 1] !== M.dust) q = i + 1;
    else if (y < h - 1 && m[i + w] && m[i + w] !== M.dust) q = i + w;
    if (q >= 0) { const c = col[q]; out[i] = pack(((c & 255) * 0.33 + 6) | 0, (((c >> 8) & 255) * 0.33 + 7) | 0, (((c >> 16) & 255) * 0.36 + 12) | 0); }
  }
  return out;
}

// ---------------------------------------------------------------- sprite containers
function metaFor(S) {
  return FRAME_NAMES.map(n => {
    const f = FRAMES[n];
    return { id: f.id, name: n, w: f.w * S, h: f.h * S, ax: f.ax * S + (S - 1), gy: f.gy * S + (S - 1), lift: f.lift * S, sh: [f.sh[0] * S, f.sh[1] * S] };
  });
}
export const META2 = metaFor(2);

const detailedCache = new Map(), smoothCache = new Map();

// Detailed sprites: frames are rasterised on first use.
export function detailedSprites(kitIdx, gk, playerIdx, num) {
  const key = kitIdx + ',' + (gk ? 1 : 0) + ',' + playerIdx + ',' + num;
  let s = detailedCache.get(key); if (s) return s;
  const pal = new Uint32Array(24); makePalette(pal, kitIdx, gk, playerIdx);
  const T = tones(pal), ctx = { gk, hair: hairStyleFor(playerIdx) };
  const numStr = String(gk ? 1 : Math.max(0, Math.min(99, num | 0)));
  const R = { up: renderUp, horiz: renderH, sit: renderSit };
  const px = new Array(FRAME_NAMES.length).fill(null), pxM = new Array(FRAME_NAMES.length).fill(null);
  const grids = new Array(FRAME_NAMES.length).fill(null);
  s = {
    S: 2, premirror: true, meta: META2,
    frame(id, mirror) {
      if (!grids[id]) grids[id] = R[FRAME_SPECS[FRAME_NAMES[id]].spec.k](FRAME_SPECS[FRAME_NAMES[id]], ctx);
      const arr = mirror ? pxM : px;
      return arr[id] || (arr[id] = compose(grids[id], T, mirror, numStr));
    },
  };
  detailedCache.set(key, s);
  return s;
}

// ---- smooth: Scale2x applied twice, box-filtered back down to 2x with soft alpha edges, plus gentle shading
function scale2x(src, w, h) {
  const dw = w * 2, dst = new Uint32Array(dw * h * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const P = src[y * w + x];
    const A = y > 0 ? src[(y - 1) * w + x] : 0, B = x < w - 1 ? src[y * w + x + 1] : 0, Cc = x > 0 ? src[y * w + x - 1] : 0, D = y < h - 1 ? src[(y + 1) * w + x] : 0;
    let e0 = P, e1 = P, e2 = P, e3 = P;
    if (Cc === A && Cc !== D && A !== B) e0 = A;
    if (A === B && A !== Cc && B !== D) e1 = B;
    if (D === Cc && D !== B && Cc !== A) e2 = Cc;
    if (B === D && B !== A && D !== Cc) e3 = D;
    const o = y * 2 * dw + x * 2;
    dst[o] = e0; dst[o + 1] = e1; dst[o + dw] = e2; dst[o + dw + 1] = e3;
  }
  return dst;
}
function smoothFrame(px, w, h) {
  const a = scale2x(px, w, h), b = scale2x(a, w * 2, h * 2), bw = w * 4;
  const W = w * 2, H = h * 2, out = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, bl = 0, n = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const c = b[(y * 2 + j) * bw + x * 2 + i];
      if (c) { r += c & 255; g += (c >> 8) & 255; bl += (c >> 16) & 255; n++; }
    }
    if (!n) continue;
    r /= n; g /= n; bl /= n;
    // gentle light: lighter towards the top-left, darker towards the bottom; rim light on the upper edge
    const up = y > 0 ? out[(y - 1) * W + x] : 0;
    let f = 1.07 - 0.16 * (y / H) + (x < W / 2 ? 0.02 : -0.02);
    const edgeTop = !up;
    if (edgeTop && n === 4) f += 0.06;
    out[y * W + x] = ((n * 63.75) << 24 | (Math.min(255, bl * f) << 16) | (Math.min(255, g * f) << 8) | Math.min(255, r * f)) >>> 0;
  }
  return out;
}
// replace the near-black classic outline by a dark tint of the adjacent fill colour (softer, rounder look)
const OUTLINE_C = pack(18, 20, 28);
function softOutline(src, w, h) {
  const out = Uint32Array.from(src);
  const fill = i => src[i] !== 0 && src[i] !== OUTLINE_C;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (src[i] !== OUTLINE_C) continue;
    let q = -1;
    if (y < h - 1 && fill(i + w)) q = i + w; else if (x < w - 1 && fill(i + 1)) q = i + 1; else if (x > 0 && fill(i - 1)) q = i - 1; else if (y > 0 && fill(i - w)) q = i - w;
    if (q >= 0) { const c = src[q]; out[i] = pack(((c & 255) * 0.42 + 8) | 0, (((c >> 8) & 255) * 0.42 + 8) | 0, (((c >> 16) & 255) * 0.45 + 14) | 0); }
  }
  return out;
}
export function smoothSprites(kitIdx, gk, playerIdx) {
  const key = kitIdx + ',' + (gk ? 1 : 0) + ',' + playerIdx;
  let s = smoothCache.get(key); if (s) return s;
  const base = bakePlayer(kitIdx, gk, playerIdx), px = new Array(FRAME_NAMES.length).fill(null);
  s = {
    S: 2, premirror: false, meta: META2,
    frame(id) {
      if (px[id]) return px[id];
      const f = FRAMES[FRAME_NAMES[id]];
      return (px[id] = smoothFrame(softOutline(base.px[id], f.w, f.h), f.w, f.h));
    },
  };
  smoothCache.set(key, s);
  return s;
}

export function clearSpriteCaches() { detailedCache.clear(); smoothCache.clear(); }

// ---------------------------------------------------------------- drawing
// Generic blit with alpha. Works on any buffer size (so it can draw previews). sprite container: classic wrapper allowed (S = 1).
export function drawSprite(buf, bw, bh, sx, sy, id, spr, mirror, anim, animTime, sprint) {
  const S = spr.S, fr = spr.meta[id], BK = 0xff000000, dir = mirror ? -1 : 1;
  const pm = (x, y, c, a) => {
    if (x < 0 || x >= bw || y < 0 || y >= bh) return;
    const i = y * bw + x, d = buf[i];
    const dr = d & 255, dg = (d >> 8) & 255, db = (d >> 16) & 255;
    buf[i] = 0xff000000 | (((db + ((((c >> 16) & 255) - db) * a)) | 0) << 16) | (((dg + ((((c >> 8) & 255) - dg) * a)) | 0) << 8) | ((dr + (((c & 255) - dr) * a)) | 0);
  };
  const hw = fr.sh[1], cx = sx + dir * fr.sh[0];
  for (let i = -hw; i <= hw; i++) {
    const e = Math.abs(i) / (hw + 1);
    for (let k = 0; k < S; k++) {
      pm(cx + i, sy + 1 + k, BK, 0.34 * (1 - e * e * 0.6));
      if (Math.abs(i) < hw - S) pm(cx + i, sy - k, BK, 0.16);
    }
  }
  if (sprint && anim === 'run') {
    const k = Math.floor(animTime * 10) % 3, DU = pack(206, 190, 150);
    pm(sx - dir * (5 + k * 2) * S, sy - k * S, DU, 0.5 - k * 0.12);
    pm(sx - dir * (7 + k * 2) * S, sy - (k + 1) * S, DU, 0.3 - k * 0.07);
    if (S > 1) { pm(sx - dir * (5 + k * 2) * S + 1, sy - k * S, DU, 0.4 - k * 0.1); pm(sx - dir * (5 + k * 2) * S, sy - k * S - 1, DU, 0.4 - k * 0.1); }
  }
  const w = fr.w, h = fr.h, d = spr.frame(id, mirror);
  const pre = spr.premirror;
  const mir = mirror && !pre;
  const x0 = pre ? (mirror ? sx - (w - 1 - fr.ax) : sx - fr.ax) : (mir ? sx + fr.ax : sx - fr.ax), y0 = sy - fr.gy - fr.lift;
  for (let ry = 0; ry < h; ry++) {
    const yy = y0 + ry; if (yy < 0 || yy >= bh) continue;
    const row = ry * w, brow = yy * bw;
    for (let rx = 0; rx < w; rx++) {
      const c = d[row + rx]; if (c === 0) continue;
      const x = mir ? x0 - rx : x0 + rx;
      if (x < 0 || x >= bw) continue;
      const al = c >>> 24;
      if (al === 255) buf[brow + x] = c; else if (al > 8) pm(x, yy, c, al / 255);
    }
  }
}

// Wrap a classic bakePlayer() result so drawSprite can draw it (used by previews).
export function classicSprites(kitIdx, gk, playerIdx) {
  const b = bakePlayer(kitIdx, gk, playerIdx);
  const meta = FRAME_NAMES.map(n => FRAMES[n]);
  return { S: 1, premirror: false, meta, frame: id => b.px[id] };
}

// ---------------------------------------------------------------- ball
const BW_ = pack(250, 250, 252);
export function drawBallHi(buf, gx, gy, bx, by, bz, S, soft) {
  // gx,gy: ground point; bx,by: ball centre (canvas px)
  const sa = 0.4 * Math.max(0.35, 1 - bz * 0.12), sw = (bz > 2.5 ? 2 : 1) * S + 1;
  for (let k = 0; k < S; k++) for (let i = -sw; i <= sw; i++) putA(buf, gx + i, gy + k - (S > 1 ? 1 : 0), 0xff000000, sa * (1 - Math.abs(i) / (sw + 2) * 0.5));
  const r = 1.9 * S;
  for (let y = Math.floor(-r - 1); y <= Math.ceil(r + 1); y++) for (let x = Math.floor(-r - 1); x <= Math.ceil(r + 1); x++) {
    const ox = (x + 0.5) / r, oy = (y + 0.5) / r, d2 = ox * ox + oy * oy;
    if (d2 > 1.02) continue;
    const v = -(ox * 0.55 + oy * 0.75); // light from the top-left
    let c;
    if (d2 > 0.8) c = pack(70, 74, 90);
    else {
      let l = 0.86 + 0.18 * v;
      c = pack(Math.min(255, 250 * l) | 0, Math.min(255, 250 * l) | 0, Math.min(255, 255 * l) | 0);
      // black patches
      const px = ox * 6, py = oy * 6;
      if ((Math.abs(px) + Math.abs(py) < 1.7) || (Math.abs(px - 2.8) + Math.abs(py + 2.6) < 1.3) || (Math.abs(px + 2.9) + Math.abs(py - 2.4) < 1.3)) c = pack(40 + 14 * v, 42 + 14 * v, 52 + 14 * v);
    }
    put(buf, bx + x, by + y, c);
  }
}
