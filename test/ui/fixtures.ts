import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { Operation, decodeCommand } from "../../packages/contracts/src/index";
import type { Command, Output, Release } from "../../packages/contracts/src/index";
import { browserOrigin } from "../browser-server";

type FixtureControl = {
  calls: Array<Command>;
  failLoad: boolean;
  failure: null | "Conflict" | "Transport" | "Forbidden";
  holdSave: boolean;
  releaseSave: () => void;
  releaseLoad: () => void;
};

const failures = {
  Conflict: { message: "A newer revision exists.", status: 409 },
  Forbidden: {
    message: "Your permission has expired. Ask the owner to restore access.",
    status: 403,
  },
  Transport: { message: "The connection was interrupted. Retry your save.", status: 503 },
};

const time = "2026-11-26T12:00:00.000Z";

const feedUrl = "https://media.example.com/shows/no-one-asked-us/feed.xml";

export function distributionFixture(): Output<"get_distribution"> {
  return {
    title: "No One Asked Us",
    feedUrl,
    ownerEmail: "podcast@example.com",
    ready: true,
    checkedAt: time,
    scope:
      "Checks cover the public feed and published media. Each directory reviews your show separately.",
    checks: [
      { id: "feed", label: "Public feed", passed: true, detail: "Your HTTPS feed is available." },
      {
        id: "art",
        label: "Podcast artwork",
        passed: true,
        detail: "Square artwork meets directory requirements.",
      },
      {
        id: "episodes",
        label: "Published episodes",
        passed: true,
        detail: "Two episodes are available.",
      },
    ],
    providers: (
      [
        ["apple", "Apple Podcasts", "https://podcastsconnect.apple.com/"],
        ["spotify", "Spotify", "https://creators.spotify.com/"],
        ["amazon", "Amazon Music", "https://podcasters.amazon.com/"],
        ["podcast_index", "Podcast Index", "https://podcastindex.org/add"],
      ] as const
    ).map(([id, name, submitUrl]) => ({
      id,
      name,
      mode: "guided",
      submitUrl,
      helpUrl: "https://example.com/help",
      instructions: [
        "Open your platform account and add the public RSS feed.",
        "Complete verification using the email in your feed.",
        "Save the listening link here when your show is listed.",
      ],
      record: {
        provider: id,
        revision: 0,
        status: "not_submitted",
        source: "owner",
        listingUrl: "",
        notes: "",
        feedUrl: "",
        updatedAt: null,
        checkedAt: null,
        lastError: null,
        pendingUntil: null,
      },
    })),
  };
}

export type FixtureOptions = {
  mode?: "ready" | "blocked" | "empty" | "read-only" | "unavailable" | "loading";
  long?: boolean;
};

export async function mountDistribution(page: Page, options: FixtureOptions = {}) {
  let report = distributionFixture();

  if (options.mode === "blocked") {
    report = {
      ...report,
      ready: false,
      checks: [
        {
          id: "feed",
          label: "Public feed",
          passed: false,
          detail: "Publish a show revision before sharing your feed.",
        },
      ],
    };
  }

  if (options.mode === "empty") {
    report = { ...report, providers: [] };
  }

  if (options.long) {
    report = {
      ...report,
      title:
        "No One Asked Us — conversations about making independent podcasts, creative work and everything we are still learning together",
      feedUrl: `https://media.example.com/${"long-feed-address-".repeat(12)}/feed.xml`,
      ownerEmail: "a-long-verification-address@independent-podcast.example.com",
    };
  }

  const control: FixtureControl = {
    calls: [],
    failLoad: options.mode === "unavailable",
    failure: null,
    holdSave: false,
    releaseSave: () => {},
    releaseLoad: () => {},
  };

  const loadGate = new Promise<void>((resolve) => {
    control.releaseLoad = resolve;
  });

  await page.route("**/api/v1/*", async (route) => {
    const command = decodeCommand(
      Schema.decodeUnknownSync(Operation)(route.request().url().split("/").at(-1)),
      Schema.decodeUnknownSync(Schema.Json)(route.request().postDataJSON()),
    );

    const { operation: name, input } = command;
    control.calls.push(command);
    const ok = <T>(value: T) => route.fulfill({ json: { value } });

    const error = (code: string, message: string, status: number) =>
      route.fulfill({
        status,
        json: { error: { code, message, retryable: code === "Transport" } },
      });

    if (name === "capabilities") {
      return ok({
        version: "0.1.0",
        actor: { id: "fixture", kind: "owner" },
        operations: [
          {
            name: "save_distribution",
            description: "Save progress",
            available: options.mode !== "read-only",
            capability: "distribution:write",
            mutates: true,
          },
        ],
        features: {},
        scheduleRevocationPolicy: "Explicit cancellation",
      });
    }

    if (name === "get_distribution") {
      if (options.mode === "loading") {
        await loadGate;
      }

      if (control.failLoad) {
        return error("Transport", "The service is unavailable. Try again.", 503);
      }

      return ok(report);
    }

    if (name === "save_distribution") {
      if (control.holdSave) {
        await new Promise<void>((resolve) => {
          control.releaseSave = resolve;
        });
      }

      if (control.failure) {
        return error(
          control.failure,
          failures[control.failure].message,
          failures[control.failure].status,
        );
      }

      const destination = report.providers.find((p) => p.id === input.provider);

      if (!destination) {
        throw new Error("Fixture platform is missing.");
      }

      const record = {
        ...destination.record,
        ...input.record,
        revision: destination.record.revision + 1,
        updatedAt: time,
        feedUrl,
      };

      report = {
        ...report,
        providers: report.providers.map((p) => (p.id === input.provider ? { ...p, record } : p)),
      };

      return ok(record);
    }

    throw new Error(`Fixture received unexpected operation ${name}`);
  });
  await page.goto("/task/index.html?view=distribution&slug=fixture");

  return control;
}

export async function stableFont(page: Page) {
  await page.route("**/__ui-font/*", async (route) =>
    route.fulfill({
      contentType: "font/woff2",
      body: await readFile(
        `node_modules/@fontsource/inter/files/inter-latin-${route.request().url().split("/").at(-1)}-normal.woff2`,
      ),
    }),
  );
  await page.route("**/__ui-font.css", (route) =>
    route.fulfill({
      contentType: "text/css",
      body: `${[400, 500, 600].map((weight) => `@font-face { font-family: UiFixture; font-style: normal; font-weight: ${weight}; src: url('/__ui-font/${weight}'); }`).join("\n")} .podstead-task { --font-sans: UiFixture; --font-mono: UiFixture; -webkit-font-smoothing: antialiased; }`,
    }),
  );
  await page.addStyleTag({ url: "/__ui-font.css" });
  await page.evaluate(() => document.fonts.ready);
}

const contentShow = {
  slug: "fixture",
  revision: 2,
  title: "No One Asked Us",
  description: "Conversations about independent audio.",
  author: "Host Name",
  email: "podcast@example.com",
  language: "en",
  categories: [{ category: "Technology" }],
  copyrightNotice: { mode: "automatic", holder: "" },
  explicit: false,
  type: "episodic",
  cover: null,
  feedLimit: 200,
  publicPages: true,
  locked: true,
  website: null,
};

const preparedRelease: Release = {
  id: "rel-2026-12-episode-14",
  slug: "fixture",
  showRevision: null,
  episodeId: "ep-14",
  episodeRevision: 3,
  expectedShow: 2,
  expectedEpisode: null,
  withdraw: false,
  status: "prepared",
  actor: "owner",
  authority: ["releases:schedule"],
  acceptedAt: null,
  at: null,
  createdAt: time,
  attempts: 0,
  error: null,
  snapshot: null,
  completedAt: null,
};

function contentCapabilities(names: ReadonlyArray<readonly [string, string]>) {
  return {
    version: "0.1.0",
    actor: { id: "fixture", kind: "owner" },
    operations: names.map(([name, capability]) => ({
      name,
      description: "",
      available: true,
      capability,
      mutates: true,
    })),
    features: {},
    scheduleRevocationPolicy: "Explicit cancellation",
  };
}

export type ContentFixtureControl = {
  fail: boolean;
  hold: boolean;
  release: () => void;
};

function contentControl(): ContentFixtureControl {
  return { fail: false, hold: false, release: () => {} };
}

async function holdIfRequested(control: ContentFixtureControl) {
  if (control.hold) {
    await new Promise<void>((resolve) => {
      control.release = resolve;
    });
  }
}

type ReleaseFixtureStatus = Exclude<Release["status"], "completed" | "conflicted">;

const acceptedAt = { acceptedAt: time, authority: ["releases:publish"] };

const releaseFixtures: Record<ReleaseFixtureStatus, Release> = {
  prepared: preparedRelease,
  queued: { ...preparedRelease, ...acceptedAt, status: "queued" },
  scheduled: {
    ...preparedRelease,
    ...acceptedAt,
    status: "scheduled",
    at: "2026-12-04T15:00:00.000Z",
  },
  publishing: { ...preparedRelease, ...acceptedAt, status: "publishing", attempts: 1 },
  cancelled: { ...preparedRelease, ...acceptedAt, status: "cancelled" },
};

export async function mountRelease(
  page: Page,
  view: "release-schedule" | "release-publish" = "release-schedule",
  status: ReleaseFixtureStatus = "prepared",
  cancelledAs: ReleaseFixtureStatus = "cancelled",
) {
  const control = contentControl();
  await page.clock.setFixedTime(new Date(time));

  await page.route("**/api/v1/*", async (route) => {
    const name = route.request().url().split("/").at(-1);
    const ok = <T>(value: T) => route.fulfill({ json: { value } });

    if (name === "capabilities") {
      return ok(
        contentCapabilities([
          ["schedule_release", "releases:schedule"],
          ["publish_release", "releases:publish"],
          ["cancel_release", "releases:cancel"],
        ]),
      );
    }

    if (name === "get_podcast") {
      return ok({
        show: contentShow,
        releasedShow: contentShow,
        manifest: { generation: 1, show: 2, episodes: {} },
        episodes: [],
        releases: [],
        next: null,
        feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
      });
    }

    if (name === "get_release") {
      return ok({
        ...releaseFixtures[status],
        feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
      });
    }

    if (name === "cancel_release") {
      return ok(releaseFixtures[cancelledAs]);
    }

    if (name === "validate") {
      return ok({ valid: true, checks: [] });
    }

    if (name === "schedule_release") {
      await holdIfRequested(control);

      if (control.fail) {
        return route.fulfill({
          status: 503,
          json: {
            error: {
              code: "Transport",
              message: "The connection was interrupted. Try again.",
              retryable: true,
            },
          },
        });
      }

      const { at } = Schema.decodeUnknownSync(Schema.Struct({ at: Schema.String }))(
        route.request().postDataJSON(),
      );

      return ok({ ...preparedRelease, status: "scheduled", at });
    }

    if (name === "publish_release") {
      return ok({ ...preparedRelease, status: "queued", acceptedAt: time });
    }

    throw new Error(`Fixture received unexpected operation ${name}`);
  });
  await page.goto(`/task/index.html?view=${view}&slug=fixture&releaseId=${preparedRelease.id}`);

  return control;
}

export async function mountUpload(page: Page) {
  const control = contentControl();
  const transfers = `${browserOrigin()}/api/transfers/fixture`;

  await page.route("**/api/v1/*", async (route) => {
    const name = route.request().url().split("/").at(-1);
    const ok = <T>(value: T) => route.fulfill({ json: { value } });

    if (name === "capabilities") {
      return ok(
        contentCapabilities([
          ["save_episode", "drafts:write"],
          ["prepare_upload", "assets:upload"],
          ["preview_asset", "assets:preview"],
        ]),
      );
    }

    if (name === "get_podcast") {
      return ok({
        show: contentShow,
        releasedShow: null,
        manifest: { generation: 0, show: null, episodes: {} },
        episodes: [],
        releases: [],
        next: null,
        feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
      });
    }

    if (name === "validate") {
      return ok({ valid: true, checks: [] });
    }

    if (name === "preview_asset") {
      return ok({ url: "/__fixture-audio.mp3", expiresAt: "2026-11-26T13:00:00.000Z" });
    }

    if (name === "prepare_upload") {
      return ok({
        key: "audio/episode-14.mp3",
        uploadId: "upload-1",
        type: "audio/mpeg",
        bytes: 16,
        partBytes: 8,
        state: "uploading",
        parts: [],
        partUrl: `${transfers}/part?id=u1`,
        completeUrl: `${transfers}/complete?id=u1`,
        abortUrl: `${transfers}?id=u1`,
      });
    }

    throw new Error(`Fixture received unexpected operation ${name}`);
  });

  await page.route(`${transfers}/part?*`, async (route) => {
    if (new URL(route.request().url()).searchParams.get("part") === "2") {
      await holdIfRequested(control);

      if (control.fail) {
        return route.fulfill({
          status: 409,
          json: {
            error: {
              code: "Conflict",
              message: "The upload session expired. Select the file again.",
              retryable: false,
            },
          },
        });
      }
    }

    return route.fulfill({
      json: {
        partNumber: Number(new URL(route.request().url()).searchParams.get("part")),
        etag: "etag",
      },
    });
  });

  await page.route(`${transfers}/complete?*`, (route) =>
    route.fulfill({ json: { key: "audio/episode-14.mp3", bytes: 16, type: "audio/mpeg" } }),
  );

  await page.goto("/task/index.html?view=episode-create&slug=fixture");

  return control;
}

export const fixtureAudio = {
  name: "episode-14.mp3",
  mimeType: "audio/mpeg",
  buffer: Buffer.from("0123456789abcdef"),
};
