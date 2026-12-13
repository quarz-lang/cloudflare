# The local workerd of test/workerd/run.sh: the program twice, with the
# pool's default cap (`main`) and with a cap of 1 and a request timeout
# of 2 s instead of the default 60 s (`one`); the service its
# subrequests go to (`up`), as a binding and as the global outbound; and
# `down`, a closed port.
using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [(name = "main", worker = .main), (name = "one", worker = .one), (name = "up", worker = .up),
              (name = "down", external = (address = "127.0.0.1:1", http = ()))],
  sockets = [
    (name = "main", address = "127.0.0.1:@PORT@", http = (), service = "main"),
    (name = "one", address = "127.0.0.1:@PORT1@", http = (), service = "one"),
  ],
);
const main :Workerd.Worker = (
  modules = [(name = "app.mjs", esModule = embed "app.mjs"), (name = "app.wasm", wasm = embed "app.wasm")],
  bindings = [(name = "UP", service = "up"), (name = "GREETING", text = "hello from env")],
  globalOutbound = "up",
  compatibilityDate = "2026-12-01",
);
const one :Workerd.Worker = (
  modules = [(name = "app.mjs", esModule = embed "app.mjs"), (name = "app.wasm", wasm = embed "app.wasm")],
  bindings = [(name = "UP", service = "up"), (name = "GREETING", text = "hello from one"),
              (name = "QUARZ_MAX_INSTANCES", text = "1"), (name = "QUARZ_REQUEST_TIMEOUT", text = "2000")],
  globalOutbound = "down",
  compatibilityDate = "2026-12-01",
);
const up :Workerd.Worker = (
  modules = [(name = "up.mjs", esModule = embed "up.mjs")],
  compatibilityDate = "2026-12-01",
);
