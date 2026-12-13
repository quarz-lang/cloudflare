#!/bin/bash
# Drives the deployed probe Worker (README.md) for the measurements a
# client can make, and prints what to paste into quarz#1681. P2, P3's
# outcome and the CPU times are read from `wrangler tail` and Workers
# Logs meanwhile (README.md says which line means what).
#
#   test/production/probe.sh https://<worker's host> [N]
#
# N (50) is the number of concurrent parked requests and of churned
# single-use ones.
set -u
base=${1%/}
n=${2:-50}
get() { curl -s -w ' [%{http_code} %{time_total}s]' --max-time 60 "$base$1"; echo; }

echo "== (d) sequential requests (one instance: hit counts going on)"
for _ in 1 2 3 4 5; do get /await; done

echo "== P1 an internet subrequest through Workers.fetch"
get "/fetch?url=https://example.com/"

echo "== P4 the clock: busy 30 ms loop, then a subrequest (frozen: busy 0)"
for _ in 1 2 3; do get /clock; done

echo "== P3 a client gone after 1 s (see tail: 'slow: cancelled' or 'slow: done')"
curl -s -o /dev/null --max-time 1 "$base/slow?secs=10"
echo "client left at $(date -u +%H:%M:%S)"

echo "== P2 a 40 s wait_until block (see tail: the last 'after N s')"
get "/after?secs=40"
echo "queued at $(date -u +%H:%M:%S)"

echo "== memory: $n concurrent requests parked 5 s"
tmp=$(mktemp -d)
for k in $(seq "$n"); do
  curl -s -o /dev/null -w '%{http_code}\n' --max-time 60 "$base/park?ms=5000" > "$tmp/p$k" &
done
wait
sort "$tmp"/p* | uniq -c
rm -rf "$tmp"

echo "== churn: $n sequential single-use requests"
codes=$(for _ in $(seq "$n"); do curl -s -o /dev/null -w '%{http_code}\n' --max-time 60 "$base/leave"; done | sort | uniq -c)
echo "$codes"

echo "== done at $(date -u +%H:%M:%S); now read tail and Workers Logs (README.md)"
