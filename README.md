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
| **Delve** | [`delve/`](delve/) | Survival in an endless generated world: biomes, caves and ores, digging by hand, smelting, eighteen tiers of tools, weapons and armor, and creatures that come out of the dark. |
| **Frontier** | [`frontier/`](frontier/) | A survival shooter with production chains: ore to ingots to gun parts and ammunition, five quality grades, gear that wears out, armored machines with parts that can be shot off, and a factory of drills, presses and conveyors that makes the ammunition for you. Three of seven planned stages and a first pass of the fourth — see [`frontier/STAGES.md`](frontier/STAGES.md). |
| **Holdout** | [`holdout/`](holdout/) | A dead city left to the machines: a district of twenty-five blocks where every house can be entered and searched by hand, patrols hold the streets, and staying unseen is cheaper than fighting — bushes hide, noise travels, a thrown brick distracts. A knife, a bat, a bow and one found pistol — and an apartment to board up, furnish with benches and sleep in while the night passes; further north, two far districts that take a forward shelter to work. Stage six of seven. |
| **Saber** | [`saber/`](saber/) | A road 500 m long, a light sword on one hip, throwing knives on the other and a bow on the back: bolts batted back at the troopers who fired them, bodies cut exactly where the blade passed, duels with red-bladed knights who block, bind and strike back, baton runners to knock down with a bare hand, drone swarms to swat out of the air, gaps to cross hand over hand and a wall to climb and leave by cable. Every loop of the road brings more of them. |
| **Beats** | [`beats/`](beats/) | A rhythm game with two light swords: add links to song archives, and blocks fly at you on the beat to be cut the way their arrows point. |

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

### Delve

- Several profiles, each with its own worlds (up to six profiles of eight worlds) and its own main hand; they are created, picked and deleted with buttons on the start screen — nothing has to be typed, so it works from inside the headset. Deleting takes two presses.
- A world of 1 m blocks with no edge, generated around the player as they walk and saved in the browser: forests, plains, steppe, swamps, deserts, tundra and taiga, blended by temperature and moisture, with mountains, rivers, hollows, trees of several kinds, grass and flowers.
- Underground: three layers of rock (stone, deepstone below the 36 m mark, the abyss below 14 m), caves and caverns, and eighteen kinds of ore and gems in veins — coal, copper, tin, iron, silver, gold, titanium, cobalt, tungsten, platinum, iridium and stranger ones at the bottom. Each ore has its own pattern of specks as well as its own colour (nuggets, bands, veins, rings, crystals…), so copper and iron do not look alike by torchlight; the Guide shows a sample of each.
- You start with nothing but a few hand recipes. Logs become planks, sticks, torches and a workbench; the workbench makes the first pickaxe, axe, sword, shield and bow. Every tool, weapon and armor piece exists in eighteen tiers, from wood and stone through copper, bronze, iron, steel and titanium to starmetal — 255 items and 224 recipes in all.
- The menu has a Guide tab that grows with the player: where and at what height to look for coal and copper at the start, iron once the anvil is built, and so on down to starmetal. Its numbers are read from the same ore and recipe tables the game uses.
- A better pickaxe digs faster and opens harder ores; a block that is too hard tells you which pickaxe it needs. You can dig straight down, tunnel, and build with what you dug out.
- Ore has to be smelted: a furnace burns coal, charcoal or wood and takes time. Seven stations — workbench, furnace, anvil, alloy kiln, blast furnace, machine bench, arc forge — turn ingots into plates, rods, gears and the gear of higher tiers.
- A house can be built and furnished: glass smelted from sand, a two-block door that opens by hand and stops creatures (they cannot see through it either), stairs of planks, stone or brick, fences too high to jump, ladders, a table, a stool, a flower pot. Stairs, ladders and doors turn to face the way they were placed.
- Light is computed per block: daylight from the sky, torches and lanterns you place, glowing ores and mushrooms. Day lasts ten minutes and night five. A torch in the off hand lights your way.
- Creatures appear only where it is dark — at night on the surface, always in unlit caves — and never next to a torch. Eleven kinds: wolves, bears, spiders, bog toads that spit, poisonous scorpions, moles, bats, venom spiders, rock golems that throw stones, fire imps and abyss crawlers. They attack on sight and get stronger with depth.
- In a headset you climb with your hands: close the grip on a ladder rung or on the top edge of a block two high and pull yourself up; one block you simply step onto. You dig by holding the grip button and hitting the block with your fist or your tool, place what you hold with the trigger, swing the sword at an enemy — faster swings hit harder — hold a shield or a torch in the other hand and draw the bow with both. On a screen it is mouse and keyboard.
- Hands and tools do not sink into blocks: the drawn hand stops at the surface and slides along it while the real one goes on, up to 2 m away from it — through a thin wall too; hits and grabs are still counted from the real hand.
- A chest (8 planks, or 12 stone for a stone one where there is no wood) holds up to thirty kinds of things, any number of each: open it and click a thing to move it across, by one, by ten or all at once; breaking the chest returns what was in it. Anything in the bag can be destroyed for good from the Bag tab — the button asks for a second press.
- Dying leaves everything you carried in a crate where you fell, marked by a beam of light; you wake up empty-handed at the place where you first appeared.
- Under the hood: the world is generated, lit and meshed in a Web Worker; each 16 m cube of terrain is one draw call with light and ambient occlusion in the vertices and no textures; day and night and the torch in your hand are uniforms; everything that moves is boxes in two instanced batches. Melee is tuned with a bot that swings like a player in a headset (three swings a second), not with mouse clicks.
- `?seed=N` in the address generates a new world from that seed.

### Frontier

The first two stages of a longer plan — the hand-made pistol and the first production line — most of the third: trips beyond the Basin, bunkers, a belt boss and character growth — and a first pass of the fourth: the Acid marshes, where the place itself is the barrier. The design is in [`frontier/DESIGN.md`](frontier/DESIGN.md) and the seven stages of development in [`frontier/STAGES.md`](frontier/STAGES.md) (both in Russian). Built on Delve's world, crafting and menus, with Bunker's hands-on reloading.

- The world lies in belts around the landing site — Basin, Rust flats, Acid marshes, Frozen plateau, Reactor belt, the Core. Each belt further out has richer ore and machines with heavier armor. Coal, copper, lead, sulfur and saltpeter lie in the Basin; iron mostly and zinc only further out, where both stay sealed — no pickaxe or drill takes them — until the three guarded relay masts of the Rust flats are broken on the surface, so they cannot be reached from a tunnel. The Rust flats also hold a boss — the Director: a five-metre machine with fourteen parts whose hull nothing pierces, taken apart by shooting off its armor plates and guns, and whose explosive shells break the terrain.
- Radio towers stand in every belt past the Basin: tall towers with no ladder, climbed by their ledges — hand over hand in a headset, with the keyboard on a screen (jump at a ledge holding forward, move along it, climb over onto a balcony). Breaking the station on top drops the alarm of the belt and thins its machines out for good. Any block edge in the world can be caught the same way.
- A chain of starting tasks leads from the first log to the Director of the Rust flats — research, tools, ore, the pistol, the first production line, a bunker, the relays, a radio tower, a machine works. The current task is shown in the corner of the screen (above the wrist map in a headset), and the map points at its place.
- The menu has a Recipes tab: a page for every item the player has opened — what it is for, every way to get it (for raw materials, where they lie and which pickaxe takes them) and what it goes into. Every component, in a recipe or in the guide, links to its own page.
- Guns are built, not found: the frame made at the gun bench is the gun — one item in the bag — and the barrel, slide, spring and magazine go inside it, each of them removable and swappable. Every part wears with every shot and answers for its own — a worn barrel scatters, a worn spring jams, a worn slide misfires — and powder residue builds up until the gun is cleaned.
- Ammunition is made too: case, bullet, powder (saltpeter, sulfur, charcoal) and primer make a round; rounds go into magazines by the menu, magazines into the gun by hand. Reloading in a headset is Bunker's: drop the magazine, take a loaded one from over the shoulder, push it in, rack the slide. A jam or a misfire is cleared by racking.
- Machines carry armor classes and rounds pierce up to a class; each missing class cuts damage to a fifth. Lead rounds work in the Basin and barely scratch the sentries of the Rust flats, which take jacketed rounds — and those need brass, zinc and steel.
- Bigger machines are built of parts that can be shot off: guns (that barrel stops firing), optics (the machine sees only up close and shoots wide), a warden's leg drive (it can barely walk) and the power cell — the unarmored vulnerable spot, where every hit strikes an electric arc and shorts the machine out. Hits are tested against the boxes of the model, so a cell on the back cannot be reached from the front.
- Everything made to hold, wear or place comes out in one of five grades — common 70%, good 25%, excellent 3%, epic 1.9%, legendary 0.1% — with better stats and durability; epic and legendary things carry random properties. A station's own grade improves the odds of what is made on it. Five identical things refine into one of the next grade, up to excellent.
- Nothing lasts: tools, knives, armor, magazines and gun parts wear out. Repair costs material and takes 5% off the top condition each time; recycling returns part of the metal.
- A factory does the bench work: drill (a hundred ore from every ore block in reach, on drill bits that wear out; it remembers the vein and keeps working with its chunk unloaded), auto furnace, recycler and the constructor — one machine that makes every hand and bench recipe but smelting, picked by group in its menu (crush, press, powder, ammo, parts, tools, armor, supplies, blocks, load magazines) — powered by steam boilers whose power pylons carry across the map as one network, joined by conveyors (they merge by themselves; hold the trigger and drag to lay a whole line at once, from one machine's output to the next), vertical conveyors (thick pipes that carry cargo up and down, in at one end and out at the other), splitters (point one at a conveyor to put it in place of that piece, and the other way round; give an output a list of things and it sorts: those go only there, the rest is dealt among the other outputs) and loaders. Every machine takes its inputs from any chest standing against it and puts its product into whatever stands in front of it, so the simplest factory is one chest with machines around it. The factory keeps working away from the player and catches up on up to two hours of absence. Pickers — machines that do not fight — steal from open conveyors.
- A drill project in the hand says what lies below the spot and how much; a drill takes the one ore you choose and stops when it runs out. A deep drill (7 × 7 columns, 64 blocks down) reaches the rich lodes that lie deep, more of them in every belt further out. A greenhouse (a blueprint from a bunker) grows logs from power alone, and a log makes 3 plant fiber — so charcoal, string and cloth no longer depend on trees and grass that never grow back.
- Levels (to 30) come from discoveries rather than kills, and each gives a perk point for one of three branches — gunner, engineer, scout. The bag has no weight or size limit.
- A chest has thirty cells, each holding one stack (a hundred of most things, two hundred rounds) or one graded thing; a full chest stops the belt that feeds it. A chest can also be limited for automation: pick the last cell conveyors and machines may fill, and the cells after it go dark and stay closed to them.
- Every belt has an alarm that gunfire raises: more machines, then squads sent to the shooter; it fades by itself, every machine destroyed takes some of it off — so clean kills keep a belt quiet and wasted rounds wake it — and a blade never raises it. Patrols led by a sentry with an antenna call for backup unless the leader is killed or blinded in time; yellow mining rigs ignore the player until touched and carry ore.
- Heavy machines walk the surface from the second belt on — rarely there, more often and in stronger kinds further out, sometimes in pairs. Each has one ability hanging on one part you can shoot off: a ground slam that throws you back, smoke, gas, drones, an EMP that blanks the map and stops the factory, a call for backup.
- Caves from the second belt on are mined: a dark plate that blinks and beeps up close. Step on it and lose half your health; shoot it from a distance, or dig it out by hand for powder and primers.
- A respawn beacon built from trophies moves the place you wake after a death; a knife reaches the parts of a machine the way a round does; things made at the anvil can be forged by hand — three well-timed strikes add up to 20% to the chance of a better grade.
- The third belt, the Acid marshes, is kept shut by its environment rather than by armor: the air is toxic (an air filter from the bag lasts six minutes; without one health drains past any armor), everything rusts three times faster unless protective grease is on, and the yellow-green water is acid. Filters are made of tin, activated carbon and cloth; oil shale found only there is distilled into fuel, lubricant and plastic — fuel for a generator that powers 24 machines, lubricant for the steel cores of rounds that pierce class 2 armor.
- A turret needs no power, only rounds, and fires at machines it can see; a loader can be given a list of things to carry and a splitter output a grade mark, so better parts sort themselves out. A submachine gun and thrown grenades (in a headset: hold the trigger, swing, let go) answer the swarms of mites; spitters lob acid that leaves a burning pool.
- A quick menu of eight places holds the things reached for most — tools, a gun, grenades, machine projects. In a headset a short press of B takes the last pick (and once more puts it away); holding B opens a wheel in front of the hand, chosen by tilting the controller. The places are filled on the Quick tab of the menu.
- The main weapon hangs on the back in a place of its own, next to the armor: reach over the shoulder and squeeze to draw it; with it in hand the same reach of the free hand brings a magazine, and the main hand's grip there puts it back. On a screen: X.
- Machines take cargo from the roof too: a conveyor that ends on top of a machine or a chest drops its load into it, and a conveyor led to a machine whose sides are all taken climbs a pipe and comes in over the roof by itself. Things on the belts near you carry their menu icons, so you can see what is moving.
- Trees can be replanted: leaves drop saplings now and then, and a sapling on dirt or grass under the open sky is a tree in a few minutes.
- Two more bunkers stand in the Basin, far from the landing: their guards wear no armor but take twice as much and hit nearly twice as hard.
- Eight bunkers stand around the Rust flats — a concrete hut under a mast with a light, a hall below it and a vault below the hall. Three rifle-armed guard androids hold each one — two in the hall, one by the terminal — and drop jacketed rounds and steel. Supply caches hold metal, powder and rounds; the terminal in the vault gives a blueprint, the next one you lack: the sorting splitter (output lists), the greenhouse, powder that yields half as much again, powder on coal, more cases per sheet, more gears per ingot, a bandage from raw fiber, a drill bit from scrap.
- Machines are built, not crafted: a Build tab lists them with their parts, picking one puts its project in the hand, a translucent hologram with an output arrow shows where it will stand, and a dismantle tool on the same tab highlights its target in red and returns every part and the contents. A machine's grade is rolled when it is built and kept in a pool when it is dismantled, so rebuilding cannot re-roll it.
- The factory is a separate deterministic simulation (`frontier/js/factory.js`, ten steps a second, no three.js, no world) that runs in node for tests; cargo on conveyors is drawn only near the player, in the same two instanced batches as everything else that moves.
- A map on the off hand, raised and looked at like a watch (in the corner on a screen): terrain from above with the heading up, the landing site, the player's machines and the death crate, with rim arrows and distances for what lies beyond the edge. Belt borders — exact circles around the landing site — are dashed arcs on the map and rows of light posts in the world, and crossing one outward is announced with the armor class waiting there.
- Balance is checked with a bot that shoots like a player in a headset — three trigger pulls a second, about a degree of aiming error, three seconds for a reload by hand — standing in each belt with each kind of ammunition.

### Holdout

Six stages of a seven-stage plan ([`holdout/STAGES.md`](holdout/STAGES.md), rules in [`holdout/DESIGN.md`](holdout/DESIGN.md), both in Russian). Stage one asked whether searching a home by hand feels right; stage two adds the district, the machines and stealth, and asks whether a street can be crossed unseen while a fight with a patrol stays a last resort; stage three adds a shelter, needs, day and night and crafting, and asks whether the loop of sortie, loot and a better home pulls the player back into the city; stage four adds a second district behind a barricaded avenue — armoured machines, buildings with a purpose, locks, safes, graded firearms, an ammo press and blueprints — and asks whether a found gun is an event and whether a blueprint sends the player to a particular door; stage five adds survivors with talks, tasks, trade and a radio; stage six adds the two far districts — the Glass mile of towers and empty plazas and the smog of Foundry row — and asks whether a far district feels like an expedition that needs a forward shelter.

- Any apartment can be claimed. A checklist says what it lacks to be safe: no machines inside, a shield on every window and balcony door, a bar on the entrance door, a bed. Things are built in place — a ghost frame snaps into an opening or onto a 25 cm floor grid, materials leave the bag, and a hammer drives the thing home blow by blow (in a headset, by swinging the hand). Supply crates, a workbench, a stove, a lamp and a rain collector follow.
- Windows are openings with a pane of glass that stops a body and a hand but not a machine's sight or a bullet; a shield stops both and takes the daylight with it. A machine that chased the player home batters the bar or a shield down; a hammer mends it.
- A day is an hour. Night dims the street and the windows through one shader uniform and raises the district alarm. Food, water and energy drain slowly and never cost health: empty food or water takes away running, steadiness of aim and strength of blows; sleep in a safe place skips to morning, heals and saves, and is where the player wakes after going down.
- Fifteen recipes by hand, at the bench and on the stove; furniture comes apart into boards with a crowbar or, slower and without the nails, a hammer. Knives, bats, bows and tools wear out and are repaired at the bench. An item card says where each thing comes from.

- A low-rise district of twenty-five blocks, each laid out from the seed (a village, rows, a mixed block, a tower): about 170 houses — nine in ten of one or two storeys, with pitched roofs, facing the street or end-on — and some 900 apartments and shops, every one of them enterable, plus rotten cars, garages, playgrounds, rubble, trees and hedges. Everything comes from a seed (`?seed=N`); the save keeps only what the player changed.
- Machines hold it: patrols of sentries walk the streets on loops, drones fly over them, crawlers sit in yards and in some apartments, cameras watch from facades. Each machine has its own detection meter that fills faster the closer, taller, faster and better lit the player is; an eye on the HUD shows the fullest one and the side it looks from. A bush hides whoever crouches inside it — unless a machine saw them walk in. Running and a shot are heard at 12 and 48 metres; machines go and look. Drawers and doors make no noise for them.
- Five places for weapons outside the bag: two for the handmade (knife, bat, bow), three for firearms, which are only found. A blow or an arrow on a machine that has not noticed does triple or double harm. In a headset blades hit as hard as the hand swings, the bow is drawn with two hands, and the pistol is reloaded by hand: drop the magazine, take a new one from behind the shoulder, rack the slide. A patrol leader calls backup four seconds after the patrol sees the player.
- A cargo drone comes down a block away once the player can fight or build: boards, nails and supplies under guard, a new one each morning after the last was taken, further out and better guarded. A spike trap is laid on any floor or ground and stalls a machine; a nail club and a firebomb are made by hand; wrecked machines leave scrap, nails and rounds.
- Going down leaves the bag where the player fell, marked on the map.
- Apartments of three layouts and a shop, furnished room by room from a catalogue of 56 pieces. Some stand open, some are burnt out, some are locked — the key is always in the same entrance: under a doormat, in a mailbox, or on a key rack in a neighbour's hallway.
- Nothing opens by itself. In a headset a hand closed on a handle drives it: a drawer follows the hand along its axis, a door swings around its hinges, and the speed of the hand sets how loud it creaks. On a screen the same parts open with a key press. Only what has a yellow handle opens — the rest are shut for good, their handles the colour of the wood — and most of what holds something already stands open: at most two drawers with loot and two empty ones are closed in a room. A line on the HUD counts what is left in the place the player stands in.
- The bag has twenty cells and small stacks (five of a material, two of a food), so it fills in an apartment or two; keys hang on a ring and take none. In a headset a thing is pointed at — roughly, the cone is wide, near or five metres away — and a short squeeze of the grip sends it into the bag, while holding the grip brings it into the hand; it is led along an arc that clears the furniture. A held thing goes into the bag when the hand lets go of it behind the shoulder.
- The menu opens in the world in front of the player and is worked with a beam from either hand; a round map appears over the left wrist when the hand is raised like a watch, with an arrow to the current task. Every task has a place, marked in the world by a beam of light.
- Held things sit in a closed fist and do not pass through walls; a head can lean over furniture the body has stopped at. Machines recoil from blows, shed plating and fall apart into wreckage.
- Round things are round: wheels, trunks and crowns, posts, table legs, cans and bottles are cylinders, prisms with rounded sections and blobs next to the boxes. Boxes have rounded edges: furniture in the house mesh is bevelled when it is built, and everything that moves — hands, things, weapons, machines — is rounded in the shader of the instanced batch.
- Any top edge in the world can be grabbed — window sills, balcony rails, entrance canopies, garage roofs: pull up hand over hand in a headset, jump at a wall and hang on a screen. Every entrance has a way in without a key, through a balcony door on the second floor.
- The city is not voxels and is built around the player in four layers: one mesh for the whole district with houses as boxes with shader-drawn windows; a yard per block; a frame of facades with real openings, stairs and balconies for the houses nearby; and a room mesh built in a worker only when the player is next to it (a few milliseconds, 9–25 thousand triangles). Window glass is drawn one-sided — opaque from outside, invisible from inside — so rooms can appear and disappear unseen. Light is baked into vertices per room, flooding from windows through doors; the flashlight is a per-pixel spot.
- Beyond two more avenues lie the Glass mile — towers, plazas without cover, banks with vaults, server halls; enforcers that breach doors and marksmen on the roofs whose laser shows two seconds before the shot — and Foundry row — low halls and depots under a brown smog that costs health without a respirator and filter cartridges; hulks that throw grenades from a launcher on the shoulder, which can be shot off, and swarms of ticks. Class 2 takes cored rounds, class 3 only tungsten rifle rounds, both made at the press by blueprints found there. Each district has a director that no round harms until its weapon, sensor and power nodes — the last on its back — are shot off. Up to four shelters can be held at once; a far one is safe only with steel (Glass mile) or reinforced plate (Foundry row) on every shield and the door, carried from the Old market. Two more survivors, Marek and Hollis, carry the story on. `node holdout/test/far.mjs` checks the districts, fights every new machine with every round and models whether a day on the Glass mile pays with and without a forward shelter.
- North of the avenue the machines are class 1: lead rounds and a kitchen knife do a fifth of their damage. A police station, gun shops, hardware stores, pharmacies, warehouses, hotels and diners carry signs and show on the map; one of them can be set as a goal. Storerooms are locked — a key in the other room, lockpicks (in a headset the wrist rolls until the controller buzzes over a pin) or, loudly, a crowbar — and a safe opens with a code written on a note in the same building. Firearms are only found: each has a grade, wears and fouls with every shot, is cleaned with cloth, repaired with parts stripped from other guns, tuned at an anvil and fitted with a suppressor, a scope, a laser or a bigger magazine made by blueprint. An ammo press turns casings, lead, powder and primers into rounds; jacketed ones pierce class 1. Three skills — shooter, craftsman, shadow — grow with use.
- The generators, the furniture catalogue, loot, the bag, the player body, stealth, pathfinding and the machines themselves are modules without three.js, checked in node: `node holdout/test/run.mjs`, `node holdout/test/robots.mjs` (with a bot that crosses a patrolled street three ways), `node holdout/test/fight.mjs` (a bot that shoots like a player in a headset), `node holdout/test/shelter.mjs` (shelter rules, needs, recipes, quests), `node holdout/test/zfight.mjs` (no two faces of a block share a plane and flicker), `node holdout/test/market.mjs` (every lock has a key outside it, every blueprint a place, grade chances add up), `node holdout/test/drops.mjs` (supply drops never land in a wall), `node holdout/test/indoor.mjs` (machines follow a player up the stairs and through shut doors, search the nearest rooms and go back) and `node holdout/test/economy.mjs` (a bot that counts the sorties a first shelter takes).

### Saber

- A road 20 m wide and 500 m long, from the near gate to the far one, with huts, barricades and crates to get behind. Squads come out of the haze the whole way; the far gate opens when the last of them is down, and stepping through it starts the road again on the next loop, with more of them.
- The sword hangs on one hip, throwing knives on the other, the bow on the back. A thing is in the hand for as long as the grip is held and goes back to its place when the grip is let go. A knife is thrown: the grip is let go in mid-swing and the knife flies where the hand was going, as fast as the hand was (`saber/js/arms.js`); a throw that would pass close to an enemy bends into him, and there is always another knife on the belt.
- Troopers shoot slow bolts. The sword bats them away: a bolt that meets the blade dead on flies back at the one who fired it, one caught off-centre glances away to that side. A trooper far away sometimes jumps aside from a thrown knife; a knight knocks it out of the air.
- The sword cuts exactly where it passed. A body is sixteen bones, each a rounded convex polyhedron; the cut plane is built from where the blade entered a piece and where it left it. If the blade went clean through — the whole cross-section of the piece lies inside the strip the blade swept — the piece is split along the plane and what is left becomes a ragdoll with joint limits (`engine/js/cut.js`, `saber/js/ragdoll.js`). If it only went in, the piece stays whole and keeps a burnt hole and a slit where the blade was (`saber/js/marks.js`).
- A cut through the head, the body or a leg kills. A cut through an arm only takes the arm: the wounded one drops his weapon, goes down on his knees holding the stump and counts as beaten — the gate opens without him.
- Huts, barricades and crates can be carved (`saber/js/road.js`). Each is a set of convex cells glued together — a hut is four wall slabs and a roof. A pass of the blade splits every cell it went through along the plane of the pass, and the two halves stay glued where the blade did not go; cells that are no longer held by anything standing on the ground fall out as one rigid piece. A few cuts that meet take a notch out of a crate or a door out of a wall, and walking collides with what is actually left, so the door can be walked through.
- Troopers aim for the helmet and only a bolt that reaches it hurts; one that misses the head flies on. A bolt sent back with the sword burns a hole through whoever it hits, and through cover, and flies on. The hole is real: the pixels of the piece near the bolt's path are discarded in the shader, so the road shows through it (`saber/js/draw.js`).
- People walk on their feet: a planted foot stays where it is until the step is over, the body leans into the turn, and a trooper getting out of a bolt's way crouches, leaps aside and lands (`saber/js/gait.js`). Whole bodies are drawn instanced with their bone matrices in a texture, with a coarser model far away (`saber/js/draw.js`).
- Runners with shock batons are faster than the player and do not run onto the sword: they circle just out of its reach, work their way behind the player, and dash in one or two at a time, swing and spring back. The baton is a real segment in the runner's hand and only hurts if it reaches the player. A fast swing of an empty hand next to a trooper or a runner knocks him off his feet in the direction the hand was going — away to shove, towards the player to pull; he sits down on the ground and gets up again. A knight stays on his feet (`saber/js/enemies.js`).
- Drones come in small swarms, circle overhead out of the sword's reach and dive at the helmet one at a time — from the side the player is looking at — with a flare of the eye half a second before. A drone is one convex piece like any other, so the blade cuts it along the plane of the swing; a knife or an arrow takes the ones still circling (`saber/js/drones.js`).
- Three gaps cross the road from wall to wall, with overhead bars over each. A hand squeezed at a bar stays where it is in the world and the body moves against it, so the gap is crossed hand over hand; the bars sit a little above the player's eyes, whatever their height. Letting go over the gap costs health and puts the player back on the edge (`saber/js/climb.js`). Enemies jump the gaps at a run, and one shoved into a gap falls to the bottom.
- A wall 3.6 m high closes the road once. Its rungs are climbed the same way, hand over hand, up to a platform; from the platform's far edge three cables run down to the road, and a handle that is gripped rides down its cable with the player hanging from it, the other hand free. Letting go on the way down, or stepping off the platform, is a fall that costs health by its height. The wall stops bolts and blades; enemies climb over it.
- Knights carry one red blade or a staff with two. A knight reads the swing and puts his blade across its path; the player's blade stops on it and stays there, wherever the hand goes, until it is pulled back. Pressing on gets the blade thrown off and put out for a moment, with a strike right after.
- A knight strikes at a shoulder or a hip, left or right, and half a second before an amber hologram of his blade hangs where the cut will come. A sword held there stops it and leaves him open for a moment.
- Runners and drones are tuned the same way, with a bot that turns no faster than a person does.
- Duels are tuned with two bots: one that swings like a player in a headset (three swings a second), which loses close to half its fights, and one that waits for the hologram, parries and cuts, which wins.

The full rules and controls are on each game's start screen.

### Beats

- The songs are your own: the start screen keeps a list of names and links. A link leads to a zip archive with `Info.dat`, level files and the music (map formats 2, 3 and 4), or to a map page on BeatSaver. The game downloads the archive, checks it and keeps it in the browser, so the next time it starts without the network. No songs are included.
- The start screen and the **BeatSaver** screen in the game search BeatSaver and list its best rated maps — of all time, of the last three months, and with an easy level — page after page, live from its API (`beats/js/top.js`). Maps that need add-ons for another game are left out.
- A browser may only download from sites that allow it (CORS). BeatSaver does; for the rest there is **Choose file**.
- The left sword cuts red blocks, the right one blue, the way the arrow points; bombs are not to be touched, walls are leaned out of or ducked under. 90° and 360° levels are not supported and are hidden.
- The position of a block is a function of the song's time, which comes from the sound card's clock, so skipped frames do not shift the beat (`beats/js/audio.js`). **Block delay** on the start screen makes up for late sound.
- A hit is checked along the whole path of the blade between two frames (`beats/js/judge.js`), and the block is split along the plane of the swing (`engine/js/cut.js`). A right cut gives sparks, two halves and a strong buzz; a wrong one knocks the block away whole and grey. **Vibration** on the start screen sets the strength.
- `?auto` in the address lets a bot play — a quick look at a map without a headset. `node beats/test/core.mjs [archive.zip]` checks the archive reader, the map parser and the scoring.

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

A headset browser has no console, so the engine can report how three.js actually draws into the headset on the start screen. It is not part of the games' interface: add `?xrdiag` to a game's address. After a VR session the **XR diagnostics** block shows the layer type and buffer size, whether depth is handed to the headset, whether `WEBGL_multisampled_render_to_texture` is available and used, the number of samples, the foveation three.js asked for, the value the layer returned and whether the browser seems to apply it (Chromium only stores the number), `gl.getError()`, and a table with one row per session — frame rate, share of skipped frames, the worst half second, script time and, where the browser has `EXT_disjoint_timer_query_webgl2`, GPU time per frame. Nothing is sent anywhere: the table lives in the browser's local storage.

The block also has buttons that switch between variants of the rendering path, one change at a time, so that they can be compared on the device:

| Parameter | What changes |
| --- | --- |
| `xrdepth=0` | The projection layer is created without a depth buffer, which lets three.js use multisampled render-to-texture where the browser would otherwise take the depth. |
| `xrmask=0` | Also shade the corners of the image that the lenses never show (see `engine/js/xrmask.js`). |
| `xrlayer=classic` | An `XRWebGLLayer` instead of an `XRProjectionLayer`. |
| `xrfov=0` … `1` | Fixed foveation of the layer (three.js defaults to 1). |
| `xrtrim=0` | Let the browser and the GPU clear and store depth and multisample buffers that nobody reads (see `engine/js/xrtrim.js`). |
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
delve/          a game: index.html, js/, css/, assets/
frontier/       a game: index.html, js/, css/, assets/, DESIGN.md, STAGES.md
holdout/        a game: index.html, js/, css/, assets/, test/, DESIGN.md, STAGES.md
saber/          a game: index.html, js/, css/, assets/
beats/          a game: index.html, js/, css/, assets/, test/
```

### Engine

`engine/` holds whatever more than one game needs:

| Module | Purpose |
| --- | --- |
| `app.js` | The skeleton of a WebXR game: renderer, scene, player rig with camera and two controllers (pointer rays and grip poses), entering VR / playing on screen / pause, start overlay, main loop paced by display time, frame-rate stats (`app.stats`), and a fallback to a lower headset refresh rate when frames are being skipped. |
| `xrmask.js` | Masks the part of each eye's image that the lenses hide, as reported by the headset. |
| `xraa.js` | Antialiasing in a headset: the player's choice on the start screen (off by default) and the way it reaches three.js. |
| `vlit.js` | A matte material lit per vertex instead of per pixel, for rooms with several lamps. |
| `ranged.js` | Culls a big static mesh by cells and draws the visible ones near to far in one call. |
| `xrtrim.js` | Tells the GPU which headset buffers need not be written to memory after a frame. |
| `xrdiag.js` | Diagnostics of the rendering path in a headset, shown only with `?xrdiag` in the address (see *Diagnosing rendering in a headset*). |
| `input.js` | Keyboard state, pointer-lock mouse look, VR controller sticks. |
| `locomotion.js` | Moving around in VR: walk with the left stick, snap-turn with the right one. |
| `hit.js` | Allocation-free ray and segment tests against spheres, boxes and cylinders. |
| `fx.js` | Explosion particles, shot tracers, floating score text, damage flash. |
| `audio.js` | A WebAudio synth — every sound is built from tones and noise, there are no audio files. |
| `ui3d.js` | Canvas-textured panels and an in-world menu that works the same in a headset and on screen. |
| `scenery.js` | Gradient sky dome, stars, glow sprites. |
| `util.js` | Seeded random numbers, value noise, canvas textures and other helpers. |
| `batch.js`, `round.js` | Everything that moves drawn as boxes in one instanced mesh, rewritten every frame; optionally with rounded edges of a fixed world radius, computed in the vertex shader. `round.js` is the corner lattice shared with static meshes. |
| `hands.js`, `joint.js` | The player's hands built of boxes with finger poses, and joints for box models (Frontier, Holdout). |
| `machine.js` | Box-model builder for machines — body, legs, rotors, modules that can be shot off, hit volumes — and three machines shared by Frontier and Holdout. |
| `cut.js`, `blades.js` | Convex polyhedra and splitting them by a plane; drawing the pieces, light blades and their trails (Saber, Beats). |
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

Add `?debug` to a game's URL to expose its internals on `window` — `window.vrShoot`, `window.vrArchers`, `window.vrPingPong`, `window.vrBilliards`, `window.vrBoxing`, `window.vrBunker`, `window.vrDelve`, `window.vrFrontier`, `window.vrSaber` or `window.vrBeats` (scene, game state, config and helper functions) — for poking around in the browser console.

## Notes

- These are experiments: things change often and nothing here is a stable API.

## Third-party code

- [three.js](https://threejs.org/) r187 — MIT, see [`engine/vendor/three.LICENSE`](engine/vendor/three.LICENSE)
- [Trystero](https://github.com/dmotz/trystero) 0.27.0 (Nostr strategy) — MIT, see [`engine/vendor/trystero.LICENSE`](engine/vendor/trystero.LICENSE)
