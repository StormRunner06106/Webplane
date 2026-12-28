# Skystrike mission service

The Rust server supplies a mission and keeps the latest flight snapshot in memory. The browser runs the single-player flight, enemy AI and combat. Stopping the server discards the snapshot. The next flight always starts from the configured mission.

## Run

Use stable Rust and Cargo. On Windows, install the MSVC build tools or a GNU toolchain with `dlltool` and its assembler on PATH. From the repository root, run

```sh
cargo run --locked --release --manifest-path backend/Cargo.toml -- 0 --play
```

This binds an available loopback port and opens the game in your browser. Omit `--play` to start the server without opening a browser. Omit the port to use `http://127.0.0.1:8766/`. The server prints its actual address on startup. Stop it with Ctrl+C.

The server reads [mission.json](mission.json) and [world.json](world.json) at startup. Restart it after editing those files. To run the compiled executable outside Cargo, place it beside both JSON files in the `backend` directory, with the standalone `index.html` one level above.

## Local endpoints

| Path | Purpose |
| --- | --- |
| `GET /` | Serves the current root `index.html` with a marker enabling the connection for this page. The file on disk remains playable offline. |
| `GET /mission.json` | Returns the mission with the contents of `world.json` under `world`. |
| `GET /state` | Returns `{"connected":false,"state":null}` before the first flight and the most recent complete snapshot thereafter. |
| `WS /mission` | Sends `{"type":"mission","mission":{…}}` when the browser connects. Accepts `{"type":"state","state":{…}}` and replies `{"type":"tracked","seq":1}` with the accepted sequence number. |
| `WS /` | Echoes diagnostic messages only to their sender. |

The [browser snapshot](../src/link.js) includes mission progress, the player and enemies, controls, camera, HUD and active rounds. The server checks the snapshot structure, preserves additional fields, and accepts only increasing sequence numbers per connection. Invalid or out-of-order messages receive `invalid_state` or `stale_sequence` errors. The message limit is 128 KiB.

The newest mission connection takes ownership and starts with a blank snapshot. Superseded tabs receive a `superseded` error on their next report. When the active tab disconnects, `connected` becomes false and its last accepted snapshot stays available. Nothing is broadcast to other clients.

## Verify

Run `cargo test --locked --manifest-path backend/Cargo.toml` from the repository root. The tests use temporary loopback ports and do not launch a browser.
