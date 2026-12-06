import { expect, it } from "vitest";
import installationExample from "../infra/installation.example.json" with { type: "json" };
import { withOwnerEmail } from "../packages/installer/src/owner-email";

it("fills the placeholder owner email with the Cloudflare account email", () => {
  const updated = withOwnerEmail(JSON.stringify(installationExample), "Will@Example.dev");

  expect(JSON.parse(updated ?? "{}")).toMatchObject({
    ownerEmail: "will@example.dev",
    controlHost: installationExample.controlHost,
  });
});

it("leaves an owner email someone already chose", () => {
  expect(
    withOwnerEmail(JSON.stringify({ ...installationExample, ownerEmail: "me@show.fm" }), "x@y.z"),
  ).toBeNull();
});
