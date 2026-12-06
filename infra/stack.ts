import { cloudflareStateOptions, readInstallation } from "./config";
import pkg from "../package.json" with { type: "json" };
import type { Output } from "alchemy/Output";
import { Effect } from "effect";
import { Stack } from "alchemy/Stack";
import { localState } from "alchemy/State";
import { protect } from "alchemy/RemovalPolicy";
import {
  Access,
  DurableObject,
  KV,
  R2,
  Worker,
  providers,
  state as cloudflareState,
} from "@alchemy.run/cloudflare";
import type { ApplicationProps } from "@alchemy.run/cloudflare/Access/Application";

const stackState = (config: Effect.Success<ReturnType<typeof readInstallation>>) =>
  config.state?.backend === "cloudflare"
    ? cloudflareState(cloudflareStateOptions(config.name, config.state))
    : localState();

export const podcastStack = Effect.fn(function* (
  configPath: string,
  entry: string,
  assets: string,
) {
  const config = yield* readInstallation(configPath);

  const disposable =
    config.stage !== "production" && process.env.PODSTEAD_TEARDOWN_STAGE === config.stage;

  const keep = () => protect(!disposable);

  return Stack(
    config.name,
    { providers: providers(), state: stackState(config) },
    Effect.gen(function* () {
      const publicBucket = yield* R2.Bucket("Public", {
        name: config.publicBucket,
        domains: [{ name: config.mediaHost, minTLS: "1.2" }],
        cors: [
          {
            allowedMethods: ["GET", "HEAD"],
            allowedOrigins: ["*"],
            allowedHeaders: ["Range"],
            exposeHeaders: ["Content-Length", "Content-Range", "Accept-Ranges"],
          },
        ],
      }).pipe(keep());

      const privateBucket = yield* R2.Bucket("Private", {
        name: config.privateBucket,
        lifecycleRules: [
          {
            id: "abort-incomplete-uploads",
            prefix: "uploads/",
            abortMultipartUploadsTransition: { condition: { type: "Age", maxAge: 86_400 } },
          },
        ],
      }).pipe(keep());

      const oauth = yield* KV.Namespace("OAuth", { title: `${config.name}-oauth` }).pipe(keep());
      const cloudflareSignIn = process.env.PODSTEAD_CLOUDFLARE_IDP;

      const identityProviders: Array<string | Output<string, never>> = [
        ...(cloudflareSignIn ? [cloudflareSignIn] : []),
        ...(config.identityProviderIds ?? []).filter((id) => id !== cloudflareSignIn),
      ];

      if (config.createEmailIdentityProvider) {
        const emailLogin = yield* Access.IdentityProvider("EmailLogin", {
          name: `${config.name} email login`,
          type: "onetimepin",
          config: {},
        }).pipe(keep());

        identityProviders.push(emailLogin.identityProviderId);
      }

      const owner = yield* Access.Application("SignIn", {
        type: "self_hosted",
        name: `${config.name} sign in`,
        domain: config.controlHost,
        allowedIdps: identityProviders,
        autoRedirectToIdentity: identityProviders.length === 1,
        sessionDuration: config.sessionDuration,
        policies: [
          { decision: "allow", include: identityProviders.map((loginMethod) => ({ loginMethod })) },
        ],
      }).pipe(keep());

      const protocolConfig: ApplicationProps = {
        type: "self_hosted",
        name: `${config.name} protocol`,
        destinations: [
          "/mcp",
          "/api/v1/*",
          "/api/transfers/*",
          "/api/preview/*",
          "/.well-known/*",
          "/oauth/*",
        ].map((path) => ({ type: "public" as const, uri: `${config.controlHost}${path}` })),
        policies: [{ decision: "bypass", include: ["everyone"] }],
      };

      yield* Access.Application("Protocol", protocolConfig).pipe(keep());
      yield* Worker("Application", {
        name: config.name,
        main: entry,
        assets: {
          directory: assets,
          runWorkerFirst: ["/api/*", "/mcp", "/authorize", "/oauth/*", "/.well-known/*"],
        },
        domain: config.controlHost,
        workersDev: { enabled: false, previewsEnabled: false },
        compatibility: { date: "2026-11-16", flags: ["nodejs_compat"] },
        observability: { enabled: true, headSamplingRate: 0.1 },
        env: {
          PUBLIC: publicBucket,
          PRIVATE: privateBucket,
          OAUTH_KV: oauth,
          DIRECTORY: DurableObject("DIRECTORY", {
            className: "Directory",
            storage: "sqlite",
          }),
          PODCASTS: DurableObject("PODCASTS", {
            className: "Podcast",
            storage: "sqlite",
          }),
          PUBLIC_BASE_URL: `https://${config.mediaHost}`,
          LOCAL_MEDIA: "false",
          AUTH_MODE: "access",
          OWNER_EMAIL: config.ownerEmail.toLowerCase(),
          ACCESS_TEAM_DOMAIN: config.teamDomain,
          ACCESS_AUD: owner.aud,
          AGENT_PUBLISHING: config.agentPublishing ?? "agent",
          FEEDBACK_MODE: config.feedbackMode ?? "on",
          FEEDBACK_INTAKE_URL: config.feedbackIntakeUrl ?? "",
        },
      }).pipe(keep());

      return {
        version: pkg.version,
        controlPlane: `https://${config.controlHost}`,
        media: `https://${config.mediaHost}`,
        mcp: `https://${config.controlHost}/mcp`,
        connect:
          "Connect your agent to the MCP URL and approve it. Agents get full access unless you uncheck permissions or switch to review mode.",
      };
    }),
  );
});
