import { DryDrawing } from "./dry-drawing.js";
import { cloudLettering } from "./cloud-lettering.js";
import { listeningCloud } from "./cloud-walkman.js";

const CLOUD =
  "M77 122 C58 116 62 91 82 86 C96 82 111 90 110 100 C109 109 101 105 104 98 C108 84 123 75 139 79 C157 82 167 94 162 103 C158 109 152 104 156 99 C170 83 195 91 204 106 C210 116 209 124 202 128 C194 133 193 123 201 123 C222 120 238 138 232 153 C229 160 221 164 216 161 C209 156 216 152 222 156 C240 166 234 187 216 195 C193 207 155 209 127 206 C100 207 79 203 69 190 C47 181 46 158 60 145 C68 138 80 140 80 146 C80 152 72 153 69 147 C62 137 67 126 77 122 Z";

const SETTINGS = Object.freeze({
  seed: "CLOUD-CONTROL-028",
  tool: "carbon",
  width: 1,
  pressure: 1,
  grain: 0.9,
  textureScale: 1.2,
  wobble: 1.05,
  paper: "ivory",
  ink: "#000000",
  accent: "#000000",
});

function happyCloud(d) {
  d.shape("cloud/body", CLOUD);
  d.ink(
    "cloud/lower-shadow",
    "M69 190 C86 201 109 199 128 201 C161 205 192 201 216 195 C193 207 155 209 127 206 C100 207 79 203 69 190 Z",
  );
  d.path(
    "face/eyes",
    "M125 137 C130 143 137 143 142 135 M166 133 C172 140 179 137 182 131",
  );
  d.path("face/nose", "M154 137 C150 144 153 147 160 146");
  d.ink(
    "face/smile",
    "M139 153 C150 160 167 158 177 150 C174 162 166 169 155 168 C146 166 142 162 139 153 Z",
  );
  d.path(
    "face/tooth",
    "M143 155 C153 159 164 157 173 153 L169 158 C158 163 151 162 146 160 Z",
    "fill",
    "paper",
  );
}

function holdingHand(d) {
  d.shape(
    "hand/palm",
    "M87 220 C99 203 111 197 130 188 L168 176 C187 169 202 155 218 139 C225 132 233 135 231 143 L220 159 L238 144 C247 136 255 142 250 151 L236 169 L250 160 C257 155 264 161 258 169 L241 190 C248 185 254 189 249 197 C235 221 213 239 187 248 C170 255 151 260 134 258 L113 270 Z",
  );
  d.ink(
    "hand/palm-shadow",
    "M113 248 C137 253 166 248 187 240 C213 230 233 213 249 197 C235 221 213 239 187 248 C170 255 151 260 134 258 L122 264 Z",
  );
  d.path(
    "hand/finger-folds",
    "M223 172 L237 160 M231 188 L243 176 M216 213 C224 210 230 204 233 198",
  );
}

function cloudInHand() {
  const d = new DryDrawing("cloud-in-hand");
  holdingHand(d);
  d.path("cloud/antenna", "M211 115 L224 84 L241 70");
  d.oval("cloud/antenna-tip", 242, 69, 3, 3, { fill: true });
  d.path(
    "cloud/signal",
    "M250 77 C255 83 256 88 255 94 M258 70 C267 79 270 88 267 98",
  );
  d.group({ x: 57, y: 23, scale: 0.79, rotation: 0.035 }, (cloud) => {
    happyCloud(cloud);
  });
  d.shape(
    "hand/thumb",
    "M91 218 C102 210 109 199 115 190 C122 180 133 172 142 174 C150 176 148 184 141 188 L132 197 C146 201 160 198 176 192 C184 189 188 193 182 198 C169 212 150 220 135 224",
  );
  d.path("hand/palm-crease", "M128 235 C142 229 158 230 169 234");
  d.shape(
    "hand/cuff",
    "M55 234 C62 224 76 213 85 209 C99 216 119 236 128 248 C123 258 110 270 99 274 C83 268 63 247 55 234 Z",
  );
  d.ink(
    "hand/cuff-under",
    "M55 234 C66 241 85 262 99 264 C110 259 119 251 125 244 L128 248 C123 258 110 270 99 274 C83 268 63 247 55 234 Z",
  );
  d.path("hand/cuff-fold", "M69 230 C77 231 91 244 97 251");
  d.ink(
    "spark/left",
    "M63 111 C64 120 66 124 73 126 C65 127 62 130 60 139 C60 130 57 126 50 124 C58 123 61 120 63 111 Z",
  );
  d.oval("spark/dot", 76, 154, 2, 2, { fill: true });
  cloudLettering(d);

  return d.finish();
}

export const CLOUD_STUDIES = [
  {
    id: "cloud-walkman",
    letter: "A",
    label: "Cloud on cassette",
    note: "Redrawn A: a sharper cloud silhouette, foam headphones, and a cassette player.",
    settings: SETTINGS,
    build: listeningCloud,
  },
  {
    id: "cloud-in-hand",
    letter: "B",
    label: "In your hands",
    note: "A little broadcasting cloud cradled in a cartoon glove.",
    settings: SETTINGS,
    build: cloudInHand,
  },
];
