import layers from "./generated/figma-layers.json" with { type: "json" };

type FigmaLayer = keyof typeof layers;

type ArtworkLayer = {
  file: FigmaLayer;
  x: number;
  y: number;
  width: number;
  height: number;
  node: string;
};

const wordmarkLayers: Array<ArtworkLayer> = [
  {
    file: "d2-fill",
    x: 712.8006,
    y: 3.5227,
    width: 164.994,
    height: 264.908,
    node: "2308:537",
  },
  {
    file: "d2-stroke",
    x: 710.6776,
    y: 1.7727,
    width: 168.867,
    height: 268.408,
    node: "2308:544",
  },
  {
    file: "a-fill",
    x: 598.2863,
    y: 3.5227,
    width: 169.955,
    height: 264.908,
    node: "2308:551",
  },
  {
    file: "a-stroke",
    x: 596.0429,
    y: 1.7727,
    width: 174.206,
    height: 268.408,
    node: "2308:560",
  },
  {
    file: "e-fill",
    x: 526.2078,
    y: 3.5227,
    width: 140.211,
    height: 264.908,
    node: "2308:569",
  },
  {
    file: "e-stroke",
    x: 524.0863,
    y: 1.7727,
    width: 144.454,
    height: 268.408,
    node: "2308:576",
  },
  {
    file: "t-fill",
    x: 451.1376,
    y: 3.5227,
    width: 141.198,
    height: 264.908,
    node: "2308:584",
  },
  {
    file: "t-stroke",
    x: 449.0196,
    y: 1.7727,
    width: 145.448,
    height: 268.408,
    node: "2308:592",
  },
  {
    file: "s-fill",
    x: 331.9979,
    y: 1.1742,
    width: 156.952,
    height: 269.323,
    node: "2308:600",
  },
  {
    file: "s-stroke",
    x: 330.2484,
    y: -0.5758,
    width: 160.451,
    height: 272.823,
    node: "2308:612",
  },
  {
    file: "d1-fill",
    x: 216.7127,
    y: 3.5227,
    width: 164.994,
    height: 264.908,
    node: "2308:627",
  },
  {
    file: "d1-stroke",
    x: 214.5897,
    y: 1.7727,
    width: 168.867,
    height: 268.408,
    node: "2308:634",
  },
  {
    file: "o-fill",
    x: 117.1207,
    y: 1.1742,
    width: 157.355,
    height: 269.652,
    node: "2308:641",
  },
  {
    file: "o-stroke",
    x: 115.3712,
    y: -0.5758,
    width: 160.854,
    height: 273.152,
    node: "2308:648",
  },
  {
    file: "p-fill",
    x: 1.1747,
    y: 3.5227,
    width: 165.028,
    height: 264.908,
    node: "2308:656",
  },
  {
    file: "p-stroke",
    x: -0.9473,
    y: 1.7727,
    width: 168.9,
    height: 268.408,
    node: "2308:664",
  },
];

function inlineLayer(file: FigmaLayer, attributes: string) {
  const layer = layers[file];

  return `<svg ${attributes} viewBox="${layer.viewBox}" fill="none">${layer.body}</svg>`;
}

function agentIcon(file: FigmaLayer, node: string) {
  const layer = layers[file];

  return inlineLayer(
    file,
    `width="${layer.width}" height="${layer.height}" data-node-id="${node}"`,
  );
}

export const wordmark = `
  <svg class="wordmark" viewBox="0 0 879 272" width="879" height="272" aria-hidden="true" focusable="false" data-node-id="2308:536">
    ${wordmarkLayers.map((layer) => inlineLayer(layer.file, `x="${layer.x}" y="${layer.y}" width="${layer.width}" height="${layer.height}" data-node-id="${layer.node}"`)).join("")}
  </svg>
`;

export const startButton = `
  <button class="start-button" id="start-button" type="button" aria-label="Get Started For Free" aria-describedby="start-help">
    <span class="button-art">
      <svg class="button-depth" viewBox="0 0 389 71" width="389" height="71" aria-hidden="true">
        <defs><clipPath id="button-depth-clip"><path d="M23 0L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L386.6569 45.6569C388.1571 44.1566 389 42.1217 389 40V0Z" data-pressed="M11 12L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L374.6569 57.6569C376.1571 56.1566 377 54.1217 377 52V12Z" /></clipPath></defs>
        <g clip-path="url(#button-depth-clip)">
          <path d="M23 0L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L386.6569 45.6569C388.1571 44.1566 389 42.1217 389 40V0Z" data-pressed="M11 12L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L374.6569 57.6569C376.1571 56.1566 377 54.1217 377 52V12Z" fill="var(--theme-outline)" />
          <path d="M30.5 48H389V71H19Z" data-pressed="M18.5 60H377V71H19Z" fill="var(--theme-face)" />
          <path d="M0 23L23 0V32H21.5C21.5 36 19.5 40 16 42.5C12.5 45 2 49 1.5 43L0 54Z" data-pressed="M0 23L11 12V44H9.5C9.5 48 8 52 6 54.5C4 57 1 61 0.75 55L0 54Z" fill="var(--theme-underside)" />
        </g>
        <path d="M23 0L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L386.6569 45.6569C388.1571 44.1566 389 42.1217 389 40V0Z" data-pressed="M11 12L0 23V51C0 62.0457 8.9543 71 20 71H358C360.1217 71 362.1566 70.1571 363.6569 68.6569L374.6569 57.6569C376.1571 56.1566 377 54.1217 377 52V12Z" fill="none" stroke="var(--theme-outline)" stroke-width="3" stroke-linejoin="round" />
      </svg>
      <span class="button-front">
      <span class="button-face" data-node-id="2309:673">
        <span class="button-label" aria-hidden="true" data-node-id="2309:674"><span class="button-label-text">Get Started For Free</span></span>
        <span class="agent-icons" aria-hidden="true" data-node-id="2309:675">
          ${agentIcon("agent-1", "2309:676")}
          ${agentIcon("agent-2", "2309:678")}
          ${agentIcon("agent-3", "2309:680")}
          <span class="last-agent" data-node-id="2309:682"><span class="agent-mask">${agentIcon("agent-4", "2309:686")}</span></span>
        </span>
      </span>
      <svg class="button-face-outline" viewBox="0 0 389 71" width="389" height="71" aria-hidden="true"><path d="M23 0H389V40C389 44.4183 385.4183 48 381 48H31C26.5817 48 23 44.4183 23 40Z" fill="none" stroke="var(--theme-outline)" stroke-width="3" /></svg>
      </span>
    </span>
  </button>
`;
