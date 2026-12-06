import { Effect } from "effect";
import { fail } from "@podstead/contracts";
import type { Actor, AgentMode, Capability, DomainError, Input } from "@podstead/contracts";
import { allowed, authorize, readableShows, seesAllShows } from "@podstead/core";
import { integrationError } from "./errors";
import { rpc } from "./rpc";

type AgentPublishing = AgentMode;

export function agentPublishingMode(value: string | undefined): AgentMode {
  return value === "review" ? "review" : "agent";
}

export function agentMode(env: Env) {
  return rpc(() =>
    env.DIRECTORY.getByName("directory").agentMode(agentPublishingMode(env.AGENT_PUBLISHING)),
  );
}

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
      `This agent can't ${verb} releases for ${slug}: this installation is in review mode, so a person reviews releases before they go out. Nothing changed. Keep the prepared release and ask your person to review it with \`podstead release get --show ${slug} --id ${releaseId ?? "RELEASE_ID"}\`, then run \`${next}\`. To let agents publish, they can run \`podstead access mode agent\`.`,
    );
  }

  return fail(
    "Forbidden",
    `This agent can't ${verb} releases for ${slug}: its access doesn't include ${capability} for this show. Nothing changed. Add it with update_access (for example \`{"allShows": true, "capabilities": [..., "${capability}"]}\`), or run \`podstead access full\`, then retry.`,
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

const allShowSlugs = Effect.fn(function* (env: Env) {
  const directory = env.DIRECTORY.getByName("directory");
  const slugs: Array<string> = [];
  let after = "";

  do {
    const page = yield* rpc(() => directory.list(after));
    slugs.push(...page.items.map((item) => item.slug));
    after = page.next ?? "";
  } while (after);

  return slugs;
});

const reportedShows = (env: Env, actor: Actor, slug: string | undefined) => {
  if (slug) {
    return Effect.succeed([slug]);
  }

  return seesAllShows(actor) ? allShowSlugs(env) : Effect.succeed(readableShows(actor));
};

export const publishingReport = Effect.fn(function* (
  env: Env,
  actor: Actor,
  slug: string | undefined,
) {
  const mode = yield* agentMode(env);
  const shows = yield* reportedShows(env, actor, slug);

  return { mode, shows: shows.map((show) => showPublishing(actor, show, mode)) };
});

export function authorizeOperation(
  env: Env,
  actor: Actor,
  operation: string,
  capability: Capability,
  slug: string | undefined,
  releaseId: string | undefined,
) {
  return Effect.try({
    try: () => authorize(actor, capability, slug, Date.now()),
    catch: (error) => error,
  }).pipe(
    Effect.catch((error) =>
      agentMode(env).pipe(
        Effect.flatMap((mode) =>
          Effect.fail(
            releaseForbidden(actor, operation, capability, slug, releaseId, mode) ??
              integrationError(error),
          ),
        ),
      ),
    ),
  );
}

export function updateAccess(env: Env, actor: Actor, input: Input<"update_access">) {
  if (actor.kind !== "agent") {
    return Effect.fail(
      fail(
        "Forbidden",
        actor.kind === "owner"
          ? "The owner already has full access."
          : "Collaborator access is set by the owner. Ask them to change it.",
      ),
    );
  }

  return rpc(() =>
    env.DIRECTORY.getByName("directory").updateAccess(
      input,
      actor.id,
      agentPublishingMode(env.AGENT_PUBLISHING),
    ),
  );
}

export function setAgentMode(env: Env, actor: Actor, input: Input<"set_agent_mode">) {
  if (actor.kind !== "owner") {
    return Effect.fail(fail("Forbidden", "Only the owner can change the agent mode."));
  }

  return rpc(() => env.DIRECTORY.getByName("directory").setAgentMode(input.mode));
}
