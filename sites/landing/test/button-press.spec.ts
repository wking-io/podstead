import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1512, height: 982 }, deviceScaleFactor: 3, reducedMotion: "reduce" });

test("press keeps the outline joined and moves the curved shading with a fixed back", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.resolve() });
  });

  const button = page.locator("#start-button");
  const back = page.locator(".button-depth");
  const restingBack = await back.boundingBox();
  const resting = await button.screenshot({ style: ".button-label { visibility: hidden; }" });

  await button.hover();
  expect(await button.screenshot({ style: ".button-label { visibility: hidden; }" })).toEqual(
    resting,
  );
  await page.mouse.down();

  const pressed = await button.screenshot({ style: ".button-label { visibility: hidden; }" });

  const pixels = await page.evaluate(async (base64) => {
    const picture = new Image();

    picture.src = `data:image/png;base64,${base64}`;
    await picture.decode();

    const canvas = document.createElement("canvas");

    canvas.width = picture.width;
    canvas.height = picture.height;

    const context = canvas.getContext("2d");

    if (!context) {
      throw new Error("The button screenshot could not be read.");
    }

    context.drawImage(picture, 0, 0);

    return [
      [377, 13],
      [5, 50],
    ].map(([x, y]) =>
      Array.from(context.getImageData(x * 3 + 1, y * 3 + 1, 1, 1).data).slice(0, 3),
    );
  }, pressed.toString("base64"));

  expect(pixels).toEqual([
    [30, 30, 30],
    [2, 165, 46],
  ]);
  expect(await back.boundingBox()).toEqual(restingBack);
  await page.mouse.up();
  expect(await button.screenshot({ style: ".button-label { visibility: hidden; }" })).toEqual(
    resting,
  );
  await button.focus();
  await page.keyboard.down("Space");
  expect(await button.screenshot({ style: ".button-label { visibility: hidden; }" })).toEqual(
    pressed,
  );
  expect(await back.boundingBox()).toEqual(restingBack);
  await page.keyboard.up("Space");
  expect(await button.screenshot({ style: ".button-label { visibility: hidden; }" })).toEqual(
    resting,
  );
});
