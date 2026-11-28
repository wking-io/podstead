# Access and scoped authentication

Production Access applications are declared in the [Alchemy installation](install.md). Every person permitted by the owner Access policy is an installation owner. The Worker verifies JWT issuer, audience, signature, expiry and human identity; an Access service token alone is not a human owner session.

The studio, standalone task views and `/authorize` use owner Access. MCP, OAuth protocol discovery/token endpoints, and scoped API/transfer/preview paths must reach the Worker's own authentication. The separate protocol application has an explicit bypass on those paths; the Worker still requires OAuth, a scoped bearer grant, or a verified owner identity for privileged operations.

Create agent credentials with `create_grant` or use remote OAuth consent. Grant show scopes and capabilities explicitly. Default agent grants contain read/draft/upload/preview/prepare only. Publishing, scheduling, withdrawing, distribution changes and new show creation are opt-in. Agents cannot manage grants. Owner grants are not a replacement for protecting human sessions.

For existing installations, supply the existing owner and MCP Access application IDs during adoption. Preserve the owner's AUD. Review the account-specific plan; do not create overlapping Access apps or silently change unrelated policies. External legacy Worker secrets can remain during migration; the global legacy key remains draft-only.

Local development bypasses owner sign-in only for loopback hosts with local authentication configured. It requires matching Origin on owner writes, rejects cross-site requests, and never treats a bearer agent token as an owner. Production configuration disables `workers.dev` and preview URLs and requires distinct HTTPS control/media hosts.
