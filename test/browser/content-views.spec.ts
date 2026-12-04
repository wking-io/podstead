import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { renderConsentPage } from "../../src/consent-page";
import { renderPage } from "../../src/render";
import type { PublishedEpisode } from "../../src/render";
import type { Show } from "../../packages/contracts/src/index";
import { fixtureAudio, mountRelease, mountUpload } from "../ui/fixtures";
import { browserOrigin, uniqueSlug } from "../browser-server";

const origin = browserOrigin();

const baseShow: Show = {
  slug: "demo-show",
  revision: 2,
  title: "Demo Show",
  description: "Weekly conversations about independent audio.",
  author: "Host Name",
  email: "host@example.com",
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

const baseEpisode: PublishedEpisode = {
  id: "ep-1",
  guid: "guid-ep-1",
  revision: 2,
  createdAt: "2026-11-20T12:00:00.000Z",
  publishAt: "2026-11-25T15:00:00.000Z",
  title: "Working episode title",
  description: "Updated show notes for the episode.",
  audio: { key: "audio/ep-1.mp3", bytes: 2_621_440, type: "audio/mpeg" },
  duration: 125,
  durationProvenance: "supplied",
  explicit: false,
  type: "full",
  season: null,
  number: 1,
  markers: [
    { id: "m-1", offset: 0, title: "Intro", url: null },
    { id: "m-2", offset: 65, title: "Main topic", url: null },
  ],
  contentLinks: [
    { href: "https://www.youtube.com/watch?v=T_QNF44ui34", label: "Watch on YouTube" },
  ],
  transcripts: [
    {
      file: {
        key: "uploads/demo-show/transcript.srt",
        bytes: 19_747,
        type: "application/x-subrip",
      },
      language: null,
      captions: true,
    },
  ],
};

const releasedEpisode: PublishedEpisode = {
  ...baseEpisode,
  revision: 1,
  title: "Original published title",
  duration: 90,
  markers: [{ id: "m-1", offset: 0, title: "Intro", url: null }],
  contentLinks: [],
  transcripts: [],
};

const baseManifest = {
  generation: 1,
  show: 2,
  episodes: { "ep-1": { revision: 1, publishedAt: "2026-11-25T15:00:00.000Z" } },
};

const baseRelease = {
  id: "rel-1",
  slug: "demo-show",
  showRevision: null,
  episodeId: "ep-1",
  episodeRevision: 2,
  expectedShow: 2,
  expectedEpisode: 1,
  withdraw: false,
  status: "prepared" as const,
  actor: "owner",
  authority: ["releases:schedule"],
  acceptedAt: null,
  at: null,
  createdAt: "2026-11-26T12:00:00.000Z",
  attempts: 0,
  error: null,
  snapshot: null,
  completedAt: null,
};

const m4aHeader = Buffer.from([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20, 0, 0, 0, 0,
]);

test("OAuth consent page follows UI guidelines in light and dark mode and preserves selections on error", async ({
  page,
}, testInfo) => {
  const html = renderConsentPage({
    clientName: "Claude Desktop",
    clientDomain: "claude.ai",
    redirectHost: "127.0.0.1:5643",
    redirectIsLoopback: true,
    handle: "handle-123",
    shows: [
      { slug: "demo-show", title: "Demo Show" },
      { slug: "second-show", title: "Second Show" },
    ],
    capabilities: ["podcasts:read", "drafts:write", "releases:publish", "releases:schedule"],
    selectedShows: ["demo-show"],
    selectedCapabilities: ["podcasts:read", "drafts:write"],
    error: "Choose at least one podcast.",
  });

  await page.setContent(html);
  await expect(page.getByRole("alert")).toHaveText("Choose at least one podcast.");
  await expect(page.getByText("View podcasts and episodes")).toBeVisible();
  await expect(page.getByText("Publish releases")).toBeVisible();
  await expect(page.getByText("drafts:write")).toHaveCount(0);
  await expect(page.getByText("releases:publish")).toHaveCount(0);
  await expect(page.locator('input[name="show"][value="demo-show"]')).toBeChecked();
  await expect(page.locator('input[name="show"][value="second-show"]')).not.toBeChecked();
  await expect(page.locator('input[name="capability"][value="drafts:write"]')).toBeChecked();
  await expect(
    page.locator('input[name="capability"][value="releases:publish"]'),
  ).not.toBeChecked();

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });

    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: testInfo.outputPath(`consent-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    }

    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze();

    expect(axe.violations).toEqual([]);
  }
});

test("public listening page supports dark mode and interactive chapter markers", async ({
  page,
}, testInfo) => {
  const html = renderPage(baseShow, [baseEpisode], "https://media.example.com");
  await page.setContent(html);

  await page.emulateMedia({ colorScheme: "light" });
  const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.emulateMedia({ colorScheme: "dark" });
  const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(darkBg).not.toBe(lightBg);

  await page.getByText("Chapters (2)").click();
  await expect(page.getByRole("button", { name: /1:05.*Main topic/ })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("public-page-390-dark.png"),
    fullPage: true,
  });
});

test("content views validate fields, honor read-only permissions, and differentiate episode layouts", async ({
  page,
}, testInfo) => {
  let writeCalls = 0;

  await page.route("**/api/v1/*", async (route) => {
    const operation = route.request().url().split("/").at(-1);

    if (operation === "capabilities") {
      return route.fulfill({
        json: {
          value: {
            version: "0.1.0",
            actor: { id: "owner", kind: "owner" },
            operations: [
              {
                name: "save_podcast",
                description: "",
                available: true,
                capability: "drafts:write",
                mutates: true,
              },
              {
                name: "save_episode",
                description: "",
                available: true,
                capability: "drafts:write",
                mutates: true,
              },
              {
                name: "preview_asset",
                description: "",
                available: true,
                capability: "assets:preview",
                mutates: false,
              },
              {
                name: "prepare_release",
                description: "",
                available: true,
                capability: "releases:prepare",
                mutates: true,
              },
            ],
            features: {},
            scheduleRevocationPolicy: "Explicit",
          },
        },
      });
    }

    if (operation === "get_podcast") {
      return route.fulfill({
        json: {
          value: {
            show: baseShow,
            releasedShow: baseShow,
            manifest: baseManifest,
            episodes: [baseEpisode],
            releases: [],
            next: null,
            feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
          },
        },
      });
    }

    if (operation === "get_episode") {
      return route.fulfill({
        json: {
          value: {
            working: baseEpisode,
            released: releasedEpisode,
            publishedAt: "2026-11-25T15:00:00.000Z",
            pending: [],
          },
        },
      });
    }

    if (operation === "preview_asset") {
      return route.fulfill({ json: { value: { url: "/api/preview/ep-1.mp3" } } });
    }

    if (operation === "validate") {
      return route.fulfill({ json: { value: { valid: true, checks: [] } } });
    }

    if (operation === "save_podcast" || operation === "save_episode") {
      writeCalls += 1;

      return route.fulfill({ json: { value: baseShow } });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: "NotFound", message: "Unknown" } },
    });
  });

  await page.goto("/task/index.html?view=show-setup&slug=demo-show");
  await expect(page.getByRole("button", { name: "Save private revision" })).toBeDisabled();
  await page.getByLabel("Show title").fill("");
  await expect(page.getByRole("button", { name: "Save private revision" })).toBeEnabled();
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(page.getByLabel("Show title")).toBeFocused();
  await expect(page.getByLabel("Show title")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Enter a show title.")).toBeVisible();
  expect(writeCalls).toBe(0);

  await page.getByLabel("Show title").fill("Demo Show");
  await page.getByLabel("Author").fill("a".repeat(201));
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(page.getByLabel("Author")).toBeFocused();
  await expect(page.getByText("Author must be 200 characters or fewer.")).toBeVisible();
  expect(writeCalls).toBe(0);

  await page.goto("/task/index.html?view=episode-create&slug=demo-show");
  await expect(page.getByText("Audio preview unavailable.")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Timestamp markers" })).toHaveCount(0);

  await page.goto("/task/index.html?view=episode-review&slug=demo-show&id=ep-1");
  await expect(page.getByRole("button", { name: "Save private revision" })).toBeDisabled();
  await page.getByLabel("Marker title").first().fill("");
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(
    page.getByText("Every marker needs a title (200 characters or fewer)."),
  ).toBeVisible();
  await expect(page.locator(".podstead-feedback-error")).toBeFocused();
  expect(writeCalls).toBe(0);

  await expect(page.getByRole("heading", { name: "Playback" })).toBeVisible();
  const diffTrigger = page.getByRole("button", { name: /^Revision changes/ });
  await expect(diffTrigger).toHaveAttribute("aria-expanded", "false");
  await diffTrigger.click();
  await expect(page.getByText("Original published title")).toBeVisible();
  await expect(page.getByText("Working episode title")).toBeVisible();
  await expect(page.getByText('"Original published title"')).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("episode-review-390-light.png"),
    fullPage: true,
  });

  await page.goto("/task/index.html?view=episode-correct&slug=demo-show&id=ep-1");
  await expect(page.getByRole("heading", { name: "Changes from published" })).toBeVisible();
  await expect(page.getByText("Original published title")).toBeVisible();
  const linksTrigger = page.getByRole("button", { name: /^Video links/ });
  await expect(linksTrigger).toContainText("1 link · youtube.com");
  await expect(
    page.getByText("Watch on YouTube: https://www.youtube.com/watch?v=T_QNF44ui34"),
  ).toBeVisible();
  await linksTrigger.click();
  await page.getByLabel("Video link", { exact: true }).fill("http://www.youtube.com/watch?v=x");
  await linksTrigger.click();
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(linksTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Each video link needs an https:// address.")).toBeVisible();
  await expect(page.locator(".podstead-feedback-error")).toBeFocused();
  expect(writeCalls).toBe(0);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({
    path: testInfo.outputPath("episode-correct-390-dark.png"),
    fullPage: true,
  });
});

test("show-setup trims email and language, saves the feed lock, and release views use plain permission copy", async ({
  page,
}) => {
  let savedShow: { email: string; language: string; locked: boolean } | null = null;

  await page.route("**/api/v1/*", async (route) => {
    const operation = route.request().url().split("/").at(-1);

    if (operation === "capabilities") {
      return route.fulfill({
        json: {
          value: {
            version: "0.1.0",
            actor: { id: "editor", kind: "collaborator" },
            operations: [
              {
                name: "save_podcast",
                description: "",
                available: true,
                capability: "drafts:write",
                mutates: true,
              },
            ],
            features: {},
            scheduleRevocationPolicy: "Explicit",
          },
        },
      });
    }

    if (operation === "get_podcast") {
      return route.fulfill({
        json: {
          value: {
            show: baseShow,
            releasedShow: baseShow,
            manifest: baseManifest,
            episodes: [],
            releases: [],
            next: null,
            feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
          },
        },
      });
    }

    if (operation === "get_release") {
      return route.fulfill({
        json: {
          value: { ...baseRelease, feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml" },
        },
      });
    }

    if (operation === "validate") {
      return route.fulfill({ json: { value: { valid: true, checks: [] } } });
    }

    if (operation === "save_podcast") {
      const payload = Schema.decodeUnknownSync(
        Schema.Struct({
          show: Schema.Struct({
            email: Schema.String,
            language: Schema.String,
            locked: Schema.Boolean,
          }),
        }),
      )(route.request().postDataJSON());

      savedShow = payload.show;

      return route.fulfill({
        json: {
          value: { ...baseShow, revision: 3, ...savedShow },
        },
      });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: "NotFound", message: "Unknown" } },
    });
  });

  await page.goto("/task/index.html?view=show-setup&slug=demo-show");
  await page.getByLabel("Owner email").fill("  trimmed@example.com  ");
  await page.getByLabel("Language").fill("  en-US  ");
  await page.getByLabel("Lock feed so other hosts can't import it").uncheck();
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  expect(savedShow).toEqual({ email: "trimmed@example.com", language: "en-US", locked: false });

  await page.goto("/task/index.html?view=release-schedule&slug=demo-show&releaseId=rel-1");
  await expect(
    page.getByText("Ask the owner to grant scheduling access for this podcast."),
  ).toBeVisible();
  await expect(page.getByText("releases:schedule")).toHaveCount(0);
});

test("read-only collaborator sees read-only fields and no save button on show-setup", async ({
  page,
}) => {
  await page.route("**/api/v1/*", async (route) => {
    const operation = route.request().url().split("/").at(-1);

    if (operation === "capabilities") {
      return route.fulfill({
        json: {
          value: {
            version: "0.1.0",
            actor: { id: "reader", kind: "collaborator" },
            operations: [],
            features: {},
            scheduleRevocationPolicy: "Explicit",
          },
        },
      });
    }

    if (operation === "get_podcast") {
      return route.fulfill({
        json: {
          value: {
            show: baseShow,
            releasedShow: baseShow,
            manifest: baseManifest,
            episodes: [],
            releases: [],
            next: null,
            feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
          },
        },
      });
    }

    if (operation === "validate") {
      return route.fulfill({ json: { value: { valid: true, checks: [] } } });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: "NotFound", message: "Unknown" } },
    });
  });

  await page.goto("/task/index.html?view=show-setup&slug=demo-show");
  await expect(page.getByRole("status").filter({ hasText: "Read-only" })).toBeVisible();
  await expect(page.getByLabel("Show title")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("combobox", { name: /^Category/ })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: /^Second category/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save private revision" })).toHaveCount(0);
});

test("release-schedule uses datetime-local with timezone preview and gates buttons properly", async ({
  page,
}, testInfo) => {
  let scheduledAt = "";
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00Z"));

  await page.route("**/api/v1/*", async (route) => {
    const operation = route.request().url().split("/").at(-1);

    if (operation === "capabilities") {
      return route.fulfill({
        json: {
          value: {
            version: "0.1.0",
            actor: { id: "owner", kind: "owner" },
            operations: [
              {
                name: "schedule_release",
                description: "",
                available: true,
                capability: "releases:schedule",
                mutates: true,
              },
              {
                name: "cancel_release",
                description: "",
                available: true,
                capability: "releases:cancel",
                mutates: true,
              },
            ],
            features: {},
            scheduleRevocationPolicy: "Explicit",
          },
        },
      });
    }

    if (operation === "get_podcast") {
      return route.fulfill({
        json: {
          value: {
            show: baseShow,
            releasedShow: baseShow,
            manifest: baseManifest,
            episodes: [],
            releases: [],
            next: null,
            feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml",
          },
        },
      });
    }

    if (operation === "get_release") {
      return route.fulfill({
        json: {
          value: { ...baseRelease, feedUrl: "http://localhost:8787/local/shows/fixture/feed.xml" },
        },
      });
    }

    if (operation === "schedule_release") {
      const payload = Schema.decodeUnknownSync(Schema.Struct({ at: Schema.String }))(
        route.request().postDataJSON(),
      );

      scheduledAt = payload.at;

      return route.fulfill({
        json: {
          value: {
            ...baseRelease,
            status: "scheduled",
            at: scheduledAt,
          },
        },
      });
    }

    return route.fulfill({
      status: 404,
      json: { error: { code: "NotFound", message: "Unknown" } },
    });
  });

  await page.goto("/task/index.html?view=release-schedule&slug=demo-show&releaseId=rel-1");
  await expect(page.getByText("Prepared", { exact: true })).toBeVisible();
  await expect(page.getByText("prepared", { exact: true })).toHaveCount(0);
  const authorize = page.getByRole("button", { name: "Authorize schedule" });
  await expect(authorize).toBeDisabled();

  await page.getByLabel("Publication date and time").fill("2020-01-01T09:00");
  await expect(page.getByText("Choose a future date and time.")).toBeVisible();
  await expect(page.getByText(/^Scheduled for/)).toHaveCount(0);
  await expect(page.getByLabel("Publication date and time")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(authorize).toBeDisabled();

  await page.getByLabel("Timezone").selectOption("America/Chicago");
  await page.getByLabel("Publication date and time").fill("2027-03-14T02:30");
  await expect(page.getByText("2027-03-14 08:30 UTC")).toBeVisible();
  await expect(page.getByText("Adjusted forward for daylight saving time.")).toBeVisible();
  await expect(authorize).toBeEnabled();

  await page.getByLabel("Publication date and time").fill("2026-12-04T09:00");
  await expect(page.getByText("2026-12-04 15:00 UTC")).toBeVisible();
  await expect(page.getByText("Adjusted forward for daylight saving time.")).toHaveCount(0);
  await expect(authorize).toBeEnabled();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("release-schedule-390-light.png"),
    fullPage: true,
  });

  await authorize.click();
  await expect(page.getByRole("status").filter({ hasText: "Scheduled." })).toBeVisible();
  await expect(page.getByLabel("Publication date and time")).toHaveCount(0);
  expect(scheduledAt).toBe("2026-12-04T09:00:00-06:00");
});

test("replacing audio with .m4a (audio/x-m4a) preserves existing markers and playhead adds markers", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug("m4a-markers");

  await request.post("/api/v1/create_podcast", {
    headers: { Origin: origin },
    data: { slug, title: "Marker test", idempotencyKey: crypto.randomUUID() },
  });

  await page.goto(`/task/index.html?view=episode-create&slug=${slug}`);
  await page.getByLabel("Episode title").fill("Episode with chapters");

  await page.getByLabel("Finished audio").setInputFiles({
    name: "episode.m4a",
    mimeType: "audio/x-m4a",
    buffer: m4aHeader,
  });

  await expect(
    page.getByText("Upload ready. Save a private revision to keep these changes."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Add marker" }).click();
  await page.getByLabel("Marker title").fill("Keep me");
  await page.getByRole("button", { name: "Save private revision" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await page.getByLabel("Finished audio").setInputFiles({
    name: "replacement.m4a",
    mimeType: "",
    buffer: Buffer.concat([m4aHeader, Buffer.from("replacement")]),
  });

  await expect(
    page.getByText(
      "Upload ready. Existing markers were kept; review their timestamps and save a private revision.",
    ),
  ).toBeVisible();
  await expect(page.getByLabel("Marker title")).toHaveValue("Keep me");
});

test("embedded content view routes Review publication through client.openLink and sizes naturally", async ({
  page,
  request,
}) => {
  const slug = uniqueSlug("inline-links");

  await request.post("/api/v1/create_podcast", {
    headers: { Origin: origin },
    data: { slug, title: "Inline links show", idempotencyKey: crypto.randomUUID() },
  });

  const host = await build({
    stdin: {
      contents: `import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
        const iframe = document.querySelector('iframe');
        const bridge = new AppBridge(null, { name: 'Content host', version: '1' }, { openLinks: {}, serverTools: {}, updateModelContext: {} });
        bridge.oncalltool = async (params) => {
          const response = await fetch('/api/v1/' + params.name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params.arguments) });
          const body = await response.json();
          return response.ok ? { content: [], structuredContent: { result: body.value } } : { isError: true, content: [], structuredContent: { error: body.error } };
        };
        bridge.onopenlink = async (params) => { window.requestedLink = params.url; return {}; };
        bridge.onupdatemodelcontext = async () => ({});
        bridge.oninitialized = async () => bridge.sendToolResult({ content: [], structuredContent: { result: { context: { slug: ${JSON.stringify(slug)}, view: 'show-setup' } } } });
        await bridge.connect(new PostMessageTransport(iframe.contentWindow, iframe.contentWindow));
        iframe.src = '/__content-resource';`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
  });

  await page.route("**/__content-resource", async (route) =>
    route.fulfill({
      contentType: "text/html",
      body: await readFile("public/task/inline.html", "utf8"),
    }),
  );
  await page.route("**/__content-host.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: host.outputFiles[0].text }),
  );
  await page.route("**/__content-host", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<iframe title="Content task" style="width:100%;height:900px;border:0"></iframe><script type="module" src="/__content-host.js"></script>',
    }),
  );

  await page.route("**/api/v1/prepare_release", (route) =>
    route.fulfill({
      json: {
        value: {
          ...baseRelease,
          id: "rel-inline",
          slug,
          showRevision: 1,
          episodeId: null,
          episodeRevision: null,
          expectedShow: null,
          expectedEpisode: null,
        },
      },
    }),
  );

  await page.goto("/__content-host");
  const frame = page.frameLocator("iframe");
  await expect(frame.locator("html")).toHaveAttribute("data-delivery", "embedded");
  await expect(frame.locator("main.podstead-task")).toHaveCSS("min-height", "0px");
  await frame.getByRole("button", { name: "Prepare release", exact: true }).click();
  await frame.getByRole("link", { name: "Review publication" }).click();
  await expect
    .poll(() => page.evaluate(() => window.requestedLink))
    .toContain("view=release-publish");
});

test("publishing reports the release state, not a save", async ({ page }) => {
  await mountRelease(page, "release-publish");
  await page.getByRole("button", { name: "Publish this release" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Queued to publish." })).toBeVisible();
  await expect(page.getByText("Saved.")).toHaveCount(0);
});

test("a queued release can be cancelled and reports the state the server returns", async ({
  page,
}) => {
  await mountRelease(page, "release-publish", "queued", "publishing");
  const cancel = page.getByRole("button", { name: "Cancel pending release" });
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Already publishing; it can't be stopped now." }),
  ).toBeVisible();
  await expect(page.getByText("Already publishing; it can't be stopped now.")).toHaveCount(1);
  await expect(cancel).toBeDisabled();
});

test("an in-flight upload shows its file and offers no save or readiness", async ({ page }) => {
  const control = await mountUpload(page);
  control.hold = true;
  await page.getByLabel("Finished audio").setInputFiles(fixtureAudio);
  await expect(page.getByRole("button", { name: "Cancel upload" })).toBeVisible();
  await expect(page.getByLabel("Finished audio")).toHaveJSProperty(
    "files.0.name",
    "episode-14.mp3",
  );
  await expect(page.getByText("No media attached")).toHaveCount(0);
  await expect(page.getByText("Ready for release")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save private revision" })).toHaveCount(0);
  control.release();
  await expect(page.getByText("MP3 · 16 bytes")).toBeVisible();
});
