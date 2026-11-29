import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { Operation, decodeCommand } from "../../packages/contracts/src/index";
import type { Command, Output } from "../../packages/contracts/src/index";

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
        version: "0.2.0",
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

/** A pinned test font and fixed locale/time keep screenshots independent of user fonts. */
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
      body: `${[400, 500, 600].map((weight) => `@font-face { font-family: UiFixture; font-style: normal; font-weight: ${weight}; src: url('/__ui-font/${weight}'); }`).join("\n")} .r2cast-task { --font-sans: UiFixture; --font-mono: UiFixture; -webkit-font-smoothing: antialiased; }`,
    }),
  );
  await page.addStyleTag({ url: "/__ui-font.css" });
  await page.evaluate(() => document.fonts.ready);
}
