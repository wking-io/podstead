import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import type { IncomingMessage } from "node:http";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Effect, FileSystem, Option, Stream } from "effect";
import { NodeStream } from "@effect/platform-node";
import { formatFileSize, mediaExtensions, normalizeMediaType } from "@podstead/contracts";
import { feedMaxBytes } from "./feed-import";
import { checkedFile } from "./files";
import { LocalError } from "./errors";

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

const failure = (message: string, cause?: unknown) =>
  new LocalError({ operation: "migration.download", message, cause });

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
    throw failure("Only public HTTP(S) hostnames on standard ports are supported.");
  }

  return url;
}

export function publicAddresses(addresses: ReadonlyArray<{ address: string; family: number }>) {
  if (
    !addresses.length ||
    addresses.some((entry) => entry.family !== 4 || blocked.check(entry.address, "ipv4"))
  ) {
    throw failure("Feed and media hosts must resolve exclusively to public IPv4 addresses.");
  }

  return addresses[0].address;
}

const requestPublic = Effect.fn(function* (
  url: URL,
  method: string,
  headers: Record<string, string>,
) {
  const addresses = yield* Effect.tryPromise({
    try: () => lookup(url.hostname, { family: 4, all: true }),
    catch: (cause) => failure("Cannot resolve the public host.", cause),
  });

  const address = yield* Effect.try({
    try: () => publicAddresses(addresses),
    catch: (cause) =>
      failure("Feed and media hosts must resolve exclusively to public IPv4 addresses.", cause),
  });

  const request = yield* Effect.acquireRelease(
    Effect.try({
      try: () =>
        (url.protocol === "https:" ? httpsRequest : httpRequest)(url.href, {
          method,
          headers: {
            "User-Agent": "Podstead-Migration/1",
            "Accept-Encoding": "identity",
            ...headers,
          },
          family: 4,
          lookup: (_host, _options, callback) => callback(null, address, 4),
          signal: AbortSignal.timeout(10 * 60_000),
        }),
      catch: (cause) => failure("Cannot start the public request.", cause),
    }),
    (request) =>
      Effect.sync(() => {
        request.destroy();
      }),
  );

  return yield* Effect.callback<IncomingMessage, LocalError>((resume) => {
    request.once("response", (response) => resume(Effect.succeed(response)));
    request.on("error", (cause) => resume(Effect.fail(failure("Public request failed.", cause))));
    request.setTimeout(30_000, () => request.destroy(failure("Public request timed out.")));
    request.end();
  });
});

export const openPublic = Effect.fn(function* (
  value: string,
  method: string = "GET",
  headers: Record<string, string> = {},
) {
  let url = yield* Effect.try({
    try: () => publicUrl(value),
    catch: (cause) => failure("Invalid public URL.", cause),
  });

  const redirects: Array<{ url: string; status: number; location: string }> = [];

  for (let attempt = 0; attempt <= 5; attempt++) {
    const response = yield* requestPublic(url, method, headers);
    const status = response.statusCode ?? 0;

    if (![301, 302, 303, 307, 308].includes(status)) {
      return { response, url: url.href, redirects };
    }

    const location = response.headers.location;
    response.destroy();

    if (!location) {
      return yield* Effect.fail(failure("Redirect is missing Location."));
    }

    const next = yield* Effect.try({
      try: () => publicUrl(new URL(location, url).href),
      catch: (cause) => failure("Invalid redirect URL.", cause),
    });

    if (url.protocol === "https:" && next.protocol !== "https:") {
      return yield* Effect.fail(failure("HTTPS downgrade redirect rejected."));
    }

    redirects.push({ url: url.href, status, location: next.href });
    url = next;
  }

  return yield* Effect.fail(failure("Too many redirects or a redirect loop."));
});

export const readPublicFeed = Effect.fn(function* (url: string) {
  const result = yield* openPublic(url);

  if (result.response.statusCode !== 200) {
    return yield* Effect.fail(failure(`Feed returned HTTP ${result.response.statusCode ?? 0}.`));
  }

  const chunks: Array<Uint8Array> = [];
  yield* NodeStream.fromReadable({
    evaluate: () => result.response,
    onError: (cause) => failure("Cannot read the public feed.", cause),
  }).pipe(
    Stream.runFoldEffect(
      () => 0,
      (bytes, chunk) => {
        if (bytes + chunk.length > feedMaxBytes) {
          return Effect.fail(failure(`Feed exceeds ${formatFileSize(feedMaxBytes)}.`));
        }

        chunks.push(chunk);

        return Effect.succeed(bytes + chunk.length);
      },
    ),
  );

  return {
    xml: Buffer.concat(chunks).toString("utf8"),
    url: result.url,
    redirects: result.redirects,
  };
}, Effect.scoped);

export type DownloadLimits = {
  expectedBytes?: number;
  expectedType?: string;
  maxBytes?: number;
};

export const downloadAsset = Effect.fn(function* (
  root: string,
  url: string,
  identity: string,
  limits: DownloadLimits = {},
) {
  const result = yield* openPublic(url);

  return yield* storeAsset(root, result.response, identity, limits);
}, Effect.scoped);

const writeAsset = Effect.fn(function* (
  temporary: string,
  response: IncomingMessage,
  { expectedBytes, maxBytes = 20 * 1024 ** 2 }: DownloadLimits,
) {
  const fs = yield* FileSystem.FileSystem;

  const handle = yield* fs.open(temporary, {
    flag: "wx",
    mode: 0o600,
    noFollow: process.platform !== "win32",
  });

  const hash = createHash("sha256");

  const bytes = yield* NodeStream.fromReadable({
    evaluate: () => response,
    onError: (cause) => failure("Cannot read the public asset.", cause),
  }).pipe(
    Stream.runFoldEffect(
      () => 0,
      (total, chunk) =>
        Effect.gen(function* () {
          if (total + chunk.length > (expectedBytes ?? maxBytes)) {
            return yield* Effect.fail(failure("Downloaded asset exceeds its declared limit."));
          }

          hash.update(chunk);
          yield* handle.writeAll(chunk);

          return total + chunk.length;
        }),
    ),
  );

  if (expectedBytes !== undefined && bytes !== expectedBytes) {
    return yield* Effect.fail(
      failure(
        "Downloaded audio differs from the source enclosure length. Do not silently accept dynamic or truncated media.",
      ),
    );
  }

  yield* handle.sync;

  return { bytes, sha256: hash.digest("hex") };
}, Effect.scoped);

export const storeAsset = Effect.fn(function* (
  root: string,
  response: IncomingMessage,
  identity: string,
  limits: DownloadLimits = {},
) {
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      response.destroy();
    }),
  );

  if (response.statusCode !== 200) {
    return yield* Effect.fail(failure(`Asset returned HTTP ${response.statusCode ?? 0}.`));
  }

  const type = normalizeMediaType(limits.expectedType ?? response.headers["content-type"]);

  if (!type) {
    return yield* Effect.fail(
      failure(
        "Asset must be MP3, M4A, PNG, JPEG or an SRT, WebVTT, JSON, HTML or text transcript.",
      ),
    );
  }

  const extension = mediaExtensions[type];

  const fs = yield* FileSystem.FileSystem;
  const boundary = yield* fs.realPath(root);
  const name = `podstead-${createHash("sha256").update(identity).digest("hex")}.${extension}`;

  const temporaryDirectory = yield* fs.makeTempDirectoryScoped({
    directory: boundary,
    prefix: "podstead-",
  });

  const temporary = join(temporaryDirectory, "asset.part");
  const { bytes, sha256 } = yield* writeAsset(temporary, response, limits);
  yield* publishDownload(root, temporary, name, sha256);

  return { path: join(boundary, name), bytes, type, sha256 };
}, Effect.scoped);

const publishDownload = Effect.fn(function* (
  root: string,
  temporary: string,
  name: string,
  digest: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const boundary = yield* fs.realPath(root);
  yield* fs.link(temporary, join(boundary, name)).pipe(
    Effect.catchReason("PlatformError", "AlreadyExists", () =>
      Effect.gen(function* () {
        const existing = yield* checkedFile(root, name);
        const hash = createHash("sha256");

        while (true) {
          const chunk = yield* existing.handle.readAlloc(64 * 1024);

          if (Option.isNone(chunk)) {
            break;
          }

          hash.update(chunk.value);
        }

        if (hash.digest("hex") !== digest) {
          return yield* Effect.fail(
            failure(
              "Source media changed since the previous download. Keep the original snapshot and investigate before retrying.",
            ),
          );
        }
      }),
    ),
  );
}, Effect.scoped);

export const probeMedia = Effect.fn(function* (url: string, bytes: number, type: string) {
  const { response } = yield* openPublic(url, "GET", { Range: "bytes=0-0" });

  return (
    response.statusCode === 206 &&
    response.headers["content-range"] === `bytes 0-0/${bytes}` &&
    response.headers["content-type"]?.split(";")[0] === type
  );
}, Effect.scoped);
