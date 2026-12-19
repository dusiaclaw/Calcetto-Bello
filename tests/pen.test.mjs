// Penalty shootout rules: CPU vs CPU shootouts, outcome rates, deciding rules, human controls.
import { createShootout, stepShootout, SPOT } from '../js/pen/shootout.js';
import { DT } from '../js/sim/constants.js';
let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };

function run(P, inputs = () => [null, null], max = 60 * 600) {
  for (let i = 0; i < max && P.phase !== 'over'; i++) stepShootout(P, inputs(P), DT);
  return P;
}

for (const kicks of [3, 5, 10]) {
  const outs = {};
  let sudden = 0, n = 0;
  for (let g = 0; g < 40; g++) {
    const P = createShootout({ kicks, humans: [false, false], difficulty: 'normal' });
    const seen = new Set();
    for (let i = 0; i < 60 * 900 && P.phase !== 'over'; i++) {
      stepShootout(P, [null, null], DT);
      if (P.phase === 'result' && !seen.has(P.turn)) { seen.add(P.turn); outs[P.outcome] = (outs[P.outcome] || 0) + 1; n++; }
    }
    ok(P.phase === 'over' && P.winner >= 0, `kicks ${kicks} game ${g} finished (${P.score})`) || 0;
    if (P.sudden) sudden++;
    const [a, b] = P.score, ta = P.log[0].length, tb = P.log[1].length;
    if (!P.sudden) ok(Math.abs(ta - tb) <= 1 && ta <= kicks && tb <= kicks, 'regulation kick counts valid');
    else ok(ta === tb && a !== b, 'sudden death ends after a full pair');
    ok(P.score[P.winner] > P.score[1 - P.winner], 'winner has more goals');
  }
  console.log('kicks', kicks, 'outcomes', JSON.stringify(outs), 'goal rate', ((outs.goal || 0) / n).toFixed(2), 'sudden', sudden + '/40');
}

// human striker: aim to the top-right corner, medium power, keeper CPU easy
{
  let goals = 0, total = 0;
  for (let g = 0; g < 30; g++) {
    const P = createShootout({ kicks: 3, humans: [true, false], difficulty: 'easy' });
    let held = 0;
    while (P.shooter === 0 && P.phase !== 'result' && P.t < 30) {
      let inp = { ax: 0, ay: 0, btn: false };
      if (P.phase === 'aim') {
        inp.ax = P.aim.x < 2.3 ? 1 : 0; inp.ay = P.aim.y < 1.5 ? 1 : 0;
        if (P.aim.x >= 2.3 && P.aim.y >= 1.5) { held++; inp.btn = held < 0.65 / DT; }
      }
      stepShootout(P, [inp, null], DT);
    }
    total++; if (P.outcome === 'goal') goals++;
  }
  console.log('human aimed corner shots scored', goals, '/', total);
  ok(goals >= 15, 'aimed corner shots mostly score');
}

// human keeper that never moves vs a CPU striker; and one that always dives the right way at kick time
{
  let still = 0, guess = 0, n = 30;
  for (let g = 0; g < n; g++) {
    for (const mode of ['still', 'guess']) {
      const P = createShootout({ kicks: 3, humans: [false, true], difficulty: 'normal' });
      while (P.phase !== 'result') {
        let k = { ax: 0, ay: 0, btn: false };
        if (mode === 'guess' && P.phase === 'flight' && P._shot) {
          const dx = P._shot.tx; k = { ax: Math.abs(dx) < 0.7 ? 0 : Math.sign(dx), ay: P._shot.ty > 1.5 ? 1 : P._shot.ty < 0.6 ? -1 : 0, btn: true };
        }
        stepShootout(P, [null, k], DT);
      }
      if (P.outcome === 'save') mode === 'still' ? still++ : guess++;
    }
  }
  console.log('saves: standing still', still, '/', n, ' perfect guess', guess, '/', n);
  ok(guess > still + 8, 'guessing right saves far more than standing still');
}

// shot clock: striker who never shoots still shoots
{
  const P = createShootout({ kicks: 3, humans: [true, true] });
  for (let i = 0; i < 60 * 12 && P.phase !== 'result'; i++) stepShootout(P, [null, null], DT);
  ok(P.phase === 'result', 'shot clock forces a shot');
  ok(Math.abs(P.ball.d) < SPOT, 'ball moved');
  // JSON round trip (network)
  const Q = JSON.parse(JSON.stringify(P));
  ok(Q.phase === P.phase && Q.score.join() === P.score.join(), 'state survives JSON');
}

// decide: 3 kicks, A scores all, B misses first two -> over after B's 2nd kick
console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
