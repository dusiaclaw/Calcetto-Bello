# Calcetto Bello 1.6.1

Retro pixel-art 5-a-side football for two phones. "Calcetto" is Italian for 5-a-side football.

## Play

Play at: https://dusiaclaw.github.io/Calcetto-Bello/

## Features

- 5 v 5 matches, with computer keepers and computer teammates
- Side-on broadcast camera with a radar at the top of the screen
- Throw-ins, corners and goal kicks
- Golden goal
- Practice against the computer on easy, normal or hard
- Two phones online with a 4-letter room code (PeerJS for signalling, then a direct WebRTC connection)
- Two phones offline with QR codes, on the same WiFi
- Installable as an app (web app manifest)
- Synthesized chiptune sounds, made with WebAudio (no audio files)

## How to play

### Two phones, online

1. On the first phone, tap **Host match** and share the 4-letter code shown.
2. On the second phone, tap **Join match** and type the code.

### Two phones, no internet (QR)

1. On the host phone, tap **Host match**, then choose the **No internet (QR)** tab. The host phone shows a QR code.
2. On the guest phone, tap **Join match**, then **Scan QR instead**, and scan the host's code. The guest phone then shows a reply QR code.
3. On the host phone, tap **Scan reply** and scan the guest's reply code.

### Controls

| Control | Action |
| --- | --- |
| Joystick (left thumb) | Move. |
| SPRINT (hold) | Run faster. Uses energy, shown as a ring on the button and a bar in the HUD; it refills when you slow down. An empty bar leaves you tired for a moment. |
| PASS (tap) | With the ball: pass to the teammate the stick points at. Without the ball: switch player. |
| PRESS (hold PASS without the ball) | A teammate presses the ball carrier with you. |
| SHOOT (hold, then release) | With the ball: a short hold gives a low drive, a full hold gives a chip. |
| TACKLE (SHOOT without the ball) | Standing poke tackle. While sprinting: slide tackle, stronger but a miss leaves you on the ground. |
| Set pieces: PASS / SHOOT | PASS is a short ball, SHOOT is a long ball. |

Keyboard:

| Key | Action |
| --- | --- |
| Arrow keys or WASD | Move |
| X or J | Pass |
| Z, K or Space | Shoot / tackle |
| Shift or L | Sprint |
| P or Esc | Pause |

## Penalty shootout

Switch the menu from **MATCH** to **PENALTIES**, then Host, Join or Practice as usual. Choose 3, 5 or 10 kicks each; if it is level after that, it goes to sudden death.

The two players take turns: one shoots, the other saves, then they swap. Each phone shows its own camera: the striker sees the goal from behind the ball, the keeper looks out from the goal line.

- **Striker:** move the target with the joystick, hold **SHOOT** for power and release. Too much power can send it over the bar. You have 8 seconds.
- **Keeper:** move along the line with the joystick. Hold **DIVE** to charge, then release while holding a direction (left/right, up for high, down for low). Release in the green zone of the DIVE bar for a **PERFECT** dive: faster, longer and with bigger hands. Too little or too much charge gives a slow, short dive. Start charging during the run-up. Dive too early and the striker can see which way you went.

## Settings

Open **Settings** from the menu or the pause screen. Choices are saved on the phone.

- **Player style:** Classic (chunky pixels), Detailed (16-bit style with faces, shirt numbers and keeper gloves) or Smooth (soft, rounded look).
- **Sound** and **Vibration** on/off.
- **Controls size** S / M / L, and **Left-handed** layout (joystick on the right).
- **Radar** on/off, and **Camera** Close or Wide.
- **Check for updates:** downloads the newest version if there is one. The game also checks quietly a few seconds after starting.

## Connection tips

- Phones on the same WiFi are the most reliable connection.
- Some mobile networks and guest WiFi networks block direct connections.
- Room codes use the free PeerJS cloud server for signalling.

## Run locally

Serve the folder with a web server. The game does not work from `file://`.

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000

Tests:

```sh
node tests/sim.test.mjs      # simulation: full CPU matches, set pieces, snapshot packing
node tests/e2e.cjs           # browser (Playwright): practice + two connected pages; needs the server on port 8130
```

Development pages are in `dev/`: `render-test.html`, `controls-test.html` and `ui-test.html`.

## Deploy

The game is hosted with GitHub Pages. There is no build step.

1. Go to Settings > Pages.
2. Under Build and deployment, choose Deploy from a branch.
3. Select the `main` branch and the `/ (root)` folder.

To release a new version, change the number in `version.json`, `js/main.js`, `js/ui.js` and the README title, then run `node tests/version.test.mjs`. Players get it with **Settings → Check for updates**.

## Project layout

```
index.html             Page shell
manifest.webmanifest   Web app manifest (installable app)
js/sim/                Match rules, physics, state and computer AI
js/render/             Pixel pitch, sprites, camera, HUD and kits
js/net/                Connections: PeerJS rooms, manual QR offers, data link, QR tools
js/input/              Touch joystick, buttons and keyboard
js/audio.js            WebAudio chiptune sound effects
js/ui.js               Menus and screens (DOM)
js/main.js             App glue: modes, game loop and wiring
css/                   Styling
vendor/                Third-party libraries (see Credits)
icons/                 App icons
dev/                   Development test pages
tests/                 Simulation tests and a browser end-to-end test
design/                Design plan and mockups
SPEC.md                Module contracts (state shape, APIs)
```

## Credits and licences

Third-party libraries, included in `vendor/`:

- PeerJS 1.5.5, MIT licence
- qrcode-generator 2.0.4 by Kazuhiko Arase, MIT licence
- jsQR 1.4.0, Apache-2.0 licence

Game code: GNU General Public License v3.0 (GPL-3.0). See the `LICENSE` file.
