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
| `WS /rooms` | Broadcasts open sessions, handles admissions and relays controls to the host tab and flight frames to its players. |
| `WS /` | Echoes diagnostic messages only to their sender. |

The [browser snapshot](../src/link.js) includes mission progress, the player and enemies, controls, camera, HUD and active rounds. The server checks the snapshot structure, preserves additional fields, and accepts only increasing sequence numbers per connection. Invalid or out-of-order messages receive `invalid_state` or `stale_sequence` errors. The message limit is 128 KiB.

The newest mission connection takes ownership and starts with a blank snapshot. Superseded tabs receive a `superseded` error on their next report. When the active tab disconnects, `connected` becomes false and its last accepted snapshot stays available. Nothing is broadcast to other clients.

## Multiplayer relay

For a PC with multiple network adapters, bind the server to the IPv4 address of the adapter shared with the other players. For example, replace `192.168.1.25` in the following command with your host's LAN address.

```sh
cargo run --locked --release --manifest-path backend/Cargo.toml -- 8766 --lan=192.168.1.25 --play
```

Everyone opens the printed HTTP game link, including the host. The lobby connects to `ws://192.168.1.25:8766/rooms` automatically for this example. Leave **Connection settings** alone. No certificate or public relay is needed for this LAN setup.

The default server permits same-machine play. For trusted LAN play run `cargo run --locked --release --manifest-path backend/Cargo.toml -- 8766 --lan` and share the computer's IPv4 address and port. The LAN listener serves the game and room relay. Flight tracking and diagnostics stay on loopback. To use the HTTPS GitHub Pages client across networks, run the relay behind a TLS reverse proxy with WebSocket upgrades on `/rooms`. Forward the upstream Host as `127.0.0.1:8766` and preserve Origin. Start the relay with `--room-origin=https://stormrunner06106.github.io` to allow that browser origin on this endpoint only.

Room membership lives in memory. The server assigns peer IDs and replaces pending flight frames with newer ones. Only hosts publish state. Closing the owner socket removes the listing and disconnects that room's guests from the match. Callsigns are display names and the host is trusted to simulate the game.

## Verify

Run `cargo test --locked --manifest-path backend/Cargo.toml` from the repository root. The tests use temporary loopback ports and do not launch a browser.
