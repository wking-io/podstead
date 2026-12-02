import { Effect, FileSystem, Schema } from "effect";

const Name = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{1,62}$/));

const Host = Schema.String.check(
  Schema.isPattern(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/),
);

export const Installation = Schema.Struct({
  name: Name,
  stage: Name,
  studioHost: Host,
  mediaHost: Host,
  teamDomain: Schema.String.check(Schema.isPattern(/^[a-z0-9-]+\.cloudflareaccess\.com$/)),
  ownerEmail: Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  publicBucket: Name,
  privateBucket: Name,
  adopt: Schema.optionalKey(Schema.Boolean),
  createEmailIdentityProvider: Schema.Boolean,
  feedbackMode: Schema.optionalKey(Schema.Literals(["off", "review", "automatic"])),
  feedbackRepository: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/),
      Schema.makeFilter((value) => ![".", ".."].includes(value.split("/")[1])),
    ),
  ),
});

export const readInstallation = Effect.fn(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;

  const input = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Installation), {
    onExcessProperty: "error",
  })(yield* fs.readFileString(path));

  if (input.studioHost === input.mediaHost || input.publicBucket === input.privateBucket) {
    return yield* Effect.fail(
      new ConfigurationError({
        message: "Studio/media hosts and public/private buckets must be distinct.",
      }),
    );
  }

  if (input.feedbackMode === "automatic" && !input.feedbackRepository) {
    return yield* Effect.fail(
      new ConfigurationError({ message: "Automatic feedback requires feedbackRepository." }),
    );
  }

  if (input.adopt) {
    return yield* Effect.fail(
      new ConfigurationError({
        message:
          "Legacy installation adoption is unsupported. Create a fresh Podstead installation.",
      }),
    );
  }

  return input;
});

class ConfigurationError extends Schema.TaggedError<ConfigurationError>()("ConfigurationError", {
  message: Schema.String,
}) {}
