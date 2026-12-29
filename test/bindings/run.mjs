// Serves the application of test/bindings/app on miniflare, with its
// simulators of the bindings, and prints each route's answer. Used by
// test/bindings/run.sh.
//
//   node run.mjs path/to/app.mjs
import { readFileSync } from "node:fs";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const glue = process.argv[2];
if (!glue) {
  console.error("usage: node run.mjs APP.mjs");
  process.exit(2);
}
const compatibilityDate = "2026-12-01";
const mf = new Miniflare(convertV4MiniflareOptions({
  workers: [
    {
      name: "main",
      modules: [
        { type: "ESModule", path: "app.mjs", contents: readFileSync(glue, "utf8") },
        { type: "CompiledWasm", path: "app.wasm", contents: readFileSync(glue.replace(/\.mjs$/, ".wasm")) },
      ],
      compatibilityDate,
      bindings: { GREETING: "hello", EMPTY: "", OBJ: { a: 1 }, NUL: null },
      kvNamespaces: ["KV"],
      d1Databases: ["DB"],
      r2Buckets: ["FILES"],
      // (EXT: a service nothing listens for.)
      serviceBindings: { UP: "up", EXT: { external: { address: "127.0.0.1:1", http: {} } } },
    },
    {
      name: "up",
      modules: true,
      script: readFileSync(new URL("up.js", import.meta.url), "utf8"),
      compatibilityDate,
    },
  ],
}));
try {
  // (Written by another program: metadata this cog would not write.)
  const kv = await mf.getKVNamespace("KV", "main");
  await kv.put("raw", "v", { metadata: { n: 9007199254740992 } });
  await kv.put("raw/z", "v", { metadata: 1 });
  for (const route of ["/vars", "/values", "/lists", "/refusals", "/d1-rows", "/d1-changes", "/d1-refusals", "/r2-objects", "/r2-lists", "/r2-refusals", "/service", "/service-errors"]) {
    const res = await mf.dispatchFetch(`http://app.test${route}`);
    console.log(`${route} ${res.status}`);
    process.stdout.write(await res.text());
  }
} finally {
  await mf.dispose();
}
