import { Effect, FileSystem, Schema } from "effect";
import installationExample from "../../../infra/installation.example.json" with { type: "json" };

const InstallationFile = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

export function withOwnerEmail(text: string, email: string): string | null {
  const config = Schema.decodeUnknownSync(InstallationFile)(text);

  if (config.ownerEmail !== installationExample.ownerEmail) {
    return null;
  }

  return JSON.stringify({ ...config, ownerEmail: email.toLowerCase() }, null, 2) + "\n";
}

export const fillOwnerEmail = Effect.fn(function* (file: string, email: string) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => null));

  if (text === null) {
    return false;
  }

  const updated = yield* Effect.try(() => withOwnerEmail(text, email)).pipe(
    Effect.orElseSucceed(() => null),
  );

  if (updated === null) {
    return false;
  }

  yield* fs.writeFileString(file, updated, { mode: 0o600 });

  return true;
});
