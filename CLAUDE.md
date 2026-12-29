# Working on cloudflare

A cog of Quarz (github.com/quarz-lang/quarz): its rules apply here.
Code, comments, commit messages and the docs are in English.

## Layout

- `Cog.toml` (`module = "Cloudflare"`), `src/` (declarations only), `test/*_test.qz`
  (`require "test"`, Test::Case), README.md, LICENSE.
- The Cloudflare Workers runtime for programs built with
  `quarz build --target wasm32-wasip1 --js`: written over the standard
  library's `js` (the bridge to JavaScript) and `http` modules, it
  provides `Cloudflare::Workers` (`serve`, `fetch`, `env`, `var`,
  `wait_until`) and typed bindings (`Cloudflare::KV` from `Workers.kv`,
  `Cloudflare::D1` from `Workers.d1`, `Cloudflare::R2` from `Workers.r2`,
  `Cloudflare::Service` from `Workers.service`, #6). Its design and
  decisions are in quarz-lang/quarz#1681 (section 4). `FetchTransport` is the runtime's
  `fetch` as an `HTTP::Transport`, which `serve` installs for
  `HTTP::Client` (quarz-lang/quarz#1787), or a service binding's.
  `src/streams.qz` joins JS streams to `HTTP`'s bodies, for `serve` (#7).

## Before committing

```sh
quarz check
quarz test              # interpreted
quarz test --release    # compiled
quarz test --doc        # the doc comments' examples
quarz doc --check
```

Use a `quarz` built from Quarz's main (`cargo build --release` there).
`quarz test` runs on the host, where the bridge raises
`NotImplementedError`: what needs JS is tested by `test/js/run.sh`, which
builds the programs of `test/js/` with `--js` and drives them under
Node (25 or later) with its own Request, Response and Headers. It needs
a Quarz built from main with its JSPI runtime (`cargo build --release
-p quarz-vm-jspi --features crypto --target wasm32-wasip1` there), wasi-sdk and Binaryen,
as CI installs them.
`test/workerd/run.sh path/to/quarz path/to/workerd` runs the program of
`test/workerd/` on a local workerd (the runtime itself, with the glue's
pool). CI runs it too, on the workerd ci.yml pins; the pin and the
compatibility date in `test/workerd/config.capnp` move together.
`test/bindings/run.sh` runs the program of `test/bindings/` on miniflare,
whose simulators stand for KV, D1, R2 and another Worker:
`npm ci --ignore-scripts` in `test/bindings` first. Its lock file's workerd is the one ci.yml pins,
and moves with it, as does the compatibility date in its `run.mjs`.

## What to load, and when

The rules about commits, pull requests and issues are the same in every
Quarz repository and are in skills: load the skill before the activity,
every time. The bullets after the table are the rules that cannot wait
for a skill to be loaded; they do not replace one.

| When | Skill |
|---|---|
| a branch's first commit; opening, describing or updating a pull request (a rebase, a force-push, a changed body); asking for a review, doing one or receiving its findings; marking a pull request ready; after one is merged or closed | `pull-requests` |
| filing an issue; recording a decision on one; finding a bug outside the pull request's scope | `issues` |
| starting or waiting for a long command (tests, builds, CI) | `long-jobs` |

- Work on a branch. Every pull request opens as a draft, as soon as the
  branch has its first commit, and its diff is reviewed by an agent
  other than its author before it leaves draft; it leaves draft only
  when that review, every local check above and CI have passed, and
  from then on every change is reviewed before it is pushed. Fix the
  findings that need no decision from the user; keep the ones that do,
  go on, and ask about them together when the work is done. When two
  review rounds of one pull request have each found a soundness hole,
  stop patching and report the holes and the options to the user.
- A bug found while implementing or reviewing that is outside the pull
  request's scope is filed as an issue that says which pull request
  found it, not fixed in that pull request nor left in a comment.
- Stage files by explicit path. A commit message says what changed and
  why. No `Claude-Session:` line in a commit message, no Claude session
  URL in a pull request's description.
- When a pull request is merged or closed, remove what it left behind at
  once (its worktree, its branches, the scratch directories):
  `pull-requests`, section 6.
- Never print secrets (a Worker's secrets and API tokens); tests use made-up values.
  Leave credential commands to the user (`! command`) unless they ask.
- The cog defines no version constant (`Foo::VERSION`): its version is
  `Cog.toml`'s, and a fetched cog's is its tag's (Quarz's docs/10).
