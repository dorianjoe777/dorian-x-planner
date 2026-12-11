/* ============================================================
   Dorian X Planner — local server
   Serves the app and proxies SubQ (Decisions API, Snap) calls so the
   API key never has to leave this machine and CORS cannot bite.

   Usage:  node server.js          (then open http://localhost:8321)
   Key:    SUBQ_API_KEY env var, or config.local.js
   ============================================================ */
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8321;
const ROOT = __dirname;

function readKey() {
  if (process.env.SUBQ_API_KEY) return process.env.SUBQ_API_KEY.trim();
  try {
    const cfg = fs.readFileSync(path.join(ROOT, "config.local.js"), "utf8");
    const m = cfg.match(/SUBQ_API_KEY\s*=\s*["']([^"']+)["']/);
    return m ? m[1].trim() : "";
  } catch {
    return "";
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".webp": "image/webp", ".gif": "image/gif", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff2": "font/woff2",
};

const server = http.createServer((req, res) => {
  // --- Jev proxy ---
  if (req.method === "POST" && req.url === "/api/jev") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const key = readKey();
      if (!key) {
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "no key — set SUBQ_API_KEY or config.local.js" }));
      }
      let payload;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "invalid JSON body" }));
      }
      const data = JSON.stringify(payload);
      const proxied = https.request(
        {
          host: "api.subq.ai",
          path: "/v1/systemone",
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + key,
            "Content-Length": Buffer.byteLength(data),
          },
          timeout: 120000,
        },
        (up) => {
          let out = "";
          up.on("data", (c) => (out += c));
          up.on("end", () => {
            res.writeHead(up.statusCode, { "Content-Type": "application/json; charset=utf-8" });
            res.end(out);
          });
        }
      );
      proxied.on("error", (e) => {
        res.writeHead(502, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "SubQ unreachable: " + e.message }));
      });
      proxied.write(data);
      proxied.end();
    });
    return;
  }

  // --- planner copy on disk (data/planner.json) ---
  if (req.url === "/api/planner" && (req.method === "GET" || req.method === "PUT")) {
    const file = path.join(ROOT, "data", "planner.json");
    if (req.method === "GET") {
      return fs.readFile(file, "utf8", (err, txt) => {
        res.writeHead(err ? 404 : 200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(err ? "{}" : txt);
      });
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        JSON.parse(body);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        return res.end(JSON.stringify({ error: "invalid JSON body" }));
      }
      // write to a temp file first, then rename, so a crash cannot leave a half-written copy
      fs.writeFile(file + ".tmp", body, (err) => {
        if (!err) fs.rename(file + ".tmp", file, () => {});
        res.writeHead(err ? 500 : 200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: !err }));
      });
    });
    return;
  }

  // --- static files ---
  const urlPath = decodeURIComponent(req.url.split("?")[0]);
  let file = path.normalize(path.join(ROOT, urlPath === "/" ? "index.html" : urlPath));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      return res.end("not found");
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream" });
    res.end(buf);
  });
});

server.listen(PORT, () => {
  console.log(`Dorian X Planner → http://localhost:${PORT}  (SubQ key: ${readKey() ? "loaded" : "missing"})`);
});