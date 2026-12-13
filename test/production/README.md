# The production probe

quarz-lang/quarz#1681 §5's acceptance on production Workers. It measures what a local workerd cannot: the 30 s limit after a response, the abort on a client's disconnect, the frozen clock, memory and churn under the glue's pool, and a cold start's CPU time.

**Deploying is the maintainer's step.** It needs a Cloudflare account and Wrangler logged in to it. Delete the Worker after the run. Keep the Worker's host and the account out of the issue: paste the outputs with the host replaced by `<worker>`.

## Run

From this directory, with a `quarz` built from Quarz's main (with its JSPI runtime) and Wrangler:

1. `./build.sh path/to/quarz` writes `build/app.wasm` and its glue `build/app.mjs`.
2. `wrangler deploy` deploys `quarz-cog-probe` (`wrangler.toml`: compatibility date 2026-12-01, Workers Logs on).
3. In a second terminal: `wrangler tail quarz-cog-probe --format pretty > tail.log`.
4. Wait a minute, so that no instance is warm. Then run `./probe.sh https://<worker> 50`, keeping its output. Wait 60 s after it ends, so the P2 block has run out.
5. Stop the tail, then `wrangler delete quarz-cog-probe`.

## Checklist

Record each line's result on #1681, against what the design expects.

| # | Measurement | Where | What to record (expected) |
|---|---|---|---|
| 1 | (d) sequential requests | `probe.sh` "(d)" | The hit counts. Rising counts mean one instance was reused; 1 again means a new instance (no error either way). |
| 2 | P1 an internet subrequest | "P1" | `200 https://example.com/ … bytes` |
| 3 | P2's 30 s overrun | `tail.log`, `probe: after N s` | The last N before `after: cancelled`, or none (expected about 30; the glue drops the instance at 35 s). Did "after: done" (40 s) appear? It should not. |
| 4 | P3 abort on a disconnect | `tail.log`, `probe: slow …` | `slow: cancelled at …` (an abort reached the request) or `slow: done` (it ran on). This sets `QUARZ_REQUEST_TIMEOUT`'s default (#1681). |
| 5 | P4 frozen clock | "P4" | `busy` 0 (frozen) or about 30 ms (not); `io` above 0 (the clock moves at I/O). |
| 6 | Memory, N parked requests | "memory" | The status counts: all 200, or errors: a memory limit in `tail.log` ("exceeded memory"), or a 503 (the pool at its cap, 256 in `wrangler.toml`). Raise N (100, 200) until it fails; record the largest N that passed, and why the next failed. |
| 7 | Cold instance CPU | Workers Logs (dashboard → the Worker → Logs) | `cpuTime` of the first `/await` (cold) against the next four (reused). Compare it with the Free plan's 10 ms. |
| 8 | Churn, N single-use requests | "churn", and `tail.log` | All 200, and no memory error. (The glue logs "an instance was not reused" once per isolate, not per request.) |

Also record:
- the wasm's size (`build/`), and the upload size `wrangler deploy` printed;
- the date, and Quarz's and the cog's commits.
