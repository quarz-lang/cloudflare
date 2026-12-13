# The production probe

quarz-lang/quarz#1681 §5's acceptance on production Workers. It measures what a local workerd cannot:
- the 30 s limit after a response;
- the abort on a client's disconnect;
- the frozen clock;
- memory and churn under the glue's pool;
- a cold start's CPU time.

**Deploying is the maintainer's step.** It needs a Cloudflare account, and Wrangler logged in to it. Delete the Worker after the run.

**Keep private details out of the issue.** When pasting outputs, replace the Worker's host with `<worker>`, and leave out the account. Keep the tail's log outside this checkout: it holds the host in every request.

## Run

From this directory, with a `quarz` built from Quarz's main (with its JSPI runtime) and Wrangler:

1. `./build.sh path/to/quarz` writes `build/app.wasm` and its glue, `build/app.mjs`.
2. `wrangler deploy` deploys `quarz-cog-probe`. `wrangler.toml` sets compatibility date 2026-12-01 and turns Workers Logs on.
   - P4's busy loop is a few ms of CPU, within the Free plan's 10 ms.
   - The churn stage and the memory stage each make N requests.
3. In a second terminal: `wrangler tail quarz-cog-probe --format json > ~/probe-tail.json`. The JSON keeps each event's outcome: `ok`, `exceededCpu`, `exceededMemory`, `canceled`.
4. Run `./probe.sh https://<worker> 50` and keep its output. It ends by queueing P2's 40 s block: wait 60 s after it.
5. Stop the tail. Read row 7 in Workers Logs (the dashboard, the Worker, Logs) while the Worker still exists.
6. `wrangler delete quarz-cog-probe`.

## Checklist

Record each result on #1681, against what the design expects.

| # | Measurement | Where | What to record (expected) |
|---|---|---|---|
| 1 | (d) sequential requests | `probe.sh` "(d)" | The hit counts. Rising counts mean one instance was reused; `hit 1` means a fresh instance (no error either way). |
| 2 | P1 an internet subrequest | "P1" | `200 https://example.com/ … bytes` |
| 3 | P2's 30 s overrun | the tail: `probe: after N s` | The last N (expected about 30). Also workerd's message that `waitUntil` tasks were cancelled, if there is one, and the event's outcome. Past the limit the block's timers never fire, so its lines just stop: no `after: done`. A later request may log the glue's "an instance was dropped: its event ran past 30 s after its response". |
| 4 | P3 abort on a disconnect | the tail: `probe: slow …` | One of three outcomes. **(i)** `slow: cancelled after …`: the abort reached the handler as `Task::Cancelled`. **(ii)** `slow: done`: the request ran on. **(iii)** The lines stop after a few seconds with neither: workerd ended the request's context. In (iii) the instance stays held in the pool, its request timer gone with the context: record it, it is a bug to file. If no `slow 1 s` line appears at all, the client left before the Worker ran: rerun with a longer `--max-time`. |
| 5 | P4 frozen clock | "P4" | Frozen: `busy 0`, the turns at 100000, `io` above 0 (the clock moves at I/O). Not frozen: `busy` about 30 ms, fewer turns. |
| 6 | Memory, N parked requests | "memory" | The status counts: all 200, or errors. An error is a memory limit (the tail's `exceededMemory`) or a 503 (the pool at its cap, 256 in `wrangler.toml`). Raise N (100, 200) until it fails, with `./probe.sh <url> N`; record the largest N that passed, and why the next one failed. The client cannot tell whether the N requests shared one isolate (each 128 MB), so a pass bounds per-isolate memory only if they did. |
| 7 | Cold instance CPU | Workers Logs | The `cpuTime` of the request that logged `probe: await hit 1` (cold), against those that logged hits 2–5 (reused). Compare with the Free plan's 10 ms. A fresh deploy has no instance, so (d)'s first request starts one. |
| 8 | Churn, N single-use requests | "churn", and the tail | All 200, and the counts of `left hit 1` (fresh instances) against higher hits (reused ones: idle instances left by an earlier stage). No `exceededMemory`. The glue logs "an instance was not reused" once per isolate, not per request. |

Also record:
- the wasm's size (`build/`), and the upload size `wrangler deploy` printed;
- the date, and Quarz's and the cog's commits.
