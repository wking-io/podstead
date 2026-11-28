import { readInstallation } from "./config";
import { Effect } from "effect";
import { Stack } from "alchemy/Stack";
import { localState } from "alchemy/State";
import { protect } from "alchemy/RemovalPolicy";
import { adopt } from "alchemy/AdoptPolicy";
import * as Cloudflare from "@alchemy.run/cloudflare";
import type { ApplicationProps } from "@alchemy.run/cloudflare/Access/Application";

export function podcastStack(configPath: string, entry: string, assets: string) {
  const config = readInstallation(configPath);

  return Stack(
    config.name,
    { providers: Cloudflare.providers(), state: localState() },
    Effect.gen(function* () {
      const publicBucket = yield* Cloudflare.R2.Bucket("Public", {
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
      }).pipe(protect(), adopt(config.adopt));

      const privateBucket = yield* Cloudflare.R2.Bucket("Private", {
        name: config.privateBucket,
        lifecycleRules: [
          {
            id: "abort-incomplete-uploads",
            prefix: "uploads/",
            abortMultipartUploadsTransition: { condition: { type: "Age", maxAge: 86400 } },
          },
        ],
      }).pipe(protect(), adopt(config.adopt));

      const oauth = yield* Cloudflare.KV.Namespace("OAuth", { title: `${config.name}-oauth` }).pipe(
        protect(),
      );

      if (config.createEmailIdentityProvider)
        yield* Cloudflare.Access.IdentityProvider("EmailLogin", {
          name: `${config.name} email login`,
          type: "onetimepin",
          config: {},
        }).pipe(protect());

      const ownerConfig: ApplicationProps = {
        type: "self_hosted",
        name: `${config.name} owner`,
        domain: config.studioHost,
      };

      if (config.accessApplicationId) ownerConfig.applicationId = config.accessApplicationId;

      if (!config.adopt)
        ownerConfig.policies = [{ decision: "allow", include: [{ email: config.ownerEmail }] }];

      const owner = yield* Cloudflare.Access.Application("Owner", ownerConfig).pipe(
        protect(),
        adopt(config.adopt),
      );

      // These paths enforce scoped credentials/OAuth in the Worker. Access must
      // allow requests to reach that protocol, including unauthenticated discovery.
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
        ].map((path) => ({ type: "public" as const, uri: `${config.studioHost}${path}` })),
        policies: [{ decision: "bypass", include: ["everyone"] }],
      };

      if (config.protocolApplicationId) protocolConfig.applicationId = config.protocolApplicationId;

      yield* Cloudflare.Access.Application("Protocol", protocolConfig).pipe(
        protect(),
        adopt(config.adopt),
      );
      yield* Cloudflare.Worker("Application", {
        name: config.name,
        main: entry,
        assets: {
          directory: assets,
          runWorkerFirst: ["/api/*", "/mcp", "/authorize", "/oauth/*", "/.well-known/*"],
        },
        domain: config.studioHost,
        workersDev: { enabled: false, previewsEnabled: false },
        compatibility: { date: "2026-11-26", flags: ["nodejs_compat"] },
        observability: { enabled: true, headSamplingRate: 0.1 },
        env: {
          PUBLIC: publicBucket,
          PRIVATE: privateBucket,
          OAUTH_KV: oauth,
          DIRECTORY: Cloudflare.DurableObject("DIRECTORY", {
            className: "Directory",
            storage: "sqlite",
          }),
          PODCASTS: Cloudflare.DurableObject("PODCASTS", {
            className: "Podcast",
            storage: "sqlite",
          }),
          PUBLIC_BASE_URL: `https://${config.mediaHost}`,
          LOCAL_MEDIA: "false",
          AUTH_MODE: "access",
          ACCESS_TEAM_DOMAIN: config.teamDomain,
          ACCESS_AUD: owner.aud,
          FEEDBACK_MODE: config.feedbackMode ?? "off",
          FEEDBACK_REPOSITORY: config.feedbackRepository ?? "",
        },
      }).pipe(protect(), adopt(config.adopt));

      return {
        version: "0.2.0",
        controlPlane: `https://${config.studioHost}`,
        media: `https://${config.mediaHost}`,
        mcp: `https://${config.studioHost}/mcp`,
        connect:
          "Use OAuth, or sign in as owner and create a per-show grant. No agent can publish by default.",
      };
    }),
  );
}
