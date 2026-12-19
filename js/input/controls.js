// Touch + keyboard controls for Calcetto Bello.
const STYLE_ID = 'nd-controls-style';
const CSS = `
.ndc-root{position:absolute;left:0;top:0;right:0;bottom:0;z-index:20;pointer-events:none;
  font-family:Silkscreen,monospace;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;
  touch-action:none;-webkit-tap-highlight-color:transparent}
.ndc-root *{box-sizing:border-box;touch-action:none;-webkit-user-select:none;user-select:none}
.ndc-zone{position:absolute;left:0;top:50px;width:45%;bottom:0;pointer-events:auto;touch-action:none}
.ndc-base{position:absolute;border-radius:50%;background:rgba(255,255,255,.14);border:3px solid rgba(255,255,255,.4);
  opacity:.45;transition:opacity .15s;pointer-events:none}
.ndc-base.on{opacity:1}
.ndc-knob{position:absolute;border-radius:50%;background:rgba(255,255,255,.5);border:3px solid rgba(255,255,255,.85);
  pointer-events:none;left:50%;top:50%}
.ndc-btn{position:absolute;pointer-events:auto;border-radius:50%;border:3px solid rgba(255,255,255,.85);color:#fff;
  display:flex;align-items:center;justify-content:center;font-weight:700;text-align:center;letter-spacing:.5px;
  text-shadow:0 2px 0 rgba(0,0,0,.4);opacity:.72;transition:transform .05s,opacity .05s}
.ndc-btn.down{opacity:1;transform:scale(.92);filter:brightness(1.25)}
.ndc-shoot{background:rgba(232,66,58,.78)}
.ndc-pass{background:rgba(47,107,255,.78)}
.ndc-sprint{background:rgba(255,210,63,.85);color:#1a1a1a;text-shadow:none}
.ndc-ring{position:absolute;left:-12px;top:-12px;width:calc(100% + 24px);height:calc(100% + 24px);pointer-events:none;
  transform:rotate(-90deg);overflow:visible}
.ndc-ring circle{fill:none;stroke:#ffd23f;stroke-width:7;stroke-linecap:butt}
.ndc-lbl{pointer-events:none}
.ndc-btn.ndc-off{display:none!important;pointer-events:none!important}
`;

export function createControls(container) {
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID; st.textContent = CSS;
    document.head.appendChild(st);
  }
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

  const root = document.createElement('div');
  root.className = 'ndc-root';
  const zone = document.createElement('div'); zone.className = 'ndc-zone';
  const base = document.createElement('div'); base.className = 'ndc-base';
  const knob = document.createElement('div'); knob.className = 'ndc-knob';
  base.appendChild(knob);
  const shootEl = document.createElement('div'); shootEl.className = 'ndc-btn ndc-shoot';
  const passEl = document.createElement('div'); passEl.className = 'ndc-btn ndc-pass';
  const sprintEl = document.createElement('div'); sprintEl.className = 'ndc-btn ndc-sprint';
  const shootLbl = document.createElement('span'); shootLbl.className = 'ndc-lbl'; shootLbl.textContent = 'SHOOT';
  const passLbl = document.createElement('span'); passLbl.className = 'ndc-lbl'; passLbl.textContent = 'PASS';
  const sprintLbl = document.createElement('span'); sprintLbl.className = 'ndc-lbl'; sprintLbl.textContent = 'SPRINT';
  const NS = 'http://www.w3.org/2000/svg';
  const CIRC_LEN = 2 * Math.PI * 46;
  const ring = document.createElementNS(NS, 'svg'); ring.setAttribute('class', 'ndc-ring');
  ring.setAttribute('viewBox', '0 0 100 100'); ring.setAttribute('preserveAspectRatio', 'none');
  const circ = document.createElementNS(NS, 'circle');
  circ.setAttribute('cx', 50); circ.setAttribute('cy', 50); circ.setAttribute('r', 46);
  circ.setAttribute('stroke-dasharray', `0 ${CIRC_LEN}`);
  ring.appendChild(circ);
  const eRing = document.createElementNS(NS, 'svg'); eRing.setAttribute('class', 'ndc-ring');
  eRing.setAttribute('viewBox', '0 0 100 100'); eRing.setAttribute('preserveAspectRatio', 'none');
  const eCirc = document.createElementNS(NS, 'circle');
  eCirc.setAttribute('cx', 50); eCirc.setAttribute('cy', 50); eCirc.setAttribute('r', 46);
  eCirc.setAttribute('stroke-dasharray', `${CIRC_LEN} ${CIRC_LEN}`);
  eCirc.style.stroke = '#4be37a';
  eRing.appendChild(eCirc);
  shootEl.append(ring, shootLbl); passEl.appendChild(passLbl); sprintEl.append(eRing, sprintLbl);
  root.append(zone, base, shootEl, passEl, sprintEl);
  container.appendChild(root);

  const st = { stick: { x: 0, y: 0 }, touchPass: false, touchShoot: false, touchSprint: false, keys: new Set(), visible: true };
  let stickPtr = null, cx = 0, cy = 0, radius = 44, defX = 0, defY = 0;
  let sizeScale = 1, leftHanded = false, vibOn = true;
  const hidden = { pass: false, shoot: false, sprint: false };
  const btnPtrs = new Map(); // pointerId -> 'pass'|'shoot'|'sprint'

  function layout() {
    const r = container.getBoundingClientRect();
    const H = r.height || window.innerHeight, W = r.width || window.innerWidth;
    radius = Math.max(40, H * 0.11) * sizeScale;
    const bs = radius * 2.4;
    base.style.width = base.style.height = bs + 'px';
    const ks = radius * 1.0;
    knob.style.width = knob.style.height = ks + 'px';
    knob.style.marginLeft = knob.style.marginTop = -ks / 2 + 'px';
    const shootD = Math.round(H * 0.22 * sizeScale), passD = Math.round(H * 0.18 * sizeScale), sprintD = Math.round(H * 0.16 * sizeScale);
    const fs = Math.max(9, Math.round(shootD * 0.17));
    const sa = 'env(safe-area-inset-';
    shootEl.style.width = shootEl.style.height = shootD + 'px';
    passEl.style.width = passEl.style.height = passD + 'px';
    sprintEl.style.width = sprintEl.style.height = sprintD + 'px';
    shootEl.style.fontSize = fs + 'px'; passEl.style.fontSize = Math.round(fs * 0.9) + 'px';
    sprintEl.style.fontSize = Math.max(8, Math.round(sprintD * 0.14)) + 'px';
    const side = leftHanded ? 'left' : 'right', other = leftHanded ? 'right' : 'left';
    const sp = `calc(${sa}${side}) + `;
    for (const e of [shootEl, passEl, sprintEl]) { e.style[other] = 'auto'; e.style[side] = ''; }
    zone.style[other] = '0'; zone.style[side] = 'auto';
    shootEl.style[side] = sp + Math.round(H * 0.05) + 'px)';
    shootEl.style.bottom = `calc(${sa}bottom) + ${Math.round(H * 0.07)}px)`;
    passEl.style[side] = sp + Math.round(H * 0.05 + shootD + H * 0.03) + 'px)';
    passEl.style.bottom = `calc(${sa}bottom) + ${Math.round(H * 0.07)}px)`;
    // SPRINT: above PASS, towards the screen centre
    sprintEl.style[side] = sp + Math.round(H * 0.05 + shootD + H * 0.03 + passD * 0.9) + 'px)';
    sprintEl.style.bottom = `calc(${sa}bottom) + ${Math.round(H * 0.07 + passD + H * 0.03)}px)`;
    defX = leftHanded ? W - Math.max(bs / 2 + 20, W * 0.12) : Math.max(bs / 2 + 20, W * 0.12); defY = H - Math.max(bs / 2 + 16, H * 0.3);
    if (stickPtr === null) placeBase(defX, defY, false);
  }
  function placeBase(x, y, active) {
    const bs = radius * 2.4;
    base.style.left = x - bs / 2 + 'px'; base.style.top = y - bs / 2 + 'px';
    base.classList.toggle('on', active);
    knob.style.transform = 'translate(0,0)';
    cx = x; cy = y;
  }
  function local(e) {
    const r = container.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  zone.addEventListener('pointerdown', e => {
    if (stickPtr !== null) return;
    e.preventDefault();
    stickPtr = e.pointerId;
    try { zone.setPointerCapture(e.pointerId); } catch (_) {}
    const [x, y] = local(e);
    placeBase(x, y, true);
    st.stick.x = st.stick.y = 0;
  });
  function stickMove(e) {
    if (e.pointerId !== stickPtr) return;
    e.preventDefault();
    const [x, y] = local(e);
    let dx = x - cx, dy = y - cy;
    const d = Math.hypot(dx, dy);
    let kx = dx, ky = dy;
    if (d > radius) { kx = dx / d * radius; ky = dy / d * radius; }
    knob.style.transform = `translate(${kx}px,${ky}px)`;
    st.stick.x = kx / radius; st.stick.y = ky / radius;
  }
  function stickEnd(e) {
    if (e.pointerId !== stickPtr) return;
    stickPtr = null;
    st.stick.x = st.stick.y = 0;
    placeBase(defX, defY, false);
  }
  zone.addEventListener('pointermove', stickMove);
  zone.addEventListener('pointerup', stickEnd);
  zone.addEventListener('pointercancel', stickEnd);
  zone.addEventListener('lostpointercapture', stickEnd);

  function vibrate() { if (!vibOn) return; try { navigator.vibrate?.(8); } catch (_) {} }
  function wireBtn(el, name) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
      btnPtrs.set(e.pointerId, name);
      refreshBtns(); vibrate();
    });
    const up = e => { if (btnPtrs.delete(e.pointerId)) refreshBtns(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }
  function refreshBtns() {
    const v = [...btnPtrs.values()];
    st.touchPass = v.includes('pass'); st.touchShoot = v.includes('shoot'); st.touchSprint = v.includes('sprint');
    renderBtns();
  }
  function keyPass() { return !hidden.pass && st.keys.has('x') || st.keys.has('j'); }
  function keyShoot() { return !hidden.shoot && st.keys.has('z') || st.keys.has('k') || st.keys.has(' '); }
  function keySprint() { return !hidden.sprint && st.keys.has('shift') || st.keys.has('l'); }
  function renderBtns() {
    passEl.classList.toggle('down', st.touchPass || keyPass());
    shootEl.classList.toggle('down', st.touchShoot || keyShoot());
    sprintEl.classList.toggle('down', st.touchSprint || keySprint());
  }
  wireBtn(shootEl, 'shoot'); wireBtn(passEl, 'pass'); wireBtn(sprintEl, 'sprint');

  for (const t of ['contextmenu', 'selectstart', 'dragstart', 'gesturestart'])
    root.addEventListener(t, e => e.preventDefault());
  root.addEventListener('touchstart', e => { e.preventDefault(); }, { passive: false });
  root.addEventListener('dblclick', e => e.preventDefault());

  const KEYMAP = { arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'up', w: 'up',
    arrowdown: 'down', s: 'down', x: 'x', j: 'j', z: 'z', k: 'k', ' ': ' ', shift: 'shift', l: 'l' };
  function onKey(down) {
    return e => {
      const k = KEYMAP[(e.key || '').toLowerCase()];
      if (!k) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const tg = e.target && e.target.tagName;
      if (tg === 'INPUT' || tg === 'TEXTAREA' || tg === 'SELECT') return;
      if (down && !st.visible) return;
      e.preventDefault();
      if (down) st.keys.add(k); else st.keys.delete(k);
      renderBtns();
    };
  }
  const kd = onKey(true), ku = onKey(false);
  const onBlur = () => {
    st.keys.clear(); btnPtrs.clear(); stickPtr = null;
    st.stick.x = st.stick.y = 0; refreshBtns(); placeBase(defX, defY, false);
  };
  window.addEventListener('keydown', kd);
  window.addEventListener('keyup', ku);
  window.addEventListener('blur', onBlur);
  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', layout);
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(layout); ro.observe(container); }
  layout();

  const DEAD = 0.12;
  function read() {
    let mx = st.stick.x, my = st.stick.y;
    const m = Math.hypot(mx, my);
    if (m < DEAD) { mx = 0; my = 0; }
    else if (m > 1) { mx /= m; my /= m; }
    const k = st.keys;
    const kx = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
    const ky = (k.has('down') ? 1 : 0) - (k.has('up') ? 1 : 0);
    if (kx || ky) { const n = Math.hypot(kx, ky); mx = kx / n; my = ky / n; }
    return { mx, my, pass: st.touchPass || keyPass(), shoot: st.touchShoot || keyShoot(), sprint: st.touchSprint || keySprint() };
  }
  return {
    read,
    setCharge(v) {
      v = Math.max(0, Math.min(1, +v || 0));
      circ.setAttribute('stroke-dasharray', `${(v * CIRC_LEN).toFixed(1)} ${CIRC_LEN.toFixed(1)}`);
    },
    setEnergy(v) {
      v = Math.max(0, Math.min(1, +v || 0));
      eCirc.setAttribute('stroke-dasharray', `${(v * CIRC_LEN).toFixed(1)} ${CIRC_LEN.toFixed(1)}`);
      eCirc.style.stroke = v > 0.5 ? '#4be37a' : v > 0.25 ? '#ffd23f' : '#e8423a';
      sprintEl.style.opacity = v < 0.05 ? '0.5' : '';
    },
    setLabels(l = {}) {
      if (l.pass != null) passLbl.textContent = l.pass;
      if (l.shoot != null) shootLbl.textContent = l.shoot;
      if (l.sprint != null) sprintLbl.textContent = l.sprint;
    },
    setButtons(o = {}) {
      const map = { pass: [passEl, 'pass'], shoot: [shootEl, 'shoot'], sprint: [sprintEl, 'sprint'] };
      for (const k in map) {
        if (o[k] == null) continue;
        const [e, name] = map[k], on = !!o[k];
        hidden[k] = !on;
        e.classList.toggle('ndc-off', !on);
        if (!on) for (const [id, n] of [...btnPtrs]) if (n === name) btnPtrs.delete(id);
      }
      refreshBtns();
    },
    setLayout(o = {}) {
      if (o.size != null) sizeScale = { s: 0.85, m: 1, l: 1.2 }[o.size] || 1;
      if (o.leftHanded != null) leftHanded = !!o.leftHanded;
      if (o.vibration != null) vibOn = !!o.vibration;
      layout();
    },
    show(b) {
      root.style.display = b ? '' : 'none'; st.visible = !!b;
      if (!b) onBlur();
    },
    destroy() {
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', onBlur); window.removeEventListener('resize', layout);
      window.removeEventListener('orientationchange', layout);
      ro?.disconnect(); root.remove();
    },
  };
}
