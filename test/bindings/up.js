// The Worker behind the service binding UP of test/bindings/run.mjs.
export default {
  async fetch(req, env, ctx) {
    const { pathname } = new URL(req.url);
    switch (pathname) {
      case "/echo":
        return new Response(`${req.method} ${req.url} ${req.headers.get("x-a")} ${await req.text()}`);
      case "/teapot":
        return new Response("tea", { status: 418 });
      case "/gzip":
        return new Response("hello", { headers: { "content-encoding": "gzip" } });
      case "/cookies": {
        const headers = new Headers();
        headers.append("set-cookie", "a=1");
        headers.append("set-cookie", "b=2");
        return new Response(null, { status: 204, headers });
      }
      case "/redirect":
        return new Response(null, { status: 302, headers: { location: "https://elsewhere.test/echo" } });
      case "/large":
        return new Response("x".repeat(100000));
      case "/wait":
        await new Promise((done) => setTimeout(done, 5000));
        return new Response("late");
      case "/throw":
        throw new RangeError("boom");
      case "/throw-type":
        throw new TypeError("theirs");
      case "/throw-text":
        throw "text";
      // A body that fails after its first piece.
      case "/cut": {
        const { readable, writable } = new TransformStream();
        const writer = writable.getWriter();
        ctx.waitUntil((async () => {
          await writer.write(new TextEncoder().encode("part"));
          await new Promise((done) => setTimeout(done, 50));
          await writer.abort(new RangeError("cut"));
        })());
        return new Response(readable);
      }
    }
    return new Response("up");
  },
};
