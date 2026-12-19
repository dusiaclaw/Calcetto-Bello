// Geometry and camera. All coordinates here are VIEW coordinates (already flipped if view.flip).
export const PL = 80, PD = 48, PPM = 7.6;
// View width in world-canvas pixels (live binding: updated by setGeometry). Classic: 256.
export let VW = 256;
export const CAM_MIN = 14, CAM_MAX = 66; // classic clamp range; widened by the extra visible half-width in wide mode
export const geo = {
  VW: 256, VH: 118, PL, PD, PPM, TOP: 32, BOT: 113, roofEnd: 5, crowdEnd: 21, boardEnd: 27,
  S: 1,          // resolution scale of the world canvas (1 classic, 2 detailed/smooth)
  PPS: PPM,      // pixels per metre at the near line = PPM * S
  LW: 256, LH: 118, f: 1, // logical (classic pixel) width/height and vertical stretch factor
  halfM: 256 / 2 / PPM,   // half visible pitch width in metres
  rev: 0,
};

// Height (logical px) of the classic view for a screen of this size.
export function heightFor(screenW, screenH, lw = 256) {
  const h = Math.round(lw * screenH / Math.max(1, screenW));
  return Math.max(100, Math.min(140, h));
}

// Configure the world canvas geometry.
//  wide: 1 or 1.25 (more pitch visible), S: 1 or 2 (canvas resolution), screenW/H: container size in css px.
export function setGeometry(wide, S, screenW, screenH) {
  const LW = Math.round(256 * wide);
  const hc = heightFor(screenW, screenH);                     // classic framing height
  const LH = wide > 1 ? Math.max(hc, Math.round(LW * screenH / Math.max(1, screenW))) : hc;
  const f = hc / 118, extra = LH - hc, ex1 = Math.round(extra * 0.4);
  geo.S = S; geo.LW = LW; geo.LH = LH; geo.f = f;
  geo.VW = VW = LW * S; geo.VH = LH * S; geo.PPS = PPM * S;
  geo.TOP = (Math.round(32 * f) + ex1) * S;
  geo.BOT = (Math.round(113 * f) + ex1) * S;
  geo.roofEnd = Math.round(5 * f) * S;
  geo.crowdEnd = (Math.round(21 * f) + ex1) * S;
  geo.boardEnd = (Math.round(27 * f) + ex1) * S;
  geo.halfM = LW / 2 / PPM;
  geo.rev++;
}

export const SC = wy => 0.58 + 0.42 * wy / PD;

// World (view coords) -> world-canvas pixel. Writes into out (reused) and returns it.
export function worldToScreen(cam, wx, wy, z = 0, out = [0, 0]) {
  const s = SC(wy), pps = geo.PPS;
  out[0] = Math.round(VW / 2 + (wx - cam) * pps * s);
  out[1] = Math.round(geo.TOP + (geo.BOT - geo.TOP) * wy / PD - z * pps * s * 0.95);
  return out;
}

export function createCamera() {
  return {
    x: 40, look: 0, init: false,
    update(bx, bvx, dt) {
      dt = Math.min(0.1, Math.max(0, dt));
      const extra = geo.halfM - 256 / 2 / PPM, lo = CAM_MIN + extra, hi = CAM_MAX - extra; // classic: 14 .. 66
      if (!this.init) { this.x = Math.min(hi, Math.max(lo, bx)); this.init = true; this.look = 0; return this.x; }
      const lt = Math.max(-9, Math.min(9, bvx * 0.5));
      this.look += (lt - this.look) * (1 - Math.exp(-dt * 2.5));
      const target = Math.min(hi, Math.max(lo, bx + this.look));
      const d = target - this.x;
      const rate = 4.5 + Math.min(10, Math.abs(d) * 0.5);
      this.x += d * (1 - Math.exp(-dt * rate));
      return this.x;
    },
    snap() { this.init = false; },
  };
}
