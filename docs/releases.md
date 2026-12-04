# Package releases

Package publication is held until the rest of the launch work is complete and the owner approves the release. Preparing artifacts is safe to run beforehand. Nothing publishes on a push, merge or tag.

## Prepare a candidate

The manual **Release** workflow in `.github/workflows/release.yml` takes an exact stable version and a `publish` switch that defaults to false. Run it from `main`. The current source version is `0.1.0`; preparation does not bump it or create a tag.

It validates the root, workspace and lockfile versions, pinned optional-workspace dependencies and versioned notes. It runs the complete Check and Website workflows on the selected commit, builds the package set, and packs the SDK, UI, CLI, and installer. The CLI must contain byte-identical SDK/UI tarballs for `--local` workspace initialization. The consumer rehearsal installs those exact retained packages outside the repository, without repacking them.

The preparation-only run also downloads the uploaded artifact by its immutable ID and verifies its contents in a fresh job. Successful preparation retains an artifact named `release-VERSION-COMMIT` for 90 days. It contains four tarballs, `manifest.json` with the source commit and SHA-256/SHA-512 digests, and the versioned release notes. Verification rejects changed bytes, missing/duplicate packages, changed notes and extra files. Keep a durable copy of approved artifacts beyond GitHub's retention window.

To rehearse packaging locally after `npm ci`, local setup, type generation and build:

```sh
npm run check:release
npm run test:release
npm run release -- validate 0.1.0
npm run release -- prepare 0.1.0 /tmp/podstead-release-candidate
PODSTEAD_RELEASE_DIRECTORY=/tmp/podstead-release-candidate npm run test:consumer
npm run release -- verify /tmp/podstead-release-candidate
```

The output directory must not already exist. An incomplete directory has no valid manifest and cannot be published. Local preparation can inspect a working tree; only the hosted workflow, which requires a clean tracked tree and records its exact commit, produces a release candidate for publication.

## Enable publication only at the end

Complete the [launch readiness gates](launch-readiness.md) first. Review the notes in `docs/releases/VERSION.md`, replace the pending evidence, and change `Status: draft` to `Status: approved` only after owner approval. Commit this final source and require passing candidate checks.

Before the first authorized publish, configure the GitHub `npm-release` environment with a required maintainer reviewer and a deployment branch rule allowing only `main`. An environment name in YAML does not configure protection rules. Configure each npm package's trusted publisher for GitHub owner `wking-io`, repository `podstead`, workflow `release.yml`, environment `npm-release`, and permission to use `npm publish`. The workflow uses OIDC and provenance; it does not require a stored npm write token.

Existing Podstead packages already trust this workflow. For a new package name, wait for first-release approval, then stage a separate bootstrap prerelease. npm creates a public placeholder and reserves the staged version number. Configure the trusted publisher on that package and leave the bootstrap record in place until the intended stable version is public and its integrity is verified. During the 0.1.0 release, rejecting the last staged version before the first public release removed the placeholder and required setting up trust again. Configure OIDC close to the first publish because an unvalidated trusted publisher expires after two days. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) · [npm staged publishing](https://docs.npmjs.com/staged-publishing/) · [GitHub environment protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

Only then set the repository variable `PODSTEAD_RELEASE_ENABLED=true`, run Release from `main` with the reviewed version and `publish=true`, and approve the `npm-release` environment job. The same run must pass all checks and consumer verification before approval. Publication validates the retained manifest and source again, checks all four registry versions before writing, publishes missing packages, and verifies registry integrity. Only after this succeeds does the workflow create the version tag and GitHub release with notes and package artifacts. Website and application deployment remain separate launch steps.

## Partial failures and future versions

npm does not publish four packages atomically. Retry **failed jobs** in the same workflow run so publication reuses the original retained artifacts. Versions already present with identical integrity are skipped; any different bytes stop the entire preflight. Do not rebuild and overwrite a partially published version. A network failure after submission may have succeeded; let the next preflight determine the registry state. Never unpublish as an automatic rollback.

If GitHub release creation fails after npm succeeds, rerun that job. If a release already exists, inspect its tag target, notes and asset digests before completing it manually; the workflow does not overwrite an existing release or move tags. A version tag pointing to another commit fails validation. Preserve successful npm publication even if the announcement needs recovery.

For the next release, update the root and workspace versions, their internal dependency pins, the optional workspace's three package pins and the lockfile together. Add `docs/releases/VERSION.md`. The automation accepts stable `major.minor.patch` versions and publishes to `latest`; prerelease channels require a separate reviewed extension. Deploy matching application/docs source, retain prior artifacts, and apply the documented storage/rollback constraints when upgrading. Disable the release variable again when publication should be held.

## Verification scope

The release regression suite covers source version drift, artifact identity/tampering, incomplete preparation, partial-publication preflight, default-deny authorization and interrupted registry responses. The workflow is checked with `actionlint`; an actual OIDC publish and production installation remain final live qualification steps. No registry upload is needed to test preparation.
