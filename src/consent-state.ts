import type { OAuthAuthorizationServer } from "@cloudflare/workers-oauth-provider";
import type { Grant } from "@podstead/contracts";

type ConsentApi = ReturnType<OAuthAuthorizationServer<Env>["getOAuthApi"]>;

type Approval = Awaited<ReturnType<ConsentApi["approveConsent"]>>;

export type Consent =
  | { phase: "reviewing" }
  | { phase: "approved"; approval: Approval }
  | { phase: "granted"; approval: Approval; grant: Grant }
  | { phase: "redirected" | "denied"; headers: Headers };

export function transitionConsent(
  state: Consent,
  event:
    | { type: "approved"; approval: Approval }
    | { type: "granted"; grant: Grant }
    | { type: "redirected" | "denied"; headers: Headers },
): Consent {
  if (event.type === "approved" && state.phase === "reviewing") {
    return { phase: "approved", approval: event.approval };
  }

  if (event.type === "granted" && state.phase === "approved") {
    return { phase: "granted", approval: state.approval, grant: event.grant };
  }

  if (
    (event.type === "denied" && state.phase === "reviewing") ||
    (event.type === "redirected" && state.phase === "granted")
  ) {
    return { phase: event.type, headers: event.headers };
  }

  throw new Error(`Cannot ${event.type} consent in ${state.phase}.`);
}
