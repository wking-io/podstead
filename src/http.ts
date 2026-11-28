export const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
export async function body(request: Request, limit = 128 * 1024): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new Error("415:Send application/json.");
  const reader = request.body?.getReader();
  if (!reader) throw new Error("400:Missing request body.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error("413:Request is too large.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("400:Invalid JSON.");
  }
}

export async function serveObject(
  request: Request,
  bucket: R2Bucket,
  key: string,
  privateMedia = false,
) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const meta = await bucket.head(key);
  if (!meta) return new Response("Not published yet", { status: 404 });
  const headers = new Headers();
  meta.writeHttpMetadata(headers);
  headers.set("ETag", meta.httpEtag);
  if (privateMedia) headers.set("Cache-Control", "private, no-store");
  headers.set("Accept-Ranges", "bytes");
  if (request.headers.get("if-none-match") === meta.httpEtag)
    return new Response(null, { status: 304, headers });
  let range: { offset: number; length: number } | undefined;
  const raw = request.headers.get("range");
  if (
    raw &&
    request.method !== "HEAD" &&
    (!request.headers.has("if-range") || request.headers.get("if-range") === meta.httpEtag)
  ) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(raw);
    if (!match || (!match[1] && !match[2]))
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${meta.size}` },
      });
    const offset = match[1] ? Number(match[1]) : Math.max(0, meta.size - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(meta.size - 1, Number(match[2])) : meta.size - 1;
    if (offset >= meta.size || end < offset)
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${meta.size}` },
      });
    range = { offset, length: end - offset + 1 };
    headers.set("Content-Range", `bytes ${offset}-${end}/${meta.size}`);
  }
  headers.set("Content-Length", String(range?.length ?? meta.size));
  if (request.method === "HEAD") return new Response(null, { headers });
  const object = await bucket.get(key, range ? { range } : undefined);
  return new Response(object?.body, { status: range ? 206 : 200, headers });
}
