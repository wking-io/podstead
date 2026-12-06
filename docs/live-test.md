# Live installer test

`scripts/live-test.sh` checks the installer against a real Cloudflare account with a throwaway `podstead-test` stack (stage `test`). Deployment state stays in `.podstead-live-test/` in the checkout, and the Cloudflare sign-in goes to a separate Alchemy profile, `podstead-live-test`, so your normal profile and any production install are untouched.

You need Node.js 24.22+ (or 26.12+), a domain in the account, and its Zero Trust team domain. `studio-test.<domain>` and `podcasts-test.<domain>` must be unused.

```sh
git fetch origin claude/project-thread-3qm6s3
git checkout claude/project-thread-3qm6s3
DOMAIN=example.com scripts/live-test.sh run
DOMAIN=example.com scripts/live-test.sh cleanup
```

`run` builds the checkout, then runs `podstead-install login` and expects one link; it skips the login when the test profile is already signed in (set `FORCE_LOGIN=1` to test it again). It writes the test installation file and plans, then asks before deploying. After the deploy it checks "Ready to connect", public DNS, the local resolver, and that the media host has finished activating (its bare root answers 404). Last, it signs you in as the owner the way the CLI does: `cloudflared access login` opens Cloudflare Access in your browser, and the resulting token must be accepted by the capabilities API. Install `cloudflared` first (`brew install cloudflared`), and use a private window if you want to see the sign-in screen, since an existing Access session skips it. There is no web page to look at; the studio's root only returns a short JSON service description. Each step prints PASS, FAIL or SKIP. The summary is appended to `.podstead-live-test/report.txt`.

To test the documented API token instead of the login, create a token with the permissions in [Install Podstead](https://podstead.wking.dev/docs/start/install/#without-a-browser-an-api-token), then repeat both commands with `AUTH=token`. The script asks for the account ID and token, or reads `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. In this mode the deploy covers create permissions and cleanup covers delete.

Set `ACCOUNT_ID` if your login can see several accounts, `TEAM_DOMAIN` and `OWNER_EMAIL` to skip the prompts, or `SKIP_BUILD=1` on a second run.

`cleanup` deploys once with `PODSTEAD_TEARDOWN_STAGE=test`, which lifts the stack's deletion protection for that stage only (never for `production`), then runs `alchemy destroy`. If it fails, delete anything named `podstead-test` in the dashboard.
