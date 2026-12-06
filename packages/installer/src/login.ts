import { Effect, Layer, Match, Redacted, Schema } from "effect";
import { NodeCrypto } from "@effect/platform-node";
import { ProfileStore, ProfileStoreLive } from "alchemy/Auth/Profile";
import { CredentialsStore, CredentialsStoreLive } from "alchemy/Auth/Credentials";
import { CLOUDFLARE_AUTH_PROVIDER_NAME } from "@alchemy.run/cloudflare/Auth/AuthConfig";
import { deviceAuthorize, deviceToken } from "@alchemy.run/cloudflare/Auth/OAuthClient";
import { clearStoreCredentials } from "@alchemy.run/cloudflare/StateStore/CredentialsFile";
import { LocalError } from "./errors";

export const podsteadScopes = [
  "memberships.read",
  "user-details.read",
  "account-settings.read",
  "workers-scripts.read",
  "workers-scripts.write",
  "workers-scripts.bind",
  "workers-routes.read",
  "workers-routes.write",
  "workers-observability.read",
  "workers-observability.write",
  "workers-tail.read",
  "workers-kv-storage.read",
  "workers-kv-storage.write",
  "workers-r2.read",
  "workers-r2.write",
  "workers-r2-bucket-item.read",
  "workers-r2-bucket-item.write",
  "secrets-store.read",
  "secrets-store.write",
  "zone.read",
  "dns.read",
  "dns.write",
  "access.read",
  "access.write",
  "access-app.read",
  "access-app.write",
  "access-idp.read",
  "access-idp.write",
  "access-org.read",
] as const;

type Account = { readonly id: string; readonly name: string };

const Memberships = Schema.Struct({
  result: Schema.Array(
    Schema.Struct({
      status: Schema.optional(Schema.NullOr(Schema.String)),
      account: Schema.optional(
        Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
      ),
    }),
  ),
});

const listAccounts = (accessToken: string) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch("https://api.cloudflare.com/client/v4/memberships?per_page=50", {
        headers: { authorization: `Bearer ${accessToken}` },
      });

      if (!response.ok) {
        throw new Error(`Cloudflare returned HTTP ${response.status}`);
      }

      return Schema.decodeUnknownSync(Memberships)(await response.json()).result.flatMap(
        ({ status, account }): Array<Account> =>
          account && [null, undefined, "accepted"].includes(status) ? [account] : [],
      );
    },
    catch: (cause) =>
      new LocalError({
        operation: "login.accounts",
        message: "Signed in, but cannot list your Cloudflare accounts.",
        cause,
      }),
  });

const CloudflareUser = Schema.Struct({
  result: Schema.Struct({ email: Schema.optional(Schema.NullOr(Schema.String)) }),
});

const accountEmail = (accessToken: string) =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch("https://api.cloudflare.com/client/v4/user", {
        headers: { authorization: `Bearer ${accessToken}` },
      });

      return response.ok
        ? (Schema.decodeUnknownSync(CloudflareUser)(await response.json()).result.email ?? null)
        : null;
    },
    catch: () => null,
  }).pipe(Effect.orElseSucceed(() => null));

export const pickAccount = (
  accounts: ReadonlyArray<Account>,
  accountId: string | undefined,
): Effect.Effect<Account, LocalError> => {
  const list = accounts.map((account) => `  ${account.id}  ${account.name}`).join("\n");

  if (accountId) {
    const match = accounts.find((account) => account.id === accountId);

    return match
      ? Effect.succeed(match)
      : Effect.fail(
          new LocalError({
            operation: "login.accounts",
            message: `Account ${accountId} is not one this sign-in can use. Available accounts:\n${list}`,
            code: "Validation",
          }),
        );
  }

  if (accounts.length === 1) {
    return Effect.succeed(accounts[0]);
  }

  return Effect.fail(
    new LocalError({
      operation: "login.accounts",
      message: accounts.length
        ? `This Cloudflare login can use several accounts. Nothing was saved. Ask which one hosts the podcast, then run podstead-install login --account-id ID.\n${list}`
        : "No Cloudflare accounts are visible to this login. Sign in with the account that owns the podcast domain.",
      code: "Validation",
    }),
  );
};

const selectProfile = Effect.gen(function* () {
  const profiles = yield* ProfileStore;
  const { name } = yield* profiles.current;

  if (!(yield* profiles.getProfile(name))) {
    yield* profiles.createProfile(name);
  }

  return name;
}).pipe(
  Effect.mapError(
    (cause) =>
      new LocalError({
        operation: "login.profile",
        message: `Cannot prepare the Alchemy profile: ${cause.message}`,
        cause,
      }),
  ),
);

export type LoginEvent =
  | {
      readonly event: "authorize";
      readonly url: string;
      readonly code: string;
      readonly expiresInSeconds: number;
    }
  | {
      readonly event: "connected";
      readonly account: Account;
      readonly profile: string;
      readonly email: string | null;
    };

export const login = Effect.fn(
  function* (options: {
    readonly accountId?: string;
    readonly report: (event: LoginEvent) => void;
  }) {
    const profile = yield* selectProfile;

    const authorization = yield* deviceAuthorize([...podsteadScopes, "offline_access"]).pipe(
      Effect.mapError(
        (cause) =>
          new LocalError({
            operation: "login.authorize",
            message: "Cannot start Cloudflare sign-in. Check the network and try again.",
            cause,
          }),
      ),
    );

    options.report({
      event: "authorize",
      url: authorization.verificationUriComplete,
      code: authorization.userCode,
      expiresInSeconds: Math.min(authorization.expiresIn, 300),
    });

    const credentials = yield* deviceToken(authorization).pipe(
      Effect.mapError(
        (cause) =>
          new LocalError({
            operation: "login.authorize",
            message: Match.value(cause).pipe(
              Match.tag(
                "DeviceAuthorizationDenied",
                () => "Cloudflare sign-in was declined. Nothing was saved.",
              ),
              Match.tag(
                "DeviceAuthorizationExpired",
                () =>
                  "The Cloudflare sign-in link expired before it was approved. Run podstead-install login again and open the new link within 5 minutes.",
              ),
              Match.orElse(
                () =>
                  "Cloudflare sign-in failed. Nothing was saved. Run podstead-install login again.",
              ),
            ),
            cause,
          }),
      ),
    );

    const account = yield* pickAccount(
      yield* listAccounts(Redacted.value(credentials.access)),
      options.accountId,
    );

    const profiles = yield* ProfileStore;

    yield* profiles.setProviderConfig(profile, CLOUDFLARE_AUTH_PROVIDER_NAME, {
      method: "oauth",
      scopes: [...credentials.scopes],
      accountId: account.id,
      clientId: credentials.clientId,
      access: Redacted.value(credentials.access),
      refresh: Redacted.value(credentials.refresh),
      expires: credentials.expires,
    });

    const store = yield* CredentialsStore;
    yield* clearStoreCredentials(store, profile).pipe(Effect.ignore);

    const email = yield* accountEmail(Redacted.value(credentials.access));

    options.report({ event: "connected", account, profile, email });
  },
  Effect.provide(
    Layer.mergeAll(ProfileStoreLive, CredentialsStoreLive).pipe(
      Layer.provide(NodeCrypto.layerSecureRandom),
    ),
  ),
);
