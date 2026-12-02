import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { open, realpath, link, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { checkedFile } from "./files";

const blocked = new BlockList();

for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(address, prefix, "ipv4");
}

export function publicUrl(value: string) {
  const url = new URL(value);

  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    isIP(url.hostname) ||
    url.hostname.startsWith("[") ||
    !url.hostname.includes(".") ||
    (url.port && !["80", "443"].includes(url.port))
  ) {
    throw new Error("Only public HTTP(S) hostnames on standard ports are supported.");
  }

  return url;
}

export function publicAddresses(addresses: ReadonlyArray<{ address: string; family: number }>) {
  if (
    !addresses.length ||
    addresses.some((entry) => entry.family !== 4 || blocked.check(entry.address, "ipv4"))
  ) {
    throw new Error("Feed and media hosts must resolve exclusively to public IPv4 addresses.");
  }

  return addresses[0].address;
}

async function requestPublic(url: URL, method: string, headers: Record<string, string>) {
  const address = publicAddresses(await lookup(url.hostname, { family: 4, all: true }));

  return new Promise<IncomingMessage>((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)(
      url.href,
      {
        method,
        headers: {
          "User-Agent": "Podstead-Migration/1",
          "Accept-Encoding": "identity",
          ...headers,
        },
        family: 4,
        lookup: (_host, _options, callback) => callback(null, address, 4),
        signal: AbortSignal.timeout(10 * 60_000),
      },
      resolve,
    );

    request.setTimeout(30_000, () => request.destroy(new Error("Public request timed out.")));
    request.on("error", reject);
    request.end();
  });
}

export async function openPublic(
  value: string,
  method = "GET",
  headers: Record<string, string> = {},
) {
  let url = publicUrl(value);
  const redirects: Array<{ url: string; status: number; location: string }> = [];

  for (let attempt = 0; attempt <= 5; attempt++) {
    const response = await requestPublic(url, method, headers);
    const status = response.statusCode ?? 0;

    if (![301, 302, 303, 307, 308].includes(status)) {
      return { response, url: url.href, redirects };
    }

    const location = response.headers.location;
    response.destroy();

    if (!location) {
      throw new Error("Redirect is missing Location.");
    }

    const next = publicUrl(new URL(location, url).href);

    if (url.protocol === "https:" && next.protocol !== "https:") {
      throw new Error("HTTPS downgrade redirect rejected.");
    }

    redirects.push({ url: url.href, status, location: next.href });
    url = next;
  }

  throw new Error("Too many redirects or a redirect loop.");
}

export async function readPublicFeed(url: string) {
  const result = await openPublic(url);

  if (result.response.statusCode !== 200) {
    result.response.destroy();
    throw new Error(`Feed returned HTTP ${result.response.statusCode ?? 0}.`);
  }

  const chunks: Array<Buffer> = [];
  let bytes = 0;

  for await (const chunk of result.response) {
    if (!Buffer.isBuffer(chunk)) {
      throw new Error("Unexpected feed response encoding.");
    }

    bytes += chunk.length;

    if (bytes > 8 * 1024 ** 2) {
      result.response.destroy();
      throw new Error("Feed exceeds 8 MiB.");
    }

    chunks.push(chunk);
  }

  return {
    xml: Buffer.concat(chunks).toString("utf8"),
    url: result.url,
    redirects: result.redirects,
  };
}

export async function downloadAsset(
  root: string,
  url: string,
  identity: string,
  expectedBytes?: number,
  expectedType?: string,
) {
  const result = await openPublic(url);

  return storeAsset(root, result.response, identity, expectedBytes, expectedType);
}

export async function storeAsset(
  root: string,
  response: IncomingMessage,
  identity: string,
  expectedBytes?: number,
  expectedType?: string,
) {
  try {
    if (response.statusCode !== 200) {
      throw new Error(`Asset returned HTTP ${response.statusCode ?? 0}.`);
    }

    const type = expectedType ?? response.headers["content-type"]?.split(";")[0];

    const extension = new Map([
      ["audio/mpeg", "mp3"],
      ["audio/mp4", "m4a"],
      ["image/png", "png"],
      ["image/jpeg", "jpg"],
    ]).get(type ?? "");

    if (!extension) {
      throw new Error("Asset must be MP3, M4A, PNG or JPEG.");
    }

    const boundary = await realpath(root);
    const name = `podstead-${createHash("sha256").update(identity).digest("hex")}.${extension}`;
    const temporary = join(boundary, `podstead-${randomUUID()}.part`);

    const handle = await open(
      temporary,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      0o600,
    );

    let bytes = 0;
    const hash = createHash("sha256");

    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length;

        if (bytes > (expectedBytes ?? 20 * 1024 ** 2)) {
          callback(new Error("Downloaded asset exceeds its declared limit."));

          return;
        }

        hash.update(chunk);
        callback(null, chunk);
      },
    });

    try {
      await pipeline(response, limiter, handle.createWriteStream());

      if (expectedBytes !== undefined && bytes !== expectedBytes) {
        throw new Error(
          "Downloaded audio differs from the source enclosure length. Do not silently accept dynamic or truncated media.",
        );
      }

      const sha256 = hash.digest("hex");
      await publishDownload(root, temporary, name, sha256);

      return { path: join(boundary, name), bytes, type, sha256 };
    } finally {
      await handle.close();
      await unlink(temporary);
    }
  } finally {
    response.destroy();
  }
}

async function publishDownload(root: string, temporary: string, name: string, digest: string) {
  try {
    await link(temporary, join(await realpath(root), name));
  } catch {
    const existing = await checkedFile(root, name);

    try {
      const hash = createHash("sha256");

      for await (const chunk of existing.handle.createReadStream()) {
        if (!Buffer.isBuffer(chunk)) {
          throw new Error("Unexpected file encoding.");
        }

        hash.update(chunk);
      }

      if (hash.digest("hex") !== digest) {
        throw new Error(
          "Source media changed since the previous download. Keep the original snapshot and investigate before retrying.",
        );
      }
    } finally {
      await existing.handle.close();
    }
  }
}

export async function probeMedia(url: string, bytes: number, type: string) {
  const { response } = await openPublic(url, "GET", { Range: "bytes=0-0" });

  try {
    return (
      response.statusCode === 206 &&
      response.headers["content-range"] === `bytes 0-0/${bytes}` &&
      response.headers["content-type"]?.split(";")[0] === type
    );
  } finally {
    response.destroy();
  }
}
