// Computer control for every player not driven by a human.
// AI never kicks the ball directly: it returns actions that match.js executes.
import { PL, PD, MID_Y, FORMATION, GOAL_Y0, GOAL_Y1, DRIBBLE_SPEED, SPEED, SPRINT, DIFFICULTY, TIRED_LOW } from './constants.js';
import { steer, seek, dist, clamp, len, predictBall } from './physics.js';

export const diffOf = (s, t) => DIFFICULTY[s.humans[t] ? 'human' : s.difficulty] || DIFFICULTY.normal;
export const attackX = (s, t) => (s.dir[t] === 1 ? PL : 0);
export const ownGoalX = (s, t) => (s.dir[t] === 1 ? 0 : PL);
const tf = (s, t, x) => (s.dir[t] === 1 ? x : PL - x); // team frame <-> world (symmetric)

function opponents(s, t) { return s.players.filter(p => p.team !== t); }

/** Distance from point to segment a-b. */
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}

/** Best teammate to pass to (or -1). */
export function bestPassTarget(s, p, opts = {}) {
  const t = p.team, me = s.players.indexOf(p), opp = opponents(s, t);
  let best = -1, bestScore = -1e9;
  s.players.forEach((q, i) => {
    if (q.team !== t || i === me || q.role === 'gk') return;
    const d = dist(p, q);
    if (d < 4 || d > (opts.maxDist || 34)) return;
    const progress = (tf(s, t, q.x) - tf(s, t, p.x));
    let open = 9;
    let blocked = 0;
    for (const o of opp) {
      open = Math.min(open, dist(o, q));
      if (segDist(o.x, o.y, p.x, p.y, q.x, q.y) < 1.6) blocked++;
    }
    const score = progress * (opts.forward ?? 0.5) * 1.6 - (progress < -4 ? 6 : 0) + open * 1.1 - blocked * 7 - Math.max(0, d - 22) * 0.4 + Math.random() * 2;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}

/** Teammate in the direction (mx,my) the human is pointing; falls back to best target. */
export function chooseTarget(s, p, mx, my) {
  let dx = mx, dy = my;
  if (len(dx, dy) < 0.25) { dx = p.hx; dy = p.hy; }
  const m = len(dx, dy) || 1; dx /= m; dy /= m;
  const me = s.players.indexOf(p);
  let best = -1, bestScore = 1e9;
  s.players.forEach((q, i) => {
    if (q.team !== p.team || i === me || q.role === 'gk') return;
    const vx = q.x - p.x, vy = q.y - p.y, d = len(vx, vy);
    if (d < 1) return;
    const ang = Math.acos(clamp((vx * dx + vy * dy) / d, -1, 1));
    if (ang > 1.1) return;
    const sc = ang * 1.6 + d / 40;
    if (sc < bestScore) { bestScore = sc; best = i; }
  });
  return best >= 0 ? best : bestPassTarget(s, p);
}

/** Home position for a player given the ball position and phase. */
function slot(s, p, own, opp) {
  const t = p.team, f = FORMATION[p.slot], b = s.ball;
  const bx = tf(s, t, b.x);
  let x, y;
  const sp = s.setPiece;
  if (sp && sp.kind === 'corner') {
    const attacking = sp.team === t;
    if (attacking) {
      if (p.role === 'fwd') { x = 70 + (p.slot === 3 ? 1 : -2); y = p.slot === 3 ? 21 : 27.5; }
      else { x = p.slot === 1 ? 52 : 62; y = p.slot === 1 ? 20 : 30; }
    } else {
      if (p.role === 'def') { x = 6; y = p.slot === 1 ? 21 : 27; }
      else { x = 10; y = p.slot === 3 ? 18 : 30; }
    }
    return [tf(s, t, x), y];
  }
  const shift = (bx - 40) * 0.55 + (own ? 7 : opp ? -3 : 0);
  x = f.x + shift;
  y = f.y + (b.y - MID_Y) * 0.35;
  if (p.role === 'def') x = clamp(x, 6, 52);
  else x = clamp(x, 16, 74);
  if (own && p.role === 'fwd') {
    x = clamp(Math.max(x, bx + 5), 16, 72);
    // spread away from the ball carrier
    if (Math.abs(y - b.y) < 6) y += (y >= b.y ? 1 : -1) * 6;
  }
  y = clamp(y, 3, PD - 3);
  return [tf(s, t, x), y];
}

/**
 * Drive all players of team t except `skip` (human-controlled index).
 * Returns actions [{type:'pass'|'shoot'|'tackle', i, target, charge, aimY, lofted}]
 */
export function aiTeam(s, t, dt, skip) {
  const actions = [];
  const df = diffOf(s, t);
  const b = s.ball;
  const owner = b.owner;
  const own = owner >= 0 && s.players[owner].team === t;
  const opp = owner >= 0 && !own;
  const mem = s.ai[t];
  mem.think -= dt;
  const setPiece = s.phase !== 'play';
  const human = s.humans[t];

  // CPU pressing: a second player hunts the ball carrier (more often on higher difficulty)
  if (!human) {
    let pr = -1;
    if (opp && df.press > 0) {
      const o = s.players[owner];
      const inOurHalf = (s.dir[t] === 1 ? o.x < PL / 2 : o.x > PL / 2);
      if (df.press >= 2 || inOurHalf) {
        let bd = 1e9;
        s.players.forEach((q, i) => {
          if (q.team !== t || q.role === 'gk' || i === s.active[t]) return;
          const d = dist(q, o); if (d < bd) { bd = d; pr = i; }
        });
        if (bd > 18) pr = -1;
      }
    }
    s.press[t] = pr;
  }

  // CPU marker: second nearest outfield player marks the most dangerous opponent
  let marker = -1;
  if (!own && !human) {
    let d1 = 1e9;
    s.players.forEach((q, i) => {
      if (q.team === t && q.role !== 'gk' && i !== s.active[t] && i !== s.press[t]) {
        const d = dist(q, b); if (d < d1) { d1 = d; marker = i; }
      }
    });
  }

  s.players.forEach((p, i) => {
    if (p.team !== t || i === skip) return;
    if (setPiece && s.taker === i) return;
    if (s.phase === 'kickoff') { steer(p, 0, 0, dt); return; }
    if (p.stun > 0) { steer(p, 0, 0, dt); return; }
    if (p.tackle > 0) return; // keep lunge velocity
    const fresh = !p.tired && p.stam > TIRED_LOW;
    // sprint when it matters and energy allows (CPU keeps a reserve)
    const run = want => { if (want && fresh && (human || p.stam > 0.2)) { p.want = true; return SPRINT * df.speed; } return SPEED * df.speed * (p.tired ? 0.92 : 1); };
    const speed = SPEED * df.speed * (p.tired ? 0.92 : 1);
    let dv;

    if (p.role === 'gk') { dv = keeper(s, p, i, dt, actions); }
    else if (!setPiece && owner === i) { dv = carrier(s, p, i, dt, df, actions); }
    else if (!setPiece && s.passTo === i && owner < 0) {
      const tt = dist(p, b) / 7;
      const q = predictBall(b, tt);
      dv = seek(p, q.x, q.y, run(dist(p, q) > 6));
    }
    else if (!setPiece && !own && ((i === s.active[t] && !human) || i === s.press[t])) {
      // chase / press the ball (the human team's pressing teammate also lands here)
      let tx, ty;
      const d = dist(p, b);
      if (opp) { const o = s.players[owner]; tx = o.x + o.vx * 0.25; ty = o.y + o.vy * 0.25; }
      else { const q = predictBall(b, d / 7); tx = q.x; ty = q.y; }
      dv = seek(p, tx, ty, run(d > 4 && (opp || d < 15)));
      if (opp && p.cool <= 0) {
        if (d < 1.2 && Math.random() < dt * 0.25 / df.react) actions.push({ type: 'tackle', i, slide: false });
        else if (d > 1.6 && d < 3.2 && p.sprint && Math.random() < dt * df.slide * 0.8) actions.push({ type: 'tackle', i, slide: true });
      }
    }
    else if (!setPiece && i === marker && opp) {
      // mark: stand between the carrier and our goal
      const o = s.players[owner], gx = ownGoalX(s, t);
      const tx = o.x + (gx - o.x) * 0.18, ty = o.y + (MID_Y - o.y) * 0.18;
      dv = seek(p, tx, ty, speed);
    }
    else if (!setPiece && owner < 0 && !human && dist(p, b) < 3 && b.z < 1) {
      dv = seek(p, b.x, b.y, speed);
    }
    else {
      const [x, y] = slot(s, p, own, opp);
      dv = seek(p, x, y, speed * 0.85);
    }
    steer(p, dv[0], dv[1], dt);
  });
  return actions;
}

function keeper(s, p, i, dt, actions) {
  const t = p.team, b = s.ball, gx = ownGoalX(s, t), sg = s.dir[t];
  if (s.phase !== 'play') {
    if (s.setPiece && s.taker === i) return [0, 0];
    return seek(p, gx + sg * 1.5, MID_Y, 5);
  }
  if (b.owner === i) {
    p.hold -= dt;
    if (p.hold <= 0) {
      const target = bestPassTarget(s, p, { forward: 0.3, maxDist: 40 });
      if (target >= 0) actions.push({ type: 'pass', i, target, lofted: dist(p, s.players[target]) > 20 });
      else actions.push({ type: 'pass', i, target: t * 5 + 1 });
    }
    return [0, 0];
  }
  // incoming shot
  const towards = -sg * b.vx; // positive when moving towards our goal
  if (b.owner < 0 && towards > 5) {
    const tl = Math.abs(b.x - (gx + sg * 0.6)) / towards;
    if (tl < 1.3) {
      const yc = b.y + b.vy * tl;
      if (yc > GOAL_Y0 - 2 && yc < GOAL_Y1 + 2) {
        const ty = clamp(yc, GOAL_Y0 + 0.3, GOAL_Y1 - 0.3);
        if (Math.abs(ty - p.y) > 1.2 && tl < 0.5 && p.anim !== 'dive') { p.anim = 'dive'; p.animTime = 0; p.lockAnim = 0.6; }
        return seek(p, gx + sg * 0.8, ty, 6.8);
      }
    }
  }
  // rush out for loose balls in the box
  const bxT = tf(s, t, b.x);
  const inBox = bxT < 13 && b.y > 11 && b.y < 37;
  if (b.owner < 0 && inBox) {
    let closest = true;
    const dk = dist(p, b);
    for (const q of s.players) if (q !== p && dist(q, b) < dk - 0.5) { closest = false; break; }
    if (closest || len(b.vx, b.vy) < 3) return seek(p, b.x, b.y, 6.8);
  }
  if (b.owner >= 0 && s.players[b.owner].team !== t && inBox && dist(p, b) < 5) {
    return seek(p, b.x, b.y, 6.2); // close down
  }
  // positioning on the arc
  const dx = b.x - gx, dy = b.y - MID_Y, d = len(dx, dy) || 1;
  const off = clamp(d * 0.1, 0.8, 3.2);
  const tx = gx + dx / d * off, ty = clamp(MID_Y + dy / d * off * 1.6, GOAL_Y0 + 0.5, GOAL_Y1 - 0.5);
  return seek(p, tx, ty, 6);
}

function carrier(s, p, i, dt, df, actions) {
  const t = p.team, b = s.ball, gx = attackX(s, t);
  const dGoal = Math.hypot(gx - p.x, MID_Y - p.y);
  let nearest = 1e9, nOpp = null;
  for (const o of opponents(s, t)) { const d = dist(o, p); if (d < nearest) { nearest = d; nOpp = o; } }
  p.hold += dt;
  if (s.ai[t].think <= 0 && p.cool <= 0) {
    s.ai[t].think = df.react * (0.6 + Math.random() * 0.6);
    const angleOk = Math.abs(p.y - MID_Y) < Math.max(8, dGoal * 0.8);
    if (dGoal < df.shootRange && angleOk && Math.random() < 0.95 - 0.45 * dGoal / df.shootRange) {
      const gk = s.players[(1 - t) * 5];
      const side = gk.y > MID_Y ? -1 : 1;
      const aimY = MID_Y + side * (1.4 + Math.random() * 1.3) + (Math.random() - 0.5) * df.aim;
      const chip = Math.abs(gk.x - gx) > 4 && dGoal < 18 && Math.random() < 0.35;
      actions.push({ type: 'shoot', i, charge: chip ? 0.95 : 0.35 + Math.random() * 0.45, aimY });
      return [p.vx, p.vy];
    }
    if ((nearest < 2.2 && Math.random() < 0.5) || p.hold > 3 + Math.random() * 2.5) {
      const target = bestPassTarget(s, p, { forward: 0.6 });
      if (target >= 0) { actions.push({ type: 'pass', i, target, lofted: dist(p, s.players[target]) > 24 }); return [p.vx, p.vy]; }
    }
  }
  // dribble towards goal, avoiding the nearest opponent in front
  let dx = gx - p.x, dy = (MID_Y + (p.y - MID_Y) * 0.4) - p.y;
  const d = len(dx, dy) || 1; dx /= d; dy /= d;
  if (nOpp && nearest < 5) {
    const ox = nOpp.x - p.x, oy = nOpp.y - p.y;
    if (ox * dx + oy * dy > 0) {
      const side = (ox * dy - oy * dx) > 0 ? 1 : -1; // go to the other side
      const k = side * 1.2 * (5 - nearest) / 5, px = -dy, py = dx;
      dx += px * k; dy += py * k;
      const m = len(dx, dy) || 1; dx /= m; dy /= m;
    }
  }
  // stay on the pitch
  if (p.y < 3) dy = Math.abs(dy) + 0.3; if (p.y > PD - 3) dy = -Math.abs(dy) - 0.3;
  const open = nearest > 5;
  if (open && !p.tired && p.stam > 0.3 && dGoal > 12) p.want = true;
  const sp = DRIBBLE_SPEED * df.speed * (p.want ? 1.2 : 1);
  return [dx * sp, dy * sp];
}

/** CPU taking a set piece: returns {kind:'short'|'long', target, tx, ty} */
export function aiSetPiece(s, t) {
  const sp = s.setPiece, p = s.players[s.taker];
  if (sp.kind === 'corner') {
    const gx = attackX(s, t);
    return { kind: 'long', tx: gx - s.dir[t] * (6 + Math.random() * 4), ty: MID_Y + (Math.random() - 0.5) * 8 };
  }
  if (sp.kind === 'kickoff') return { kind: 'short', target: t * 5 + (s.taker % 5 === 3 ? 4 : 3) };
  if (sp.kind === 'goalkick' && Math.random() < 0.5) {
    const fw = t * 5 + 3 + (Math.random() < 0.5 ? 1 : 0);
    return { kind: 'long', target: fw };
  }
  const target = bestPassTarget(s, p, { forward: 0.4, maxDist: 30 });
  return { kind: 'short', target: target >= 0 ? target : t * 5 + 1 };
}
