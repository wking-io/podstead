import { appendFileSync } from "node:fs";

const envelope = (result) =>
  Response.json({
    success: true,
    errors: [],
    messages: [],
    result,
    result_info: { page: 1, per_page: 100, count: result.length, total_count: result.length },
  });

const deniedError = (world) => world.deniedError ?? { message: "Access Denied" };

const identityProviders = (world) =>
  envelope((world.identityProviders ?? []).map((idp) => ({ config: {}, ...idp })));

export const accountId = "0123456789abcdef0123456789abcdef";

export function cloudflareApi(readWorld, record) {
  return async (input, init) => {
    const world = readWorld();
    const request = new Request(input, init);
    const url = new URL(request.url);

    if (url.protocol === "data:") {
      return new Response("");
    }

    record(`${request.method} ${url.pathname}${url.search}`);
    const path = url.pathname.replace("/client/v4", "");
    const zoneRecords = path.match(/^\/zones\/([^/]+)\/dns_records$/);
    const zoneRoutes = path.match(/^\/zones\/([^/]+)\/workers\/routes$/);
    const bucketDomains = path.match(/^\/accounts\/[^/]+\/r2\/buckets\/([^/]+)\/domains\/custom$/);
    const jurisdiction = request.headers.get("cf-r2-jurisdiction") ?? "default";
    const buckets = { default: world.buckets, eu: {}, ...world.jurisdictions }[jurisdiction];

    if (path.includes("/r2/") && !buckets) {
      return new Response(
        JSON.stringify({
          success: false,
          errors: [deniedError(world)],
        }),
        { status: 403 },
      );
    }

    if (path === "/zones") {
      return envelope(
        world.zones
          .filter((zone) => zone.name === url.searchParams.get("name"))
          .map((zone) => ({ ...zone, account: { id: accountId, name: "Account" } })),
      );
    }

    if (zoneRecords) {
      const zone = world.zones.find((candidate) => candidate.id === zoneRecords[1]);
      const name = url.searchParams.get("name.exact");

      return envelope(
        world.records
          .filter((entry) => entry.name === name && name.endsWith(zone.name))
          .map((entry, index) => ({
            id: `record-${index}`,
            ttl: 1,
            proxied: true,
            proxiable: true,
            settings: {},
            tags: [],
            comment: null,
            created_on: "2026-01-01T00:00:00Z",
            modified_on: "2026-01-01T00:00:00Z",
            meta: {},
            ...entry,
          })),
      );
    }

    if (zoneRoutes) {
      return envelope(world.routes.filter((route) => route.zone === zoneRoutes[1]));
    }

    if (path === `/accounts/${accountId}/r2/buckets`) {
      return envelope({ buckets: Object.keys(buckets).map((name) => ({ name })) });
    }

    if (bucketDomains) {
      return envelope({
        domains: buckets[bucketDomains[1]].map((domain) => ({
          domain,
          enabled: true,
          status: { ownership: "active", ssl: "active" },
          minTLS: "1.2",
        })),
      });
    }

    if (path === `/accounts/${accountId}/access/identity_providers`) {
      return identityProviders(world);
    }

    if (path === `/accounts/${accountId}/workers/domains`) {
      return envelope(
        world.workerDomains
          .filter(
            (domain) =>
              [...url.searchParams].length > 0 &&
              [...url.searchParams].every(([key, value]) => domain[key] === value),
          )
          .map((domain) => ({
            cert_id: "cert",
            enabled: true,
            environment: "production",
            zone_id: world.zones[0].id,
            zone_name: world.zones[0].name,
            ...domain,
          })),
      );
    }

    return new Response(JSON.stringify({ success: false, errors: [{ code: 7003 }] }), {
      status: 404,
    });
  };
}

if (process.env.PODSTEAD_TEST_CLOUDFLARE) {
  const world = JSON.parse(process.env.PODSTEAD_TEST_CLOUDFLARE);

  globalThis.fetch = cloudflareApi(
    () => world,
    (line) => appendFileSync(process.env.PODSTEAD_TEST_REQUESTS, `${line}\n`),
  );
}
