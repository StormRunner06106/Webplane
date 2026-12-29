#!/bin/sh
set -eu

cd "$(dirname "$0")"
if [ ! -f index.html ]; then
    echo "Skystrike needs index.html in the same folder as run.sh." >&2
    exit 1
fi

platform=$(uname -s)
case "$platform" in
    MINGW*|MSYS*|CYGWIN*) exec ./run.bat "$@" ;;
esac

mode=${1:-}
if [ "$mode" != "--offline" ]; then
    if [ "$mode" = "--lan" ]; then
        set -- 8766 --lan --play
    else
        set -- 0 --play
    fi
    if [ -x ./backend/skystrike-socket ]; then
        exec ./backend/skystrike-socket "$@"
    fi
    if [ -f backend/Cargo.toml ] && command -v cargo >/dev/null 2>&1; then
        exec cargo run --locked --release --manifest-path backend/Cargo.toml -- "$@"
    fi
    if [ "$mode" = "--lan" ]; then
        echo "LAN play needs Cargo or a multiplayer build of backend/skystrike-socket." >&2
        exit 1
    fi
fi

echo "Starting Skystrike offline without flight tracking."
case "$platform" in
    Darwin) exec open "$PWD/index.html" ;;
    Linux) exec xdg-open "$PWD/index.html" ;;
    *) echo "Open $PWD/index.html in your browser to play Skystrike." >&2; exit 1 ;;
esac
