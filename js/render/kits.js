// Team kits and helpers. Colours are CSS hex strings.
export const KITS = [
  { name: 'RED',    shirt: '#e8423a', shade: '#a8231d', shorts: '#ffffff', socks: '#e8423a', gkShirt: '#ffd23f', gkShade: '#c79a12' },
  { name: 'BLUE',   shirt: '#2f6bff', shade: '#1b3fa8', shorts: '#14204a', socks: '#ffffff', gkShirt: '#3ad07a', gkShade: '#1f8a4c' },
  { name: 'WHITE',  shirt: '#f4f4f4', shade: '#b4bac6', shorts: '#14204a', socks: '#f4f4f4', gkShirt: '#8a4fd0', gkShade: '#5a2f96' },
  { name: 'YELLOW', shirt: '#ffd23f', shade: '#c79a12', shorts: '#14204a', socks: '#ffd23f', gkShirt: '#e8423a', gkShade: '#a8231d' },
  { name: 'GREEN',  shirt: '#3ad07a', shade: '#1f8a4c', shorts: '#ffffff', socks: '#3ad07a', gkShirt: '#ff8a1f', gkShade: '#c4600c' },
  { name: 'BLACK',  shirt: '#34343c', shade: '#18181d', shorts: '#34343c', socks: '#34343c', gkShirt: '#3ad0c8', gkShade: '#1f8a84' },
  { name: 'ORANGE', shirt: '#ff8a1f', shade: '#c4600c', shorts: '#ffffff', socks: '#ff8a1f', gkShirt: '#2f6bff', gkShade: '#1b3fa8' },
  { name: 'SKY',    shirt: '#6cc4ff', shade: '#3b8fcc', shorts: '#ffffff', socks: '#6cc4ff', gkShirt: '#e8423a', gkShade: '#a8231d' },
];

export function hexToRgb(h) {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function dist(a, b) {
  const p = hexToRgb(a), q = hexToRgb(b);
  const dr = p[0] - q[0], dg = p[1] - q[1], db = p[2] - q[2];
  return Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db);
}

export function kitAt(i) { return KITS[((i | 0) % KITS.length + KITS.length) % KITS.length]; }

// Text colour readable on a given background.
export function inkFor(bg) {
  const [r, g, b] = hexToRgb(bg);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#10201a' : '#ffffff';
}

// If `mine` and `other` look alike return a kit index for `other` that contrasts with `mine`.
export function contrastingKit(mine, other) {
  if (dist(kitAt(mine).shirt, kitAt(other).shirt) > 150 && mine !== other) return other;
  let best = other, bd = -1;
  for (let i = 0; i < KITS.length; i++) {
    if (i === mine) continue;
    const d = dist(KITS[mine].shirt, KITS[i].shirt) + (i === other ? 40 : 0);
    if (d > bd) { bd = d; best = i; }
  }
  return best;
}

// Resolve the two kit indexes actually drawn (team 1 changes if clashing with team 0).
export function resolveKits(kits, out = [0, 1]) {
  out[0] = kits[0] | 0;
  out[1] = contrastingKit(out[0], kits[1] | 0);
  return out;
}
