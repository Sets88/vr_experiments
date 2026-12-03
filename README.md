# vr_experiments

A playground for experiments with [WebXR](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API): small VR games that run straight in the browser, in a headset or on a regular screen.

Everything is plain ES modules on top of [three.js](https://threejs.org/). There is no build step, no bundler, no `package.json` and no CDN — the repository is a static site that works as it is.

**Play online:** [Archers on GitHub Pages](https://sets88.github.io/vr_experiments/archers/)

## Games

| Game | Directory | What it is |
| --- | --- | --- |
| **Shoot** | [`shoot/`](shoot/) | A shooting gallery: gun down the shapes flying at you and dodge the walls with your body. |
| **Archers** | [`archers/`](archers/) | A random walled map, NPC archers that hunt you, and a bow you actually draw. Single player, co-op and duels. |

The root [`index.html`](index.html) is a launcher that lists them.

### Shoot

- Shapes fly at you down a corridor; hits from farther away and longer streaks score more.
- Red walls cannot be shot — step aside or crouch.
- Three lives, waves that keep getting faster.
- Five settings to play in: Park, Downtown, Moon, Canyon and Neon.

### Archers

- A new map and new scenery every game (day, sunset, moonlit night, snow, desert), four map sizes and four difficulty levels.
- Enemies that patrol, notice you only when facing you, lose you behind cover and search where they last saw you.
- An enemy roster that grows with the rounds: archers, brutes, grenadiers, flying harpies, snipers, shamans, rare champions, and two bosses that take turns.
- Destructible cover, explosive barrels, mines, special arrows (power, explosive, piercing, blinding, ice) and other loot.
- Special rounds: fog, night, headshots only, fragile walls, double loot.
- A roguelike layer: after every cleared round you pick one of three cards — stackable bonuses, one-of-a-kind perks, pacts with a price, and active skills that can be upgraded.
- **Multiplayer**: co-op for up to four players and one-on-one duels. Players connect to each other directly over WebRTC — there is no game server. A room is a four-character code or an invite link.

The full rules and controls are on each game's start screen.

## Running

WebXR needs a [secure context](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts), so the pages have to be served over HTTPS or from `localhost` — opening the files from disk will not work.

Serve the **repository root** with any static server, for example:

```sh
python3 -m http.server 8000
```

and open <http://localhost:8000/>.

The games reference the shared engine by relative paths (`../engine/...`), so serve the root rather than a single game directory. For the same reason the site can be hosted anywhere static, under any path prefix.

### In a headset

Open the page in the headset's browser and press **Enter VR**. The page has to reach the headset over HTTPS — host it on any static hosting with HTTPS, or, for a headset connected over USB with `adb`, forward the port so that `localhost` works inside the headset:

```sh
adb reverse tcp:8000 tcp:8000
```

### Without a headset

Every game has a **Play on screen** button: mouse and keyboard, no VR hardware needed. It is also the quickest way to try things out during development.

## Layout

```
index.html      launcher
engine/         shared code for all games
  js/           app shell, input, locomotion, fx, audio, 3D UI, hit tests, scenery, networking
  css/          base styles of the start screen
  vendor/       three.js and Trystero, vendored together with their licenses
shoot/          a game: index.html, js/, css/, assets/
archers/        a game: index.html, js/, css/, assets/
```

### Engine

`engine/` holds whatever more than one game needs:

| Module | Purpose |
| --- | --- |
| `app.js` | The skeleton of a WebXR game: renderer, scene, player rig with camera and two controllers, entering VR / playing on screen / pause, start overlay, main loop. |
| `input.js` | Keyboard state, pointer-lock mouse look, VR controller sticks. |
| `locomotion.js` | Moving around in VR: walk with the left stick, snap-turn with the right one. |
| `hit.js` | Allocation-free ray and segment tests against spheres, boxes and cylinders. |
| `fx.js` | Explosion particles, shot tracers, floating score text, damage flash. |
| `audio.js` | A WebAudio synth — every sound is built from tones and noise, there are no audio files. |
| `ui3d.js` | Canvas-textured panels and an in-world menu that works the same in a headset and on screen. |
| `scenery.js` | Gradient sky dome, stars, glow sprites. |
| `util.js` | Seeded random numbers, value noise, canvas textures and other helpers. |
| `net.js` | Serverless peer-to-peer networking over WebRTC: a reliable channel for game events and a fast one for poses. |

For multiplayer, peers find each other by room code through public Nostr relays (via [Trystero](https://github.com/dmotz/trystero)) and public STUN servers; after that the data flows directly between browsers. The networking module is only loaded once a player picks a multiplayer mode.

### Adding an experiment

1. Create a new directory next to the existing games with its own `index.html`.
2. Map `three` to the vendored copy with an import map and build on `createApp` from the engine:

   ```html
   <script type="importmap">
     { "imports": { "three": "../engine/vendor/three.module.js" } }
   </script>
   ```

   ```js
   import { createApp } from '../../engine/js/app.js';

   const app = createApp({
     canvas: document.getElementById('scene'),
     overlay: document.getElementById('overlay'),
     vrButton: document.getElementById('btn-vr'),
     desktopButton: document.getElementById('btn-desktop'),
     note: document.getElementById('xr-note'),
     hooks: {
       frame(dt, now) { /* game logic, called every frame */ },
       vrStart(session) {},
       vrEnd() {},
       desktop() {},
     },
   });
   ```

3. Keep all paths relative, and move anything reusable into `engine/` instead of copying it between games.
4. Add a card for the game to the root `index.html`.

`shoot/` is the smaller of the two games and the easier one to read as a starting point.

## Debugging

Add `?debug` to a game's URL to expose its internals on `window` — `window.vrShoot` or `window.vrArchers` (scene, game state, config and helper functions) — for poking around in the browser console.

## Notes

- These are experiments: things change often and nothing here is a stable API.

## Third-party code

- [three.js](https://threejs.org/) r187 — MIT, see [`engine/vendor/three.LICENSE`](engine/vendor/three.LICENSE)
- [Trystero](https://github.com/dmotz/trystero) 0.27.0 (Nostr strategy) — MIT, see [`engine/vendor/trystero.LICENSE`](engine/vendor/trystero.LICENSE)
