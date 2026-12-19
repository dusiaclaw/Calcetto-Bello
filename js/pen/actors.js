// Pixel-sprite actors (keeper, striker, ball, shadows, ball trail) shared by the classic and detailed styles.
import { project } from './scene.js';
import { getFigure, getBall } from './sprites.js';

const o1 = { x: 0, y: 0, z: 0, s: 0 }, o2 = { x: 0, y: 0, z: 0, s: 0 };

// shadow styles: crisp scanline ellipse (classic) or a soft double ellipse with a second light direction (detailed)
export function pixelShadow(g, x, y, rx, ry, alpha) {
  rx = Math.max(2, Math.round(rx)); ry = Math.max(1, Math.round(ry));
  g.fillStyle = 'rgba(0,0,0,' + Math.min(0.4, alpha * 1.2) + ')';
  for (let j = -ry; j <= ry; j++) { const w = Math.round(rx * Math.sqrt(1 - (j * j) / ((ry + 0.5) * (ry + 0.5)))); g.fillRect(x - w, y + j, w * 2, 1); }
}
export function softShadow(g, x, y, rx, ry, alpha) {
  g.fillStyle = 'rgba(0,0,0,' + alpha * 0.55 + ')';
  g.beginPath(); g.ellipse(x + rx * 0.18, y, rx * 1.12, ry * 1.2, 0, 0, 6.2832); g.fill();
  g.fillStyle = 'rgba(0,0,0,' + alpha * 0.8 + ')';
  g.beginPath(); g.ellipse(x, y, rx * 0.78, ry * 0.8, 0, 0, 6.2832); g.fill();
}

export function drawRasterActors(g, sc, o) {
  const { cam, P } = sc, S = o.S, hi = o.hi;
  const shadow = (x, d, rad, alpha) => {
    project(cam, x, 0, d, o1);
    const rx = rad * o1.s;
    o.shadow(g, Math.round(o1.x), Math.round(o1.y), Math.max(1.5, rx), Math.max(0.8, rx * 0.34), alpha);
  };
  const fig = (kind, view, kit, team, pk, pose, x, d, mirror, scale) => {
    project(cam, x, 0, d, o1);
    const f = getFigure(kind, view, kit, team, pk, pose, o1.s * scale, mirror, hi);
    g.drawImage(f.cv, Math.round(o1.x - f.ax), Math.round(o1.y - f.ay));
  };
  const { kd, kx } = sc, st = P.st, ball = P.ball, kp = P.kp;
  shadow(kx * 0.6 + kp.x * 0.4, kd, 0.5, 0.25);
  shadow(st.x, st.d, 0.42, 0.25);
  for (let i = 0; i < 3; i++) {
    const id = sc.order[i];
    if (id === 0) fig('gk', sc.gkView, sc.keeperKit, 1 - P.shooter, 'g' + sc.kposeR.key, sc.kposeR.pose, kx, kd, sc.kMirror, 1);
    else if (id === 1) fig('st', sc.stView, sc.shooterKit, P.shooter, 's' + sc.sposeR.key, sc.sposeR.pose, st.x, st.d, false, sc.sScale);
    else {
      if (P.phase === 'flight') {
        project(cam, ball.x, ball.y, ball.d, o2);
        sc.trail.push(o2.x, o2.y); if (sc.trail.length > 8) sc.trail.splice(0, 2);
        for (let j = 0; j < sc.trail.length - 2; j += 2) {
          g.fillStyle = 'rgba(255,255,255,' + (0.1 + j * 0.05) + ')';
          g.fillRect(Math.round(sc.trail[j]), Math.round(sc.trail[j + 1]), S, S);
        }
      } else sc.trail.length = 0;
      const big = P.phase === 'flight';
      project(cam, ball.x, ball.y, ball.d, o1);
      const rpx = Math.max(S > 1 ? 5 : 2.7, 0.11 * o1.s * (big ? 1.25 : 1));
      shadow(ball.x, ball.d, 0.12 + 0.05 * Math.min(1, ball.y / 2), Math.max(0.12, 0.34 - ball.y * 0.1));
      project(cam, ball.x, ball.y, ball.d, o1);
      const spr = getBall(rpx, ball.spin || 0, hi);
      g.drawImage(spr.cv, Math.round(o1.x - spr.c), Math.round(o1.y - spr.c));
    }
  }
}
