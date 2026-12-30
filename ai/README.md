# Enemy pilots

Each opponent has a separate Rust pilot with its own maneuver history. Vite embeds the WebAssembly module and worker in the offline game. Single Player staggers decisions on the game thread for up to 30 opponents. Waves uses a dedicated browser Web Worker per opponent and falls back to the game thread when workers are blocked. No server, API key, or model download is required.

The pilot reads position, velocity, threat and terrain data up to 12 times per second. The browser checks each pilot's field of view and tests for intervening terrain. Until a pilot spots its target, it receives a waypoint. Once contact is lost, it receives search points based on the last sighting. The Rust pilot chooses a heading and speed, takes firing passes and breaks away to make room before returning. The browser simulates aircraft motion and combat. Single Player assigns bomber interception, fighter cover and carrier strikes. A strike pilot can interrupt a bombing run to evade a threat or pull up over terrain.

In a duel, a fighter keeps a safe tail chase through successive bursts and turns back after a crossing pass. When a pilot loses sight of an opponent, the search uses the last observed track. A surprise attack from the blind spot triggers a defensive reversal based on the pilot's own heading. Neither maneuver grants permission to fire through terrain.

## Rebuilding the pilot

The repository includes `src/pilot.wasm`, so a regular game build needs only Node.js and npm. After editing the Rust code, run the following from the repository root with Rust and Cargo installed.

```sh
rustup target add wasm32-unknown-unknown
cargo test --manifest-path ai/Cargo.toml
cargo build --locked --release --manifest-path ai/Cargo.toml --target wasm32-unknown-unknown
node -e "require('node:fs').copyFileSync('ai/target/wasm32-unknown-unknown/release/skystrike_pilot.wasm', 'src/pilot.wasm')"
node --test ai/wasm.test.mjs
npm run build
```

Commit the Rust changes together with the new `src/pilot.wasm` and root `index.html`.

For an optional browser check, install Playwright with `python -m pip install playwright` and `python -m playwright install chromium`, then run `python ai/check_workers.py`. This runs three independent pilots in an offline Chromium page and checks the fallback with workers disabled. Set `CHROMIUM_PATH` to use an existing Chromium executable.
