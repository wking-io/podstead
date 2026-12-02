import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-round-two";

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });

  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-round-two.html");
  await page.waitForSelector('[data-study="04"]');

  const assets = await page.evaluate(async () => {
    const images = [];

    for (const id of ["01", "02", "03", "04"]) {
      const img = new Image();
      img.src = `/outputs/agent-round-two/agent-${id}-transparent.png`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

      let transparent = 0,
        visible = 0;

      for (let i = 3; i < pixels.length; i += 4) {
        if (!pixels[i]) {transparent++;}
        else {visible++;}
      }

      images.push({
        id,
        width: canvas.width,
        height: canvas.height,
        cornerAlpha: pixels[3],
        transparent,
        visible,
      });
    }

    return images;
  });

  assert.equal(await page.locator("article").count(), 4);

  for (const image of assets) {
    assert.equal(image.cornerAlpha, 0, image.id);
    assert.ok(image.transparent > image.width * image.height * 0.2, image.id);
  }

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1100 : 844 });

    for (const theme of ["paper", "pink"]) {
      await page.locator(`[data-theme="${theme}"]`).click();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.screenshot({
        path: `${output}/page-${width}-${theme}.png`,
        fullPage: true,
      });
    }
  }

  await page.setViewportSize({ width: 1440, height: 1100 });

  for (const id of ["01", "02", "03", "04"]) {
    const button = page.locator(`[data-study="${id}"]`);
    await button.click();
    assert.ok(await page.locator("dialog").evaluate((el) => el.open));

    if (id === "04")
      {await page.screenshot({ path: `${output}/detail-with-reaper.png` });}

    await page.keyboard.press("Escape");
    assert.ok(await button.evaluate((el) => document.activeElement === el));
  }

  const concepts = await page.evaluate(
    async () => (await import("/src/agent-round-two.js")).CONCEPTS,
  );

  await page.setViewportSize({ width: 1800, height: 1920 });
  await page.evaluate((concepts) => {
    document.head.innerHTML = `<style>
      *{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font-family:Arial,sans-serif;--paper:#f9f3e5;--ink:#161616}body.pink{--paper:#ff4ecf;--ink:#a60079}header{padding:38px 45px 0;height:145px}h1{font-size:34px;margin:0 0 14px}header p{font-size:20px;margin:0}.grid{display:grid;grid-template-columns:1fr 1fr;gap:30px 20px;padding:0 35px}article{height:850px}h2{font-size:23px;font-weight:600;margin:0 10px 18px}.art{height:790px;background:var(--ink);mask:var(--art) center/contain no-repeat}
    </style>`;
    document.body.innerHTML = `<header><h1>AGENT FIRST / ROUND TWO</h1><p>Four new concepts · heavier shapes, industrial proportions, hand-drawn lettering</p></header><div class="grid">${concepts.map((concept) => `<article><h2>${concept.id} / ${concept.name.toUpperCase()}</h2><div class="art" style="--art:url('/outputs/agent-round-two/agent-${concept.id}-transparent.png')"></div></article>`).join("")}</div>`;
  }, concepts);

  for (const theme of ["paper", "pink"]) {
    await page.evaluate((theme) => (document.body.className = theme), theme);
    await page.screenshot({
      path: `${output}/comparison-${theme}.png`,
      fullPage: true,
    });
  }

  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify(
      {
        assets,
        widths: [1440, 390, 320],
        palettes: ["paper", "pink"],
        modalFocus: true,
        errors,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(assets, null, 2));
} finally {
  await browser.close();
}
