// Drives a Worker built with `quarz build --target wasm32-wasip1 --js`
// under Node (25 or later, for JSPI), as workerd would call its `fetch`:
// the requests of a JSON file, one after another, each printed as its
// status, its headers in order and its body. Used by test/js/run.sh.
//
// Node's header values are ByteStrings (one character a byte); workerd's
// are text, read from and written as UTF-8. The driver gives the Worker
// workerd's: the request's values read as UTF-8 (U+FFFD for a byte that
// is not), and a `Headers` whose values go out as their UTF-8 bytes.
//
//   node fetch.mjs path/to/app.mjs path/to/requests.json
//
// A request is `{"method", "url", "headers": [[name, value], ...],
// "body"}`; only `url` is required. In place of `body`, `pieces` sends a
// body piece by piece, 5 ms apart, which fails at a piece `null`; a drop
// of it is printed. `hold` (ms) waits before the answer's body is read,
// and `leave` drops it after its first piece. A body that came in several
// pieces is printed as such, and one cut short with its error. A header value is given as its bytes
// on the wire, one character a byte ("caf\u00c3\u00a9" for "café").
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
// What workerd does with the bytes of a header value it reads.
const lenient = (value) =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(Uint8Array.from(value, (c) => c.charCodeAt(0)));
// And with a value it writes: its UTF-8 bytes, a character each here.
const wire = (value) => String.fromCharCode(...new TextEncoder().encode(String(value)));
globalThis.Headers = class extends Headers {
  append(name, value) { super.append(name, wire(value)); }
  set(name, value) { super.set(name, wire(value)); }
};
// The upstream of Cloudflare::Workers.fetch: the runtime's `fetch`
// stubbed, for `https://upstream.test/...` only, each call printed (with
// an abort of its signal). As workerd's (2026-12-01), it refuses a GET or
// HEAD with a body and the methods workerd refuses, rejecting with a
// TypeError, fails a connection with a rejected `Error` ("Network
// connection lost."), gives no body to HEAD, and joins a repeated field
// but Set-Cookie (Node's Headers does that).
const upstreamLog = (line) => console.log(`  upstream: ${line}`);
globalThis.fetch = (url, init = {}) => {
  // (workerd never throws here, but a runtime might: the cog's case.)
  if (new URL(url).pathname === "/sync-throw") throw new Error("thrown at the call");
  return upstream(url, init);
};
const upstream = async (url, init) => {
  const u = new URL(url);
  if (u.hostname !== "upstream.test") throw new Error(`Network connection failed: no stub for ${u.hostname}`);
  const method = String(init.method ?? "GET").toUpperCase();
  // (workerd sends TRACE, which Node, by the Fetch standard, refuses.)
  if (["CONNECT", "TRACK"].includes(method)) throw new TypeError("Invalid HTTP method string");
  if ((method === "GET" || method === "HEAD") && init.body !== undefined) {
    throw new TypeError("Request with a GET or HEAD method cannot have a body.");
  }
  const headers = new Headers(init.headers);
  const body = init.body === undefined ? "" : ` body=${new TextDecoder().decode(init.body)}`;
  const xh = headers.has("x-h") ? ` x-h=${utf8(headers.get("x-h"))}` : "";
  // (Quarz's version in its client's User-Agent moves with each release.)
  const ua = utf8(headers.get("user-agent")).replace(/^quarz-http\/[0-9.]+$/, "quarz-http/VERSION");
  upstreamLog(`${init.method} ${u.pathname} ua=${ua} ` +
              `redirect=${init.redirect}${body}${xh}`);
  init.signal?.addEventListener("abort", () => upstreamLog(`aborted ${u.pathname}`));
  const path = u.pathname;
  const respond = (body, options) => new Response(method === "HEAD" ? null : body, options);
  const redirect = (status, location) =>
    new Response(null, { status, headers: location ? { location } : {} });
  if (path === "/ok") {
    return respond("hello", { headers: [["x-up", "1"], ["set-cookie", "a=1"], ["set-cookie", "b=2"]] });
  }
  const hops = path.match(/^\/redirect\/(\d+)$/);
  if (hops) {
    const n = Number(hops[1]);
    return n > 0 ? redirect(302, `/redirect/${n - 1}`) : respond("landed");
  }
  if (path === "/see-other") return redirect(303, "/echo");
  if (path === "/temporary") return redirect(307, "/echo");
  if (path === "/echo") return respond(`${init.method}${body}`);
  if (path === "/bad-location") return redirect(302, "ftp://elsewhere/");
  if (path === "/backslash") return redirect(302, "https://evil.test\\@upstream.test/ok");
  if (path === "/userinfo") return redirect(302, "https://user:pw@upstream.test/ok");
  if (path === "/moved-body") return new Response("moved", { status: 302, headers: { location: "/ok" } });
  if (path === "/pieces") {
    // (An empty chunk in the middle, which is not the end.)
    const stream = new ReadableStream({
      start(controller) {
        for (const s of ["ab", "", "cd"]) controller.enqueue(new TextEncoder().encode(s));
        controller.close();
      },
    });
    return new Response(stream);
  }
  if (path === "/no-location") return redirect(302, null);
  if (path === "/big") return respond("x".repeat(100));
  if (path === "/slow") {
    return new Promise((_, reject) =>
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  }
  if (path === "/ctl") return respond("x", { headers: { "x-ctl": "a\u0001b" } });
  if (path === "/two-locations") {
    return new Response(null, { status: 302, headers: [["location", "/a"], ["location", "/b"]] });
  }
  if (path === "/slow-body") {
    // (A first chunk, then nothing until the request is aborted.)
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("a"));
        init.signal.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
      },
    });
    return new Response(stream);
  }
  if (path === "/fail") throw new Error("Network connection lost.");
  if (path === "/refuse") throw new TypeError("Invalid header name.");
  if (path === "/throw") throw new RangeError("odd");
  if (path === "/length") return respond("hello", { headers: { "content-length": "5", "x-up": "1" } });
  if (path === "/gzip-upper") {
    // (Left encoded by workerd: only an exact `gzip` or `br` is decoded.)
    return respond("\x1f\x8b", { headers: { "content-encoding": "GZIP", "content-length": "2" } });
  }
  if (path === "/gzip") {
    // (Decoded, as workerd's fetch does, with the encoded body's fields.)
    return respond("hello", { headers: { "content-encoding": "gzip", "content-length": "25", "x-up": "1" } });
  }
  if (path === "/body-error") {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("a"));
        setTimeout(() => controller.error(new Error("Network connection lost.")), 5);
      },
    });
    return new Response(stream);
  }
  return respond("not found", { status: 404 });
};
// The request as workerd gives it: its headers read as UTF-8.
function workerdRequest(req) {
  const headers = [...req.headers].map(([name, value]) => [name, lenient(value)]);
  return { method: req.method, url: req.url, headers, body: req.body };
}
const kept = [];
const ctx = { waitUntil: (p) => kept.push(p) };
// The deployment's bindings, as workerd gives them.
const env = { GREETING: "hello from env" };
for (const r of requests) {
  const init = { method: r.method ?? "GET", headers: r.headers ?? [] };
  if (r.body !== undefined) init.body = r.body;
  if (r.pieces !== undefined) {
    init.duplex = "half";
    const left = [...r.pieces];
    init.body = new ReadableStream({
      async pull(controller) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (left.length === 0) controller.close();
        else if (left[0] === null) controller.error(new Error("Network connection lost."));
        else controller.enqueue(new TextEncoder().encode(left.shift()));
      },
      cancel: () => console.log("  the request's body was dropped"),
    }, { highWaterMark: 0 });
  }
  const res = await worker.fetch(workerdRequest(new Request(r.url, init)), env, ctx);
  // (Text when it is UTF-8, else its bytes.)
  const shown = (bytes) => {
    try {
      return JSON.stringify(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return `bytes ${[...bytes].join(",")}`;
    }
  };
  if (r.hold) await new Promise((resolve) => setTimeout(resolve, r.hold));
  const pieces = [];
  try {
    for await (const piece of res.body ?? []) {
      pieces.push(shown(piece));
      if (r.leave) break;
    }
  } catch (e) {
    pieces.push(`cut: ${e?.message ?? e}`);
  }
  if (r.leave) pieces.push("left");
  const printable = pieces.join(" + ") || '""';
  console.log(`${r.method ?? "GET"} ${r.url}`);
  console.log(`  ${res.status}`);
  for (const [name, value] of res.headers) {
    if (name === "set-cookie") continue;
    console.log(`  ${name}: ${utf8(value)}`);
  }
  for (const c of res.headers.getSetCookie()) console.log(`  set-cookie: ${utf8(c)}`);
  console.log(`  ${printable}`);
  // (The request's waitUntil work before the next request, so that what
  // it prints has one place in the output. workerd does not wait: a
  // request then goes to another instance, which test/workerd covers.)
  await Promise.allSettled(kept.splice(0));
}
await Promise.allSettled(kept);
