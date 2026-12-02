import { DryDrawing } from "./dry-drawing.js";
import { controlLettering } from "./control-lettering.js";
import { CLOUD_STUDIES } from "./cloud-studies.js";
import {
  stance,
  headphoneBand,
  cloudVolume,
  farHeadphone,
  nearHeadphone,
  cassetteDeck,
} from "./cloud-walkman.js";
import {
  arm,
  cuff,
  placedPoint,
  gripBack,
  gripThumb,
  supportBack,
  supportThumb,
  pressedPalm,
  looseFist,
  pressingFinger,
} from "./cloud-hands.js";

const SETTINGS = CLOUD_STUDIES[0].settings;

function expression(d, look) {
  if (look === "closed") {
    d.marks = d.marks.filter(
      (mark) => !/face\/(left|right)-(eye|lid|pupil)/.test(mark.id),
    );
    d.path(
      "face/closed-eyes",
      "M143 134 C150 139 159 137 166 132 M185 131 C192 136 200 133 205 128",
    );

    return;
  }

  for (const mark of d.marks.filter((mark) => mark.id.includes("-pupil"))) {
    mark.points = mark.points.map(([x, y]) => [
      x + (look === "left" ? -9 : -3),
      y + (look === "down" ? 4 : 0),
    ]);
  }
}

function character(d, config) {
  stance(d);

  for (const mark of d.marks) {
    const front = mark.id.includes("/front");
    mark.points = mark.points.map(([x, y]) => {
      const amount = Math.max(0, Math.min(1, (y / 3 - 205) / 50));
      const narrow = config.pose === "two" || config.pose === "play";

      return [
        x +
          (narrow
            ? front
              ? -18
              : 7
            : config.pose === "offer" && front
              ? -9
              : 0) *
            amount *
            3,
        y - (config.pose === "walk" && front ? 7 * amount * 3 : 0),
      ];
    });
  }

  headphoneBand(d);
  cloudVolume(d);
  expression(d, config.look);
  farHeadphone(d);
  nearHeadphone(d);
}

function armToPlayer(d, side, placement, mode, bend) {
  const local =
    mode === "support" ? [29, 77] : side === "left" ? [-10, 48] : [94, 48];

  const end = placedPoint(placement, local);
  const start = side === "left" ? [96, 179] : [225, 180];
  const [c1, c2] = bend;
  arm(d, `arm/${side}`, start, c1, c2, end);
  cuff(d, `arm/${side}`, end, c2, 11);
}

function heldPlayer(d, placement, hands) {
  d.group(placement, (deck) => {
    for (const side of hands) {
      if (side === "support") {
        supportBack(deck);
      } else {
        gripBack(deck, side);
      }
    }

    cassetteDeck(deck, { x: 0, y: 0 });

    for (const side of hands) {
      if (side === "support") {
        supportThumb(deck);
      } else {
        gripThumb(deck, side);
      }
    }
  });
}

function earTouch(d, near) {
  const placement = near
    ? { x: 65, y: 138, scale: 0.62, rotation: -0.15 }
    : { x: 239, y: 141, scale: 0.63, rotation: 0.04 };

  const end = placedPoint(placement, [near ? -9 : 9, 21]);
  const start = near ? [94, 176] : [225, 180];
  const c1 = near ? [48, 190] : [251, 190];
  const c2 = near ? [36, 164] : [260, 174];
  arm(d, `arm/ear`, start, c1, c2, end, 7.5);
  cuff(d, `hand/ear`, end, c2, 11);
  d.group(placement, (hand) => pressedPalm(hand, "hand/ear", near));
}

function restingHand(d, side) {
  const placement =
    side === "left"
      ? { x: 66, y: 211, scale: 0.72, rotation: -0.15 }
      : { x: 250, y: 211, scale: 0.72, rotation: 0.15 };

  const end = placedPoint(placement, [0, -10]);
  const start = side === "left" ? [95, 177] : [224, 179];
  const c1 = side === "left" ? [67, 174] : [249, 177];
  const c2 = side === "left" ? [55, 189] : [257, 191];
  arm(d, `arm/rest`, start, c1, c2, end);
  cuff(d, `hand/rest`, end, c2, 10);
  d.group(placement, (hand) => looseFist(hand, "hand/rest"));
}

function cord(d, config) {
  const jack = placedPoint(config.player, [81, -8]);
  const c2 = [jack[0] + 15, jack[1] + 45];
  d.path(
    "headphones/cord",
    `M246 158 C271 177 280 218 264 241 C249 263 221 269 205 250 C188 231 ${c2[0]} ${c2[1]} ${jack[0]} ${jack[1]}`,
  );
}

function pose(d, config) {
  if (config.pose === "ear") {
    armToPlayer(d, "left", config.player, "grip", [
      [66, 181],
      [63, 210],
    ]);
    heldPlayer(d, config.player, ["left"]);
    earTouch(d, false);
  }

  if (config.pose === "two") {
    armToPlayer(d, "left", config.player, "grip", [
      [68, 185],
      [80, 218],
    ]);
    armToPlayer(d, "right", config.player, "grip", [
      [247, 186],
      [233, 220],
    ]);
    heldPlayer(d, config.player, ["left", "right"]);
  }

  if (config.pose === "walk") {
    armToPlayer(d, "left", config.player, "grip", [
      [67, 176],
      [51, 191],
    ]);
    heldPlayer(d, config.player, ["left"]);
    restingHand(d, "right");
  }

  if (config.pose === "near") {
    armToPlayer(d, "right", config.player, "grip", [
      [252, 184],
      [257, 216],
    ]);
    heldPlayer(d, config.player, ["right"]);
    earTouch(d, true);
  }

  if (config.pose === "play") {
    armToPlayer(d, "left", config.player, "support", [
      [73, 198],
      [103, 249],
    ]);
    const button = placedPoint(config.player, [34, -10]);
    const finger = { x: button[0], y: button[1], scale: 0.72, rotation: -0.1 };
    const end = placedPoint(finger, [42, -9]);
    arm(d, "arm/play", [227, 179], [282, 210], [222, 215], end);
    cuff(d, "hand/play", end, [222, 215], 11);
    heldPlayer(d, config.player, ["support"]);
    d.group(finger, pressingFinger);
  }

  if (config.pose === "offer") {
    armToPlayer(d, "right", config.player, "support", [
      [256, 209],
      [220, 248],
    ]);
    heldPlayer(d, config.player, ["support"]);
    restingHand(d, "left");
  }
}

function draw(config) {
  const d = new DryDrawing(config.id);
  d.group({ x: 10, y: -10, scale: 0.94 }, (figure) => {
    cord(figure, config);
    character(figure, config);
    pose(figure, config);
    figure.group(config.pose === "near" ? { x: -5, y: -50 } : {}, (flash) => {
      flash.ink(
        "flash/star",
        "M40 145 L44 153 L54 151 L48 159 L53 167 L42 164 L36 173 L36 162 L25 158 L36 154 Z",
      );
    });
    figure.path("sound/marks", "M252 77 L261 69 M256 89 L269 85");
  });
  controlLettering(d);

  return d.finish();
}

export const CLOUD_REFINEMENTS = [
  {
    id: "cloud-a1",
    letter: "1",
    label: "Ear-cup touch",
    note: "A small, flat hand on the ear cup; thumb around the player’s edge.",
    pose: "ear",
    look: "left",
    player: { x: 112, y: 190, scale: 0.78, rotation: -0.16 },
  },
  {
    id: "cloud-a2",
    letter: "2",
    label: "Two-handed hold",
    note: "Both hands wrap around the case, keeping the cassette window clear.",
    pose: "two",
    look: "down",
    player: { x: 121, y: 190, scale: 0.81, rotation: -0.035 },
  },
  {
    id: "cloud-a3",
    letter: "3",
    label: "Walk and listen",
    note: "A pocket-sized player carried low, with the other hand relaxed.",
    pose: "walk",
    look: "closed",
    player: { x: 83, y: 187, scale: 0.66, rotation: 0.55 },
  },
  {
    id: "cloud-a4",
    letter: "4",
    label: "Opposite-hand hold",
    note: "Near ear cup in one hand; player carried on the other side.",
    pose: "near",
    look: "closed",
    player: { x: 163, y: 190, scale: 0.75, rotation: 0.16 },
  },
  {
    id: "cloud-a5",
    letter: "5",
    label: "Press play",
    note: "One palm supports the case while an index finger presses play.",
    pose: "play",
    look: "down",
    player: { x: 111, y: 191, scale: 0.86, rotation: -0.12 },
  },
  {
    id: "cloud-a6",
    letter: "6",
    label: "Palm-up carry",
    note: "Player resting in an open palm, with a relaxed free hand.",
    pose: "offer",
    look: "left",
    player: { x: 147, y: 186, scale: 0.76, rotation: 0.12 },
  },
].map((config) => ({
  ...config,
  settings: SETTINGS,
  build: () => draw(config),
}));
