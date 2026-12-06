import { Effect, FileSystem, Schema } from "effect";

const Name = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{1,62}$/));

const Host = Schema.String.check(
  Schema.isPattern(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/),
);

export const hostnameGuide =
  "https://podstead.wking.dev/docs/start/install/#choosing-your-hostnames";

const InstallationHost = Host.annotate({
  message: `Use a lowercase hostname such as studio.example.com or podcasts.example.com without a scheme or path. See ${hostnameGuide}`,
});

const StateWorkerName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9_-]{0,53}$/));

const CloudflareStateConfig = Schema.Struct({
  backend: Schema.Literal("cloudflare"),
  accountId: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
  domain: Schema.optionalKey(Host),
  workerName: Schema.optionalKey(StateWorkerName),
});

const StateConfig = Schema.Union([
  Schema.Struct({ backend: Schema.Literal("local") }),
  CloudflareStateConfig,
]);

const AgentMode = Schema.Literals(["review", "agent"]);

export const Installation = Schema.Struct({
  name: Name,
  stage: Name,
  controlHost: InstallationHost,
  mediaHost: InstallationHost,
  teamDomain: Schema.String.check(Schema.isPattern(/^[a-z0-9-]+\.cloudflareaccess\.com$/)),
  ownerEmail: Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  publicBucket: Name,
  privateBucket: Name,
  createEmailIdentityProvider: Schema.Boolean,
  cloudflareSignIn: Schema.optionalKey(Schema.Boolean),
  sessionDuration: Schema.optionalKey(
    Schema.String.check(Schema.isPattern(/^(?:\d+h)?(?:\d+m)?$/), Schema.isMinLength(2)),
  ),
  identityProviderIds: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinLength(1)))),
  state: Schema.optionalKey(StateConfig),
  agentMode: Schema.optionalKey(AgentMode),
  agentPublishing: Schema.optionalKey(AgentMode),
  feedbackMode: Schema.optionalKey(Schema.Literals(["off", "on"])),
  feedbackIntakeUrl: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^https:\/\/\S+$/))),
});

const allowsSignIn = (input: typeof Installation.Type) =>
  input.createEmailIdentityProvider ||
  !!input.identityProviderIds?.length ||
  input.cloudflareSignIn !== false;

const defaultStateWorkerName = (name: string) => `${name}-state`;

type CloudflareStateOptions = { accountId?: string; domain?: string; workerName: string };

export const cloudflareStateOptions = (name: string, state: typeof CloudflareStateConfig.Type) => {
  const options: CloudflareStateOptions = {
    workerName: state.workerName ?? defaultStateWorkerName(name),
  };

  if (state.accountId) {
    options.accountId = state.accountId;
  }

  if (state.domain) {
    options.domain = state.domain;
  }

  return options;
};

export const readInstallation = Effect.fn(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;

  const input = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Installation), {
    onExcessProperty: "error",
  })(yield* fs.readFileString(path));

  if (input.controlHost === input.mediaHost) {
    return yield* Effect.fail(
      new ConfigurationError({
        message: `controlHost and mediaHost must be distinct. See ${hostnameGuide}`,
      }),
    );
  }

  if (
    input.state?.backend === "cloudflare" &&
    !input.state.workerName &&
    !Schema.is(StateWorkerName)(defaultStateWorkerName(input.name))
  ) {
    return yield* Effect.fail(
      new ConfigurationError({
        message: `name is too long to name the state Worker ${defaultStateWorkerName(input.name)}. Set state.workerName to at most 54 characters.`,
      }),
    );
  }

  if (input.publicBucket === input.privateBucket) {
    return yield* Effect.fail(
      new ConfigurationError({ message: "publicBucket and privateBucket must be distinct." }),
    );
  }

  if (input.agentMode && input.agentPublishing && input.agentMode !== input.agentPublishing) {
    return yield* Effect.fail(
      new ConfigurationError({
        message:
          "agentPublishing is the old name for agentMode. Keep only agentMode and remove agentPublishing.",
      }),
    );
  }

  if (!allowsSignIn(input)) {
    return yield* Effect.fail(
      new ConfigurationError({
        message:
          "Allow Cloudflare sign-in, create email sign-in, or provide at least one Cloudflare Access identity provider ID.",
      }),
    );
  }

  const { agentPublishing, ...installation } = input;

  return { ...installation, agentMode: input.agentMode ?? agentPublishing };
});

class ConfigurationError extends Schema.TaggedError<ConfigurationError>()("ConfigurationError", {
  message: Schema.String,
}) {}
