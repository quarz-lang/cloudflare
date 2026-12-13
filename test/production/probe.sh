#!/bin/bash
# Drives the deployed probe Worker (README.md) for the measurements a
# client can make, and prints what to paste into quarz#1681. P2, P3's
# outcome and the CPU times are read from `wrangler tail` and Workers
# Logs (README.md says which line means what).
#
#   test/production/probe.sh https://<worker's host> [N]
#
# N (50) is the number of churned single-use requests and of concurrent
# parked ones. Churn runs before the parked requests (which leave
# instances the churn would reuse), and P2 runs last and alone (a stage
# that kills the isolate would cut it short).
set -u
if [ $# -lt 1 ]; then
  echo "usage: $0 https://<worker's host> [N]" >&2
  exit 2
fi
base=${1%/}
n=${2:-50}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
get() { curl -s -w ' [%{http_code} %{time_total}s]' --max-time 60 "$base$1"; echo; }

echo "== (d) sequential requests (hit 1 is a fresh instance; rising, one reused)"
for _ in 1 2 3 4 5; do get /await; done

echo "== P1 an internet subrequest through Workers.fetch"
get /fetch

echo "== P4 the clock: a busy loop, then a subrequest (frozen: busy 0, turns 100000)"
for _ in 1 2 3; do get /clock; done

echo "== P3 a client gone after 3 s (see tail: 'slow 1 s' first, then the outcome)"
curl -s -o /dev/null --max-time 3 "$base/slow?secs=10"
echo "client left at $(date -u +%H:%M:%S)"
sleep 12

echo "== churn: $n sequential single-use requests (counts of their bodies; 'left hit 1' is fresh)"
for _ in $(seq "$n"); do curl -s -w ' %{http_code}\n' --max-time 60 "$base/leave"; done | sort | uniq -c

echo "== memory: $n concurrent requests parked 5 s (counts of their bodies' statuses)"
for k in $(seq "$n"); do
  curl -s -o /dev/null -w '%{http_code}\n' --max-time 60 "$base/park?ms=5000" > "$tmp/p$k" &
done
wait
sort "$tmp"/p* | uniq -c

echo "== P2 a 40 s wait_until block, alone (see tail: the last 'after N s')"
sleep 10
get "/after?secs=40"
echo "queued at $(date -u +%H:%M:%S); wait 60 s before reading the tail"

echo "== done at $(date -u +%H:%M:%S)"
