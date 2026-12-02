import frames from "./generated/artwork-frames.json" with { type: "json" };

export async function prepareArtworkFrames() {
  document.documentElement.dataset.artworkPreparation = "loading";

  try {
    await Promise.all(
      Object.values(frames)
        .flat()
        .map(async (src) => {
          const image = new Image();
          image.src = src;
          await image.decode();
        }),
    );
    document.documentElement.dataset.artworkPreparation = "prepared";

    return frames;
  } catch {
    document.documentElement.dataset.artworkPreparation = "fallback";

    return undefined;
  }
}
