import { DryDrawing } from "./dry-drawing.js";
import { arcLettering, topArc, bottomArc } from "./cloud-lettering.js";

const BODY =
  "M55 157 C49 143 55 129 67 123 C74 119 82 119 89 122 C91 101 103 80 124 73 C145 66 162 77 171 95 C177 108 169 116 165 110 C159 104 176 86 191 87 C211 85 227 104 229 122 C244 121 258 127 264 139 C270 151 266 158 263 162 C278 167 281 181 267 190 C254 199 234 198 211 200 C165 203 116 201 71 202 C50 202 32 197 29 186 C25 173 39 160 55 157 Z";

const shadow =
  "M55 157 C39 160 25 173 29 186 C32 197 50 202 71 202 C116 201 165 203 211 200 C234 198 254 199 267 190 C251 195 229 189 207 187 C182 191 159 193 138 189 C119 194 96 187 79 188 C59 189 44 185 44 177 C44 170 50 162 55 157 Z";

export const CLOUD_B_SETTINGS = Object.freeze({
  seed: "CLOUD-B-028",
  tool: "carbon",
  width: 1,
  pressure: 1,
  wobble: 1.05,
  grain: 1.35,
  textureScale: 3,
  ink: "#000000",
  accent: "#000000",
  paper: "ivory",
});

function legs(d) {
  d.outlinedPath("leg/left", "M121 197 L127 198 L123 287 L116 287 Z");
  d.outlinedPath("leg/right", "M167 198 L174 198 L190 287 L183 289 Z");
  d.ink(
    "boot/left",
    "M115 282 L124 283 L126 306 C116 306 105 310 97 309 C91 309 92 304 97 301 C101 298 108 298 114 296 Z",
  );
  d.ink(
    "boot/right",
    "M183 284 L191 283 L194 296 C204 296 213 298 215 303 C216 308 202 308 184 307 Z",
  );
}

function arm(d) {
  d.outlinedPath(
    "arm/holding",
    "M229 190 C239 198 234 211 222 214 C211 217 204 209 204 202 L210 199 C210 206 215 209 220 208 C228 206 231 201 225 196 Z",
  );
  d.ink(
    "arm/underside",
    "M205 204 C210 213 220 213 227 208 C232 205 233 200 231 196 C237 204 231 212 222 214 C212 217 206 212 205 204 Z",
  );
}

function band(d) {
  d.outlinedPath(
    "headphone/band",
    "M78 125 C74 91 96 58 129 48 C170 35 218 59 231 98 L237 125 L232 126 C227 91 207 66 179 57 C144 45 115 55 96 78 C85 92 81 108 84 123 Z",
  );
}

function headphones(d) {
  d.outlinedPath("headphone/left-slider", "M77 111 L84 109 L87 125 L81 127 Z");
  d.outlinedPath("headphone/right-slider", "M228 110 L235 110 L237 125 L230 125 Z");
  d.ink(
    "headphone/left-pad",
    "M83 121 C92 117 99 128 100 139 C102 149 97 155 90 153 C82 151 78 141 78 132 C77 126 79 123 83 121 Z",
  );
  d.path("headphone/left-seam", "M88 124 C94 131 97 144 93 149", "stroke", "paper");
  d.ink(
    "headphone/right-pad",
    "M233 117 C241 119 244 127 241 137 C239 148 234 153 227 150 C221 147 222 135 225 126 C227 120 230 117 233 117 Z",
  );
  d.path("headphone/right-seam", "M237 123 C240 130 237 141 233 146", "stroke", "paper");
}

function face(d) {
  d.outlinedPath(
    "face/left-eye",
    "M152 149 C155 145 164 143 170 145 C173 150 163 154 156 153 C153 153 151 152 152 149 Z",
  );
  d.ink("face/left-pupil", "M164 145 L170 145 C172 149 168 151 164 152 C162 150 162 147 164 145 Z");
  d.outlinedPath(
    "face/right-eye",
    "M182 145 C186 142 195 141 199 143 C201 147 193 151 186 150 C182 149 180 147 182 145 Z",
  );
  d.ink(
    "face/right-pupil",
    "M193 142 L199 143 C201 146 198 148 193 150 C191 147 192 144 193 142 Z",
  );
  d.path("face/nose", "M177 147 L174 155 L179 156");
  d.oval("face/mouth", 175, 161, 1.5, 1.3, { fill: true });
}

function player(d) {
  d.path(
    "cord",
    "M239 146 C237 154 245 157 245 164 C245 174 236 176 232 168 C228 161 223 165 223 176",
  );
  d.group({ x: 198, y: 178, rotation: -0.06 }, (p) => {
    p.outlinedPath("player/buttons-left", "M5 -3 L10 -3 L10 1 L5 1 Z");
    p.outlinedPath("player/buttons-right", "M15 -4 L21 -4 L21 0 L15 0 Z");
    p.outlinedPath("player/body", "M2 0 L32 -1 L33 26 L0 27 Z");
    p.ink("player/edge-shadow", "M30 -1 L32 -1 L33 26 L0 27 L0 24 L29 23 Z");
    p.ink("player/cassette", "M6 5 L27 4 L28 19 L5 20 Z");
    p.oval("player/spool-left", 11.8, 11.6, 3, 2.8, {
      fill: true,
      color: "paper",
    });
    p.oval("player/spool-right", 21.6, 11.2, 3, 2.8, {
      fill: true,
      color: "paper",
    });
    p.path("player/tape", "M10 18 L13 15 L21 15 L24 18", "stroke", "paper");
    p.outlinedPath(
      "hand/grip",
      "M30 12 C34 9 39 12 39 17 C39 24 36 29 30 29 L25 29 C21 29 21 25 25 25 L29 25 L25 24 C21 24 21 21 25 21 L29 21 L24 20 C21 20 21 17 24 17 L29 17 L26 16 C24 15 26 12 30 12 Z",
    );
  });
}

export function buildCloud(settings = {}) {
  const d = new DryDrawing("cloud-b4");
  legs(d);
  arm(d);
  band(d);
  d.outlinedPath("cloud/body", BODY);
  d.ink("cloud/solid-shadow", shadow);
  d.path("cloud/left-fold", "M62 143 C64 137 69 134 74 133");
  d.path("cloud/right-fold", "M263 175 C269 178 269 181 267 184");
  headphones(d);
  face(d);
  player(d);

  arcLettering(d, "letters/your-podcast", "YOUR PODCAST", {
    curve: topArc,
    height: 29,
    mode: "outline",
    bounce: 2.2,
  });
  arcLettering(d, "letters/your-control", "YOUR CONTROL", {
    curve: bottomArc,
    height: 27,
    mode: "filled",
    bounce: 2.2,
  });
  const scene = d.finish();
  scene.marks = scene.marks.map((mark) => ({
    ...mark,
    color: mark.color === "paper" ? "paper" : (settings.ink ?? "#000000"),
    tool: mark.kind === "stroke" ? (settings.tool ?? "carbon") : "wax",
  }));

  return scene;
}
