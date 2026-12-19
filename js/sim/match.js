// Match rules: phases, possession, passing, shooting, set pieces, clock.
import {
  PL, PD, MID_Y, GOAL_Y0, GOAL_Y1, GOAL_H, DT, SPEED, SPRINT, DRIBBLE_SPEED, STAMINA,
  TIRED_LOW, TIRED_OK, REGEN_JOG, REGEN_WALK, POKE_TIME, SLIDE_TIME,
  GRAVITY, CONTROL_DIST, GK_REACH, DRIBBLE_OFFSET, CHARGE_TIME, SET_PIECE_AUTO, CPU_SET_PIECE,
  GOAL_PAUSE, HALFTIME_PAUSE, GOLDEN_GOAL, FORMATION,
} from './constants.js';
import { steer, seek, movePlayers, stepBall, kick, passSpeed, predictBall, dist, clamp, len } from './physics.js';
import { aiTeam, aiSetPiece, chooseTarget, bestPassTarget, diffOf, attackX, ownGoalX } from './ai.js';
import { createMatch } from './state.js';

export { createMatch };

const SET_PIECES = ['kickoff', 'throwin', 'corner', 'goalkick'];
const NO_INPUT = { mx: 0, my: 0, pass: false, shoot: false, sprint: false };

/** Can this player sprint right now? */
export const canSprint = p => !p.tired && p.stam > TIRED_LOW;

/** Update energy after movement. */
function energy(p, dt) {
  const sp = len(p.vx, p.vy);
  p.sprint = p.want && canSprint(p) && sp > SPEED * 0.8;
  if (p.sprint) {
    p.stam = Math.max(0, p.stam - dt / STAMINA);
    if (p.stam <= TIRED_LOW) p.tired = true;
  } else {
    p.stam = Math.min(1, p.stam + dt * (sp > 4 ? REGEN_JOG : REGEN_WALK));
    if (p.tired && p.stam >= TIRED_OK) p.tired = false;
  }
}

function setAnim(p, a, lock = 0) {
  if (p.anim !== a) { p.anim = a; p.animTime = 0; }
  if (lock) p.lockAnim = lock;
}

/** Start a match (call once after createMatch). */
export function startMatch(s) {
  kickoff(s, 0);
  return s;
}

/** Advance the simulation one fixed step. inputs = [input0, input1] (null for CPU teams). */
export function step(s, inputs = [], dt = DT) {
  s.events = [];
  s.tick++;
  s.phaseTime += dt;
  for (const p of s.players) {
    p.animTime += dt;
    if (p.stun > 0) p.stun -= dt;
    if (p.cool > 0) p.cool -= dt;
    if (p.lockAnim > 0) p.lockAnim -= dt;
    if (p.tackle > 0) {
      p.tackle -= dt;
      if (p.tackleKind === 'slide') { p.vx *= 1 - 2.4 * dt; p.vy *= 1 - 2.4 * dt; }
      if (p.tackle <= 0) { p.stun = p.tackleKind === 'slide' ? 0.55 : 0; p.cool = 0.15; if (p.tackleKind === 'poke') { p.vx *= 0.3; p.vy *= 0.3; } }
    }
  }
  for (const c of s.ctl) if (c.switchLock > 0) c.switchLock -= dt;

  switch (s.phase) {
    case 'play': playStep(s, inputs, dt); break;
    case 'kickoff': case 'throwin': case 'corner': case 'goalkick': setPieceStep(s, inputs, dt); break;
    case 'goal': goalStep(s, dt); break;
    case 'halftime':
      calmStep(s, dt);
      if (s.phaseTime >= HALFTIME_PAUSE) secondHalf(s);
      break;
    case 'fulltime': calmStep(s, dt); break;
  }

  // clock
  if (s.phase === 'play' || (SET_PIECES.includes(s.phase) && s.phase !== 'kickoff')) {
    s.clock += dt;
    const limit = s.half === 3 ? GOLDEN_GOAL : s.halfLength;
    if (s.clock >= limit && (s.phase === 'play' || s.phaseTime > 1)) endPeriod(s);
  }

  // animation states
  for (const p of s.players) {
    if (p.lockAnim > 0) continue;
    if (s.phase === 'goal' || s.phase === 'fulltime') {
      if (p.anim === 'up') continue;
    }
    if (p.tackle > 0) setAnim(p, p.tackleKind === 'slide' ? 'slide' : 'poke');
    else if (p.stun > 0) setAnim(p, 'down');
    else if (s.setPiece && s.taker === s.players.indexOf(p) && s.setPiece.kind === 'throwin') setAnim(p, 'throw');
    else setAnim(p, len(p.vx, p.vy) > 0.6 ? 'run' : 'stand');
  }
  return s;
}

// ---------------------------------------------------------------- play

function playStep(s, inputs, dt) {
  const b = s.ball;
  for (let t = 0; t < 2; t++) updateActive(s, t);
  for (const p of s.players) p.want = false;

  const actions = [];
  for (let t = 0; t < 2; t++) {
    let skip = -1;
    if (s.humans[t]) { skip = s.active[t]; humanControl(s, t, inputs[t] || NO_INPUT, dt, actions); }
    else s.aim[t] = -1;
    actions.push(...aiTeam(s, t, dt, skip));
  }
  for (const a of actions) doAction(s, a);

  movePlayers(s, dt);
  for (const p of s.players) energy(p, dt);

  if (b.owner >= 0) {
    const p = s.players[b.owner];
    if (p.role === 'gk' && p.hold > -5) { b.x = p.x + p.face * 0.25; b.y = p.y; b.z = 0.9; }
    else { b.x = p.x + p.hx * DRIBBLE_OFFSET; b.y = p.y + p.hy * DRIBBLE_OFFSET * 0.8; b.z = 0; }
    b.vx = p.vx; b.vy = p.vy; b.vz = 0;
    s.lastTouch = p.team;
    contest(s, dt);
  } else {
    stepBall(s, dt);
    pickup(s);
  }
  if (b.owner >= 0) s.stats.poss[s.players[b.owner].team]++;
  if (s.passTo >= 0 && (b.owner >= 0 || len(b.vx, b.vy) < 1)) s.passTo = -1;

  outOfPlay(s);
}

/** Pick which player a team controls. */
function updateActive(s, t) {
  const b = s.ball, ctl = s.ctl[t];
  if (b.owner >= 0) {
    const o = s.players[b.owner];
    if (o.team === t && o.role !== 'gk') { s.active[t] = b.owner; return; }
  }
  if (ctl.switchLock > 0) return;
  if (s.passTo >= 0 && s.players[s.passTo].team === t) { s.active[t] = s.passTo; return; }
  const q = predictBall(b, 0.3);
  let best = -1, bd = 1e9;
  s.players.forEach((p, i) => {
    if (p.team !== t || p.role === 'gk') return;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bd) { bd = d; best = i; }
  });
  const cur = s.players[s.active[t]];
  const cd = Math.hypot(cur.x - q.x, cur.y - q.y);
  if (best >= 0 && best !== s.active[t] && (bd < cd - 2.5 || cur.role === 'gk')) s.active[t] = best;
}

function humanControl(s, t, inp, dt, actions) {
  const ctl = s.ctl[t], i = s.active[t], p = s.players[i], b = s.ball;
  const passDown = inp.pass && !ctl.pass, shootDown = inp.shoot && !ctl.shoot, shootUp = !inp.shoot && ctl.shoot;
  ctl.pass = inp.pass; ctl.shoot = inp.shoot;
  ctl.passT = inp.pass ? ctl.passT + dt : 0;
  const owner = b.owner === i;
  const ownTeamBall = b.owner >= 0 && s.players[b.owner].team === t;
  // pressing: hold PASS without the ball and a teammate presses the ball carrier too
  s.press[t] = (!ownTeamBall && ctl.passT > 0.25) ? pressMate(s, t) : -1;

  if (owner) {
    s.aim[t] = chooseTarget(s, p, inp.mx, inp.my);
    if (passDown && s.aim[t] >= 0) { actions.push({ type: 'pass', i, target: s.aim[t] }); ctl.charging = false; ctl.chargeT = 0; }
    else if (inp.shoot && (ctl.charging || shootDown)) {
      ctl.charging = true; ctl.chargeT += dt;
      if (ctl.chargeT >= CHARGE_TIME * 1.6) shootUpNow();
    } else if (shootUp && ctl.charging) shootUpNow();
  } else {
    s.aim[t] = -1;
    ctl.charging = false; ctl.chargeT = 0;
    if (passDown) manualSwitch(s, t);
    else if (shootDown && p.stun <= 0 && p.tackle <= 0) actions.push({ type: 'tackle', i, slide: inp.sprint && canSprint(p) || p.sprint });
  }
  s.charge[t] = ctl.charging ? Math.min(1, ctl.chargeT / CHARGE_TIME) : 0;

  function shootUpNow() {
    const c = Math.min(1, ctl.chargeT / CHARGE_TIME);
    actions.push({ type: 'shoot', i, charge: c, aimY: MID_Y + clamp(inp.my, -1, 1) * 2.5 + (Math.random() - 0.5) * 0.8 });
    ctl.charging = false; ctl.chargeT = 0;
  }

  // movement of the controlled player (re-read: may have switched)
  const q = s.players[s.active[t]];
  if (q.stun > 0) { steer(q, 0, 0, dt); return; }
  if (q.tackle > 0) return;
  const m = Math.min(1, len(inp.mx, inp.my));
  const withBall = b.owner === s.active[t];
  q.want = !!inp.sprint && m > 0.2;
  let sp = withBall ? DRIBBLE_SPEED : SPEED;
  if (q.want && canSprint(q)) sp = withBall ? DRIBBLE_SPEED * 1.2 : SPRINT;
  else if (q.tired) sp *= 0.92;
  if (m < 0.01) steer(q, 0, 0, dt);
  else steer(q, inp.mx * sp, inp.my * sp, dt);
}

function manualSwitch(s, t) {
  const q = predictBall(s.ball, 0.3);
  let best = -1, bd = 1e9;
  s.players.forEach((p, i) => {
    if (p.team !== t || p.role === 'gk' || i === s.active[t]) return;
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < bd) { bd = d; best = i; }
  });
  if (best >= 0) { s.active[t] = best; s.ctl[t].switchLock = 0.8; }
}

/** Nearest other outfield teammate to the ball: the one who presses with you. */
function pressMate(s, t) {
  let best = -1, bd = 1e9;
  s.players.forEach((p, i) => {
    if (p.team !== t || p.role === 'gk' || i === s.active[t]) return;
    const d = Math.hypot(p.x - s.ball.x, p.y - s.ball.y);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

function doAction(s, a) {
  const p = s.players[a.i];
  if (a.type === 'tackle') {
    if (p.stun > 0 || p.tackle > 0 || p.cool > 0) return;
    const slide = !!a.slide;
    p.tackleKind = slide ? 'slide' : 'poke'; p.tried = false;
    p.tackle = slide ? SLIDE_TIME : POKE_TIME;
    let hx = p.hx, hy = p.hy;
    const b = s.ball;
    const dx = b.x - p.x, dy = b.y - p.y, d = len(dx, dy);
    if (d < (slide ? 5 : 2.5) && d > 0.01) { hx = dx / d; hy = dy / d; }
    const sp = slide ? Math.max(len(p.vx, p.vy), SPEED) + 3 : Math.max(len(p.vx, p.vy) * 0.6, 2.5);
    p.vx = hx * sp; p.vy = hy * sp; p.hx = hx; p.hy = hy;
    if (Math.abs(hx) > 0.2) p.face = hx > 0 ? 1 : -1;
    if (slide) p.stam = Math.max(0, p.stam - 0.08);
    setAnim(p, slide ? 'slide' : 'poke');
    return;
  }
  if (s.ball.owner !== a.i) return;
  if (a.type === 'pass') doPass(s, p, a.target, a.lofted);
  else if (a.type === 'shoot') doShoot(s, p, a.charge, a.aimY);
}

function doPass(s, p, target, lofted = false) {
  const t = p.team;
  let tx, ty;
  if (target >= 0) {
    const q = s.players[target];
    const d0 = dist(p, q), lead = 0.25 + d0 / 22;
    tx = clamp(q.x + q.vx * lead, 1, PL - 1); ty = clamp(q.y + q.vy * lead, 1, PD - 1);
  } else { tx = p.x + p.hx * 12; ty = p.y + p.hy * 12; }
  const dx = tx - p.x, dy = ty - p.y, d = len(dx, dy) || 1;
  if (lofted || d > 26) {
    const vz = clamp(d * 0.28, 5, 9);
    const T = 2 * vz / GRAVITY;
    const h = d / T * 0.92;
    kick(s, p, dx / d * h, dy / d * h, vz);
  } else {
    const v = clamp(passSpeed(d, 3.5), 6, 22);
    kick(s, p, dx / d * v, dy / d * v, 0);
  }
  afterKick(s, p, target);
  s.stats.passes[t]++;
  s.events.push({ type: 'pass', power: 0.4 });
}

function doShoot(s, p, c, aimY) {
  const t = p.team, gx = attackX(s, t);
  const df = diffOf(s, t);
  let dx = gx - p.x, dy = clamp(aimY, GOAL_Y0 - 1, GOAL_Y1 + 1) - p.y;
  const d = len(dx, dy) || 1;
  let ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 2 * (0.025 + 0.06 * c) * (s.humans[t] ? 1 : df.aim);
  let speed, vz;
  if (c >= 0.9) { // chip
    vz = clamp(d * 0.32, 4.5, 8); speed = clamp(d / (2 * vz / GRAVITY) * 1.02, 8, 20);
  } else {
    speed = 13 + 16 * c; vz = 0.4 + 2.8 * c * c + (Math.random() * 0.6);
  }
  kick(s, p, Math.cos(ang) * speed, Math.sin(ang) * speed, vz);
  afterKick(s, p, -1);
  s.stats.shots[t]++;
  s.events.push({ type: 'kick', power: Math.max(0.3, c) });
}

function afterKick(s, p, target) {
  const i = s.players.indexOf(p);
  s.lastKicker = i;
  s.passTo = target;
  p.hold = 0;
  setAnim(p, 'kick', 0.25);
  if (target >= 0 && s.humans[p.team]) { s.active[p.team] = target; s.ctl[p.team].switchLock = 1.2; }
}

/** Ball owned: tackles and body contact. */
function contest(s, dt) {
  const b = s.ball, o = s.players[b.owner];
  if (o.role === 'gk') return; // keeper's hands are safe
  for (const q of s.players) {
    if (q.team === o.team || q.stun > 0) continue;
    const d = Math.hypot(q.x - b.x, q.y - b.y);
    const slide = q.tackleKind === 'slide';
    if (q.tackle > 0 && d < (slide ? 1.15 : 1.25) && !q.tried) {
      q.tried = true;
      // from the front is easier than from behind; carriers who sprint are harder to stop
      const front = (q.x - o.x) * o.hx + (q.y - o.y) * o.hy > 0 ? 0.1 : -0.15;
      const chance = (slide ? 0.75 : 0.5) + front - (o.sprint ? 0.1 : 0);
      if (Math.random() < chance) {
        b.owner = -1;
        b.vx = q.hx * 5 + (Math.random() - 0.5) * 3; b.vy = q.hy * 5 + (Math.random() - 0.5) * 3; b.vz = 0.5;
        o.stun = slide ? 0.8 : 0.35; if (slide) setAnim(o, 'down');
        q.cool = 0.15; s.lastTouch = q.team; s.passTo = -1;
        s.events.push({ type: 'tackle', power: 1 });
        return;
      }
      if (slide) { q.stun = 0.5; } // a missed slide leaves you on the floor
    } else if (d < 0.7 && q.tackle <= 0 && Math.random() < dt * (s.humans[q.team] ? 0.9 : 0.45)) {
      b.owner = -1;
      b.vx = (b.x - o.x) * 3 + q.vx * 0.6; b.vy = (b.y - o.y) * 3 + q.vy * 0.6;
      o.cool = 0.4; s.lastTouch = q.team;
      s.events.push({ type: 'tackle', power: 0.4 });
      return;
    }
  }
}

/** Free ball: first player close enough takes it; keepers may save. */
function pickup(s) {
  const b = s.ball;
  const sp = len(b.vx, b.vy);
  let best = -1, bd = 1e9;
  s.players.forEach((p, i) => {
    if (p.cool > 0 || p.stun > 0) return;
    const d = Math.hypot(p.x - b.x, p.y - b.y);
    const gk = p.role === 'gk' && inOwnBox(s, p);
    const reach = gk ? (p.anim === 'dive' ? GK_REACH + 0.5 : GK_REACH) : CONTROL_DIST;
    const zMax = gk ? 2.5 : 0.9;
    if (d < reach && b.z < zMax && d < bd) { bd = d; best = i; }
  });
  if (best < 0) return;
  const p = s.players[best];
  if (p.role === 'gk' && inOwnBox(s, p)) {
    const save = diffOf(s, p.team).save;
    const chance = sp < 9 ? 1 : clamp(save * (1.15 - sp / 30), 0.08, 0.9);
    const r = Math.random();
    if (r > chance + (1 - chance) * (0.55 + save * 0.2)) { p.cool = 0.6; return; } // beaten
    if (r < chance) {
      b.owner = best; p.hold = 0.9 + Math.random() * 0.5; b.vx = b.vy = b.vz = 0;
      s.lastTouch = p.team; s.passTo = -1;
      if (sp >= 9) s.events.push({ type: 'save', power: 1 });
    } else {
      const sg = s.dir[p.team];
      b.vx = sg * Math.abs(b.vx) * 0.35 + sg * 2; b.vy = b.vy * 0.4 + (Math.random() - 0.5) * 9; b.vz = 2 + Math.random() * 2;
      p.cool = 0.5; s.lastTouch = p.team; s.passTo = -1;
      s.events.push({ type: 'save', power: 0.6 });
    }
    return;
  }
  // first touch: very hard balls bounce off
  const rel = Math.hypot(b.vx - p.vx, b.vy - p.vy);
  if (rel > 12 && s.lastTouch !== p.team && Math.random() < 0.7) { p.cool = 0.3; return; } // fast ball gets past
  if (rel > 19 && Math.random() < 0.5) {
    b.vx = -b.vx * 0.3 + p.vx; b.vy = -b.vy * 0.3 + p.vy; p.cool = 0.25; s.lastTouch = p.team;
    s.events.push({ type: 'bounce', power: 0.5 });
    return;
  }
  b.owner = best; b.vz = 0; b.z = 0;
  s.lastTouch = p.team; s.passTo = -1; p.hold = 0;
}

function inOwnBox(s, p) {
  const gx = ownGoalX(s, p.team);
  return Math.abs(p.x - gx) < 12.5 && p.y > 11.5 && p.y < 36.5;
}

// ---------------------------------------------------------------- out of play / goals

function outOfPlay(s) {
  const b = s.ball;
  if (b.x < 0 || b.x > PL) {
    const gx = b.x < 0 ? 0 : PL;
    const scorer = s.dir[0] === 1 ? (gx === PL ? 0 : 1) : (gx === 0 ? 0 : 1);
    if (b.y > GOAL_Y0 && b.y < GOAL_Y1 && b.z < GOAL_H) return goal(s, scorer, gx);
    const defending = 1 - scorer;
    s.events.push({ type: 'whistle', kind: 'out' });
    if (s.lastTouch === defending) {
      s.stats.corners[scorer]++;
      return startSetPiece(s, 'corner', scorer, gx, b.y < MID_Y ? 0.4 : PD - 0.4);
    }
    return startSetPiece(s, 'goalkick', defending, gx === 0 ? 5 : PL - 5, MID_Y);
  }
  if (b.y < 0 || b.y > PD) {
    s.events.push({ type: 'whistle', kind: 'out' });
    return startSetPiece(s, 'throwin', 1 - s.lastTouch, clamp(b.x, 1, PL - 1), b.y < 0 ? 0 : PD);
  }
}

function goal(s, team, gx) {
  const b = s.ball;
  if (b.owner >= 0) { b.owner = -1; }
  s.score[team]++;
  s.inNet = gx; s.netHit = 0;
  const k = s.lastKicker ?? -1;
  const scorer = k >= 0 && s.players[k].team === team ? k : (k >= 0 ? k : -1);
  s.lastGoal = { team, scorer: scorer >= 0 ? s.players[scorer].num : 0, half: s.half, clock: s.clock, own: k >= 0 && s.players[k].team !== team };
  s.scorerIdx = scorer;
  s.phase = 'goal'; s.phaseTime = 0;
  s.aim = [-1, -1]; s.charge = [0, 0];
  s.events.push({ type: 'goal', team });
  s.events.push({ type: 'net' });
}

function goalStep(s, dt) {
  stepBall(s, dt);
  s.players.forEach((p, i) => {
    if (i === s.scorerIdx && s.players[i].team === s.lastGoal.team) {
      const tx = p.x < PL / 2 ? Math.max(p.x - 6, 3) : Math.min(p.x + 6, PL - 3);
      const v = seek(p, tx, p.y < MID_Y ? p.y - 4 : p.y + 4, s.phaseTime < 1.4 ? 5 : 0);
      steer(p, v[0], v[1], dt);
      if (s.phaseTime > 0.3) setAnim(p, 'up', 0.2);
    } else steer(p, 0, 0, dt);
  });
  movePlayers(s, dt);
  if (s.phaseTime >= GOAL_PAUSE) {
    s.inNet = null;
    if (s.half === 3) return fullTime(s);
    kickoff(s, 1 - s.lastGoal.team);
  }
}

function calmStep(s, dt) {
  for (const p of s.players) steer(p, 0, 0, dt);
  movePlayers(s, dt);
  if (s.ball.owner < 0) stepBall(s, dt);
}

function endPeriod(s) {
  if (s.half === 1) {
    s.phase = 'halftime'; s.phaseTime = 0; s.setPiece = null; s.ball.owner = -1;
    s.events.push({ type: 'whistle', kind: 'half' });
  } else if (s.half === 2 && s.score[0] === s.score[1] && s.goldenGoal !== false) {
    s.half = 3; s.clock = 0;
    s.events.push({ type: 'whistle', kind: 'half' });
    kickoff(s, 0, true);
  } else fullTime(s);
}

function fullTime(s) {
  s.phase = 'fulltime'; s.phaseTime = 0; s.setPiece = null; s.ball.owner = -1;
  s.aim = [-1, -1]; s.charge = [0, 0];
  s.events.push({ type: 'whistle', kind: 'end' });
  const w = s.score[0] > s.score[1] ? 0 : s.score[1] > s.score[0] ? 1 : -1;
  if (w >= 0) s.players.forEach(p => { if (p.team === w) setAnim(p, 'up', 99); });
}

function secondHalf(s) {
  s.half = 2; s.clock = 0;
  s.dir = [-s.dir[0], -s.dir[1]];
  kickoff(s, 1);
}

// ---------------------------------------------------------------- set pieces

function kickoff(s, team, silent) {
  const b = s.ball;
  Object.assign(b, { x: PL / 2, y: MID_Y, z: 0, vx: 0, vy: 0, vz: 0, owner: -1 });
  s.players.forEach(p => {
    const f = FORMATION[p.slot];
    p.x = s.dir[p.team] === 1 ? f.x : PL - f.x; p.y = f.y;
    p.vx = p.vy = 0; p.stun = p.cool = p.tackle = 0; p.lockAnim = 0; p.stam = Math.min(1, p.stam + 0.3); p.tired = false; p.sprint = false;
    p.face = s.dir[p.team]; p.hx = s.dir[p.team]; p.hy = 0;
    setAnim(p, 'stand');
  });
  const sg = s.dir[team];
  const taker = team * 5 + 3, mate = team * 5 + 4;
  s.players[taker].x = PL / 2 - sg * 0.7; s.players[taker].y = MID_Y;
  s.players[mate].x = PL / 2 - sg * 2; s.players[mate].y = MID_Y + 4;
  s.kickoffTeam = team;
  s.phase = 'kickoff'; s.phaseTime = 0;
  s.setPiece = { team, kind: 'kickoff', x: PL / 2, y: MID_Y };
  s.taker = taker;
  s.active = [3, 8]; s.active[team] = taker;
  s.passTo = -1; s.lastTouch = team; s.lastKicker = taker;
  s.aim = [-1, -1]; s.charge = [0, 0]; s.press = [-1, -1];
  for (const c of s.ctl) { c.pass = true; c.shoot = true; c.charging = false; c.chargeT = 0; }
  if (!silent) s.events.push({ type: 'whistle', kind: 'start' });
}

function startSetPiece(s, kind, team, x, y) {
  const b = s.ball;
  let taker;
  if (kind === 'goalkick') taker = team * 5;
  else {
    let bd = 1e9;
    s.players.forEach((p, i) => {
      if (p.team !== team || p.role === 'gk') return;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) { bd = d; taker = i; }
    });
  }
  const p = s.players[taker];
  if (kind === 'throwin') { p.x = x; p.y = y === 0 ? -0.3 : PD + 0.3; }
  else if (kind === 'corner') { p.x = x === 0 ? -0.6 : PL + 0.6; p.y = y < MID_Y ? -0.4 : PD + 0.4; }
  else { p.x = x - s.dir[team] * 0.8; p.y = y; }
  p.vx = p.vy = 0; p.stun = 0; p.tackle = 0;
  p.face = s.dir[team]; p.hx = s.dir[team]; p.hy = 0;
  Object.assign(b, { x, y, z: kind === 'throwin' ? 2.3 : 0, vx: 0, vy: 0, vz: 0, owner: -1 });
  s.phase = kind; s.phaseTime = 0;
  s.setPiece = { team, kind, x, y };
  s.taker = taker; s.passTo = -1;
  if (p.role !== 'gk') s.active[team] = taker;
  s.aim = [-1, -1]; s.charge = [0, 0]; s.press = [-1, -1];
  for (const c of s.ctl) { c.pass = true; c.shoot = true; c.charging = false; c.chargeT = 0; }
}

function setPieceStep(s, inputs, dt) {
  const sp = s.setPiece, t = sp.team, i = s.taker, p = s.players[i];
  p.vx = p.vy = 0;
  const b = s.ball;
  if (sp.kind === 'throwin') { b.x = p.x; b.y = p.y; b.z = 2.3; }

  let take = null;
  const humanTaker = s.humans[t] && p.role !== 'gk';
  if (humanTaker) {
    const inp = inputs[t] || NO_INPUT, ctl = s.ctl[t];
    const passDown = inp.pass && !ctl.pass, shootDown = inp.shoot && !ctl.shoot;
    ctl.pass = inp.pass; ctl.shoot = inp.shoot;
    // face the stick
    if (len(inp.mx, inp.my) > 0.3) { const m = len(inp.mx, inp.my); p.hx = inp.mx / m; p.hy = inp.my / m; if (Math.abs(p.hx) > 0.2) p.face = p.hx > 0 ? 1 : -1; }
    else { p.hx = s.dir[t]; p.hy = sp.kind === 'throwin' ? (sp.y === 0 ? 0.6 : -0.6) : 0; }
    s.aim[t] = chooseTarget(s, p, p.hx, p.hy);
    if (sp.kind === 'corner') s.aim[t] = -1;
    if (passDown || s.phaseTime > SET_PIECE_AUTO) take = { kind: 'short', target: s.aim[t] >= 0 ? s.aim[t] : bestPassTarget(s, p) };
    else if (shootDown) {
      if (sp.kind === 'corner') {
        const gx = attackX(s, t);
        take = { kind: 'long', tx: gx - s.dir[t] * 7, ty: MID_Y + clamp(inp.my, -1, 1) * 6 };
      } else take = { kind: 'long', target: s.aim[t] >= 0 ? s.aim[t] : bestPassTarget(s, p, { forward: 1, maxDist: 45 }) };
    }
    if (sp.kind === 'corner' && take && take.kind === 'short') {
      // short corner to the nearest teammate
      take.target = bestPassTarget(s, p, { forward: 0.2, maxDist: 25 });
    }
  } else if (s.phaseTime > CPU_SET_PIECE + (sp.kind === 'kickoff' ? 0.4 : 0)) {
    take = aiSetPiece(s, t);
  }

  // others move into position; the human team's active player is free to move (unless it is the taker)
  const actions = [];
  for (let k = 0; k < 2; k++) {
    let skip = -1;
    if (s.humans[k] && s.active[k] !== i) {
      skip = s.active[k];
      const inp = inputs[k] || NO_INPUT, q = s.players[skip];
      if (k !== t) { s.ctl[k].pass = inp.pass; s.ctl[k].shoot = inp.shoot; }
      if (s.phase === 'kickoff') steer(q, 0, 0, dt);
      else steer(q, inp.mx * SPEED, inp.my * SPEED, dt);
    }
    aiTeam(s, k, dt, skip);
  }
  movePlayers(s, dt);
  // keep the taker and ball fixed; opponents at distance
  p.vx = p.vy = 0;
  if (s.phase === 'kickoff') {
    s.players.forEach(q => { // stay in own half and outside the circle
      const sg = s.dir[q.team];
      if (sg * (q.x - PL / 2) > -0.3 && q !== p && q.team !== t) q.x = PL / 2 - sg * 0.3;
      if (q.team !== t && Math.hypot(q.x - PL / 2, q.y - MID_Y) < 6) {
        const a = Math.atan2(q.y - MID_Y, q.x - PL / 2); q.x = PL / 2 + Math.cos(a) * 6; q.y = MID_Y + Math.sin(a) * 6;
      }
    });
  } else {
    s.players.forEach(q => {
      if (q.team === t) return;
      const d = Math.hypot(q.x - b.x, q.y - b.y);
      if (d < 4 && d > 0) { q.x = b.x + (q.x - b.x) / d * 4; q.y = b.y + (q.y - b.y) / d * 4; }
    });
  }
  if (take) takeSetPiece(s, p, take);
}

function takeSetPiece(s, p, take) {
  const sp = s.setPiece, b = s.ball;
  b.owner = -1;
  let tx, ty, target = take.target ?? -1;
  if (take.tx !== undefined) { tx = take.tx; ty = take.ty; }
  else if (target >= 0) { const q = s.players[target]; tx = q.x + q.vx * 0.5; ty = q.y + q.vy * 0.5; }
  else { tx = p.x + s.dir[p.team] * 12; ty = MID_Y; }
  const dx = tx - b.x, dy = ty - b.y, d = len(dx, dy) || 1;
  if (sp.kind === 'throwin') {
    const vz = take.kind === 'long' ? 4 : 1.8;
    const T = (vz + Math.sqrt(vz * vz + 2 * GRAVITY * 2.0)) / GRAVITY;
    const h = clamp(d / T * (take.kind === 'long' ? 0.95 : 0.75), 3, take.kind === 'long' ? 16 : 11);
    kick(s, p, dx / d * h, dy / d * h, vz);
    b.z = 2.3;
    setAnim(p, 'throw', 0.3);
  } else if (take.kind === 'long') {
    const vz = clamp(d * 0.26, 5, 9.5);
    const T = 2 * vz / GRAVITY;
    const h = d / T * 0.95;
    kick(s, p, dx / d * h, dy / d * h, vz);
    setAnim(p, 'kick', 0.25);
    s.events.push({ type: 'kick', power: 0.8 });
  } else {
    const v = clamp(passSpeed(d, 3.5), 6, 20);
    kick(s, p, dx / d * v, dy / d * v, 0);
    setAnim(p, 'kick', 0.25);
    s.events.push({ type: 'pass', power: 0.4 });
  }
  const i = s.players.indexOf(p);
  s.lastKicker = i;
  s.passTo = target;
  p.cool = 0.35;
  if (target >= 0 && s.humans[p.team]) { s.active[p.team] = target; s.ctl[p.team].switchLock = 1.0; }
  if (sp.kind !== 'kickoff') s.stats.passes[p.team]++;
  s.phase = 'play'; s.phaseTime = 0; s.setPiece = null; s.taker = -1;
  s.aim = [-1, -1];
}
