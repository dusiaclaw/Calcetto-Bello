// Match state creation and network packing.
import { FORMATION, PL } from './constants.js';

export const PHASES = ['kickoff', 'play', 'throwin', 'corner', 'goalkick', 'goal', 'halftime', 'fulltime'];
export const ANIMS = ['stand', 'run', 'kick', 'throw', 'up', 'dive', 'down', 'slide', 'poke'];
const EVENT_TYPES = ['kick', 'pass', 'bounce', 'post', 'goal', 'whistle', 'save', 'tackle', 'net'];
const WHISTLES = ['start', 'half', 'end', 'out'];

/**
 * cfg: { halfLength (s), kits: [a, b], humans: [bool, bool], difficulty: 'easy'|'normal'|'hard' }
 */
export function createMatch(cfg = {}) {
  const players = [];
  for (let team = 0; team < 2; team++) {
    FORMATION.forEach((f, k) => {
      players.push({
        team, role: f.role, num: f.num, slot: k,
        x: team === 0 ? f.x : PL - f.x, y: f.y, vx: 0, vy: 0,
        face: team === 0 ? 1 : -1, anim: 'stand', animTime: 0,
        hx: team === 0 ? 1 : -1, hy: 0,             // heading unit vector
        stun: 0, cool: 0, stam: 1, sprint: false, tired: false, want: false, tackle: 0, tackleKind: '', lock: 0, hold: 0,
      });
    });
  }
  return {
    tick: 0, phase: 'kickoff', phaseTime: 0, half: 1, clock: 0,
    halfLength: cfg.halfLength || 180,
    score: [0, 0], dir: [1, -1], kits: cfg.kits || [0, 1],
    ball: { x: PL / 2, y: 24, z: 0, vx: 0, vy: 0, vz: 0, owner: -1 },
    players,
    active: [3, 8], aim: [-1, -1], charge: [0, 0], press: [-1, -1],
    setPiece: null, lastGoal: null,
    stats: { shots: [0, 0], poss: [0, 0], corners: [0, 0], passes: [0, 0] },
    events: [],
    // host-only fields (not sent over the network)
    humans: cfg.humans || [true, false],
    difficulty: cfg.difficulty || 'normal',
    lastTouch: 0, kickoffTeam: 0,
    ctl: [newCtl(), newCtl()],
    ai: [{ chaser: -1, think: 0 }, { chaser: -1, think: 0 }],
  };
}

export function newCtl() {
  return { pass: false, shoot: false, passT: 0, chargeT: 0, charging: false, switchLock: 0, idle: 0 };
}

const r2 = v => Math.round(v * 100);
const r1 = v => Math.round(v * 10);

/** Pack the parts of the state the guest needs into a compact array. */
export function pack(s) {
  const b = s.ball;
  const p = [];
  for (const q of s.players) p.push(r2(q.x), r2(q.y), r1(q.vx), r1(q.vy), q.face, ANIMS.indexOf(q.anim), r2(q.animTime), r2(q.stam), (q.sprint ? 1 : 0) + (q.tired ? 2 : 0));
  const ev = s.events.map(e => [EVENT_TYPES.indexOf(e.type),
    e.type === 'whistle' ? WHISTLES.indexOf(e.kind) : e.type === 'goal' ? e.team : Math.round((e.power || 0) * 100)]);
  const sp = s.setPiece ? [s.setPiece.team, PHASES.indexOf(s.setPiece.kind), r1(s.setPiece.x), r1(s.setPiece.y)] : 0;
  const lg = s.lastGoal ? [s.lastGoal.team, s.lastGoal.scorer, s.lastGoal.half, Math.round(s.lastGoal.clock)] : 0;
  const st = s.stats;
  return [s.tick, PHASES.indexOf(s.phase), r2(s.phaseTime), s.half, r1(s.clock), s.halfLength,
    s.score, s.dir, s.kits,
    [r2(b.x), r2(b.y), r2(b.z), r1(b.vx), r1(b.vy), r1(b.vz), b.owner],
    p, s.active, s.aim, [r2(s.charge[0]), r2(s.charge[1])], sp, lg,
    [st.shots, st.poss, st.corners, st.passes], ev, s.press];
}

/** Unpack into an existing state object created by createMatch (keeps static player fields). */
export function unpack(a, s) {
  s.tick = a[0]; s.phase = PHASES[a[1]]; s.phaseTime = a[2] / 100; s.half = a[3]; s.clock = a[4] / 10; s.halfLength = a[5];
  s.score = a[6]; s.dir = a[7]; s.kits = a[8];
  const b = a[9];
  Object.assign(s.ball, { x: b[0] / 100, y: b[1] / 100, z: b[2] / 100, vx: b[3] / 10, vy: b[4] / 10, vz: b[5] / 10, owner: b[6] });
  const p = a[10];
  s.players.forEach((q, i) => {
    const o = i * 9;
    q.x = p[o] / 100; q.y = p[o + 1] / 100; q.vx = p[o + 2] / 10; q.vy = p[o + 3] / 10;
    q.face = p[o + 4]; q.anim = ANIMS[p[o + 5]] || 'stand'; q.animTime = p[o + 6] / 100;
    q.stam = p[o + 7] / 100; q.sprint = !!(p[o + 8] & 1); q.tired = !!(p[o + 8] & 2);
  });
  s.active = a[11]; s.aim = a[12]; s.charge = [a[13][0] / 100, a[13][1] / 100];
  s.setPiece = a[14] ? { team: a[14][0], kind: PHASES[a[14][1]], x: a[14][2] / 10, y: a[14][3] / 10 } : null;
  s.lastGoal = a[15] ? { team: a[15][0], scorer: a[15][1], half: a[15][2], clock: a[15][3] } : null;
  s.stats = { shots: a[16][0], poss: a[16][1], corners: a[16][2], passes: a[16][3] };
  s.press = a[18] || [-1, -1];
  s.events = a[17].map(([t, v]) => {
    const type = EVENT_TYPES[t];
    if (type === 'whistle') return { type, kind: WHISTLES[v] };
    if (type === 'goal') return { type, team: v };
    return { type, power: v / 100 };
  });
  return s;
}

/** Deep-ish copy of the renderable state (for interpolation buffers). */
export function cloneView(s) {
  return {
    ...s,
    ball: { ...s.ball },
    players: s.players.map(p => ({ ...p })),
    score: [...s.score], active: [...s.active], aim: [...s.aim], charge: [...s.charge], press: [...(s.press || [-1, -1])],
    events: s.events,
  };
}
