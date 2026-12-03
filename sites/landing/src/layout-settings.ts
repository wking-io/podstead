import { z } from "zod";

export const artworks = [
  { id: "agent", label: "Robot", selector: ".agent-art", ratio: 1 },
  { id: "sink", label: "Sink", selector: ".sink-art", ratio: 900 / 990 },
  { id: "reaper", label: "Reaper", selector: ".reaper-trigger", ratio: 900 / 1113 },
  { id: "cloud", label: "Cloud", selector: ".cloud-trigger", ratio: 900 / 990 },
] satisfies Array<{
  id: ArtworkId;
  label: string;
  selector: string;
  ratio: number;
}>;

export const artworkId = z.enum(["agent", "sink", "reaper", "cloud"]);

export type ArtworkId = z.infer<typeof artworkId>;

export type LayoutMode = "desktop" | "mobile";

export const placement = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  width: z.number().min(2).max(100),
  rotation: z.number().min(-180).max(180),
});

export type Placement = z.infer<typeof placement>;

const profile = z.object({
  viewport: z.object({
    width: z.number().positive().max(30_000),
    height: z.number().positive().max(30_000),
  }),
  drawings: z.object({
    agent: placement,
    sink: placement,
    reaper: placement,
    cloud: placement,
  }),
});

export type LayoutProfile = z.infer<typeof profile>;

export const layoutDocument = z.object({
  format: z.literal("podstead-artwork-layout"),
  version: z.literal(1),
  profiles: z.object({
    desktop: profile.optional(),
    mobile: profile.optional(),
  }),
});

export type LayoutDocument = z.infer<typeof layoutDocument>;

export const defaultLayout: LayoutDocument = {
  format: "podstead-artwork-layout",
  version: 1,
  profiles: {
    desktop: {
      viewport: {
        width: 1512,
        height: 982,
      },
      drawings: {
        agent: {
          x: 16.0286,
          y: 20.625,
          width: 23.1243,
          rotation: -8.829,
        },
        sink: {
          x: 84.3022,
          y: 20.6299,
          width: 24.2937,
          rotation: 0,
        },
        reaper: {
          x: 14.9145,
          y: 72.7244,
          width: 22.567,
          rotation: 0,
        },
        cloud: {
          x: 82.5898,
          y: 73.6714,
          width: 20.5268,
          rotation: 12.0757,
        },
      },
    },
    mobile: {
      viewport: {
        width: 390,
        height: 844,
      },
      drawings: {
        agent: {
          x: 22.6092,
          y: 10.7252,
          width: 56.7067,
          rotation: -3.62,
        },
        sink: {
          x: 77.6923,
          y: 22.8081,
          width: 62.0513,
          rotation: 0,
        },
        reaper: {
          x: 24.1026,
          y: 86.019,
          width: 56.4103,
          rotation: 0,
        },
        cloud: {
          x: 75.8976,
          y: 74.1709,
          width: 61.0256,
          rotation: 3.69,
        },
      },
    },
  },
};

export const layoutStorageKey = "podstead:artwork-layout";

export function restoreLayout(): LayoutDocument {
  try {
    const saved = localStorage.getItem(layoutStorageKey);
    const parsed = layoutDocument.safeParse(saved ? JSON.parse(saved) : null);

    return parsed.success
      ? { ...parsed.data, profiles: { ...structuredClone(defaultLayout.profiles), ...parsed.data.profiles } }
      : structuredClone(defaultLayout);
  } catch {
    return structuredClone(defaultLayout);
  }
}

export function saveLayout(layout: LayoutDocument) {
  try {
    localStorage.setItem(layoutStorageKey, JSON.stringify(layoutDocument.parse(layout)));

    return true;
  } catch {
    return false;
  }
}

export function currentLayoutMode(): LayoutMode {
  return matchMedia("(max-width: 760px)").matches ? "mobile" : "desktop";
}

const round = (n: number) => Math.round(n * 10_000) / 10_000;

export function normalizePlacement(value: Placement): Placement {
  return {
    x: round(Math.max(0, Math.min(100, value.x))),
    y: round(Math.max(0, Math.min(100, value.y))),
    width: round(Math.max(2, Math.min(100, value.width))),
    rotation: round(((value.rotation + 540) % 360) - 180),
  };
}
