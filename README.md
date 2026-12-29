# cloudflare

Cloudflare Workers for [Quarz](https://quarz.dev): serving requests, subrequests and bindings from a program built with `quarz build --target wasm32-wasip1 --js`. Being built; see [quarz-lang/quarz#1681](https://github.com/quarz-lang/quarz/issues/1681) for the design.

This cog is the Quarz project's, not Cloudflare's: it is not made, endorsed or supported by Cloudflare, Inc.

## Use

`Cloudflare::Workers` serves an `HTTP::Handler` (`serve`), sends subrequests (`fetch`; once `serve` was called, `HTTP::Client` and `HTTP.get` do too), reads the deployment's variables (`var`), its KV namespaces (`kv`), its D1 databases (`d1`), its R2 buckets (`r2`), other Workers (`service`) and its other bindings (`env`), and runs work after a response (`wait_until`). `serve` streams both bodies, the request's and the response's. Its API documentation says what each does on Workers, and what it means for a program there.

```quarz
require "http"

app = HTTP.handler do |req|
  HTTP::Server::Response.text("#{Cloudflare::Workers.var("GREETING")}, #{req.path}")
end
Cloudflare::Workers.serve(app)
```

Built with `quarz build --target wasm32-wasip1 --js -o build/app.wasm`, which writes the glue beside it (`build/app.mjs`), it deploys with a Wrangler configuration such as:

```toml
name = "app"
main = "build/app.mjs"
# The date the runtime was tested at (quarz#1681's probes): moving it
# means running them again. Cloudflare::Workers.fetch needs 2024-06-03
# or later (fetch_standard_url). Do not set the
# no_handle_cross_request_promise_resolution flag.
compatibility_date = "2026-12-01"

[vars]
GREETING = "hello"
```

The program's `Cog.toml` names the cog:

```toml
[dependencies]
Cloudflare = { git = "https://github.com/quarz-lang/cloudflare", branch = "main" }
```

The glue's settings (the pool's size, how long a request waits for a free instance, the request timeout, the memory above which an idle instance is dropped) are variables of the same `[vars]`, listed in [Quarz's docs/04](https://github.com/quarz-lang/quarz/blob/main/docs/04-concurrency.md).
