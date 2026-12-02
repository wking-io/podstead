import { exports } from "cloudflare:workers";
import { operationData } from "./operation-response";
import { reset } from "cloudflare:test";
import { afterEach, expect, it, vi } from "vitest";
import { grantLifecycle, transitionGrant } from "../src/grants";
import { transitionConsent } from "../src/oauth";
import type { Grant, Input } from "@podstead/contracts";

afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const grant: Grant = {
  id: "grant",
  principal: "grant",
  shows: ["test-show"],
  capabilities: ["podcasts:read"],
  expiresAt: "2030-01-01T00:00:00.000Z",
  revokedAt: null,
};

it("expires at the exact deadline, keeps revocation terminal and refuses credential reissue", () => {
  const expired = grantLifecycle(grant, Date.parse(grant.expiresAt ?? ""));
  expect(expired.status).toBe("expired");
  expect(() => transitionGrant(expired, { type: "issue" })).toThrow("expired");
  const revoked = transitionGrant(expired, { type: "revoke", at: "2031-01-01T00:00:00.000Z" });
  expect(transitionGrant(revoked, { type: "revoke", at: "2032-01-01T00:00:00.000Z" })).toBe(
    revoked,
  );
  expect(grantLifecycle(revoked.grant, 0).status).toBe("revoked");
  expect(() => transitionGrant(revoked, { type: "issue" })).toThrow("revoked");
});

const call = (
  operation: "create_grant" | "revoke_grant",
  input: Input<"create_grant" | "revoke_grant">,
) =>
  exports.default.fetch(`http://localhost:8787/api/v1/${operation}`, {
    method: "POST",
    headers: { Origin: "http://localhost:8787", "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });

it("a saved creation receipt cannot reissue an expired grant or move a revocation timestamp", async () => {
  const expiresAt = new Date(Date.now() + 60_000).toISOString();

  const input = {
    shows: ["test-show"],
    capabilities: ["podcasts:read" as const],
    expiresAt,
    idempotencyKey: "create",
  };

  const created = (await operationData("create_grant", await call("create_grant", input))).value;
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(expiresAt));
  const expired = await call("create_grant", input);
  expect(expired.status).toBe(403);
  expect(await expired.text()).toContain("expired");
  clock.mockRestore();

  const first = (
    await operationData(
      "revoke_grant",
      await call("revoke_grant", { id: created.grant.id, idempotencyKey: "revoke-one" }),
    )
  ).value;

  const again = (
    await operationData(
      "revoke_grant",
      await call("revoke_grant", { id: created.grant.id, idempotencyKey: "revoke-two" }),
    )
  ).value;

  expect(again.revokedAt).toBe(first.revokedAt);
  const revoked = await call("create_grant", input);
  expect(revoked.status).toBe(403);
  expect(await revoked.text()).toContain("revoked");
});

it("consent cannot grant access before approval or after denial", () => {
  expect(() => transitionConsent({ phase: "reviewing" }, { type: "granted", grant })).toThrow();

  const denied = transitionConsent(
    { phase: "reviewing" },
    { type: "denied", headers: new Headers() },
  );

  expect(() => transitionConsent(denied, { type: "granted", grant })).toThrow();
  expect(() => transitionConsent(denied, { type: "redirected", headers: new Headers() })).toThrow();
});
