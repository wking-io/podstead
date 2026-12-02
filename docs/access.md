# Individual sign-in and scoped access

Each installation runs in its owner's Cloudflare account. Cloudflare Access verifies identity; Podstead decides what that identity may do. Only the email configured as `ownerEmail` has installation-wide owner authority. Another valid Access login does not imply access to any podcast.

The Alchemy stack creates a sign-in application restricted to the configured identity providers. Set `createEmailIdentityProvider: true` for email PIN sign-in, or supply `identityProviderIds` for existing providers. The Worker verifies JWT signature, issuer, audience, expiry and human email claims. Service identities and spoofed email headers are rejected.

Standalone task views and `/authorize` use Access sign-in. Protocol paths (`/mcp`, `/api/v1/*`, `/api/transfers/*`, `/api/preview/*`, `/.well-known/*`, `/oauth/*`) bypass the Access redirect so clients can reach application authentication. This bypass does not bypass Podstead authorization.

## Collaborators

Through an owner-authenticated CLI profile or HTTP session, the owner calls `add_collaborator` with an email, selected show slugs, capabilities, optional expiry and idempotency key. `list_collaborators` and `revoke_collaborator` are also owner-only operations. Adding access does not send email. Share the installation's MCP URL with the person; they sign in using their own identity on each device.

Collaborators require `podcasts:read` and at least one selected show. They cannot create shows, manage permissions, or become installation owners. Publication, scheduling, withdrawal and distribution changes require explicit capabilities. Change access by revoking the previous membership and adding a new one.

An OAuth connection can request only that person's show scopes and capabilities. Its stored grant records the collaborator ID. Each request rechecks both grant and membership. Revoking or expiring a membership disables its browser access and delegated connections, including private preview and upload URLs. Re-adding the same email creates a new membership ID, so old connections stay revoked.

Already accepted releases and schedules retain their recorded authority. Cancel those explicitly when needed.

Remote OAuth connections remain scoped agent identities. They cannot administer memberships or grants; owner permission management uses the verified human session.

## Agent connections

Remote MCP with OAuth is the normal connection. PKCE and one-use consent bind approval to the client and redirect. Publication and scheduling start unchecked. Owner-created scoped bearer credentials remain available for automation and the optional local file adapter; they are separate from human membership and Cloudflare deployment credentials.

Local development accepts the configured owner identity only on loopback hosts with local media enabled and Access unset. Cross-origin writes are rejected. A bearer credential never becomes a local owner.
