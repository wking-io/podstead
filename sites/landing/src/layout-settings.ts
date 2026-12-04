export const artworks = [
  { id: "agent", selector: ".agent-art" },
  { id: "sink", selector: ".sink-art" },
  { id: "reaper", selector: ".reaper-trigger" },
  { id: "cloud", selector: ".cloud-trigger" },
] as const;

export const defaultLayout = {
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

export type LayoutMode = keyof typeof defaultLayout.profiles;
