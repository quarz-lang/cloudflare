// The service test/workerd's program reaches, through the UP binding and
// as its global outbound (Workers.fetch).
export default {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/redirect") return new Response(null, { status: 302, headers: { location: "/landed" } });
    if (path === "/landed") return new Response(`landed ua=${request.headers.get("user-agent")}`);
    if (path === "/gzip") {
      const body = new Response("gzipped").body.pipeThrough(new CompressionStream("gzip"));
      return new Response(body, { headers: { "content-encoding": "gzip" }, encodeBody: "manual" });
    }
    return new Response("pong");
  },
};
