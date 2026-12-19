// Penalty view sprites: front and back view striker / keeper, drawn procedurally as pixel art.
// A figure is a small rig (meters, origin on the ground under the body) rasterised with distance tests into a
// Uint32 buffer (no antialiasing), outlined, then cached per (kit, view, pose, size).
import { kitAt, hexToRgb } from '../render/kits.js';

const pk = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r);
export const hex = h => { const c = hexToRgb(h); return pk(c[0], c[1], c[2]); };
const shade = (c, f) => pk(Math.min(255, ((c & 255) * f) | 0), Math.min(255, (((c >> 8) & 255) * f) | 0), Math.min(255, (((c >> 16) & 255) * f) | 0));
const OUT = pk(14, 18, 24), BOOT = pk(24, 24, 28), WHITE = pk(244, 247, 242), GLOVE = pk(240, 244, 236), GLOVE2 = pk(150, 160, 170);
const SKINS = ['#f1c39b', '#d9a577', '#c68a5a', '#8a5a3a'].map(hex);
const HAIRS = ['#2a1a10', '#6b3b1a', '#d8a838', '#141414', '#9a4a22'].map(hex);

// --------------------------------------------------------------- rasteriser
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l > 0 ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t - px, qy = ay + dy * t - py;
  return qx * qx + qy * qy;
}
function fillOp(d, W, H, o, grow) {
  let x0, x1, y0, y1;
  if (o.t === 0) { // capsule
    const r = o.r + grow;
    x0 = Math.min(o.ax, o.bx) - r; x1 = Math.max(o.ax, o.bx) + r; y0 = Math.min(o.ay, o.by) - r; y1 = Math.max(o.ay, o.by) + r;
  } else if (o.t === 1) { // ellipse
    x0 = o.cx - o.rx - grow; x1 = o.cx + o.rx + grow; y0 = o.cy - o.ry - grow; y1 = o.cy + o.ry + grow;
  } else {
    x0 = y0 = 1e9; x1 = y1 = -1e9;
    for (let i = 0; i < o.p.length; i += 2) { x0 = Math.min(x0, o.p[i]); x1 = Math.max(x1, o.p[i]); y0 = Math.min(y0, o.p[i + 1]); y1 = Math.max(y1, o.p[i + 1]); }
    x0 -= grow; x1 += grow; y0 -= grow; y1 += grow;
  }
  x0 = Math.max(0, Math.floor(x0)); x1 = Math.min(W - 1, Math.ceil(x1));
  y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(H - 1, Math.ceil(y1));
  const col = grow > 0 ? OUT : o.c;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      let ins = false;
      if (o.t === 0) { const r = o.r + grow; ins = segDist2(px, py, o.ax, o.ay, o.bx, o.by) <= r * r; }
      else if (o.t === 1) { const u = (px - o.cx) / (o.rx + grow), v = (py - o.cy) / (o.ry + grow); ins = u * u + v * v <= 1; }
      else {
        const p = o.p, n = p.length; let pos = 0, neg = 0;
        for (let i = 0; i < n; i += 2) {
          const j = (i + 2) % n;
          const cr = (p[j] - p[i]) * (py - p[i + 1]) - (p[j + 1] - p[i + 1]) * (px - p[i]);
          if (cr > 0) pos++; else if (cr < 0) neg++;
        }
        ins = pos === 0 || neg === 0;
        if (!ins && grow > 0) {
          for (let i = 0; i < n; i += 2) { const j = (i + 2) % n; if (segDist2(px, py, p[i], p[i + 1], p[j], p[j + 1]) <= grow * grow) { ins = true; break; } }
        }
      }
      if (ins) d[y * W + x] = col;
    }
  }
}

// --------------------------------------------------------------- poses
// pose: { hipY, rot, big, lean, headDy, headDx, mouth, legs:[{fx,fy,kx}x2], arms:[{hx,hy,ex}x2] }  (meters, screen right = +x, before rot/mirror)
// legs[0] is on the screen left. arms hx,hy are the hand position relative to the shoulder.
const leg = (fx = 0, fy = 0, kx = 0) => ({ fx, fy, kx });
const arm = (hx, hy, ex = 0) => ({ hx, hy, ex });
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = t => 1 - (1 - t) * (1 - t);

const stand = () => ({ hipY: 0.95, rot: 0, big: false, lean: 0, headDy: 0, headDx: 0, mouth: 0, legs: [leg(0, 0, -0.01), leg(0, 0, 0.01)], arms: [arm(-0.06, -0.58, -0.04), arm(0.06, -0.58, 0.04)] });
const ready = () => ({ hipY: 0.8, rot: 0, big: false, lean: 0, headDy: -0.03, headDx: 0, mouth: 0, legs: [leg(-0.2, 0, -0.1), leg(0.2, 0, 0.1)], arms: [arm(-0.36, -0.40, -0.2), arm(0.36, -0.40, 0.2)] });
const stretched = hipY => ({ hipY, rot: 0, big: true, lean: 0, headDy: 0.02, headDx: 0, mouth: 1, legs: [leg(-0.02, hipY - 0.93 - 0.02, 0), leg(0.12, hipY - 0.93 - 0.02, 0.02)], arms: [arm(-0.1, 0.78, -0.03), arm(0.1, 0.78, 0.03)] });

function lerpPose(a, b, t) {
  const o = { hipY: lerp(a.hipY, b.hipY, t), rot: lerp(a.rot, b.rot, t), big: a.big || b.big, lean: lerp(a.lean, b.lean, t), headDy: lerp(a.headDy, b.headDy, t), headDx: lerp(a.headDx, b.headDx, t), mouth: t > 0.5 ? b.mouth : a.mouth, legs: [], arms: [] };
  for (let i = 0; i < 2; i++) {
    o.legs.push({ fx: lerp(a.legs[i].fx, b.legs[i].fx, t), fy: lerp(a.legs[i].fy, b.legs[i].fy, t), kx: lerp(a.legs[i].kx, b.legs[i].kx, t) });
    o.arms.push({ hx: lerp(a.arms[i].hx, b.arms[i].hx, t), hy: lerp(a.arms[i].hy, b.arms[i].hy, t), ex: lerp(a.arms[i].ex, b.arms[i].ex, t) });
  }
  return o;
}

export const DIVE_REACH = 2.0; // keep in step with js/pen/shootout.js (DIVE_FULL 0.5 s, DIVE_DOWN 0.9 s)
export const rotForDy = dy => 1.5 - clamp01((dy - 0.4) / 1.5) * 0.65;
// hip centre lateral offset (world metres, in the dive direction) at full stretch so that the hands reach DIVE_REACH
export const hipReach = dy => DIVE_REACH - 1.3 * Math.sin(rotForDy(dy));
const hipHeightFor = dy => Math.max(0.3, dy - 1.3 * Math.cos(rotForDy(dy)));

// Pose of a keeper. name from P.kp.pose, dt seconds since dive start. returns { pose, lat (hip lateral offset 0..1 of reach), }
export function keeperPose(name, dy, dt, frame, time) {
  if (name === 'dive' || name === 'down' || name === 'jump') {
    if (dy == null) dy = 1.1;
    if (name === 'jump') {
      const p = clamp01(dt / 0.8), up = Math.sin(Math.PI * p);
      const q = lerpPose(ready(), stretched(0.95), clamp01(dt / 0.25));
      q.hipY = 0.8 + 0.75 * up; q.rot = 0;
      // legs together under the body
      q.legs[0].fy = q.legs[1].fy = Math.max(0, (q.hipY - 0.93) * clamp01(dt / 0.25));
      return { pose: q, lat: 0, key: 'j' + Math.round(clamp01(dt / 0.25) * 4) + (up > 0.5 ? 'u' : 'd') };
    }
    const hh = hipHeightFor(dy), rot = rotForDy(dy);
    const full = stretched(hh); full.rot = rot;
    if (name === 'dive') {
      const e = ease(clamp01(dt / 0.5));
      const q = lerpPose(ready(), full, e); q.big = true;
      return { pose: q, lat: e, key: 'd' + Math.round(e * 10) + 'y' + Math.round(dy * 5) };
    }
    const f2 = stretched(0.2); f2.rot = 1.5; f2.mouth = 0;
    const e = ease(clamp01((dt - 0.5) / 0.4));
    const q = lerpPose(full, f2, e); q.big = true;
    return { pose: q, lat: 1, key: 'n' + Math.round(e * 6) + 'y' + Math.round(dy * 5) };
  }
  if (name === 'celebrate') {
    const b = Math.floor(time * 6) & 1, q = ready();
    q.hipY = 0.95 + (b ? 0.12 : 0.02); q.legs = [leg(-0.1, b ? 0.1 : 0, 0), leg(0.1, b ? 0.1 : 0, 0)];
    q.arms = [arm(-0.4, 0.62 + b * 0.05, -0.15), arm(0.4, 0.62 + b * 0.05, 0.15)]; q.mouth = 1; q.big = true;
    return { pose: q, lat: 0, key: 'c' + b };
  }
  if (name === 'sad') {
    const q = stand(); q.hipY = 0.92; q.lean = 0.0; q.headDy = -0.1; q.arms = [arm(-0.1, -0.55, -0.08), arm(0.1, -0.55, 0.08)]; q.legs = [leg(-0.04, 0, 0), leg(0.04, 0, 0)];
    return { pose: q, lat: 0, key: 's' };
  }
  // ready / shuffle
  const q = ready();
  const sh = frame; // -1 none, else 0..3
  if (sh >= 0) {
    const s = sh & 1 ? 1 : -1, hop = (sh === 1 || sh === 3) ? 0.04 : 0;
    q.legs[0].fx += 0.05 * s; q.legs[1].fx += 0.05 * s; q.legs[sh < 2 ? 0 : 1].fy = hop * 2;
    q.hipY += hop; q.lean = 0.03 * s;
  } else {
    const b = Math.floor(time * 3) & 1; q.arms[0].hy += b * 0.03; q.arms[1].hy += b * 0.03; q.hipY += b * 0.01;
  }
  return { pose: q, lat: 0, key: 'r' + sh + (sh < 0 ? (Math.floor(time * 3) & 1) : '') };
}

// Pose of a striker. name from P.st.pose. frame: run frame 0..3 / kick frame 0..1
export function strikerPose(name, frame, time) {
  if (name === 'run') {
    const f = frame & 3, q = stand();
    const ph = f / 4 * Math.PI * 2, s = Math.sin(ph), c = Math.cos(ph);
    q.hipY = 0.95 + (f & 1 ? 0.0 : 0.05); q.lean = 0.01;
    // alternate legs: one lifts and bends, the other pushes off
    const L = Math.max(0, s), R = Math.max(0, -s);
    q.legs = [leg(-0.03 + 0.04 * s, L * 0.32, -0.04), leg(0.03 + 0.04 * s, R * 0.32, 0.04)];
    q.arms = [arm(-0.16, -0.5 + 0.24 * Math.max(0, -s), -0.1), arm(0.16, -0.5 + 0.24 * Math.max(0, s), 0.1)];
    return { pose: q, key: 'r' + f };
  }
  if (name === 'kick') {
    const f = frame ? 1 : 0, q = stand();
    q.legs = [leg(0, 0, 0), f ? leg(0.1, 0.55, 0.14) : leg(0.2, 0.18, 0.14)];
    if (f) q.hipY = 0.99;
    q.arms = [arm(-0.55, -0.1, -0.2), arm(0.4, -0.35, 0.2)]; q.lean = f ? -0.04 : 0.05; q.big = false;
    return { pose: q, key: 'k' + f };
  }
  if (name === 'celebrate') {
    const b = Math.floor(time * 6) & 1, q = stand();
    q.hipY = 0.95 + (b ? 0.14 : 0.02); q.legs = [leg(-0.1, b ? 0.12 : 0, 0), leg(0.1, b ? 0.12 : 0, 0)];
    q.arms = [arm(-0.42, 0.66, -0.12), arm(0.42, 0.66 + b * 0.05, 0.12)]; q.mouth = 1; q.big = true;
    return { pose: q, key: 'c' + b };
  }
  if (name === 'sad') {
    const q = stand(); q.hipY = 0.92; q.headDy = -0.1; q.arms = [arm(-0.1, -0.52, -0.08), arm(0.1, -0.52, 0.08)];
    return { pose: q, key: 's' };
  }
  const b = Math.floor(time * 2) & 1, q = stand(); q.hipY = 0.95 + b * 0.008;
  q.legs = [leg(-0.04, 0, 0), leg(0.04, 0, 0)];
  return { pose: q, key: 'st' + b };
}

// --------------------------------------------------------------- figure rig -> ops
const cache = new Map();
let cacheN = 0;

function look(kind, kit, team) {
  const k = kitAt(kit), t = team | 0;
  const skin = SKINS[(t * 2 + (kind === 'gk' ? 1 : 0)) % SKINS.length], hair = HAIRS[(t * 3 + (kind === 'gk' ? 2 : 0) + 1) % HAIRS.length];
  if (kind === 'gk') return { shirt: hex(k.gkShirt), shade: hex(k.gkShade), shorts: hex('#14204a'), socks: hex(k.gkShade), sleeve: hex(k.gkShade), skin, hair, glove: true, num: '1', name: 'ZOFF' };
  return { shirt: hex(k.shirt), shade: hex(k.shade), shorts: hex(k.shorts), socks: hex(k.socks), sleeve: hex(k.shade), skin, hair, glove: false, num: '9', name: 'BELLO' };
}

const DIG = { 1: ['010', '110', '010', '010', '111'], 9: ['111', '101', '111', '001', '111'] };
// 3x5 letters for shirt names (back view, detailed styles)
const NG = {
  B: '110101110101110', E: '111100110100111', L: '100100100100111', O: '111101101101111', Z: '111001010100111', F: '111100110100100',
};

// css colour of a packed ABGR colour (cached)
const cssCache = new Map();
export function colorCss(c) {
  let s = cssCache.get(c);
  if (!s) { s = 'rgb(' + (c & 255) + ',' + ((c >> 8) & 255) + ',' + ((c >> 16) & 255) + ')'; cssCache.set(c, s); }
  return s;
}
export { shade as shadeColor };

// Builds the drawing ops of a figure (pixel coordinates, origin top-left of a W x H box, ground anchor ax, ay).
// ops: { t:0 capsule | 1 ellipse | 2 polygon, c: packed colour, o: 1 if it gets an outline }
export function buildFigureOps(kind, view, kit, team, ps, ppm, mirror, hi) {
  const big = ps.big;
  const xr = big ? 1.55 : 0.85, yTop = big ? 3.2 : 2.3, yBot = big ? 0.45 : 0.12;
  const W = Math.ceil(xr * 2 * ppm), H = Math.ceil((yTop + yBot) * ppm);
  const ax = Math.round(xr * ppm), ay = Math.round(yTop * ppm);
  const L = look(kind, kit, team), front = view === 'F';
  const ops = [];
  const cs = Math.cos(ps.rot), sn = Math.sin(ps.rot), sgn = mirror ? -1 : 1, pivot = ps.hipY;
  const X = (x, y) => (sgn * (x * cs + (y - pivot) * sn)) * ppm + ax;
  const Y = (x, y) => ay - (pivot + (y - pivot) * cs - x * sn) * ppm;
  const R = r => Math.max(r * ppm, 1.0);
  const cap = (x0, y0, x1, y1, r, c, o = 1) => ops.push({ t: 0, ax: X(x0, y0), ay: Y(x0, y0), bx: X(x1, y1), by: Y(x1, y1), r: R(r), c, o });
  const ell = (x, y, rx, ry, c, o = 1) => ops.push({ t: 1, cx: X(x, y), cy: Y(x, y), rx: R(rx), ry: Math.max(ry * ppm, 1.0), c, o });
  const poly = (pts, c, o = 1) => { const p = []; for (let i = 0; i < pts.length; i += 2) p.push(X(pts[i], pts[i + 1]), Y(pts[i], pts[i + 1])); ops.push({ t: 2, p, c, o }); };
  const hy = ps.hipY;

  // legs
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1, lg = ps.legs[i];
    const hx0 = s * 0.1, hy0 = hy - 0.03;
    const fx = s * 0.12 + lg.fx, fy = lg.fy + 0.07;
    const kx = (hx0 + fx) / 2 + lg.kx, ky = (hy0 + fy) / 2 + 0.02;
    cap(hx0, hy0, kx, ky, 0.088, L.skin);
    cap(kx, ky, fx, fy, 0.066, L.socks);
    ell(fx, fy - 0.03, 0.085, 0.05, BOOT);
    cap(hx0, hy0, hx0 + (kx - hx0) * 0.5, hy0 + (ky - hy0) * 0.5, 0.105, L.shorts);
  }
  // torso + shorts block
  const shy = hy + 0.56, wy = hy + 0.06;
  poly([-0.215 + ps.lean, shy, 0.215 + ps.lean, shy, 0.155, wy, -0.155, wy], L.shirt);
  poly([0.07 + ps.lean * 0.7, shy, 0.215 + ps.lean, shy, 0.155, wy, 0.1, wy], L.shade, 0);
  poly([-0.165, hy + 0.1, 0.165, hy + 0.1, 0.18, hy - 0.1, -0.18, hy - 0.1], L.shorts);
  if (!front && hi && ppm >= 26) {
    // number on the back (and a name above it when it fits)
    const g = DIG[L.num], cell = Math.max(1, Math.round(ppm * 0.045)) / ppm;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r][c] === '1') {
      const x = (c - 1) * cell + ps.lean * 0.6, y = shy - 0.1 - r * cell;
      poly([x - cell / 2, y + cell / 2, x + cell / 2, y + cell / 2, x + cell / 2, y - cell / 2, x - cell / 2, y - cell / 2], WHITE, 0);
    }
    const nm = L.name, nc = 1 / ppm, nw = (nm.length * 4 - 1) * nc;
    if (nw <= 0.34 && !big) {
      const x0 = -nw / 2 + ps.lean * 0.6, ny = shy - 0.045;
      for (let li = 0; li < nm.length; li++) {
        const gl = NG[nm[li]]; if (!gl) continue;
        for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (gl[r * 3 + c] === '1') {
          const x = x0 + (li * 4 + c) * nc + nc / 2, y = ny - r * nc;
          poly([x - nc / 2, y + nc / 2, x + nc / 2, y + nc / 2, x + nc / 2, y - nc / 2, x - nc / 2, y - nc / 2], WHITE, 0);
        }
      }
    }
  }
  if (front && L.glove) { // keeper badge line
    poly([-0.12, shy - 0.1, 0.12, shy - 0.1, 0.12, shy - 0.13, -0.12, shy - 0.13], L.shade, 0);
  }
  // arms
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1, a = ps.arms[i];
    const sx = s * 0.225 + ps.lean, sy = hy + 0.5;
    const hx = sx + a.hx, hyy = sy + a.hy;
    const ex = (sx + hx) / 2 + a.ex, ey = (sy + hyy) / 2 - 0.02;
    cap(sx, sy, ex, ey, 0.062, L.sleeve);
    cap(ex, ey, hx, hyy, 0.05, L.glove ? L.sleeve : L.skin);
    if (L.glove) { ell(hx, hyy, 0.085, 0.09, GLOVE); if (hi) ell(hx + s * 0.015, hyy - 0.01, 0.035, 0.04, GLOVE2, 0); }
    else ell(hx, hyy, 0.052, 0.052, L.skin);
  }
  // neck + head
  const hcx = ps.headDx, hcy = hy + 0.745 + ps.headDy;
  cap(0, shy - 0.02, hcx * 0.5, hcy - 0.05, 0.06, L.skin);
  const hr = 0.118;
  if (front) {
    ell(hcx, hcy, hr, hr * 1.04, L.skin);
    ell(hcx, hcy + 0.065, hr * 1.02, hr * 0.62, L.hair, 0);
    ell(hcx, hcy - 0.02, hr * 0.86, hr * 0.78, L.skin, 0);
    if (hi && ppm >= 24) {
      const e = Math.max(0.5, ppm * 0.02) / ppm;
      ell(hcx - 0.045, hcy - 0.005, e * 1.2, e * 1.6, OUT, 0); ell(hcx + 0.045, hcy - 0.005, e * 1.2, e * 1.6, OUT, 0);
      if (ps.mouth) ell(hcx, hcy - 0.065, 0.04, 0.025, pk(150, 40, 40), 0);
      else ell(hcx, hcy - 0.065, 0.028, e, shade(L.skin, 0.7), 0);
    } else if (ps.mouth && ppm >= 16) ell(hcx, hcy - 0.055, 0.03, 0.02, pk(150, 40, 40), 0);
    if (ps.headDy < -0.05) ell(hcx, hcy + 0.05, hr * 1.02, hr * 0.8, L.hair, 0);
  } else {
    ell(hcx, hcy, hr, hr * 1.04, L.skin);
    ell(hcx, hcy + 0.015, hr * 1.04, hr * 0.98, L.hair, 0);
    ell(hcx - hr * 0.98, hcy - 0.04, 0.03, 0.04, L.skin, 0); ell(hcx + hr * 0.98, hcy - 0.04, 0.03, 0.04, L.skin, 0);
    if (hi && ppm >= 24) ell(hcx, hcy - 0.055, hr * 0.7, 0.03, shade(L.hair, 0.7), 0);
  }
  return { ops, W, H, ax, ay, L };
}

// Returns { cv, ax, ay } : canvas and the ground anchor (px) of the sprite. ppm = pixels per metre.
export function getFigure(kind, view, kit, team, poseKey, poseObj, ppm, mirror, hi) {
  ppm = Math.max(6, Math.round(ppm));
  const key = kind + view + kit + 't' + team + poseKey + '|' + ppm + (mirror ? 'm' : '') + (hi ? 'h' : '');
  let e = cache.get(key);
  if (e) return e;
  if (cacheN > 500) { cache.clear(); cacheN = 0; }
  e = rasterFigure(kind, view, kit, team, poseObj, ppm, mirror, hi);
  cache.set(key, e); cacheN++;
  return e;
}

function rasterFigure(kind, view, kit, team, ps, ppm, mirror, hi) {
  const { ops, W, H, ax, ay } = buildFigureOps(kind, view, kit, team, ps, ppm, mirror, hi);
  const d = new Uint32Array(W * H);
  const ow = hi ? Math.max(1, ppm * 0.03) : 1;
  for (let i = 0; i < ops.length; i++) if (ops[i].o) fillOp(d, W, H, ops[i], ow);
  for (let i = 0; i < ops.length; i++) fillOp(d, W, H, ops[i], 0);
  if (hi) shadeFigure(d, W, H);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), im = g.createImageData(W, H);
  new Uint32Array(im.data.buffer).set(d); g.putImageData(im, 0, 0);
  return { cv, ax, ay };
}

// detailed look: light from above-left (ambient gradient + lit / shaded edges inside the outline)
function shadeFigure(d, W, H) {
  const src = d.slice();
  const solid = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; const c = src[y * W + x]; return c !== 0 && c !== OUT; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = src[y * W + x];
    if (c === 0 || c === OUT) continue;
    let f = 1.07 - 0.17 * (y / H);
    if (!solid(x + 1, y) || !solid(x, y + 1)) f *= 0.8;
    else if (!solid(x - 1, y) || !solid(x, y - 1)) f *= 1.14;
    d[y * W + x] = shade(c, f);
  }
}

// --------------------------------------------------------------- ball
// 12 patch centres of the ball (icosahedron vertices), rotated by the spin angle about a tilted axis.
const PHI = (1 + Math.sqrt(5)) / 2;
const ICO = (() => {
  const v = [];
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) v.push([0, a, b], [a, b, 0], [b, 0, a]);
  return v.map(p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
})();
const AXIS = (() => { const a = [0.35, 0.82, 0.45], l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; })();
const patchOut = ICO.map(() => [0, 0, 0]);
// returns 12 [x, y, z] (z toward the viewer; y down on screen)
export function ballPatches(angle) {
  const c = Math.cos(angle), s = Math.sin(angle), [kx, ky, kz] = AXIS;
  for (let i = 0; i < 12; i++) {
    const [x, y, z] = ICO[i], dot = kx * x + ky * y + kz * z;
    const cx = ky * z - kz * y, cy = kz * x - kx * z, cz = kx * y - ky * x;
    const o = patchOut[i];
    o[0] = x * c + cx * s + kx * dot * (1 - c); o[1] = y * c + cy * s + ky * dot * (1 - c); o[2] = z * c + cz * s + kz * dot * (1 - c);
  }
  return patchOut;
}

const ballCache = new Map();
export function getBall(rpx, spin, hi) {
  const r = Math.max(1.5, Math.round(rpx * 2) / 2), ph = ((Math.floor(spin * 2.5) % 8) + 8) % 8;
  const ph16 = ((Math.floor(spin / 6.2832 * 24) % 24) + 24) % 24;
  const key = r + '|' + (hi ? ph16 + 'h' : ph);
  let e = ballCache.get(key);
  if (e) return e;
  if (ballCache.size > 400) ballCache.clear();
  const sz = Math.ceil(r * 2 + 4), c = sz / 2, d = new Uint32Array(sz * sz);
  if (hi) {
    const pts = ballPatches(ph16 / 24 * 6.2832).map(p => p.slice());
    const cosT = Math.cos(0.43);
    for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, dd = Math.sqrt(dx * dx + dy * dy);
      if (dd <= r + 0.6 && dd > r - 0.5 * 1.6) { d[y * sz + x] = OUT; continue; }
      if (dd > r - 0.4) continue;
      const nx = dx / r, ny = dy / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      let b1 = -2, b2 = -2;
      for (let i = 0; i < 12; i++) { const p = pts[i], dt = p[0] * nx + p[1] * ny + p[2] * nz; if (dt > b1) { b2 = b1; b1 = dt; } else if (dt > b2) b2 = dt; }
      const lit = Math.max(0, -0.5 * nx - 0.6 * ny + 0.62 * nz);
      const f = 0.66 + 0.42 * lit;
      let col;
      if (b1 > cosT) col = shade(pk(26, 30, 36), 0.8 + 0.5 * lit);
      else if (b1 - b2 < 0.07) col = shade(pk(170, 178, 184), f);
      else col = shade(pk(250, 252, 250), f);
      d[y * sz + x] = col;
    }
  } else {
    const a = ph / 8 * Math.PI * 2;
    const patches = r < 3.6 ? [[Math.cos(a) * 0.45, Math.sin(a) * 0.4]] : [[Math.cos(a) * 0.45, Math.sin(a) * 0.4], [Math.cos(a + 2.5) * 0.7, Math.sin(a + 2.5) * 0.6]];
    for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c, dd = Math.sqrt(dx * dx + dy * dy);
      if (dd <= r + 0.6 && dd > r - 0.45) d[y * sz + x] = OUT;
      else if (dd <= r - 0.3) {
        let col = (dx + dy < -r * 0.2) ? pk(255, 255, 255) : (dx + dy > r * 0.5 ? pk(205, 212, 214) : pk(238, 242, 240));
        for (const p of patches) { const px = dx - p[0] * r, py = dy - p[1] * r; if (px * px + py * py <= Math.max(0.45, r * r * 0.085)) col = pk(30, 34, 40); }
        d[y * sz + x] = col;
      }
    }
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = sz;
  const g = cv.getContext('2d'), im = g.createImageData(sz, sz);
  new Uint32Array(im.data.buffer).set(d); g.putImageData(im, 0, 0);
  e = { cv, c: sz / 2 };
  ballCache.set(key, e);
  return e;
}
