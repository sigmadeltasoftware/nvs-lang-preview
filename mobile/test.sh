#!/bin/sh
# A starter must build both hosts from its own core. Never reuse an existing project.
set -eu
here=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
cd "$tmp"
case "${1:-}" in
    android|ios) platform=$1; shift ;;
    *) echo "usage: sh mobile/test.sh android [--offline] | ios" >&2; exit 2 ;;
esac
"$here/new" Counter org.example.counter
if "$here/new" Counter org.example.other 2>/dev/null; then
    echo "Reused an existing application directory" >&2
    exit 1
fi
cd Counter
test -x ./build || { echo "Missing native project builder" >&2; exit 1; }
nvs mobile feature . Notes >/dev/null
./build "$platform" "$@"
case "$platform" in
    android) test -s android/app/build/outputs/apk/debug/app-debug.apk ;;
    ios) test -s ios/build/Build/Products/Debug-iphonesimulator/App.app/App ;;
esac
