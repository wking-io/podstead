import { Schema } from "effect";
import { test, expect } from "@playwright/test";
import { op, repeated, saveResults, origin, readyShow, seed } from "./browser-support";
import type { Result } from "./harness";

test("local HTTP, Durable Object and R2 workflows", async ({ request, page }) => {
  const results: Array<Result> = [];
  let slug = "";
  let create = { slug: "", title: "Benchmark", idempotencyKey: "" };
  results.push(
    await repeated(
      "creation/initializing-to-ready",
      async () => {
        const show = await op(request, "create_podcast", create);
        expect(show.show.slug).toBe(slug);
      },
      async () => {
        slug = `bench-${crypto.randomUUID().slice(0, 8)}`;
        create = { slug, title: "Benchmark", idempotencyKey: crypto.randomUUID() };
      },
    ),
    await repeated("creation/ready-replay", async () => {
      expect((await op(request, "create_podcast", create)).show.slug).toBe(slug);
    }),
    await repeated("creation/conflict", async () => {
      const response = await request.post("/api/v1/create_podcast", {
        headers: { Origin: origin },
        data: { ...create, title: "Different" },
      });

      expect(response.status()).toBe(409);
    }),
    await repeated("podcast/ready-read", async () => {
      expect((await op(request, "get_podcast", { slug })).show.slug).toBe(slug);
    }),
  );
  let revision = 1;
  results.push(
    await repeated("podcast/private-save", async () => {
      const value = await op(request, "save_podcast", {
        slug,
        revision,
        show: { title: "Benchmark" },
        idempotencyKey: crypto.randomUUID(),
      });

      revision = value.revision;
    }),
  );
  const asset = Buffer.from("ID3benchmark audio");
  results.push(
    await repeated("upload/sending-completing-completed", async () => {
      const transfer = await op(request, "prepare_upload", {
        slug,
        type: "audio/mpeg",
        bytes: asset.length,
        idempotencyKey: crypto.randomUUID(),
      });

      const part = await request.put(`${transfer.partUrl}&part=1`, { data: asset });
      expect(part.ok()).toBe(true);

      const receipt = Schema.decodeUnknownSync(
        Schema.Struct({ partNumber: Schema.Number, etag: Schema.String }),
      )(await part.json());

      const complete = await request.post(transfer.completeUrl, { data: [receipt] });
      expect(complete.ok()).toBe(true);
      expect(await complete.json()).toMatchObject({ key: transfer.key, bytes: asset.length });
    }),
    await repeated("upload/aborting-aborted-replay", async () => {
      const transfer = await op(request, "prepare_upload", {
        slug,
        type: "audio/mpeg",
        bytes: asset.length,
        idempotencyKey: crypto.randomUUID(),
      });

      expect((await request.delete(transfer.abortUrl)).ok()).toBe(true);
      expect((await request.delete(transfer.abortUrl)).ok()).toBe(true);
    }),
  );
  revision = (await readyShow(request, page, slug, revision)).revision;
  results.push(
    await repeated("release/prepared-cancelled", async () => {
      const release = await op(request, "prepare_release", {
        slug,
        showRevision: revision,
        expectedShow: null,
        expectedEpisode: null,
        idempotencyKey: crypto.randomUUID(),
      });

      expect(release.status).toBe("prepared");

      const cancelled = await op(request, "cancel_release", {
        slug,
        releaseId: release.id,
        idempotencyKey: crypto.randomUUID(),
      });

      expect(cancelled.status).toBe("cancelled");
    }),
  );
  let distributionRevision = 0;
  results.push(
    await repeated("distribution/manual-save", async () => {
      const record = await op(request, "save_distribution", {
        slug,
        provider: "apple",
        revision: distributionRevision,
        record: { status: "not_submitted", listingUrl: "", notes: "Benchmark only" },
        idempotencyKey: crypto.randomUUID(),
      });

      distributionRevision = record.revision;
    }),
    await repeated("grant/active-revoked", async () => {
      const credential = await op(request, "create_grant", {
        shows: [slug],
        capabilities: ["podcasts:read"],
        expiresAt: null,
        idempotencyKey: crypto.randomUUID(),
      });

      const revoked = await op(request, "revoke_grant", {
        id: credential.grant.id,
        idempotencyKey: crypto.randomUUID(),
      });

      expect(revoked.revokedAt).not.toBeNull();
    }),
  );
  let publication = await seed(request, page);
  results.push(
    await repeated(
      "release/queued-publishing-completed",
      async () => {
        await op(request, "publish_release", {
          slug: publication.slug,
          releaseId: publication.release.id,
          idempotencyKey: crypto.randomUUID(),
        });
        await expect
          .poll(
            async () =>
              (
                await op(request, "get_release", {
                  slug: publication.slug,
                  releaseId: publication.release.id,
                })
              ).status,
            { intervals: [10, 25, 50] },
          )
          .toBe("completed");
        const feed = await request.get(`/local/shows/${publication.slug}/feed.xml`);
        expect(feed.ok()).toBe(true);
      },
      async () => {
        publication = await seed(request, page);
      },
    ),
    await repeated("release/scheduled-cancelled", async () => {
      const release = await op(request, "prepare_release", {
        slug: publication.slug,
        episodeId: publication.episode.id,
        episodeRevision: publication.episode.revision,
        expectedShow: publication.show.revision,
        expectedEpisode: publication.episode.revision,
        idempotencyKey: crypto.randomUUID(),
      });

      const scheduled = await op(request, "schedule_release", {
        slug: publication.slug,
        releaseId: release.id,
        at: new Date(Date.now() + 86_400_000).toISOString(),
        idempotencyKey: crypto.randomUUID(),
      });

      expect(scheduled.status).toBe("scheduled");
      expect(
        (
          await op(request, "cancel_release", {
            slug: publication.slug,
            releaseId: release.id,
            idempotencyKey: crypto.randomUUID(),
          })
        ).status,
      ).toBe("cancelled");
    }),
  );
  await saveResults("local-workflows", results, page);
});
