// Low-level movement: players, ball flight/roll, collisions, posts and nets.
import {
  PL, PD, GOAL_Y0, GOAL_Y1, GOAL_H, GOAL_DEPTH, PLAYER_R, ACCEL,
  GRAVITY, BALL_R, ROLL_DECEL, ROLL_DAMP, AIR_DRAG, BOUNCE,
} from './constants.js';

export const len = (x, y) => Math.hypot(x, y);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Accelerate a player towards a desired velocity. */
export function steer(p, dvx, dvy, dt) {
  const ax = dvx - p.vx, ay = dvy - p.vy;
  const m = len(ax, ay), maxDv = ACCEL * dt;
  if (m > maxDv) { p.vx += ax / m * maxDv; p.vy += ay / m * maxDv; } else { p.vx = dvx; p.vy = dvy; }
  const sp = len(p.vx, p.vy);
  if (sp > 0.3) { p.hx = p.vx / sp; p.hy = p.vy / sp; if (Math.abs(p.vx) > 0.2) p.face = p.vx > 0 ? 1 : -1; }
}

/** Desired velocity to run towards a point, slowing on arrival. */
export function seek(p, tx, ty, speed) {
  const dx = tx - p.x, dy = ty - p.y, d = len(dx, dy);
  if (d < 0.05) return [0, 0];
  const s = Math.min(speed, d * 3);
  return [dx / d * s, dy / d * s];
}

export function movePlayers(s, dt) {
  for (const p of s.players) {
    p.x = clamp(p.x + p.vx * dt, -2.5, PL + 2.5);
    p.y = clamp(p.y + p.vy * dt, -2, PD + 2);
  }
  // separation
  const P = s.players, min = PLAYER_R * 2;
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    const a = P[i], b = P[j];
    const dx = b.x - a.x, dy = b.y - a.y, d = len(dx, dy);
    if (d > 0 && d < min) {
      const push = (min - d) / 2, nx = dx / d, ny = dy / d;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    }
  }
}

/**
 * Move a free ball. Returns 'goal0'/'goal1' style info via callbacks in events.
 * inNet: when the ball is inside a goal it is kept in the net.
 */
export function stepBall(s, dt) {
  const b = s.ball;
  if (b.owner >= 0) return;
  // vertical
  if (b.z > 0 || b.vz > 0) {
    b.vz -= GRAVITY * dt;
    b.z += b.vz * dt;
    if (b.z <= 0) {
      b.z = 0;
      if (b.vz < -1.6) { b.vz = -b.vz * BOUNCE; s.events.push({ type: 'bounce', power: Math.min(1, b.vz / 6) }); b.vx *= 0.85; b.vy *= 0.85; }
      else b.vz = 0;
    }
  }
  // horizontal
  const sp = len(b.vx, b.vy);
  if (sp > 0) {
    let ns;
    if (b.z <= 0.02) ns = Math.max(0, sp - (ROLL_DECEL + ROLL_DAMP * sp) * dt);
    else ns = sp * (1 - AIR_DRAG * dt);
    b.vx *= ns / sp; b.vy *= ns / sp;
  }
  const ox = b.x;
  b.x += b.vx * dt; b.y += b.vy * dt;
  goalFrame(s, ox);
}

// Posts, crossbar and net containment.
function goalFrame(s, ox) {
  const b = s.ball;
  for (const gx of [0, PL]) {
    const inside = gx === 0 ? b.x < 0 : b.x > PL;
    const wasInside = gx === 0 ? ox < 0 : ox > PL;
    // posts (vertical cylinders at the goal line)
    if (b.z < GOAL_H) {
      for (const py of [GOAL_Y0, GOAL_Y1]) {
        const dx = b.x - gx, dy = b.y - py, d = len(dx, dy), r = 0.07 + BALL_R;
        if (d < r && d > 0) {
          const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
          if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vy -= 1.6 * vn * ny; s.events.push({ type: 'post', power: 1 }); }
          b.x = gx + nx * r; b.y = py + ny * r;
        }
      }
    }
    // crossbar: crossing the line just under/over the bar
    if (!wasInside && inside && b.y > GOAL_Y0 && b.y < GOAL_Y1 && b.z > GOAL_H - 0.15 && b.z < GOAL_H + 0.2) {
      b.vx = -b.vx * 0.6; b.vz = -Math.abs(b.vz) * 0.5; b.x = ox;
      s.events.push({ type: 'post', power: 1 });
    }
    // inside the net: keep it there
    if (inside && (s.inNet === gx)) {
      const back = gx === 0 ? -GOAL_DEPTH + 0.15 : PL + GOAL_DEPTH - 0.15;
      if ((gx === 0 && b.x < back) || (gx === PL && b.x > back)) { b.x = back; b.vx = -b.vx * 0.15; b.vy *= 0.5; if (!s.netHit) { s.netHit = 1; s.events.push({ type: 'net' }); } }
      if (b.y < GOAL_Y0 + 0.15) { b.y = GOAL_Y0 + 0.15; b.vy = Math.abs(b.vy) * 0.2; }
      if (b.y > GOAL_Y1 - 0.15) { b.y = GOAL_Y1 - 0.15; b.vy = -Math.abs(b.vy) * 0.2; }
      if (b.z > GOAL_H - 0.2) { b.z = GOAL_H - 0.2; b.vz = Math.min(0, b.vz); }
    }
  }
}

/** Kick the ball with a velocity. */
export function kick(s, p, vx, vy, vz) {
  const b = s.ball;
  b.owner = -1;
  b.vx = vx; b.vy = vy; b.vz = vz;
  b.z = Math.max(b.z, vz > 0 ? 0.05 : 0);
  p.cool = 0.3;
  s.lastTouch = p.team;
}

/** Ground speed needed so a rolling ball arrives at distance d with speed `arrive`. */
export function passSpeed(d, arrive = 3) {
  // numeric: simulate backwards approx with our friction model
  let v = arrive, x = 0;
  const dt = 1 / 60;
  while (x < d && v < 30) { v += (ROLL_DECEL + ROLL_DAMP * v) * dt; x += v * dt; }
  return v;
}

/** Predict where a free ball will be after t seconds (ground model, ignores bounces). */
export function predictBall(b, t) {
  if (b.owner >= 0) return { x: b.x, y: b.y };
  let x = b.x, y = b.y, vx = b.vx, vy = b.vy;
  const dt = 1 / 30;
  for (let k = 0; k < t / dt; k++) {
    const sp = len(vx, vy);
    if (sp < 0.01) break;
    const ns = Math.max(0, sp - (ROLL_DECEL + ROLL_DAMP * sp) * dt);
    vx *= ns / sp; vy *= ns / sp; x += vx * dt; y += vy * dt;
  }
  return { x, y };
}
