# Skystrike

[**Play Skystrike in your browser**](https://stormrunner06106.github.io/Webplane/) on desktop, tablet or phone. No installation or account is required.

Fly a propeller fighter or a twin-engine jet through an alpine valley, dodge incoming fire, and take on squadrons of AI pilots. Skystrike is a single-player arcade flight game built with Three.js and Rust.

[![Choose the Classic propeller fighter or the Modern jet in Skystrike.](docs/skystrike.png)](https://stormrunner06106.github.io/Webplane/)

## Play locally

**On Windows, double-click [run.bat](run.bat).** On macOS, Linux, or Git Bash, run `sh run.sh`. Use a browser with WebGL 2 support.

The launcher opens your browser and starts a local Rust service on an available port. Leave its terminal open while playing. The green **Tracking** indicator confirms that Rust has received your flight data. Press Ctrl+C in the terminal to stop the service.

For tracking, install Rust and Cargo or place a [compiled server](backend/README.md) in `backend/`. Cargo downloads dependencies on the first build. If neither Cargo nor a compiled server is available, the launcher opens the offline game.

**To play offline**, open [index.html](https://github.com/StormRunner06106/Webplane/raw/refs/heads/main/index.html) from disk or pass `--offline` to the launcher. The HTML file includes the mission, scenery, models, fonts and AI. It runs without a server or flight tracking.

## Controls

Click or tap **Classic** or **Modern**, or press **1** or **2** to choose. The game waits for your selection before loading the squadron. Your first flight or fire input starts the mission. **Restart** and **Fly again** return to aircraft selection.

| Action | Classic | Modern |
| --- | --- | --- |
| Pull up or dive, hold for a loop | ↓ / ↑ | ↓ / ↑ |
| Turn and roll continuously | ← / → | ← / → |
| Roll around the nose | Q / E | Q / E |
| Increase or decrease throttle | W / S | W / S |
| Look out over the left or right wing | Hold A / D | Hold A / D |
| Machine gun | Space | Shift |
| Missile | — | Space |
| Guided interceptor | — | Ctrl |
| Temporary boost | Shift | — |
| Pause or resume | Esc or P | Esc or P |
| Toggle sound | M | M |

The plane carries momentum through control changes. Slow down to turn more tightly or pull out of a dive in less space. Climbing trades speed for height. Leave room for a downward loop. Hold a left or right arrow for repeated 360° rolls while turning. Release to level the wings. Q and E roll the whole flight frame, including the chase camera.

**Classic** has propellers and machine guns. Line up a red fighter with the crosshair. When it turns yellow, the guns lead the target. Both versions have 20 paired shots per magazine and a 2.4-second automatic reload.

**Modern** has jets, a 1,400-meter radar and guided missiles. The yellow box marks the enemy predicted to be closest to your aim at interception. Space needs a lock. The missile updates its aim as aircraft move and can switch to a better target if it still has room to turn. Each launch takes 2.6 seconds to recharge. A red screen border warns of incoming missiles. Put terrain between you and the missile, break its lock with a hard turn, or press Ctrl to draw it away with a guided interceptor. The interceptor recharges in five seconds and fires only when a threat is present.

On a touchscreen, drag the stick to fly, hold either side of the scenery to look over that wing, and use **Boost** and **Brake** for speed. Use **Fire** in Classic or **Missile**, **Gun** and **Defend** in Modern. Clearing a wave earns 500 bonus points and restores one missing life.

## What the backend does

1. **Load the mission.** Rust combines [mission.json](backend/mission.json) and [world.json](backend/world.json) and sends the result over a local WebSocket. Three.js uses the aircraft settings, spawn positions, wave rules, camera settings, HUD parameters, terrain seeds and colors to build the scene.
2. **Fly in the browser.** The browser applies controls, simulates combat and animates the instruments every frame. Each enemy runs a [Rust pilot compiled to WebAssembly](ai/README.md) in a dedicated Web Worker. If workers are unavailable, the same logic runs on the game thread.
3. **Track the flight.** The browser reports aircraft, controls, camera, projectiles, HUD, score and wave progress up to 12 times a second during flight, plus immediate updates for mode and view changes. Rust validates each report and keeps the latest snapshot in memory. If the connection drops, the game continues and shows **Local flight** while it retries.

Open the address printed by the launcher with `/mission.json` appended to inspect the starting data or `/state` to inspect the latest snapshot. Only the newest game connection is tracked. Closing the server clears the snapshot. The [mission service](backend/README.md) listens only on this computer.

To change the scenario, edit the two JSON files and restart the service. For example, set `player.position[1]` to `150` in `backend/mission.json` to spawn at 150 meters. Rebuild the HTML to include the change in offline flights.

## Development

The [Pages workflow](.github/workflows/pages.yml) publishes the standalone `index.html` whenever that file changes on `main`. The public game runs entirely in the browser. Flight tracking is available through the local launcher.

Use Node.js 22.12 or newer and npm. Run `npm ci` and `npm run dev` for the Vite development server, which uses the bundled mission. After editing `src/` or the mission data, run `npm run build` to regenerate the portable root `index.html`. The release embeds Three.js and the Barlow and Barlow Condensed fonts with their license notices.

[Game](src/game.js) connects [Controls](src/controls.js), [FlightCamera](src/camera.js), [Valley](src/world.js) and [Mission](src/mission.js). Mission manages the [player](src/plane.js), [enemies](src/enemy.js), waves and [combat](src/combat.js). Both aircraft types extend `Plane`. [MissionLink](src/link.js) handles startup, snapshots and reconnection.

Run the unit tests and build the local server from the repository root.

```sh
npm test
cargo test --locked --manifest-path ai/Cargo.toml
cargo test --locked --manifest-path backend/Cargo.toml
cargo build --locked --release --manifest-path backend/Cargo.toml
```

For browser checks, install Playwright with `python -m pip install playwright` and `python -m playwright install chromium`, or set `CHROMIUM_PATH` to an existing Chromium executable after installing Playwright.

```sh
python test/connected.py
python test/offline.py
python test/embed.py
python ai/check_workers.py
```
