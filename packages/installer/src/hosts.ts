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

type BucketDomain = {
  readonly bucket: string;
  readonly jurisdiction: string;
  readonly domain: string;
};

type HostChangeConfirmations = {
  readonly confirmMediaHostChange?: boolean;
  readonly confirmControlHostChange?: boolean;
};

type HostChange = {
  readonly role: HostRole;
  readonly current: ReadonlyArray<string>;
  readonly next: string;
};

const jurisdictions = ["default", "eu", "fedramp"];

type HostFinding =
  | { readonly host: string; readonly status: "free" }
  | { readonly host: string; readonly status: "missing-zone" }
  | { readonly host: string; readonly status: "in-use"; readonly uses: ReadonlyArray<string> };

const ManagedRecordMeta = Schema.Struct({
  r2_bucket: Schema.optionalKey(Schema.String),
  origin_worker_id: Schema.optionalKey(Schema.String),
});

const blockingRecordTypes = new Set(["A", "AAAA", "CNAME"]);

const bucketUse = (bucket: string, jurisdiction = "default") =>
  jurisdiction === "default"
    ? `R2 bucket "${bucket}" uses it as a custom domain.`
    : `R2 bucket "${bucket}" in the ${jurisdiction.toUpperCase()} jurisdiction uses it as a custom domain.`;

const workerDomainUse = (service: string) => `Worker "${service}" uses it as a custom domain.`;

const routeHost = (pattern: string) => pattern.replace(/^https?:\/\//, "").split("/")[0];

const routeMatches = (pattern: string, host: string) =>
  new RegExp(
    `^${routeHost(pattern)
      .split("*")
      .map((part) => part.replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`))
      .join(".*")}$`,
  ).test(host);

const deniedJurisdiction = Schema.is(
  Schema.Union([
    Schema.Struct({ _tag: Schema.Literals(["Forbidden", "Unauthorized"]) }),
    Schema.Struct({ status: Schema.Literals([401, 403]) }),
  ]),
);

const listJurisdictionBucketDomains = Effect.fn(function* (
  accountId: string,
  jurisdiction: string,
) {
  const listed = yield* listBuckets({ accountId, jurisdiction, perPage: 1000 }).pipe(
    Effect.map(Option.some),
    Effect.catchIf(
      (error) => jurisdiction !== "default" && deniedJurisdiction(error),
      () => Effect.succeed(Option.none()),
    ),
  );

  const names = Option.match(listed, {
    onNone: () => [],
    onSome: ({ buckets }) => buckets.flatMap((bucket) => (bucket.name ? [bucket.name] : [])),
  });

  const domains = yield* Effect.forEach(
    names,
    (bucketName) =>
      listBucketDomainCustoms({ accountId, bucketName, jurisdiction }).pipe(
        Effect.map(({ domains }) =>
          domains.map((domain): BucketDomain => ({
            bucket: bucketName,
            jurisdiction,
            domain: domain.domain,
          })),
        ),
      ),
    { concurrency: 8 },
  );

  return domains.flat();
});

const listBucketDomains = Effect.fn(function* (accountId: string) {
  const domains = yield* Effect.forEach(
    jurisdictions,
    (jurisdiction) => listJurisdictionBucketDomains(accountId, jurisdiction),
    { concurrency: "unbounded" },
  );

  return domains.flat();
});

const isOwnPublicBucket = (config: InstallationConfig, { bucket, jurisdiction }: BucketDomain) =>
  bucket === config.publicBucket && jurisdiction === "default";

const findHostChanges = Effect.fn(function* (
  config: InstallationConfig,
  accountId: string,
  bucketDomains: ReadonlyArray<BucketDomain>,
) {
  const workerDomains = yield* listDomains({ accountId, service: config.name });

  const changes: ReadonlyArray<HostChange> = [
    {
      role: "media",
      next: config.mediaHost,
      current: bucketDomains.flatMap((domain) =>
        isOwnPublicBucket(config, domain) ? [domain.domain] : [],
      ),
    },
    {
      role: "control",
      next: config.controlHost,
      current: workerDomains.result.flatMap((domain) =>
        domain.service === config.name ? [domain.hostname] : [],
      ),
    },
  ];

  return changes.filter(({ current, next }) => current.length > 0 && !current.includes(next));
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

  const ownBucketDomain = (domain: BucketDomain) =>
    role === "media" && isOwnPublicBucket(config, domain);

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
    ...bucketDomains.flatMap((domain) =>
      domain.domain === host && !ownBucketDomain(domain)
        ? [bucketUse(domain.bucket, domain.jurisdiction)]
        : [],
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

const describeChange = ({ role, current, next }: HostChange) => {
  const previous = current.join(", ");

  return role === "media"
    ? [
        `mediaHost would change from ${previous} to ${next}.`,
        `Deploying removes ${previous} from the public bucket with no redirect. Podcast apps and directories that use the old feed URL stop getting episodes, and every audio and artwork link under ${previous} breaks.`,
        `To keep the current address, set mediaHost back to ${previous}. To move anyway, run again with --confirm-media-host-change.`,
      ]
    : [
        `controlHost would change from ${previous} to ${next}.`,
        `Deploying moves the studio, sign-in and MCP server to ${next}. MCP clients set up with https://${previous}/mcp stop working and must be connected and signed in again at https://${next}/mcp.`,
        `To keep the current address, set controlHost back to ${previous}. To move anyway, run again with --confirm-control-host-change.`,
      ];
};

const findHostnameProblems = Effect.fn(function* (config: InstallationConfig, accountId: string) {
  const bucketDomains = yield* listBucketDomains(accountId);

  const [changes, findings] = yield* Effect.all(
    [
      findHostChanges(config, accountId, bucketDomains),
      Effect.forEach(
        ["control", "media"] satisfies ReadonlyArray<HostRole>,
        (role) => findHostUses(config, accountId, bucketDomains, role),
        { concurrency: "unbounded" },
      ),
    ],
    { concurrency: "unbounded" },
  );

  return { changes, conflicts: findings.filter((finding) => finding.status !== "free") };
});

const hostsError = (lines: ReadonlyArray<string>) =>
  new LocalError({ operation: "installation.hosts", message: lines.join("\n") });

export const checkHostnames = Effect.fn(function* (
  config: InstallationConfig,
  confirmations: HostChangeConfirmations = {},
) {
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

  const { changes, conflicts } = yield* findHostnameProblems(config, accountId).pipe(
    Effect.mapError(
      (cause) =>
        new LocalError({
          operation: "installation.hosts",
          message: `Cannot check the hostnames with Cloudflare: ${cause.message}`,
          cause,
        }),
    ),
  );

  const unconfirmed = changes.filter(({ role }) =>
    role === "media"
      ? !confirmations.confirmMediaHostChange
      : !confirmations.confirmControlHostChange,
  );

  if (unconfirmed.length) {
    return yield* Effect.fail(
      hostsError([
        "This installation already uses another hostname. Nothing was changed.",
        ...unconfirmed.flatMap((change) => ["", ...describeChange(change)]),
        "",
        `See ${hostnameGuide}`,
      ]),
    );
  }

  if (conflicts.length) {
    return yield* Effect.fail(
      hostsError([
        `${conflicts.length === 1 ? "This hostname is" : "These hostnames are"} not free. Nothing was created.`,
        "",
        ...conflicts.flatMap(describeFinding),
        "",
        `Pick another hostname in the installation file (${hostnameGuide}), or free it yourself in Cloudflare. Podstead does not remove or take over what is already there. Then run the plan again.`,
      ]),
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
