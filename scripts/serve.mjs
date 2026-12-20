import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
};
export function serve(port) {
  return createServer(async (req, res) => {
    const path = req.url === "/" ? "index.html" : req.url.slice(1);
    const type = types[extname(path)];
    if (type && /^(lib\/)?[a-z0-9-]+\.[a-z]+$/.test(path)) {
      try {
        const bytes = await readFile(`site/${path}`);
        res.writeHead(200, {
          "Content-Type": `${type}; charset=utf-8`,
          "Cache-Control": "no-store",
        });
        res.end(bytes);
        return;
      } catch {}
    }
    res.writeHead(404);
    res.end();
  }).listen(port, "127.0.0.1");
}
import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) serve(4173);
