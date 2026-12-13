#!/bin/bash
# The cog's tests that need JS (quarz test runs on the host, where the
# bridge raises NotImplementedError): builds test/js/app with --js, and
# compares what test/js/fetch.mjs prints for app.requests.json with
# app.out. Needs a quarz built from Quarz's main with its JSPI runtime,
# wasi-sdk, Binaryen and Node 25 or later (CLAUDE.md).
#
#   test/js/run.sh [QUARZ]
set -u
here=$(cd "$(dirname "$0")" && pwd)
quarz=${1:-quarz}
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
(cd "$here/app" && "$quarz" build --target wasm32-wasip1 --js -o "$out/app.wasm") > "$out/build.log" 2>&1 || {
  cat "$out/build.log"
  echo "test/js: the build failed"
  exit 1
}
node "$here/fetch.mjs" "$out/app.mjs" "$here/app.requests.json" > "$out/got" 2> "$out/err"
rc=$?
if [ $rc -ne 0 ] || ! diff -u "$here/app.out" "$out/got"; then
  echo "test/js: FAIL (exit $rc)"
  cat "$out/err"
  exit 1
fi
echo "test/js: passed"
