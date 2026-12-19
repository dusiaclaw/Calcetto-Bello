// Calcetto Bello: app glue. Modes: attract (menu background), practice, host, guest.
import { createMatch, startMatch, step } from './sim/match.js';
import { pack, unpack, cloneView } from './sim/state.js';
import { DT } from './sim/constants.js';
import { createRenderer } from './render/renderer.js';
import { contrastingKit } from './render/kits.js';
import { createControls } from './input/controls.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';
import { hostRoom, joinRoom } from './net/peer.js';
import { createOffer, answerOffer } from './net/manual.js';
import { createShootout, stepShootout, shootoutResult } from './pen/shootout.js';
import { createPenRenderer } from './pen/render.js';

export const VERSION = '1.5.0';

const gameEl = document.getElementById('game');
const renderer = createRenderer(gameEl);
const matchCanvases = [...gameEl.querySelectorAll('canvas')];
const penRenderer = createPenRenderer(gameEl);
penRenderer.show(false);
let game = 'match';            // match | pen (what is being played now)
let penSnaps = [];             // guest: [{at, P}]
const controls = createControls(gameEl);
controls.show(false);
const audio = createAudio();

let mode = 'attract';          // attract | practice | host | guest
let S = null;                  // authoritative state (attract/practice/host) or latest guest state
let view = { flip: false, myTeam: 0, ping: null, names: ['CPU', 'CPU'], showAim: true };
let paused = false;
let acc = 0, last = performance.now();
let link = null, room = null, offer = null;
let settings = { halfLength: 180, kit: 0, mode: 'match', kicks: 5 };
let practiceCfg = null;
let resultShown = false;
let rematch = { me: false, them: false };
let pendingEvents = [];
let sendTick = 0;
let remoteInput = { mx: 0, my: 0, pass: false, shoot: false };
let lastRemote = 0;
// guest interpolation
let snaps = [];               // [{at, state}]
let guestBase = null;
let lastSentInput = '', lastSentAt = 0;
let pingSent = 0, pingTimer = 0;

const ui = createUI(document.getElementById('ui'), {
  onHost(st) { settings = { ...settings, ...st }; startHosting(); },
  onHostCodeMode() { if (!room) startHosting(); },
  onSettings(st) { settings = { ...settings, ...st }; },
  async onHostQrMode() {
    try {
      if (offer) offer.close();
      offer = await createOffer({ onLink: l => beginOnline(l, 'host'), onError: e => ui.toast(e) });
      ui.showOfferQR(offer.text);
    } catch (e) { ui.toast('Could not create a QR code: ' + (e.message || e)); }
  },
  onScanReply(text) { if (offer) offer.accept(text); ui.setStatus('Connecting…'); },
  onJoinOpen() { stopNet(); },
  onJoin(code) {
    stopNet();
    ui.setStatus('Connecting to ' + code + '…');
    room = joinRoom(code, { onLink: l => beginOnline(l, 'guest'), onError: e => { ui.setStatus(e); ui.toast(e); } });
  },
  async onJoinQr(text) {
    try {
      stopNet();
      offer = await answerOffer(text, { onLink: l => beginOnline(l, 'guest'), onError: e => ui.toast(e) });
      ui.showAnswerQR(offer.text);
    } catch (e) { ui.toast(e.message || String(e)); }
  },
  onPractice(cfg) { startPractice(cfg); },
  onCancel() { stopNet(); },
  onMenu() { toMenu(); },
  onRematch() { doRematch(); },
  onPause() { setPaused(true, true); },
  onResume() { setPaused(false, true); },
  onQuitMatch() { if (link) link.close(); toMenu(); },
  onMute(m) { audio.mute(m); },
  onSettingsChange(app) { applyAppSettings(app); },
  onRotate(portrait) { if (portrait && mode === 'practice') setPaused(true, true); },
});

function applyAppSettings(app) {
  if (!app) return;
  renderer.setOptions?.({ style: app.style, radar: app.radar, camera: app.camera });
  penRenderer.setOptions?.({ style: app.style });
  controls.setLayout?.({ size: app.controlSize, leftHanded: app.leftHanded, vibration: app.vibration });
  if (typeof app.sound === 'boolean') audio.mute(!app.sound);
}
applyAppSettings(ui.getAppSettings?.());

// unlock audio on first interaction
const unlock = () => audio.unlock();
addEventListener('pointerdown', unlock, { capture: true });
addEventListener('keydown', unlock, { capture: true });
addEventListener('resize', () => renderer.resize());
addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 200));
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'practice') setPaused(true, true); });
addEventListener('keydown', e => { if (e.key === 'Escape' || e.key === 'p') { if (mode !== 'attract' && !resultShown) setPaused(!paused, true); } });

// ------------------------------------------------------------- modes

function setGame(g) {
  game = g;
  const pen = g === 'pen';
  for (const c of matchCanvases) c.style.visibility = pen ? 'hidden' : '';
  penRenderer.show(pen);
  controls.setButtons?.(pen ? { pass: false, sprint: false, shoot: true } : { pass: true, sprint: true, shoot: true });
  if (!pen) controls.setLabels({ sprint: 'SPRINT' });
}

function startAttract() {
  mode = 'attract';
  setGame('match');
  S = createMatch({ halfLength: 600, humans: [false, false], difficulty: 'hard', kits: [Math.floor(Math.random() * 8), 1] });
  S.kits[1] = contrastingKit(S.kits[0], (S.kits[0] + 1 + Math.floor(Math.random() * 7)) % 8);
  startMatch(S);
  view = { flip: false, myTeam: 0, ping: null, names: ['CPU', 'CPU'], showAim: false, attract: true };
  controls.show(false);
  ui.showPauseButton(false);
  audio.setCrowd(0.15);
}

function toMenu() {
  stopNet();
  paused = false; resultShown = false;
  startAttract();
  ui.show('menu');
}

function startPractice(cfg) {
  practiceCfg = cfg;
  stopNet();
  mode = 'practice';
  const kit = cfg.kit ?? 0;
  if (cfg.mode === 'pen') {
    S = createShootout({ kicks: cfg.kicks || 5, humans: [true, false], difficulty: cfg.difficulty || 'normal', kits: [kit, contrastingKit(kit, kit === 1 ? 0 : 1)] });
    view = { me: 0, myTeam: 0, names: ['YOU', 'CPU'], online: false };
    setGame('pen');
    return enterPlay();
  }
  setGame('match');
  S = createMatch({ halfLength: cfg.halfLength || 180, humans: [true, false], difficulty: cfg.difficulty || 'normal', kits: [kit, contrastingKit(kit, kit === 1 ? 0 : 1)] });
  startMatch(S);
  view = { flip: false, myTeam: 0, ping: null, names: ['YOU', 'CPU'], showAim: true };
  enterPlay();
}

function enterPlay() {
  paused = false; resultShown = false; rematch = { me: false, them: false };
  acc = 0;
  ui.hideAll();
  ui.showPauseButton(true);
  controls.show(true);
  audio.setCrowd(0.35);
}

function startHosting() {
  stopNet();
  ui.show('host', { status: 'Getting a room code…' });
  room = hostRoom({
    onCode: code => ui.show('host', { code, status: 'Waiting for player 2…' }),
    onLink: l => beginOnline(l, 'host'),
    onError: e => ui.show('host', { status: e }),
  });
}

function stopNet() {
  if (room) { room.destroy(); room = null; }
  if (offer && !link) { offer.close(); }
  offer = null;
  if (link) { const l = link; link = null; l.onclose = null; l.close(); }
}

function beginOnline(l, role) {
  if (link) { l.close(); return; }
  link = l;
  if (room && room.stopListening) room.stopListening();
  link.onmessage = onMessage;
  link.onclose = () => { if (link === l) { link = null; ui.toast('Connection lost'); setTimeout(toMenu, 300); } };
  pingTimer = 0;
  if (role === 'host') {
    mode = 'host';
    const kit = settings.kit ?? 0;
    const pen = settings.mode === 'pen';
    const cfg = { game: pen ? 'pen' : 'match', kicks: settings.kicks || 5, halfLength: settings.halfLength || 180, kits: [kit, contrastingKit(kit, kit === 1 ? 0 : 1)] };
    if (pen) {
      S = createShootout({ ...cfg, humans: [true, true] });
      view = { me: 0, myTeam: 0, ping: null, names: ['YOU', 'RIVAL'], online: true };
    } else {
      S = createMatch({ ...cfg, humans: [true, true] });
      startMatch(S);
      view = { flip: false, myTeam: 0, ping: null, names: ['YOU', 'THEM'], showAim: true };
    }
    setGame(cfg.game);
    link.send({ t: 'cfg', v: 1, cfg });
    remoteInput = { mx: 0, my: 0, pass: false, shoot: false };
    enterPlay();
  } else {
    mode = 'guest';
    ui.setStatus('Connected! Waiting for the host…');
    link.send({ t: 'hello', v: 1 });
  }
}

function onMessage(m) {
  if (!m || !m.t) return;
  switch (m.t) {
    case 'cfg':
      if (mode !== 'guest') return;
      if (m.cfg.game === 'pen') {
        guestBase = null; penSnaps = [];
        S = createShootout({ ...m.cfg, humans: [true, true] });
        view = { me: 1, myTeam: 1, ping: null, names: ['RIVAL', 'YOU'], online: true };
        setGame('pen');
        enterPlay();
        break;
      }
      setGame('match');
      guestBase = createMatch({ ...m.cfg, humans: [true, true] });
      S = cloneView(guestBase);
      snaps = [];
      view = { flip: true, myTeam: 1, ping: null, names: ['THEM', 'YOU'], showAim: true };
      enterPlay();
      break;
    case 'p': {
      if (mode !== 'guest' || game !== 'pen') return;
      penSnaps.push({ at: performance.now(), P: m.s });
      if (penSnaps.length > 12) penSnaps.shift();
      audio.play(m.s.events || []);
      if (paused && !m.p) setPaused(false, false);
      if (!paused && m.p) setPaused(true, false);
      break;
    }
    case 's': {
      if (mode !== 'guest' || !guestBase) return;
      const st = unpack(m.s, guestBase);
      const copy = cloneView(st);
      copy.events = st.events;
      snaps.push({ at: performance.now(), state: copy });
      if (snaps.length > 12) snaps.shift();
      audio.play(st.events);
      if (paused && !m.p) setPaused(false, false);
      if (!paused && m.p) setPaused(true, false);
      break;
    }
    case 'in':
      if (mode === 'host') { const i = m.i; remoteInput = { mx: i[0], my: i[1], pass: !!i[2], shoot: !!i[3], sprint: !!i[4] }; lastRemote = performance.now(); }
      break;
    case 'ping': link && link.send({ t: 'pong', k: m.k }); break;
    case 'pong': if (m.k === pingSent) view.ping = Math.round(performance.now() - pingSent); break;
    case 'pause': setPaused(!!m.on, false); break;
    case 'rematch':
      rematch.them = true;
      if (resultShown) ui.show('result', { ...resultData(), waiting: rematch.me ? 'Starting…' : 'Rival wants a rematch!' });
      maybeRematch();
      break;
    case 'bye': if (link) { const l = link; link = null; l.onclose = null; ui.toast('Your rival left the match'); setTimeout(toMenu, 300); } break;
    case 'busy': ui.toast('That room is already playing.'); break;
  }
}

function setPaused(on, local) {
  if (mode === 'attract') return;
  paused = on;
  if (on) { ui.show('pause'); controls.show(false); }
  else { ui.hideAll(); ui.showPauseButton(true); controls.show(true); }
  if (local && link) link.send({ t: 'pause', on });
}

function doRematch() {
  if (mode === 'practice') return startPractice(practiceCfg);
  if (!link) return toMenu();
  rematch.me = true;
  link.send({ t: 'rematch' });
  ui.show('result', { ...resultData(), waiting: rematch.them ? 'Starting…' : 'Waiting for rival…' });
  maybeRematch();
}

function maybeRematch() {
  if (!(rematch.me && rematch.them)) return;
  if (mode === 'host') beginOnlineRestart();
}

function beginOnlineRestart() {
  const l = link; link = null;
  const cur = mode;
  mode = 'attract';
  beginOnline(l, cur === 'host' ? 'host' : 'guest');
}

function resultData() {
  if (game === 'pen') return shootoutResult(S, view.me, mode === 'practice' ? ['YOU', 'CPU'] : ['YOU', 'RIVAL']);
  const st = S.stats, me = view.myTeam;
  const order = me === 0 ? [0, 1] : [1, 0];
  const pick = a => order.map(i => a[i]);
  return {
    score: pick(S.score), kits: pick(S.kits),
    stats: { shots: pick(st.shots), poss: pick(st.poss), corners: pick(st.corners) },
    names: mode === 'practice' ? ['YOU', 'CPU'] : ['YOU', 'RIVAL'],
  };
}

// ------------------------------------------------------------- input

function localInput() {
  const c = controls.read();
  const f = view.flip ? -1 : 1;
  return { mx: c.mx * f, my: c.my * f, pass: c.pass, shoot: c.shoot, sprint: !!c.sprint };
}

// penalty input in world space for the local player (keeper view is mirrored)
function penInput(P) {
  const c = controls.read();
  const keeper = P.shooter !== view.me;
  return { ax: keeper ? -c.mx : c.mx, ay: -c.my, btn: !!c.shoot };
}

function updatePenLabels(P) {
  const striker = P.shooter === view.me;
  controls.setLabels({ shoot: striker ? 'SHOOT' : 'DIVE' });
  controls.setCharge(striker ? (P.charging ? P.power : 0) : (P.kp && P.kp.charging ? P.kp.charge : 0));
}

function updateLabels(s) {
  if (game === 'pen') return updatePenLabels(s);
  const me = view.myTeam, o = s.ball.owner;
  if (s.setPiece && s.setPiece.team === me && s.phase !== 'play') controls.setLabels({ pass: 'SHORT', shoot: 'LONG' });
  else if (o >= 0 && s.players[o].team === me) controls.setLabels({ pass: 'PASS', shoot: 'SHOOT' });
  else controls.setLabels({ pass: 'PRESS', shoot: 'TACKLE' });
  controls.setCharge(s.charge[me] || 0);
  const ap = s.players[s.active[me]];
  if (controls.setEnergy && ap) controls.setEnergy(ap.tired ? 0 : (ap.stam ?? 1));
}

// ------------------------------------------------------------- loop

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  if (game === 'pen') { if (mode === 'guest') penGuestFrame(now, dt); else if (S) penLocalFrame(now, dt); }
  else if (mode === 'guest') guestFrame(now, dt);
  else if (S) localFrame(now, dt);

  requestAnimationFrame(frame);
}

function localFrame(now, dt) {
  if (!paused) {
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 6) {
      acc -= DT; steps++;
      const mine = mode === 'attract' ? null : localInput();
      const inputs = mode === 'host' ? [mine, remoteInput] : [mine, null];
      if (mode === 'host' && now - lastRemote > 1500) inputs[1] = { mx: 0, my: 0, pass: false, shoot: false };
      step(S, inputs, DT);
      if (mode !== 'attract') audio.play(S.events);
      if (mode === 'host') {
        pendingEvents.push(...S.events);
        if (++sendTick % 2 === 0 && link) {
          const ev = S.events; S.events = pendingEvents;
          link.send({ t: 's', s: pack(S), p: paused ? 1 : 0 });
          S.events = ev; pendingEvents = [];
        }
      }
    }
    if (mode === 'attract' && S.phase === 'fulltime' && S.phaseTime > 3) startAttract();
  } else if (mode === 'host' && link && (++sendTick % 15 === 0)) {
    link.send({ t: 's', s: pack(S), p: 1 });
  }
  if (mode === 'host') pingLoop(now, dt);
  if (mode !== 'attract') { updateLabels(S); crowd(S); checkFullTime(S); }
  renderer.render(S, view, dt);
}

function guestFrame(now, dt) {
  if (!guestBase) { if (S) renderer.render(S, view, dt); return; }
  // send input
  const inp = paused ? { mx: 0, my: 0, pass: false, shoot: false, sprint: false } : localInput();
  const key = [inp.mx.toFixed(2), inp.my.toFixed(2), inp.pass ? 1 : 0, inp.shoot ? 1 : 0, inp.sprint ? 1 : 0].join();
  if (link && (key !== lastSentInput || now - lastSentAt > 100)) {
    link.send({ t: 'in', i: [+inp.mx.toFixed(2), +inp.my.toFixed(2), inp.pass ? 1 : 0, inp.shoot ? 1 : 0, inp.sprint ? 1 : 0] });
    lastSentInput = key; lastSentAt = now;
  }
  pingLoop(now, dt);
  if (snaps.length) {
    S = interpolate(now - 70);
    updateLabels(S); crowd(S); checkFullTime(S);
  }
  if (S) renderer.render(S, view, dt);
}

function penLocalFrame(now, dt) {
  if (!paused) {
    acc += dt;
    let steps = 0;
    while (acc >= DT && steps < 6) {
      acc -= DT; steps++;
      const mine = penInput(S);
      let other = null;
      if (mode === 'host') other = now - lastRemote > 1500 ? { ax: 0, ay: 0, btn: false } : { ax: remoteInput.mx, ay: remoteInput.my, btn: remoteInput.shoot };
      stepShootout(S, view.me === 0 ? [mine, other] : [other, mine], DT);
      audio.play(S.events);
      if (mode === 'host') {
        pendingEvents.push(...S.events);
        if (++sendTick % 2 === 0 && link) {
          const ev = S.events; S.events = pendingEvents;
          link.send({ t: 'p', s: S, p: paused ? 1 : 0 });
          S.events = ev; pendingEvents = [];
        }
      }
    }
  } else if (mode === 'host' && link && (++sendTick % 15 === 0)) {
    link.send({ t: 'p', s: S, p: 1 });
  }
  if (mode === 'host') pingLoop(now, dt);
  updatePenLabels(S); penCrowd(S); checkPenOver(S);
  penRenderer.render(S, view, dt);
}

function penGuestFrame(now, dt) {
  const inp = paused || !S ? { ax: 0, ay: 0, btn: false } : penInput(S);
  const key = [inp.ax.toFixed(2), inp.ay.toFixed(2), inp.btn ? 1 : 0].join();
  if (link && (key !== lastSentInput || now - lastSentAt > 100)) {
    link.send({ t: 'in', i: [+inp.ax.toFixed(2), +inp.ay.toFixed(2), 0, inp.btn ? 1 : 0, 0] });
    lastSentInput = key; lastSentAt = now;
  }
  pingLoop(now, dt);
  if (penSnaps.length) S = penInterpolate(now - 60);
  if (S) { updatePenLabels(S); penCrowd(S); checkPenOver(S); penRenderer.render(S, view, dt); }
}

function penInterpolate(t) {
  let a = penSnaps[0], b = null;
  for (const sn of penSnaps) { if (sn.at <= t) a = sn; else { b = sn; break; } }
  if (!b || b === a || a.P.turn !== b.P.turn || a.P.phase !== b.P.phase) return a.P;
  const k = Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
  const A = a.P, B = b.P, l = (x, y) => x + (y - x) * k;
  return {
    ...B,
    ball: { ...B.ball, x: l(A.ball.x, B.ball.x), y: l(A.ball.y, B.ball.y), d: l(A.ball.d, B.ball.d) },
    kp: { ...B.kp, x: l(A.kp.x, B.kp.x), dt: B.kp.pose === A.kp.pose ? l(A.kp.dt, B.kp.dt) : B.kp.dt },
    st: { ...B.st, x: l(A.st.x, B.st.x), d: l(A.st.d, B.st.d) },
    aim: { x: l(A.aim.x, B.aim.x), y: l(A.aim.y, B.aim.y) },
    t: l(A.t, B.t),
  };
}

function penCrowd(P) {
  audio.setCrowd(P.phase === 'result' && P.outcome === 'goal' ? 0.9 : P.phase === 'flight' || P.phase === 'runup' ? 0.6 : 0.35);
}

function checkPenOver(P) {
  if (P.phase === 'over' && P.t > 2.5 && !resultShown) {
    resultShown = true;
    controls.show(false);
    ui.showPauseButton(false);
    ui.show('result', resultData());
  }
}

function interpolate(t) {
  let a = snaps[0], b = null;
  for (let i = 0; i < snaps.length; i++) {
    if (snaps[i].at <= t) a = snaps[i];
    else { b = snaps[i]; break; }
  }
  if (!b || b === a) return { ...a.state, events: [] };
  const k = Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
  const A = a.state, B = b.state;
  const out = { ...B, events: [] };
  const lerp = (x, y) => x + (y - x) * k;
  out.players = B.players.map((p, i) => {
    const q = A.players[i];
    if (Math.hypot(p.x - q.x, p.y - q.y) > 5) return p; // teleport (set piece): no smear
    return { ...p, x: lerp(q.x, p.x), y: lerp(q.y, p.y) };
  });
  const jump = Math.hypot(B.ball.x - A.ball.x, B.ball.y - A.ball.y) > 6;
  out.ball = jump ? B.ball : { ...B.ball, x: lerp(A.ball.x, B.ball.x), y: lerp(A.ball.y, B.ball.y), z: lerp(A.ball.z, B.ball.z) };
  return out;
}

function pingLoop(now, dt) {
  pingTimer -= dt;
  if (link && pingTimer <= 0) { pingTimer = 1; pingSent = now; link.send({ t: 'ping', k: now }); }
}

function crowd(s) {
  const b = s.ball, gx = b.x < 40 ? 0 : 80;
  const near = Math.max(0, 1 - Math.abs(b.x - gx) / 25);
  audio.setCrowd(s.phase === 'goal' ? 0.9 : 0.3 + near * 0.4);
}

function checkFullTime(s) {
  if (s.phase === 'fulltime' && s.phaseTime > 2.2 && !resultShown) {
    resultShown = true;
    controls.show(false);
    ui.showPauseButton(false);
    ui.show('result', resultData());
  }
}

// debugging / automated tests
window.calcetto = {
  VERSION,
  get state() { return S; }, get mode() { return mode; }, get view() { return view; },
  async hostManual() { await ui_onHostQr(); return offer && offer.text; },
  async joinManual(text) { stopNet(); offer = await answerOffer(text, { onLink: l => beginOnline(l, 'guest') }); return offer.text; },
  acceptAnswer(text) { return offer && offer.accept(text); },
  practice(cfg) { startPractice(cfg || { difficulty: 'normal', halfLength: 180, kit: 0 }); },
  get game() { return game; },
  hostSettings(st) { settings = { ...settings, ...st }; },
};
async function ui_onHostQr() {
  if (offer) offer.close();
  offer = await createOffer({ onLink: l => beginOnline(l, 'host'), onError: e => ui.toast(e) });
}

startAttract();
ui.show('menu');
requestAnimationFrame(frame);
