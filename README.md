# Skystrike

[**Play Skystrike in your browser**](https://stormrunner06106.github.io/Webplane/) on desktop, tablet or phone. No installation or account is required.

Escort a bomber across a river plain, defend your carrier or fly against friends over River Pass. Skystrike is a browser flight game built with Three.js and Rust.

[![Choose the Classic propeller fighter or the Modern jet in Skystrike.](docs/skystrike.png)](https://stormrunner06106.github.io/Webplane/)

## Play locally

**On Windows, double-click [run.bat](run.bat)** to open the multiplayer lobby on your local network. The launcher selects a private IPv4 address on Ethernet or Wi-Fi and reuses the game server on port 8766 if it's already running. With no suitable LAN address, it opens the lobby on this computer only. Use `run.bat --local` for the solo start screen with local flight tracking.

On macOS, Linux, or Git Bash, run `sh run.sh`. Use a browser with WebGL 2 support. Leave the server terminal open while playing. The green **Tracking** indicator in local solo mode confirms that Rust has received your flight data. Press Ctrl+C in the terminal to stop the service.

For tracking, install Rust and Cargo or place a [compiled server](backend/README.md) in `backend/`. Cargo downloads dependencies on the first build. If neither Cargo nor a compiled server is available, the launcher opens the offline game.

**To play offline**, open [index.html](https://github.com/StormRunner06106/Webplane/raw/refs/heads/main/index.html) from disk or pass `--offline` to the launcher. The HTML file includes the mission, scenery, models, fonts and AI. It runs without a server or flight tracking.

## Single player

Choose the size of each force, then select **Classic** or **Modern**. Your side has 2–30 aircraft, including you and one bomber. The remaining slots are AI fighters. The enemy has 1–30 fighters. Both sides start with six aircraft by default.

- **Launch last.** The bomber and friendly fighters launch from Carrier 03. Wait for the takeoff cue or hold the takeoff controls through the countdown. The enemy launches from one runway across the plain.
- **Escort the bomber.** Follow the cyan marker. Enemy fighters pursue the bomber and turn their fire on escorts that engage them. The bomber has defensive guns and makes repeated passes. Three direct bomb hits destroy the runway.
- **Protect the carrier.** Watch the bomber and carrier health bars. Enemy strike aircraft come in from the flanks. If you lose the bomber, the carrier or your aircraft, the mission ends.
- **Break contact.** Enemy pilots accelerate to intercept, slow for tight turns and break away after firing. Groups of up to four share bomber sightings and split up to engage escorts. A ridge can hide you while they search. Heavily damaged fighters pull away for a few seconds before rejoining.
- **Watch the runway.** Three gun batteries cover the airfield. You can destroy them and land from either end. Fly over fields, villages and factories to approach from another direction.

## Multiplayer

[Open River Pass](https://stormrunner06106.github.io/Webplane/?mode=multi). Choose a pilot ID and **Team A** (carrier) or **Team B** (land airstrip). The host selects Classic or Modern and clicks **Create session**. Other pilots select **Join** beside the host's ID. The clock starts when both teams have pilots. Each side has eight roster slots.

- Hold **Tab** or tap **Teams** for pilot IDs, kills, deaths, lives, HP and countdowns. A target lock shows the opposing pilot's ID and distance. Friendly fire is off, but aircraft can collide with teammates.
- Each pilot starts with three lives. The first two losses each trigger a 20-second countdown, then a respawn at home with full HP and five seconds of protection. The third eliminates that pilot. The match ends when every pilot on one team has lost all three lives. If both teams lose their final lives in the same simulation step, the match is a draw. The scoreboard shows team life totals and the final match time.
- A guest who leaves or disconnects keeps their remaining lives. Rejoin from the same browser tab with the original pilot ID and team to resume. If a team's only remaining pilots are offline, the match clock stops until that side returns. The host can still close the session without declaring a winner.
- Land on the green runway by the river and slow to 20 m/s or below to repair 20 HP per second. Try the arch and cave west of the runway. Keep your wings level through the openings.
- Keep the host tab visible. Switching away pauses the match and all countdowns. **Esc** pauses the match for the host and opens a personal menu for guests. Ending the session or closing the host tab removes it from the lobby.

### Play together

**On one computer**, open two windows in the same browser profile at the same game URL. Keep both windows visible. The standalone game and GitHub Pages use browser messaging by default. A locally served game connects to its WebSocket server automatically.

**On the same trusted network**, start the host from the project directory with `run.bat` on Windows or `sh run.sh --lan` on macOS and Linux. To run the server directly without opening the host browser, use Cargo.

```sh
cargo run --locked --release --manifest-path backend/Cargo.toml -- 8766 --lan
```

Click **Copy** beside **LAN link** above the session form. Send that link to everyone on your network. If you opened the lobby on `localhost`, use `http://<host-LAN-IPv4>:8766/?mode=multi` instead. Guests need only a WebGL 2 browser. Keep the server running and the host tab visible until everyone finishes.

**Across networks**, the GitHub Pages site needs a shared [WebSocket relay](backend/README.md#multiplayer-relay). Enter its `wss://` address under **Connection settings** and press **Connect** on each device. GitHub Pages serves the game files only. Rooms, pilot names and scores live in memory. Use a trusted host, since the host browser simulates the match.

## Waves and test flight

[Play Waves](https://stormrunner06106.github.io/Webplane/?mode=waves) for the original alpine dogfights. Enemy pilots search from multiple airstrips, break away after passes and regroup in successive waves.

[Fly with no enemies](https://stormrunner06106.github.io/Webplane/?mode=test) or toggle **Test flight** with **T** on the aircraft selection screen before choosing Classic or Modern. Practice takeoffs, turns, shooting and landings without waves or a score. In a Modern test flight, **Space** and **Ctrl** launch straight ahead without a lock. All weapon timers and flight rules still apply. Restart and switch Test flight off to return to combat.

## Controls

Click or tap **Classic** or **Modern**, or press **1** or **2** to choose. You start parked on Carrier 03. **Restart** and **Fly again** return to aircraft selection.

**Take off** by holding **W + ↓** together. On a touchscreen, hold **Boost** and pull the stick down. The plane lifts off at 36 m/s in Classic or 54 m/s in Modern. Release the controls when the climb begins. If you run off the deck without lifting off, the plane falls into the sea and explodes on impact.

| Action | Classic | Modern |
| --- | --- | --- |
| Pull up or dive, hold for a loop | ↓ / ↑ | ↓ / ↑ |
| Roll left or right | ← / → | ← / → |
| Bank and slide left or right | Hold Q / E | Hold Q / E |
| Increase or decrease throttle | W / S | W / S |
| Toggle landing assist | L | L |
| Switch between cockpit and chase views | C | C |
| Look out over the left or right wing | Hold A / D | Hold A / D |
| Machine gun | Space | Shift |
| Drop bomb | B | B |
| Missile | — | Space |
| Guided interceptor | — | Ctrl |
| Temporary boost | Shift | — |
| Pause or resume | Esc or P | Esc or P |
| Toggle sound | M | M |

**Camera** starts in chase view. Press **C** or tap the camera icon to sit in the cockpit. Classic has analog dials and Modern has digital readouts. Both show airspeed, altitude, an artificial horizon, landing gear and hull condition. Look over either wing and release to return to your chosen view.

Both views rotate with the aircraft. Hold **←** or **→** to roll while flying straight. To turn, bank toward the turn and pull **↓**. At 45° of right bank you climb diagonally right. At 90° you turn right along the horizon. On touch, move the stick sideways to roll, then pull it down. Centering the controls eases the roll back. The plane carries momentum through control changes. Slow down to turn more tightly or pull out of a dive in less space. Climbing trades speed for height.

**Speed** is shown in meters per second and tops out at 150. Hold **S** or **Brake**, then release near 10 m/s for a tight turn. An orange reading warns of lost lift. At zero forward speed the nose falls into a dive. The stall warning shows your descent rate. **W** or **Boost** accelerates the dive. Hold **↓** or pull the stick down to recover while you still have room.

**Aircraft collisions** destroy both planes immediately. Keep your wings and tail clear of other fighters and the bomber. In multiplayer, each pilot loses one life, even during weapon protection. Neither earns a kill for the collision.

**Gun damage** leaves punctures and scorched metal on the struck panels. Full repairs and respawns clear the marks. The stick, throttle and gauges in the cockpit respond to your flight, and the ailerons and elevators move as you roll and pitch.

**Shootdowns** depend on the final hit. A lethal missile explodes on contact. If gunfire destroys an airborne plane, the pilot loses control immediately. A wide camera follows your smoking aircraft until it hits the ground or water. A short flash and expanding fireball give way to smoke and falling debris. Long falls speed up after the first two seconds. In multiplayer the kill counts and the respawn timer starts at the fatal hit.

**High-altitude flight** — After takeoff, pull **↓** to raise the nose, then release the stick to keep climbing. The sky darkens with altitude. Expect reduced visibility in clouds between 700 and 1,000 m.

At **2,000 m** the engine cuts out. Forward speed drops to zero while the red warning shows your descent speed. Release **W** or **Boost**. When you fall below **1,500 m**, press it again to restart. The plane pulls out of the dive automatically. Leave room above the terrain for recovery.

**Land by hand** on the carrier or any airstrip. Approach from either end, aiming down the centerline. When the distance prompt appears, slow down with **S** or **Brake** and release it around 40 m/s in Classic or 60 m/s in Modern. Keep the wings level and center the controls. The gear lowers and the plane settles gently as you approach. Add power and pull up to try again if you miss the runway.

Touch down below 53 m/s in Classic or 73 m/s in Modern, with less than 14° of bank and a descent rate of at most 6 m/s. Landing too fast, too steeply or sideways can wreck the aircraft. The wheels keep rolling after touchdown. Hold **S** or **Brake** to stop sooner, or add power to take off again. Short runs and the carrier deck require stronger braking.

**Landing assist** is optional. Press **L** or tap **Assist** when lined up within 1.7 km. Steering or changing throttle cancels it. Enemy pilots hold fire on short final during a stable approach, but incoming rounds and missiles remain dangerous.

You can fly through treetops without taking damage. Watch your wingtips near mountain slopes, the carrier tower, factories and picnic sites. Hard landings and collisions with solid structures, terrain or water end the flight.

When you crash or lose all hull health, the camera pulls back to show the explosion and falling wreckage. Select **Fly again** after the explosion to choose your next aircraft.

**Hull health** starts at 100%. Your gauge and the bars on damaged or missile-locked enemies show remaining health. Hits leave scorched panels and gray smoke. At 35% or lower, watch for heavy black smoke and sparks. Enemy bullets deal 10 damage and enemy missiles deal 40.

**Slide to adjust your aim.** Hold **Q** to bank and move left or **E** to bank and move right. The plane keeps its nose on heading. When you roll with the stick or arrow keys, slides respond faster and move farther along the tilted wings so you can line up a burst. Release to level the wings and fly straight from the new position. On touchscreens, hold either arrow above the stick.

**Gunsight.** The two wing guns converge on one line and stay together beyond the sight. The green cockpit sight turns gold on lock. In Modern, missiles launch from the wings and leave a visible exhaust trail.

**Enemy fighters** use the same paired tracers and muzzle flashes as your fighter. In Waves they can open fire from 420 m away in five-round bursts. A fighter on your tail can hold position and fire successive bursts. After a crossing pass or surprise attack, it turns back to look for you. Break line of sight behind a ridge to stop incoming fire and change direction to shake the pursuit.

**Classic** has propellers and machine guns. Line up a red fighter with the crosshair. When it turns yellow, the guns lead the target. Both versions have 300 paired shots per magazine and a 2.4-second automatic reload. Each bullet deals 5 damage. A full-strength fighter takes 10 direct pairs or two 55-damage missiles to destroy.

**Modern** has jets, a 2,300-meter radar and guided missiles. The yellow box marks the enemy predicted to be closest to your aim at interception. Space launches a guided missile with a lock within 1,750 meters. Player missiles can follow tighter turns than AI missiles and can switch to a better target if they still have room to turn. Each launch takes 2.6 seconds to recharge.

**Ground strikes** work in combat and test flights. Point the nose down and fire the guns, or fire a jet missile without an air lock to send it straight ahead. Land hits throw sparks and dust and leave a fading scorch mark. Water hits send up spray and ripples. Structures give off sparks and smoke.

**Bombs** carry your aircraft's velocity and get a 32 m/s downward push at release. The dashed gold circle predicts where a bomb released now will hit the terrain. Press **B** or tap **Bomb** on either aircraft. A small camera follows the drop through impact. A new bomb is ready after four seconds.

**Airfield guns** guard enemy runways in combat. Watch for a red AA diamond. The guns fire bursts within 480 m and their rounds cannot reach 150 m above the runway. The altimeter shows height above sea level, so allow for runway elevation. Line up until the diamond turns gold and says **Drop bomb**. A bomb within 44 m destroys the gun for 150 points. You can also hit it with gunfire or a missile. Test flights have no airfield guns.

Both sides fire 170 m/s missiles, just above the jet's 150 m/s top speed. White exhaust trails show the path they have flown. Enemy jets can launch every 6.4 seconds. The red warning counts incoming missiles and shows the distance to the nearest one. It stays on until the last threat is gone. A missile can follow a turn if it stays lined up. A sharp change across its path can make it overshoot, but a last-second turn may still leave you in its path. Use terrain for cover or press Ctrl to draw it away with a guided interceptor. The interceptor recharges in five seconds and fires only when a threat is present.

On a touchscreen, drag the stick to fly, hold either side of the scenery to look over that wing, and use **Boost** and **Brake** for speed. Use **Fire** in Classic or **Missile**, **Gun** and **Defend** in Modern. Clearing a wave earns 500 bonus points and repairs up to 25 points of hull damage.

## What the backend does

1. **Load the mission.** Rust combines [mission.json](backend/mission.json) and [world.json](backend/world.json) and sends the result over a local WebSocket. Three.js uses the aircraft settings, spawn positions, wave rules, camera settings, HUD parameters, terrain seeds and colors to build the scene.
2. **Fly in the browser.** The browser applies controls, simulates combat and animates the instruments every frame. Both modes use the same [Rust pilot compiled to WebAssembly](ai/README.md) for enemy combat. [Bomber escort](src/escort.js) staggers pilot decisions on the flight simulation clock. Waves uses a dedicated Web Worker for each pilot when available.
3. **Track the flight.** The browser reports aircraft, controls, camera, projectiles, HUD, score and wave progress up to 12 times a second during flight, plus immediate updates for mode and view changes. Rust validates each report and keeps the latest snapshot in memory. If the connection drops, the game continues and shows **Local flight** while it retries.

Open the address printed by the launcher with `/mission.json` appended to inspect the starting data or `/state` to inspect the latest snapshot. Only the newest solo game connection is tracked. Closing the server clears the snapshot. The [mission service](backend/README.md) limits tracking to this computer. Multiplayer uses a separate `/rooms` connection for listings, admission, pilot controls and match updates.

To change the scenario, edit the two JSON files and restart the service. For example, set `player.start` to `"airborne"` and `player.position[1]` to `150` in `backend/mission.json` to spawn at 150 meters with airborne opponents. Rebuild the HTML to include the change in offline flights.

## Development

The [Pages workflow](.github/workflows/pages.yml) builds the web release from `main` and includes the [portable game](https://stormrunner06106.github.io/Webplane/offline.html) alongside it. Save the portable HTML file to play without a network connection. Flight tracking is available through the local launcher.

Use Node.js 22.12 or newer and npm. Run `npm ci` and `npm run dev` for the Vite development server, which uses the bundled mission. After editing `src/` or the mission data, run `npm run build` to generate both releases.

- `npm run build:offline` produces the portable root `index.html`. It embeds Three.js, the fonts, licenses and mission, and generates aircraft and textures locally.
- `npm run build:web` produces `dist/web/`. Run `npm run preview:web` to serve it. The engine, game, styles, fonts and [aircraft pack](scripts/aircraft.mjs) have separate content hashes. Supported GPUs use the pack's BC4 markings with a complete mip chain. The game can regenerate the models or markings if the pack or compression support is unavailable.

The hosted game saves the generated 512 × 512 detail texture in browser Cache Storage when available. A change to `src/detail.js` invalidates it. Run `python test/web_release.py` after building to check cold and cached loads, compressed texture uploads and fallback paths.

[Game](src/game.js) connects [Controls](src/controls.js), [FlightCamera](src/camera.js), [Valley](src/world.js) and [Mission](src/mission.js). Mission manages the [player](src/plane.js), [enemies](src/enemy.js), waves and [combat](src/combat.js). Both aircraft types extend `Plane`. [MissionLink](src/link.js) handles startup, snapshots and reconnection.

Run the unit tests and build the local server from the repository root.

```sh
npm test
cargo test --locked --manifest-path ai/Cargo.toml
cargo test --locked --manifest-path backend/Cargo.toml
cargo build --locked --release --manifest-path backend/Cargo.toml
```

For browser checks, install Playwright with `python -m pip install playwright` and `python -m playwright install chromium`, or set `CHROMIUM_PATH` to an existing Chromium executable after installing Playwright.

Skystrike requests the high-performance WebGL 2 adapter. The browser chooses the actual device. The game checks print the renderer in use and request Direct3D 11 on Windows. On a test machine without working GPU drivers, set `SKYSTRIKE_SOFTWARE_GL=1` to run those checks with CPU rendering. Flight physics and pilot decisions run on the CPU in either case.

```sh
python test/connected.py
python test/multiplayer.py
python test/offline.py
python test/embed.py
python ai/check_workers.py
```

### Compare performance

The [release benchmark](test/release_performance.py) compares the previous single file with the current portable and hosted builds. Run it after building both releases.

```sh
npm run build
python test/release_performance.py 56f2d13
```

![Startup, transfer size, CPU and GPU frame times for three Webplane builds](docs/releases.svg)

The chart compares `56f2d13` with `eb675d1` in Chromium on an Intel UHD Graphics 630. The benchmark rotates build order and checks the same mission state at four points in every flight. It saves the graph, raw timings and screenshots in `.test/releases/`.

Startup measures navigation through the first menu render submission on a local HTTP server. Text uses gzip. Each pair of visits starts with an empty browser cache and requests the HTML again on the second visit. The web build transfers more data on the first visit to avoid generating models and markings in the browser. Later visits can reuse unchanged assets. A slow connection or expired cache can change the result.

Both new builds batch fighters that share geometry. Below two screen pixels per metre, fighters use simpler hulls and omit small fittings. The player's aircraft, bombers and aircraft with visible damage or extended landing gear retain full detail. Terrain sections store sunlight and slope per triangle. The closest mountain faces draw first to hide distant rock and snow behind them.

For collision checks, nearby bullet and wing samples reuse the same ordered list of obstacles. Loading, replacing or unloading a section clears those lists.

#### Earlier offline comparison

[The benchmark](test/performance.py) replays the same 30 vs 30 jet escort in two offline builds. With Playwright and Chromium installed, run this command to reproduce the comparison below.

```sh
python test/performance.py e89c3c8 4bd2a93
```

To test new changes, run `npm run build` and omit the second revision. The script compares the first revision with the local `index.html`. It writes the graph, per-phase measurements and paired screenshots to `.test/performance/`.

![Webplane CPU time, GPU time, draw calls, submitted triangles and frame interval before and after optimization](docs/performance.svg)

The graph uses Chromium on an Intel UHD Graphics 630 with Direct3D 11. Runs alternate which build goes first. Each run samples launch, flight, combat and late combat, with 12 warm-up frames and 150 timed frames per phase. The replay checks aircraft positions, velocities, health, active rounds and mission counters at every checkpoint.

Simulation and draw submission measure main-thread elapsed time. Draw submission includes the HUD and terrain streaming. GPU time comes from WebGL timer queries when available. These times can overlap. The display refresh rate can keep the frame interval steady even as the work per frame falls.
