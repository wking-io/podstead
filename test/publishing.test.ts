import type { Actor } from "@podstead/contracts";
import { expect, it } from "vitest";
import { releaseForbidden, showPublishing } from "../src/publishing";

const agent: Actor = {
  id: "agent",
  kind: "agent",
  source: "mcp",
  grants: [
    {
      id: "g",
      principal: "agent",
      shows: ["mine", "theirs"],
      capabilities: ["podcasts:read", "releases:prepare"],
      expiresAt: null,
      revokedAt: null,
    },
  ],
};

it("tells a review-mode agent that a person must publish, with the exact command", () => {
  const error = releaseForbidden(
    agent,
    "publish_release",
    "releases:publish",
    "mine",
    "r1",
    "review",
  );

  expect(error?.code).toBe("Forbidden");
  expect(error?.message).toContain("requires a person to review");
  expect(error?.message).toContain("`podstead release publish --show mine --id r1`");
});

it("tells an agent-mode agent its grant lacks the show", () => {
  const error = releaseForbidden(
    agent,
    "schedule_release",
    "releases:schedule",
    "theirs",
    "r2",
    "agent",
  );

  expect(error?.message).toContain("its grant doesn't include releases:schedule");
  expect(error?.message).toContain(
    "podstead release schedule --show theirs --id r2 --at TIMESTAMP",
  );
});

it("names retry rather than publish for a refused retry", () => {
  const error = releaseForbidden(
    agent,
    "retry_release",
    "releases:publish",
    "mine",
    "r3",
    "review",
  );

  expect(error?.message).toContain("podstead release retry --show mine --id r3");
});

it("leaves non-release and owner refusals to the generic error", () => {
  expect(
    releaseForbidden(agent, "save_episode", "drafts:write", "mine", undefined, "review"),
  ).toBeNull();
  expect(
    releaseForbidden(
      { ...agent, kind: "owner" },
      "publish_release",
      "releases:publish",
      "mine",
      "r",
      "review",
    ),
  ).toBeNull();
});

it("reports per-show publishing for an agent with publish on one show", () => {
  const actor: Actor = {
    ...agent,
    grants: [
      ...agent.grants,
      {
        id: "g2",
        principal: "agent",
        shows: ["mine"],
        capabilities: ["releases:publish"],
        expiresAt: null,
        revokedAt: null,
      },
    ],
  };

  expect(showPublishing(actor, "mine", "agent")).toMatchObject({ publish: true, schedule: false });
  const theirs = showPublishing(actor, "theirs", "agent");
  expect(theirs.publish).toBe(false);
  expect(theirs.explanation).toContain("podstead release publish --show theirs");
});
