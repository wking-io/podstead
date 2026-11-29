import { installationStep, transitionStep, recordStep } from "./installation-state.mjs";
import { z } from "zod";
import { readFile, writeFile, rename, mkdir } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { CloudflareError } from "./cloudflare-api.mjs";

export const hostnamePattern = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

export async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

export async function saveJson(file, value) {
  const temp = `${file}.${randomUUID()}.tmp`;
  await writeFile(temp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  await rename(temp, file);
}

export async function inspectAccount(api, account) {
  const root = `/accounts/${account}`;
  let organization;

  try {
    organization = await api.get(`${root}/access/organizations`);
  } catch (error) {
    if (error instanceof CloudflareError && error.status === 404) {
      organization = null;
    } else {
      throw error;
    }
  }

  // All permission/prerequisite reads precede resource creation.
  const [providers, apps, services, buckets, scripts] = await Promise.all([
    api.list(`${root}/access/identity_providers`),
    api.list(`${root}/access/apps`),
    api.list(`${root}/access/service_tokens`),
    api.get(`${root}/r2/buckets`),
    api.get(`${root}/workers/scripts`),
  ]);

  return { organization, providers, apps, services, buckets: buckets.buckets, scripts };
}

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
  // Installing reserves the entire hostname, including paths protected by another app.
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

async function provisionAgentToken({ api, root, prefix, snapshot, directory }) {
  const serviceName = `${prefix}-agent`;
  const secretFile = resolve(directory, "access-agent.local.json");
  let credentials = await readJson(secretFile);
  let service = snapshot.services.find((s) => s.name === serviceName);

  if (service) {
    validateAgentToken(service, credentials);
  } else {
    service = await api.post(`${root}/access/service_tokens`, {
      name: serviceName,
      duration: "8760h",
    });

    if (!service.id || !service.client_id || !service.client_secret) {
      throw new Error(
        "Cloudflare did not return complete agent credentials. Inspect the new service token before retrying.",
      );
    }

    credentials = {
      id: service.id,
      CF_ACCESS_CLIENT_ID: service.client_id,
      CF_ACCESS_CLIENT_SECRET: service.client_secret,
      expires_at: service.expires_at ?? null,
    };
    // The secret is returned only once. Persist it before any further network action.
    await saveJson(secretFile, credentials);
  }

  return service;
}

export async function provisionAccess({ api, state, snapshot, save, directory = "." }) {
  const root = `/accounts/${state.plan.account}`;
  const prefix = `r2cast-${state.installId}`;

  if (!snapshot.organization) {
    snapshot.organization = await api.post(`${root}/access/organizations`, {
      name: state.plan.name,
      deny_unmatched_requests: false,
    });
  }

  const team = snapshot.organization.auth_domain;

  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team ?? "")) {
    throw new Error("Cloudflare did not return a valid Access team domain.");
  }

  let provider = snapshot.providers.find((p) => p.id === state.plan.provider);

  if (!provider && state.plan.provider !== "new-otp") {
    throw new Error("The chosen identity provider no longer exists. Review setup.local.json.");
  }

  if (!provider) {
    provider = snapshot.providers.find((p) => p.type === "onetimepin");

    if (!provider) {
      provider = await api.post(`${root}/access/identity_providers`, {
        name: `${prefix}-email-login`,
        type: "onetimepin",
        config: {},
      });
    }
  }

  const service = await provisionAgentToken({ api, root, prefix, snapshot, directory });

  state.access = { ...state.access, team, serviceId: service.id };
  await save();

  async function app(key, domain, policy, human = false) {
    const name = `${prefix}-${key}`;
    let existing = snapshot.apps.find((a) => a.name === name);

    if (existing) {
      existing = await api.get(`${root}/access/apps/${existing.id}`);

      if (
        existing.type !== "self_hosted" ||
        JSON.stringify(appDomains(existing)) !== JSON.stringify([domain])
      ) {
        throw new Error(
          `Access application ${name} has changed. Inspect it before rerunning setup.`,
        );
      }

      if (
        human &&
        (JSON.stringify(existing.allowed_idps) !== JSON.stringify([provider.id]) ||
          existing.allow_authenticate_via_warp === true)
      ) {
        throw new Error(
          `Studio identity settings have changed. Inspect ${name} before rerunning setup.`,
        );
      }

      const policies = await api.list(`${root}/access/apps/${existing.id}/policies`);

      if (
        policies.length !== 1 ||
        JSON.stringify(policyRules(policies[0])) !== JSON.stringify(policyRules(policy))
      ) {
        throw new Error(
          `Access policies for ${name} differ from the saved installation plan. Setup will not overwrite them.`,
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

      existing = await api.post(`${root}/access/apps`, application);
      snapshot.apps.push(existing);
    }

    state.access[key] = existing.id;
    await save();

    return existing;
  }

  const studio = await app(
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

  await app("mcp", `${state.plan.studio}/mcp`, agentPolicy);
  await app("uploads", `${state.plan.studio}/api/agent/*`, agentPolicy);

  if (!/^[a-f0-9]{64}$/.test(studio.aud ?? "")) {
    throw new Error("Cloudflare did not return a valid studio AUD tag.");
  }

  return { team, audience: studio.aud };
}

export async function provisionRuntime({ state, snapshot, config, save, wrangler, api }) {
  const options = { env: { CLOUDFLARE_ACCOUNT_ID: state.plan.account } };

  async function step(name, action) {
    let phase = installationStep(state, name);

    if (phase.status === "complete") {
      return;
    }

    phase = transitionStep(phase, { type: "start" });
    recordStep(state, phase);
    await save();

    try {
      await action();
    } catch (error) {
      phase = transitionStep(phase, { type: "failed" });
      recordStep(state, phase);
      throw error;
    }

    phase = transitionStep(phase, { type: "succeeded" });
    recordStep(state, phase);
    await save();
  }

  for (const kind of ["public", "private"]) {
    const bucket = config.r2_buckets.find((b) => b.binding === kind.toUpperCase()).bucket_name;
    await step(`${kind}-bucket`, async () => {
      if (!snapshot.buckets.some((b) => b.name === bucket)) {
        await wrangler(["r2", "bucket", "create", bucket], options);
      }
    });
  }

  const publicBucket = config.r2_buckets.find((b) => b.binding === "PUBLIC").bucket_name;
  const privateBucket = config.r2_buckets.find((b) => b.binding === "PRIVATE").bucket_name;
  await step("domain", async () => {
    const domains = await api.get(
      `/accounts/${state.plan.account}/r2/buckets/${publicBucket}/domains/custom`,
    );

    const existing = domains.domains.find((d) => d.domain === state.plan.media);

    if (existing) {
      if (!existing.enabled) {
        throw new Error("The media domain is disabled. Enable it in Cloudflare and rerun setup.");
      }

      return;
    }

    await wrangler(
      [
        "r2",
        "bucket",
        "domain",
        "add",
        publicBucket,
        "--domain",
        state.plan.media,
        "--zone-id",
        state.plan.zone,
        "--min-tls",
        "1.2",
        "--force",
      ],
      options,
    );
  });
  await step("upload-cleanup", () =>
    wrangler(
      [
        "r2",
        "bucket",
        "lifecycle",
        "add",
        privateBucket,
        "abandoned-multipart",
        "uploads/",
        "--abort-multipart-days",
        "1",
        "--force",
      ],
      options,
    ),
  );
  let key = await readJson("mcp-key.local.json");

  if (!key) {
    if (installationStep(state, "mcp-secret").status !== "pending") {
      throw new Error(
        "Restore mcp-key.local.json before resuming. The remote agent key may already be installed; setup will not silently replace it. See docs/install.md for deliberate key rotation.",
      );
    }

    key = { MCP_TOKEN: randomBytes(32).toString("hex") };
    await saveJson("mcp-key.local.json", key);
  }

  if (!z.string().min(32).safeParse(key.MCP_TOKEN).success) {
    throw new Error("Invalid mcp-key.local.json.");
  }

  await step("deploy", () =>
    wrangler(["deploy", "--config", "wrangler.production.jsonc"], options),
  );
  await step("mcp-secret", () =>
    wrangler(["secret", "bulk", "--config", "wrangler.production.jsonc"], {
      ...options,
      input: JSON.stringify(key),
    }),
  );
  await mkdir("audio", { recursive: true });
  await saveJson("mcp-config.local.json", {
    mcpServers: {
      r2cast: {
        command: process.execPath,
        args: [resolve("scripts/mcp.mjs")],
        env: {
          R2CAST_URL: `https://${state.plan.studio}`,
          R2CAST_MCP_TOKEN_FILE: resolve("mcp-key.local.json"),
          R2CAST_ACCESS_TOKEN_FILE: resolve("access-agent.local.json"),
          R2CAST_UPLOAD_ROOT: resolve("audio"),
        },
      },
    },
  });
}

export async function verifyDeployment(studio, fetcher = fetch) {
  try {
    const response = await fetcher(`https://${studio}/api/session`, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "X-Requested-With": "XMLHttpRequest" },
    });

    if (response.status === 302) {
      const location = new URL(response.headers.get("location"));

      return location.hostname.endsWith(".cloudflareaccess.com")
        ? "Access sign-in is responding."
        : "Unexpected redirect; verify the studio's Access configuration.";
    }

    if ([401, 403].includes(response.status)) {
      return "The studio rejects unauthenticated requests. Open it to verify Access sign-in as the owner.";
    }

    return "The studio is deployed, but Access protection could not be confirmed. Check DNS, TLS and the Access application before use.";
  } catch {
    return "Deployment finished; DNS or TLS may still be activating. Open the studio shortly to verify Access sign-in.";
  }
}
