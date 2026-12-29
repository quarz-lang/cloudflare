#!/bin/bash
# The cog's typed bindings against miniflare's simulators, which run on
# workerd: builds test/bindings/app with --js, and compares what run.mjs
# prints with app.out. (A simulator is not production: its messages, and
# KV's consistency, may differ.) Needs what test/js/run.sh needs, and
# miniflare: `npm ci --ignore-scripts` in this directory first.
#
#   test/bindings/run.sh [QUARZ]
set -u
here=$(cd "$(dirname "$0")" && pwd)
quarz=${1:-quarz}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
(cd "$here/app" && "$quarz" build --target wasm32-wasip1 --js -o "$out/app.wasm") > "$out/build.log" 2>&1 || {
  cat "$out/build.log"
  echo "test/bindings: the build failed"
  exit 1
}
timeout 120 node "$here/run.mjs" "$out/app.mjs" > "$out/got" 2> "$out/err"
rc=$?
if [ $rc -ne 0 ] || ! diff -u "$here/app.out" "$out/got"; then
  echo "test/bindings: FAIL (exit $rc)"
  cat "$out/err"
  exit 1
fi
echo "test/bindings: passed"
