# Backyard Lab

Build it. Break it. Fix it.

Backyard Lab is a small engineering game for the browser, built mobile-first and installable as a PWA. Tap a part, tap a glowing spot, press **GO** and watch real physics decide. Play it at https://scottyfncodes.github.io/BACKYARD-LAB/.

## The List

Fourteen short challenges, each about one idea: rolling, keeping a load on board, momentum, power, bridges, grip, balance, ramps, thrust, buoyancy, remote control, stored energy, gearing, and then everything at once. After them there is **Free build**: every part, a ramp, a wall of cans and no goal.

- **One loop.** Build on the blueprint mat, press GO, see what happens, change one thing. Nothing you build is lost: a build is saved per challenge, and undo goes back sixty steps.
- **Parts go where they fit.** Holding a part lights up the sensible spots, with a ghost of how it will sit. Wheels and motors go on in pairs. Drag, tap, mouse and keyboard all work (`src/lab/fit.ts`).
- **A miss is one sentence.** *"Nothing is making it go yet, and part of it is on the ground."* It says what happened and leaves the fix to you (`explain` in `src/sim/trial.ts`).
- **Help is there when asked for.** Hint gives a nudge in words. **Show me** builds a working answer one step at a time, starting from what is already on the mat, and hands back at any point (`src/lab/steps.ts`).
- **Three stars:** one for doing it, two for doing it with something extra (fewer parts, faster, nothing snapped off). They add up over several tries. The first three challenges are open, and each one finished opens another, so there are always a few to choose from.
- **The machine gets its picture taken.** Every win snaps a photo of the machine doing it (`src/lab/photo.ts`). Until then a challenge hangs on The List as a blueprint, drawn from the course's own numbers (`src/lab/plan.ts`); after that, as your photo. The latest five are pegged on a line across the title screen.
- **A kid took these.** The camera is low, crooked and never in quite the same place twice, the film is old, and Biscuit gets in the shot. The line under each photo says what that machine really did. In Free build the player holds the camera: **Photo** (or P) works on the mat, mid run and in the wreckage, and the prints hang on The List after the challenges, up to 24, until the player takes one down.
- Photos are small JPEGs in the save. If storage fills up they go one at a time, oldest win first and Free build photos last; stars are never lost to them.

A challenge is data (`src/data/challenges.ts`): the course, the box of parts, a goal, two extra stars, a hint, the idea in a sentence and one working answer. The engine only checks the goal, so any machine that does the job counts.

## The yard

The original first-person game is still here, under **The yard** on the title screen: walk around, dig parts out of the junk, and help the family with four bigger projects.

> **THE WAGON:** Junk everywhere. Carrying it to the lab one piece at a time is the worst. Build something to haul it.
>
> **THE BALL:** Your ball landed over the fence. Get it back without climbing the fence.

The rest of this section is about the yard. The opening arc is the real tutorial: **build the wagon → discover PHYSICS 101 → meet the ball problem → use the book to think → build → test → learn.** The kid should finish it knowing two things: "I can build things", and "when I don't know how something works, I can figure it out."

You can build an RC car that drives under the gap in the fence and drags the ball back on duct tape. You can point a shop vac through the gap. You can bounce on the trampoline until you clear the fence. Or you can do something nobody planned for. The game only checks one thing: is the ball back in your yard?

### The loop: easy to build, hard to make work

**Understand → imagine → build → test → learn → change one thing → test again.** The game stays out of the way of that loop:

- **Mission 0: build the wagon.** There is no wagon at the start; the bench reads what's on it and thinks out loud (*"Wheels spin on axles. A wheel's hub pressed onto the side of something becomes an axle."*, *"All the wheels are on one side. It'll tip right over."*, *"A handle gives me something to pull."*). No recipe: anything with a body, three or more wheels on horizontal axles spread front/back and side/side, the body riding on the wheels, and something long sticking out to pull by is a wagon (`src/sim/wagonbuild.ts`). **ROLL IT OUT** turns the blueprint into the real pull-along wagon (`Simulation.addWagon`): towed, loaded and tipped exactly like the stock one, drawn as the kid's own design with its wheels spinning. Haul three things into the lab and it's yours in every project from then on; older saves keep the little red wagon.
- **The first experiment: PUSH TEST.** In Mission 0 the bench offers a push test instead of a bench try-out. The cart goes onto the garage floor and gets one real shove toward the open door, and real physics decides what happens: wheels on axles roll, a wheel lying flat skids, wheels down one side scrape along leaning over, and a broom handle dragging on the floor slows it down. A probe (`src/game/pushtest.ts`) measures distance, lean, top speed and breaks. A trail of beads and a distance tag show the path, and the bench says what happened in one sentence plus one thing to change. **↺ RESET** puts it back; **Push again** runs it again.
- **The coach.** First-time players get one small card with one next step (`src/game/coach.ts`): go to the bench → lay down a body → wheels on its sides → a handle → push test → watch → (change one thing) → roll it out → grab the handle → load 3 things → haul it in. Every step is a question about the real game state, so it keeps up when the kid skips ahead and steps back when they undo something. It points at the real button (a pulsing glow), demonstrates the drag from the parts bin with an animated finger, and plants a beacon in the yard (the lab, the junk pile, the wagon). ✕ skips it; ☰ → *Replay the tutorial* (or Settings) brings it back. It is stored as `tutorial.done` in the save, and older saves that are already past Mission 0 never see it. While the wagon is out and the mission is unsolved, **FIX IT** takes it back to the bench.
- **PHYSICS 101.** Mom's old college textbook sits on the shelf in the lab (*"Probably boring. Probably useful."*). Look at it to read it, or tap the book button once found. Five chapters for now (Motion, Forces, Levers & Turning, Projectile Motion, Energy), each one page: the idea in plain words, a little experiment with sliders and a live sentence saying what just happened (*"8 m/s at 45°: lands 6.4 m away, tops out at 1.6 m. The fence is 9.1 m away: 2.7 m short."*), a note in Mom's handwriting, what to go change on the machine, and the math folded away for anyone who wants it. Later chapters are listed as pages stuck together. Data and calculations live in `src/data/physics101.ts`; the pages in `src/game/physicsbook.ts`.
- **Pages come unstuck.** The book opens at Motion and Forces. The other chapters are "pages stuck together" until the kid meets the idea: a hinge or a broom on the bench unsticks Levers, a bungee, spring or rocket unsticks Projectile Motion and Energy, a battery unsticks Energy, and any test result that points at a chapter unsticks it. A small toast says so. Every launch the kid tries teaches too: the probe tracks the machine's own flight, so a rocket that tears off its base reads *"The soda bottle rocket tore off the brick and flew! Straight up 8.2 m, and straight back down."* with a link to Projectile Motion.
- **Failures are clues.** Test results now carry the measurements (*Closest: 0.6 m from the ball · Still 1.5 m from home · Tilted 38°*) and, when a chapter explains what happened, a button straight to it: a launch that came up short opens Projectile Motion, a flat battery opens Energy, a tip-over opens Levers. Before the book has been found, the button says *"Maybe Mom's physics book knows?"* and that is how most kids will find it.
- **Understand.** Each project states the real problem, what the machine needs to do (never how), the one new idea it's about (REACH, AIM, PUSH…) and its **parts bin**: a curated handful of parts waiting at the bench. No blueprint, no single right answer. Tap the project card any time to see it again.
- **Build.** Placement is forgiving: generous snap radii, the part it will join glows, and a tag by your finger says how it connects (*sticks to*, *spins on*, *swings on*, *driven by*). A new part aims at your machine first, heavy parts near the middle and wheels on the sides. Parts that would poke below the bench lift the machine instead of being refused. Every snap clunks or ratchets, with a ring and a haptic tick.
- **Test.** No checklist: if it holds together, it runs. **GO FOR IT** on the bench sets the machine down at the problem by itself (in front of the gap, at the shed edge, under the kite), facing it, and starts it. No carrying. (*Place it myself* is still there for picking your own spot.) While it runs: **■ STOP**, **↺ RETRY** (everything back to the start, run again) and **BUILD** (back to the bench).
- **Learn.** A probe watches every run and the **test results** card shows a few gauges (Reach, Grip, Push, Stability, Power) plus one plain observation generated from the physics: *"It didn't reach. The closest it got was 0.6 m from the ball."*, *"The shop vac was close enough, but it was pointing away from the ball."*, *"It was trying, but the battery couldn't keep up."*, *"The kite is free! Now it just has to come down."* Never a score, never "fail".
- **Change one thing.** ↻ **Turn** spins a machine on the spot (from the results card it turns it toward the target); **Build** takes the machine back to the bench and remembers where it stood; **GO FOR IT** puts it straight back there and runs it.
- **Stuck?** The bulb button opens optional help, never shown unasked: a few "what are you thinking?" nudges (Reach, Pull, Drive, Grab), then four hints that go from a broad clue to a specific suggestion. After the last one you can ask for a step-by-step build.

The **sandbox** unlocks after the first project: every part, unlimited, no rules.

## Show it, then let them play

- **The cold open.** A brand-new kid taps Play and the last invention is already on the lawn: the **Rocket Cart**, a plank on lawnmower wheels with two soda bottle rockets and a bucket. Countdown, ignition, a tracking shot as it rips across the grass, and a real crash into the fence (the simulation tears off its wheels and bucket; `tests/coldopen.test.ts` keeps it that way). Time slows down, the ball sails next door, Mom yells from the kitchen, Biscuit runs barking to the fence. *"…okay. Note to self: brakes."* Then the title slams in and Mission 0 starts. It plays once (`seenOpening` in the save); **Settings → The opening** shows it again. All of it is in `src/game/coldopen.ts` and `Game.playColdOpen`.
- **Instant replays.** The last 30 seconds are always recording, sounds included (`src/game/replay.ts`). When a project is solved, the game plays back the moment it happened: a camera that picks a side it can see from, slow motion at the fastest moment, and an **IT WORKED!** stamp. Any test can be replayed from the results card (stamped *TAKE 3*).
- **Clips to share.** **Save clip** records the replay to a video in the browser (letterbox, title and stamp painted in, game audio mixed in; `src/game/clip.ts`) and opens the share sheet or downloads it. No server.
- **Biscuit** (`src/render/dog.ts`) trots after the kid, chases anything fast, barks at whatever goes over the fence, sits by the shed in BISCUIT'S BALL, and can be petted. **Mom** (`src/render/mom.ts`) comes and goes at the kitchen window, waves when something works and throws her hands up at a crash; her margin notes show up when book pages come unstuck. Neither touches the simulation.
- **The kid talks** while things happen (*"Note to self: more tape."*, *"Look at it GO!"*), rate-limited and never judgmental (`src/data/banter.ts`, tested). Success gets a jump for joy, a party horn and a dog doing laps.
- **Feel.** Parts squash and stretch as they snap on and wheels wobble on their new axles; big hits shake the camera and boom; fast things whoosh past.

## Play

```bash
npm install
npm run dev        # http://localhost:5173
```

| | Desktop | Touch |
|---|---|---|
| Move / look | WASD + mouse (click to capture) | Left thumb moves (push far to run), right thumb looks |
| Use / pick up / build | `E` | Context button |
| Drop / throw | `Q` / `F` | Buttons |
| Test machines / stop | `G` / `R` | GO FOR IT or ▶ TEST / ■ STOP |
| Wagon: pull / let go, load | `P`, `L` | PULL / LET GO, IN WAGON |
| Camera, drive/walk, RC switch, replay | `C`, `Tab`, `X`, `V` | Buttons |
| PHYSICS 101 (once found) | `K` | Book button |
| Bench, test / retry, back to build, turn, hints | `B`, `G`, `T`, `Y`, `H` | BENCH, ▶ TEST / ↺ RETRY, BUILD, ↻ TURN, bulb (hints) |
| Workbench | Pick a part and hover where you want it: it auto-fits onto the nearest lock point in its most natural pose (wheels on axles, motors shaft-out). Click to place. `Q`/`E`/`Z`/`X`/`F` switch to fine tune (spin, tilt, mount side); arrows jump between lock points. Select a placed part and press `M` to move it | Tap a part in the parts bin to pick it up (swiping the bin just scrolls). It starts on your machine; drag the ghost, or swipe a part straight up out of the bin, to where it should connect and let go: it clicks on in the most natural pose. Or tap a spot to move the ghost there, then tap the ghost or ✔ PLACE. One finger anywhere else turns the view. Fine tune adds a d-pad, spin and tilt. Tap a placed part twice (or ✥ Move) to pick it back up |

**The wagon** is parked outside the lab. Grab its handle and it rolls along behind you. Load junk into it (up to 8 parts, 60 kg) instead of carrying one thing at a time; hauling is much easier on the legs than lugging. Look at it to take the last thing out or tip the lot onto the ground. Walk to the bench with it and everything in it goes into the parts bin.

Add `?q=low` to the URL for low graphics (no shadows or grass).

## How it works

Everything is data. The engine never checks which part or solution you used.

- **Parts** (`src/data/parts.ts`) are collision shapes, mass, material, *sockets* (where the part mounts), *targets* (where other parts plug in: motor shafts, hinge leaves, winch drums) and a list of generic **behaviours**: `motor`, `thrust`, `airflow`, `suction`, `buoyancy`, `battery`, `sticky`, `bounce`, `timer`, `pressure`, `receiver`, `winch`. Ropes, bungees and springs are **links** between two points.
- **Joints come from geometry.** A wheel hub pressed onto a surface becomes an axle along the surface normal. Anything on a motor shaft is driven. Anything on a hinge leaf swings. Everything else is welded. See `computeAttach` in `src/sim/blueprint.ts`.
- **Machines** (`src/sim/machine.ts`): parts welded together become one rigid body, with its centre of mass and inertia taken from the real part masses. Axles, hinges and shafts become Rapier revolute joints. Every step, each part's load is estimated from contacts, rope and thrust forces and its own acceleration. When the load beats a connection's strength, the connection breaks: wheels fall off, counterweights rip loose.
- **Ropes** are verlet particle chains that drape over fences and branches, so a rope over the fence works like a pulley. Bungees and springs are one- or two-sided force elements whose stiffness is capped for stability.
- **Power** is solved per connected group: batteries have a watt limit and an energy store, and too much demand browns out every motor, fan and vacuum on that group together.
- **Control**: machines stay frozen until GO. Egg timers and doormat switches gate their group, so one machine landing on another's doormat starts a chain reaction. An RC brain maps throttle and steer onto whichever motors and fans happen to be on the machine, worked out from their geometry.
- **Projects** (`src/data/projects.ts`) are conditions over world state (`inZone`, `held`, `snagged`, `touchedByPlayer`, `wagonLoad`, and so on), plus fail rules and bonus conditions. A project may carry `musings`, the kid thinking out loud after the briefing, and the wagon project declares `deliverable: 'wagon'`. They also carry the briefing (problem, goals, concept), the curated parts bin, the hints and nudges, which gauges the results card shows and where to stand to work on the problem.
- **Test results** (`src/game/diagnostics.ts`): `TestProbe` samples a run (closest approach, including how far a vacuum or fan's air reaches; grabs; snag tugs; flight; tilt; breaks; battery power) into plain numbers, and `analyze()` turns those into gauges, one observation, a few measured facts and the PHYSICS 101 chapter that explains it. It is pure logic, so it is tested on its own and against real runs.

```
src/
  data/     parts, materials, world layout, challenges, projects (all data)
  sim/      headless deterministic simulation (Rapier, fixed 120 Hz)
  lab/      The List: building by touch, spots and pairs, Show me, camera, photos and plans
  game/     modes, workbench, camera director, replay, run journal, save
  render/   procedural meshes, backyard, challenge courses, particles, thumbnails
  audio/    fully synthesised physical audio (no samples)
  ui/       DOM HUD, cards, touch-friendly buttons
tests/      vitest: physics, blueprints, power, objectives, save, wagon building, Physics 101, full solutions
```

## Tests

```bash
npm test
npm run typecheck
```

**The List** tests play every challenge headless: its own answer wins using only the parts in its box, what starts on the mat does not already win, each extra star can be earned, taking the suggested spots works, and Show me reaches a finished machine.

The suite includes **solution tests** that play the yard's projects headless:

- THE BALL solved by an RC car, by a vacuum, and by a trampoline plus a throw. A second vacuum test shows that on a lantern battery it browns out.
- THE KITE staying stuck when nobody touches it, knocked loose by a thrown brick, and blown off the branch by a fan updraft.
- BISCUIT'S BALL sucked out from under the shed.

**Test results** are checked against real runs: a vacuum that works reads full reach; the same vacuum on a lantern battery shows the power gauge struggling; too far back it reports how far short it fell; close but aimed sideways it says it was pointing away; aimed through the solid fence it says something was in the way; motors without a battery say so; a fan knocking the kite loose fills the push gauge. Every observation is also checked for judgmental words ("fail", "wrong"…). **Project data** tests keep bins curated and buildable, hints progressive, sites standable, and every known solution buildable from that project's bin.

**Push test** tests run the real experiment headless: a four-wheel cart rolls metres and stays level, a flat wheel skids and says why, wheels down one side lean and scrape, a bare plank has nothing to roll on, and no verdict uses judgemental words. **Coach** tests walk the whole mission step by step from game-state snapshots, check that it steps back on undo and keeps up on skip-ahead, that every tip is one short line naming a real control, and that tutorial progress survives save/load (older saves past Mission 0 skip it).

**Mission 0** tests read wagons off the bench (the obvious plank-and-wheels wagon passes; a wheel lying flat, wheels all on one side, a crate dragging on the ground and a cart with no handle each get their own note), tow the built wagon at its own handle length, and haul three things into the lab for a real success. **PHYSICS 101** tests pin the chapter list, keep homework words out of it, check every experiment's calculation (45° goes farthest, stretching twice as far stores four times the energy, a push has to beat friction…) and the links from test results to chapters.

There are also targeted tests for structural failure, rope snapping, rope draping, balloons, fan thrust direction, catapults, rockets, timers, doormat chain reactions, duct tape, determinism, save/load (including corrupted data) and progression.

## Deploying (GitHub Pages)

`.github/workflows/pages.yml` builds, tests and deploys `dist/` on every push to `main`. In the repo settings, set **Pages → Source** to **GitHub Actions**. The build uses a relative base path, so it works at `https://<user>.github.io/<repo>/`. The service worker caches the game for offline play, and the manifest plus Apple meta tags make "Add to Home Screen" launch it standalone.

Icons are generated by `npm run icons`, with no image assets and no dependencies: a homemade machine reaching over the backyard fence with the ball in its bucket. A test pins the manifest, icon sizes, iOS web-app tags and the service worker's precache list.

## Roadmap

The slice proves stage 1 (JUNK). The Lab Notebook shows what comes next: Contraptions → Machines → Vehicles → Flight → High Altitude → Space. All of it uses the same component system. The joke is that the kid never started a space program. They just kept asking, "Could I make this thing go a little farther?"
