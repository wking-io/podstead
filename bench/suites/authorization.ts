import { grantLifecycle, transitionGrant } from "../../src/grants";
import type { GrantLifecycle } from "../../src/grants";
import { transitionConsent } from "../../src/consent-state";
import type { Consent } from "../../src/consent-state";
import { scenario as c, rejected } from "../harness";
import type { Cases, Suite } from "../harness";
import { grant, time, now } from "../fixtures";

const active = grantLifecycle(grant, now);

const revoked = transitionGrant(active, { type: "revoke", at: time });

const headers = new Headers();

const approval: Extract<Consent, { phase: "approved" }>["approval"] = {
  request: {
    clientId: "https://example.com/client",
    redirectUri: "https://example.com/callback",
    responseType: "code",
    scope: ["podstead"],
    state: "benchmark",
    codeChallenge: "benchmark-challenge",
    codeChallengeMethod: "S256",
  },
  headers,
};

const approved: Consent = { phase: "approved", approval };

export const authorizationSuites: Array<Suite> = [
  {
    name: "grant",
    states: {
      active: [c("authorize", "active", () => transitionGrant(active, { type: "issue" }).status)],
      expired: [
        c("deadline", "expired", () => grantLifecycle({ ...grant, expiresAt: time }, now).status),
      ],
      revoked: [
        c("revoke", "revoked", () => transitionGrant(active, { type: "revoke", at: time }).status),
        c("reject-issue", "rejected", () =>
          rejected(() => transitionGrant(revoked, { type: "issue" }), /revoked/),
        ),
      ],
    } satisfies Record<GrantLifecycle["status"], Cases>,
  },
  {
    name: "consent",
    states: {
      reviewing: [
        c("reject-premature-grant", "rejected", () =>
          rejected(
            () => transitionConsent({ phase: "reviewing" }, { type: "granted", grant }),
            /reviewing/,
          ),
        ),
      ],
      approved: [
        c(
          "approve",
          "approved",
          () => transitionConsent({ phase: "reviewing" }, { type: "approved", approval }).phase,
        ),
      ],
      granted: [
        c("grant", "granted", () => transitionConsent(approved, { type: "granted", grant }).phase),
      ],
      redirected: [
        c(
          "redirect",
          "redirected",
          () =>
            transitionConsent(
              { phase: "granted", approval, grant },
              { type: "redirected", headers },
            ).phase,
        ),
      ],
      denied: [
        c(
          "deny",
          "denied",
          () => transitionConsent({ phase: "reviewing" }, { type: "denied", headers }).phase,
        ),
      ],
    } satisfies Record<Consent["phase"], Cases>,
  },
];
