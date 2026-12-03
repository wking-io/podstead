import { Effect, Layer, Option, Schema, Stream } from "effect";
import { FetchHttpClient } from "effect/http";
import { NodeCrypto, NodePath } from "@effect/platform-node";
import { AuthProviders } from "alchemy";
import { CloudflareApiLive, CloudflareEnvironment } from "@alchemy.run/cloudflare";
import { resolveZoneId } from "@alchemy.run/cloudflare/Zone";
import { listRecords } from "@distilled.cloud/cloudflare/dns";
import { listBucketDomainCustoms, listBuckets } from "@distilled.cloud/cloudflare/r2";
import { listDomains, listRoutes } from "@distilled.cloud/cloudflare/workers";
import { hostnameGuide } from "../../../infra/config";
import type { Installation } from "../../../infra/config";
import { LocalError } from "./errors";

type InstallationConfig = typeof Installation.Type;

type HostRole = "control" | "media";

type BucketDomain = { readonly bucket: string; readonly domain: string };

type HostFinding =
  | { readonly host: string; readonly status: "free" }
  | { readonly host: string; readonly status: "missing-zone" }
  | { readonly host: string; readonly status: "in-use"; readonly uses: ReadonlyArray<string> };

const ManagedRecordMeta = Schema.Struct({
  r2_bucket: Schema.optionalKey(Schema.String),
  origin_worker_id: Schema.optionalKey(Schema.String),
});

const blockingRecordTypes = new Set(["A", "AAAA", "CNAME"]);

const bucketUse = (bucket: string) => `R2 bucket "${bucket}" uses it as a custom domain.`;

const workerDomainUse = (service: string) => `Worker "${service}" uses it as a custom domain.`;

const routeHost = (pattern: string) => pattern.replace(/^https?:\/\//, "").split("/")[0];

const routeMatches = (pattern: string, host: string) =>
  new RegExp(
    `^${routeHost(pattern)
      .split("*")
      .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`))
      .join(".*")}$`,
  ).test(host);

const listBucketDomains = Effect.fn(function* (accountId: string) {
  const { buckets } = yield* listBuckets({ accountId, perPage: 1000 });

  const names = buckets.flatMap((bucket) => (bucket.name ? [bucket.name] : []));

  const domains = yield* Effect.forEach(
    names,
    (bucketName) =>
      listBucketDomainCustoms({ accountId, bucketName }).pipe(
        Effect.map(({ domains }) =>
          domains.map((domain): BucketDomain => ({ bucket: bucketName, domain: domain.domain })),
        ),
      ),
    { concurrency: 8 },
  );

  return domains.flat();
});

const findHostUses = Effect.fn(function* (
  config: InstallationConfig,
  accountId: string,
  bucketDomains: ReadonlyArray<BucketDomain>,
  role: HostRole,
) {
  const host = role === "control" ? config.controlHost : config.mediaHost;

  const zoneId = yield* resolveZoneId({ accountId, zone: undefined, hostname: host }).pipe(
    Effect.map(Option.some),
    Effect.catchTag("ZoneLookupInvalidProps", () => Effect.succeed(Option.none<string>())),
  );

  if (Option.isNone(zoneId)) {
    return { host, status: "missing-zone" } satisfies HostFinding;
  }

  const [records, domains, routes] = yield* Effect.all(
    [
      listRecords({ zoneId: zoneId.value, name: { exact: host } }),
      listDomains({ accountId, hostname: host }),
      listRoutes.items({ zoneId: zoneId.value }).pipe(Stream.runCollect),
    ],
    { concurrency: "unbounded" },
  );

  const ownBucket = (bucket: string) => role === "media" && bucket === config.publicBucket;
  const ownWorker = (service: string) => role === "control" && service === config.name;
  const workerDomains = domains.result.filter((domain) => domain.hostname === host);

  const recordUse = (record: (typeof records.result)[number]) => {
    if (!blockingRecordTypes.has(record.type)) {
      return [];
    }

    const meta: typeof ManagedRecordMeta.Type = Schema.decodeUnknownOption(ManagedRecordMeta)(
      record.meta,
    ).pipe(Option.getOrElse(() => ({})));

    if (meta.r2_bucket !== undefined) {
      return ownBucket(meta.r2_bucket) ? [] : [bucketUse(meta.r2_bucket)];
    }

    if (meta.origin_worker_id !== undefined) {
      const domain = workerDomains.find((candidate) => candidate.id === meta.origin_worker_id);

      if (!domain) {
        return [`A ${record.type} DNS record is managed by another Worker.`];
      }

      return ownWorker(domain.service) ? [] : [workerDomainUse(domain.service)];
    }

    return [`A ${record.type} DNS record points it to ${record.content ?? "another service"}.`];
  };

  const uses = [
    ...bucketDomains.flatMap(({ bucket, domain }) =>
      domain === host && !ownBucket(bucket) ? [bucketUse(bucket)] : [],
    ),
    ...workerDomains.flatMap((domain) =>
      ownWorker(domain.service) ? [] : [workerDomainUse(domain.service)],
    ),
    ...Array.from(routes).flatMap((route) =>
      route.script && routeMatches(route.pattern, host) && !ownWorker(route.script)
        ? [`Worker "${route.script}" has the route ${route.pattern}.`]
        : [],
    ),
    ...records.result.flatMap(recordUse),
  ];

  return uses.length
    ? ({ host, status: "in-use", uses: [...new Set(uses)] } satisfies HostFinding)
    : ({ host, status: "free" } satisfies HostFinding);
});

const describeFinding = (finding: HostFinding) => {
  switch (finding.status) {
    case "free":
      return [];
    case "missing-zone":
      return [
        finding.host,
        "  - No domain in this Cloudflare account covers it. Add the domain to the account first.",
      ];
    case "in-use":
      return [finding.host, ...finding.uses.map((use) => `  - ${use}`)];
  }
};

const findHostnameConflicts = Effect.fn(function* (config: InstallationConfig, accountId: string) {
  const bucketDomains = yield* listBucketDomains(accountId);

  const findings = yield* Effect.forEach(
    ["control", "media"] satisfies ReadonlyArray<HostRole>,
    (role) => findHostUses(config, accountId, bucketDomains, role),
    { concurrency: "unbounded" },
  );

  return findings.filter((finding) => finding.status !== "free");
});

export const checkHostnames = Effect.fn(function* (config: InstallationConfig) {
  const { accountId } = yield* (yield* CloudflareEnvironment).pipe(
    Effect.catchDefect((defect) =>
      Effect.fail(
        new LocalError({
          operation: "installation.hosts",
          message: `Cannot read your Cloudflare credentials: ${defect instanceof Error ? defect.message : "unknown error"}`,
          cause: defect,
        }),
      ),
    ),
  );

  const conflicts = yield* findHostnameConflicts(config, accountId).pipe(
    Effect.mapError(
      (cause) =>
        new LocalError({
          operation: "installation.hosts",
          message: `Cannot check the hostnames with Cloudflare: ${cause.message}`,
          cause,
        }),
    ),
  );

  if (conflicts.length) {
    return yield* Effect.fail(
      new LocalError({
        operation: "installation.hosts",
        message: [
          `${conflicts.length === 1 ? "This hostname is" : "These hostnames are"} not free. Nothing was created.`,
          "",
          ...conflicts.flatMap(describeFinding),
          "",
          `Pick another hostname in the installation file (${hostnameGuide}), or free it yourself in Cloudflare. Podstead does not remove or take over what is already there. Then run the plan again.`,
        ].join("\n"),
      }),
    );
  }
});

export const CloudflareApi = CloudflareApiLive().pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      FetchHttpClient.layer,
      NodeCrypto.layerSecureRandom,
      NodePath.layer,
      Layer.succeed(AuthProviders, {}),
    ),
  ),
);
