import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = import.meta.dirname;

const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".md": "text/plain",
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );

    const file = resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );

    if (!file.startsWith(root + sep)) {
      res.writeHead(403).end();

      return;
    }

    const data = await readFile(file);
    res
      .writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        "Cache-Control": "no-cache",
      })
      .end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

server.listen(Number(process.env.PORT) || 4173, "127.0.0.1", () =>
  console.log(`Inkfield → http://localhost:${server.address().port}`),
);
