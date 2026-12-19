// Browser end-to-end test: practice mode + two pages connected over the serverless (QR text) WebRTC path.
// Usage: python3 -m http.server 8130 &  then  node tests/e2e.cjs [http://localhost:8130/]
const { chromium } = require('playwright');
const URL = process.argv[2] || 'http://localhost:8130/';
(async () => {
  const b = await chromium.launch();
  let fail = 0;
  const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
  const mk = async () => {
    const c = await b.newContext({ viewport: { width: 844, height: 390 } });
    const p = await c.newPage(); p.errs = [];
    p.on('pageerror', e => p.errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); });
    await p.goto(URL); await p.waitForTimeout(1200); return p;
  };
  const P = await mk();
  await P.evaluate(() => calcetto.practice({ difficulty: 'easy', halfLength: 60, kit: 0 }));
  await P.waitForTimeout(1500);
  ok(await P.evaluate(() => calcetto.mode === 'practice' && calcetto.state.tick > 30), 'practice match runs');

  const H = await mk(), G = await mk();
  const offer = await H.evaluate(() => calcetto.hostManual());
  const answer = await G.evaluate(t => calcetto.joinManual(t), offer);
  await H.evaluate(t => calcetto.acceptAnswer(t), answer);
  await H.waitForTimeout(2500);
  ok(await H.evaluate(() => calcetto.mode) === 'host' && await G.evaluate(() => calcetto.mode) === 'guest', 'host and guest connected');
  await G.keyboard.down('ArrowRight'); await G.keyboard.press('x');
  await H.waitForTimeout(2500);
  const ht = await H.evaluate(() => calcetto.state.tick), gt = await G.evaluate(() => calcetto.state.tick);
  ok(Math.abs(ht - gt) < 30, 'guest follows host snapshots (ticks ' + ht + ' / ' + gt + ')');
  ok(await G.evaluate(() => calcetto.view.flip === true && calcetto.view.myTeam === 1), 'guest sees the flipped view');
  for (const p of [P, H, G]) ok(p.errs.length === 0, 'no page errors ' + JSON.stringify(p.errs));
  await b.close();
  console.log(fail ? fail + ' FAILED' : 'all passed');
  process.exit(fail ? 1 : 0);
})();
