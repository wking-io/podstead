import { Effect, Option, Stream } from "effect";
import { CloudflareEnvironment } from "@alchemy.run/cloudflare";
import { listIdentityProvidersForAccount } from "@distilled.cloud/cloudflare/zero-trust";
import type { Installation } from "../../../infra/config";
import { LocalError } from "./errors";

type InstallationConfig = typeof Installation.Type;

export const cloudflareSignInGuide =
  "https://podstead.wking.dev/docs/reference/configuration/#sign-in";

export const cloudflareIdentityProviderEnv = "PODSTEAD_CLOUDFLARE_IDP";

export const findCloudflareSignIn = Effect.fn(function* (config: InstallationConfig) {
  if (config.cloudflareSignIn === false) {
    return Option.none<string>();
  }

  const { accountId } = yield* yield* CloudflareEnvironment;

  const found = yield* listIdentityProvidersForAccount.items({ accountId }).pipe(
    Stream.filter((idp) => idp.type === "cloudflare"),
    Stream.runHead,
    Effect.mapError(
      (cause) =>
        new LocalError({
          operation: "installation.sign-in",
          message: `Cannot list Cloudflare Access sign-in methods: ${cause.message}. Grant Access identity provider read permission, or set "cloudflareSignIn": false. See ${cloudflareSignInGuide}`,
          cause,
        }),
    ),
  );

  const id = Option.flatMap(found, (idp) => Option.fromNullishOr(idp.id));

  if (
    Option.isNone(id) &&
    !config.createEmailIdentityProvider &&
    !config.identityProviderIds?.length
  ) {
    return yield* Effect.fail(
      new LocalError({
        operation: "installation.sign-in",
        message: [
          "No sign-in method is available. Nothing was changed.",
          "This Zero Trust organization has no Cloudflare sign-in, and the installation does not create email sign-in.",
          'Add Cloudflare in Zero Trust > Integrations > Identity providers (turn on "Restrict to account members"),',
          'or set "createEmailIdentityProvider": true for one-time email codes.',
          `See ${cloudflareSignInGuide}`,
        ].join("\n"),
      }),
    );
  }

  return id;
});
