// Front door for the add-on. The app is built under the placeholder base /__ib__/;
// this proxy maps every request onto it and rewrites the placeholder in text responses
// to the Home Assistant ingress path (X-Ingress-Path), or to "" for direct port access.
import http from "node:http";

const PH = "/__ib__";
const PORT = Number(process.env.PORT || 3000);
const APP = Number(process.env.APP_PORT || 3001);
const TEXT = /text\/|javascript|json|xml|x-component|ndjson/;

http
  .createServer((req, res) => {
    const prefix = String(req.headers["x-ingress-path"] || "").replace(/\/+$/, "");
    let url = req.url || "/";
    if (prefix && url.startsWith(prefix)) url = url.slice(prefix.length) || "/";
    // Nitro serves built files from the root, the app itself lives under the placeholder.
    const STATIC = /^\/(assets\/|favicon\.ico|robots\.txt)/;
    if (url.startsWith(PH + "/") && STATIC.test(url.slice(PH.length))) url = url.slice(PH.length);
    const isStatic = STATIC.test(url);
    if (!isStatic && !url.startsWith(PH + "/") && url !== PH) url = PH + (url.startsWith("/") ? url : "/" + url);
    const headers = { ...req.headers, host: `127.0.0.1:${APP}` };
    delete headers["accept-encoding"];
    const up = http.request({ host: "127.0.0.1", port: APP, method: req.method, path: url, headers }, (r) => {
      const h = { ...r.headers };
      if (h.location) h.location = String(h.location).split(PH).join(prefix);
      const type = String(h["content-type"] || "");
      if (!TEXT.test(type) || r.headers["content-encoding"]) {
        res.writeHead(r.statusCode || 502, h);
        r.pipe(res);
        return;
      }
      const chunks = [];
      r.on("data", (c) => chunks.push(c));
      r.on("end", () => {
        const body = Buffer.from(Buffer.concat(chunks).toString("utf8").split(PH).join(prefix).split(PH.slice(1)).join(prefix.slice(1)));
        delete h["content-length"];
        delete h["transfer-encoding"];
        delete h.etag;
        h["content-length"] = String(body.length);
        h["cache-control"] = "no-cache";
        res.writeHead(r.statusCode || 502, h);
        res.end(body);
      });
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
      res.end("Pantry & Plate is starting up. Refresh in a few seconds.");
    });
    req.pipe(up);
  })
  .listen(PORT, "0.0.0.0", () => console.log(`Ingress proxy on :${PORT} -> app :${APP}`));
