#!/bin/bash
# Builds the probe Worker into test/production/build/ (app.wasm and its
# glue app.mjs), for `wrangler deploy` from test/production/.
#
#   test/production/build.sh [QUARZ]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
quarz=${1:-quarz}
# (A path is resolved before the cd below; a bare name is looked up.)
case "$quarz" in */*) quarz=$(realpath "$quarz") ;; esac
mkdir -p "$here/build"
(cd "$here/app" && "$quarz" build --target wasm32-wasip1 --js -o "$here/build/app.wasm")
ls -l "$here/build"
