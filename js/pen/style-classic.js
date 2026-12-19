// CLASSIC penalty look: chunky retro pixel art. Low-res world (~210 px wide, integer-scaled, crisp), few flat colours,
// static pixel-noise crowd, plain boards, simple sprites. No animated extras. The cheapest style to draw.
import { bakeBackground, drawGoalStriker, drawGoalKeeperFg } from './scene.js';
import { drawRasterActors, pixelShadow } from './actors.js';

const OPT = { hi: false, S: 1, shadow: pixelShadow };

export const classic = {
  name: 'classic',
  layout(W, H) {
    const k = Math.max(2, Math.round(W / 224));       // integer upscale: every world pixel is a k x k block
    return { VW: Math.ceil(W / k), VH: Math.ceil(H / k), k, css: 'pixelated' };
  },
  bake(role, cam, VW, VH) {
    const bg = document.createElement('canvas'); bg.width = VW; bg.height = VH;
    const g = bg.getContext('2d');
    const buf = bakeBackground(cam, VW, VH, 1, { flat: true });
    const im = g.createImageData(VW, VH); new Uint32Array(im.data.buffer).set(buf); g.putImageData(im, 0, 0);
    let fg = null;
    if (role === 'st') drawGoalStriker(g, cam, VW, VH, 1, { flat: true });
    else { fg = document.createElement('canvas'); fg.width = VW; fg.height = VH; drawGoalKeeperFg(fg.getContext('2d'), cam, VW, VH, 1, { flat: true }); }
    return { bg, fg, cam };
  },
  draw(g, sc) {
    g.imageSmoothingEnabled = false;
    g.drawImage(sc.bk.bg, 0, 0);
    drawRasterActors(g, sc, OPT);
    if (sc.bk.fg) g.drawImage(sc.bk.fg, 0, 0);
  },
};
