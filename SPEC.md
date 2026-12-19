# Calcetto Bello: implementation spec

This is the contract between modules. Code is plain ES modules (no build step, no npm deps at runtime), served from the repo root by GitHub Pages. Visual reference: `design/plan.html` (its inline script contains a working prototype of the pixel pitch renderer and sprites; reuse it).

## Files and owners

```
index.html               page shell, loads css + js/main.js (module) + vendor scripts
css/style.css            all UI styling
manifest.webmanifest, icons/
vendor/peerjs.min.js     global Peer          (already present)
vendor/qrcode.js         global qrcode         (already present)
vendor/jsQR.js           global jsQR           (already present, load lazily)
js/main.js               app glue: modes, loops, wiring             [lead]
js/sim/constants.js      shared numbers                             [lead]
js/sim/state.js          createMatch(config), snapshot pack/unpack  [lead]
js/sim/physics.js        movement, ball, collisions                 [lead]
js/sim/match.js          rules, phases, step(state, inputs, dt)     [lead]
js/sim/ai.js             AI for players not controlled by humans    [lead]
js/net/link.js           Link wrapper over RTCDataChannel           [lead]
js/net/peer.js           room-code connect via PeerJS               [lead]
js/net/manual.js         serverless offer/answer strings            [lead]
js/net/qrcodes.js        draw QR to canvas, scan QR from camera     [ui agent]
js/render/renderer.js    createRenderer(...)                        [render agent]
js/render/pitch.js, sprites.js, camera.js, hud.js, kits.js          [render agent]
js/input/controls.js     touch joystick + buttons + keyboard        [input agent]
js/audio.js              WebAudio chiptune SFX                      [input agent]
js/ui.js                 menus/screens (DOM)                        [ui agent]
tests/                   node tests for sim, playwright scripts     [lead]
```

## World coordinates

- Pitch: `x` 0..80 m (length, left to right), `y` 0..48 m (depth: 0 = far touchline, 48 = near touchline), `z` up in metres.
- Goals on the lines `x = 0` and `x = 80`, mouth `y` in 21..27, crossbar height 2.3.
- Penalty area: 12 m deep, y 12..36. Goal area: 4 m deep, y 18..30. Centre circle radius 6. Penalty spot 9 m.
- Team 0 = "home" (host), team 1 = "away" (guest or CPU). In half 1 team 0 attacks +x (towards x=80). Halves swap: `state.dir[team]` is +1 or -1.

## Match state (the object the renderer reads)

```js
state = {
  tick,                       // integer, sim steps since start
  phase,                      // 'kickoff' | 'play' | 'throwin' | 'corner' | 'goalkick' | 'goal' | 'halftime' | 'fulltime'
  phaseTime,                  // seconds spent in current phase
  half,                       // 1 | 2 | 3 (3 = golden goal)
  clock,                      // seconds elapsed in current half
  halfLength,                 // seconds per half
  score: [0, 0],
  dir: [1, -1],               // attack direction per team
  kits: [0, 1],               // indexes into KITS (render/kits.js)
  ball: { x, y, z, vx, vy, vz, owner },   // owner = player index or -1
  players: [                  // always 10: indexes 0-4 team 0, 5-9 team 1. index 0 and 5 are keepers
    { team, role, num, x, y, vx, vy, face, anim, animTime }
    // role: 'gk' | 'def' | 'fwd'; num: shirt number
    // face: +1 facing +x, -1 facing -x
    // anim: 'stand' | 'run' | 'kick' | 'throw' | 'up' | 'dive' | 'down'
    // animTime: seconds since anim started
  ],
  active: [i0, i1],           // player index each team's human/CPU currently controls
  aim: [i0, i1],              // pass-target player index or -1 (draw dotted line for own team)
  charge: [0, 0],             // shoot charge 0..1 per team (0 = not charging)
  setPiece: null | { team, x, y, kind },  // during throwin/corner/goalkick/kickoff
  lastGoal: null | { team, scorer, half, clock },
  stats: { shots: [0,0], poss: [0,0], corners: [0,0], passes: [0,0] },  // poss in ticks
  events: []                  // things that happened in the LAST step only: {type, ...}
                              // types: 'kick'(power 0..1), 'pass', 'bounce', 'post', 'goal'(team), 'whistle'(kind: 'start'|'half'|'end'|'out'), 'save', 'tackle', 'net'
}
```

Snapshots sent over the network are packed/unpacked by `js/sim/state.js`; after unpacking, the guest has an object of exactly this shape (events included), so the renderer never needs to know whether it is host or guest.

## Input (one per team, per step)

```js
input = { mx, my, pass, shoot }
// mx, my: joystick -1..1 in WORLD axes (mx>0 = towards +x, my>0 = towards near touchline +y)
// pass, shoot: booleans, true while the button is held
```

`controls.read()` returns screen-space values; `main.js` converts to world axes (and flips both signs when the view is flipped, see below).

## Views and flipping

Each phone shows its own team attacking to the right in half 1. The guest (team 1) uses `view.flip = true`: the renderer draws the world rotated 180 degrees (x' = 80 - x, y' = 48 - y), so the camera is on the opposite touchline. HUD text is never mirrored. main.js also flips joystick axes for that view.

## Renderer API (js/render/renderer.js)

```js
const r = createRenderer(container)   // creates and owns its canvases inside container (a positioned div filling the screen)
r.render(state, view, dt)             // draw one frame. dt = seconds since last frame (for camera smoothing / animation)
r.resize()                            // call on window resize/orientation change
// view = { flip: bool, myTeam: 0|1, ping: number|null, names: ['YOU','CPU'], showAim: true }
```

- World canvas: internal resolution 256 px wide, height chosen to match the screen aspect (about 112-130), scaled with `image-rendering: pixelated`. Pitch drawing, crowd, boards, goals with nets, corner flags, sprites, ball with shadow and height, as in the mockup.
- HUD canvas on top at device pixel resolution: score box with team colours, half + clock (`1ST 12'` style: show as minutes scaled to 45-min halves, i.e. displayed minute = floor(clock/halfLength*45) + (half==2?45:0)), ping, radar (top centre: all players as team-colour dots, ball white, camera window box), marker triangle above `state.active[view.myTeam]`, dotted pass line to `state.aim[myTeam]` when >= 0, phase banners: KICK-OFF, THROW-IN, CORNER, GOAL KICK, GOAL!, HALF TIME, FULL TIME, GOLDEN GOAL. Font: "Silkscreen" (Google Fonts, linked from index.html), fallback monospace.
- Camera: follows the ball with smoothing and look-ahead, clamped so it does not show far beyond the pitch ends. Use a perspective like the mockup (far touchline narrower).
- Sprites: 8x14 pixel art as in the mockup, palette-swapped by kit; run cycle of at least 2 frames driven by animTime/speed; keepers use the keeper kit of their team.
- Must hold 60 fps on a mid-range phone: draw the static pitch for the current camera position efficiently (e.g. precompute grass row tables, or cache a wide pre-rendered pitch canvas and blit the visible part with per-row scaling). Do not allocate per pixel per frame in JS objects.

## Controls API (js/input/controls.js)

```js
const c = createControls(container)   // builds DOM overlay: joystick bottom-left (floating: appears where the left-half touch starts), PASS and SHOOT buttons bottom-right
c.read()        // -> { mx, my, pass, shoot }   screen space: mx>0 right, my>0 down
c.setCharge(v)  // 0..1: draw power ring around SHOOT
c.setLabels({ pass: 'PASS'|'SWITCH'|'SHORT', shoot: 'SHOOT'|'TACKLE'|'LONG' })
c.show(bool)
```

Keyboard also works (desktop testing): arrows/WASD move, X or J = pass, Z or K or Space = shoot. Multi-touch must work (move and press buttons at the same time). Prevent scrolling/zoom/long-press menus. Optional haptic `navigator.vibrate(10)` on button press where supported.

## Audio API (js/audio.js)

```js
const a = createAudio()
a.unlock()          // call from a user gesture
a.play(events)      // state.events -> sounds (kick thud scaled by power, whistle, crowd cheer on goal, net swish, post clang, bounce)
a.setCrowd(level)   // 0..1 ambient crowd loop (procedural noise), level from game excitement
a.mute(bool)
```
All sounds synthesized with WebAudio, no audio files.

## UI API (js/ui.js)

DOM screens styled in css/style.css, pixel/retro look matching the mockup (Silkscreen font, red #e8423a / blue #2f6bff / yellow #ffd23f, dark stadium greens). Screens:
- `menu`: title CALCETTO BELLO, buttons Host match / Join match / Practice / How to play.
- `host`: room code tiles, QR code canvas (for serverless join), status line, settings (half length 2/3/5 min, your kit), Cancel. Two tabs or a toggle: "Room code" and "No internet (QR)". In QR mode it shows the offer QR, then a "Scan reply" button that opens the scanner.
- `join`: 4 letter code entry (auto uppercase, A-Z 0-9 without confusing chars), Join button, "Scan QR instead" button. In QR mode, after scanning it shows the answer QR for the host to scan.
- `practice`: difficulty (easy/normal/hard), half length, kit, Start.
- `howto`: controls explanation.
- `pause`: Resume / Quit (in-game overlay).
- `result`: final score, stats (shots, possession %, corners), Rematch / Menu.
- `rotate`: shown automatically when in portrait ("Rotate your phone").
- `toast(msg)`: short messages (connection lost, etc.).

```js
const ui = createUI(root, handlers)
// handlers: { onHost(settings), onJoin(code), onPractice(settings), onCancel(), onRematch(), onMenu(), onResume(), onQuitMatch(),
//             onHostQrMode(), onScanReply(text), onJoinQr(text) }
ui.show(name, data)   // data per screen, e.g. host: {code, status}, result: {score, stats, kits}
ui.setStatus(text)
ui.showOfferQR(text) / ui.showAnswerQR(text)   // render QR codes via js/net/qrcodes.js
ui.toast(text)
ui.hideAll()          // during play
```

QR helpers (js/net/qrcodes.js): `drawQR(canvas, text)` using global `qrcode` (type 0 = auto, error level 'L'); `scanQR(videoContainer) -> Promise<string>` opening the rear camera (getUserMedia), using `BarcodeDetector` when available, else lazily loading `vendor/jsQR.js`; `stopScan()`.

## Network

- Host-authoritative. Host runs `match.step` at 60 Hz with inputs [host local, latest guest input]. Sends a snapshot every 2nd step (30 Hz). Guest sends its input every frame (deduplicated: send on change, plus at least every 100 ms).
- Messages (JSON over the data channel): `{t:'hello', v:1}`, `{t:'cfg', ...}` (match config), `{t:'in', i:[mx,my,pass,shoot]}`, `{t:'s', s:<packed>}`, `{t:'ping', k}`, `{t:'pong', k}`, `{t:'rematch'}`, `{t:'pause', on}`, `{t:'bye'}`.
- Guest renders ~70 ms behind the newest snapshot, interpolating positions between the two surrounding snapshots; events are played once when a snapshot arrives.
- Room codes: 4 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; PeerJS id = `calcettobello-v1-<CODE>`. URL param `?peer=host:port` points PeerJS at a local server for tests.

## Shared conventions

- No frameworks. No external network requests except PeerJS signalling and Google Fonts.
- Everything must work when served from a sub-path (relative URLs only).
- Mobile first: landscape, 360-430 px tall viewports, notches (use env(safe-area-inset-*)).

## v1.1 additions: sprint, tackles, pressing

- Input gains `sprint` (bool, true while held): `input = { mx, my, pass, shoot, sprint }`. Controls: a SPRINT button (hold) and keyboard Shift or L. `controls.read()` returns `sprint`; `controls.setEnergy(v)` (0..1) draws a thin energy ring/bar on the SPRINT button; `controls.setLabels` also accepts `sprint` text.
- Every player has `stam` 0..1 (energy, packed in snapshots). Sprinting drains it (about 4 s from full); it regrows slowly while jogging and faster when walking or standing. Below 0.05 a player cannot sprint until it is back above 0.25 ("tired").
- Player `sprint` (bool, packed) is true while that player is sprinting (renderer: faster run cycle, small dust puffs optional).
- New animations (appended to the anim list): `'slide'` (slide tackle: player on the ground sliding feet first in the facing direction, about 0.45 s), `'poke'` (standing tackle: leg stretched forward, about 0.25 s). `'down'` remains "knocked over / getting up".
- Renderer: an energy bar for the player you control: a small pixel bar (green, yellow under 50 %, red under 25 %, flashing when tired) just above the yellow marker of `state.active[view.myTeam]`, and a larger bar labelled ENERGY in the HUD under the score/clock box. Also show a small bar above any player of your team who is sprinting.
- Pressing: while a human team has no ball and PASS is held longer than 0.25 s, one AI teammate (the nearest other outfield player) runs at the ball carrier too. `state.press` = [index or -1, index or -1] per team (packed); the renderer draws a small red chevron above a pressing teammate.

## v1.2 additions: settings

Settings are stored in localStorage key `cb.settings` (JSON; wrap access in try/catch) and edited on a new `settings` screen (menu button "Settings", also reachable from the pause screen). Shape and defaults:

```js
settings = {
  style: 'classic',      // player sprite style: 'classic' | 'detailed' | 'smooth'
  sound: true,
  vibration: true,
  controlSize: 'm',      // 's' | 'm' | 'l'
  leftHanded: false,     // swap: joystick on the right, buttons on the left
  radar: true,
  camera: 'close',       // 'close' | 'wide'
}
```

Renderer (js/render/renderer.js):
- `r.setOptions({ style, radar, camera })`: may be called at any time (also mid-match); takes effect next frame.
- Styles:
  - `classic`: the current 14x18 pixel sprites at world width 256 (unchanged look).
  - `detailed`: a high-detail 16-bit look (like modern pixel-art football sprite sheets): the world canvas is rendered at double resolution (width 512 for close, 640 for wide) so the pitch lines are finer, and players are redrawn at about 28x36 px with real detail: face (eye, eyebrow, nose/mouth hint), hair with highlight, shirt with folds/shading and a visible shirt number on the back/side, sleeves with cuffs, shorts with shading, socks with stripe, boots with highlight, keepers with big gloves; same pose list and animation timing as classic; same on-screen size as classic.
  - `smooth`: soft, rounded look: classic sprites upscaled to the double-resolution world with an edge-smoothing pixel-art scaler (e.g. Scale2x/EPX or xBR-like) plus gentle shading, and the world canvas shown with smoothing (CSS image-rendering: auto) so the whole scene looks soft.
- `camera: 'wide'` shows more pitch (world width x1.25), `close` is the current framing.
- `radar: false` hides the radar.
- Export `drawStylePreview(canvas, style, kitIndex)` from renderer.js: draws a small strip (stand, run, kick, slide, keeper dive) in that style for the settings screen preview.

Controls (js/input/controls.js):
- `c.setLayout({ size: 's'|'m'|'l', leftHanded: bool, vibration: bool })`: size scales the buttons and stick radius (s = 0.85, m = 1, l = 1.2); leftHanded mirrors the layout (floating joystick zone on the right 45 %, buttons bottom-left); vibration false disables navigator.vibrate.

UI (js/ui.js):
- New `settings` screen with segmented controls for each setting and a live preview canvas for the player style (calls `drawStylePreview` imported from './render/renderer.js'). Every change calls `handlers.onSettingsChange(fullSettingsObject)` immediately and saves to localStorage. `createUI` returns `getAppSettings()`.
- Menu gets a "Settings" button; pause screen gets a "Settings" button that returns to pause on Back.
- The existing menu sound toggle stays in sync with `settings.sound`.

## v1.4 additions: penalty shootout mode

A second game mode next to the normal match: a penalty shootout. Playable online (host/guest, room code or QR, exactly like a match) and vs CPU (practice). The two sides alternate: on each kick one side is the STRIKER and the other the KEEPER; each phone shows its own role's camera.

### Shootout state `P` (js/pen/shootout.js, plain JSON, host sends it to the guest as-is)

World for the penalty view (metres): goal line at d = 0, goal mouth x in -3..3 (x = lateral, +x = right as seen by the striker looking at the goal), crossbar height 2.3 (y = height), penalty spot at d = 9 (SPOT), x = 0.

```js
P = {
  game: 'pen',
  kicks: 5,                 // 3 | 5 | 10 kicks each before sudden death
  kits: [k0, k1],           // kit indices (js/render/kits.js)
  humans: [bool, bool], difficulty: 'easy'|'normal'|'hard',
  turn: 0,                  // overall kick index (0-based)
  shooter: 0,               // team taking this kick; keeper team = 1 - shooter. Team 0 shoots first, then alternate.
  log: [[], []],            // per team: array of booleans (true = scored) of kicks taken, in order
  score: [0, 0],
  sudden: false,            // true once in sudden death
  phase: 'intro' | 'aim' | 'runup' | 'flight' | 'result' | 'over',
  t: 0,                     // seconds in the current phase
  clock: 8,                 // aim phase shot clock, seconds left
  aim: { x: 0, y: 1.1 },    // striker's aim point on the goal plane (may be outside the goal); ONLY the striker's view may draw it
  power: 0, charging: false,// striker power 0..1 (only the striker's view draws the power bar)
  kp: { x: 0, pose: 'ready', dir: 0, dy: 1, dt: 0 },
      // keeper on the goal line (d = 0.4). pose: 'ready' | 'dive' | 'jump' | 'down' | 'celebrate' | 'sad'
      // dir: dive side -1 | 0 | 1 in world x (0 = jump straight up), dy: target height of the dive (0.4 low, 1.1 mid, 1.9 high),
      // dt: seconds since the dive/jump started (dive reaches full stretch at 0.4 s, lands 'down' after 0.8 s)
  st: { x: -0.8, d: 11.5, pose: 'stand' },
      // striker. pose: 'stand' | 'run' | 'kick' | 'celebrate' | 'sad'; runs from d = 11.5 to the ball (d = SPOT + 0.5) during 'runup'
  ball: { x: 0, y: 0.11, d: 9, spin: 0 },   // y = height of the ball centre
  outcome: null | 'goal' | 'save' | 'miss' | 'post' | 'bar',
  winner: -1,               // set in 'over'
  events: [],               // per step, for audio: 'whistle' 'kick' 'save' 'goal' 'net' 'post' 'bounce'
}
```

Phases: intro (1.4 s: banner "KICK n", whose turn) → aim (striker aims, keeper may shuffle along the line and may dive early) → runup (0.5 s) → flight (0.4–1.0 s depending on power) → result (2.4 s: "GOAL!", "SAVED!", "MISS!", "POST!") → next intro, or 'over' when decided (shows the result screen after 2.5 s).

### Inputs (sim side, world space)
`inputs[team] = { ax, ay, btn }`: ax -1..1 lateral in world x, ay -1..1 (up = +), btn = SHOOT/DIVE button held. The client converts from screen space: in the keeper view the screen is mirrored, so ax = -joystickX; in both views ay = -joystickY.

### Views and renderer (js/pen/render.js)
`createPenRenderer(container)` → `{ render(P, view, dt), resize(), setOptions({ style }), destroy() }`, same container/canvas conventions as js/render/renderer.js (low-res pixel world canvas scaled up crisp + a full-res HUD canvas on top; it creates its own canvases and only shows them while used: main.js calls `show(true|false)` too, so also export `show(b)` on the returned object).
`view = { me: 0|1, names: ['YOU', 'CPU'], online: bool }`. Role: `P.shooter === view.me` → STRIKER camera, else KEEPER camera.
- STRIKER camera: behind and above the ball looking at the goal (camera at x 0, height ~1.7, d ≈ SPOT + 4.5): goal with net and posts big in the middle, keeper in front of it (seen from the FRONT), crowd/stands and ad boards behind the goal, grass stripes and penalty box lines in perspective, striker seen from BEHIND running up to the ball (lower part of the screen). Draws the aim reticle and the power bar.
- KEEPER camera: from behind the keeper/goal looking out at the pitch (camera at x 0, height ~1.9, d ≈ -2.5, looking towards +d): the keeper seen from BEHIND in the foreground (net/posts framing the screen), the striker seen from the FRONT at the spot running up, the ball, the pitch and the far stands. World +x appears on the screen's LEFT (mirror). Never draws the aim reticle or power.
- Perspective projection of world points (x, y, d); ball size and shadow scale with depth; the ball in flight grows (striker view: shrinks) correctly.
- Sprites: new front and back view pixel sprites of the striker (stand, run cycle, kick, celebrate, sad) and keeper (ready crouch with arms out, shuffle, dive left/right at low/mid/high (stretch pose rotated), jump, down lying, celebrate, sad), in team kits (shirt/shorts/socks colours from kits.js; keeper uses the keeper colours of kits.js like the match renderer does). Size: the keeper in the striker view about 1/3 of the screen height; same pixel art spirit as the match sprites. setOptions({style}) may simply pick pixel size (classic = crisp low res, detailed = 2x resolution with extra detail if feasible, smooth = smoothed display); at minimum classic must look good.
- HUD (full-res canvas, Silkscreen font like the rest of the game): top centre shootout board: the two teams (names + kit colour chip) each with a row of kick markers (empty circle = to take, green ● = scored, red ✕ = missed; in sudden death show the last 5); role banner at the start of each kick ("YOU SHOOT" / "YOU SAVE" / "CPU SHOOTS"…, 'KICK n', 'SUDDEN DEATH'); big outcome text in result ("GOAL!", "SAVED!", "MISS!", "POST!"); striker: shot clock, aim reticle (pixel crosshair) and a vertical power bar while charging (zone above 0.85 shown red = risk of going over); keeper: short hint "◀ ▶ + DIVE".

### Shootout rules (js/pen/shootout.js)
`createShootout(cfg)`, `stepShootout(P, inputs, dt)` (fixed DT like the match). Decided as soon as one team cannot catch up within the regulation kicks; if level after both took `kicks`, sudden death (after each pair of kicks, decided if the scores differ).

### Menu (js/ui.js)
- Menu gets a mode switch MATCH | PENALTIES (segmented control, remembered in localStorage 'cb.mode'). Host and Practice use the selected mode; the host and practice screens show "Kicks: 3 / 5 / 10" (default 5) instead of the match length when mode is penalties. `handlers.onHost(settings)` and `handlers.onPractice(cfg)` receive `mode: 'match'|'pen'` and `kicks` in addition to what they get today (and `onSettings` too).
- Result screen: `ui.show('result', data)` where for penalties `data = { mode: 'pen', score:[mine, theirs], kits, names:['YOU','CPU'|'RIVAL'], log: [myLog, theirLog], sudden }`: shows the shootout score and both rows of kick markers instead of match stats.
- How to play gets a short penalties section.

### Controls (js/input/controls.js)
`controls.setButtons({ pass: bool, shoot: bool, sprint: bool })` shows/hides each button (hidden buttons must not capture touches and read as not pressed). In penalties main.js shows only SHOOT (label 'SHOOT' or 'DIVE').
