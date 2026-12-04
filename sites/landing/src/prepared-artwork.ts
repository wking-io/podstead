import frames from "./generated/artwork-frames.json" with { type: "json" };

const decodedFrames = new Map<string, HTMLImageElement>();

async function decodeFrame(src: string) {
  const response = await fetch(src);

  if (!response.ok) {
    throw new Error(`Artwork frame failed to load: ${src}`);
  }

  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = URL.createObjectURL(await response.blob());
  decodedFrames.set(src, image);
  await image.decode();
}

function maskSource(src: string) {
  const image = decodedFrames.get(src);

  if (!image) {
    throw new Error(`Artwork frame was not prepared: ${src}`);
  }

  return image.src;
}

function pageLoaded() {
  return new Promise<void>((resolve) => {
    if (document.readyState === "complete") {
      resolve();

      return;
    }

    window.addEventListener("load", () => resolve(), { once: true });
  });
}

export async function prepareArtworkFrames() {
  document.documentElement.dataset.artworkPreparation = "loading";
  await pageLoaded();

  try {
    const results = await Promise.allSettled(Object.values(frames).flat().map(decodeFrame));

    if (results.some((result) => result.status === "rejected")) {
      throw new Error("Artwork preparation failed.");
    }

    const prepared = {
      github: frames.github.map(maskSource),
      docs: frames.docs.map(maskSource),
      sourceLabel: frames.sourceLabel.map(maskSource),
      docsLabel: frames.docsLabel.map(maskSource),
      footerDivider: frames.footerDivider.map(maskSource),
      reaper: frames.reaper.map(maskSource),
      sink: frames.sink.map(maskSource),
      cloud: frames.cloud.map(maskSource),
      slash: frames.slash.map(maskSource),
    };

    document.documentElement.dataset.artworkPreparation = "prepared";

    return prepared;
  } catch {
    for (const image of decodedFrames.values()) {
      if (image.src.startsWith("blob:")) {
        URL.revokeObjectURL(image.src);
      }
    }

    decodedFrames.clear();
    document.documentElement.dataset.artworkPreparation = "fallback";

    return undefined;
  }
}
