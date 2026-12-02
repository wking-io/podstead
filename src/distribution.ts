import { integrationError } from "./errors";
import { Effect, Schema } from "effect";
import { defaulted, fail, integer } from "@podstead/contracts";
import { readBytes } from "./http";
import { createHash } from "node:crypto";
import { publicKey, publicUrl, readiness } from "./model";
import type { Asset, Publication, Show } from "./model";
import type { PublishedEpisode as Episode } from "./render";

export const providerSchema = Schema.Literals(["apple", "spotify", "amazon", "podcast_index"]);

export type Provider = typeof providerSchema.Type;

export const distributionUpdateSchema = Schema.Struct({
  status: Schema.Literals(["not_submitted", "submitted", "listed", "needs_attention"]),
  listingUrl: defaulted(Schema.Trim.check(Schema.isMaxLength(2048)), ""),
  notes: defaulted(Schema.Trim.check(Schema.isMaxLength(2000)), ""),
});

export type DistributionRecord = typeof distributionUpdateSchema.Type & {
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
  if (!value) {
    return true;
  }

  try {
    const url = new URL(value);

    if (url.protocol !== "https:" || url.username || url.password || url.port) {
      return false;
    }

    return providerListing(provider, url);
  } catch {
    return false;
  }
}

function providerListing(provider: Provider, url: URL) {
  if (provider === "apple") {
    return url.hostname === "podcasts.apple.com" && /\/id\d+\/?$/.test(url.pathname);
  }

  if (provider === "spotify") {
    return url.hostname === "open.spotify.com" && /^\/show\/[a-zA-Z0-9]+\/?$/.test(url.pathname);
  }

  if (provider === "amazon") {
    return (
      /^music\.amazon\.(com|co\.uk|de|fr|it|es|co\.jp|ca|com\.au|com\.br|in|com\.mx)$/.test(
        url.hostname,
      ) && url.pathname.startsWith("/podcasts/")
    );
  }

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
  const optional = Schema.decodeUnknownSync(
    Schema.Struct({
      PODCAST_INDEX_KEY: Schema.optionalKey(Schema.String),
      PODCAST_INDEX_SECRET: Schema.optionalKey(Schema.String),
    }),
  )(env);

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
          ? "Submit this published feed directly from Podstead using your installation's API credentials."
          : "Automatic submission needs PODCAST_INDEX_KEY and PODCAST_INDEX_SECRET, with write permission approved by Podcast Index. See docs/distribution.md.",
        "An API receipt means the feed was accepted, not that indexing is finished. Check listing to confirm.",
        "Podcast Index submission does not submit your show to Apple, Spotify, or Amazon.",
      ],
      helpUrl: "https://podcastindex-org.github.io/docs-api/",
    },
  ];
}

export function checkDistribution(
  env: Env,
  show: Show,
  publication: Publication,
  latest: Episode | null,
) {
  return Effect.gen(function* () {
    const feedUrl = publicUrl(env.PUBLIC_BASE_URL, show.slug, "feed.xml");
    const coverKey = show.cover ? publicKey(show.cover.key) : null;
    const audioKey = latest?.audio ? publicKey(latest.audio.key) : null;

    const [feed, cover, audio] = yield* Effect.all(
      [
        Effect.tryPromise({
          try: () => env.PUBLIC.head(`shows/${show.slug}/feed.xml`),
          catch: integrationError,
        }),
        coverKey
          ? Effect.tryPromise({ try: () => env.PUBLIC.head(coverKey), catch: integrationError })
          : Effect.succeed(null),
        audioKey
          ? Effect.tryPromise({ try: () => env.PUBLIC.head(audioKey), catch: integrationError })
          : Effect.succeed(null),
      ],
      { concurrency: "unbounded" },
    );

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
        "Preflight checks cover Podstead settings and stored publication files. They do not verify external DNS/TLS, artwork dimensions, audio codecs, every older enclosure, or provider approval. Open the feed and preview your audio before submitting.",
    };
  });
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

  if (!metadata) {
    return false;
  }

  return (
    !!publication.lastPublishedAt &&
    publication.publishedRevision === publication.revision &&
    !publication.error &&
    metadata.feedUrl === feedUrl &&
    metadata.revision === String(publication.revision) &&
    (latest
      ? metadata.latestEpisodeId === latest.id &&
        Date.parse(latest.publishAt ?? "") <= Date.parse(publication.lastPublishedAt)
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

const positiveId = Schema.Union([
  integer(1),
  Schema.NumberFromString.check(
    Schema.isInt(),
    Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  ),
]);

const Accepted = Schema.Literals([true, "true"]);

const Submission = Schema.Struct({
  status: Accepted,
  feedId: Schema.optionalKey(positiveId),
  existed: Schema.optionalKey(Schema.Literals([true, false, "true", "false"])),
});

const Listing = Schema.Struct({
  status: Accepted,
  feed: Schema.optional(Schema.NullOr(Schema.Struct({ id: positiveId, url: Schema.String }))),
});

const indexRequest = Effect.fn(
  function* (env: Env, feedUrl: string, operation: "submit" | "check") {
    const credentials = podcastIndexCredentials(env);

    if (!credentials) {
      return yield* Effect.fail(
        fail("Validation", "Configure Podcast Index credentials before using this integration."),
      );
    }

    const time = String(Math.floor(Date.now() / 1000));

    const url = new URL(
      `https://api.podcastindex.org/api/1.0/${operation === "submit" ? "add/byfeedurl" : "podcasts/byfeedurl"}`,
    );

    url.searchParams.set("url", feedUrl);

    const controller = yield* Effect.acquireRelease(
      Effect.sync(() => new AbortController()),
      (controller) => Effect.sync(() => controller.abort()),
    );

    const response = yield* Effect.tryPromise({
      try: () =>
        fetch(url, {
          method: operation === "submit" ? "POST" : "GET",
          redirect: "error",
          signal: controller.signal,
          headers: {
            "User-Agent": "Podstead/0.1",
            "X-Auth-Key": credentials.key,
            "X-Auth-Date": time,
            Authorization: createHash("sha1")
              .update(credentials.key + credentials.secret + time)
              .digest("hex"),
          },
        }),
      catch: () =>
        fail(
          "Transport",
          "Podcast Index did not confirm the request. Check listing or retry with the same feed; a timeout does not prove submission failed.",
        ),
    });

    if (!response.ok) {
      if ([401, 403].includes(response.status)) {
        return yield* Effect.fail(
          fail(
            "Validation",
            "Podcast Index rejected the credentials. Check the key and its write permission before submitting.",
          ),
        );
      }

      return yield* Effect.fail(
        fail(
          "Transport",
          `Podcast Index returned HTTP ${response.status}. Check listing before retrying.`,
        ),
      );
    }

    return yield* readIndexResponse(response);
  },
  Effect.scoped,
  Effect.timeout(8000),
  Effect.catchTag("TimeoutError", () =>
    Effect.fail(
      fail(
        "Transport",
        "Podcast Index did not confirm the request. Check listing or retry with the same feed; a timeout does not prove submission failed.",
      ),
    ),
  ),
);

const readIndexResponse = Effect.fn(function* (response: Response) {
  const bytes = yield* readBytes(response.body, 256 * 1024).pipe(
    Effect.mapError((error) =>
      error instanceof RangeError
        ? fail("Transport", "Podcast Index returned an oversized response.")
        : error,
    ),
  );

  if (!bytes) {
    return yield* Effect.fail(fail("Transport", "Podcast Index returned an empty response."));
  }

  return yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json))(
    new TextDecoder().decode(bytes),
  ).pipe(
    Effect.mapError(() =>
      fail(
        "Transport",
        "Podcast Index returned an unreadable response. Check listing before retrying.",
      ),
    ),
  );
});

export const submitToPodcastIndex = Effect.fn(function* (env: Env, feedUrl: string) {
  const result = yield* Schema.decodeUnknownEffect(Submission)(
    yield* indexRequest(env, feedUrl, "submit"),
  ).pipe(
    Effect.mapError(() =>
      fail("Transport", "Podcast Index did not confirm acceptance. Check listing before retrying."),
    ),
  );

  return {
    status: "submitted" as const,
    listingUrl: result.feedId ? `https://podcastindex.org/podcast/${result.feedId}` : "",
  };
});

export const checkPodcastIndex = Effect.fn(function* (env: Env, feedUrl: string) {
  const result = yield* Schema.decodeUnknownEffect(Listing)(
    yield* indexRequest(env, feedUrl, "check"),
  ).pipe(
    Effect.mapError(() =>
      fail(
        "Transport",
        "Podcast Index did not confirm a listing. Your saved status has been kept.",
      ),
    ),
  );

  if (!result.feed) {
    return null;
  }

  if (result.feed.url !== feedUrl) {
    return yield* Effect.fail(
      fail(
        "Transport",
        "Podcast Index returned a different feed. Check the listing before changing your saved status.",
      ),
    );
  }

  return {
    status: "listed" as const,
    listingUrl: `https://podcastindex.org/podcast/${result.feed.id}`,
  };
});
