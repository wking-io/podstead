import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-joined";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html?eyes=joined");
  await page.waitForFunction(() => Boolean(window.agentHead));
  assert.equal(await page.locator("#eyes").inputValue(), "joined");
  assert.equal(
    await page.evaluate(() => window.agentHead.getState().eyes),
    "joined",
  );

  const result = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const target = document.createElement("canvas");

    const renderer = createHeadRenderer(target, {
      resolution: 1920,
      eyes: "joined",
      ink: "#161616",
    });

    const images = {};

    const save = (name, canvas = target) =>
      (images[name] = canvas.toDataURL().split(",")[1]);

    renderer.render(24, -12);
    save("joined-transparent");
    const pixels = target.getContext("2d").getImageData(0, 0, 1920, 1920).data;
    const transparentCorner = pixels[3] === 0;
    let singleInk = true;

    for (let i = 0; i < pixels.length; i += 4) {
      // Ignore subpixel alpha, where browser unpremultiplication is lossy.
      if (
        pixels[i + 3] > 230 &&
        [pixels[i], pixels[i + 1], pixels[i + 2]].some(
          (v) => Math.abs(v - 22) > 1,
        )
      )
        {singleInk = false;}
    }

    for (const [theme, bg, ink] of [
      ["paper", "#f9f3e5", "#161616"],
      ["pink", "#FF4ECF", "#A60079"],
    ]) {
      renderer.setInk(ink);
      const sheet = document.createElement("canvas");
      sheet.width = 1640;
      sheet.height = 900;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = ink;
      ctx.font = "600 32px Arial";
      ctx.fillText("09 / JOINED EYES", 36, 53);
      ctx.font = "21px Arial";
      ctx.fillText("Big connected shapes. Tiny oval pupils.", 36, 90);
      renderer.render(24, -12);
      ctx.drawImage(target, 40, 410, 1620, 1120, 20, 220, 880, 608.4);
      renderer.render(0, 0);
      ctx.drawImage(target, 540, 620, 860, 840, 1010, 250, 550, 537.2);
      ctx.font = "18px Arial";
      ctx.fillText("THREE-QUARTER VIEW", 36, 173);
      ctx.fillText("FACE DETAIL / STRAIGHT ON", 1010, 173);
      save(`preview-${theme}`, sheet);
    }

    return { images, transparentCorner, singleInk };
  });

  for (const [name, data] of Object.entries(result.images))
    {await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));}

  assert.ok(result.transparentCorner);
  assert.ok(result.singleInk);
  await page.locator("#angles").click();
  assert.equal(await page.locator(".pose canvas").count(), 9);
  await page.screenshot({ path: `${output}/live-poses.png`, fullPage: true });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#save").click(),
  ]);

  assert.equal(download.suggestedFilename(), "agent-head-joined-original.png");
  await download.saveAs(`${output}/joined-pink-transparent.png`);
  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        querySelection: true,
        exportStyle: true,
        transparent: result.transparentCorner,
        singleInk: result.singleInk,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(
    "Joined-eye reference study rendered; live selection, transparent single-ink artwork, and export passed.",
  );
} finally {
  await browser.close();
}
