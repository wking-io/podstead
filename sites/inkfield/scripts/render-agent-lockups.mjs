import { chromium } from "playwright";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const output = "outputs/agent-lockups";

await mkdir(output, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });

try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:4173/agent-head.html");
  await page.waitForFunction(() => Boolean(window.agentHead));

  const result = await page.evaluate(async () => {
    const { createHeadRenderer } = await import("/src/engine/head-renderer.js");
    const { render } = await import("/src/engine/renderer.js");

    const { agentLettering, AGENT_LOCKUPS } =
      await import("/src/art/agent-lettering.js");

    const head = document.createElement("canvas");

    const headRenderer = createHeadRenderer(head, {
      resolution: 1920,
      eyes: "joined",
      ink: "#161616",
    });

    headRenderer.render(24, -12);

    const images = {},
      validation = [],
      previews = new Map();

    const save = (name, canvas) =>
      (images[name] = canvas.toDataURL().split(",")[1]);

    for (const layout of AGENT_LOCKUPS) {
      const textCanvas = document.createElement("canvas");

      const marks = layout.text.flatMap((line, i) =>
        agentLettering(line.text, { ...line, id: `${layout.id}/line-${i}` }),
      );

      render(
        textCanvas,
        { width: layout.width, height: layout.height, marks },
        {
          paper: "transparent",
          ink: "#161616",
          scale: 1.5,
          seed: "AGENT-HEAD-041",
          tool: "carbon",
          grain: 1.15,
          textureScale: 2.4,
          wobble: 0.8,
          width: 1,
          pressure: 1,
        },
      );
      const art = document.createElement("canvas");
      art.width = textCanvas.width;
      art.height = textCanvas.height;
      const ctx = art.getContext("2d");
      const { x, y, width } = layout.head;
      ctx.drawImage(
        head,
        40,
        410,
        1620,
        1120,
        x * 1.5,
        y * 1.5,
        width * 1.5,
        ((width * 1120) / 1620) * 1.5,
      );
      ctx.drawImage(textCanvas, 0, 0);
      // One RGB ink for both drawing and lettering, including their antialiased edges.
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = "#161616";
      ctx.fillRect(0, 0, art.width, art.height);
      ctx.globalCompositeOperation = "source-over";
      save(`${layout.number}-${layout.id}-transparent`, art);
      const pixels = ctx.getImageData(0, 0, art.width, art.height).data;

      let solid = 0,
        wrong = 0,
        clipped = 0;

      for (let py = 0; py < art.height; py++)
        {for (let px = 0; px < art.width; px++) {
          const i = (py * art.width + px) * 4;

          if (pixels[i + 3] === 255) {
            solid++;

            if (
              pixels[i] !== 22 ||
              pixels[i + 1] !== 22 ||
              pixels[i + 2] !== 22
            )
              {wrong++;}
          }

          if (
            (px < 8 || py < 8 || px >= art.width - 8 || py >= art.height - 8) &&
            pixels[i + 3] > 20
          )
            {clipped++;}
        }}

      validation.push({
        id: layout.id,
        solid,
        wrong,
        clipped,
        text: layout.text.map((line) => line.text).join(" "),
      });

      for (const [theme, bg, ink] of [
        ["paper", "#f9f3e5", "#161616"],
        ["pink", "#FF4ECF", "#A60079"],
      ]) {
        const preview = document.createElement("canvas");
        preview.width = art.width;
        preview.height = art.height;
        const p = preview.getContext("2d");
        p.drawImage(art, 0, 0);
        p.globalCompositeOperation = "source-in";
        p.fillStyle = ink;
        p.fillRect(0, 0, preview.width, preview.height);

        if (theme === "pink")
          {save(`${layout.number}-${layout.id}-pink-transparent`, preview);}

        p.globalCompositeOperation = "destination-over";
        p.fillStyle = bg;
        p.fillRect(0, 0, preview.width, preview.height);
        p.globalCompositeOperation = "source-over";
        previews.set(`${layout.id}/${theme}`, preview);
        save(`${layout.number}-${layout.id}-${theme}`, preview);
      }
    }

    for (const [theme, bg, ink] of [
      ["paper", "#f9f3e5", "#161616"],
      ["pink", "#FF4ECF", "#A60079"],
    ]) {
      const sheet = document.createElement("canvas");
      sheet.width = 2400;
      sheet.height = 1100;
      const ctx = sheet.getContext("2d");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      ctx.fillStyle = ink;
      ctx.font = "600 32px Arial";
      ctx.fillText("AGENT FIRST / LETTERING & HEAD", 36, 54);
      ctx.font = "21px Arial";
      ctx.fillText(
        "The smaller joined eyes, paired with drawn lowercase lettering.",
        36,
        91,
      );
      AGENT_LOCKUPS.forEach((layout, index) => {
        const preview = previews.get(`${layout.id}/${theme}`);
        const scale = Math.min(770 / preview.width, 850 / preview.height);

        const width = preview.width * scale,
          height = preview.height * scale;

        const x = index * 800;
        ctx.font = "600 23px Arial";
        ctx.fillText(
          `${layout.number} / ${layout.name.toUpperCase()}`,
          x + 32,
          160,
        );
        ctx.drawImage(
          preview,
          x + (800 - width) / 2,
          205 + (850 - height) / 2,
          width,
          height,
        );
      });
      save(`comparison-${theme}`, sheet);
    }

    return { images, validation };
  });

  for (const [name, data] of Object.entries(result.images))
    {await writeFile(`${output}/${name}.png`, Buffer.from(data, "base64"));}

  for (const check of result.validation) {
    assert.equal(check.text, "agent first");
    assert.equal(check.wrong, 0);
    assert.equal(check.clipped, 0);
    assert.ok(check.solid > 1000);
  }

  assert.deepEqual(errors, []);
  await writeFile(
    `${output}/verification.json`,
    JSON.stringify({ layouts: result.validation, errors }, null, 2),
  );
  console.log(
    "Three agent first lettering layouts rendered in black/paper and the pink theme, plus transparent art.",
  );
} finally {
  await browser.close();
}
