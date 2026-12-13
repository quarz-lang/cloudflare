// Drives a Worker built with `quarz build --target wasm32-wasip1 --js`
// under Node (25 or later, for JSPI), as workerd would call its `fetch`,
// with Node's own Request, Response and Headers: the requests of a JSON
// file, one after another, each printed as its status, its headers in
// order and its body. Used by test/js/run.sh.
//
//   node fetch.mjs path/to/app.mjs path/to/requests.json
//
// A request is `{"method", "url", "headers": [[name, value], ...],
// "body"}`; only `url` is required. A header value is a ByteString, as
// on the wire: UTF-8 text is written as its bytes, one character each
// ("caf\u00c3\u00a9" for "café").
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

// The glue imports its `.wasm` as workerd does, a compiled module, which
// this hook gives it. (From quarz-lang/quarz's tools/wasm-node.mjs at
// e88a4909, MIT No Attribution, as this cog.)
registerHooks({
  load(url, context, next) {
    if (url.endsWith(".wasm")) {
      return {
        format: "module",
        shortCircuit: true,
        source:
          "import { readFileSync } from 'node:fs';" +
          `export default await WebAssembly.compile(readFileSync(new URL(${JSON.stringify(url)})));`,
      };
    }
    return next(url, context);
  },
});

// (The glue starts its program on the first request, as on workerd,
// when it sees the Workers user agent.)
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Cloudflare-Workers" } });

const [glue, file] = process.argv.slice(2);
if (!glue || !file) {
  console.error("usage: node fetch.mjs APP.mjs REQUESTS.json");
  process.exit(2);
}
// (The glue reads the program's arguments after the script: none.)
process.argv.splice(1, process.argv.length - 1, glue);
const { default: worker } = await import(pathToFileURL(glue).href);
const requests = JSON.parse(await readFile(file, "utf8"));
// A header value as JS has it, a ByteString (one character a byte), read
// as the UTF-8 it carries on the wire (as is when it is not).
function utf8(value) {
  const bytes = Uint8Array.from(value, (c) => c.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return value;
  }
}
const kept = [];
const ctx = { waitUntil: (p) => kept.push(p) };
for (const r of requests) {
  const init = { method: r.method ?? "GET", headers: r.headers ?? [] };
  if (r.body !== undefined) init.body = r.body;
  const res = await worker.fetch(new Request(r.url, init), {}, ctx);
  const body = new Uint8Array(await res.arrayBuffer());
  // (Text when it is UTF-8, else its bytes.)
  let printable;
  try {
    printable = JSON.stringify(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    printable = `bytes ${[...body].join(",")}`;
  }
  console.log(`${r.method ?? "GET"} ${r.url}`);
  console.log(`  ${res.status}`);
  for (const [name, value] of res.headers) {
    if (name === "set-cookie") continue;
    console.log(`  ${name}: ${utf8(value)}`);
  }
  for (const c of res.headers.getSetCookie()) console.log(`  set-cookie: ${utf8(c)}`);
  console.log(`  ${printable}`);
}
await Promise.allSettled(kept);
