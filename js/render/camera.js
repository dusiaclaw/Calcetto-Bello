// Geometry and camera. All coordinates here are VIEW coordinates (already flipped if view.flip).
export const VW = 256, PL = 80, PD = 48, PPM = 7.6;
export const CAM_MIN = 14, CAM_MAX = 66;
export const geo = { VW, VH: 118, PL, PD, PPM, TOP: 32, BOT: 113, roofEnd: 5, crowdEnd: 21, boardEnd: 27 };

export function heightFor(screenW, screenH) {
  const h = Math.round(VW * screenH / Math.max(1, screenW));
  return Math.max(100, Math.min(140, h));
}

export function setHeight(vh) {
  const f = vh / 118;
  geo.VH = vh;
  geo.TOP = Math.round(32 * f);
  geo.BOT = Math.round(113 * f);
  geo.roofEnd = Math.round(5 * f);
  geo.crowdEnd = Math.round(21 * f);
  geo.boardEnd = Math.round(27 * f);
}

export const SC = wy => 0.58 + 0.42 * wy / PD;

// World (view coords) -> world-canvas pixel. Writes into out (reused) and returns it.
export function worldToScreen(cam, wx, wy, z = 0, out = [0, 0]) {
  const s = SC(wy);
  out[0] = Math.round(VW / 2 + (wx - cam) * PPM * s);
  out[1] = Math.round(geo.TOP + (geo.BOT - geo.TOP) * wy / PD - z * PPM * s * 0.95);
  return out;
}

export function createCamera() {
  return {
    x: 40, look: 0, init: false,
    update(bx, bvx, dt) {
      dt = Math.min(0.1, Math.max(0, dt));
      if (!this.init) { this.x = Math.min(CAM_MAX, Math.max(CAM_MIN, bx)); this.init = true; this.look = 0; return this.x; }
      const lt = Math.max(-9, Math.min(9, bvx * 0.5));
      this.look += (lt - this.look) * (1 - Math.exp(-dt * 2.5));
      const target = Math.min(CAM_MAX, Math.max(CAM_MIN, bx + this.look));
      const d = target - this.x;
      const rate = 4.5 + Math.min(10, Math.abs(d) * 0.5);
      this.x += d * (1 - Math.exp(-dt * rate));
      return this.x;
    },
    snap() { this.init = false; },
  };
}
