import { createHash } from "node:crypto";
import { z } from "zod";
import {
  publicKey,
  publicUrl,
  readiness,
  type Asset,
  type Episode,
  type Publication,
  type Show,
} from "./model";

export const providerSchema = z.enum(["apple", "spotify", "amazon", "podcast_index"]);

export type Provider = z.infer<typeof providerSchema>;

export const distributionUpdateSchema = z
  .object({
    status: z.enum(["not_submitted", "submitted", "listed", "needs_attention"]),
    listingUrl: z.string().trim().max(2048).default(""),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict();

export type DistributionRecord = z.infer<typeof distributionUpdateSchema> & {
  provider: Provider;
  revision: number;
  source: "owner" | "api";
  feedUrl: string;
  updatedAt: string | null;
  checkedAt: string | null;
  lastError: string | null;
  pendingUntil: number | null;
};

export function emptyDistribution(provider: Provider): DistributionRecord {
  return {
    provider,
    status: "not_submitted",
    listingUrl: "",
    notes: "",
    revision: 0,
    source: "owner",
    feedUrl: "",
    updatedAt: null,
    checkedAt: null,
    lastError: null,
    pendingUntil: null,
  };
}

export function validListingUrl(provider: Provider, value: string) {
  if (!value) return true;

  try {
    const url = new URL(value);

    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;

    return providerListing(provider, url);
  } catch {
    return false;
  }
}

function providerListing(provider: Provider, url: URL) {
  if (provider === "apple")
    return url.hostname === "podcasts.apple.com" && /\/id\d+\/?$/.test(url.pathname);

  if (provider === "spotify")
    return url.hostname === "open.spotify.com" && /^\/show\/[a-zA-Z0-9]+\/?$/.test(url.pathname);

  if (provider === "amazon")
    return (
      /^music\.amazon\.(com|co\.uk|de|fr|it|es|co\.jp|ca|com\.au|com\.br|in|com\.mx)$/.test(
        url.hostname,
      ) && url.pathname.startsWith("/podcasts/")
    );

  return url.hostname === "podcastindex.org" && /^\/podcast\/\d+\/?$/.test(url.pathname);
}

export function publicFeedAddress(value: string) {
  try {
    const url = new URL(value);

    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      url.hostname.includes(".") &&
      !/^\d+(?:\.\d+){3}$/.test(url.hostname) &&
      !url.hostname.includes(":") &&
      !/(^|\.)(localhost|local|internal|test|invalid)$/.test(url.hostname)
    );
  } catch {
    return false;
  }
}

export function podcastIndexCredentials(env: Env) {
  // These optional secrets are deliberately absent from a default installation.
  const optional = z
    .object({
      PODCAST_INDEX_KEY: z.string().optional(),
      PODCAST_INDEX_SECRET: z.string().optional(),
    })
    .parse(env);

  return optional.PODCAST_INDEX_KEY && optional.PODCAST_INDEX_SECRET
    ? { key: optional.PODCAST_INDEX_KEY, secret: optional.PODCAST_INDEX_SECRET }
    : null;
}

export function providers(feedUrl: string, automatic: boolean) {
  const apple = new URL("https://podcastsconnect.apple.com/my-podcasts/new-feed");
  apple.searchParams.set("submitfeed", feedUrl);

  return [
    {
      id: "apple" as const,
      name: "Apple Podcasts",
      mode: "guided",
      submitUrl: apple.href,
      instructions: [
        "Sign in to Apple Podcasts Connect. Your RSS feed is prefilled.",
        "Review the show, confirm content rights, choose availability, and submit for Apple's review.",
        "If your show is already listed, claim it instead of submitting it again.",
      ],
      helpUrl: "https://podcasters.apple.com/support/897-submit-a-show",
    },
    {
      id: "spotify" as const,
      name: "Spotify",
      mode: "guided",
      submitUrl: "https://creators.spotify.com/",
      instructions: [
        "Sign in to Spotify for Creators and add or find a show hosted somewhere else.",
        "Paste the RSS feed and enter the verification code sent to the owner email in the feed.",
        "Review the details and complete Spotify's flow. Save your show's listening link below.",
      ],
      helpUrl:
        "https://support.spotify.com/us/creators/article/claiming-your-podcast-on-spotify-for-creators/",
    },
    {
      id: "amazon" as const,
      name: "Amazon Music",
      mode: "guided",
      submitUrl: "https://podcasters.amazon.com/submit-rss",
      instructions: [
        "Sign in to Amazon Music for Podcasters and add or claim your podcast.",
        "Paste the RSS feed, review the content license, and complete Amazon's ownership verification.",
        "Save the Amazon Music listening link when your show becomes available.",
      ],
      helpUrl: "https://artists.amazonmusic.com/faqs",
    },
    {
      id: "podcast_index" as const,
      name: "Podcast Index",
      mode: automatic ? "automatic" : "setup_required",
      submitUrl: "https://podcastindex.org/add",
      instructions: [
        automatic
          ? "Submit this published feed directly from R2cast using your installation's API credentials."
          : "Automatic submission needs PODCAST_INDEX_KEY and PODCAST_INDEX_SECRET, with write permission approved by Podcast Index. See docs/distribution.md.",
        "An API receipt means the feed was accepted, not that indexing is finished. Check listing to confirm.",
        "Podcast Index submission does not submit your show to Apple, Spotify, or Amazon.",
      ],
      helpUrl: "https://podcastindex-org.github.io/docs-api/",
    },
  ];
}

export async function checkDistribution(
  env: Env,
  show: Show,
  publication: Publication,
  latest: Episode | null,
) {
  const feedUrl = publicUrl(env.PUBLIC_BASE_URL, show.slug, "feed.xml");

  const [feed, cover, audio] = await Promise.all([
    env.PUBLIC.head(`shows/${show.slug}/feed.xml`),
    show.cover ? env.PUBLIC.head(publicKey(show.cover.key)) : null,
    latest?.audio ? env.PUBLIC.head(publicKey(latest.audio.key)) : null,
  ]);

  const checks = [
    ...metadataChecks(show, feedUrl, latest),
    ...publicationChecks(publication, feed, feedUrl, latest),
    publishedAssetCheck("cover", show.cover, cover),
    publishedAssetCheck("audio", latest?.audio ?? null, audio),
  ];

  return {
    feedUrl,
    ready: checks.every((c) => c.passed),
    checks,
    checkedAt: new Date().toISOString(),
    scope:
      "Preflight checks cover R2cast settings and stored publication files. They do not verify external DNS/TLS, artwork dimensions, audio codecs, every older enclosure, or provider approval. Open the feed and preview your audio before submitting.",
  };
}

function metadataChecks(show: Show, feedUrl: string, latest: Episode | null) {
  const missing = readiness(show);

  return [
    {
      id: "metadata",
      label: "Show details",
      passed: missing.length === 0,
      detail: missing.length
        ? missing.join(". ") + "."
        : "Title, description, author, owner email and artwork are set.",
    },
    {
      id: "address",
      label: "Public HTTPS feed address",
      passed: publicFeedAddress(feedUrl),
      detail: publicFeedAddress(feedUrl)
        ? "A public HTTPS hostname is configured. Open the feed to confirm the domain works."
        : "Deploy with a public HTTPS media domain. Directories cannot fetch localhost feeds.",
    },
    {
      id: "episode",
      label: "Published episode",
      passed: !!latest?.audio,
      detail: latest
        ? `Latest release: ${latest.title}`
        : "Publish at least one episode or trailer. Private drafts and future releases do not qualify.",
    },
  ];
}

function currentFeed(
  publication: Publication,
  feed: R2Object | null,
  feedUrl: string,
  latest: Episode | null,
) {
  const metadata = feed?.customMetadata;

  if (!metadata) return false;

  return (
    !!publication.lastPublishedAt &&
    publication.publishedRevision === publication.revision &&
    !publication.error &&
    metadata.feedUrl === feedUrl &&
    metadata.revision === String(publication.revision) &&
    (latest
      ? metadata.latestEpisodeId === latest.id &&
        Date.parse(latest.publishAt!) <= Date.parse(publication.lastPublishedAt!)
      : !metadata.latestEpisodeId)
  );
}

function publicationChecks(
  publication: Publication,
  feed: R2Object | null,
  feedUrl: string,
  latest: Episode | null,
) {
  const current = currentFeed(publication, feed, feedUrl, latest);

  return [
    {
      id: "feed",
      label: "Generated RSS feed",
      passed:
        !!feed?.size && feed.httpMetadata?.contentType?.startsWith("application/rss+xml") === true,
      detail: feed
        ? "The generated RSS object exists in public storage."
        : "Publish a release or rebuild the feed, then refresh these checks.",
    },
    {
      id: "current",
      label: "Publication up to date",
      passed: current,
      detail:
        publication.error ??
        (current
          ? "The current feed address and latest saved changes have been rendered."
          : "Rebuild the feed, wait a moment, and refresh these checks. Publication may be pending or the feed address may have changed."),
    },
  ];
}

function publishedAssetCheck(
  kind: "cover" | "audio",
  asset: Asset | null,
  object: R2Object | null,
) {
  const descriptions = {
    cover: {
      label: "Published artwork",
      present: "Artwork is present in public storage. Use a square 1400–3000 px JPG or PNG.",
      missing: "Add artwork in show setup, then publish the updated show.",
    },
    audio: {
      label: "Latest published audio",
      present: "The latest release's audio is present with matching size and type.",
      missing: "The latest release's audio has not reached public storage.",
    },
  };

  const description = descriptions[kind];

  return {
    id: kind,
    label: description.label,
    passed:
      !!asset && object?.size === asset.bytes && object?.httpMetadata?.contentType === asset.type,
    detail: object ? description.present : description.missing,
  };
}

const truth = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((v) => v === true || v === "true");

const positiveId = z
  .union([z.number(), z.string().regex(/^\d+$/)])
  .transform(Number)
  .pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER));

async function indexRequest(env: Env, feedUrl: string, operation: "submit" | "check") {
  const credentials = podcastIndexCredentials(env);

  if (!credentials)
    throw new Error("400:Configure Podcast Index credentials before using this integration.");
  const time = String(Math.floor(Date.now() / 1000));

  const url = new URL(
    `https://api.podcastindex.org/api/1.0/${operation === "submit" ? "add/byfeedurl" : "podcasts/byfeedurl"}`,
  );

  url.searchParams.set("url", feedUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    let response: Response;

    try {
      response = await fetch(url, {
        method: operation === "submit" ? "POST" : "GET",
        redirect: "error",
        signal: controller.signal,
        headers: {
          "User-Agent": "R2cast/0.1",
          "X-Auth-Key": credentials.key,
          "X-Auth-Date": time,
          Authorization: createHash("sha1")
            .update(credentials.key + credentials.secret + time)
            .digest("hex"),
        },
      });
    } catch {
      throw new Error(
        "502:Podcast Index did not confirm the request. Check listing or retry with the same feed; a timeout does not prove submission failed.",
      );
    }

    if (!response.ok) {
      await response.body?.cancel();

      if ([401, 403].includes(response.status))
        throw new Error(
          "400:Podcast Index rejected the credentials. Check the key and its write permission before submitting.",
        );
      throw new Error(
        `502:Podcast Index returned HTTP ${response.status}. Check listing before retrying.`,
      );
    }

    return await readIndexResponse(response);
  } finally {
    clearTimeout(timeout);
  }
}

async function readIndexResponse(response: Response) {
  // Bound external responses and never surface provider-controlled errors or secrets.
  const reader = response.body?.getReader();

  if (!reader) throw new Error("502:Podcast Index returned an empty response.");
  let size = 0;
  const chunks: Uint8Array[] = [];

  while (true) {
    const { done, value } = await reader.read();

    if (done) break;
    size += value.length;

    if (size > 256 * 1024) {
      await reader.cancel();
      throw new Error("502:Podcast Index returned an oversized response.");
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(size);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  try {
    return z.json().parse(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    throw new Error(
      "502:Podcast Index returned an unreadable response. Check listing before retrying.",
    );
  }
}

export async function submitToPodcastIndex(env: Env, feedUrl: string) {
  const result = z
    .object({ status: truth, feedId: positiveId.optional(), existed: truth.optional() })
    .safeParse(await indexRequest(env, feedUrl, "submit"));

  if (!result.success || !result.data.status)
    throw new Error("502:Podcast Index did not confirm acceptance. Check listing before retrying.");

  return {
    status: "submitted" as const,
    listingUrl: result.data.feedId ? `https://podcastindex.org/podcast/${result.data.feedId}` : "",
  };
}

export async function checkPodcastIndex(env: Env, feedUrl: string) {
  const result = z
    .object({ status: truth, feed: z.object({ id: positiveId, url: z.string() }).nullish() })
    .safeParse(await indexRequest(env, feedUrl, "check"));

  if (!result.success || !result.data.status)
    throw new Error(
      "502:Podcast Index did not confirm a listing. Your saved status has been kept.",
    );

  if (!result.data.feed) return null;

  if (result.data.feed.url !== feedUrl)
    throw new Error(
      "502:Podcast Index returned a different feed. Check the listing before changing your saved status.",
    );

  return {
    status: "listed" as const,
    listingUrl: `https://podcastindex.org/podcast/${result.data.feed.id}`,
  };
}
