// Pixel-art players (about 12x16 px) built from a tiny limb rasteriser, palette-swapped per kit/skin/hair.
// Frames are generated once as palette-index grids; per player (kit, keeper, skin, hair style) they are baked
// into Uint32Array colour frames (with a 1px outline) and cached. Per frame we only blit. Zero allocation.
import { put, putA, pack, hex32 } from './pitch.js';
import { worldToScreen } from './camera.js';
import { kitAt, hexToRgb } from './kits.js';

// ---- palette codes
export const C = {
  _: 0, hair: 1, hairD: 2, skin: 3, skinD: 4, shirt: 5, shirtD: 6, trim: 7, shorts: 8, shortsD: 9,
  sock: 10, stripe: 11, sockD: 12, boot: 13, bootL: 14, glove: 15, eye: 16, line: 17, dust: 18, dustD: 19, gloveX: 20,
};
const NPAL = 24;

// ---- grid helpers
const grid = (w, h) => new Uint8Array(w * h);
function setp(g, w, h, x, y, c) { if (x >= 0 && x < w && y >= 0 && y < h) g[y * w + x] = c; }
function trace(pts) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    let [x0, y0] = pts[i]; const [x1, y1] = pts[i + 1];
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (i === 0 || out.length === 0 || x0 !== out[out.length - 1][0] || y0 !== out[out.length - 1][1]) out.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  if (out.length === 0) out.push(pts[0]);
  return out;
}
// width-2 stroke: second pixel goes beside the line (x+1 for steep lines, y+1 for flat lines)
function side(t, i) {
  const a = t[Math.max(0, i - 1)], b = t[Math.min(t.length - 1, i + 1)];
  return Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? [0, 1] : [1, 0];
}

class Pose {
  constructor(w, h, ax, gy) {
    this.w = w; this.h = h; this.ax = ax; this.gy = gy;
    this.G = grid(w, h); this.F = grid(w, h); this.head = [0, 0]; this.lift = 0; this.sh = [0, 5]; this.dust = 0;
  }
  p(x, y, c, front) { setp(front ? this.F : this.G, this.w, this.h, x, y, c); }
  rect(x, y, w, h, c, front) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.p(x + i, y + j, c, front); }
  leg(pts, near, boot, front) {
    const t = trace(pts), n = t.length;
    const cS = near ? C.shorts : C.shortsD, cK = near ? C.sock : C.sockD, cT = near ? C.stripe : C.sockD;
    const mid = Math.round((n - 1) * 0.55);
    for (let i = 0; i < n; i++) {
      const tt = n > 1 ? i / (n - 1) : 0;
      const c = tt < 0.22 ? cS : (i === mid ? cT : cK);
      const s = side(t, i);
      this.p(t[i][0], t[i][1], c, front); this.p(t[i][0] + s[0], t[i][1] + s[1], c, front);
    }
    const a = t[n - 1], bt = boot || [[0, 1], [1, 1], [2, 1]];
    for (let i = 0; i < bt.length; i++) this.p(a[0] + bt[i][0], a[1] + bt[i][1], C.boot, front);
    if (bt.length > 2) this.p(a[0] + bt[bt.length - 1][0], a[1] + bt[bt.length - 1][1] - 1, C.boot, front);
  }
  arm(pts, near, front) {
    const t = trace(pts), n = t.length;
    const cSl = near ? C.shirt : C.shirtD, cSk = near ? C.skin : C.skinD;
    for (let i = 0; i < n; i++) {
      const tt = n > 1 ? i / (n - 1) : 0, s = side(t, i);
      if (tt < 0.4) { this.p(t[i][0], t[i][1], cSl, front); this.p(t[i][0] + s[0], t[i][1] + s[1], cSl, front); }
      else if (i >= n - 2 && n > 3) {
        this.p(t[i][0], t[i][1], C.glove, front); this.p(t[i][0] + s[0], t[i][1] + s[1], C.gloveX, front);
      }
      else this.p(t[i][0], t[i][1], cSk, front);
    }
    if (n > 3) { // sleeve hem
      const k = t.findIndex((_, i) => i / (n - 1) >= 0.4);
      if (k > 0) this.p(t[k][0], t[k][1], near ? C.trim : C.shirtD, front);
    }
  }
}

// Upright body. o: L lean, B bob, head offset, arms/legs joint lists.
function upright(o) {
  const P = new Pose(14, 18, 6, 16);
  const L = o.L || 0, B = o.B || 0, T = 7 + B;
  P.head = [3 + L + (o.hx || 0), 1 + B + (o.hy || 0)];
  if (o.fa) P.arm(o.fa, false, false);
  if (o.fl) P.leg(o.fl, false, o.fb, false);
  for (let r = 0; r < 4; r++) {
    const x = 4 + Math.round(L * (3 - r) / 3);
    for (let i = 0; i < 5; i++) P.p(x + i, T + r, i === 0 ? C.shirtD : C.shirt, false);
    if (r === 0) { P.p(x + 2, T, C.trim, false); P.p(x + 3, T, C.trim, false); }
    if (r === 3) P.p(x + 1, T + r, C.shirtD, false);
  }
  P.rect(4, T + 4, 5, 2, C.shorts, false); P.p(4, T + 4, C.shortsD, false); P.p(4, T + 5, C.shortsD, false);
  if (o.nl) P.leg(o.nl, true, o.nb, true);
  if (o.na) P.arm(o.na, true, true);
  if (o.extra) o.extra(P);
  P.sh = [0, 5];
  P.spec = { k: 'up', o };
  return P;
}

function standPose(B, up) {
  const T = 7 + B;
  return upright({ B,
    fa: [[5, T + 1], [4, T + 3], [3, T + 4]],
    na: [[6, T + 1], [6, T + 3], [6, T + 4]],
    fl: [[5, 12 + B], [5, 15]], nl: [[7, 12 + B], [7, 15]], fb: [[0, 1], [1, 1], [2, 1]], nb: [[0, 1], [1, 1], [2, 1]] });
}

function runPose(ph, L, S) {
  // S = stride extension (0 normal, 1 sprint)
  const T = 7, sx = 6 + L;
  const fwd = (hx) => [[hx, 12], [hx + 2 + S, 13], [hx + 3 + S, 15]];
  const bck = (hx) => [[hx, 12], [hx - 1, 13], [hx - 3 - S, 14]];
  const under = (hx) => [[hx, 12], [hx, 14], [hx, 15]];
  const lift = (hx) => [[hx, 12], [hx + 2, 13], [hx, 14]];
  const bootD = [[0, 1], [1, 1]];
  const bootDn = [[0, 1], [0, 2], [1, 2]];
  const armF = [[sx, T + 1], [sx + 2, T + 2], [sx + 3 + S, T + 1]];
  const armB = [[sx, T + 1], [sx - 2, T + 2], [sx - 3 - S, T + 1]];
  const armM1 = [[sx, T + 1], [sx + 1, T + 3], [sx + 2, T + 3]];
  const armM2 = [[sx, T + 1], [sx - 1, T + 3], [sx - 1, T + 4]];
  const o = { L, B: ph === 1 || ph === 3 ? 1 : 0 };
  if (ph === 0) Object.assign(o, { nl: fwd(7), fl: bck(5), fb: bootDn, na: armB, fa: armF });
  if (ph === 1) Object.assign(o, { nl: under(7), fl: lift(5), fb: bootD, na: armM2, fa: armM1 });
  if (ph === 2) Object.assign(o, { fl: fwd(5), nl: bck(7), nb: bootDn, fa: armB, na: armF });
  if (ph === 3) Object.assign(o, { fl: under(5), nl: lift(7), nb: bootD, fa: armM2, na: armM1 });
  if (o.B) { // body dips: shift hips down one px (legs start lower)
    for (const k of ['nl', 'fl']) if (o[k]) o[k] = o[k].map(([x, y], i) => i === 0 ? [x, y + 1] : [x, y]);
  }
  const P = upright(o);
  return P;
}

function kickPose(stage) {
  const T = 7;
  if (stage === 0) { // wind-up: leg cocked behind, arms out
    return upright({ L: -1, hx: 0,
      fa: [[5, T + 1], [7, T + 2], [9, T + 2]], na: [[5, T + 1], [3, T + 2], [2, T + 1]],
      fl: [[5, 12], [5, 15]], fb: [[0, 1], [1, 1], [2, 1]],
      nl: [[7, 12], [5, 13], [2, 13]], nb: [[0, 1], [0, 2], [1, 2]] });
  }
  if (stage === 1) { // strike: leg whips through, long leg forward
    return upright({ L: 1,
      fa: [[6, T + 1], [8, T + 2], [10, T + 2]], na: [[6, T + 1], [4, T + 2], [2, T + 3]],
      fl: [[5, 12], [4, 15]], fb: [[0, 1], [1, 1], [2, 1]],
      nl: [[7, 12], [9, 13], [12, 13]], nb: [[1, 0], [1, 1], [2, 1]] });
  }
  return upright({ L: 1, hx: 0, // follow through
    fa: [[6, T + 1], [8, T + 1], [10, T]], na: [[6, T + 1], [4, T + 2], [3, T + 3]],
    fl: [[5, 12], [5, 15]], fb: [[0, 1], [1, 1], [2, 1]],
    nl: [[7, 12], [9, 11], [11, 10]], nb: [[1, 0], [1, 1], [2, 0]] });
}

function pokePose() {
  const T = 7;
  return upright({ L: 2,
    fa: [[7, T + 1], [5, T + 2], [3, T + 3]], na: [[7, T + 1], [9, T + 3], [10, T + 4]],
    fl: [[5, 12], [4, 14], [3, 15]], fb: [[0, 1], [1, 1], [2, 1]],
    nl: [[7, 12], [10, 13], [12, 14]], nb: [[1, 1], [1, 2], [2, 1], [2, 2]] });
}

function throwPose() {
  const T = 7;
  return upright({ B: 0, hy: 0,
    fa: [[5, T + 1], [5, T - 2], [6, T - 5]],
    na: [[7, T + 1], [7, T - 2], [8, T - 5]],
    fl: [[5, 12], [4, 15]], nl: [[7, 12], [8, 15]], fb: [[0, 1], [1, 1], [2, 1]], nb: [[0, 1], [1, 1], [2, 1]] });
}

function upPose(frame) {
  const T = 7;
  const B = frame ? -1 : 0;
  const t = T + B;
  return upright({ B,
    fa: [[5, t + 1], [3, t - 2], [2, t - 5]],
    na: [[7, t + 1], [9, t - 2], [10, t - 5]],
    fl: [[5, 12 + B], frame ? [3, 14] : [4, 15]], nl: [[7, 12 + B], frame ? [9, 14] : [8, 15]],
    fb: frame ? [[0, 1], [1, 1]] : [[0, 1], [1, 1], [2, 1]], nb: frame ? [[0, 1], [1, 1]] : [[0, 1], [1, 1], [2, 1]] });
}

// horizontal bodies: 22 x 12, anchor ax=9, ground gy=10
function horiz(o) {
  const P = new Pose(24, 14, 10, 11);
  P.head = o.head;
  if (o.fa) P.arm(o.fa, false, false);
  if (o.fl) P.leg(o.fl, false, o.fb, false);
  const [tx, ty] = o.torso; // torso: 5 long (x) by 4 tall (y)
  for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) P.p(tx + i, ty + r, r === 3 ? C.shirtD : C.shirt, false);
  P.p(tx + 4, ty, C.trim, false); P.p(tx + 4, ty + 1, C.trim, false);
  const [sx, sy] = o.shorts;
  P.rect(sx, sy, 2, 4, C.shorts, false); P.rect(sx, sy + 3, 2, 1, C.shortsD, false);
  if (o.nl) P.leg(o.nl, true, o.nb, true);
  if (o.na) P.arm(o.na, true, true);
  P.lift = o.lift || 0; P.sh = o.sh || [0, 8];
  if (o.dust) P.dust = o.dust;
  P.spec = { k: 'horiz', o };
  return P;
}

function divePose() {
  return horiz({ head: [14, 3], torso: [9, 6], shorts: [7, 6], lift: 3, sh: [1, 9],
    fa: [[11, 6], [15, 4], [19, 3]], na: [[11, 7], [15, 6], [20, 5]],
    fl: [[7, 7], [3, 8], [0, 8]], fb: [[-1, 0], [-1, 1]], nl: [[7, 8], [4, 10], [1, 10]], nb: [[-1, 0], [-1, 1]] });
}
function downPose(stage) {
  if (stage === 0) { // lying on the back, head right
    return horiz({ head: [14, 4], torso: [9, 7], shorts: [7, 7], lift: 0, sh: [1, 9],
      fa: [[10, 8], [8, 11], [6, 11]], na: [[12, 8], [13, 11], [11, 12]],
      fl: [[7, 8], [4, 8], [1, 9]], fb: [[-1, 0], [-1, 1]], nl: [[7, 9], [5, 10], [2, 11]], nb: [[-1, 0], [-1, 1]] });
  }
  // sitting up, getting up
  const P = new Pose(14, 18, 6, 16);
  P.head = [4, 6];
  P.arm([[6, 13], [9, 14], [10, 15]], false, false);
  P.leg([[5, 15], [8, 14], [10, 15]], false, [[0, 1], [1, 1]], false);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) P.p(5 + i - Math.floor(r / 2), 12 + r, i === 0 ? C.shirtD : C.shirt, false);
  P.rect(4, 15, 4, 2, C.shorts, false);
  P.leg([[5, 16], [9, 16], [11, 15]], true, [[0, 1], [1, 1]], true);
  P.arm([[7, 13], [8, 15], [8, 16]], true, true);
  P.sh = [0, 6];
  P.spec = { k: 'sit' };
  return P;
}

function slidePose(stage) {
  // low, leaning back, near leg stretched forward along the ground, dust behind
  const P = horiz({ head: [4 - (stage ? 1 : 0), 2 + 1], torso: [6, 6], shorts: [8, 7], lift: 0, sh: [2, 9],
    fa: [[7, 7], [5, 9], [3, 10]], na: [[8, 7], [10, 6], [12, 6]],
    fl: [[9, 9], [12, 9], [15, 10]], fb: [[0, -1], [1, 0], [1, 1]],
    nl: [[10, 10], [14, 10], [18, 10]], nb: [[1, -1], [1, 0], [2, 0]] });
  // bent far leg and dust
  const d = (x, y, c) => P.p(x, y, c, false);
  const pts = stage ? [[0, 9], [1, 8], [2, 10], [0, 11], [3, 11], [1, 10], [2, 7], [0, 6]] : [[2, 10], [1, 11], [3, 11], [0, 10]];
  pts.forEach(([x, y], i) => d(x, y, i % 2 ? C.dustD : C.dust));
  P.dust = 1;
  P.spec.dustPts = pts;
  return P;
}

// ---- frame registry
const DEFS = {
  stand0: standPose(0), stand1: standPose(1),
  run0: runPose(0, 1, 0), run1: runPose(1, 1, 0), run2: runPose(2, 1, 0), run3: runPose(3, 1, 0),
  srun0: runPose(0, 2, 1), srun1: runPose(1, 2, 1), srun2: runPose(2, 2, 1), srun3: runPose(3, 2, 1),
  kick0: kickPose(0), kick1: kickPose(1), kick2: kickPose(2),
  poke: pokePose(), throw: throwPose(), up0: upPose(0), up1: upPose(1),
  dive: divePose(), down0: downPose(0), down1: downPose(1), slide0: slidePose(0), slide1: slidePose(1),
};
export const FRAME_SPECS = DEFS;
export const FRAME_NAMES = Object.keys(DEFS);
export const FRAMES = {};
FRAME_NAMES.forEach((k, i) => {
  const P = DEFS[k];
  FRAMES[k] = { id: i, name: k, w: P.w, h: P.h, ax: P.ax, gy: P.gy, lift: P.lift, sh: P.sh };
});

// ---- hair styles (7 wide x 6 tall, face right): h hair, g dark hair, s skin, S skin shade, E eye
const HEADS = [
  ['..hhhh.', '.hhhhhh', '.hhhhss', '.hSssEs', '..ssssS', '...sss.'], // short
  ['.hhhhh.', 'hhhhhhh', 'hhhhhss', 'hhSssEs', '.hssssS', '...sss.'], // curly
  ['..ssss.', '.ssssss', '.sssss.', '.sSssEs', '..ssssS', '...sss.'], // bald
  ['..hhhh.', '.hhhhhh', 'hhhhhss', 'hhSssEs', 'hh.sssS', 'h..sss.'], // long / ponytail
  ['..hhh..', '.shhhss', '.ssssss', '.sSssEs', '..ssssS', '...sss.'], // mohawk
];
const HCODE = { '.': 0, h: C.hair, g: C.hairD, s: C.skin, S: C.skinD, E: C.eye };
export const HAIR_STYLES = HEADS.length;
const HEADPX = HEADS.map(rows => rows.map(r => Array.from(r, ch => HCODE[ch])));

const HAIR = ['#3a2614', '#d8a838', '#141414', '#7a3b16', '#a8501e', '#bcbcbc'].map(hex32);
const SKIN = ['#f1c39b', '#c68a5a', '#8a5a3a', '#e8b08a', '#d9a577'].map(hex32);
const lum = c => { const [r, g, b] = hexToRgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
const shade = (c, f) => pack(((c & 255) * f) | 0, (((c >> 8) & 255) * f) | 0, (((c >> 16) & 255) * f) | 0);
const lighten = (c, f) => pack(Math.min(255, (c & 255) + (255 - (c & 255)) * f) | 0, Math.min(255, ((c >> 8) & 255) + (255 - ((c >> 8) & 255)) * f) | 0, Math.min(255, ((c >> 16) & 255) + (255 - ((c >> 16) & 255)) * f) | 0);
const OUTLINE = pack(18, 20, 28);

export const hairStyleFor = idx => (idx * 2 + (idx > 4 ? 1 : 0)) % HAIR_STYLES;

// Fill pal (Uint32Array(NPAL)) for a player. gk: keeper kit.
export function makePalette(pal, kitIdx, gk, playerIdx) {
  const k = kitAt(kitIdx);
  const shirt = gk ? k.gkShirt : k.shirt;
  const hair = HAIR[(playerIdx * 7 + 3) % HAIR.length], skin = SKIN[(playerIdx * 3 + 1) % SKIN.length];
  const shorts = hex32(k.shorts), sock = hex32(gk ? k.gkShirt : k.socks);
  pal.fill(0);
  pal[C.hair] = hair; pal[C.hairD] = shade(hair, 0.7);
  pal[C.skin] = skin; pal[C.skinD] = shade(skin, 0.78);
  const dark = lum(shirt) < 85; // very dark kits: lift the lit side so the figure does not turn into a black blob
  pal[C.shirt] = dark ? lighten(hex32(shirt), 0.22) : hex32(shirt); pal[C.shirtD] = dark ? hex32(shirt) : hex32(gk ? k.gkShade : k.shade);
  pal[C.trim] = lum(shirt) > 150 ? hex32('#1c2a54') : hex32('#ffffff');
  pal[C.shorts] = gk ? hex32(k.gkShade) : (lum(k.shorts) < 85 ? lighten(shorts, 0.18) : shorts); pal[C.shortsD] = shade(pal[C.shorts], 0.72);
  pal[C.sock] = lum(gk ? k.gkShirt : k.socks) < 85 ? lighten(sock, 0.22) : sock; pal[C.sockD] = shade(sock, 0.72);
  const sl = lum(gk ? k.gkShirt : k.socks);
  pal[C.stripe] = sl > 150 ? hex32(lum(shirt) > 150 ? k.shorts : shirt) : hex32('#ffffff');
  pal[C.boot] = hex32('#17171c'); pal[C.bootL] = hex32('#4a4a54');
  pal[C.glove] = pal[C.gloveX] = gk ? hex32(lum(k.gkShirt) > 170 ? '#262a36' : '#ffffff') : skin;
  pal[C.eye] = hex32('#14141c'); pal[C.line] = OUTLINE;
  pal[C.dust] = hex32('#e4d6ae'); pal[C.dustD] = hex32('#b8a97f');
}

const tmpPal = new Uint32Array(NPAL);
// Bake all frames for one player into colour arrays. Returns { px: [Uint32Array per frame id] }.
export function bakePlayer(kitIdx, gk, playerIdx) {
  makePalette(tmpPal, kitIdx, gk, playerIdx);
  const pal = Uint32Array.from(tmpPal);
  const style = HEADPX[hairStyleFor(playerIdx)];
  const px = [];
  for (let f = 0; f < FRAME_NAMES.length; f++) {
    const P = DEFS[FRAME_NAMES[f]], w = P.w, h = P.h, n = w * h;
    const cg = new Uint8Array(n);
    cg.set(P.G);
    const [hx, hy] = P.head;
    for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
      const c = style[y][x]; if (c) setp(cg, w, h, hx + x, hy + y, c);
    }
    for (let i = 0; i < n; i++) if (P.F[i]) cg[i] = P.F[i];
    for (let i = 0; i < n; i++) { // outfield: hands are plain skin, no glove extension
      if (cg[i] === C.gloveX && !gk) cg[i] = 0;
      else if (cg[i] === C.gloveX) cg[i] = C.glove;
    }
    const out = new Uint32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = cg[y * w + x];
      if (c) { out[y * w + x] = pal[c]; continue; }
      const nb = (xx, yy) => { if (xx < 0 || yy < 0 || xx >= w || yy >= h) return false; const q = cg[yy * w + xx]; return q !== 0 && q !== C.dust && q !== C.dustD; };
      if (nb(x - 1, y) || nb(x + 1, y) || nb(x, y - 1) || nb(x, y + 1)) out[y * w + x] = OUTLINE;
    }
    px.push(out);
  }
  return { px, pal };
}

// Pick the frame for an animation state.
export function frameFor(anim, animTime, speed, sprint) {
  const t = animTime || 0;
  switch (anim) {
    case 'run': {
      let rate = Math.max(7, Math.min(16, 6 + speed * 1.3));
      if (sprint) rate = Math.min(21, rate * 1.25 + 2);
      return FRAMES[(sprint ? 'srun' : 'run') + (Math.floor(t * rate) & 3)];
    }
    case 'kick': return FRAMES[t < 0.1 ? 'kick0' : t < 0.26 ? 'kick1' : 'kick2'];
    case 'throw': return FRAMES.throw;
    case 'up': return FRAMES[Math.floor(t * 6) & 1 ? 'up1' : 'up0'];
    case 'dive': return FRAMES.dive;
    case 'down': return FRAMES[t < 0.32 ? 'down0' : 'down1'];
    case 'slide': return FRAMES[t < 0.1 ? 'slide0' : 'slide1'];
    case 'poke': return FRAMES.poke;
    default: return FRAMES['stand' + (Math.floor(t * 2.2) & 1)];
  }
}

// sx, sy = ground point (feet) in world-canvas pixels. spr = bakePlayer() result.
export function drawPlayer(buf, sx, sy, fr, spr, mirror, anim, animTime, sprint) {
  const BK = 0xff000000, dir = mirror ? -1 : 1;
  // soft shadow: 2 rows, wider and offset for lying poses
  const hw = fr.sh[1], cx = sx + dir * fr.sh[0];
  for (let i = -hw; i <= hw; i++) {
    const e = Math.abs(i) / (hw + 1);
    putA(buf, cx + i, sy + 1, BK, 0.34 * (1 - e * e * 0.6));
    if (Math.abs(i) < hw - 1) putA(buf, cx + i, sy, BK, 0.16);
  }
  if (sprint && anim === 'run') { // dust puffs behind the feet
    const k = Math.floor(animTime * 10) % 3;
    const DU = pack(206, 190, 150);
    putA(buf, sx - dir * (5 + k * 2), sy - k, DU, 0.5 - k * 0.12);
    putA(buf, sx - dir * (7 + k * 2), sy - k - 1, DU, 0.3 - k * 0.07);
  }
  let oy = fr.lift;
  if (anim === 'up') oy += 0;
  const w = fr.w, h = fr.h, d = spr.px[fr.id], x0 = mirror ? sx + fr.ax : sx - fr.ax, y0 = sy - fr.gy - oy;
  for (let ry = 0; ry < h; ry++) {
    const yy = y0 + ry, row = ry * w;
    for (let rx = 0; rx < w; rx++) {
      const c = d[row + rx];
      if (c === 0) continue;
      put(buf, mirror ? x0 - rx : x0 + rx, yy, c);
    }
  }
}

const WHITE = hex32('#ffffff'), DARK = hex32('#222222'), GREY = hex32('#aaaaaa');
const BALL = [[0, -1], [-1, 0], [0, 0], [1, 0], [0, 1], [1, -1], [-1, 1]];
const tmp = [0, 0], tmp2 = [0, 0];
export function drawBall(buf, cam, bx, by, bz) {
  const g = worldToScreen(cam, bx, by, 0, tmp), gx = g[0], gy = g[1];
  const sa = 0.4 * Math.max(0.35, 1 - bz * 0.12);
  const sw = bz > 2.5 ? 2 : 1;
  for (let i = -sw; i <= sw; i++) putA(buf, gx + i, gy, 0xff000000, sa);
  const b = worldToScreen(cam, bx, by, bz + 0.25, tmp2), x = b[0], y = b[1];
  for (let i = 0; i < BALL.length; i++) put(buf, x + BALL[i][0], y + BALL[i][1], WHITE);
  put(buf, x, y, DARK); put(buf, x + 1, y + 1, GREY);
}
