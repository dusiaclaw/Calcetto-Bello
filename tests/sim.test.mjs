// Headless simulation test: node tests/sim.test.mjs
import { createMatch, startMatch, step } from '../js/sim/match.js';
import { pack, unpack } from '../js/sim/state.js';
import { PL, PD } from '../js/sim/constants.js';

function run(cfg, seconds, inputFn) {
  const s = createMatch(cfg); startMatch(s);
  const counts = {}; const phases = {};
  let maxStuck = 0, stuck = 0, lastX = 0;
  for (let k = 0; k < seconds * 60; k++) {
    step(s, inputFn ? inputFn(s, k) : [null, null]);
    for (const e of s.events) counts[e.type] = (counts[e.type] || 0) + 1;
    phases[s.phase] = (phases[s.phase] || 0) + 1;
    for (const p of s.players) if (!Number.isFinite(p.x + p.y)) throw new Error('NaN player at tick ' + k);
    if (!Number.isFinite(s.ball.x + s.ball.y + s.ball.z)) throw new Error('NaN ball at tick ' + k);
    if (Math.abs(s.ball.x - lastX) < 0.001 && s.phase === 'play') stuck++; else stuck = 0;
    maxStuck = Math.max(maxStuck, stuck); lastX = s.ball.x;
    if (s.phase === 'fulltime') break;
  }
  return { s, counts, phases, maxStuck };
}

let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };

// CPU vs CPU full match (2 x 60 s)
for (const diff of ['easy', 'normal', 'hard']) {
  const { s, counts, phases, maxStuck } = run({ halfLength: 60, humans: [false, false], difficulty: diff }, 200);
  console.log(diff, 'score', s.score, 'half', s.half, 'events', JSON.stringify(counts), 'stats', JSON.stringify(s.stats));
  ok(s.phase === 'fulltime', diff + ': reaches full time');
  ok((counts.pass || 0) > 20, diff + ': passes happen');
  ok((counts.kick || 0) + (counts.pass || 0) > 25, diff + ': kicks happen');
  ok(maxStuck < 60 * 8, diff + ': ball never frozen in play > 8 s (max ' + (maxStuck / 60).toFixed(1) + ' s)');
  ok(s.score[0] + s.score[1] < 25, diff + ': score plausible');
}

// set pieces happen over several matches
{
  const tot = {}; let goals = 0, outs = 0;
  // up to 20 matches: stop once goals and set pieces have been seen (they are random, so a fixed count is flaky)
  const seen = () => goals >= 1 && (tot.throwin || 0) + (tot.goalkick || 0) + (tot.corner || 0) >= 1;
  for (let k = 0; k < 20 && !(k >= 6 && seen()); k++) {
    const { s, phases, counts } = run({ halfLength: 90, humans: [false, false] }, 400);
    for (const p in phases) tot[p] = (tot[p] || 0) + 1;
    goals += s.score[0] + s.score[1];
    outs += counts.whistle || 0;
  }
  console.log('phases seen in 6 matches', JSON.stringify(tot), 'goals', goals);
  ok(outs >= 6 * 4, 'whistles incl. set pieces occur (' + outs + ')'); ok((tot.throwin||0) + (tot.goalkick||0) + (tot.corner||0) >= 1, 'set pieces occur'); ok(goals >= 1, 'goals are scored (' + goals + ')');
}

// pack / unpack round trip
{
  const { s } = run({ halfLength: 60, humans: [true, false] }, 20, () => [{ mx: 1, my: 0, pass: false, shoot: false }, null]);
  const a = pack(s); const json = JSON.stringify(a);
  const g = unpack(JSON.parse(json), createMatch({}));
  ok(Math.abs(g.ball.x - s.ball.x) < 0.01 && Math.abs(g.players[7].y - s.players[7].y) < 0.01, 'pack/unpack round trip');
  ok(json.length < 900, 'snapshot size ' + json.length + ' bytes');
}

// human dribbles right and shoots at an empty-ish goal
{
  const s = createMatch({ halfLength: 120, humans: [true, false], difficulty: 'easy' }); startMatch(s);
  let shot = false;
  for (let k = 0; k < 60 * 90 && !shot; k++) {
    const i = s.active[0], p = s.players[i];
    const own = s.ball.owner === i;
    let inp = { mx: 0, my: 0, pass: false, shoot: false };
    if (s.phase === 'kickoff') inp.pass = (k % 20) < 10;
    else if (!own) { const dx = s.ball.x - p.x, dy = s.ball.y - p.y, d = Math.hypot(dx, dy) || 1; inp.mx = dx / d; inp.my = dy / d; }
    else if (p.x < 62) { inp.mx = 1; inp.my = (24 - p.y) / 10; }
    else { inp.shoot = (k % 60) < 40; }
    step(s, [inp, null]);
    if (s.events.some(e => e.type === 'kick')) shot = true;
  }
  ok(shot, 'human can dribble and shoot');
}
// sprint drains energy and is faster; exhaustion makes you tired
{
  const s = createMatch({ halfLength: 120, humans: [true, false] }); startMatch(s);
  for (let k = 0; k < 120; k++) step(s, [{ mx: 0, my: 0, pass: k > 10 && k < 16, shoot: false }, null]); // kick off
  let maxSp = 0, p = null;
  for (let k = 0; k < 60 * 6; k++) {
    if (k === 0) { s.ctl[0].switchLock = 99; p = s.players[s.active[0]]; }
    const pi = s.players.indexOf(p);
    if (s.ball.owner === pi || Math.hypot(s.ball.x - p.x, s.ball.y - p.y) < 3) { s.ball.owner = -1; s.ball.x = 70; s.ball.y = 44; s.ball.vx = s.ball.vy = 0; } // keep the ball away: we test running, not dribbling
    step(s, [{ mx: 0, my: k % 120 < 60 ? 1 : -1, pass: false, shoot: false, sprint: true }, null]);
    s.active[0] = s.players.indexOf(p); s.ctl[0].switchLock = 99;
    if (s.ball.owner !== s.players.indexOf(p)) maxSp = Math.max(maxSp, Math.hypot(p.vx, p.vy)); // dribbling is slower
  }
  ok(maxSp > 7.5, 'sprint speed reached (' + maxSp.toFixed(1) + ')');
  ok(p.stam < 0.6 || p.tired, 'energy drains while sprinting (' + p.stam.toFixed(2) + ', tired ' + p.tired + ')');
  for (let k = 0; k < 60 * 4; k++) step(s, [{ mx: 0, my: 0, pass: false, shoot: false }, null]);
  ok(p.stam > 0.4 || !p.tired, 'energy recovers when resting (' + p.stam.toFixed(2) + ')');
}

// slide tackles win the ball sometimes; pressing sends a teammate
{
  let won = 0, pressed = 0, slides = 0;
  for (let m = 0; m < 30; m++) {
    const s = createMatch({ halfLength: 120, humans: [true, false] }); startMatch(s);
    for (let k = 0; k < 60 * 4; k++) step(s, [null, null]); // CPU kicks off... team 0 kicks off: let it auto-take
    for (let k = 0; k < 60 * 8; k++) {
      const o = s.ball.owner;
      const i = s.active[0], p = s.players[i];
      let inp = { mx: 0, my: 0, pass: true, shoot: false, sprint: true };
      if (o >= 0 && s.players[o].team === 1) {
        const t = s.players[o], dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1;
        inp.mx = dx / d; inp.my = dy / d; inp.shoot = d < 2.6 && k % 30 === 0;
      }
      step(s, [inp, null]);
      if (s.press[0] >= 0) pressed++;
      if (s.players.some(q => q.team === 0 && q.anim === 'slide')) slides++;
      if (s.events.some(e => e.type === 'tackle' && e.power === 1)) won++;
    }
  }
  ok(slides > 0, 'slide tackles happen (' + slides + ' frames)');
  ok(won > 0, 'tackles win the ball (' + won + ')');
  ok(pressed > 0, 'pressing teammate assigned (' + pressed + ' frames)');
}
console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
