// Nutmeg Derby renderer. API: createRenderer(container) -> { render(state, view, dt), resize() }
import { geo, setHeight, heightFor, createCamera, worldToScreen, VW, PL, PD } from './camera.js';
import { initPitch, drawBackground, drawLines, drawGoalNet, drawGoalFrame, drawFlag } from './pitch.js';
import { bakePlayer, frameFor, drawPlayer, drawBall } from './sprites.js';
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
  const hud = createHud(hudCanvas);
  const cam = createCamera();

  let img = null, buf = null, W = 0, H = 0, VH = 0, ox = 0, oy = 0, k = 1, time = 0;
  const proj = { cam: 40, flip: false, ox: 0, oy: 0, k: 1, time: 0, kits: [0, 1] };
  const kitsOut = [0, 1];

  // reusable draw list
  const keys = new Float32Array(32), kind = new Uint8Array(32), arg = new Uint8Array(32), order = new Uint8Array(32);
  const pvx = new Float32Array(10), pvy = new Float32Array(10);
  const sprs = new Array(10).fill(null);
  const palKey = new Int32Array(10).fill(-1);

  function resize() {
    const r = container.getBoundingClientRect();
    W = Math.round(r.width) || window.innerWidth; H = Math.round(r.height) || window.innerHeight;
    VH = heightFor(W, H);
    setHeight(VH); initPitch();
    world.width = VW; world.height = VH;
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

  const tA = [0, 0];

  function render(state, view, dt) {
    if (!buf) resize();
    time += dt;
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
          const pk = kitsOut[p.team] * 4 + (p.role === 'gk' ? 1 : 0) + (a << 8);
          if (palKey[a] !== pk) { sprs[a] = bakePlayer(kitsOut[p.team], p.role === 'gk', a); palKey[a] = pk; }
          const s = worldToScreen(cx, pvx[a], pvy[a], 0, tA);
          const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
          const fr = frameFor(p.anim, p.animTime || 0, speed, p.sprint === true);
          const face = flip ? -p.face : p.face;
          drawPlayer(buf, s[0], s[1], fr, sprs[a], face < 0, p.anim, p.animTime || 0, p.sprint === true);
          break;
        }
        case K_BALL:
          drawBall(buf, cx, bx, flip ? PD - ball.y : ball.y, ball.z || 0); break;
        case K_NET: drawGoalNet(buf, cx, a); break;
        case K_FRAME: drawGoalFrame(buf, cx, a); break;
        default:
          if (a === 0) { drawFlag(buf, cx, 0, 0); drawFlag(buf, cx, PL, 0); }
          else { drawFlag(buf, cx, 0, PD); drawFlag(buf, cx, PL, PD); }
      }
    }
    wctx.putImageData(img, 0, 0);

    proj.cam = cx; proj.flip = flip; proj.ox = ox; proj.oy = oy; proj.k = k; proj.time = time; proj.kits = kitsOut;
    hud.draw(state, view, proj);
  }

  return { render, resize, worldToScreen };
}
