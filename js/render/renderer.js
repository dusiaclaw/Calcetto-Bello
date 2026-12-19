// Calcetto Bello renderer. API: createRenderer(container) -> { render(state, view, dt), resize(), setOptions({ style, radar, camera }) }
// styles: 'classic' (256 px wide world), 'detailed' and 'smooth' (double resolution world); camera: 'close' | 'wide'.
import { geo, setGeometry, createCamera, worldToScreen, PL, PD } from './camera.js';
import { initPitch, drawBackground, drawLines, drawGoalNet, drawGoalFrame, drawFlag, look, pack } from './pitch.js';
import { bakePlayer, frameFor, drawPlayer, drawBall, FRAME_NAMES } from './sprites.js';
import { detailedSprites, smoothSprites, classicSprites, drawSprite, drawBallHi, META2 } from './sprites2x.js';
import { createHud } from './hud.js';
import { resolveKits } from './kits.js';

export { worldToScreen };

const K_PLAYER = 0, K_BALL = 1, K_NET = 2, K_FRAME = 3, K_FLAG = 4;

export function createRenderer(container) {
  const world = document.createElement('canvas');
  const hudCanvas = document.createElement('canvas');
  world.style.cssText = 'position:absolute;image-rendering:pixelated;image-rendering:crisp-edges;image-rendering:pixelated;display:block;touch-action:none;';
  hudCanvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';
  container.appendChild(world); container.appendChild(hudCanvas);
  const wctx = world.getContext('2d');
  const opts = { style: 'classic', radar: true, camera: 'close' };
  let applied = '';
  const hud = createHud(hudCanvas);
  const cam = createCamera();

  let img = null, buf = null, W = 0, H = 0, VH = 0, ox = 0, oy = 0, k = 1, time = 0;
  const proj = { cam: 40, flip: false, ox: 0, oy: 0, k: 1, time: 0, kits: [0, 1], S: 1, ks: 1, radar: true, halfM: 256 / 2 / 7.6 };
  const kitsOut = [0, 1];

  // reusable draw list
  const keys = new Float32Array(32), kind = new Uint8Array(32), arg = new Uint8Array(32), order = new Uint8Array(32);
  const pvx = new Float32Array(10), pvy = new Float32Array(10);
  const sprs = new Array(10).fill(null);
  const palKey = new Int32Array(10).fill(-1);

  function setOptions(o) {
    if (!o) return;
    if (o.style === 'classic' || o.style === 'detailed' || o.style === 'smooth') opts.style = o.style;
    if (o.camera === 'close' || o.camera === 'wide') opts.camera = o.camera;
    if (o.radar != null) opts.radar = !!o.radar;
    // geometry changes are applied at the start of the next frame
  }

  function resize() {
    const r = container.getBoundingClientRect();
    W = Math.round(r.width) || window.innerWidth; H = Math.round(r.height) || window.innerHeight;
    const S = opts.style === 'classic' ? 1 : 2;
    setGeometry(opts.camera === 'wide' ? 1.25 : 1, S, W, H);
    initPitch();
    look.style = opts.style; look.soft = opts.style === 'smooth';
    applied = opts.style + '|' + opts.camera;
    const VW = geo.VW; VH = geo.VH;
    world.width = VW; world.height = VH;
    world.style.imageRendering = opts.style === 'smooth' ? 'auto' : 'pixelated';
    img = wctx.createImageData(VW, VH); buf = new Uint32Array(img.data.buffer);
    k = Math.max(W / VW, H / VH);
    const cw = VW * k, ch = VH * k;
    ox = (W - cw) / 2; oy = (H - ch) / 2;
    world.style.left = ox + 'px'; world.style.top = oy + 'px';
    world.style.width = cw + 'px'; world.style.height = ch + 'px';
    const dpr = window.devicePixelRatio || 1;
    hud.resize(W, H, dpr);
    palKey.fill(-1);
  }

  const tA = [0, 0], tB = [0, 0];

  function render(state, view, dt) {
    if (!buf || applied !== opts.style + '|' + opts.camera) resize();
    time += dt;
    const S = geo.S, hi = S > 1, smooth = opts.style === 'smooth', VW = geo.VW;
    const flip = !!view.flip;
    const ball = state.ball, ps = state.players;
    resolveKits(state.kits, kitsOut);

    const bx = flip ? PL - ball.x : ball.x, bvx = flip ? -ball.vx : ball.vx;
    const cx = cam.update(bx, bvx, dt);

    drawBackground(buf, cx, time, state.phase === 'goal');
    drawLines(buf, cx);

    // build the depth-sorted draw list
    let n = 0;
    for (let i = 0; i < ps.length && i < 10; i++) {
      const p = ps[i];
      pvx[i] = flip ? PL - p.x : p.x; pvy[i] = flip ? PD - p.y : p.y;
      keys[n] = pvy[i]; kind[n] = K_PLAYER; arg[n] = i; n++;
    }
    keys[n] = (flip ? PD - ball.y : ball.y) + 0.01; kind[n] = K_BALL; arg[n] = 0; n++;
    keys[n] = 21; kind[n] = K_NET; arg[n] = 0; n++;
    keys[n] = 21; kind[n] = K_NET; arg[n] = 1; n++;
    keys[n] = 27; kind[n] = K_FRAME; arg[n] = 0; n++;
    keys[n] = 27; kind[n] = K_FRAME; arg[n] = 1; n++;
    keys[n] = -1; kind[n] = K_FLAG; arg[n] = 0; n++;
    keys[n] = PD + 1; kind[n] = K_FLAG; arg[n] = 1; n++;
    for (let i = 0; i < n; i++) {
      let j = i - 1; const key = keys[i];
      // insertion sort of indexes by key
      while (j >= 0 && keys[order[j]] > key) { order[j + 1] = order[j]; j--; }
      order[j + 1] = i;
    }
    for (let q = 0; q < n; q++) {
      const it = order[q], a = arg[it];
      switch (kind[it]) {
        case K_PLAYER: {
          const p = ps[a];
          const gk = p.role === 'gk', num = p.num | 0;
          const pk = kitsOut[p.team] * 4 + (gk ? 1 : 0) + (a << 8) + (num << 16);
          if (palKey[a] !== pk) {
            sprs[a] = !hi ? bakePlayer(kitsOut[p.team], gk, a) : smooth ? smoothSprites(kitsOut[p.team], gk, a) : detailedSprites(kitsOut[p.team], gk, a, num);
            palKey[a] = pk;
          }
          const s = worldToScreen(cx, pvx[a], pvy[a], 0, tA);
          const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          const fr = frameFor(p.anim, p.animTime || 0, speed, p.sprint === true);
          const face = flip ? -p.face : p.face;
          if (!hi) drawPlayer(buf, s[0], s[1], fr, sprs[a], face < 0, p.anim, p.animTime || 0, p.sprint === true);
          else drawSprite(buf, VW, geo.VH, s[0], s[1], fr.id, sprs[a], face < 0, p.anim, p.animTime || 0, p.sprint === true);
          break;
        }
        case K_BALL:
          if (!hi) drawBall(buf, cx, bx, flip ? PD - ball.y : ball.y, ball.z || 0);
          else {
            const by = flip ? PD - ball.y : ball.y, bz = ball.z || 0;
            const g0 = worldToScreen(cx, bx, by, 0, tA), gx = g0[0], gy = g0[1];
            const b0 = worldToScreen(cx, bx, by, bz + 0.25, tB);
            drawBallHi(buf, gx, gy, b0[0], b0[1], bz, S, smooth);
          }
          break;
        case K_NET: drawGoalNet(buf, cx, a); break;
        case K_FRAME: drawGoalFrame(buf, cx, a); break;
        default:
          if (a === 0) { drawFlag(buf, cx, 0, 0); drawFlag(buf, cx, PL, 0); }
          else { drawFlag(buf, cx, 0, PD); drawFlag(buf, cx, PL, PD); }
      }
    }
    wctx.putImageData(img, 0, 0);

    proj.cam = cx; proj.flip = flip; proj.ox = ox; proj.oy = oy; proj.k = k; proj.time = time; proj.kits = kitsOut;
    proj.S = S; proj.ks = k * S; proj.radar = opts.radar; proj.halfM = geo.halfM;
    hud.draw(state, view, proj);
  }

  return { render, resize, worldToScreen, setOptions };
}

// ---------------------------------------------------------------- style preview (settings screen)
const PV_W = 148, PV_H = 40; // logical (classic) pixels of the preview scene
const PV = [['stand0', 'stand'], ['run1', 'run'], ['kick1', 'kick'], ['slide1', 'slide'], ['dive', 'dive']];
let pvCanvas = null;
// Draw a strip of poses (stand, run, kick, slide, keeper dive) in the given style, scaled to fit the canvas.
export function drawStylePreview(canvas, style, kitIndex = 0) {
  const S = style === 'classic' ? 1 : 2, bw = PV_W * S, bh = PV_H * S;
  const ctx = canvas.getContext('2d');
  const buf = new Uint32Array(bw * bh);
  const g1 = pack(69, 163, 75), g2 = pack(60, 148, 67);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) buf[y * bw + x] = (((x / (10 * S)) | 0) & 1) ? g1 : g2;
  const mk = style === 'classic' ? classicSprites : style === 'smooth' ? smoothSprites : detailedSprites;
  const kit = kitIndex | 0, gkKit = kit;
  const n = PV.length, slot = PV_W / n;
  for (let i = 0; i < n; i++) {
    const [fname, anim] = PV[i], id = FRAME_NAMES.indexOf(fname), gk = fname === 'dive';
    const spr = mk(gkKit, gk, gk ? 0 : i + 1, gk ? 1 : [4, 5, 9, 10, 7][i] || 9);
    const sx = Math.round((slot * i + slot / 2 + (anim === 'slide' ? 3 : 0)) * S), sy = Math.round((PV_H - 9) * S);
    drawSprite(buf, bw, bh, sx, sy, id, spr, false, anim, 0.3, false);
  }
  const off = pvCanvas || (pvCanvas = document.createElement('canvas'));
  off.width = bw; off.height = bh;
  const og = off.getContext('2d'), im = og.createImageData(bw, bh);
  new Uint32Array(im.data.buffer).set(buf); og.putImageData(im, 0, 0);
  const cw = canvas.width, ch = canvas.height;
  let k = Math.min(cw / bw, ch / bh);
  if (style !== 'smooth') k = Math.max(1, Math.floor(k));
  const dw = bw * k, dh = bh * k;
  ctx.save();
  ctx.fillStyle = '#3c9443'; ctx.fillRect(0, 0, cw, ch);
  ctx.imageSmoothingEnabled = style === 'smooth';
  if (style === 'smooth') ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(off, 0, 0, bw, bh, Math.round((cw - dw) / 2), Math.round((ch - dh) / 2), dw, dh);
  ctx.restore();
}
