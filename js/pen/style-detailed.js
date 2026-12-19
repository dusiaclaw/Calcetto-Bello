// DETAILED penalty look: rich 16-bit scene at 512 px wide (crisp pixels). Shaded, striped, textured grass; floodlight glow
// and light shafts; roof edge; an ANIMATED crowd (bobbing spectators, waving flags in the team colours, camera flashes, the
// whole crowd jumps on a goal); shaded sprites with faces / shirt numbers / names; a net mesh that bulges where the ball hit it;
// a ball with shading and a spinning panel pattern; soft double shadows.
// Static layers are pre-baked; the crowd is 4 + 2 pre-baked frames, flags/flashes/net are drawn per frame.
import { bakeBackground, boardBand, drawGoalStriker, drawGoalKeeperFg } from './scene.js';
import { drawRasterActors, softShadow } from './actors.js';
import { createNet, bulgeAmp } from './net.js';
import { kitAt } from '../render/kits.js';

const OPT = { hi: true, S: 2, shadow: softShadow };
const rng = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const SKIN = ['#f1c39b', '#d9a577', '#c68a5a', '#8a5a3a', '#3a2614', '#d8a838'];
const SHIRT = ['#e8423a', '#2f6bff', '#ffffff', '#ffd23f', '#3ad07a', '#c0c8d8', '#ff8a1f', '#8a4fd0', '#34343c'];

function shadeCss(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return 'rgb(' + Math.min(255, ((n >> 16) & 255) * f | 0) + ',' + Math.min(255, ((n >> 8) & 255) * f | 0) + ',' + Math.min(255, (n & 255) * f | 0) + ')';
}

function bakeCrowd(cam, VW, VH, band) {
  const far = cam.kind !== 'st';
  const rowH = far ? 3 : 6, colW = far ? 3 : 6;
  const h = Math.max(4, Math.min(VH, band.bTop));
  const r = rng(far ? 31 : 17);
  const rows = Math.ceil(h / rowH) + 1, cols = Math.ceil(VW / colW) + 1;
  const people = [];
  for (let j = 0; j < rows; j++) {
    const yb = h - j * rowH;                       // bottom of this row (j = 0 is the front row at the boards)
    const dark = Math.max(0.3, 1 - j / rows * 0.65);
    for (let i = 0; i < cols; i++) {
      const x = i * colW + ((j & 1) ? colW / 2 : 0) | 0;
      if (r() < (far ? 0.12 : 0.1)) continue;      // empty seat
      people.push({ x, y: yb, skin: SKIN[(r() * SKIN.length) | 0], shirt: SHIRT[(r() * SHIRT.length) | 0], ph: (r() * 4) | 0, bob: r() < 0.55, jump: r() < 0.75, dark });
    }
  }
  const frame = (kind, f) => {
    const cv = document.createElement('canvas'); cv.width = VW; cv.height = h;
    const g = cv.getContext('2d');
    const sg = g.createLinearGradient(0, 0, 0, h); sg.addColorStop(0, '#0b1020'); sg.addColorStop(1, '#232c44');
    g.fillStyle = sg; g.fillRect(0, 0, VW, h);
    for (const p of people) {
      let dy = 0, arms = false;
      if (kind === 'n') { if (p.bob) dy = [0, -1, 0, 0][(p.ph + f) & 3]; }
      else if (p.jump) { dy = f ? -1 : -3; arms = true; }
      const x = p.x, y = p.y + dy, d = p.dark;
      const hs = far ? 2 : 3, bw = far ? 3 : 5, bh = far ? 2 : 3;
      g.fillStyle = shadeCss(p.shirt, d);
      g.fillRect(x - (bw >> 1), y - bh, bw, bh + (far ? 0 : 1));
      g.fillStyle = shadeCss(p.skin, d * 1.05);
      if (far) g.fillRect(x - 1, y - bh - hs, 2, hs);
      else { g.fillRect(x - 1, y - bh - 3, 3, 3); g.fillRect(x - 2, y - bh - 2, 5, 1); }
      if (arms) { g.fillStyle = shadeCss(p.skin, d); g.fillRect(x - (bw >> 1) - 1, y - bh - hs - (far ? 1 : 2), 1, far ? 3 : 4); g.fillRect(x + (bw >> 1) + (far ? 0 : 1), y - bh - hs - (far ? 1 : 2), 1, far ? 3 : 4); }
    }
    return cv;
  };
  return { n: [0, 1, 2, 3].map(f => frame('n', f)), c: [0, 1].map(f => frame('c', f)), h };
}

// roof edge, truss lines and floodlight glow + light shafts (drawn over the crowd, part of the static layer)
function bakeAtmosphere(g, VW, VH, band, far) {
  const top = Math.max(6, Math.round(VH * (far ? 0.05 : 0.07)));
  let gr = g.createLinearGradient(0, 0, 0, top * 2.2); gr.addColorStop(0, 'rgba(6,8,16,0.98)'); gr.addColorStop(0.55, 'rgba(8,10,20,0.85)'); gr.addColorStop(1, 'rgba(8,10,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, VW, top * 2.2);
  g.fillStyle = '#0a0d16'; g.fillRect(0, 0, VW, top * 0.8);
  g.fillStyle = '#3a4560'; g.fillRect(0, Math.round(top * 0.8), VW, 1);
  g.fillStyle = 'rgba(8,10,18,0.7)';
  for (let x = 16; x < VW; x += 64) g.fillRect(x, 0, 2, Math.round(top * 1.6));
  // light shafts + glows
  g.globalCompositeOperation = 'lighter';
  for (const fx of [0.14, 0.5, 0.86]) {
    const x = VW * fx, y = top * 0.55;
    const sh = g.createLinearGradient(x, y, x, band.bTop + 10);
    sh.addColorStop(0, 'rgba(255,244,210,0.2)'); sh.addColorStop(1, 'rgba(255,244,210,0)');
    g.fillStyle = sh;
    g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y); g.lineTo(x + (fx - 0.5) * VW * 0.45 + VW * 0.17, band.bTop + 10); g.lineTo(x + (fx - 0.5) * VW * 0.45 - VW * 0.17, band.bTop + 10); g.closePath(); g.fill();
    const rg = g.createRadialGradient(x, y, 0, x, y, VW * 0.12);
    rg.addColorStop(0, 'rgba(255,248,225,0.95)'); rg.addColorStop(0.12, 'rgba(255,240,200,0.5)'); rg.addColorStop(1, 'rgba(255,230,170,0)');
    g.fillStyle = rg; g.fillRect(x - VW * 0.12, 0, VW * 0.24, VW * 0.12);
  }
  g.globalCompositeOperation = 'source-over';
  // lamp heads
  g.fillStyle = '#fffbe8';
  for (const fx of [0.14, 0.5, 0.86]) for (let i = -2; i <= 2; i++) g.fillRect(Math.round(VW * fx + i * 5 - 1), Math.round(top * 0.5), 3, 2);
}

export const detailed = {
  name: 'detailed',
  layout(W, H) {
    const k = W / 512;
    return { VW: 512, VH: Math.ceil(H / k), k, css: 'pixelated' };
  },
  bake(role, cam, VW, VH) {
    const band = boardBand(cam), far = role !== 'st';
    const bg = document.createElement('canvas'); bg.width = VW; bg.height = VH;
    const g = bg.getContext('2d');
    const buf = bakeBackground(cam, VW, VH, 2, { rich: true, crowd: false });
    const im = g.createImageData(VW, VH); new Uint32Array(im.data.buffer).set(buf); g.putImageData(im, 0, 0);
    bakeAtmosphere(g, VW, VH, band, far);
    let fg = null;
    if (role === 'st') drawGoalStriker(g, cam, VW, VH, 2, { noMesh: true });
    else { fg = document.createElement('canvas'); fg.width = VW; fg.height = VH; drawGoalKeeperFg(fg.getContext('2d'), cam, VW, VH, 2, { noMesh: true }); }
    const r = rng(role === 'st' ? 5 : 9), flags = [];
    for (let i = 0; i < (far ? 9 : 8); i++) flags.push({ x: 30 + r() * (VW - 60), y: band.bTop - (far ? 3 : 6) - r() * Math.max(6, band.bTop * 0.5), team: i & 1, ph: r() * 6.28, len: (far ? 9 : 16) + r() * 5 });
    return { bg, fg, cam, band, far, crowd: bakeCrowd(cam, VW, VH, band), flags, net: createNet(cam, role === 'st' ? 0.25 : 0.3) };
  },
  draw(g, sc) {
    const { bk, P, time } = sc, cam = bk.cam, T = time;
    g.imageSmoothingEnabled = false;
    const cheer = sc.goalAge >= 0 && sc.goalAge < 2.6;
    const cf = cheer ? bk.crowd.c[Math.floor(T * 6) & 1] : bk.crowd.n[Math.floor(T * 4.5) & 3];
    g.drawImage(cf, 0, 0);
    // flags in the two team colours
    const k0 = kitAt(P.kits[0]), k1 = kitAt(P.kits[1]);
    for (const f of bk.flags) {
      const col = f.team ? k1.shirt : k0.shirt, col2 = f.team ? k1.shade : k0.shade;
      const wave = cheer ? 2.2 : 1;
      const x = Math.round(f.x), y = Math.round(f.y - (cheer ? 2 * Math.abs(Math.sin(T * 9 + f.ph)) : 0));
      g.fillStyle = '#d8dce6'; g.fillRect(x, y - f.len, 1, f.len);
      const n = bk.far ? 5 : 8, hgt = bk.far ? 3 : 5;
      for (let i = 0; i < n; i++) {
        const o = Math.sin(T * 7 + f.ph + i * 0.7) * (0.6 + i * 0.28) * wave;
        g.fillStyle = (i >> 1) & 1 ? col2 : col;
        g.fillRect(x + 1 + i, Math.round(y - f.len + o), 1, hgt);
      }
    }
    // camera flashes
    const slot = Math.floor(T * 9), fr = T * 9 - slot;
    const rate = cheer ? 0.55 : 0.1;
    for (let i = 0; i < 7; i++) {
      const hsh = Math.sin(slot * 12.9898 + i * 78.233) * 43758.5453; const v = hsh - Math.floor(hsh);
      if (v > rate) continue;
      const h2 = Math.sin(slot * 4.1 + i * 9.7) * 9631.7; const w = h2 - Math.floor(h2);
      const fx = Math.round(w * 512), fy = Math.round(6 + ((v * 977) % 1) * Math.max(8, bk.band.bTop - 14));
      const a = 1 - fr;
      g.fillStyle = 'rgba(255,255,235,' + (0.9 * a) + ')'; g.fillRect(fx - 1, fy - 1, 3, 3);
      g.fillStyle = 'rgba(255,255,220,' + (0.45 * a) + ')'; g.fillRect(fx - 3, fy, 7, 1); g.fillRect(fx, fy - 3, 1, 7);
    }
    g.drawImage(bk.bg, 0, 0);
    const amp = sc.goalAge >= 0 ? bulgeAmp(sc.goalAge) : 0;
    const striker = sc.role === 'st';
    const net = { col: striker ? 'rgba(235,242,238,0.4)' : 'rgba(230,238,234,0.3)', hiCol: 'rgba(255,255,255,0.75)', lw: 1, snap: true };
    if (striker) bk.net.draw(g, sc.impact, amp, net);
    drawRasterActors(g, sc, OPT);
    if (bk.fg) { g.drawImage(bk.fg, 0, 0); bk.net.draw(g, sc.impact, amp, net); }
  },
};
