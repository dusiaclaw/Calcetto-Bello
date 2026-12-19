// Animated back-panel net mesh of the goal (detailed + smooth styles): ripples / bulges where the ball hit it.
import { project, GOAL_HW, NET_D, NET_H } from './scene.js';

// bulge strength 0..~1 as a function of the seconds since the goal (P.t in the result phase)
export function bulgeAmp(age) {
  if (age < 0) return 0;
  return (1 - Math.exp(-age * 18)) * Math.exp(-age * 1.15) * (1 + 0.28 * Math.cos(age * 15));
}

// cam: makeCam(); step: mesh spacing in metres. Returns { draw(g, impact, amp, sty) }.
export function createNet(cam, step) {
  const nx = Math.floor((2 * (GOAL_HW - 0.2)) / step + 1e-6) + 1, ny = Math.floor(NET_H / step + 1e-6) + 1;
  const o = { x: 0, y: 0, z: 0, s: 0 }, im = { x: 0, y: 0, z: 0, s: 0 };
  const px = new Float32Array(nx * ny), py = new Float32Array(nx * ny), gg = new Float32Array(nx * ny);
  let staticPath = null, staticKey = '';
  const sign = cam.kind === 'st' ? -1 : 1;

  function nodes(impact, amp, snap) {
    if (impact && amp > 0.002) project(cam, impact.x, impact.y, -NET_D, im);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const wx = -GOAL_HW + 0.2 + i * step, wy = j * step;
      project(cam, wx, wy, -NET_D, o);
      let X = o.x, Y = o.y, G = 0;
      if (impact && amp > 0.002) {
        const dx = wx - impact.x, dy = wy - impact.y;
        G = Math.exp(-(dx * dx + dy * dy) / (2 * 0.85 * 0.85));
        const sx = X - im.x, sy = Y - im.y, l = Math.hypot(sx, sy) || 1;
        const push = sign * amp * G * 0.62 * o.s;
        X += sx / l * push * Math.min(1, l / (0.3 * o.s)); Y += sy / l * push * Math.min(1, l / (0.3 * o.s));
        // the net sags away from the lens / towards it where it is hit
        Y += (cam.kind === 'st' ? 1 : -1) * amp * G * 0.14 * o.s;
      }
      if (snap) { X = Math.round(X) + 0.5; Y = Math.round(Y) + 0.5; }
      px[j * nx + i] = X; py[j * nx + i] = Y; gg[j * nx + i] = G;
    }
  }

  function build(path, hiPath) {
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const k = j * nx + i;
        if (j === 0) path.moveTo(px[k], py[k]); else path.lineTo(px[k], py[k]);
        if (hiPath && j > 0 && gg[k] + gg[k - nx] > 0.5) { hiPath.moveTo(px[k - nx], py[k - nx]); hiPath.lineTo(px[k], py[k]); }
      }
    }
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        if (i === 0) path.moveTo(px[k], py[k]); else path.lineTo(px[k], py[k]);
        if (hiPath && i > 0 && gg[k] + gg[k - 1] > 0.5) { hiPath.moveTo(px[k - 1], py[k - 1]); hiPath.lineTo(px[k], py[k]); }
      }
    }
  }

  // sty: { col, hiCol, lw, snap }
  function draw(g, impact, amp, sty) {
    g.lineWidth = sty.lw; g.lineJoin = 'round'; g.lineCap = 'butt';
    if (!impact || amp <= 0.002) {
      const key = sty.snap ? 's' : 'f';
      if (!staticPath || staticKey !== key) { nodes(null, 0, sty.snap); staticPath = new Path2D(); build(staticPath, null); staticKey = key; }
      g.strokeStyle = sty.col; g.stroke(staticPath);
      return;
    }
    nodes(impact, amp, sty.snap);
    const p = new Path2D(), h = new Path2D();
    build(p, h);
    g.strokeStyle = sty.col; g.stroke(p);
    g.strokeStyle = sty.hiCol; g.lineWidth = sty.lw * 1.4; g.stroke(h);
  }
  return { draw };
}
