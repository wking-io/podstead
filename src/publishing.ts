import { fail } from "@podstead/contracts";
import type { Actor, Capability, DomainError } from "@podstead/contracts";
import { allowed, readableShows } from "@podstead/core";
import { agentPublishingMode } from "./consent-page";
import type { AgentPublishing } from "./consent-page";

export type { AgentPublishing };

export const publishingMode = (env: { AGENT_PUBLISHING?: string }) =>
  agentPublishingMode(env.AGENT_PUBLISHING);

type ReleaseCapability = "releases:publish" | "releases:schedule" | "releases:cancel";

const releaseActions: Record<ReleaseCapability, { verb: string; command: string }> = {
  "releases:publish": { verb: "publish", command: "publish" },
  "releases:schedule": { verb: "schedule", command: "schedule" },
  "releases:cancel": { verb: "cancel", command: "cancel" },
};

const isReleaseCapability = (capability: Capability): capability is ReleaseCapability =>
  capability in releaseActions;

function command(
  capability: ReleaseCapability,
  slug: string,
  releaseId: string | undefined,
  operation: string,
) {
  const sub = operation === "retry_release" ? "retry" : releaseActions[capability].command;
  const at = capability === "releases:schedule" ? " --at TIMESTAMP" : "";

  return `podstead release ${sub} --show ${slug} --id ${releaseId ?? "RELEASE_ID"}${at}`;
}

export function releaseForbidden(
  actor: Actor,
  operation: string,
  capability: Capability,
  slug: string | undefined,
  releaseId: string | undefined,
  mode: AgentPublishing,
): DomainError | null {
  if (!isReleaseCapability(capability) || !slug || actor.kind === "owner") {
    return null;
  }

  const { verb } = releaseActions[capability];
  const next = command(capability, slug, releaseId, operation);

  if (actor.kind === "collaborator") {
    return fail(
      "Forbidden",
      `You can't ${verb} releases for ${slug}: your access doesn't include ${capability}. Nothing changed. Ask the owner to run \`${next}\`, or to add ${capability} for ${slug} to your access.`,
    );
  }

  if (mode === "review") {
    return fail(
      "Forbidden",
      `This agent can't ${verb} releases for ${slug}: this installation requires a person to review releases before they go out (agentPublishing is "review"). Nothing changed. Keep the prepared release and ask your person to review it with \`podstead release get --show ${slug} --id ${releaseId ?? "RELEASE_ID"}\`, then run \`${next}\`.`,
    );
  }

  return fail(
    "Forbidden",
    `This agent can't ${verb} releases for ${slug}: its grant doesn't include ${capability} for this show. Agents on this installation may publish shows they created, or shows their grant names. Nothing changed. Ask your person to run \`${next}\`, or to reconnect this agent and allow ${capability} for ${slug}.`,
  );
}

export type ShowPublishing = {
  slug: string;
  publish: boolean;
  schedule: boolean;
  cancel: boolean;
  withdraw: boolean;
  explanation: string;
};

export function showPublishing(
  actor: Actor,
  slug: string,
  mode: AgentPublishing,
  now = Date.now(),
): ShowPublishing {
  const can = (capability: Capability) => allowed(actor, capability, slug, now);

  const result = {
    slug,
    publish: can("releases:publish"),
    schedule: can("releases:schedule"),
    cancel: can("releases:cancel"),
    withdraw: can("releases:withdraw"),
  };

  const explanation = result.publish
    ? actor.kind === "owner"
      ? "You are the owner and can publish this show."
      : `You can publish releases for ${slug}.`
    : (releaseForbidden(actor, "publish_release", "releases:publish", slug, undefined, mode)
        ?.message ?? `You can't publish releases for ${slug}.`);

  return { ...result, explanation };
}

export function publishingReport(actor: Actor, slug: string | undefined, mode: AgentPublishing) {
  const shows = slug ? [slug] : actor.kind === "owner" ? [] : readableShows(actor);

  return { mode, shows: shows.map((show) => showPublishing(actor, show, mode)) };
}
