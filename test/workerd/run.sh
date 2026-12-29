#!/bin/bash
# The cog on a local workerd: quarz#1681's acceptance probes (a)-(d), P1,
# P2's short case and P4, and the request timeout (moved here from
# Quarz's tools/workerd-acceptance), and the cog's serve, fetch, env and
# wait_until on the runtime, against test/workerd/app built with `--js`
# and served by the glue's pool. CI runs it on the workerd
# ci.yml pins; run it by hand for a new workerd or compatibility date.
#
#   test/workerd/run.sh path/to/quarz path/to/workerd
#
# Ports: 18796 and 18797 (PORT and PORT1 override them). It takes about
# a minute, most of it the build. KEEP=1 keeps the build and workerd's
# log. SLOW=1 adds a response written for 45 s: run it by hand for a
# change to how bodies are sent.
set -u
quarz=$(realpath "$1")
workerd=$(realpath "$2")
here=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp -d)
[ -n "${KEEP:-}" ] && echo "out: $out"
wpid=
trap '[ -n "$wpid" ] && kill "$wpid" 2> /dev/null; [ -n "${KEEP:-}" ] || rm -rf "$out"' EXIT
port=${PORT:-18796}
port1=${PORT1:-18797}
(cd "$here/app" && "$quarz" build --target wasm32-wasip1 --js -o "$out/app.wasm") > "$out/build.log" 2>&1 || {
  cat "$out/build.log"
  echo "test/workerd: the build failed"
  exit 1
}
cp "$here/up.mjs" "$out/"
sed "s/@PORT@/$port/; s/@PORT1@/$port1/" "$here/config.capnp" > "$out/config.capnp"
(cd "$out" && exec "$workerd" serve config.capnp --verbose) > "$out/workerd.log" 2>&1 &
wpid=$!
# (This run's workerd: one already on the ports would answer the
# readiness probes for another program.)
for _ in $(seq 100); do
  grep -q "Listening on .*:$port1\b" "$out/workerd.log" 2> /dev/null && grep -q "Listening on .*:$port\b" "$out/workerd.log" && break
  kill -0 "$wpid" 2> /dev/null || break
  sleep 0.1
done
if ! kill -0 "$wpid" 2> /dev/null || ! grep -q "Listening on .*:$port1\b" "$out/workerd.log"; then
  echo "test/workerd: workerd did not start"
  tail -20 "$out/workerd.log"
  exit 1
fi
curl -s -o /dev/null "http://127.0.0.1:$port/ready"
curl -s -o /dev/null "http://127.0.0.1:$port1/ready"
pass=0
fail=0
# name, expected, got
check() {
  if [ "$2" = "$3" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf 'FAIL %s\n  expected: %s\n  got:      %s\n' "$1" "$2" "$3"
  fi
}
get() { curl -s -w ' %{http_code}' --max-time 20 "${@:3}" "http://127.0.0.1:$1$2"; }

# (Each port's readiness probe was its first instance's first request.)
# (d): an idle instance entered again by each request, its promises
# awaited in that request: the same instance, its count going on.
a=$(get $port /await)
b=$(get $port /await)
check "(d) sequential requests on one instance" "awaited 2 200 awaited 3 200" "$a $b"
# (a), (c), (d): 20 requests at once, in one isolate, each awaiting a
# promise made in its own request: all answered (8 instances at most,
# the others polling for one).
pids=()
for k in $(seq 20); do
  get $port /await > "$out/answer-c$k" &
  pids+=($!)
done
wait "${pids[@]}"
ok=$(grep -l ' 200$' "$out"/answer-c* | wc -l)
check "(c) 20 requests at once" 20 "$ok"
# (b): with a cap of 1, requests at once never wait on another
# request's promise: each polls on its own timer and is served.
pids=()
for k in $(seq 4); do
  get $port1 /await > "$out/answer-b$k" &
  pids+=($!)
done
wait "${pids[@]}"
ok=$(grep -l ' 200$' "$out"/answer-b* | wc -l)
check "(b) 4 requests at once on one instance" 4 "$ok"
# The request timeout (60 s by default, 2 s on `one`): a handler that
# waits on a promise that never settles answers 504, and its instance is
# freed: the next request, at the cap of 1, is served.
check "timeout: a hung event answers 504" "Gateway Timeout
 504" "$(get $port1 /hang)"
check "timeout: the instance is freed" " 200" "$(get $port1 /await | sed 's/^awaited [0-9]*//')"
# P1: a subrequest through a service binding, from Workers.env.
check "P1 service binding" "up said pong 200" "$(get $port /up)"
# Workers.env: each deployment's own bindings.
check "env" "hello from env 200 hello from one 200" "$(get $port /env) $(get $port1 /env)"
# P2 (short): Workers.wait_until's block (500 ms) runs after the
# response, with the event's env; a request while it runs is served (by
# another instance: the event has not ended).
check "P2 after the response" "queued 200" "$(get $port /after)"
check "P2 a request meanwhile" "hello from env 200" "$(get $port /env)"
check "P2 ... while the block ran" 0 "$(grep -c 'after ran' "$out/workerd.log")"
for _ in $(seq 50); do grep -q 'after ran' "$out/workerd.log" && break; sleep 0.1; done
check "P2 the block ran" "after ran: hello from env" "$(grep -o 'after ran: .*' "$out/workerd.log")"
# P4: a subrequest's settlement gets in while another task is busy.
check "P4 settled while busy" "settled while busy: true 200" "$(get $port /busy)"
# Workers.fetch through the runtime's fetch: a redirect followed with
# the client's User-Agent; a gzip body decoded; the cog's refusal and
# the runtime's (an ArgumentError each); a connection that fails.
ua=$(curl -s "http://127.0.0.1:$port/ua")
check "fetch redirect" "200 http://up.test/landed ce=nil cl=nil landed ua=$ua | 302 http://up.test/redirect ce=nil cl=nil  200" "$(get $port /fetch)"
check "fetch gzip" "200 http://up.test/gzip ce=nil cl=nil gzipped 200" "$(get $port /fetch-gzip)"
check "HTTP::Client" "200 landed ua=$ua 200" "$(get $port /client)"
check "fetch refused" "ArgumentError: a URL with userinfo (the runtime drops it): http://***@up.test/ | ArgumentError: the runtime refuses the request: Invalid HTTP method string: FOO 200" "$(get $port /fetch-refused)"
check "fetch connection" "HTTP::Client::ConnectError: the subrequest failed: Network connection lost. 200" "$(get $port1 /fetch-down)"
# Bodies as they are made (#7). The first byte long before the last.
times=$(curl -s -o "$out/events" -w '%{http_code} %{time_starttransfer} %{time_total}' --max-time 20 "http://127.0.0.1:$port/events")
check "a streamed response" "event 0;event 1;event 2; 200" "$(cat "$out/events") ${times%% *}"
check "... comes as it is written" yes "$(echo "$times" | awk '{ print ($3 - $2 > 0.3) ? "yes" : "no: " $0 }')"
check "a streamed response that raises is cut" "a 18" "$(curl -s --max-time 20 "http://127.0.0.1:$port/events-raise"; echo " $?")"
check "... and reported" 1 "$(grep -c 'Cloudflare::Workers (GET /events-raise): ArgumentError: odd' "$out/workerd.log")"
check "a JS error of the procedure's own is reported too" "a 18 1" "$(curl -s --max-time 20 "http://127.0.0.1:$port/events-js-error"; echo " $? $(grep -c 'GET /events-js-error): JS::Error' "$out/workerd.log")")"
# (The client leaves once a piece came; the only instance on this port has
# to serve again.)
curl -sN --max-time 20 "http://127.0.0.1:$port1/endless" 2> /dev/null | head -c 5 > /dev/null
for _ in $(seq 100); do
  grep -q 'endless ended' "$out/workerd.log" && break
  sleep 0.1
done
check "a client that leaves ends the body" 1 "$(grep -c 'endless ended' "$out/workerd.log")"
check "... and frees the instance" "hello from one 200" "$(get $port1 /env)"
check "... without a report" 0 "$(grep -c 'Cloudflare::Workers (GET /endless)' "$out/workerd.log")"
head -c 900000 /dev/zero > "$out/upload"
check "a request's body in pieces" "900000 bytes in pieces 200" "$(get $port1 /upload --data-binary @"$out/upload")"
check "a request's body not read" "not read 200" "$(get $port1 /unread --data-binary @"$out/upload")"
check "... and the instance goes on" "hello from one 200" "$(get $port1 /env)"
check "a body over the limit" "Payload Too Large 413" "$(cat "$out/upload" "$out/upload" | get $port1 /upload-whole --data-binary @-)"
if [ -n "${SLOW:-}" ]; then
  # Past the 35 s the glue gives an event after its response.
  check "a response written for 45 s" "0;1;2;3;4;5;6;7;8;9; 200" "$(get $port /long --max-time 60)"
fi
# (a): no continuation was cancelled for crossing requests.
check "(a) no cancelled continuation" 0 "$(grep -c 'unlikely to run safely\|different request' "$out/workerd.log")"
check "no request ended as hung" 0 "$(grep -ci 'hung\|never resolve' "$out/workerd.log")"

echo "test/workerd: $pass passed, $fail failed"
[ "$fail" = 0 ] || { echo "--- workerd.log (last 30 lines)"; tail -30 "$out/workerd.log"; }
[ "$fail" = 0 ]
