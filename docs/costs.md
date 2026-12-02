# Resource and cost model

Listeners read RSS, audio, chapters and optional HTML from the public R2 custom domain. Those requests do not invoke Podstead's admin Worker or Durable Objects. Control traffic uses the Worker, one Directory DO, one SQLite Podcast DO per show, and OAuth KV. Durable alarms run for publication, schedules and recovery; there is no polling cron or always-on application server.

Budget for R2 storage and operations, Workers/DO requests and storage, OAuth KV operations/storage, and your selected Cloudflare account/Access plans. Private originals are retained alongside promoted public media. A large library may therefore hold two copies of audio/artwork, plus revision metadata. Immutable public enclosures remain after withdrawal because podcast clients may have cached their URLs. Incomplete multipart uploads are aborted after a day; completed-media garbage collection is not implemented.

No paid subscription is selected automatically and no billing information is collected by the installer. Review the actual target account and [Cloudflare developer pricing](https://www.cloudflare.com/plans/developer-platform/) before applying infrastructure. This document intentionally does not freeze prices or imply that a particular workload is free.
