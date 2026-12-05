# vr_experiments

### ▶ Play online: [sets88.github.io/vr_experiments](https://sets88.github.io/vr_experiments/)

A playground for experiments with [WebXR](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API): small VR games that run straight in the browser, in a headset or on a regular screen.

To play in VR, open the page in a browser that supports WebXR — see [In a headset](#in-a-headset). On a Steam Frame with the latest stable OS, for example, that means installing Chromium.

Everything is plain ES modules on top of [three.js](https://threejs.org/). There is no build step, no bundler, no `package.json` and no CDN — the repository is a static site that works as it is.

## Games

| Game | Directory | What it is |
| --- | --- | --- |
| **Shoot** | [`shoot/`](shoot/) | A shooting gallery: gun down the shapes flying at you and dodge the walls with your body. |
| **Archers** | [`archers/`](archers/) | A random walled map, NPC archers that hunt you, and a bow you actually draw. Single player, co-op and duels. |
| **Ping-Pong** | [`pingpong/`](pingpong/) | Table tennis: a racket in one hand, the ball in the other, a simulated ball and an opponent from beginner to pro. |
| **Billiards** | [`billiards/`](billiards/) | Pool: a cue in one hand, a bridge with the other, 8-ball, 9-ball and free play against an opponent who takes his turns. |
| **Boxing** | [`boxing/`](boxing/) | A boxer's career: real punches and guards in the ring, purses, gear that wears out, and 58 tournaments from a free backyard bout to the world title. |
| **Bunker** | [`bunker/`](bunker/) | A shooter through generated floors of corridors and rooms: keys and locked doors, crowds of guards, disposable guns reloaded by hand — magazine out, magazine in, rack. |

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

### Ping-Pong

- A racket in one hand and the ball in the other: toss the ball and serve. In a headset the racket hits the ball physically — its speed and angle at contact set the pace and the spin.
- The ball is simulated: gravity, air drag, the Magnus force that bends a spinning ball, friction and spin transfer on every bounce, a net with a top cord.
- Two modes. **Free serve**: you serve every ball and the opponent returns it. **Match**: the full rules — legal serves, lets, two serves each, games to 11 with a two-point lead, a single game or best of 3 / 5.
- Five opponents from Beginner to Pro. They differ in footwork, reaction, placement, pace and how well they read your spin; the Pro serves with heavy backspin and sidespin.
- Four places to play: an apartment (with walls and a ceiling the ball bounces off), a beach, a forest glade and a tournament arena with a crowd.
- A frame counter under the scoreboard, in a headset too (a checkbox on the start screen, or `?fps` in the address): frame rate, frame time, draw calls, skipped frames.

### Billiards

- A pool table, a cue in one hand and the other hand as a bridge: rest it on the table (or hold its trigger) and the cue lies on it, sliding back and forth along the line through both hands. The cue-hand trigger freezes the aim line so that only the stroke is left.
- No need to hold the bridge in the air: the free hand's grip pins it to its spot on the table, and while the button is held the world follows the real hand. Carry the controller to a real desk or a chair back, rest it there, and the support is where the bridge was — height included.
- The shot is physical: the tip has to reach the cue ball, the speed of the stroke is the power, and the point of contact is the spin — above centre for follow, below for draw, to the side for english. Too far from the centre is a miscue.
- The balls are simulated: sliding that turns into rolling, spin carried through a collision, english that changes the rebound off a cushion, pocket jaws that can rattle a ball out.
- Three games. **8-Ball**: solids against stripes, then the black. **9-Ball**: always hit the lowest ball first, the 9 wins. **Free play**: any ball counts, first to 8.
- You and the opponent take turns: pot a ball that counts and shoot again, miss and he comes to the table. A potted cue ball, no contact or a wrong first ball is a foul and gives the other side ball in hand.
- Four opponents from Beginner to Pro. They walk round the table, pick a shot by geometry, check it in their head against the same physics, and miss by as much as their level allows.
- Three rooms: a pub, a neon night club and a daylight loft.

### Boxing

- A career. It starts with nothing and four free tournaments that pay a little. The other 54 have an entry fee: every bout won pays a purse, and winning the whole tournament returns the fee with something on top. Lose a bout and you are out — the fee is gone.
- Ten tiers, from an open mat to the world title. The dearer the tournament, the faster and stronger its boxers, with more health, more stamina and a tighter guard — but every one is of a type with its own strong and weak side (a slugger hits hard and tires, an out-boxer is quick with a weak body, a defender hardly opens up and hardly attacks), shown on the card before the bout.
- Gear: gloves, hand wraps, a shirt, trunks, a mouthguard, boots, a towel and nutrition, five grades each. Each gives a little — punch damage, stamina per punch, damage taken to the head or the body, recovery between rounds, health. It wears out with every bout, much faster in a lost one, and below half condition the bonus fades: repair it or buy a better one.
- Everything bought stays in the bag, each item with its own condition, and only what is worn wears out. A cheap tournament can be fought in cheap gear to spare the good set: the shop puts on a single item or, with one button, the best of what is owned up to a chosen grade (or nothing at all).
- The fight is first person. In a headset the gloves are on your hands and you punch for real. The power of a punch is measured from the hand: its speed at the moment of contact times the run-up — how far it travelled towards the target in one motion. A real swing hurts; a tap or a shake of the controller at his face is only a touch. The gloves do not pass through the opponent — they stop on his head, body, arms and gloves.
- Fast swings cost stamina, and so does holding his punches on your guard. Run out of it and you are out of breath: the gloves crawl after your hands and hardly hurt until about a third of it is back.
- He keeps his gloves between your hands and his head or body. A punch into his guard does no damage and only costs him some stamina; a punch that gets past it hurts, and a strong one leaves a bruise where it landed.
- He spends stamina on attacks — a single punch or a combination, each with a visible wind-up. Keep your gloves between his punches and your head or body, or move your head out of the way. A punch that catches him mid-attack is a counter and does more.
- Rounds, a referee's count, knockdowns (raise both gloves to get up; three in a bout stop it), knockouts and a judges' decision if both are still standing.
- The opponent looks different every time: build, skin, hair, beard, tattoos, shirt or none, trunks, gloves and boots, orthodox or southpaw.
- Six venues that go with the level of the tournament: a backyard, an old gym, a basement, a school hall, a night club and an arena.
- The whole career — tournaments, the opponent's card, the shop, the result of a bout — is one screen in the ring, clicked with a controller ray or the mouse.
- Up to eight boxers, each with a career of his own, saved in the browser after every bout and every purchase. The start screen picks one, adds a new one (the name is already filled in, so nothing has to be typed in a headset) or deletes one.

### Bunker

- Every floor is generated: corridors and small rooms behind doors, crates, pillars, explosive barrels, lamps that light some places and leave others dark. The way out is the lift behind the green EXIT door; the next floor is bigger, with more guards who are tougher, faster and quicker to shoot.
- Locked doors and keys in a fixed order: the red key is always reachable from the start, the blue one lies behind the red door, the yellow one behind the blue door. The generator builds the floor so that this holds, and checks it by walking the floor the way a player would.
- Ten kinds of enemies: guards with pistols, riflemen, shotgunners, machine gunners, grenadiers, snipers with an aiming beam, brutes, dogs, and deeper down plasma troopers and rocketeers. They stand still until they see you or hear a shot, then come through the doors after you.
- You start with a knife and a pistol with one spare magazine. The pistol is the only weapon you keep; a rifle, a shotgun, a machine gun, a grenade launcher, a plasma rifle or a railgun comes with one or a few magazines and is thrown away once it is empty. Picking up one you already carry adds its rounds.
- Reloading is done by hand. A shot needs a round in the chamber: pull the empty magazine out, take a new one from over your shoulder (a trail of green lights runs from your free hand to the place, and the controller ticks when the hand is there), bring it to the green ghost that shows where it goes, and rack the weapon — until you do, it only clicks and the charging handle glows red. On a screen <kbd>R</kbd> plays the same steps.
- Two-handed weapons are wild in one hand: the barrel wanders, and every shot throws the muzzle far up, where it stays for a couple of seconds, so a burst goes into the ceiling. Take the fore-end with the other hand and the weapon aims along the line of both hands and holds still.
- Health in four sizes (+5, +10, +50, full), armor that takes most of the damage while it lasts, pistol rounds and weapons lie in the rooms and drop from enemies.
- A map of the floor that fills in as you walk, with locked doors in their colours.
- `?floor=7` in the address starts on that floor with every weapon in hand — a quick look at the later enemies.
- Built for a 120 Hz headset: the whole floor is five draw calls with lighting baked into the vertices, and everything that moves — enemies, doors, pickups, bullets — is boxes in two instanced batches.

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

The page has to be opened in a browser that supports WebXR; in any other browser the **Enter VR** button is unavailable and only **Play on screen** works. Not every headset ships with such a browser. On a Steam Frame with the latest stable version of the OS, for example, install Chromium — it supports WebXR.

Open the page in that browser and press **Enter VR**. The page has to reach the headset over HTTPS — host it on any static hosting with HTTPS, or, for a headset connected over USB with `adb`, forward the port so that `localhost` works inside the headset:

```sh
adb reverse tcp:8000 tcp:8000
```

#### Antialiasing in a headset

On screen the games are always antialiased. In a headset antialiasing is off by default, and every start screen has an **Antialiasing · in the headset** choice — Off, 2× or 4× — shared by all the games and applied the next time you enter VR.

It is off because it is the first thing to cost frames, and a skipped frame is far more visible in a headset than a jagged edge. Measured on a standalone headset (Adreno 750, Chrome 158, 3456×1728 at 120 Hz): 4 samples — 110 frames per second, 8% of frames skipped, dips to 53–67; 2 samples — 118.7, 1% skipped, dips to 55; no antialiasing — a steady 119.8 with 0.2% skipped. That browser has no `WEBGL_multisampled_render_to_texture`, so three.js renders into its own multisampled buffers and copies them into the headset's texture every frame.

three.js has no setting for the number of samples in a headset: `engine/js/xraa.js` wraps `renderer.setRenderTargetTextures` and sets `samples` of the headset's render target before its buffers are created. The vendored three.js is not patched.

#### Diagnosing rendering in a headset

A headset browser has no console, so the engine can report how three.js actually draws into the headset on the start screen. It is not part of the games' interface: add `?xrdiag` to a game's address. After a VR session the **XR diagnostics** block shows the layer type and buffer size, whether depth is handed to the headset, whether `WEBGL_multisampled_render_to_texture` is available and used, the number of samples, the foveation the layer accepted, `gl.getError()`, and a table with one row per session — frame rate, share of skipped frames, the worst half second. Nothing is sent anywhere: the table lives in the browser's local storage.

The block also has buttons that switch between variants of the rendering path, one change at a time, so that they can be compared on the device:

| Parameter | What changes |
| --- | --- |
| `xrdepth=0` | The projection layer is created without a depth buffer, which lets three.js use multisampled render-to-texture where the browser would otherwise take the depth. |
| `xrlayer=classic` | An `XRWebGLLayer` instead of an `XRProjectionLayer`. |
| `xrfov=0` … `1` | Fixed foveation of the layer (three.js defaults to 1). |
| `xrempty` | An empty scene in the headset: the cost of the path itself. |
| `xrhold` | Keep the headset's refresh rate instead of falling back to a lower one, so that variants are compared at the same rate. |

three.js has no settings for the first two: `engine/js/xrdiag.js` swaps the browser's `XRWebGLBinding.createProjectionLayer` for the duration of `renderer.xr.setSession()`.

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
pingpong/       a game: index.html, js/, css/, assets/
billiards/      a game: index.html, js/, css/, assets/
boxing/         a game: index.html, js/, css/, assets/
bunker/         a game: index.html, js/, css/, assets/
```

### Engine

`engine/` holds whatever more than one game needs:

| Module | Purpose |
| --- | --- |
| `app.js` | The skeleton of a WebXR game: renderer, scene, player rig with camera and two controllers (pointer rays and grip poses), entering VR / playing on screen / pause, start overlay, main loop paced by display time, frame-rate stats (`app.stats`), and a fallback to a lower headset refresh rate when frames are being skipped. |
| `xraa.js` | Antialiasing in a headset: the player's choice on the start screen (off by default) and the way it reaches three.js. |
| `xrdiag.js` | Diagnostics of the rendering path in a headset, shown only with `?xrdiag` in the address (see *Diagnosing rendering in a headset*). |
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

`shoot/` is the smallest of the games and the easiest one to read as a starting point.

## Debugging

Add `?debug` to a game's URL to expose its internals on `window` — `window.vrShoot`, `window.vrArchers`, `window.vrPingPong`, `window.vrBilliards`, `window.vrBoxing` or `window.vrBunker` (scene, game state, config and helper functions) — for poking around in the browser console.

## Notes

- These are experiments: things change often and nothing here is a stable API.

## Third-party code

- [three.js](https://threejs.org/) r187 — MIT, see [`engine/vendor/three.LICENSE`](engine/vendor/three.LICENSE)
- [Trystero](https://github.com/dmotz/trystero) 0.27.0 (Nostr strategy) — MIT, see [`engine/vendor/trystero.LICENSE`](engine/vendor/trystero.LICENSE)
