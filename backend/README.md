# Skystrike socket service

This standalone Rust service listens for WebSocket connections on the local machine. It echoes text and binary messages back to their sender and responds to WebSocket pings. It has no game state, player accounts, or multiplayer protocol. Skystrike runs entirely offline without starting this service.

## Run

Use a stable Rust toolchain with Cargo. On Windows, use the normal MSVC build tools or a GNU toolchain with `dlltool` and its assembler available on PATH.

From the repository root, run

```sh
cargo run --locked --release --manifest-path backend/Cargo.toml
```

The default address is `ws://127.0.0.1:8766`. Append `-- 9000` for a different port or `-- 0` to have the operating system choose one. The server prints the bound address on startup. Stop it with Ctrl+C.

Four workers handle independent connections. The service limits messages to 64 KiB and applies a five-second handshake read timeout and a 60-second idle read timeout.

## Test

```sh
cargo test --locked --manifest-path backend/Cargo.toml
```

The tests open temporary loopback sockets to verify the handshake, text and binary echoes, ping and close replies, and message size limit.
