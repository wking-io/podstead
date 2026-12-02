# Podstead v0.1 implementation

The working source uses a clean Podstead API and fresh installation schema. The management Worker runs in each user's Cloudflare account. Owners and collaborators sign in individually; remote OAuth connections inherit selected show scopes and capabilities. The local CLI is optional for filesystem access and scripting.

## Implemented boundaries

| Area                          | Implementation                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------- |
| Contracts and policy          | `packages/contracts`, `packages/core`                                           |
| Worker and persistence        | `src`, `apps/worker/storage`                                                    |
| Individual collaboration      | `src/collaborators.ts`, `src/grants.ts`, `src/auth.ts`, `src/oauth.ts`          |
| Local tools and public client | `packages/cli`, `packages/sdk`                                                  |
| Focused task UI               | `apps/task-ui`, `packages/ui`; [deep dive](task-ui.md)                          |
| User-owned infrastructure     | `infra/stack.ts`, `packages/cli/src/install.ts`                                 |
| Public website                | `sites/landing` at `/`, `sites/docs` at `/docs/`, one `podstead-website` Worker |

The retired studio, earlier API adapters, shared installation credentials, stored-data reconciliation, custom provisioning scripts and experiment sites are removed. External feed imports remain supported.

## Verification and release status

Run the commands in `CONTRIBUTING.md` against the exact release commit. Earlier review reports are historical evidence, not certification of this schema or deployment. This cleanup does not publish npm packages or apply infrastructure changes. A fresh Cloudflare installation and real collaborator OAuth clients must be verified before release. [Release gates](launch-readiness.md).
