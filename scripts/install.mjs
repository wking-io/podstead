import { Effect, Schema } from "effect";
import { FileSystem } from "effect";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";

export const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

export const readJson = Effect.fn(function* (file) {
  const fs = yield* FileSystem.FileSystem;

  return yield* fs.readFileString(file).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))),
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(null)),
  );
});

export const saveJson = Effect.fn(function* (file, value) {
  const fs = yield* FileSystem.FileSystem;

  const temporary = yield* fs.makeTempDirectoryScoped({
    directory: dirname(file),
    prefix: ".podstead-",
  });

  const staged = join(temporary, randomUUID());
  yield* fs.writeFileString(staged, JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  yield* fs.rename(staged, file);
}, Effect.scoped);

export const inspectAccount = Effect.fn(function* (api, account) {
  const root = `/accounts/${account}`;

  const organization = yield* api
    .get(`${root}/access/organizations`)
    .pipe(
      Effect.catchTag("CloudflareError", (error) =>
        error.status === 404 ? Effect.succeed(null) : Effect.fail(error),
      ),
    );

  const [providers, apps, services, buckets, scripts] = yield* Effect.all(
    [
      api.list(`${root}/access/identity_providers`),
      api.list(`${root}/access/apps`),
      api.list(`${root}/access/service_tokens`),
      api.get(`${root}/r2/buckets`),
      api.get(`${root}/workers/scripts`),
    ],
    { concurrency: "unbounded" },
  );

  return { organization, providers, apps, services, buckets: buckets.buckets, scripts };
});

function appDomains(app) {
  return [
    ...new Set(
      [
        app.domain,
        ...(app.self_hosted_domains ?? []),
        ...(app.destinations ?? []).flatMap((d) => (d.type === "public" ? [d.uri] : [])),
      ].flatMap((domain) =>
        domain ? [domain.replace(/^https?:\/\//i, "").replace(/\/$/, "")] : [],
      ),
    ),
  ];
}

function matches(pattern, target) {
  const regex = pattern
    .split("/")[0]
    .replaceAll(/[.+?^${}()|[\]\\]/g, String.raw`\$&`)
    .replaceAll("*", ".*");

  return new RegExp(`^${regex}$`, "i").test(target);
}

export function checkConflicts(state, snapshot) {
  const { plan, installId } = state;

  if (
    snapshot.organization?.deny_unmatched_requests &&
    !snapshot.organization.deny_unmatched_requests_exempted_zone_names?.includes(plan.zoneName)
  ) {
    throw new Error(
      "This Zero Trust organization blocks unmatched public hostnames. Configure an appropriate public-media exception in Cloudflare before installing; setup will not change the organization's existing security policy.",
    );
  }

  const ownedNames = new Set(
    ["studio", "mcp", "uploads"].map((key) => `r2cast-${installId}-${key}`),
  );

  for (const app of snapshot.apps) {
    if (ownedNames.has(app.name)) {
      continue;
    }

    if (appDomains(app).some((d) => matches(d, plan.studio) || matches(d, plan.media))) {
      throw new Error(
        `Existing Access application ${app.name ?? app.id} overlaps this installation. Choose unused hostnames or use --manual-access for an existing application.`,
      );
    }
  }

  checkStorageConflicts(state, snapshot);
}

function checkStorageConflicts(state, snapshot) {
  const { plan } = state;

  for (const kind of ["public", "private"]) {
    const name = `${plan.name}-${kind}`;

    if (
      snapshot.buckets.some((b) => b.name === name) &&
      !state.started?.includes(`${kind}-bucket`)
    ) {
      throw new Error(
        `Bucket ${name} already exists and is not owned by this installation. Choose another installation name.`,
      );
    }
  }

  if (snapshot.scripts.some((s) => s.id === plan.name) && !state.started?.includes("deploy")) {
    throw new Error(
      `Worker ${plan.name} already exists. Choose another installation name or restore its original setup files.`,
    );
  }
}

function policyRules(policy) {
  return {
    decision: policy.decision,
    include: policy.include ?? [],
    exclude: policy.exclude ?? [],
    require: policy.require ?? [],
  };
}

function validateAgentToken(service, credentials) {
  if (
    !credentials ||
    credentials.id !== service.id ||
    credentials.CF_ACCESS_CLIENT_ID !== service.client_id ||
    !credentials.CF_ACCESS_CLIENT_SECRET
  ) {
    throw new Error(
      "The agent Access token exists but its private credential file is missing or does not match. Restore access-agent.local.json. Its secret cannot be recovered; see docs/install.md for deliberate replacement and policy updates.",
    );
  }

  if (
    service.enabled === false ||
    (service.expires_at && Date.parse(service.expires_at) <= Date.now())
  ) {
    throw new Error(
      "The agent Access token is disabled or expired. Renew it in Cloudflare, or follow docs/install.md to replace the token and update its policies.",
    );
  }
}

function provisionAgentToken({ api, root, prefix, snapshot, directory }) {
  return Effect.gen(function* () {
    const serviceName = `${prefix}-agent`;
    const secretFile = resolve(directory, "access-agent.local.json");
    let credentials = yield* readJson(secretFile);
    let service = snapshot.services.find((s) => s.name === serviceName);

    if (service) {
      yield* Effect.try({
        try: () => validateAgentToken(service, credentials),
        catch: (error) => error,
      });
    } else {
      service = yield* api.post(`${root}/access/service_tokens`, {
        name: serviceName,
        duration: "8760h",
      });

      if (!service.id || !service.client_id || !service.client_secret) {
        return yield* Effect.fail(
          new Error(
            "Cloudflare did not return complete agent credentials. Inspect the new service token before retrying.",
          ),
        );
      }

      credentials = {
        id: service.id,
        CF_ACCESS_CLIENT_ID: service.client_id,
        CF_ACCESS_CLIENT_SECRET: service.client_secret,
        expires_at: service.expires_at ?? null,
      };
      yield* saveJson(secretFile, credentials);
    }

    return service;
  });
}

export function provisionAccess({ api, state, snapshot, save, directory = "." }) {
  return Effect.gen(function* () {
    const root = `/accounts/${state.plan.account}`;
    const prefix = `r2cast-${state.installId}`;

    if (!snapshot.organization) {
      snapshot.organization = yield* api.post(`${root}/access/organizations`, {
        name: state.plan.name,
        deny_unmatched_requests: false,
      });
    }

    const team = snapshot.organization.auth_domain;

    if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team ?? "")) {
      return yield* Effect.fail(new Error("Cloudflare did not return a valid Access team domain."));
    }

    let provider = snapshot.providers.find((p) => p.id === state.plan.provider);

    if (!provider && state.plan.provider !== "new-otp") {
      return yield* Effect.fail(
        new Error("The chosen identity provider no longer exists. Review setup.local.json."),
      );
    }

    if (!provider) {
      provider = snapshot.providers.find((p) => p.type === "onetimepin");

      if (!provider) {
        provider = yield* api.post(`${root}/access/identity_providers`, {
          name: `${prefix}-email-login`,
          type: "onetimepin",
          config: {},
        });
      }
    }

    const service = yield* provisionAgentToken({ api, root, prefix, snapshot, directory });
    state.access = { ...state.access, team, serviceId: service.id };
    yield* save();

    function app(key, domain, policy, human = false) {
      return Effect.gen(function* () {
        const name = `${prefix}-${key}`;
        let existing = snapshot.apps.find((a) => a.name === name);

        if (existing) {
          existing = yield* api.get(`${root}/access/apps/${existing.id}`);

          if (
            existing.type !== "self_hosted" ||
            JSON.stringify(appDomains(existing)) !== JSON.stringify([domain])
          ) {
            return yield* Effect.fail(
              new Error(
                `Access application ${name} has changed. Inspect it before rerunning setup.`,
              ),
            );
          }

          if (
            human &&
            (JSON.stringify(existing.allowed_idps) !== JSON.stringify([provider.id]) ||
              existing.allow_authenticate_via_warp === true)
          ) {
            return yield* Effect.fail(
              new Error(
                `Studio identity settings have changed. Inspect ${name} before rerunning setup.`,
              ),
            );
          }

          const policies = yield* api.list(`${root}/access/apps/${existing.id}/policies`);

          if (
            policies.length !== 1 ||
            JSON.stringify(policyRules(policies[0])) !== JSON.stringify(policyRules(policy))
          ) {
            return yield* Effect.fail(
              new Error(
                `Access policies for ${name} differ from the saved installation plan. Setup will not overwrite them.`,
              ),
            );
          }
        } else {
          const application = {
            name,
            domain,
            type: "self_hosted",
            session_duration: "8h",
            app_launcher_visible: human,
            policies: [
              { name: human ? "Studio owner" : "Draft upload agent", precedence: 1, ...policy },
            ],
          };

          if (human) {
            application.allowed_idps = [provider.id];
            application.auto_redirect_to_identity = true;
            application.allow_authenticate_via_warp = false;
          }

          existing = yield* api.post(`${root}/access/apps`, application);
          snapshot.apps.push(existing);
        }

        state.access[key] = existing.id;
        yield* save();

        return existing;
      });
    }

    const studio = yield* app(
      "studio",
      state.plan.studio,
      {
        decision: "allow",
        include: [{ email: { email: state.plan.email } }],
        exclude: [],
        require: [],
      },
      true,
    );

    const agentPolicy = {
      decision: "non_identity",
      include: [{ service_token: { token_id: service.id } }],
      exclude: [],
      require: [],
    };

    yield* app("mcp", `${state.plan.studio}/mcp`, agentPolicy);
    yield* app("uploads", `${state.plan.studio}/api/agent/*`, agentPolicy);

    if (!/^[a-f0-9]{64}$/.test(studio.aud ?? "")) {
      return yield* Effect.fail(new Error("Cloudflare did not return a valid studio AUD tag."));
    }

    return { team, audience: studio.aud };
  });
}

export function verifyDeployment(studio, fetcher = fetch) {
  return Effect.gen(function* () {
    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );

    const response = yield* Effect.tryPromise(() =>
      fetcher(`https://${studio}/api/session`, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "X-Requested-With": "XMLHttpRequest" },
      }),
    );

    yield* Effect.addFinalizer(() =>
      response.body
        ? Effect.tryPromise(() => response.body.cancel()).pipe(Effect.ignore)
        : Effect.void,
    );

    if (response.status === 302) {
      const location = yield* Effect.try(() => new URL(response.headers.get("location")));

      return location.hostname.endsWith(".cloudflareaccess.com")
        ? "Access sign-in is responding."
        : "Unexpected redirect; verify the studio's Access configuration.";
    }

    if ([401, 403].includes(response.status)) {
      return "The studio rejects unauthenticated requests. Open it to verify Access sign-in as the owner.";
    }

    return "The studio is deployed, but Access protection could not be confirmed. Check DNS, TLS and the Access application before use.";
  }).pipe(
    Effect.scoped,
    Effect.timeout(10_000),
    Effect.catch(() =>
      Effect.succeed(
        "Deployment finished; DNS or TLS may still be activating. Open the studio shortly to verify Access sign-in.",
      ),
    ),
  );
}
