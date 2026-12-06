import { expect, test } from "@playwright/test";
import { operationData } from "../operation-response";
import { browserOrigin, uniqueSlug } from "../browser-server";

const origin = browserOrigin();

test("an upload link saves picked artwork on the show draft", async ({ page, request }) => {
  const slug = uniqueSlug("upload-link");

  const created = await request.post("/api/v1/create_podcast", {
    headers: { Origin: origin },
    data: { slug, title: "Upload link", idempotencyKey: crypto.randomUUID() },
  });

  expect(created.ok()).toBe(true);

  const link = await operationData(
    "create_upload_link",
    await request.post("/api/v1/create_upload_link", {
      headers: { Origin: origin },
      data: { slug, target: "cover" },
    }),
  );

  await page.goto(new URL(link.value.url).pathname + new URL(link.value.url).search);
  await expect(page.getByRole("heading", { name: "Upload artwork" })).toBeVisible();

  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1400;
    canvas.height = 1400;
    canvas.getContext("2d")?.fillRect(0, 0, 1400, 1400);

    return canvas.toDataURL("image/png").split(",")[1];
  });

  await page.getByLabel("Square artwork").setInputFiles({
    name: "cover.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(
    page.getByRole("status").filter({ hasText: "is saved to your draft" }),
  ).toBeVisible();

  const show = await operationData(
    "get_podcast",
    await request.post("/api/v1/get_podcast", { headers: { Origin: origin }, data: { slug } }),
  );

  expect(show.value.show.cover?.type).toBe("image/png");
});

test("an incomplete upload link explains how to recover", async ({ page }) => {
  await page.goto("/upload/?target=audio");
  await expect(page.getByRole("alert")).toContainText("Ask your agent for a new one.");
});
