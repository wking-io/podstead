# Cloudflare end-to-end test results

Completed on 26 November 2026 at 22:38 UTC in the owner's Cloudflare account. The isolated test podcast has two published episodes. No podcast directory registration or submission was performed, and the original Transistor podcast/feed was not changed.

The on-demand UI correction was verified at 23:11 UTC: the default local build, live deployment and distributable package exclude the permanent dashboard. The root returns service discovery; `/index.html`, `/app.js` and `/style.css` return 404. All six explicitly requested task views and the live inline MCP bridge still pass. Owner sign-in remains for authorization.

The seventh on-demand view, **Distribution**, was added and deployed afterward. It exposes feed copying, readiness, platform instructions and listing progress through the same Kumo components in standalone and inline delivery. The live view passed 390 px and 320 px layouts, clipboard, and saving/reloading a temporary note; the original note was restored. All four platform records remain `not_submitted`.

A subsequent design pass added shared Kumo composition rules and rebuilt the distribution layout. Visual review covered 320 px, 390 px and 1280 px, light/dark themes, expanded forms, conflict feedback, long titles and a sibling show-setup view. Browser checks cover rendered type hierarchy, mobile link targets, keyboard disclosure, draft preservation and inline host theme updates. The guide is discoverable by agents through `list_views.design`. Local browser tests also verify read-only permissions and conflicting edits. No directory registration or submission was performed.

The GitHub feedback update was deployed on 28 November 2026 UTC. The Worker uses `wking-io/podstead` in review mode; its old receiver bindings and Access bypass are removed. A public request to the retired receiver is blocked by Access. Local tests verify the Worker returns 404 for that route and exercise draft preparation, consent and privacy boundaries. No live GitHub feedback issue was submitted; the saved owner session had expired, so authenticated live draft preparation was not repeated.

- [Test RSS feed](https://r2cast-media-test.wking.dev/shows/no-one-asked-us-test/feed.xml)
- [Public podcast page](https://r2cast-media-test.wking.dev/shows/no-one-asked-us-test/index.html)
- [Remote MCP endpoint](https://r2cast-test.wking.dev/mcp)
- [Original source RSS](https://feeds.transistor.fm/no-one-asked-us)

The stack and Worker are `r2cast-e2e`, stage `e2e`. Its buckets are `r2cast-e2e-public` and `r2cast-e2e-private`. The initial reviewed plan created six resources without replacing or deleting existing infrastructure. The final plan reports no changes. Owner login uses `contact@wking.dev` through Cloudflare Access.

## Live checks passed

| Area            | Observed result                                                                                                                                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Installation    | DNS/TLS activated; MCP discovery returns the correct resource; unauthenticated API calls are denied; owner consent and standalone task views require sign-in.                                                                                                                              |
| Real uploads    | Artwork plus 34,790,323-byte and 7,455,953-byte MP3 files uploaded through the CLI. Completed-upload replay and interrupted multipart recovery passed.                                                                                                                                     |
| Private content | Drafts, later edits and private previews work without changing public RSS. Preview HEAD/ranges work; revocation denies further preview access.                                                                                                                                             |
| Publication     | Explicit owner and scoped-agent releases completed. RSS parses correctly; artwork and both public MP3 hashes match the original files. Public HEAD, byte ranges, chapters and podcast page passed.                                                                                         |
| Revisions       | Immutable reads, stale-write conflicts, idempotent publication receipts and private corrections passed.                                                                                                                                                                                    |
| Scheduling      | A pinned episode was scheduled for 22:31:03.422 UTC and completed at 22:31:04.449 UTC. Its credential had been revoked at 22:30:16.029 UTC; a later private edit did not replace the approved revision. An unrelated scheduled release was cancelled.                                      |
| Media lifecycle | Invalid audio was rejected. Aborted uploads cannot resume. Replacing audio clears markers; out-of-range markers are rejected. Withdrawal removes an episode from RSS while retaining its media URL.                                                                                        |
| Authorization   | Default credentials cannot publish. Explicit publishing grants work. Creation-only credentials create private shows without publication authority. Revocation stops new commands.                                                                                                          |
| OAuth and MCP   | Dynamic client registration, PKCE consent, publishing unchecked by default, token exchange, refresh and revocation passed. Remote MCP tools/resources and CLI stdio passed, including typed conflicts.                                                                                     |
| Browser         | All seven task views loaded. A browser save stayed private; native audio metadata loaded. A 320 px layout has no horizontal overflow. Task views passed with no browser errors or API failures. The earlier compatibility-studio check preceded removal of that dashboard from deployment. |
| Inline views    | Episode review and distribution ran through the deployed HTML resource and real MCP Apps AppBridge with live remote tools and results returned to the agent. Distribution platform links were handled by the host bridge without navigating to a provider.                                 |
| Distribution    | Readiness checks pass. Apple, Spotify, Amazon and Podcast Index remain `not_submitted`; no submission operation was called.                                                                                                                                                                |
| Export          | Consistent paginated metadata export passed, including revision and release history.                                                                                                                                                                                                       |

## Fixes found through live testing

1. Owner protocol routes needed to verify signed browser cookies and CLI `CF-Access-Token` headers as well as edge assertions. Invalid tokens and cross-origin requests remain denied.
2. Production R2 returned a 343-character multipart upload ID, exceeding the old 200-character contract. Upload and recovery contracts now accept bounded opaque IDs up to 4096 characters.
3. R2's multipart completion response omitted custom metadata even though the stored object contained the correct byte count and media type. Completion now reads the persisted object before validation. A regression test reproduced the erroneous deletion before the fix and passes afterward.
4. Deployment health checks now retry domain activation and clearly report retained infrastructure when DNS is not ready. The local router's initial negative DNS cache was handled without changing system DNS or disabling TLS verification.
5. Timestamp labels now fit side by side on phone screens.

Temporary upload diagnostics and their log session were removed. Build, types, formatting and the final Worker/browser regression suites pass. The latest feedback update passes 131 local tests across Worker integration, installer/helpers, SDK/filesystem, storage, browser and visual suites.

## Final state and limits

The feed contains “Someone help us... [test correction]” and “Video Walkthroughs Don’t Belong in Products.” Private working edits and test drafts remain available for inspection. The additional permission-test show is private. Five release jobs completed, one was cancelled, and none remain pending. All six temporary agent grants are revoked; the owner's normal Access session is retained.

Account configuration, credentials, source media, screenshots and detailed test records are in the ignored private `.r2cast/e2e` directory. They are not part of the distributable packages.

The inline view was tested in an automated host using the actual MCP Apps SDK and live server, rather than in a commercial ChatGPT/Claude host. This run did not perform load testing, existing-installation storage adoption, directory registration or npm publication. Media is preserved without transcoding; duration validation is not a full audio-decoder service.
