// Online penalty shootout between two pages (serverless manual connection). Needs a static server on 8130.
const { chromium } = require('playwright');
const URL = 'http://127.0.0.1:8130/';
(async () => {
  const b = await chromium.launch();
  let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
  const page = async () => {
    const c = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
    const p = await c.newPage(); p.errs = [];
    p.on('pageerror', e => p.errs.push(e.message));
    await p.goto(URL); await p.waitForTimeout(1200); return p;
  };
  const H = await page(), G = await page();
  await H.evaluate(() => calcetto.hostSettings({ mode: 'pen', kicks: 3 }));
  const offer = await H.evaluate(() => calcetto.hostManual());
  const answer = await G.evaluate(t => calcetto.joinManual(t), offer);
  await H.evaluate(t => calcetto.acceptAnswer(t), answer);
  await H.waitForTimeout(2500);
  ok(await H.evaluate(() => calcetto.game) === 'pen' && await G.evaluate(() => calcetto.game) === 'pen', 'both in penalty mode');
  ok(await G.evaluate(() => calcetto.view.me) === 1, 'guest is team 1');
  // kick 1: host shoots (keyboard), guest keeper dives with keyboard
  await H.waitForFunction(() => calcetto.state.phase === 'aim', null, { timeout: 5000 });
  await H.keyboard.down('ArrowRight'); await H.waitForTimeout(400); await H.keyboard.up('ArrowRight');
  await H.keyboard.down('z'); await H.waitForTimeout(500); await H.keyboard.up('z');
  await G.waitForFunction(() => calcetto.state.phase === 'flight' || calcetto.state.phase === 'result', null, { timeout: 5000 });
  await G.keyboard.down('ArrowLeft'); await G.keyboard.down('z'); await G.waitForTimeout(200); await G.keyboard.up('z'); await G.keyboard.up('ArrowLeft');
  await H.waitForFunction(() => calcetto.state.phase === 'result', null, { timeout: 5000 });
  const k1 = await H.evaluate(() => [calcetto.state.outcome, calcetto.state.kp.pose, calcetto.state.kp.dir]);
  console.log('kick 1', k1);
  ok(k1[1] === 'dive' || k1[1] === 'celebrate' || k1[1] === 'sad', 'guest keeper input reached the host');
  await G.waitForTimeout(300);
  ok(await G.evaluate(() => calcetto.state.log[0].length) === 1, 'guest sees the result');
  // kick 2: guest shoots
  await H.waitForFunction(() => calcetto.state.shooter === 1 && calcetto.state.phase === 'aim', null, { timeout: 8000 });
  await G.keyboard.down('ArrowLeft'); await G.keyboard.down('ArrowUp'); await G.waitForTimeout(400); await G.keyboard.up('ArrowLeft'); await G.keyboard.up('ArrowUp');
  await G.keyboard.down('z'); await G.waitForTimeout(550); await G.keyboard.up('z');
  await H.waitForFunction(() => calcetto.state.log[1].length === 1, null, { timeout: 8000 });
  const aim = await H.evaluate(() => calcetto.state._shot && calcetto.state._shot.tx);
  console.log('guest shot x', aim);
  ok(aim < 0, 'guest aim left reached the host (world x < 0)');
  // finish with CPUs
  await H.evaluate(() => { calcetto.state.humans = [false, false]; });
  await H.waitForFunction(() => calcetto.state.phase === 'over', null, { timeout: 240000 });
  await H.waitForTimeout(3500);
  const hs = await H.evaluate(() => calcetto.state.score), gs = await G.evaluate(() => calcetto.state.score);
  ok(hs.join() === gs.join(), 'same final score on both ' + hs);
  ok(await G.locator('text=/rematch/i').count() > 0, 'guest result screen shown');
  ok(!H.errs.length && !G.errs.length, 'no page errors ' + JSON.stringify([H.errs, G.errs]));
  await b.close();
  console.log(fail ? fail + ' FAILED' : 'all passed');
  process.exit(fail ? 1 : 0);
})();
