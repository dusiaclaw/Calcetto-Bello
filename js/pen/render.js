// Calcetto Bello penalty view renderer.
// createPenRenderer(container) -> { render(P, view, dt), resize(), setOptions({ style }), show(bool), destroy() }
import { kitAt } from '../render/kits.js';
import { makeCam, project, bakeBackground, drawGoalStriker, drawGoalKeeperFg, SPOT } from './scene.js';
import { getFigure, getBall, keeperPose, strikerPose, hipReach } from './sprites.js';

const FONT = 'Silkscreen, monospace';
const YEL = '#ffd23f', GOOD = '#4be37a', BAD = '#ff4a3a', INK = '#10201a';

export function createPenRenderer(container) {
  const world = document.createElement('canvas');
  const hudCanvas = document.createElement('canvas');
  world.style.cssText = 'position:absolute;display:none;touch-action:none;z-index:0;image-rendering:pixelated;image-rendering:crisp-edges;image-rendering:pixelated;';
  hudCanvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;display:none;z-index:1;';
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';
  container.insertBefore(hudCanvas, container.firstChild);
  container.insertBefore(world, container.firstChild);
  const wctx = world.getContext('2d');
  const hc = hudCanvas.getContext('2d');
  const opts = { style: 'classic' };
  let applied = '', visible = false, W = 0, H = 0, VW = 256, VH = 120, S = 1, k = 1, u = 1, dpr = 1;
  let time = 0, ready = false;
  const bakes = {};            // role -> { bg: canvas, fg: canvas|null, cam }
  const o1 = { x: 0, y: 0, z: 0, s: 0 }, o2 = { x: 0, y: 0, z: 0, s: 0 };
  let lastKpX = 0, shuffleT = 0;
  const trail = [];
  let ro = null;

  function setOptions(o) {
    if (!o) return;
    if ((o.style === 'classic' || o.style === 'detailed' || o.style === 'smooth') && o.style !== opts.style) { opts.style = o.style; ready = false; }
  }

  function show(b) {
    visible = !!b;
    world.style.display = visible ? 'block' : 'none';
    hudCanvas.style.display = visible ? 'block' : 'none';
    if (visible) resize();
  }

  function resize() {
    const r = container.getBoundingClientRect();
    W = Math.round(r.width) || window.innerWidth; H = Math.round(r.height) || window.innerHeight;
    S = opts.style === 'classic' ? 1 : 2;
    VW = 256 * S; k = W / VW; VH = Math.ceil(H / k);
    world.width = VW; world.height = VH;
    world.style.imageRendering = opts.style === 'smooth' ? 'auto' : 'pixelated';
    world.style.left = '0px'; world.style.top = '0px';
    world.style.width = W + 'px'; world.style.height = (VH * k) + 'px';
    dpr = window.devicePixelRatio || 1;
    hudCanvas.width = Math.round(W * dpr); hudCanvas.height = Math.round(H * dpr);
    u = Math.max(0.6, Math.min(W / 844, H / 390));
    bakes.st = bakes.gk = null;
    applied = opts.style + '|' + W + 'x' + H;
    ready = true;
  }

  function getBake(role) {
    let b = bakes[role];
    if (b) return b;
    const cam = makeCam(role, VW, VH);
    const bg = document.createElement('canvas'); bg.width = VW; bg.height = VH;
    const g = bg.getContext('2d');
    const buf = bakeBackground(cam, VW, VH, S);
    const im = g.createImageData(VW, VH); new Uint32Array(im.data.buffer).set(buf); g.putImageData(im, 0, 0);
    let fg = null;
    if (role === 'st') drawGoalStriker(g, cam, VW, VH, S);
    else {
      fg = document.createElement('canvas'); fg.width = VW; fg.height = VH;
      drawGoalKeeperFg(fg.getContext('2d'), cam, VW, VH, S);
    }
    b = bakes[role] = { bg, fg, cam };
    return b;
  }

  // ------------------------------------------------------------------ world drawing
  function shadow(cam, x, d, rad, alpha) {
    project(cam, x, 0, d, o1);
    const rx = rad * o1.s, ry = Math.max(0.8, rx * 0.34);
    wctx.fillStyle = 'rgba(0,0,0,' + alpha + ')';
    wctx.beginPath(); wctx.ellipse(Math.round(o1.x), Math.round(o1.y), Math.max(1.5, rx), ry, 0, 0, 6.2832); wctx.fill();
  }

  function drawFig(cam, kind, view, kit, team, pk, pose, x, d, mirror, scale) {
    project(cam, x, 0, d, o1);
    const fig = getFigure(kind, view, kit, team, pk, pose, o1.s * scale, mirror, S > 1);
    const ppm = Math.round(Math.max(6, o1.s * scale)), sc = 1;
    void ppm; void sc;
    wctx.drawImage(fig.cv, Math.round(o1.x - fig.ax), Math.round(o1.y - fig.ay));
  }

  function drawBall(cam, b, big) {
    project(cam, b.x, b.y, b.d, o1);
    const rpx = Math.max(S > 1 ? 5 : 2.7, 0.11 * o1.s * (big ? 1.25 : 1));
    // ground shadow
    shadow(cam, b.x, b.d, 0.12 + 0.05 * Math.min(1, b.y / 2), Math.max(0.12, 0.34 - b.y * 0.1));
    const spr = getBall(rpx, b.spin || 0, S > 1);
    wctx.drawImage(spr.cv, Math.round(o1.x - spr.c), Math.round(o1.y - spr.c));
    return { x: o1.x, y: o1.y, r: rpx };
  }

  function render(P, view, dt) {
    if (!visible) return;
    if (!ready) resize();
    dt = dt || 0; time += dt;
    const role = P.shooter === view.me ? 'st' : 'gk';
    const bk = getBake(role), cam = bk.cam;
    wctx.imageSmoothingEnabled = false;
    wctx.drawImage(bk.bg, 0, 0);

    const st = P.st, kp = P.kp, ball = P.ball;
    const shooterKit = P.kits[P.shooter] | 0, keeperKit = P.kits[1 - P.shooter] | 0;
    const stView = role === 'st' ? 'B' : 'F', gkView = role === 'st' ? 'F' : 'B';

    // keeper pose + position
    if (Math.abs(kp.x - lastKpX) > 0.003) shuffleT = 0.18;
    lastKpX = kp.x; shuffleT = Math.max(0, shuffleT - dt);
    const kdt = (kp.dt || 0) * 0.5 / (kp.full || 0.5); // the sprite timeline is for a 0.5 s dive; charged dives are faster or slower
    const kpName0 = kp.pose === 'dive' && kdt > 0.5 ? 'down' : kp.pose; // sim keeps 'dive' and lies down from 0.5 s to 0.9 s
    const kpName = kpName0 === 'dive' && !kp.dir ? 'jump' : (kpName0 === 'down' && !kp.dir ? 'ready' : kpName0);
    const kposeR = keeperPose(kpName, kp.dy == null ? 1.1 : kp.dy, kpName === 'jump' ? (kp.dt || 0) : kdt, kpName === 'ready' && shuffleT > 0 ? (Math.floor(time * 10) & 3) : -1, time);
    const dirs = kp.dir || 0;
    const kx = kp.x + dirs * hipReach(kp.dy == null ? 1.1 : kp.dy) * (kp.reach || 2.0) / 2.0 * kposeR.lat;
    const kMirror = dirs * cam.mir < 0;
    // striker pose
    let sName = st.pose, sFrame = 0;
    if (sName === 'run') sFrame = Math.floor(time * 11) & 3;
    else if (sName === 'kick') sFrame = (P.phase === 'flight' && P.t > 0.14) ? 1 : 0;
    const sposeR = strikerPose(sName, sFrame, time);
    const sScale = role === 'st' ? 0.82 : 1;

    const items = [];
    // (distance from the goal line is d; the camera sees larger d nearer in the striker view, smaller d nearer in keeper view)
    const order = role === 'st' ? 1 : -1;
    const kd = 0.4, sd = st.d, bd = ball.d + 0.001;
    const arr = [[kd, 0], [sd, 1], [bd, 2]];
    arr.sort((a, b) => (a[0] - b[0]) * order);
    void items;
    // keeper's ground shadow is drawn first for everyone
    shadow(cam, kx * 0.6 + kp.x * 0.4, kd, 0.5, 0.25);
    shadow(cam, st.x, sd, 0.42, 0.25);
    for (let i = 0; i < 3; i++) {
      const id = arr[i][1];
      if (id === 0) drawFig(cam, 'gk', gkView, keeperKit, 1 - P.shooter, 'g' + kposeR.key, kposeR.pose, kx, kd, kMirror, 1);
      else if (id === 1) drawFig(cam, 'st', stView, shooterKit, P.shooter, 's' + sposeR.key, sposeR.pose, st.x, sd, false, sScale);
      else {
        // ball trail
        if (P.phase === 'flight') {
          project(cam, ball.x, ball.y, ball.d, o2);
          trail.push(o2.x, o2.y); if (trail.length > 8) trail.splice(0, 2);
          for (let j = 0; j < trail.length - 2; j += 2) {
            wctx.fillStyle = 'rgba(255,255,255,' + (0.1 + j * 0.05) + ')';
            wctx.fillRect(Math.round(trail[j]), Math.round(trail[j + 1]), S, S);
          }
        } else trail.length = 0;
        drawBall(cam, ball, P.phase === 'flight');
      }
    }
    if (bk.fg) wctx.drawImage(bk.fg, 0, 0);

    drawHud(P, view, role, cam);
  }

  // ------------------------------------------------------------------ HUD
  function font(px, w = 700) { return w + ' ' + Math.round(px) + 'px ' + FONT; }
  function text(s, x, y, px, col, align = 'center', outline = 0) {
    hc.font = font(px); hc.textAlign = align; hc.textBaseline = 'middle';
    if (outline) { hc.lineJoin = 'round'; hc.lineWidth = outline; hc.strokeStyle = '#000'; hc.strokeText(s, x, y); }
    hc.fillStyle = col; hc.fillText(s, x, y);
  }
  function rrect(x, y, w, h, r) {
    hc.beginPath(); hc.moveTo(x + r, y); hc.arcTo(x + w, y, x + w, y + h, r); hc.arcTo(x + w, y + h, x, y + h, r); hc.arcTo(x, y + h, x, y, r); hc.arcTo(x, y, x + w, y, r); hc.closePath();
  }

  function markers(P, t, x, y, n, base, step) {
    const log = P.log[t], cur = P.shooter === t && P.phase !== 'over' ? log.length : -1;
    const r = 4.5 * u;
    for (let i = 0; i < n; i++) {
      const idx = base + i, cx = x + i * step + r, res = idx < log.length ? log[idx] : null;
      if (res === true) { hc.fillStyle = '#10201a'; hc.beginPath(); hc.arc(cx, y, r + 1.2 * u, 0, 6.2832); hc.fill(); hc.fillStyle = GOOD; hc.beginPath(); hc.arc(cx, y, r, 0, 6.2832); hc.fill(); }
      else if (res === false) {
        hc.strokeStyle = BAD; hc.lineWidth = 2.4 * u; hc.lineCap = 'square'; hc.beginPath();
        hc.moveTo(cx - r * 0.8, y - r * 0.8); hc.lineTo(cx + r * 0.8, y + r * 0.8); hc.moveTo(cx + r * 0.8, y - r * 0.8); hc.lineTo(cx - r * 0.8, y + r * 0.8); hc.stroke();
      } else {
        hc.strokeStyle = idx === cur ? YEL : 'rgba(255,255,255,0.45)'; hc.lineWidth = (idx === cur ? 2 : 1.4) * u;
        hc.beginPath(); hc.arc(cx, y, r - 0.5 * u, 0, 6.2832); hc.stroke();
        if (idx === cur) { hc.fillStyle = 'rgba(255,210,63,' + (0.25 + 0.25 * Math.sin(time * 8)) + ')'; hc.beginPath(); hc.arc(cx, y, r - 1.5 * u, 0, 6.2832); hc.fill(); }
      }
    }
  }

  function board(P, view) {
    const n = P.sudden ? 5 : P.kicks, step = 13.5 * u;
    const nameW = 52 * u, chip = 11 * u, pad = 8 * u, gap = 6 * u;
    const bw = pad + chip + gap + nameW + gap + n * step + gap + 22 * u + pad, rh = 16 * u, bh = rh * 2 + 6 * u;
    const x0 = Math.round((W - bw) / 2), y0 = Math.round(6 * u);
    hc.fillStyle = 'rgba(11,25,18,0.78)'; rrect(x0, y0, bw, bh, 7 * u); hc.fill();
    hc.strokeStyle = 'rgba(255,255,255,0.14)'; hc.lineWidth = 1; rrect(x0 + 0.5, y0 + 0.5, bw - 1, bh - 1, 7 * u); hc.stroke();
    let base = 0;
    if (P.sudden) base = Math.max(0, Math.max(P.log[0].length, P.log[1].length) - 4);
    for (let t = 0; t < 2; t++) {
      const y = y0 + 3 * u + rh * t + rh / 2;
      const kit = kitAt(P.kits[t]);
      hc.fillStyle = '#000'; hc.fillRect(x0 + pad - 1, y - chip / 2 - 1, chip + 2, chip + 2);
      hc.fillStyle = kit.shirt; hc.fillRect(x0 + pad, y - chip / 2, chip, chip);
      hc.fillStyle = kit.shade; hc.fillRect(x0 + pad, y + chip / 2 - 3 * u, chip, 3 * u);
      const nm = String((view.names && view.names[t]) || (t === view.me ? 'YOU' : 'CPU')).toUpperCase().slice(0, 7);
      text(nm, x0 + pad + chip + gap, y, 10 * u, t === P.shooter ? YEL : '#fff', 'left');
      markers(P, t, x0 + pad + chip + gap + nameW + gap, y, n, base, step);
      text(String(P.score[t]), x0 + bw - pad, y, 14 * u, '#fff', 'right');
    }
    if (P.sudden) {
      const ty = y0 + bh + 9 * u;
      hc.font = font(9 * u); const tw = hc.measureText('SUDDEN DEATH').width + 14 * u;
      hc.fillStyle = '#c4261d'; rrect(W / 2 - tw / 2, ty - 8 * u, tw, 16 * u, 4 * u); hc.fill();
      text('SUDDEN DEATH', W / 2, ty, 9 * u, '#fff');
    }
    return y0 + bh + (P.sudden ? 20 * u : 0);
  }

  function arrow(x, y, s, dirn, col) {
    hc.fillStyle = '#000'; hc.beginPath(); hc.moveTo(x + dirn * (s + 1.5), y); hc.lineTo(x - dirn * (s * 0.7 + 1), y - s - 1.5); hc.lineTo(x - dirn * (s * 0.7 + 1), y + s + 1.5); hc.closePath(); hc.fill();
    hc.fillStyle = col; hc.beginPath(); hc.moveTo(x + dirn * s, y); hc.lineTo(x - dirn * s * 0.7, y - s); hc.lineTo(x - dirn * s * 0.7, y + s); hc.closePath(); hc.fill();
  }

  function drawHud(P, view, role, cam) {
    hc.setTransform(dpr, 0, 0, dpr, 0, 0);
    hc.clearRect(0, 0, W, H);
    const bottom = board(P, view);
    const phase = P.phase, me = view.me;
    const shooterMe = P.shooter === me;
    const T = P.t || 0;

    if (role === 'st' && phase === 'aim') {
      project(cam, P.aim.x, P.aim.y, 0, o1);
      const rx = o1.x * k, ry = o1.y * k;
      const R = 11 * u, pulse = 1 + 0.07 * Math.sin(time * 9);
      const r = R * pulse;
      hc.lineCap = 'butt';
      for (let pass = 0; pass < 2; pass++) {
        hc.strokeStyle = pass === 0 ? '#000' : YEL; hc.lineWidth = (pass === 0 ? 5 : 2.4) * u;
        hc.beginPath(); hc.arc(rx, ry, r, 0, 6.2832); hc.stroke();
        hc.beginPath();
        hc.moveTo(rx - r - 5 * u, ry); hc.lineTo(rx - r * 0.35, ry); hc.moveTo(rx + r * 0.35, ry); hc.lineTo(rx + r + 5 * u, ry);
        hc.moveTo(rx, ry - r - 5 * u); hc.lineTo(rx, ry - r * 0.35); hc.moveTo(rx, ry + r * 0.35); hc.lineTo(rx, ry + r + 5 * u);
        hc.stroke();
      }
      hc.fillStyle = '#fff'; hc.fillRect(rx - u, ry - u, 2 * u, 2 * u);
      drawPower(P);
      // shot clock
      const cl = Math.max(0, P.clock), low = cl <= 3;
      const cx = W / 2, cy = bottom + 14 * u;
      hc.fillStyle = 'rgba(11,25,18,0.8)'; rrect(cx - 22 * u, cy - 11 * u, 44 * u, 22 * u, 6 * u); hc.fill();
      text(String(Math.ceil(cl)), cx, cy + 1, (low ? 17 + 2 * Math.sin(time * 12) : 16) * u, low ? BAD : YEL);
    }
    if (role === 'gk' && (phase === 'aim' || phase === 'runup' || phase === 'flight' || (phase === 'result' && P.t < 1))) drawDiveCharge(P);
    if (role === 'gk' && phase === 'aim') {
      const y = bottom + 16 * u, cx = W / 2;
      hc.font = font(12 * u); const tw = hc.measureText('+ HOLD DIVE').width;
      const tot = tw + 70 * u, x0 = cx - tot / 2;
      hc.fillStyle = 'rgba(11,25,18,0.72)'; rrect(x0 - 8 * u, y - 14 * u, tot + 16 * u, 28 * u, 8 * u); hc.fill();
      const bob = Math.sin(time * 5) * 2 * u;
      arrow(x0 + 8 * u - bob, y, 7 * u, -1, '#fff'); arrow(x0 + 34 * u + bob, y, 7 * u, 1, '#fff');
      text('+ HOLD DIVE', x0 + 50 * u, y + 1, 12 * u, YEL, 'left');
    }
    if (phase === 'intro') {
      const a = Math.min(1, T / 0.12) * Math.min(1, Math.max(0, (1.4 - T) / 0.2));
      const sc = 0.7 + 0.3 * Math.min(1, T / 0.16) + 0.02 * Math.sin(T * 6);
      hc.save(); hc.globalAlpha = a; hc.translate(W / 2, H * 0.42); hc.scale(sc, sc);
      hc.fillStyle = 'rgba(11,25,18,0.55)'; rrect(-190 * u, -(P.sudden ? 74 : 62) * u, 380 * u, (shooterMe ? 112 : 142) * u + (P.sudden ? 14 * u : 0), 14 * u); hc.fill();
      let y = -38 * u;
      if (P.sudden) { text('SUDDEN DEATH', 0, y - 14 * u, 15 * u, '#ff7a6a'); }
      text('KICK ' + (Math.floor(P.turn / 2) + 1), 0, y + (P.sudden ? 14 * u : 0), 40 * u, '#fff', 'center', 6 * u);
      const nm = String((view.names && view.names[P.shooter]) || 'RIVAL').toUpperCase();
      text(shooterMe ? 'YOU SHOOT' : nm + ' SHOOTS', 0, y + 50 * u + (P.sudden ? 14 * u : 0), 22 * u, shooterMe ? GOOD : YEL, 'center', 4 * u);
      if (!shooterMe) text('YOU SAVE', 0, y + 78 * u + (P.sudden ? 14 * u : 0), 16 * u, '#fff', 'center', 3 * u);
      hc.restore();
    }
    if (phase === 'result' && P.outcome) {
      const oc = P.outcome;
      const word = oc === 'goal' ? 'GOAL!' : oc === 'save' ? 'SAVED!' : oc === 'post' ? 'POST!' : oc === 'bar' ? 'CROSSBAR!' : 'MISS!';
      const good = oc === 'goal' ? shooterMe : !shooterMe;
      const pop = Math.min(1, T / 0.18), sc = 0.5 + 0.5 * (1 - Math.pow(1 - pop, 3)) + (T < 0.18 ? 0.12 : 0);
      hc.save(); hc.translate(W / 2, H * 0.37); hc.scale(sc, sc);
      text(word, 0, 0, (oc === 'bar' ? 42 : 52) * u, good ? GOOD : BAD, 'center', 9 * u);
      hc.restore();
    }
    if (phase === 'over') {
      const win = P.winner === me;
      hc.fillStyle = 'rgba(8,16,12,0.55)'; hc.fillRect(0, 0, W, H);
      const pop = Math.min(1, T / 0.3);
      hc.save(); hc.translate(W / 2, H * 0.44); hc.scale(0.6 + 0.4 * pop, 0.6 + 0.4 * pop);
      text(win ? 'YOU WIN!' : 'YOU LOSE', 0, 0, 56 * u, win ? GOOD : BAD, 'center', 9 * u);
      text(P.score[me] + ' - ' + P.score[1 - me], 0, 62 * u, 34 * u, '#fff', 'center', 6 * u);
      hc.restore();
    }
  }

  function drawPower(P) {
    const bw = 16 * u, bh = Math.min(H * 0.42, 150 * u), x = W - 74 * u - bw, y = H * 0.5 - bh / 2;
    hc.fillStyle = '#000'; hc.fillRect(x - 3 * u, y - 3 * u, bw + 6 * u, bh + 6 * u);
    hc.fillStyle = '#26332c'; hc.fillRect(x, y, bw, bh);
    const p = Math.max(0, Math.min(1, P.power || 0)), zy = y + bh * (1 - 0.85);
    // red zone
    hc.fillStyle = '#5a1d18'; hc.fillRect(x, y, bw, zy - y);
    const fy = y + bh * (1 - p);
    const col = p > 0.85 ? '#ff3b2f' : p > 0.6 ? YEL : GOOD;
    if (p > 0) {
      hc.fillStyle = col; hc.fillRect(x, fy, bw, y + bh - fy);
      hc.fillStyle = 'rgba(255,255,255,0.35)'; hc.fillRect(x, fy, bw, 2 * u);
    }
    hc.fillStyle = 'rgba(0,0,0,0.45)';
    for (let i = 1; i < 10; i++) hc.fillRect(x, y + bh * i / 10 - 0.5, bw, 1);
    hc.fillStyle = '#ff3b2f'; hc.fillRect(x - 3 * u, zy - 1, bw + 6 * u, 2);
    text('PWR', x + bw / 2, y - 12 * u, 9 * u, '#fff', 'center', 3 * u);
  }

  // keeper: hold DIVE to charge, release in the green PERFECT zone for a faster, longer dive
  function drawDiveCharge(P) {
    const kp = P.kp || {};
    const shown = kp.charging || (kp.q && kp.dt < 1.2);
    if (!shown) return;
    const bw = 16 * u, bh = Math.min(H * 0.42, 150 * u), x = W - 74 * u - bw, y = H * 0.5 - bh / 2;
    const Y = v => y + bh * (1 - v);
    hc.fillStyle = '#000'; hc.fillRect(x - 3 * u, y - 3 * u, bw + 6 * u, bh + 6 * u);
    hc.fillStyle = '#26332c'; hc.fillRect(x, y, bw, bh);
    hc.fillStyle = '#5a1d18'; hc.fillRect(x, y, bw, Y(0.97) - y);            // overcharge
    hc.fillStyle = '#1f5a34'; hc.fillRect(x, Y(0.85), bw, Y(0.6) - Y(0.85)); // PERFECT zone
    const c = Math.max(0, Math.min(1, kp.charge || 0));
    if (c > 0) {
      const perfect = c >= 0.6 && c <= 0.85;
      hc.fillStyle = perfect ? '#3ad07a' : c > 0.97 ? '#ff3b2f' : YEL;
      hc.fillRect(x, Y(c), bw, y + bh - Y(c));
      hc.fillStyle = 'rgba(255,255,255,0.35)'; hc.fillRect(x, Y(c), bw, 2 * u);
    }
    hc.strokeStyle = '#3ad07a'; hc.lineWidth = 2 * u; hc.strokeRect(x - 1 * u, Y(0.85), bw + 2 * u, Y(0.6) - Y(0.85));
    text('DIVE', x + bw / 2, y - 12 * u, 9 * u, '#fff', 'center', 3 * u);
    if (kp.q && !kp.charging) {
      const word = kp.q === 'perfect' ? 'PERFECT!' : kp.q === 'good' ? 'GOOD' : 'WEAK';
      const col = kp.q === 'perfect' ? GOOD : kp.q === 'good' ? YEL : BAD;
      const pop = Math.min(1, kp.dt / 0.12);
      text(word, x + bw / 2 - 10 * u, y - 30 * u, (11 + 3 * pop) * u, col, 'center', 3 * u);
    }
  }

  function destroy() {
    if (ro) ro.disconnect();
    world.remove(); hudCanvas.remove();
  }

  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => { if (visible) ready = false; }); ro.observe(container); }
  return { render, resize, setOptions, show, destroy };
}
