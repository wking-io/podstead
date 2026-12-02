import { readFileSync } from "node:fs";
import { Schema } from "effect";

const Name = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{1,62}$/));

const Host = Schema.String.check(
  Schema.isPattern(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/),
);

export const Installation = Schema.Struct({
  name: Name,
  stage: Name,
  controlHost: Host,
  mediaHost: Host,
  teamDomain: Schema.String.check(Schema.isPattern(/^[a-z0-9-]+\.cloudflareaccess\.com$/)),
  ownerEmail: Schema.String.check(Schema.isPattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  publicBucket: Name,
  privateBucket: Name,
  createEmailIdentityProvider: Schema.Boolean,
  identityProviderIds: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isMinLength(1)))),
  feedbackMode: Schema.optionalKey(Schema.Literals(["off", "review", "automatic"])),
  feedbackRepository: Schema.optionalKey(
    Schema.String.check(
      Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/),
      Schema.makeFilter((value) => ![".", ".."].includes(value.split("/")[1])),
    ),
  ),
});

export function readInstallation(path: string) {
  const input = Schema.decodeUnknownSync(Installation, { onExcessProperty: "error" })(
    JSON.parse(readFileSync(path, "utf8")),
  );

  if (input.controlHost === input.mediaHost || input.publicBucket === input.privateBucket) {
    throw new Error("Studio/media hosts and public/private buckets must be distinct.");
  }

  if (input.feedbackMode === "automatic" && !input.feedbackRepository) {
    throw new Error("Automatic feedback requires feedbackRepository.");
  }

  if (!input.createEmailIdentityProvider && !input.identityProviderIds?.length) {
    throw new Error(
      "Create email sign-in or provide at least one Cloudflare Access identity provider ID.",
    );
  }

  return input;
}
