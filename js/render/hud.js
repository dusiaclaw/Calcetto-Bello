// HUD drawn on a device-pixel-resolution canvas in CSS-pixel units. Never mirrored.
import { KITS, kitAt, inkFor } from './kits.js';
import { worldToScreen, PL, PD } from './camera.js';

const FONT = 'Silkscreen, monospace';
const BG = 'rgba(11,25,18,0.82)';
const YEL = '#ffd23f', INK = '#10201a';
const ORD = ['', '1ST', '2ND', 'GG'];

function rrect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r); c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h); c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
}

export function createHud(canvas) {
  const c = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, u = 1;
  const sA = [0, 0], sB = [0, 0];
  const tired = new Uint8Array(10); // latched "tired" flag per player (stam < 0.05 until back above 0.25)
  const font = (px, w = 700) => `${w} ${px}px ${FONT}`;

  function text(s, x, y, px, col, align = 'center', w = 700) {
    c.font = font(px, w); c.textAlign = align; c.textBaseline = 'middle'; c.fillStyle = col;
    c.fillText(s, x, y);
  }

  const stamOf = q => (q && typeof q.stam === 'number' ? Math.max(0, Math.min(1, q.stam)) : 1);
  const barCol = (f, flash) => (flash ? '#ffffff' : f > 0.5 ? '#4be37a' : f > 0.25 ? '#ffd23f' : '#ff4a3a');

  // Small chunky energy bar centred on cx, bottom edge at y. cell = one world pixel in screen px.
  function pixBar(cx, y, cells, f, flash, cell) {
    const w = cells * cell, h = 2 * cell;
    const x = Math.round(cx - w / 2 - cell), yy = Math.round(y - h - 2 * cell);
    c.fillStyle = '#0a1410'; c.fillRect(x, yy, w + 2 * cell, h + 2 * cell);
    c.fillStyle = '#2a3a32'; c.fillRect(x + cell, yy + cell, w, h);
    const n = Math.round(f * cells);
    if (n > 0) {
      const col = barCol(f, flash);
      c.fillStyle = col; c.fillRect(x + cell, yy + cell, n * cell, h);
      c.fillStyle = 'rgba(255,255,255,0.38)'; c.fillRect(x + cell, yy + cell, n * cell, cell);
    }
    c.fillStyle = 'rgba(0,0,0,0.45)'; // pixel ticks every 4 cells
    for (let i = 4; i < cells; i += 4) c.fillRect(x + cell + i * cell - cell * 0.25, yy + cell, cell * 0.5, h);
  }

  function chevron(x, y, s) {
    c.fillStyle = '#ff3b2f'; c.strokeStyle = '#000'; c.lineWidth = Math.max(1, s * 0.35); c.lineJoin = 'miter';
    c.beginPath();
    c.moveTo(x - s * 1.5, y - s * 1.6); c.lineTo(x, y - s * 0.1); c.lineTo(x + s * 1.5, y - s * 1.6);
    c.lineTo(x + s * 1.5, y - s * 0.4); c.lineTo(x, y + s * 1.1); c.lineTo(x - s * 1.5, y - s * 0.4);
    c.closePath(); c.stroke(); c.fill();
  }

  return {
    resize(w, h, ratio) {
      W = w; H = h; dpr = ratio;
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      u = Math.max(0.75, Math.min(1.5, h / 390));
    },

    // st = state, view, p = {cam, flip, ox, oy, k, kits:[i0,i1], time}
    draw(st, view, p) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const me = view.myTeam | 0, opp = 1 - me;
      const names = view.names || ['YOU', 'CPU'];
      const kme = kitAt(p.kits[me]), kop = kitAt(p.kits[opp]);

      // --- score box (own team on the left)
      {
        const x = 8 * u, y = 6 * u, w = 158 * u, h = 26 * u;
        c.fillStyle = BG; rrect(c, x, y, w, h, 4 * u); c.fill();
        const cw = 40 * u, ch = h - 6 * u;
        c.fillStyle = kme.shirt; rrect(c, x + 3 * u, y + 3 * u, cw, ch, 3 * u); c.fill();
        c.fillStyle = kop.shirt; rrect(c, x + w - 3 * u - cw, y + 3 * u, cw, ch, 3 * u); c.fill();
        text(String(names[me] || 'YOU').toUpperCase().slice(0, 4), x + 3 * u + cw / 2, y + h / 2 + 1, 8.5 * u, inkFor(kme.shirt));
        text(String(names[opp] || 'CPU').toUpperCase().slice(0, 4), x + w - 3 * u - cw / 2, y + h / 2 + 1, 8.5 * u, inkFor(kop.shirt));
        text(st.score[me] + ' - ' + st.score[opp], x + w / 2, y + h / 2 + 1, 16 * u, '#fff');
        // half / minute
        const hl = st.halfLength || 1;
        let min = Math.floor(Math.min(st.clock, hl) / hl * 45) + (st.half === 2 ? 45 : 0);
        if (st.half === 3) min = 90 + Math.floor(st.clock / 60);
        const lab = (ORD[st.half] || '') + ' ' + min + "'";
        const lw = 70 * u;
        c.fillStyle = 'rgba(11,25,18,0.7)'; rrect(c, x, y + h + 3 * u, lw, 16 * u, 4 * u); c.fill();
        text(lab, x + lw / 2, y + h + 3 * u + 8.5 * u, 9 * u, '#dfeee3');
        // ENERGY bar for the controlled player
        const act0 = st.players[st.active[me]];
        if (act0) {
          const f = stamOf(act0), tr = tired[st.active[me]] === 1;
          const flash = (f < 0.05 || tr) && (Math.floor(p.time * 5) & 1) === 1;
          const ey = y + h + 3 * u + 16 * u + 4 * u, eh = 15 * u, ew = w;
          c.fillStyle = BG; rrect(c, x, ey, ew, eh, 4 * u); c.fill();
          text('ENERGY', x + 6 * u, ey + eh / 2 + 1, 7.5 * u, '#dfeee3', 'left');
          const bx = x + 50 * u, bw = ew - 50 * u - 6 * u, bh = 7 * u, by = ey + (eh - bh) / 2;
          c.fillStyle = '#0a1410'; c.fillRect(bx - u, by - u, bw + 2 * u, bh + 2 * u);
          c.fillStyle = '#2a3a32'; c.fillRect(bx, by, bw, bh);
          const cells = 20, cw2 = bw / cells, n = Math.round(f * cells);
          for (let i = 0; i < n; i++) {
            c.fillStyle = barCol(f, flash); c.fillRect(bx + i * cw2, by, cw2 - Math.max(1, u * 0.6), bh);
            c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(bx + i * cw2, by, cw2 - Math.max(1, u * 0.6), bh * 0.35);
          }
          if (tr) text('TIRED', x + ew - 8 * u, ey + eh / 2 + 1, 7 * u, flash ? '#ff4a3a' : '#ffd23f', 'right');
        }
      }

      // --- ping (top right, left of the 50px reserved zone)
      if (view.ping != null) {
        const pw = 56 * u, ph = 16 * u, x = W - 58 - pw - 4, y = 8 * u;
        c.fillStyle = BG; rrect(c, x, y, pw, ph, 4 * u); c.fill();
        const pg = view.ping;
        c.fillStyle = pg < 60 ? '#4be37a' : pg < 120 ? YEL : '#ff5a4a';
        c.fillRect(x + 6 * u, y + ph / 2 - 2 * u, 4 * u, 4 * u);
        text(Math.round(pg) + 'MS', x + 15 * u + (pw - 17 * u) / 2, y + ph / 2 + 1, 8 * u, '#dfeee3');
      }

      // --- radar (view coordinates, so it matches the screen)
      if (p.radar !== false) {
        const w = Math.max(110, Math.min(200, W * 0.2)), h = w * 0.42, x = (W - w) / 2, y = 6 * u;
        c.fillStyle = BG; rrect(c, x - 3, y - 3, w + 6, h + 6, 4 * u); c.fill();
        c.fillStyle = 'rgba(60,148,67,0.35)'; c.fillRect(x, y, w, h);
        c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1;
        c.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
        c.beginPath(); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); c.stroke();
        const bw = 12 / PL * w, bh = 24 / PD * h;
        c.strokeRect(x + 0.5, y + (h - bh) / 2, bw, bh); c.strokeRect(x + w - bw - 0.5, y + (h - bh) / 2, bw, bh);
        const half = p.halfM, cx = p.cam;
        c.fillStyle = 'rgba(255,255,255,0.14)';
        c.fillRect(x + (cx - half) / PL * w, y, 2 * half / PL * w, h);
        c.strokeStyle = 'rgba(255,255,255,0.55)'; c.strokeRect(x + (cx - half) / PL * w, y + 0.5, 2 * half / PL * w, h - 1);
        const ps = st.players, d = Math.max(3, 3.2 * u);
        for (let i = 0; i < ps.length; i++) {
          const q = ps[i], px = p.flip ? PL - q.x : q.x, py = p.flip ? PD - q.y : q.y;
          c.fillStyle = kitAt(p.kits[q.team]).shirt;
          c.fillRect(x + px / PL * w - d / 2, y + py / PD * h - d / 2, d, d);
          if (i === st.active[me]) { c.strokeStyle = YEL; c.lineWidth = 1; c.strokeRect(x + px / PL * w - d / 2 - 1, y + py / PD * h - d / 2 - 1, d + 2, d + 2); }
        }
        const b = st.ball, bx = p.flip ? PL - b.x : b.x, by = p.flip ? PD - b.y : b.y;
        c.fillStyle = '#fff'; c.fillRect(x + bx / PL * w - 1.5, y + by / PD * h - 1.5, 3, 3);
      }

      // --- pass aim line and active marker (use player positions on screen)
      const ps = st.players, act = st.active[me], aim = st.aim[me];
      const proj = (q, z, out) => {
        const vx = p.flip ? PL - q.x : q.x, vy = p.flip ? PD - q.y : q.y;
        worldToScreen(p.cam, vx, vy, z, out);
        out[0] = p.ox + out[0] * p.k; out[1] = p.oy + out[1] * p.k;
        return out;
      };
      const showLine = view.showAim !== false && aim >= 0 && ps[aim] && ps[act] && st.phase !== 'goal' && st.phase !== 'halftime' && st.phase !== 'fulltime';
      if (showLine) {
        const a = proj(ps[act], 0, sA), b = proj(ps[aim], 0, sB);
        const ay = a[1] - 7 * p.ks, by = b[1] - 7 * p.ks;
        c.strokeStyle = '#fff'; c.lineWidth = 2 * u; c.lineCap = 'round';
        c.setLineDash([0.1, 5 * u]); c.beginPath(); c.moveTo(a[0], ay); c.lineTo(b[0], by); c.stroke(); c.setLineDash([]);
        c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = 1.5 * u;
        c.beginPath(); c.ellipse(b[0], b[1] + 1 * p.ks, 8 * p.ks, 3.5 * p.ks, 0, 0, 6.2832); c.stroke();
      }
      // update "tired" latches
      for (let i = 0; i < ps.length && i < 10; i++) {
        const f = stamOf(ps[i]);
        if (f < 0.05) tired[i] = 1; else if (f > 0.25) tired[i] = 0;
      }
      const cell = Math.max(1, Math.round(p.ks));
      const over = st.phase !== 'fulltime' && st.phase !== 'halftime' && st.phase !== 'goal';
      if (ps[act] && st.phase !== 'fulltime') {
        const a = proj(ps[act], 0, sA);
        const x = a[0], y = a[1] - (19.5 + Math.sin(p.time * 8) * 1.2) * p.ks, s = 3.6 * p.ks;
        c.fillStyle = YEL; c.strokeStyle = '#000'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(x - s, y - s * 1.2); c.lineTo(x + s, y - s * 1.2); c.lineTo(x, y + s * 0.6); c.closePath(); c.fill(); c.stroke();
        if (over) { // energy bar above the marker
          const f = stamOf(ps[act]), flash = (f < 0.05 || tired[act] === 1) && (Math.floor(p.time * 5) & 1) === 1;
          pixBar(x, y - s * 1.2 - 1 * p.ks, 14, f, flash, cell);
        }
      }
      if (over) {
        // teammates that are sprinting get a small bar
        for (let i = 0; i < ps.length && i < 10; i++) {
          const q = ps[i];
          if (!q || q.team !== me || i === act || q.sprint !== true) continue;
          const a = proj(q, 0, sB), f = stamOf(q), flash = (f < 0.05 || tired[i] === 1) && (Math.floor(p.time * 5) & 1) === 1;
          pixBar(a[0], a[1] - 17.5 * p.ks, 10, f, flash, cell);
        }
        // pressing teammate: red chevron
        const pr = st.press && st.press[me];
        if (pr != null && pr >= 0 && ps[pr]) {
          const a = proj(ps[pr], 0, sB), bob = Math.sin(p.time * 9) * 0.9;
          const hasBar = ps[pr].sprint === true && ps[pr].team === me && pr !== act;
          chevron(a[0], a[1] - (hasBar ? 23.5 : 19.5 + bob) * p.ks, 2.4 * p.ks);
        }
      }

      this.banner(st, p);
    },

    banner(st, p) {
      const ph = st.phase, t = st.phaseTime || 0;
      let msg = null, sub = null, fill = YEL, ink = INK, tall = false, dim = 0, fade = 1;
      const sp = st.setPiece;
      const teamFill = () => { if (sp) { const k = kitAt(p.kits[sp.team]); fill = k.shirt; ink = inkFor(k.shirt); } };
      if (ph === 'kickoff') { msg = st.half === 3 ? 'GOLDEN GOAL' : 'KICK-OFF'; if (t > 2.2) msg = null; }
      else if (ph === 'throwin') { msg = 'THROW-IN'; teamFill(); }
      else if (ph === 'corner') { msg = 'CORNER'; teamFill(); }
      else if (ph === 'goalkick') { msg = 'GOAL KICK'; teamFill(); }
      else if (ph === 'goal') {
        msg = 'GOAL!'; tall = true;
        const lg = st.lastGoal;
        if (lg) {
          fill = kitAt(p.kits[lg.team]).shirt; ink = inkFor(fill);
          const sc = st.players[lg.scorer];
          const hl = st.halfLength || 1;
          const mn = lg.half === 3 ? 90 : Math.floor(Math.min(lg.clock, hl) / hl * 45) + (lg.half === 2 ? 45 : 0);
          sub = (sc ? 'NO. ' + sc.num + ' - ' : '') + (ORD[lg.half] || '') + ' HALF ' + mn + "'";
          sub = sub.replace(' HALF', lg.half === 3 ? '' : ' HALF');
        }
      }
      else if (ph === 'halftime') { msg = 'HALF TIME'; tall = true; dim = 0.45; sub = st.score[0] + ' - ' + st.score[1]; }
      else if (ph === 'fulltime') { msg = 'FULL TIME'; tall = true; dim = 0.55; sub = st.score[0] + ' - ' + st.score[1]; }
      if (!msg) return;
      if ((ph === 'throwin' || ph === 'corner' || ph === 'goalkick')) { if (t > 2.6) return; if (t > 2.2) fade = (2.6 - t) / 0.4; }
      if (ph === 'kickoff' && t > 1.8) fade = (2.2 - t) / 0.4;
      const u2 = u;
      if (dim) { c.fillStyle = `rgba(8,18,9,${dim})`; c.fillRect(0, 0, W, H); }
      const bh = (tall ? 88 : 44) * u2, by = H * (tall ? 0.2 : 0.2);
      const grow = Math.min(1, t / 0.14);
      const w = W * (1 - Math.pow(1 - grow, 3));
      c.globalAlpha = 0.93 * fade;
      c.fillStyle = fill; c.fillRect((W - w) / 2, by, w, bh);
      c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect((W - w) / 2, by + bh - 3 * u2, w, 3 * u2);
      c.globalAlpha = fade;
      if (grow >= 1) {
        const pulse = ph === 'goal' ? 1 + 0.05 * Math.sin(t * 14) : 1;
        const px = (tall ? 46 : 24) * u2 * pulse;
        text(msg, W / 2, by + (sub ? bh * 0.4 : bh / 2) + 1, px, ink);
        if (sub) text(sub, W / 2, by + bh * 0.8, 12 * u2, ink, 'center', 400);
      }
      c.globalAlpha = 1;
    },
  };
}
