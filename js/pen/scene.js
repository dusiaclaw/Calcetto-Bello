// Penalty view: cameras (perspective projection) and the pre-baked static scene layers (pitch, crowd, boards, goal).
import { hex, } from './sprites.js';

export const SPOT = 9, GOAL_HW = 3, BAR = 2.3, NET_D = 2.2, NET_H = 2.1;

export function makeCam(kind, VW, VH) {
  const k = VW / 256;
  const c = kind === 'st'
    ? { kind, h: 4.8, dc: 26, th: 0.12, f: 520 * k, fwd: -1, mir: 1, cx: VW / 2, cy: 0 }
    : { kind, h: 4.4, dc: -7.5, th: 0.33, f: 215 * k, fwd: 1, mir: -1, cx: VW / 2, cy: 0 };
  c.sn = Math.sin(c.th); c.cs = Math.cos(c.th);
  const o = { x: 0, y: 0, z: 0, s: 0 };
  project(c, 0, 0, kind === 'st' ? 0 : 0.4, o);
  c.cy = (kind === 'st' ? 0.5 : 0.9) * VH - o.y; // o.y was computed with cy 0
  return c;
}

// world (x, y = height, d) -> o.x, o.y (world-canvas px), o.z (depth along view), o.s (px per metre here)
export function project(c, x, y, d, o) {
  const ry = y - c.h, rz = (d - c.dc) * c.fwd;
  const zc = rz * c.cs - ry * c.sn, yc = ry * c.cs + rz * c.sn;
  const s = c.f / Math.max(0.3, zc);
  o.x = c.cx + c.mir * s * x; o.y = c.cy - s * yc; o.z = zc; o.s = s;
  return o;
}

function rng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }
const pk = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r);
const shade = (c, f) => pk(Math.min(255, ((c & 255) * f) | 0), Math.min(255, (((c >> 8) & 255) * f) | 0), Math.min(255, (((c >> 16) & 255) * f) | 0));
const mix = (a, b, t) => pk((a & 255) + ((b & 255) - (a & 255)) * t | 0, ((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t | 0, ((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t | 0);

const GLYPH = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  G: '011100101101011', L: '100100100100111', M: '101111111101101', N: '111101101101101', O: '111101101101111',
  F: '111100110100100', Z: '111001010100111', '!': '010010010000010',
  R: '110101110101101', T: '111010010010010', U: '101101101101111', Y: '101101010010010', ' ': '000000000000000',
};
const WORDS = ['CALCETTO', 'BELLO', 'FORZA', 'GOL!'];
const BD = [['#e8423a', '#ffffff'], ['#14204a', '#ffd23f'], ['#ffffff', '#2f6bff'], ['#ffd23f', '#14204a']].map(p => p.map(hex));
const CROWD = ['#e8423a', '#2f6bff', '#ffffff', '#ffd23f', '#f1c39b', '#8a5a3a', '#3a2614', '#c0c8d8', '#3ad07a'].map(hex);
const HEADS = ['#f1c39b', '#d9a577', '#c68a5a', '#8a5a3a', '#3a2614', '#d8a838'].map(hex);
const SEAT = hex('#2b3346'), ROOF = hex('#141a28');
const G1 = hex('#45a34b'), G2 = hex('#3c9443'), LINE = hex('#f4f7f2');
const FG1 = hex('#4cae4e'), FG2 = hex('#2f8a3a');

// Ad-board band of a camera (screen rows bTop..bBot, depth bZ, scale bS = px per metre at the boards).
export function boardBand(cam) {
  const o = { x: 0, y: 0, z: 0, s: 0 };
  const boardD = cam.kind === 'st' ? -5.2 : 30, boardH = 0.95;
  project(cam, 0, 0, boardD, o); const bBot = Math.round(o.y), bZ = o.z, bS = o.s;
  project(cam, 0, boardH, boardD, o); const bTop = Math.round(o.y);
  return { bTop, bBot, bZ, bS, boardD };
}

// Bakes a full-screen layer of the pitch + stands; cam is a makeCam() result.
// opts.flat: classic look (few flat colours, no haze); opts.rich: detailed grass (mowing stripes, texture, light pool);
// opts.crowd === false: leave the stands transparent (the style draws an animated crowd there).
export function bakeBackground(cam, VW, VH, S, opts = {}) {
  const buf = new Uint32Array(VW * VH);
  const o = { x: 0, y: 0, z: 0, s: 0 };
  const flat = !!opts.flat, rich = !!opts.rich, noCrowd = opts.crowd === false;
  const { bTop, bBot, bZ, bS } = boardBand(cam);
  const r = rng(cam.kind === 'st' ? 7 : 19);
  // ---- crowd (rows 0 .. bTop) : spectators in rows, darker upwards (roof shade) and with distance
  const far = cam.kind !== 'st';
  const cell = far ? Math.max(1, S) : 2 * S;
  const roofRows = Math.round((far ? 9 : 6) * S);
  for (let y = 0; !noCrowd && y < Math.min(VH, bTop); y += cell) {
    const rowBand = Math.floor(y / cell);
    const prow = (bTop - y) / Math.max(1, bTop);
    let dark = Math.max(0.35, 0.55 + 0.5 * (1 - Math.abs(prow - 0.4)) * (far ? 0.8 : 1)) * (y < roofRows ? 0.35 + 0.65 * y / roofRows : 1);
    if (flat) dark = dark > 0.78 ? 0.9 : dark > 0.55 ? 0.68 : 0.46; // 3 flat tones
    for (let x = 0; x < VW; x += cell) {
      const v = r(), k = r(), h = r();
      let c0, c1;
      if (v < (far ? 0.78 : 0.7)) { c0 = shade(HEADS[(h * HEADS.length) | 0], dark * 1.05); c1 = shade(CROWD[(k * CROWD.length) | 0], dark); }
      else { c0 = shade(SEAT, dark * 1.15); c1 = shade(SEAT, dark * 0.85); }
      const s2 = ((rowBand & 1) ? cell >> 1 : 0);
      for (let yy = 0; yy < cell && y + yy < VH; yy++) for (let xx = 0; xx < cell; xx++) {
        const px = x + xx + (far ? 0 : s2);
        if (px >= VW) continue;
        buf[(y + yy) * VW + px] = (cell === 1) ? c1 : (yy < (cell >> 1) ? c0 : c1);
      }
    }
    // seat-row separator line
    if (!far) for (let x = 0; x < VW; x++) { const yy = y + cell - 1; if (yy < VH) buf[yy * VW + x] = shade(buf[yy * VW + x], 0.72); }
  }
  // roof band (top)
  for (let y = 0; !noCrowd && y < Math.min(VH, roofRows); y++) for (let x = 0; x < VW; x++) {
    if (y < roofRows - S) buf[y * VW + x] = flat ? ROOF : shade(ROOF, 0.9 + 0.2 * (x / VW));
  }
  // ---- ad boards (bTop .. bBot)
  const pw = 3 * bS; // 3 m panels
  const bh = Math.max(2, bBot - bTop);
  const word = (wi) => WORDS[wi % 4];
  for (let y = Math.max(0, bTop); y < Math.min(VH, bBot + 1); y++) {
    const ty = y - bTop;
    for (let x = 0; x < VW; x++) {
      const wx = (x - cam.cx) * cam.mir * bZ / cam.f + 300;
      const pi = Math.floor(wx / 3), pb = BD[((pi % 4) + 4) % 4];
      let c = pb[0];
      if (ty === 0) c = shade(pb[0], 1.15); else if (ty >= bh - Math.max(1, S)) c = shade(pb[0], 0.7);
      else if (rich && ty === 1) c = shade(pb[0], 1.06);
      const lx = (wx / 3 - pi);
      if (lx < 0.012 && pw > 20) c = shade(c, 0.6);
      buf[y * VW + x] = c;
    }
  }
  // board text
  const vis = VW / bS / 2;
  for (let pi = Math.floor((300 - vis) / 3) - 1; pi <= Math.ceil((300 + vis) / 3) + 1; pi++) {
    const wi = ((pi % 4) + 4) % 4, w = word(wi), pb = BD[wi];
    let sc = Math.min(Math.floor((bh * 0.5) / 5), Math.floor((pw * 0.88) / (4 * w.length)));
    if (sc < 1) continue;
    const tw = w.length * 4 * sc - sc, th = 5 * sc;
    const cxw = (pi * 3 + 1.5 - 300) * cam.mir; // world x of the panel centre
    const px0 = Math.round(cam.cx + cxw * bS - tw / 2), py0 = Math.round(bTop + (bh - th) / 2 - 0.5);
    if (px0 > VW || px0 + tw < 0) continue;
    for (let li = 0; li < w.length; li++) {
      const g = GLYPH[w[li]]; if (!g) continue;
      for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 3; gx++) if (g[gy * 3 + gx] === '1') {
        const lp = li;
        const bx = px0 + lp * 4 * sc + gx * sc, by = py0 + gy * sc;
        for (let yy = 0; yy < sc; yy++) for (let xx = 0; xx < sc; xx++) {
          const X = bx + xx, Y = by + yy; if (X >= 0 && X < VW && Y >= 0 && Y < VH) buf[Y * VW + X] = pb[1];
        }
      }
    }
  }
  // ---- grass: invert the pixel ray to the ground plane
  const gTop = Math.max(0, bBot + 1);
  const { f, cx, cy, h, dc, fwd, mir, sn, cs } = cam;
  const gc1 = G1, gc2 = G2;
  const spot = SPOT;
  for (let y = gTop; y < VH; y++) {
    const v = (cy - (y + 0.5)) / f;
    const dy = v * cs - sn, drz = v * sn + cs;
    if (dy > -1e-4) { for (let x = 0; x < VW; x++) buf[y * VW + x] = gc2; continue; }
    const t = -h / dy, rz = t * drz, d = dc + rz * fwd;
    const haze = flat ? 0 : Math.min(0.35, Math.max(0, (t - 28) / 90));
    const mpp = t / f;                       // metres per px laterally
    const wd = Math.max(0.1, 0.55 * mpp / Math.max(0.12, -dy)); // line half-width along d (metres)
    const wx = Math.max(0.1, 0.6 * mpp);
    const band = Math.floor(d / 3.2 + 100) & 1;
    const base = flat ? (band ? FG1 : FG2) : band ? gc1 : gc2;
    // detailed: stripes shaded by distance, a lit pool in the middle and per-pixel grass texture
    const rowLight = rich ? (0.9 + 0.2 * Math.max(0, 1 - Math.abs((y - VH * 0.7) / (VH * 0.5)))) * (band ? 1.04 : 0.95) : 1;
    for (let x = 0; x < VW; x++) {
      const px = (x + 0.5 - cx) / f * t * mir;
      let c = base;
      if (rich) {
        const nx = (x - VW / 2) / VW, hash = ((x * 73856093) ^ (y * 19349663)) & 255;
        c = shade(base, rowLight * (1 - 0.3 * nx * nx) * (0.965 + hash / 255 * 0.07));
      }
      // lines
      const ax = Math.abs(px);
      let on = false;
      if (Math.abs(d) < wd) on = true;                                        // goal line
      else if (Math.abs(d - 4.6) < wd && ax < 5.6 + wx) on = true;               // six-yard box front
      else if (Math.abs(ax - 5.6) < wx && d > -wd && d < 4.6 + wd) on = true;   // six-yard box sides
      else if (Math.abs(d - 12.8) < wd && ax < 11) on = true;                    // penalty area front
      else if (Math.abs(ax - 11) < wx && d > -wd && d < 12.8 + wd) on = true;
      else {
        const dd = Math.sqrt(px * px + (d - spot) * (d - spot));
        if (d > 12.8 && Math.abs(dd - 7) < Math.max(0.1, 0.7 * mpp)) on = true;  // arc
        else if (dd < Math.max(0.16, 0.8 * mpp)) on = true;                      // penalty spot
      }
      if (on) c = rich ? shade(LINE, 0.94 + 0.08 * ((x ^ y) & 1)) : LINE;
      if (haze > 0) c = mix(c, hex('#6d8f78'), haze);
      buf[y * VW + x] = c;
    }
  }
  return buf;
}

// ---- goal drawing helpers (2D context on a canvas of VW x VH)
export function drawGoalStriker(g, cam, VW, VH, S, opts = {}) {
  const a = { x: 0, y: 0, z: 0, s: 0 }, b = { x: 0, y: 0, z: 0, s: 0 }, c2 = { x: 0, y: 0, z: 0, s: 0 }, d2 = { x: 0, y: 0, z: 0, s: 0 };
  const pw = 0.13;
  const R = Math.round;
  // interior shade
  project(cam, -GOAL_HW, 0, 0, a); project(cam, GOAL_HW, BAR, 0, b);
  project(cam, -GOAL_HW + 0.2, 0, -NET_D, c2); project(cam, GOAL_HW - 0.2, NET_H, -NET_D, d2);
  // back panel (rect)
  const bx0 = R(c2.x), bx1 = R(d2.x), by0 = R(d2.y), by1 = R(c2.y);
  g.fillStyle = 'rgba(8,18,14,0.58)';
  // polygon of the whole interior: front rect + back rect
  g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, a.y); g.lineTo(b.x, b.y); g.lineTo(a.x, b.y); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(bx0, by0, bx1 - bx0, by1 - by0);
  // mesh lines: back panel
  g.fillStyle = 'rgba(235,242,238,0.38)';
  const step = 0.25;
  if (!opts.noMesh) {
    for (let x = -GOAL_HW + 0.2; x <= GOAL_HW - 0.2 + 1e-6; x += step) { project(cam, x, 0, -NET_D, a); g.fillRect(R(a.x), by0, 1, by1 - by0); }
    for (let y = 0; y <= NET_H + 1e-6; y += step) { project(cam, 0, y, -NET_D, a); g.fillRect(bx0, R(a.y), bx1 - bx0, 1); }
  }
  // side nets: slanted lines from front frame to back panel
  g.strokeStyle = 'rgba(235,242,238,0.32)'; g.lineWidth = 1; g.beginPath();
  for (const sx of [-1, 1]) {
    for (let y = 0; y <= NET_H + 1e-6; y += step) {
      project(cam, sx * GOAL_HW, Math.min(BAR, y * BAR / NET_H), 0, a); project(cam, sx * (GOAL_HW - 0.2), y, -NET_D, b);
      g.moveTo(R(a.x) + 0.5, R(a.y) + 0.5); g.lineTo(R(b.x) + 0.5, R(b.y) + 0.5);
    }
    for (let t = 0; t <= 1.0001; t += 0.25) {
      project(cam, sx * GOAL_HW, 0, -NET_D * t, a); project(cam, sx * (GOAL_HW - 0.2 * t), (BAR + (NET_H - BAR) * t), -NET_D * t, b);
      g.moveTo(R(a.x) + 0.5, R(a.y) + 0.5); g.lineTo(R(b.x) + 0.5, R(b.y) + 0.5);
    }
  }
  // roof net
  for (let x = -GOAL_HW; x <= GOAL_HW + 1e-6; x += step * 1.2) {
    project(cam, x, BAR, 0, a); project(cam, x * (GOAL_HW - 0.2) / GOAL_HW, NET_H, -NET_D, b);
    g.moveTo(R(a.x) + 0.5, R(a.y) + 0.5); g.lineTo(R(b.x) + 0.5, R(b.y) + 0.5);
  }
  g.stroke();
  // ground shade under the goal back
  // frame: posts + crossbar (white with a shaded side)
  project(cam, -GOAL_HW, 0, 0, a); project(cam, -GOAL_HW, BAR, 0, b); project(cam, GOAL_HW, 0, 0, c2);
  const pwpx = Math.max(2, R(pw * a.s));
  const topY = R(b.y) - 0, botY = R(a.y);
  const frame = (x0, w) => {
    g.fillStyle = '#10151c'; g.fillRect(x0 - 1, topY - 1, w + 2, botY - topY + 2);
    g.fillStyle = '#f4f7f2'; g.fillRect(x0, topY, w, botY - topY);
    g.fillStyle = '#b9c2cc'; g.fillRect(x0 + w - Math.max(1, w >> 2), topY, Math.max(1, w >> 2), botY - topY);
  };
  frame(R(a.x - pwpx / 2), pwpx); frame(R(c2.x - pwpx / 2), pwpx);
  // crossbar
  const bx = R(a.x - pwpx / 2), bw = R(c2.x + pwpx / 2) - bx;
  g.fillStyle = '#10151c'; g.fillRect(bx - 1, topY - 1, bw + 2, pwpx + 2);
  g.fillStyle = '#f4f7f2'; g.fillRect(bx, topY, bw, pwpx);
  g.fillStyle = '#b9c2cc'; g.fillRect(bx, topY + pwpx - Math.max(1, pwpx >> 2), bw, Math.max(1, pwpx >> 2));
}

// foreground (keeper camera): the net in front of the lens, posts and bar
export function drawGoalKeeperFg(g, cam, VW, VH, S, opts = {}) {
  const a = { x: 0, y: 0, z: 0, s: 0 }, b = { x: 0, y: 0, z: 0, s: 0 }, c2 = { x: 0, y: 0, z: 0, s: 0 };
  const R = Math.round, pw = 0.14;
  project(cam, GOAL_HW, 0, 0, a); project(cam, GOAL_HW, BAR, 0, b); project(cam, -GOAL_HW, 0, 0, c2);
  const pwpx = Math.max(2, R(pw * a.s));
  const topY = R(b.y), botY = R(a.y);
  const post = (x0) => {
    g.fillStyle = '#10151c'; g.fillRect(x0 - 1, topY - 1, pwpx + 2, botY - topY + 2);
    g.fillStyle = '#f4f7f2'; g.fillRect(x0, topY, pwpx, botY - topY);
    g.fillStyle = '#b9c2cc'; g.fillRect(x0, topY, Math.max(1, pwpx >> 2), botY - topY);
  };
  const xl = R(Math.min(a.x, c2.x) - pwpx / 2), xr = R(Math.max(a.x, c2.x) - pwpx / 2);
  post(xl); post(xr);
  const bx = xl, bw = xr + pwpx - xl;
  g.fillStyle = '#10151c'; g.fillRect(bx - 1, topY - 1, bw + 2, pwpx + 2);
  g.fillStyle = '#f4f7f2'; g.fillRect(bx, topY, bw, pwpx);
  g.fillStyle = '#b9c2cc'; g.fillRect(bx, topY + pwpx - Math.max(1, pwpx >> 2), bw, Math.max(1, pwpx >> 2));
  // net in front: back panel mesh at d = -NET_D
  const step = 0.3;
  project(cam, -GOAL_HW + 0.2, 0, -NET_D, a); project(cam, GOAL_HW - 0.2, NET_H, -NET_D, b);
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = R(b.y), y1 = R(a.y);
  g.fillStyle = 'rgba(230,238,234,0.26)';
  if (!opts.noMesh) {
    for (let x = -GOAL_HW + 0.2; x <= GOAL_HW - 0.2 + 1e-6; x += step) { project(cam, x, 0, -NET_D, a); g.fillRect(R(a.x), y0, 1, y1 - y0); }
    for (let y = 0; y <= NET_H + 1e-6; y += step) { project(cam, 0, y, -NET_D, a); g.fillRect(R(x0), R(a.y), R(x1 - x0), 1); }
  }
  // top net: slanted lines from back top edge up to the bar
  g.strokeStyle = 'rgba(230,238,234,0.2)'; g.lineWidth = 1; g.beginPath();
  for (let x = -GOAL_HW; x <= GOAL_HW + 1e-6; x += step * 1.5) {
    project(cam, x * (GOAL_HW - 0.2) / GOAL_HW, NET_H, -NET_D, a); project(cam, x, BAR, 0, b);
    g.moveTo(R(a.x) + 0.5, R(a.y) + 0.5); g.lineTo(R(b.x) + 0.5, R(b.y) + 0.5);
  }
  g.stroke();
  // darken corners of the net frame slightly (vignette)
  if (opts.flat) return;
  const grd = g.createRadialGradient(VW / 2, VH * 0.55, VH * 0.35, VW / 2, VH * 0.55, VW * 0.62);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = grd; g.fillRect(0, 0, VW, VH);
}
