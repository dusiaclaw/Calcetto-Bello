// Calcetto Bello penalty shootout: rules, ball flight, save check and CPU behaviour.
// Host-authoritative like the match: P is plain JSON and is sent to the guest as-is.
// World: goal line d = 0, goal mouth x -3..3 (+x = right as seen by the striker), bar 2.3 high, spot d = SPOT.

export const SPOT = 9;
export const GOAL_HALF = 3, BAR = 2.3, POST_R = 0.08, BALL_R = 0.11;
const AIM_SPEED = 3.2, AIM_MAX_X = 4.2, AIM_MAX_Y = 3.2;
const CHARGE_TIME = 1.1, SHOT_CLOCK = 8;
const INTRO = 1.4, RUNUP = 0.5, RESULT = 2.4;
const KP_MAX_X = 1.0, KP_SHUFFLE = 1.6;
const DIVE_FULL = 0.5, DIVE_DOWN = 0.9, DIVE_REACH = 2.0;
// keeper dive charge: hold DIVE to charge, release to dive. Releasing inside the PERFECT zone
// gives a faster, longer dive with bigger hands; too little or too much charge gives a slow, short one.
export const KP_CHARGE_TIME = 0.6, PERFECT_LO = 0.6, PERFECT_HI = 0.85;
export const DIVES = {
  perfect: { full: 0.34, reach: 2.25, r: 0.06 },
  good:    { full: DIVE_FULL, reach: DIVE_REACH, r: 0 },
  weak:    { full: 0.6, reach: 1.75, r: -0.04 },
};
export function diveQuality(c) {
  if (c >= PERFECT_LO && c <= PERFECT_HI) return 'perfect';
  if (c >= 0.3 && c < 0.97) return 'good';
  return 'weak';
}

const CPU = {
  easy:   { read: 0.12, chargeErr: 0.25, react: 0.26, wait: [1.6, 3.2], power: [0.45, 0.7], spread: 0.55 },
  normal: { read: 0.22, chargeErr: 0.14, react: 0.16, wait: [1.2, 2.6], power: [0.55, 0.8], spread: 0.35 },
  hard:   { read: 0.32, chargeErr: 0.07, react: 0.09, wait: [0.9, 2.2], power: [0.62, 0.86], spread: 0.22 },
};

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

export function createShootout(cfg = {}) {
  const P = {
    game: 'pen',
    kicks: [3, 5, 10].includes(cfg.kicks) ? cfg.kicks : 5,
    kits: cfg.kits || [0, 1],
    humans: cfg.humans || [true, false],
    difficulty: cfg.difficulty || 'normal',
    turn: 0, shooter: 0,
    log: [[], []], score: [0, 0], sudden: false,
    phase: 'intro', t: 0, clock: SHOT_CLOCK,
    aim: { x: 0, y: 1.1 }, power: 0, charging: false,
    kp: { x: 0, pose: 'ready', dir: 0, dy: 1.1, dt: 0 },
    st: { x: -0.8, d: SPOT + 2.5, pose: 'stand' },
    ball: { x: 0, y: BALL_R, d: SPOT, spin: 0 },
    outcome: null, winner: -1,
    events: [],
    // internal (also sent; harmless)
    _btn: [false, false], _shot: null, _cpu: null, _dived: false,
  };
  resetKick(P);
  P.events.push('whistle');
  return P;
}

function resetKick(P) {
  P.phase = 'intro'; P.t = 0; P.clock = SHOT_CLOCK;
  P.aim = { x: 0, y: 1.1 }; P.power = 0; P.charging = false;
  P.kp = { x: 0, pose: 'ready', dir: 0, dy: 1.1, dt: 0, charge: 0, charging: false, q: null, full: DIVE_FULL, reach: DIVE_REACH };
  P.st = { x: -0.8, d: SPOT + 2.5, pose: 'stand' };
  P.ball = { x: 0, y: BALL_R, d: SPOT, spin: 0 };
  P.outcome = null; P._shot = null; P._dived = false;
  P._cpu = null;
}

const keeperTeam = P => 1 - P.shooter;

export function stepShootout(P, inputs, dt) {
  P.events = [];
  P.t += dt;
  const sTeam = P.shooter, kTeam = keeperTeam(P);
  const inS = P.humans[sTeam] ? norm(inputs[sTeam]) : cpuStriker(P, dt);
  const inK = P.humans[kTeam] ? norm(inputs[kTeam]) : cpuKeeper(P, dt);
  const pressS = inS.btn && !P._btn[0], releaseS = !inS.btn && P._btn[0];
  const pressK = inK.btn && !P._btn[1], releaseK = !inK.btn && P._btn[1];
  P._btn = [inS.btn, inK.btn];

  // keeper runs in every live phase
  if (P.phase === 'aim' || P.phase === 'runup' || P.phase === 'flight') keeperStep(P, inK, pressK, releaseK, dt);
  else if (P.kp.pose === 'dive' || P.kp.pose === 'jump') P.kp.dt += dt;

  switch (P.phase) {
    case 'intro':
      if (P.t >= INTRO) { P.phase = 'aim'; P.t = 0; P._btn[0] = inS.btn; } // a button already held does not count
      break;
    case 'aim': {
      P.aim.x = clamp(P.aim.x + inS.ax * AIM_SPEED * dt, -AIM_MAX_X, AIM_MAX_X);
      P.aim.y = clamp(P.aim.y + inS.ay * AIM_SPEED * 0.7 * dt, 0.15, AIM_MAX_Y);
      if (pressS) { P.charging = true; P.power = 0; }
      if (P.charging) P.power = Math.min(1, P.power + dt / CHARGE_TIME);
      P.clock = Math.max(0, SHOT_CLOCK - P.t);
      if ((P.charging && releaseS) || P.clock <= 0) {
        if (!P.charging || P.power < 0.35) P.power = Math.max(P.power, P.clock <= 0 ? 0.5 : 0.35);
        P.charging = false;
        P.phase = 'runup'; P.t = 0;
        P.st.pose = 'run';
      }
      break;
    }
    case 'runup': {
      const u = Math.min(1, P.t / RUNUP);
      P.st.d = SPOT + 2.5 - 2.0 * u;
      P.st.x = -0.8 + 0.5 * u;
      if (P.t >= RUNUP) kickBall(P);
      break;
    }
    case 'flight':
      flight(P, dt);
      break;
    case 'result':
      afterBall(P, dt);
      if (P.t >= RESULT) nextKick(P);
      break;
    case 'over':
      afterBall(P, dt);
      break;
  }
  return P;
}

function norm(i) {
  if (!i) return { ax: 0, ay: 0, btn: false };
  return { ax: clamp(+i.ax || 0, -1, 1), ay: clamp(+i.ay || 0, -1, 1), btn: !!i.btn };
}

function keeperStep(P, inK, pressK, releaseK, dt) {
  const kp = P.kp;
  if (kp.pose === 'ready') {
    kp.x = clamp(kp.x + inK.ax * KP_SHUFFLE * (kp.charging ? 0.4 : 1) * dt, -KP_MAX_X, KP_MAX_X);
    if (pressK) { kp.charging = true; kp.charge = 0; kp._lx = 0; kp._ly = 0; kp._lt = 9; }
    else if (kp.charging) kp.charge = Math.min(1, kp.charge + dt / KP_CHARGE_TIME);
    // remember the last direction held while charging: players often let go of the stick and DIVE together
    if (kp.charging) {
      kp._lt += dt;
      if (Math.abs(inK.ax) > 0.3 || Math.abs(inK.ay) > 0.4) { kp._lx = inK.ax; kp._ly = inK.ay; kp._lt = 0; }
    }
    if (kp.charging && releaseK) {
      kp.charging = false;
      kp.q = diveQuality(kp.charge);
      const d = DIVES[kp.q];
      kp.full = d.full; kp.reach = d.reach;
      const neutral = Math.abs(inK.ax) <= 0.3 && Math.abs(inK.ay) <= 0.4;
      const ax = neutral && kp._lt < 0.25 ? kp._lx : inK.ax, ay = neutral && kp._lt < 0.25 ? kp._ly : inK.ay;
      kp.dir = Math.abs(ax) > 0.3 ? Math.sign(ax) : 0;
      kp.dy = ay > 0.4 ? 1.9 : ay < -0.4 ? 0.4 : 1.1;
      kp.pose = kp.dir ? 'dive' : 'jump';
      kp.dt = 0;
      P._dived = true;
      if (kp.q === 'perfect') P.events.push('perfect');
    }
  } else {
    kp.dt += dt;
  }
}

function kickBall(P) {
  const sp = CPU[P.difficulty] || CPU.normal;
  const human = P.humans[P.shooter];
  const pw = P.power;
  // accuracy: more power = more spread and a tendency to rise over the bar
  const spread = 0.1 + 1.1 * Math.max(0, pw - 0.7) ** 2 + (human ? 0 : sp.spread * 0.25);
  const tx = P.aim.x + gauss() * spread;
  const ty = Math.max(0.05, P.aim.y + gauss() * spread * 0.7 + Math.max(0, pw - 0.85) * 4);
  const T = 1.0 - 0.6 * pw;
  P._shot = { x0: P.ball.x, tx, ty, T, pw };
  P.phase = 'flight'; P.t = 0;
  P.st.pose = 'kick';
  P.events.push('kick');
}

// keeper body capsule at time since dive start, returns [ax, ay, bx, by, r] (x lateral, y height)
function keeperCapsule(kp) {
  const x = kp.x;
  if (kp.pose === 'dive') {
    const full = kp.full || DIVE_FULL, reach = kp.reach || DIVE_REACH, rb = (DIVES[kp.q] || DIVES.good).r;
    const q = Math.min(1, kp.dt / full);
    if (kp.dt > full + (DIVE_DOWN - DIVE_FULL)) { // lying on the ground at the dive side
      return [x + kp.dir * 0.3, 0.2, x + kp.dir * (reach + 0.2), 0.3, 0.3];
    }
    const hy = 1.0 + (kp.dy - 1.0) * q;
    return [x + kp.dir * 0.4 * q, 0.5 + 0.2 * (1 - q), x + kp.dir * (0.5 + (reach - 0.5) * q), hy, 0.3 + rb];
  }
  if (kp.pose === 'jump') {
    const up = Math.min(1, kp.dt / 0.3) * (kp.dt < 0.9 ? 1 : 0.2);
    return [x, 0.2, x, 2.1 + 0.4 * up, 0.55];
  }
  return [x, 0.15, x, 1.75, 0.5]; // standing: body plus arms out
}

function distSeg(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy || 1e-6;
  const u = clamp(((px - ax) * vx + (py - ay) * vy) / L, 0, 1);
  return Math.hypot(px - ax - vx * u, py - ay - vy * u);
}

function flight(P, dt) {
  const s = P._shot, u = Math.min(1, P.t / s.T);
  P.ball.d = SPOT * (1 - u);
  P.ball.x = s.x0 + (s.tx - s.x0) * u;
  P.ball.y = BALL_R + (s.ty - BALL_R) * u + (s.pw < 0.6 ? 0.5 * Math.sin(Math.PI * u) * (0.6 - s.pw) * 2 : 0);
  P.ball.spin += dt * 20;
  if (u < 1) {
    // the keeper can block it just before the line too (ball within 0.6 m of the line)
    if (P.ball.d < 0.6 && saveCheck(P)) return;
    if (P.st.pose === 'kick' && P.t > 0.35) P.st.pose = 'stand';
    return;
  }
  // at the goal line
  if (saveCheck(P)) return;
  const ax = Math.abs(s.tx), ty = s.ty;
  let out;
  if (Math.abs(ax - GOAL_HALF) < POST_R + BALL_R && ty < BAR + BALL_R) out = 'post';
  else if (Math.abs(ty - BAR) < POST_R + BALL_R && ax < GOAL_HALF) out = 'bar';
  else if (ax < GOAL_HALF && ty < BAR) out = 'goal';
  else out = 'miss';
  finish(P, out);
}

function saveCheck(P) {
  if (P.kp.pose === 'dive' && P.kp.dt <= 0) return false;
  const [ax, ay, bx, by, r] = keeperCapsule(P.kp);
  const reach = r - 0.14 * P._shot.pw + BALL_R;
  if (distSeg(P.ball.x, P.ball.y, ax, ay, bx, by) < reach) { finish(P, 'save'); return true; }
  return false;
}

function finish(P, out) {
  P.outcome = out;
  const scored = out === 'goal';
  P.log[P.shooter].push(scored);
  if (scored) P.score[P.shooter]++;
  P.events.push(out === 'goal' ? 'goal' : out === 'save' ? 'save' : out === 'post' || out === 'bar' ? 'post' : 'bounce');
  if (scored) P.events.push('net');
  // ball afterwards
  const s = P._shot;
  if (out === 'goal') P._after = { vx: (s.tx - s.x0) / s.T * 0.3, vy: 0, vd: -SPOT / s.T * 0.35 };
  else if (out === 'save') P._after = { vx: (P.ball.x - P.kp.x >= 0 ? 1 : -1) * rnd(1.5, 4), vy: rnd(1, 3), vd: rnd(2, 5) };
  else if (out === 'post' || out === 'bar') P._after = { vx: Math.sign(P.ball.x) * rnd(0.5, 2), vy: out === 'bar' ? 1.5 : 0.5, vd: rnd(3, 6) };
  else P._after = { vx: (s.tx - s.x0) / s.T * 0.6, vy: 0.5, vd: -SPOT / s.T * 0.6 };
  P.phase = 'result'; P.t = 0;
  const good = scored ? P.shooter : keeperTeam(P);
  P.st.pose = good === P.shooter ? 'celebrate' : 'sad';
  P._kpPose = good === P.shooter ? 'sad' : 'celebrate';
  decide(P);
}

function afterBall(P, dt) {
  const a = P._after; if (!a) return;
  const b = P.ball;
  b.x += a.vx * dt; b.d += a.vd * dt; b.y += a.vy * dt;
  a.vy -= 9.8 * dt;
  if (b.y < BALL_R) { b.y = BALL_R; a.vy = Math.abs(a.vy) > 1 ? -a.vy * 0.4 : 0; a.vx *= 0.8; a.vd *= 0.8; }
  if (P.outcome === 'goal' && b.d < -1.1) { b.d = -1.1; a.vd = 0; a.vx *= 0.5; }
  if (P.outcome === 'goal' && b.y > BAR - 0.1) { b.y = BAR - 0.1; a.vy = 0; }
  a.vx *= 1 - dt * 1.5; a.vd *= 1 - dt * 1.2;
  b.spin += dt * Math.hypot(a.vx, a.vd) * 3;
  // keeper gets up and reacts once the dive is over
  const kp = P.kp, busy = (kp.pose === 'dive' || kp.pose === 'jump') && kp.dt < 1.5;
  if (P.t > 0.9 && !busy && P._kpPose && kp.pose !== P._kpPose) {
    if (kp.pose === 'dive') kp.x = clamp(kp.x + kp.dir * (kp.reach || DIVE_REACH) * 0.8, -GOAL_HALF, GOAL_HALF);
    kp.pose = P._kpPose;
  }
}

function decide(P) {
  const n = P.kicks, [a, b] = P.score, [ta, tb] = [P.log[0].length, P.log[1].length];
  let w = -1;
  if (!P.sudden) {
    const ra = Math.max(0, n - ta), rb = Math.max(0, n - tb);
    if (a + ra < b) w = 1; else if (b + rb < a) w = 0;
    else if (ta >= n && tb >= n && a === b) P.sudden = true;
  } else if (ta === tb && a !== b) w = a > b ? 0 : 1;
  if (w >= 0) { P.winner = w; P._overPending = true; }
}

function nextKick(P) {
  if (P._overPending) { P.phase = 'over'; P.t = 0; P._overPending = false; P.events.push('whistle'); return; }
  P.turn++;
  P.shooter = 1 - P.shooter;
  resetKick(P);
  P.events.push('whistle');
}

// ------------------------------------------------------------------ CPU

function cpuStriker(P, dt) {
  const sp = CPU[P.difficulty] || CPU.normal;
  if (!P._cpu || P._cpu.role !== 's' || P._cpu.turn !== P.turn) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const mid = Math.random() < 0.12;
    P._cpu = {
      role: 's', turn: P.turn,
      tx: mid ? rnd(-0.6, 0.6) : side * rnd(1.4, 2.6), ty: Math.random() < 0.5 ? rnd(0.25, 0.8) : rnd(1.0, 1.9),
      wait: rnd(sp.wait[0], sp.wait[1]), power: rnd(sp.power[0], sp.power[1]),
    };
  }
  const c = P._cpu;
  if (P.phase !== 'aim') return { ax: 0, ay: 0, btn: false };
  const dx = c.tx - P.aim.x, dy = c.ty - P.aim.y;
  const ax = Math.abs(dx) > 0.05 ? clamp(dx * 3, -1, 1) : 0;
  const ay = Math.abs(dy) > 0.05 ? clamp(dy * 3, -1, 1) : 0;
  const ready = P.t > c.wait;
  // hold the button until the power target is reached
  const btn = ready && (!P.charging || P.power < c.power);
  return { ax, ay, btn };
}

function cpuKeeper(P, dt) {
  const sp = CPU[P.difficulty] || CPU.normal;
  if (!P._cpuK || P._cpuK.turn !== P.turn) {
    // charge target: harder CPUs release closer to the middle of the PERFECT zone
    const mid = (PERFECT_LO + PERFECT_HI) / 2;
    const charge = clamp(mid + gauss() * sp.chargeErr, 0.05, 1);
    const react = sp.react * rnd(0.7, 1.3);
    P._cpuK = { turn: P.turn, plan: null, sway: rnd(0, 6), charge, react, start: RUNUP + react - charge * KP_CHARGE_TIME };
  }
  const c = P._cpuK, kp = P.kp;
  if (kp.pose !== 'ready') return { ax: 0, ay: 0, btn: false };
  const sway = { ax: clamp((Math.sin(P.t * 1.7 + c.sway) * 0.4 - kp.x) * 2, -1, 1), ay: 0 };
  if (P.phase === 'aim') return { ...sway, btn: false };
  if (P.phase === 'runup') return { ...sway, btn: P.t >= c.start };
  if (P.phase !== 'flight') return { ax: 0, ay: 0, btn: false };
  if (!c.plan) {
    const s = P._shot;
    let dir, dy;
    if (Math.random() < sp.read) { // read the shot
      dir = Math.abs(s.tx - kp.x) < 0.7 ? 0 : Math.sign(s.tx - kp.x);
      dy = s.ty > 1.5 ? 1 : s.ty < 0.6 ? -1 : 0;
    } else {
      const r = Math.random();
      dir = r < 0.43 ? -1 : r < 0.86 ? 1 : 0;
      dy = Math.floor(Math.random() * 3) - 1;
    }
    c.plan = { ax: dir, ay: dy };
  }
  // keep holding until the target charge (start late if the run-up was missed), then release
  const hold = kp.charging ? kp.charge < c.charge : P.t < c.react;
  return { ax: c.plan.ax, ay: c.plan.ay, btn: kp.charging ? hold : true };
}

// result screen data, ordered from `me`'s point of view
export function shootoutResult(P, me, names) {
  const o = me === 0 ? [0, 1] : [1, 0];
  return { mode: 'pen', score: o.map(i => P.score[i]), kits: o.map(i => P.kits[i]), names, log: o.map(i => P.log[i].slice()), sudden: P.sudden };
}
