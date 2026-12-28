#!/bin/sh
set -eu

cd "$(dirname "$0")"
if [ ! -f index.html ]; then
    echo "Skystrike needs index.html in the same folder as run.sh." >&2
    exit 1
fi

case "$(uname -s)" in
    Darwin) exec open "$PWD/index.html" ;;
    Linux) exec xdg-open "$PWD/index.html" ;;
    MINGW*|MSYS*|CYGWIN*) exec ./run.bat ;;
    *) echo "Open $PWD/index.html in your browser to play Skystrike." >&2; exit 1 ;;
esac
