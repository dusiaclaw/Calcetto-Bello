// SMOOTH penalty look: soft modern cartoon, NOT pixelated. Everything is drawn with vector canvas shapes (paths, arcs,
// gradients) at full device resolution (capped at 2x): gradient stands and roof lighting, soft drop shadows, rounded
// anti-aliased figures in kit colours, soft moving crowd blobs, waving flags, camera flashes, a net that bulges on a goal
// and a gradient ball. Static layers are baked once per resize; crowd = 4 + 2 pre-baked frames.
import { project, boardBand, SPOT, GOAL_HW, BAR, NET_D, NET_H } from './scene.js';
import { buildFigureOps, colorCss, shadeColor, ballPatches } from './sprites.js';
import { createNet, bulgeAmp } from './net.js';
import { kitAt } from '../render/kits.js';

const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const TAU = 6.2832;
const SKIN = ['#f1c39b', '#d9a577', '#c68a5a', '#8a5a3a', '#4a3020', '#e0b070'];
const SHIRT = ['#ef5b52', '#4f86ff', '#fafafa', '#ffd84f', '#4fdc8a', '#c8d0e0', '#ff9a3f', '#a06de0', '#59596a'];
const PANEL = [['#e8423a', '#ffffff'], ['#14204a', '#ffd23f'], ['#ffffff', '#2f6bff'], ['#ffd23f', '#14204a']];
const WORDS = ['CALCETTO', 'BELLO', 'FORZA', 'GOL!'];

const lerp = (a, b, t) => a + (b - a) * t;
const mixRgb = (a, b, t) => 'rgb(' + (lerp(a[0], b[0], t) | 0) + ',' + (lerp(a[1], b[1], t) | 0) + ',' + (lerp(a[2], b[2], t) | 0) + ')';
function shadeCss(hex, f, a = 1) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgba(' + Math.min(255, ((n >> 16) & 255) * f | 0) + ',' + Math.min(255, ((n >> 8) & 255) * f | 0) + ',' + Math.min(255, (n & 255) * f | 0) + ',' + a + ')';
}
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
function rrect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ------------------------------------------------------------------ crowd
function bakeCrowd(cam, VW, VH, band, U) {
  const far = cam.kind !== 'st';
  const rs = (far ? 7.5 : 15) * U, cw = (far ? 8.5 : 17) * U;
  const h = Math.max(8, Math.min(VH, band.bTop));
  const r = rng(far ? 41 : 23);
  const rows = Math.ceil(h / rs) + 1, cols = Math.ceil(VW / cw) + 1;
  const people = [];
  for (let j = rows - 1; j >= 0; j--) {            // far (top) rows first
    const yb = h - j * rs + rs * 0.2;
    const dark = Math.max(0.4, 1 - j / rows * 0.55);
    for (let i = -1; i < cols; i++) {
      if (r() < 0.07) continue;
      people.push({ x: i * cw + ((j & 1) ? cw / 2 : 0) + (r() - 0.5) * cw * 0.2, y: yb, skin: SKIN[(r() * SKIN.length) | 0], shirt: SHIRT[(r() * SHIRT.length) | 0], ph: (r() * 4) | 0, bob: r() < 0.6, jump: r() < 0.8, dark });
    }
  }
  const frame = (kind, f) => {
    const cv = mk(VW, h), g = cv.getContext('2d');
    const sg = g.createLinearGradient(0, 0, 0, h); sg.addColorStop(0, '#0e1530'); sg.addColorStop(1, '#2b3963');
    g.fillStyle = sg; g.fillRect(0, 0, VW, h);
    for (const p of people) {
      let dy = 0, arms = false;
      if (kind === 'n') { if (p.bob) dy = [0, -1, 0, 0.4][(p.ph + f) & 3] * rs * 0.16; }
      else if (p.jump) { dy = (f ? -0.18 : -0.42) * rs; arms = true; }
      const x = p.x, y = p.y + dy, rb = cw * 0.4, rh = cw * 0.2, d = p.dark;
      if (arms) {
        g.strokeStyle = shadeCss(p.skin, d); g.lineWidth = Math.max(1.5, cw * 0.1); g.lineCap = 'round';
        g.beginPath(); g.moveTo(x - rb * 0.7, y - rs * 0.2); g.lineTo(x - rb * 1.0, y - rs * 1.25); g.moveTo(x + rb * 0.7, y - rs * 0.2); g.lineTo(x + rb * 1.0, y - rs * 1.25); g.stroke();
      }
      const bg = g.createLinearGradient(0, y - rs * 0.5, 0, y + rs * 0.5);
      bg.addColorStop(0, shadeCss(p.shirt, d * 1.1)); bg.addColorStop(1, shadeCss(p.shirt, d * 0.7));
      g.fillStyle = bg;
      g.beginPath(); g.ellipse(x, y, rb, rs * 0.55, 0, 0, TAU); g.fill();
      g.fillStyle = shadeCss(p.skin, d * 1.05);
      g.beginPath(); g.arc(x, y - rs * 0.58, rh, 0, TAU); g.fill();
    }
    // soft roof shadow on the upper rows and a haze
    const sh = g.createLinearGradient(0, 0, 0, h); sh.addColorStop(0, 'rgba(6,9,22,0.62)'); sh.addColorStop(0.5, 'rgba(6,9,22,0.12)'); sh.addColorStop(1, 'rgba(6,9,22,0)');
    g.fillStyle = sh; g.fillRect(0, 0, VW, h);
    return cv;
  };
  return { n: [0, 1, 2, 3].map(f => frame('n', f)), c: [0, 1].map(f => frame('c', f)), h };
}

// ------------------------------------------------------------------ static scene
function ribbon(g, cam, pts, w) {
  // pts: [[x, d], ...] world ground polyline -> filled strip of width w metres
  const o = { x: 0, y: 0, z: 0, s: 0 }, L = [], R = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let nx = -(b[1] - a[1]), nd = b[0] - a[0]; const l = Math.hypot(nx, nd) || 1; nx = nx / l * w / 2; nd = nd / l * w / 2;
    project(cam, pts[i][0] + nx, 0, pts[i][1] + nd, o); L.push(o.x, o.y);
    project(cam, pts[i][0] - nx, 0, pts[i][1] - nd, o); R.push(o.x, o.y);
  }
  g.beginPath(); g.moveTo(L[0], L[1]);
  for (let i = 2; i < L.length; i += 2) g.lineTo(L[i], L[i + 1]);
  for (let i = R.length - 2; i >= 0; i -= 2) g.lineTo(R[i], R[i + 1]);
  g.closePath(); g.fill();
}

function bakePitch(g, cam, VW, VH, band, U) {
  const { f, cx, cy, h, dc, fwd, sn, cs } = cam;
  const GL = [86, 178, 92], GD = [52, 140, 66], FAR = [96, 140, 120];
  for (let y = Math.max(0, band.bBot - 1); y < VH; y++) {
    const v = (cy - (y + 0.5)) / f, dy = v * cs - sn, drz = v * sn + cs;
    let col;
    if (dy > -1e-4) col = mixRgb(GD, FAR, 0.5);
    else {
      const t = -h / dy, d = dc + t * drz * fwd;
      const w = 0.5 + 0.5 * Math.max(-1, Math.min(1, Math.sin(d * Math.PI / 3.2) * 2.2));
      col = mixRgb(mixRgb(GD, GL, w).match(/\d+/g).map(Number), FAR, Math.min(0.4, Math.max(0, (t - 26) / 100)));
    }
    g.fillStyle = col; g.fillRect(0, y, VW, 1.6);
  }
  // soft pool of light + vignette
  let rg = g.createRadialGradient(VW / 2, VH * 0.72, VH * 0.1, VW / 2, VH * 0.72, VW * 0.7);
  rg.addColorStop(0, 'rgba(255,255,215,0.14)'); rg.addColorStop(1, 'rgba(0,0,0,0.0)');
  g.fillStyle = rg; g.fillRect(0, band.bBot, VW, VH - band.bBot);
  rg = g.createRadialGradient(VW / 2, VH * 0.6, VH * 0.5, VW / 2, VH * 0.6, VW * 0.75);
  rg.addColorStop(0, 'rgba(0,20,10,0)'); rg.addColorStop(1, 'rgba(0,20,10,0.35)');
  g.fillStyle = rg; g.fillRect(0, band.bBot, VW, VH - band.bBot);
  // pitch lines (ribbons with a soft edge)
  g.save(); g.beginPath(); g.rect(0, band.bBot, VW, VH - band.bBot); g.clip();
  g.fillStyle = 'rgba(250,252,246,0.93)';
  const W = 0.14, X = 40;
  ribbon(g, cam, [[-X, 0], [X, 0]], W);
  ribbon(g, cam, [[-5.6, 0], [-5.6, 4.6], [5.6, 4.6], [5.6, 0]], W);
  ribbon(g, cam, [[-11, 0], [-11, 12.8], [11, 12.8], [11, 0]], W);
  const arc = []; const a0 = Math.acos((12.8 - SPOT) / 7);
  for (let i = 0; i <= 32; i++) { const th = -a0 + 2 * a0 * i / 32; arc.push([7 * Math.sin(th), SPOT + 7 * Math.cos(th)]); }
  ribbon(g, cam, arc, W);
  const o = { x: 0, y: 0, z: 0, s: 0 }; project(cam, 0, 0, SPOT, o);
  g.beginPath(); g.ellipse(o.x, o.y, Math.max(1.5, 0.17 * o.s), Math.max(1, 0.17 * o.s * 0.35), 0, 0, TAU); g.fill();
  g.restore();
}

function bakeBoards(g, cam, VW, band, U) {
  const { bTop, bBot, bZ, bS } = band, bh = Math.max(3, bBot - bTop);
  const half = VW / bS / 2;
  for (let pi = Math.floor((300 - half) / 3) - 2; pi <= Math.ceil((300 + half) / 3) + 2; pi++) {
    const wi = ((pi % 4) + 4) % 4, pc = PANEL[wi];
    const xa = cam.cx + cam.mir * ((pi * 3 - 300) * bS), xb = cam.cx + cam.mir * ((pi * 3 + 3 - 300) * bS);
    const x0 = Math.min(xa, xb), w = Math.abs(xb - xa);
    if (x0 > VW || x0 + w < 0) continue;
    const gr = g.createLinearGradient(0, bTop, 0, bBot);
    gr.addColorStop(0, shadeCss(pc[0], 1.18)); gr.addColorStop(0.5, shadeCss(pc[0], 1)); gr.addColorStop(1, shadeCss(pc[0], 0.72));
    g.fillStyle = gr; rrect(g, x0 + 0.6 * U, bTop, w - 1.2 * U, bh, 2.5 * U); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(x0 + 2 * U, bTop + 1, w - 4 * U, Math.max(1, bh * 0.08));
    const word = WORDS[wi], fs = Math.min(bh * 0.52, w * 0.9 / (word.length * 0.7));
    if (fs >= 4) {
      g.font = '800 ' + fs.toFixed(1) + 'px system-ui, "Segoe UI", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillText(word, x0 + w / 2, bTop + bh / 2 + fs * 0.06 + 1);
      g.fillStyle = pc[1]; g.fillText(word, x0 + w / 2, bTop + bh / 2 + fs * 0.04);
    }
  }
  // soft shadow of the boards on the grass
  const sg = g.createLinearGradient(0, bBot, 0, bBot + bh * 0.8);
  sg.addColorStop(0, 'rgba(0,0,0,0.28)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = sg; g.fillRect(0, bBot, VW, bh * 0.8);
}

function bakeRoof(g, VW, VH, band, far, U) {
  const top = VH * (far ? 0.045 : 0.07);
  const edge = g.createLinearGradient(0, 0, 0, top * 2.4);
  edge.addColorStop(0, 'rgba(5,7,16,1)'); edge.addColorStop(0.55, 'rgba(8,11,24,0.9)'); edge.addColorStop(1, 'rgba(8,11,24,0)');
  g.fillStyle = edge;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(VW, 0); g.lineTo(VW, top * 1.3); g.quadraticCurveTo(VW / 2, top * 0.7, 0, top * 1.3); g.closePath(); g.fill();
  g.fillRect(0, 0, VW, top * 2.2);
  g.strokeStyle = 'rgba(150,170,220,0.5)'; g.lineWidth = Math.max(1, 1.4 * U);
  g.beginPath(); g.moveTo(0, top * 1.3); g.quadraticCurveTo(VW / 2, top * 0.7, VW, top * 1.3); g.stroke();
  g.globalCompositeOperation = 'lighter';
  for (const fx of [0.13, 0.5, 0.87]) {
    const x = VW * fx, y = top * 0.9;
    const sh = g.createLinearGradient(x, y, x, band.bTop + 14 * U);
    sh.addColorStop(0, 'rgba(255,246,215,0.22)'); sh.addColorStop(1, 'rgba(255,246,215,0)');
    g.fillStyle = sh;
    const sp = VW * 0.15 * (fx < 0.3 ? 1 : fx > 0.7 ? -1 : 0.6);
    g.beginPath(); g.moveTo(x - 8 * U, y); g.lineTo(x + 8 * U, y); g.lineTo(x + sp + VW * 0.14, band.bTop + 14 * U); g.lineTo(x + sp - VW * 0.14, band.bTop + 14 * U); g.closePath(); g.fill();
    const rg = g.createRadialGradient(x, y, 0, x, y, VW * 0.14);
    rg.addColorStop(0, 'rgba(255,250,230,1)'); rg.addColorStop(0.1, 'rgba(255,242,205,0.6)'); rg.addColorStop(1, 'rgba(255,230,170,0)');
    g.fillStyle = rg; g.fillRect(x - VW * 0.14, 0, VW * 0.28, VW * 0.14);
  }
  g.globalCompositeOperation = 'source-over';
}

// goal drawn as vector shapes. striker: whole goal incl. side/roof net; keeper: posts + bar + top net (fg), in front of the lens
function frame(g, cam, U) {
  // posts stay vertical on screen (like the pixel styles), bar is horizontal
  const a = { x: 0, y: 0, z: 0, s: 0 }, b = { x: 0, y: 0, z: 0, s: 0 }, c = { x: 0, y: 0, z: 0, s: 0 };
  project(cam, GOAL_HW, 0, 0, a); project(cam, GOAL_HW, BAR, 0, b); project(cam, -GOAL_HW, 0, 0, c);
  const pw = Math.max(2.5 * U, 0.13 * a.s);
  const xr = Math.max(a.x, c.x), xl = Math.min(a.x, c.x), yt = b.y, yb = a.y;
  const bars = [[xl, yb, xl, yt], [xr, yb, xr, yt], [xl, yt, xr, yt]];
  g.lineCap = 'round';
  const st = (col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); for (const q of bars) { g.moveTo(q[0], q[1]); g.lineTo(q[2], q[3]); } g.stroke(); };
  g.lineJoin = 'round';
  st('rgba(0,10,0,0.28)', pw + 3 * U); st('#dfe5ee', pw); st('#ffffff', pw * 0.45);
}

function bakeGoalStriker(g, cam, U) {
  const a = { x: 0, y: 0, z: 0, s: 0 }, b = { x: 0, y: 0, z: 0, s: 0 }, c = { x: 0, y: 0, z: 0, s: 0 }, d = { x: 0, y: 0, z: 0, s: 0 };
  project(cam, -GOAL_HW, 0, 0, a); project(cam, GOAL_HW, BAR, 0, b);
  project(cam, -GOAL_HW + 0.2, 0, -NET_D, c); project(cam, GOAL_HW - 0.2, NET_H, -NET_D, d);
  // interior shade
  const gr = g.createLinearGradient(0, b.y, 0, a.y); gr.addColorStop(0, 'rgba(6,24,18,0.5)'); gr.addColorStop(1, 'rgba(6,24,18,0.72)');
  g.fillStyle = gr; g.fillRect(a.x, b.y, b.x - a.x, a.y - b.y);
  g.fillStyle = 'rgba(0,10,8,0.18)'; g.fillRect(c.x, d.y, d.x - c.x, c.y - d.y);
  // side + roof net
  g.strokeStyle = 'rgba(240,246,244,0.34)'; g.lineWidth = Math.max(1, 1.05 * U); g.lineCap = 'butt';
  g.beginPath();
  for (const sx of [-1, 1]) {
    for (let y = 0; y <= NET_H + 1e-6; y += 0.25) {
      project(cam, sx * GOAL_HW, Math.min(BAR, y * BAR / NET_H), 0, a); project(cam, sx * (GOAL_HW - 0.2), y, -NET_D, b);
      g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
    }
    for (let t = 0; t <= 1.0001; t += 0.25) {
      project(cam, sx * GOAL_HW, 0, -NET_D * t, a); project(cam, sx * (GOAL_HW - 0.2 * t), BAR + (NET_H - BAR) * t, -NET_D * t, b);
      g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
    }
  }
  for (let x = -GOAL_HW; x <= GOAL_HW + 1e-6; x += 0.3) {
    project(cam, x, BAR, 0, a); project(cam, x * (GOAL_HW - 0.2) / GOAL_HW, NET_H, -NET_D, b);
    g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
  }
  g.stroke();
  frame(g, cam, U);
}

function bakeGoalKeeperFg(g, cam, VW, VH, U) {
  frame(g, cam, U);
  const a = { x: 0, y: 0, z: 0, s: 0 }, b = { x: 0, y: 0, z: 0, s: 0 };
  g.strokeStyle = 'rgba(235,242,238,0.2)'; g.lineWidth = Math.max(1, U); g.beginPath();
  for (let x = -GOAL_HW; x <= GOAL_HW + 1e-6; x += 0.45) {
    project(cam, x * (GOAL_HW - 0.2) / GOAL_HW, NET_H, -NET_D, a); project(cam, x, BAR, 0, b);
    g.moveTo(a.x, a.y); g.lineTo(b.x, b.y);
  }
  g.stroke();
  const grd = g.createRadialGradient(VW / 2, VH * 0.55, VH * 0.35, VW / 2, VH * 0.55, VW * 0.62);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.3)');
  g.fillStyle = grd; g.fillRect(0, 0, VW, VH);
}

// ------------------------------------------------------------------ actors
function vecFigure(g, ops, ow) {
  const OUT = 'rgba(12,18,34,0.78)';
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const o of ops) {
    if (!o.o) continue;
    g.fillStyle = OUT; g.strokeStyle = OUT;
    if (o.t === 0) { g.lineWidth = 2 * (o.r + ow); g.beginPath(); g.moveTo(o.ax, o.ay); g.lineTo(o.bx, o.by); g.stroke(); }
    else if (o.t === 1) { g.beginPath(); g.ellipse(o.cx, o.cy, o.rx + ow, o.ry + ow, 0, 0, TAU); g.fill(); }
    else { g.lineWidth = 2 * ow; g.beginPath(); g.moveTo(o.p[0], o.p[1]); for (let i = 2; i < o.p.length; i += 2) g.lineTo(o.p[i], o.p[i + 1]); g.closePath(); g.stroke(); g.fill(); }
  }
  for (const o of ops) {
    const col = colorCss(o.c);
    if (o.t === 0) {
      g.strokeStyle = col; g.lineWidth = 2 * o.r; g.beginPath(); g.moveTo(o.ax, o.ay); g.lineTo(o.bx, o.by); g.stroke();
      if (o.r > 2.2) { g.strokeStyle = 'rgba(255,255,255,0.2)'; g.lineWidth = o.r * 0.7; g.beginPath(); g.moveTo(o.ax - o.r * 0.28, o.ay - o.r * 0.3); g.lineTo(o.bx - o.r * 0.28, o.by - o.r * 0.3); g.stroke(); }
    } else if (o.t === 1) {
      g.fillStyle = col; g.beginPath(); g.ellipse(o.cx, o.cy, o.rx, o.ry, 0, 0, TAU); g.fill();
      if (o.o && o.rx > 3) { g.fillStyle = 'rgba(255,255,255,0.2)'; g.beginPath(); g.ellipse(o.cx - o.rx * 0.28, o.cy - o.ry * 0.3, o.rx * 0.5, o.ry * 0.45, 0, 0, TAU); g.fill(); }
    } else {
      let x0 = 1e9, x1 = -1e9;
      for (let i = 0; i < o.p.length; i += 2) { x0 = Math.min(x0, o.p[i]); x1 = Math.max(x1, o.p[i]); }
      if (o.o) {
        const gr = g.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, shadeCss(hexOf(o.c), 1.12)); gr.addColorStop(1, shadeCss(hexOf(o.c), 0.82)); g.fillStyle = gr;
      } else g.fillStyle = col;
      g.beginPath(); g.moveTo(o.p[0], o.p[1]); for (let i = 2; i < o.p.length; i += 2) g.lineTo(o.p[i], o.p[i + 1]); g.closePath(); g.fill();
    }
  }
}
const hexOf = c => '#' + ((1 << 24) | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)).toString(16).slice(1);

let shadowSpr = null;
function shadowSprite() {
  if (shadowSpr) return shadowSpr;
  const c = mk(96, 48), g = c.getContext('2d');
  const gr = g.createRadialGradient(48, 24, 0, 48, 24, 48); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.setTransform(1, 0, 0, 0.5, 0, 12); g.fillStyle = gr; g.fillRect(0, 0, 96, 96);
  return shadowSpr = c;
}

function drawBallVec(g, x, y, r, spin) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.65, '#e9edf2'); gr.addColorStop(1, '#aeb7c4');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(x, y, r, 0, TAU); g.clip();
  const pts = ballPatches(spin);
  for (let i = 0; i < 12; i++) {
    const p = pts[i]; if (p[2] < 0.05) continue;
    const rad = Math.hypot(p[0], p[1]);
    g.fillStyle = 'rgba(28,34,48,' + Math.min(1, 0.55 + p[2]) + ')';
    g.beginPath(); g.ellipse(x + p[0] * r, y + p[1] * r, r * 0.3 * Math.max(0.25, p[2]) + r * 0.02, r * 0.3, rad > 0.02 ? Math.atan2(p[1], p[0]) : 0, 0, TAU); g.fill();
  }
  const sh = g.createRadialGradient(x - r * 0.4, y - r * 0.45, 0, x - r * 0.4, y - r * 0.45, r * 0.55);
  sh.addColorStop(0, 'rgba(255,255,255,0.7)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.restore();
  g.strokeStyle = 'rgba(30,40,60,0.55)'; g.lineWidth = Math.max(1, r * 0.08); g.beginPath(); g.arc(x, y, r, 0, TAU); g.stroke();
}

const o1 = { x: 0, y: 0, z: 0, s: 0 }, o2 = { x: 0, y: 0, z: 0, s: 0 };

export const smooth = {
  name: 'smooth',
  layout(W, H, dpr) {
    const q = Math.max(1, Math.min(2, dpr || 1));
    const VW = Math.round(W * q), k = W / VW;
    return { VW, VH: Math.ceil(H / k), k, css: 'auto' };
  },
  bake(role, cam, VW, VH) {
    const U = VW / 844, far = role !== 'st', band = boardBand(cam);
    const bg = mk(VW, VH), g = bg.getContext('2d');
    bakePitch(g, cam, VW, VH, band, U);
    bakeBoards(g, cam, VW, band, U);
    bakeRoof(g, VW, VH, band, far, U);
    let fg = null;
    if (role === 'st') bakeGoalStriker(g, cam, U);
    else { fg = mk(VW, VH); bakeGoalKeeperFg(fg.getContext('2d'), cam, VW, VH, U); }
    const r = rng(role === 'st' ? 3 : 8), flags = [];
    for (let i = 0; i < 9; i++) flags.push({ x: 0.05 * VW + r() * 0.9 * VW, y: band.bTop - (far ? 4 : 8) * U - r() * Math.max(10, band.bTop * 0.45), team: i & 1, ph: r() * 6.28, len: ((far ? 10 : 22) + r() * 7) * U });
    return { bg, fg, cam, band, far, U, crowd: bakeCrowd(cam, VW, VH, band, U), flags, net: createNet(cam, role === 'st' ? 0.25 : 0.3), figs: new Map() };
  },
  draw(g, sc) {
    const { bk, P, time: T, cam } = sc, U = bk.U, VW = sc.VW;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low';
    const cheer = sc.goalAge >= 0 && sc.goalAge < 2.6;
    g.drawImage(cheer ? bk.crowd.c[Math.floor(T * 6) & 1] : bk.crowd.n[Math.floor(T * 4.5) & 3], 0, 0);
    // flags
    const k0 = kitAt(P.kits[0]), k1 = kitAt(P.kits[1]);
    g.lineCap = 'round';
    for (const f of bk.flags) {
      const kit = f.team ? k1 : k0, wave = cheer ? 1.8 : 1;
      const x = f.x, y = f.y - (cheer ? 4 * U * Math.abs(Math.sin(T * 9 + f.ph)) : 0), len = f.len, hh = len * 0.42;
      g.strokeStyle = '#dfe4ee'; g.lineWidth = Math.max(1, 1.5 * U); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - len); g.stroke();
      const n = 6, top = [], bot = [];
      for (let i = 0; i <= n; i++) { const o = Math.sin(T * 7 + f.ph + i * 0.8) * (0.4 + i * 0.5) * U * wave * 1.6; top.push(x + i * len * 0.2, y - len + o); bot.push(x + i * len * 0.2, y - len + hh + o * 0.9); }
      g.beginPath(); g.moveTo(top[0], top[1]); for (let i = 2; i < top.length; i += 2) g.lineTo(top[i], top[i + 1]);
      for (let i = bot.length - 2; i >= 0; i -= 2) g.lineTo(bot[i], bot[i + 1]);
      g.closePath(); g.fillStyle = kit.shirt; g.fill();
      g.beginPath(); g.moveTo(top[0], (top[1] + bot[1]) / 2 - hh * 0.12);
      for (let i = 2; i < top.length; i += 2) g.lineTo(top[i], (top[i + 1] + bot[i + 1]) / 2 - hh * 0.12);
      for (let i = top.length - 2; i >= 0; i -= 2) g.lineTo(top[i], (top[i + 1] + bot[i + 1]) / 2 + hh * 0.12);
      g.closePath(); g.fillStyle = kit.shade; g.fill();
    }
    // camera flashes (soft stars)
    const slot = Math.floor(T * 9), fr = T * 9 - slot, rate = cheer ? 0.55 : 0.1;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 7; i++) {
      const hsh = Math.sin(slot * 12.9898 + i * 78.233) * 43758.5453, v = hsh - Math.floor(hsh);
      if (v > rate) continue;
      const h2 = Math.sin(slot * 4.1 + i * 9.7) * 9631.7, w = h2 - Math.floor(h2);
      const fx = w * VW, fy = 8 * U + ((v * 977) % 1) * Math.max(10, bk.band.bTop - 20 * U), a = 1 - fr, R = 14 * U * (0.6 + 0.4 * a);
      const rg = g.createRadialGradient(fx, fy, 0, fx, fy, R); rg.addColorStop(0, 'rgba(255,255,240,' + 0.95 * a + ')'); rg.addColorStop(0.25, 'rgba(255,250,215,' + 0.4 * a + ')'); rg.addColorStop(1, 'rgba(255,245,200,0)');
      g.fillStyle = rg; g.fillRect(fx - R, fy - R, 2 * R, 2 * R);
      g.strokeStyle = 'rgba(255,255,235,' + 0.5 * a + ')'; g.lineWidth = Math.max(1, U); g.beginPath(); g.moveTo(fx - R * 1.3, fy); g.lineTo(fx + R * 1.3, fy); g.moveTo(fx, fy - R * 1.3); g.lineTo(fx, fy + R * 1.3); g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    g.drawImage(bk.bg, 0, 0);

    const amp = sc.goalAge >= 0 ? bulgeAmp(sc.goalAge) : 0, striker = sc.role === 'st';
    const net = { col: striker ? 'rgba(240,246,244,0.42)' : 'rgba(236,242,240,0.3)', hiCol: 'rgba(255,255,255,0.8)', lw: Math.max(1, 1.1 * U), snap: false };
    if (striker) bk.net.draw(g, sc.impact, amp, net);

    // actors
    const shadow = (x, d, rad, alpha) => {
      project(cam, x, 0, d, o1);
      const rx = Math.max(3 * U, rad * o1.s * 1.5), ry = rx * 0.34;
      const sp = shadowSprite(); g.globalAlpha = Math.min(1, alpha * 3);
      g.drawImage(sp, o1.x - rx, o1.y - ry * 1.2, rx * 2, ry * 2.4);
      g.globalAlpha = 1;
    };
    const fig = (kind, view, kit, team, pose, x, d, mirror, scale) => {
      project(cam, x, 0, d, o1);
      const ppm = Math.max(6, o1.s * scale);
      const fgr = buildFigureOps(kind, view, kit, team, pose, ppm, mirror, true);
      g.save(); g.translate(o1.x - fgr.ax, o1.y - fgr.ay);
      vecFigure(g, fgr.ops, Math.max(0.9, ppm * 0.022));
      g.restore();
    };
    const st = P.st, ball = P.ball, kp = P.kp;
    shadow(sc.kx * 0.6 + kp.x * 0.4, sc.kd, 0.5, 0.25);
    shadow(st.x, st.d, 0.42, 0.25);
    for (let i = 0; i < 3; i++) {
      const id = sc.order[i];
      if (id === 0) fig('gk', sc.gkView, sc.keeperKit, 1 - P.shooter, sc.kposeR.pose, sc.kx, sc.kd, sc.kMirror, 1);
      else if (id === 1) fig('st', sc.stView, sc.shooterKit, P.shooter, sc.sposeR.pose, st.x, st.d, false, sc.sScale);
      else {
        const big = P.phase === 'flight';
        if (big) {
          project(cam, ball.x, ball.y, ball.d, o2);
          sc.trail.push(o2.x, o2.y); if (sc.trail.length > 12) sc.trail.splice(0, 2);
          for (let j = 0; j < sc.trail.length - 2; j += 2) {
            const a = j / sc.trail.length;
            g.fillStyle = 'rgba(255,255,255,' + (0.05 + a * 0.22) + ')';
            g.beginPath(); g.arc(sc.trail[j], sc.trail[j + 1], (0.4 + a * 0.6) * 0.0098 * VW * 0.8, 0, TAU); g.fill();
          }
        } else sc.trail.length = 0;
        project(cam, ball.x, ball.y, ball.d, o1);
        const rpx = Math.max(0.0098 * VW, 0.11 * o1.s * (big ? 1.25 : 1));
        shadow(ball.x, ball.d, 0.12 + 0.05 * Math.min(1, ball.y / 2), Math.max(0.12, 0.34 - ball.y * 0.1));
        project(cam, ball.x, ball.y, ball.d, o1);
        drawBallVec(g, o1.x, o1.y, rpx, ball.spin || 0);
      }
    }
    if (bk.fg) { g.drawImage(bk.fg, 0, 0); bk.net.draw(g, sc.impact, amp, net); }
  },
};
