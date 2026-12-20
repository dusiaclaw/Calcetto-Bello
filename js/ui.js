// Calcetto Bello UI: DOM screens. createUI(root, handlers) -> { show, hideAll, setStatus, showOfferQR, showAnswerQR, toast, current, showPauseButton }
import { KITS as IMPORTED_KITS } from './render/kits.js';
import * as RENDERER from './render/renderer.js';
import { drawQR, scanQR, stopScan, refocus, switchCamera, cameraCount } from './net/qrcodes.js';

const FALLBACK_KITS = [
  ['RED', '#e8423a', '#b52c26', '#ffffff'], ['BLUE', '#2f6bff', '#1c47b8', '#ffffff'],
  ['WHITE', '#f2f2f2', '#c8c8c8', '#2f6bff'], ['YELLOW', '#ffd23f', '#c9a21a', '#2f6bff'],
  ['GREEN', '#2fb85a', '#1f8a40', '#ffffff'], ['BLACK', '#2a2a2e', '#111114', '#ffd23f'],
  ['ORANGE', '#ff8a2a', '#c8641a', '#2a2a2e'], ['SKY', '#6fd0ff', '#3fa0d0', '#ffffff'],
].map(([name, shirt, shade, shorts]) => ({ name, shirt, shade, shorts, socks: shirt, gkShirt: '#7be07b', gkShade: '#4fae4f' }));
const KITS = Array.isArray(IMPORTED_KITS) && IMPORTED_KITS.length ? IMPORTED_KITS : FALLBACK_KITS;

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const VERSION = 'v1.6.1';

function el(tag, cls, text, attrs) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function btn(label, cls, onClick) {
  const b = el('button', 'btn ' + (cls || ''), label, { type: 'button' });
  if (onClick) b.addEventListener('click', onClick);
  return b;
}
function lum(hex) {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16) || 0;
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}
const kitOf = (i) => KITS[((i | 0) % KITS.length + KITS.length) % KITS.length];

export function createUI(root, handlers) {
  const H = handlers || {};
  const call = (name, ...a) => { try { return H[name] && H[name](...a); } catch (e) { console.error(e); } };
  let gameMode = 'match';
  try { if (localStorage.getItem('cb.mode') === 'pen') gameMode = 'pen'; } catch (_) {}
  const settings = { halfLength: 180, kit: 0, mode: gameMode, kicks: 5 };
  const practice = { difficulty: 'normal', halfLength: 180, kit: 0, mode: gameMode, kicks: 5 };
  const modeSyncs = [];
  function setGameMode(m) {
    gameMode = m === 'pen' ? 'pen' : 'match';
    settings.mode = practice.mode = gameMode;
    try { localStorage.setItem('cb.mode', gameMode); } catch (_) {}
    modeSyncs.forEach((f) => f());
  }
  const DEFAULTS = { style: 'classic', sound: true, vibration: true, controlSize: 'm', leftHanded: false, radar: true, camera: 'close' };
  const appSettings = { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem('cb.settings') || 'null');
    if (raw && typeof raw === 'object') for (const k in DEFAULTS) if (typeof raw[k] === typeof DEFAULTS[k]) appSettings[k] = raw[k];
  } catch (_) {}
  const saveApp = () => { try { localStorage.setItem('cb.settings', JSON.stringify(appSettings)); } catch (_) {} };
  let muted = !appSettings.sound;
  let syncMute = () => {};
  let settingsFrom = 'menu';
  const settingsSyncs = [];
  function setApp(k, v) {
    appSettings[k] = v;
    if (k === 'sound') { muted = !v; syncMute(); call('onMute', muted); }
    saveApp();
    call('onSettingsChange', { ...appSettings });
  }
  let cur = null;
  let hostMode = 'code';
  const screens = {};
  const statusEls = [];

  root.classList.add('nd-ui');

  // ---------- shared widgets ----------
  function segment(options, getVal, setVal) {
    const wrap = el('div', 'seg');
    const bs = options.map(([val, label]) => {
      const b = el('button', null, label, { type: 'button' });
      b.addEventListener('click', () => { setVal(val); sync(); });
      wrap.appendChild(b);
      return [val, b];
    });
    const sync = () => bs.forEach(([v, b]) => b.setAttribute('aria-pressed', String(v === getVal())));
    sync();
    wrap.sync = sync;
    return wrap;
  }
  function swatches(getVal, setVal) {
    const wrap = el('div', 'swatches');
    const bs = KITS.map((k, i) => {
      const b = el('button', 'sw', null, { type: 'button', 'aria-label': 'Kit ' + (k.name || i + 1), title: k.name || '' });
      b.style.setProperty('--c', k.shirt);
      b.style.setProperty('--s', k.shorts || k.shade || k.shirt);
      b.addEventListener('click', () => { setVal(i); sync(); });
      wrap.appendChild(b);
      return b;
    });
    const sync = () => bs.forEach((b, i) => b.setAttribute('aria-pressed', String(i === getVal())));
    sync();
    wrap.sync = sync;
    return wrap;
  }
  function mkScreen(name, cls) {
    const s = el('div', 'screen hidden ' + (cls || ''));
    s.dataset.screen = name;
    root.appendChild(s);
    screens[name] = s;
    return s;
  }
  function mkStatus() {
    const s = el('div', 'status', '');
    s.setAttribute('role', 'status');
    s.setAttribute('aria-live', 'polite');
    statusEls.push(s);
    return s;
  }

  // ---------- enlarge QR ----------
  function enlarge(text) {
    if (!text) return;
    const o = el('div', 'screen scanner qrbig');
    const c = el('canvas');
    try { drawQR(c, text); } catch (e) { return; }
    o.append(c, el('div', 'qrcap', 'Tap to close'));
    o.addEventListener('click', () => o.remove());
    root.appendChild(o);
  }

  // ---------- scanner overlay ----------
  let scanner = null;
  function openScanner(title, onText) {
    closeScanner();
    const s = el('div', 'screen scanner');
    const view = el('div', 'view');
    view.appendChild(el('div', 'reticle'));
    const cap = el('div', 'qrcap', title);
    const hint = el('div', 'scanhint', 'Hold 20–30 cm away · tap the picture to focus');
    view.addEventListener('click', () => { refocus().then((ok) => { if (ok) toast('Focusing…'); }); });
    const cancel = btn('Cancel', 'ghost sm', () => closeScanner());
    const sw = btn('Switch camera', 'ghost sm', async () => { if (!(await switchCamera())) toast('No other camera found'); });
    sw.style.display = 'none';
    cameraCount().then((n) => { if (n > 1) sw.style.display = ''; });
    const row = el('div', 'row center');
    row.append(sw, cancel);
    s.append(cap, view, hint, row);
    root.appendChild(s);
    scanner = s;
    setTimeout(() => cameraCount().then((n) => { if (n > 1 && scanner === s) sw.style.display = ''; }), 1500);
    scanQR(view).then(
      (text) => { if (scanner !== s) return; closeScanner(); onText(text); },
      (err) => { if (scanner !== s) return; closeScanner(); toast((err && err.message) || 'Scan failed'); }
    );
  }
  function closeScanner() {
    stopScan();
    if (scanner) { scanner.remove(); scanner = null; }
  }

  // ---------- menu ----------
  {
    const s = mkScreen('menu', 'menu');
    const logo = el('div', 'logo');
    logo.append(el('b', null, 'CALCETTO'), el('b', null, 'BELLO'), el('span', null, '5-A-SIDE FOOTBALL FOR TWO PHONES'));
    const modeSeg = segment([['match', 'MATCH'], ['pen', 'PENALTIES']], () => gameMode, setGameMode);
    modeSeg.classList.add('modeseg');
    modeSyncs.push(modeSeg.sync);
    const btns = el('div', 'btns');
    btns.append(
      btn('Host match', 'red', () => { show('host'); call('onHost', { ...settings }); }),
      btn('Join match', 'blue', () => { show('join'); call('onJoinOpen'); }),
      btn('Practice', 'yellow', () => show('practice')),
      btn('How to play', 'ghost', () => show('howto')),
      btn('Settings', 'ghost span2', () => { settingsFrom = 'menu'; show('settings'); })
    );
    const mute = btn('', 'ghost mute', () => { setApp('sound', muted); settingsSyncs.forEach((f) => f()); });
    mute.setAttribute('aria-label', 'Toggle sound');
    syncMute = () => { mute.textContent = muted ? 'SND OFF' : 'SND ON'; mute.setAttribute('aria-pressed', String(muted)); };
    syncMute();
    s.append(logo, modeSeg, btns, mute, el('div', 'ver', 'CALCETTO BELLO ' + VERSION));
  }

  // ---------- host ----------
  let hostQrText = '', joinQrText = '', hostCode = '', hostTiles, hostWait, hostQrBox, hostQrCanvas, hostQrCap, hostQrWait, hostTabs, hostPanes, hostScanBtn;
  {
    const s = mkScreen('host');
    const p = el('div', 'panel wide');
    const hostTitle = el('h2', null, 'HOST A MATCH');
    p.appendChild(hostTitle);
    hostTabs = el('div', 'tabs', null, { role: 'tablist' });
    const tCode = el('button', 'tab', 'Room code', { type: 'button', role: 'tab' });
    const tQr = el('button', 'tab', 'No internet (QR)', { type: 'button', role: 'tab' });
    hostTabs.append(tCode, tQr);
    p.appendChild(hostTabs);

    const split = el('div', 'split');
    const left = el('div', 'col grow');
    const right = el('div', 'col grow');

    // code pane
    const codePane = el('div', 'col');
    hostTiles = el('div', 'tiles');
    hostWait = el('div', 'codewait', 'Getting code…');
    codePane.append(el('h3', null, 'SHARE THIS CODE'), hostTiles, hostWait,
      el('div', 'small', 'Your friend picks Join match and types the code. Same WiFi works best.'));
    // qr pane
    const qrPane = el('div', 'col');
    hostQrWait = el('div', 'codewait', 'Preparing QR…');
    hostQrBox = el('div', 'qrbox');
    hostQrCanvas = el('canvas');
    hostQrCanvas.addEventListener('click', () => enlarge(hostQrText));
    hostQrBox.appendChild(hostQrCanvas);
    hostQrCap = el('div', 'qrcap', 'Tap QR to enlarge. Friend scans it');
    hostScanBtn = btn('Scan reply', 'blue', () => openScanner('Scan the code on your friend\'s phone', (t) => call('onScanReply', t)));
    qrPane.append(hostQrWait, hostQrBox);
    hostPanes = { code: codePane, qr: qrPane };
    left.append(codePane, qrPane, mkStatus());

    // settings
    const lenSeg = segment([[120, '2 MIN'], [180, '3 MIN'], [300, '5 MIN']], () => settings.halfLength, (v) => { settings.halfLength = v; emit(); });
    const sw = swatches(() => settings.kit, (v) => { settings.kit = v; emit(); });
    const emit = () => call('onSettings', { ...settings });
    const kicksSeg = segment([[3, '3'], [5, '5'], [10, '10']], () => settings.kicks, (v) => { settings.kicks = v; emit(); });
    const lenH = el('h3', null, 'HALF LENGTH'), kicksH = el('h3', null, 'KICKS EACH');
    right.append(hostQrCap, hostScanBtn, lenH, lenSeg, kicksH, kicksSeg, el('h3', null, 'YOUR KIT'), sw);
    const syncHostMode = () => {
      const pen = gameMode === 'pen';
      hostTitle.textContent = pen ? 'HOST PENALTIES' : 'HOST A MATCH';
      for (const e of [lenH, lenSeg]) e.style.display = pen ? 'none' : '';
      for (const e of [kicksH, kicksSeg]) e.style.display = pen ? '' : 'none';
    };
    modeSyncs.push(syncHostMode); syncHostMode();
    const cancel = btn('Cancel', 'ghost', () => { closeScanner(); call('onCancel'); show('menu'); });
    right.appendChild(cancel);
    screens.host._sync = () => { lenSeg.sync(); kicksSeg.sync(); sw.sync(); syncHostMode(); };
    split.append(left, right);
    p.appendChild(split);
    s.appendChild(p);

    const setMode = (m, notify) => {
      hostMode = m;
      tCode.setAttribute('aria-selected', String(m === 'code'));
      tQr.setAttribute('aria-selected', String(m === 'qr'));
      codePane.style.display = m === 'code' ? '' : 'none';
      qrPane.style.display = m === 'qr' ? '' : 'none';
      if (notify) {
        if (m === 'qr') call('onHostQrMode');
        else if (H.onHostCodeMode) call('onHostCodeMode'); else call('onHost', { ...settings });
      }
    };
    tCode.addEventListener('click', () => { if (hostMode !== 'code') setMode('code', true); });
    tQr.addEventListener('click', () => { if (hostMode !== 'qr') setMode('qr', true); });
    screens.host._setMode = setMode;
    setMode('code');
    renderHostCode('');
    hostQrBox.style.display = 'none'; hostQrCap.style.display = 'none'; hostScanBtn.style.display = 'none';
  }
  function renderHostCode(code) {
    hostCode = code || '';
    hostTiles.textContent = '';
    if (!hostCode) { hostTiles.style.display = 'none'; hostWait.style.display = ''; return; }
    hostWait.style.display = 'none'; hostTiles.style.display = '';
    for (const ch of hostCode.toUpperCase().slice(0, 4)) hostTiles.appendChild(el('div', 'tile', ch));
  }
  function showOfferQR(text) {
    if (cur !== 'host') show('host');
    if (hostMode !== 'qr') screens.host._setMode('qr', false);
    hostQrWait.style.display = 'none';
    hostQrBox.style.display = ''; hostQrCap.style.display = ''; hostScanBtn.style.display = '';
    hostQrText = text;
    try { drawQR(hostQrCanvas, text); } catch (e) { console.error(e); toast('QR too large'); }
  }

  // ---------- join ----------
  let joinValue = '', joinTiles, joinInput, joinQrBox, joinQrCanvas, joinQrCap, joinMain;
  {
    const s = mkScreen('join');
    const p = el('div', 'panel mid');
    p.appendChild(el('h2', null, 'JOIN A MATCH'));
    joinMain = el('div', 'col');
    joinMain.appendChild(el('h3', null, 'ENTER THE 4-LETTER CODE'));
    const box = el('div', 'codebox');
    joinTiles = el('div', 'tiles');
    joinInput = el('input', 'codein', null, { type: 'text', maxlength: '4', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', inputmode: 'text', 'aria-label': 'Room code' });
    box.append(joinTiles, joinInput);
    const submit = () => { if (joinValue.length === 4) call('onJoin', joinValue); };
    joinInput.addEventListener('input', () => {
      const v = joinInput.value.toUpperCase().split('').filter((c) => CODE_CHARS.includes(c)).join('').slice(0, 4);
      joinInput.value = v;
      const was = joinValue;
      joinValue = v;
      renderJoin();
      if (v.length === 4 && was !== v) submit();
    });
    joinInput.addEventListener('focus', renderJoin);
    joinInput.addEventListener('blur', renderJoin);
    joinInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
    const joinBtn = btn('Join', 'blue', submit);
    const scanBtn = btn('Scan QR instead', 'yellow', () => openScanner('Scan the host\'s QR code', (t) => call('onJoinQr', t)));
    const cancel = btn('Cancel', 'ghost', () => { closeScanner(); call('onCancel'); show('menu'); });
    const row = el('div', 'row wrap center');
    row.append(joinBtn, scanBtn, cancel);
    joinMain.append(box, mkStatus(), row);
    // answer QR pane
    joinQrBox = el('div', 'col');
    joinQrCanvas = el('canvas');
    joinQrCanvas.addEventListener('click', () => enlarge(joinQrText));
    const qb = el('div', 'qrbox'); qb.appendChild(joinQrCanvas);
    joinQrCap = el('div', 'qrcap', 'Show this to the host');
    const cancel2 = btn('Cancel', 'ghost', () => { call('onCancel'); show('menu'); });
    joinQrBox.append(qb, joinQrCap, el('div', 'small', 'The host taps "Scan reply" and scans this code.'), cancel2);
    joinQrBox.style.display = 'none';
    p.append(joinMain, joinQrBox);
    s.appendChild(p);
  }
  function renderJoin() {
    joinTiles.textContent = '';
    for (let i = 0; i < 4; i++) {
      const ch = joinValue[i];
      const t = el('div', 'tile' + (ch ? '' : ' empty') + (i === joinValue.length && document.activeElement === joinInput ? ' cur' : ''), ch || '·');
      joinTiles.appendChild(t);
    }
  }
  renderJoin();
  function showAnswerQR(text) {
    if (cur !== 'join') show('join');
    joinMain.style.display = 'none';
    joinQrBox.style.display = '';
    joinQrText = text;
    try { drawQR(joinQrCanvas, text); } catch (e) { console.error(e); toast('QR too large'); }
  }

  // ---------- practice ----------
  {
    const s = mkScreen('practice');
    const p = el('div', 'panel wide');
    const pracTitle = el('h2', null, 'PRACTICE VS CPU');
    p.appendChild(pracTitle);
    const split = el('div', 'split');
    const l = el('div', 'col'), r = el('div', 'col');
    const diff = segment([['easy', 'EASY'], ['normal', 'NORMAL'], ['hard', 'HARD']], () => practice.difficulty, (v) => { practice.difficulty = v; });
    const len = segment([[120, '2 MIN'], [180, '3 MIN'], [300, '5 MIN']], () => practice.halfLength, (v) => { practice.halfLength = v; });
    const sw = swatches(() => practice.kit, (v) => { practice.kit = v; });
    const kicksSeg = segment([[3, '3'], [5, '5'], [10, '10']], () => practice.kicks, (v) => { practice.kicks = v; });
    const lenH = el('h3', null, 'HALF LENGTH'), kicksH = el('h3', null, 'KICKS EACH');
    l.append(el('h3', null, 'DIFFICULTY'), diff, lenH, len, kicksH, kicksSeg);
    const syncPracMode = () => {
      const pen = gameMode === 'pen';
      pracTitle.textContent = pen ? 'PENALTIES VS CPU' : 'PRACTICE VS CPU';
      for (const e of [lenH, len]) e.style.display = pen ? 'none' : '';
      for (const e of [kicksH, kicksSeg]) e.style.display = pen ? '' : 'none';
    };
    modeSyncs.push(syncPracMode); syncPracMode();
    r.append(el('h3', null, 'YOUR KIT'), sw);
    split.append(l, r);
    const row = el('div', 'row center');
    row.append(btn('Start', 'red', () => call('onPractice', { ...practice })), btn('Back', 'ghost', () => show('menu')));
    p.append(split, row);
    s.appendChild(p);
    s._sync = () => { diff.sync(); len.sync(); kicksSeg.sync(); sw.sync(); syncPracMode(); };
  }

  // ---------- how to play ----------
  {
    const s = mkScreen('howto');
    const p = el('div', 'panel wide');
    p.appendChild(el('h2', null, 'HOW TO PLAY'));
    const grid = el('div', 'howto');
    const a = el('ul'), b = el('ul');
    const li = (ul, bold, txt) => { const x = el('li'); x.append(el('b', null, bold), document.createTextNode(' ' + txt)); ul.appendChild(x); };
    li(a, 'MOVE', 'with the joystick (left thumb).');
    li(a, 'PASS', 'tap to pass. Without the ball: tap to switch player, hold to send a teammate to press.');
    li(a, 'SHOOT', 'hold to charge, release to fire. Hold long for a chip.');
    li(a, 'SPRINT', 'hold to run faster. It uses energy (the ring and bar); rest to refill.');
    li(a, 'TACKLE', 'SHOOT without the ball. While sprinting it becomes a slide: strong, but a miss puts you on the floor.');
    li(b, 'SET PIECES', 'PASS is a short ball, SHOOT is long.');
    li(b, 'HOST', 'tap Host match and share the 4-letter code.');
    li(b, 'JOIN', 'tap Join match and type the code.');
    li(b, 'NO INTERNET', 'use the QR option, both phones on the same WiFi works best.');
    li(b, 'PENALTIES', 'pick PENALTIES on the menu. N kicks each, then sudden death. The sides swap every kick.');
    li(b, 'STRIKER', 'move the target with the joystick, hold SHOOT for power and release. Too much power goes over the bar. Shot clock 8 s.');
    li(b, 'KEEPER', 'joystick to shuffle along the line. Hold DIVE to charge and release with a direction (left/right, up = high, down = low). Release in the green zone for a PERFECT dive: faster and longer. Diving early shows your side.');
    grid.append(a, b);
    p.append(grid, btn('Back', 'ghost', () => show('menu')));
    s.appendChild(p);
  }

  // ---------- pause ----------
  {
    const s = mkScreen('pause');
    const p = el('div', 'panel mid');
    p.append(el('h2', null, 'PAUSED'),
      btn('Resume', 'yellow', () => call('onResume')),
      btn('Settings', 'ghost', () => { settingsFrom = 'pause'; show('settings'); }),
      btn('Quit match', 'red', () => call('onQuitMatch')));
    s.appendChild(p);
  }

  // ---------- settings ----------
  let updBtn = null, newVersion = null;
  let prevCanvas = null;
  const drawPreview = () => {
    if (!prevCanvas || cur !== 'settings') return;
    const g = prevCanvas.getContext('2d');
    try {
      if (typeof RENDERER.drawStylePreview === 'function') RENDERER.drawStylePreview(prevCanvas, appSettings.style, practice.kit | 0);
      else { g.clearRect(0, 0, prevCanvas.width, prevCanvas.height); g.fillStyle = '#1f6b3a'; g.fillRect(0, 0, prevCanvas.width, prevCanvas.height); g.fillStyle = '#fff'; g.font = '10px monospace'; g.fillText(appSettings.style, 6, 16); }
    } catch (e) { console.error(e); }
  };
  {
    const s = mkScreen('settings');
    const p = el('div', 'panel wide settings');
    p.appendChild(el('h2', null, 'SETTINGS'));
    const grid = el('div', 'setgrid');
    const row = (label, opts, key) => {
      const c = el('div', 'col setrow');
      const sg = segment(opts, () => appSettings[key], (v) => { setApp(key, v); if (key === 'style') drawPreview(); });
      settingsSyncs.push(sg.sync);
      c.append(el('h3', null, label), sg);
      return c;
    };
    const onOff = [[true, 'ON'], [false, 'OFF']];
    prevCanvas = el('canvas', 'stylepreview', null, { width: 320, height: 72, 'aria-label': 'Player style preview' });
    const styleCol = el('div', 'col setrow stylerow');
    const ssg = segment([['classic', 'CLASSIC'], ['detailed', 'DETAILED'], ['smooth', 'SMOOTH']], () => appSettings.style, (v) => { setApp('style', v); drawPreview(); });
    settingsSyncs.push(ssg.sync);
    styleCol.append(el('h3', null, 'PLAYER STYLE'), ssg, prevCanvas);
    grid.append(styleCol,
      row('SOUND', onOff, 'sound'), row('VIBRATION', onOff, 'vibration'),
      row('CONTROLS SIZE', [['s', 'S'], ['m', 'M'], ['l', 'L']], 'controlSize'),
      row('LAYOUT', [[false, 'RIGHT-HANDED'], [true, 'LEFT-HANDED']], 'leftHanded'),
      row('RADAR', onOff, 'radar'),
      row('CAMERA', [['close', 'CLOSE'], ['wide', 'WIDE']], 'camera'));
    const upd = btn('Check for updates', 'yellow', () => checkUpdates(true));
    upd.classList.add('updbtn');
    updBtn = upd;
    const verLine = el('div', 'ver setver', 'INSTALLED ' + VERSION);
    const brow = el('div', 'row setbtns');
    brow.append(upd, btn('Back', 'ghost', () => show(settingsFrom || 'menu')));
    p.append(grid, verLine, brow);
    s.appendChild(p);
    s._sync = () => { settingsSyncs.forEach((f) => f()); drawPreview(); };
  }

  // ---------- result ----------
  let resBody;
  {
    const s = mkScreen('result');
    resBody = el('div', 'panel mid');
    s.appendChild(resBody);
  }
  function renderPenResult(d) {
    const score = d.score || [0, 0];
    const kits = d.kits || [0, 1];
    const names = d.names || ['YOU', 'CPU'];
    const log = d.log || [[], []];
    resBody.textContent = '';
    resBody.classList.add('penres');
    resBody.appendChild(el('h2', null, score[0] === score[1] ? 'DRAW' : score[0] > score[1] ? 'YOU WIN' : 'YOU LOSE'));
    resBody.appendChild(el('div', 'sub', 'PENALTIES' + (d.sudden ? ' - AFTER SUDDEN DEATH' : '')));
    const row = el('div', 'scoreRow');
    const team = (i) => {
      const k = kitOf(kits[i]);
      const c = el('div', 'scoreTeam');
      const tile = el('div', 'scoreTile', String(score[i]));
      tile.style.setProperty('--c', k.shirt);
      tile.style.setProperty('--t', lum(k.shirt) > 0.6 ? '#0b1a12' : '#fff');
      c.append(el('div', null, names[i]), tile);
      return c;
    };
    row.append(team(0), el('div', 'scoreDash', '-'), team(1));
    resBody.appendChild(row);
    const marks = el('div', 'penmarks');
    for (const i of [0, 1]) {
      const r = el('div', 'penrow');
      const chip = el('i', 'penchip'); chip.style.background = kitOf(kits[i]).shirt;
      r.append(chip, el('span', 'pennm', names[i]));
      const dots = el('div', 'pendots');
      for (const ok of (Array.isArray(log[i]) ? log[i] : [])) dots.appendChild(el('span', 'pk ' + (ok ? 'ok' : 'no'), ok ? '' : 'X'));
      r.appendChild(dots);
      marks.appendChild(r);
    }
    resBody.appendChild(marks);
    if (d.waiting) resBody.appendChild(el('div', 'status', d.waiting));
    const br = el('div', 'row center');
    br.append(btn('Rematch', 'red', () => call('onRematch')), btn('Menu', 'ghost', () => call('onMenu')));
    resBody.appendChild(br);
  }
  function renderResult(d) {
    d = d || {};
    resBody.classList.remove('penres');
    if (d.mode === 'pen') return renderPenResult(d);
    const score = d.score || [0, 0];
    const st = d.stats || {};
    const kits = d.kits || [0, 1];
    const names = d.names || ['HOME', 'AWAY'];
    resBody.textContent = '';
    const title = score[0] === score[1] ? 'DRAW' : 'FULL TIME';
    resBody.appendChild(el('h2', null, title));
    const row = el('div', 'scoreRow');
    const team = (i) => {
      const k = kitOf(kits[i]);
      const c = el('div', 'scoreTeam');
      const tile = el('div', 'scoreTile', String(score[i]));
      tile.style.setProperty('--c', k.shirt);
      tile.style.setProperty('--t', lum(k.shirt) > 0.6 ? '#0b1a12' : '#fff');
      c.append(el('div', null, names[i]), tile);
      return c;
    };
    row.append(team(0), el('div', 'scoreDash', '-'), team(1));
    resBody.appendChild(row);
    const pair = (a) => (Array.isArray(a) ? a : [0, 0]);
    let poss = pair(st.poss);
    const tot = poss[0] + poss[1];
    poss = tot > 0 ? [Math.round((poss[0] / tot) * 100), 100 - Math.round((poss[0] / tot) * 100)] : [50, 50];
    const rowOf = (label, a, b, suf) => {
      const r = el('div', 'statrow');
      r.append(el('span', null, a + (suf || '')), el('span', null, label), el('span', null, b + (suf || '')));
      resBody.appendChild(r);
    };
    const sh = pair(st.shots), co = pair(st.corners);
    rowOf('SHOTS', sh[0], sh[1]);
    rowOf('POSSESSION', poss[0], poss[1], '%');
    rowOf('CORNERS', co[0], co[1]);
    if (d.waiting) resBody.appendChild(el('div', 'status', d.waiting));
    const br = el('div', 'row center');
    br.append(btn('Rematch', 'red', () => call('onRematch')), btn('Menu', 'ghost', () => call('onMenu')));
    resBody.appendChild(br);
  }

  // ---------- rotate overlay ----------
  const rotate = el('div', 'screen rotate hidden');
  rotate.append(el('div', 'ph'), el('p', null, 'ROTATE YOUR PHONE'), el('div', 'small', 'Calcetto Bello is played in landscape'));
  root.appendChild(rotate);
  const mq = window.matchMedia('(orientation: portrait) and (max-width: 900px)');
  const onMq = () => { rotate.classList.toggle('hidden', !mq.matches); call('onRotate', mq.matches); };
  if (mq.addEventListener) mq.addEventListener('change', onMq); else mq.addListener(onMq);
  onMq();

  // ---------- pause button ----------
  const pauseBtn = el('button', 'pausebtn', null, { type: 'button', 'aria-label': 'Pause' });
  pauseBtn.append(el('i'), el('i'));
  pauseBtn.addEventListener('click', () => call('onPause'));
  root.appendChild(pauseBtn);

  // ---------- updates ----------
  // No service worker: the browser's HTTP cache is what can hold an old version.
  // Updating = re-download every file this page loaded with cache:'reload' (which
  // refreshes the HTTP cache entries), then reload the page.
  const setUpd = (t) => { if (updBtn) updBtn.textContent = t; };
  const cmpVer = (a, b) => {
    const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    return 0;
  };
  async function applyUpdate() {
    setUpd('Updating…');
    const urls = new Set([location.href.split('#')[0], new URL('version.json', location.href).href]);
    try {
      for (const e of performance.getEntriesByType('resource')) {
        const u = new URL(e.name);
        if (u.origin === location.origin) urls.add(u.href);
      }
      await Promise.all([...urls].map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));
    } catch (_) {}
    location.reload();
  }
  async function checkUpdates(manual) {
    if (newVersion && manual) return applyUpdate();
    if (manual) setUpd('Checking…');
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const v = (await r.json()).version;
      if (cmpVer(v, VERSION) > 0) {
        newVersion = v;
        setUpd('Update to v' + String(v).replace(/^v/, ''));
        toast('New version v' + String(v).replace(/^v/, '') + ' available' + (manual ? ' — tap Update' : ' — see Settings'));
      } else if (manual) {
        setUpd('Up to date ✓');
        toast('You have the latest version (' + VERSION + ')');
        setTimeout(() => setUpd('Check for updates'), 3000);
      }
    } catch (e) {
      if (manual) { setUpd('Check for updates'); toast(navigator.onLine === false ? 'No internet connection' : 'Could not check for updates'); }
    }
  }
  setTimeout(() => checkUpdates(false), 3000);

  // ---------- toast ----------
  let toastEl = null, toastTimer = 0;
  function toast(text) {
    if (toastEl) toastEl.remove();
    clearTimeout(toastTimer);
    toastEl = el('div', 'toast', text);
    toastEl.setAttribute('role', 'alert');
    root.appendChild(toastEl);
    const t = toastEl;
    toastTimer = setTimeout(() => { t.remove(); if (toastEl === t) toastEl = null; }, 2600);
  }

  // ---------- public ----------
  function show(name, data) {
    const s = screens[name];
    if (!s) { console.warn('unknown screen', name); return; }
    data = data || {};
    if (cur !== name) {
      closeScanner();
      for (const k in screens) screens[k].classList.toggle('hidden', k !== name);
      // entering transitions: reset transient state
      if (name === 'host') {
        hostQrBox.style.display = 'none'; hostQrCap.style.display = 'none'; hostScanBtn.style.display = 'none'; hostQrWait.style.display = '';
        s._setMode('code', false);
        renderHostCode('');
        s._sync();
      } else if (name === 'join') {
        joinValue = ''; joinInput.value = ''; renderJoin();
        joinMain.style.display = ''; joinQrBox.style.display = 'none';
        setTimeout(() => { try { joinInput.focus({ preventScroll: true }); } catch (_) {} }, 60);
      } else if (name === 'practice') s._sync();
      else if (name === 'menu') modeSyncs.forEach((f) => f());
      else if (name === 'settings') { cur = name; s._sync(); }
      if (name === 'host' || name === 'join') setStatus('');
      cur = name;
      pauseBtn.classList.remove('on');
    }
    if (name === 'host') {
      if (data.code != null) renderHostCode(data.code);
      if (data.mode && data.mode !== hostMode) s._setMode(data.mode, false);
      if (data.status != null) setStatus(data.status);
    } else if (name === 'join') {
      if (data.status != null) setStatus(data.status);
    } else if (name === 'result') renderResult(data);
  }
  function hideAll() {
    closeScanner();
    for (const k in screens) screens[k].classList.add('hidden');
    cur = null;
  }
  function setStatus(text) { statusEls.forEach((e) => { e.textContent = text || ''; }); }
  function showPauseButton(on) { pauseBtn.classList.toggle('on', !!on); }

  return { show, hideAll, setStatus, showOfferQR, showAnswerQR, toast, current: () => cur, showPauseButton, getSettings: () => ({ ...settings }), getAppSettings: () => ({ ...appSettings }), kits: KITS };
}
