import { pathContours } from "../engine/svg-path.js";
import { ellipse, transform } from "../engine/geometry.js";
import { studyLettering } from "./sink-studies-lettering.js";
import { REAPER_SETTINGS } from "./reaper.js";

export class SinkDrawing {
  constructor(id, width = 1.65) {
    this.id = id;
    this.width = width;
    this.marks = [];
  }
  add(id, points, kind = "stroke", color = "#000000", closed = false) {
    const mark = {
      id: `${this.id}/${id}`,
      points: transform(points, { scale: 3 }),
      kind,
      color,
      closed,
      width: this.width * 3,
      tool: kind === "fill" ? "wax" : "carbon",
    };

    if (kind === "stroke") {
      mark.uniform = true;
    }

    this.marks.push(mark);
  }
  path(id, d, kind = "stroke", color = "#000000") {
    pathContours(d, 0.24).forEach((contour, i) =>
      this.add(`${id}/${i}`, contour.points, kind, color, contour.closed),
    );
  }
  outlinedPath(id, d) {
    this.path(`${id}/paper`, d, "fill", "paper");
    this.path(`${id}/edge`, d);
  }
  ink(id, d) {
    this.path(id, d, "fill");
  }
  oval(id, x, y, rx, ry, angle = 0, filled = false) {
    this.add(id, ellipse(x, y, rx, ry, angle), filled ? "fill" : "stroke", "#000000", true);
  }
  letters(text, face, id, options = {}) {
    this.marks.push(
      ...studyLettering(text, face, {
        ...options,
        id: `${this.id}/letters/${id}`,
        width: this.width,
      }).map((mark) => ({
        ...mark,
        points: transform(mark.points, { scale: 3 }),
        width: this.width * 3,
      })),
    );
  }
  finish() {
    return { width: 900, height: 990, marks: this.marks };
  }
}

function softCartoon() {
  const d = new SinkDrawing("sink-a", 1.65);
  d.outlinedPath(
    "tub",
    "M35 159 C77 184 121 203 174 241 C209 220 249 183 274 158 C269 177 277 205 271 220 C249 246 219 282 188 307 C182 313 174 313 166 307 C124 283 77 256 42 230 C30 221 36 185 35 159 Z",
  );
  d.ink(
    "tub/right-shadow",
    "M267 183 C271 202 269 214 261 224 C239 249 214 277 188 297 L183 312 C215 291 247 249 271 220 C276 209 272 194 267 183 Z",
  );
  d.ink(
    "tub/left-crescent",
    "M35 179 C35 199 39 217 49 229 C56 238 65 245 72 248 C54 238 39 234 34 222 C31 211 34 192 35 179 Z",
  );
  d.path("tub/corner", "M176 241 C176 265 174 287 183 312");
  d.outlinedPath(
    "lip",
    "M26 146 C58 121 98 100 132 81 C144 77 147 82 157 86 C197 104 239 126 275 147 C284 151 283 158 273 165 C243 193 210 223 182 243 C175 249 168 244 160 239 C118 212 72 192 30 164 C19 157 20 151 26 146 Z",
  );
  d.ink(
    "lip/shadow",
    "M24 155 C65 185 118 211 163 238 C170 243 176 245 182 241 L273 158 L273 165 C242 195 212 223 182 243 C175 249 168 244 160 239 C116 212 71 192 30 164 Z",
  );
  d.outlinedPath(
    "bowl",
    "M51 148 C78 129 111 110 136 101 C147 97 152 102 162 106 C191 119 227 136 250 151 C260 158 252 168 241 177 C222 194 199 213 181 224 C172 230 162 226 152 220 C121 202 82 185 53 167 C41 159 42 154 51 148 Z",
  );
  d.ink(
    "bowl/crescent",
    "M51 148 C78 129 111 110 136 101 C147 97 152 102 162 106 C175 112 191 118 204 125 C177 119 156 114 140 116 C113 124 78 141 57 155 C49 161 55 169 64 173 L53 167 C41 159 42 154 51 148 Z",
  );
  d.path("bowl/inside", "M61 171 C84 180 100 186 121 195 M229 181 C215 195 200 207 182 213");
  d.oval("drain", 167, 189, 9, 4, 0.3, true);
  d.path("drain/edge", "M155 184 C151 188 158 193 167 195 C176 197 184 193 180 188");
  d.outlinedPath(
    "tap/base",
    "M206 115 C212 112 222 117 226 121 C230 126 219 129 211 124 C206 122 203 119 206 115 Z",
  );
  d.outlinedPath(
    "tap",
    "M209 119 C211 100 209 77 196 58 C181 38 165 31 152 34 C140 38 144 54 143 69 C144 78 135 81 130 75 C128 65 128 48 132 37 C137 19 154 18 170 24 C189 29 206 44 216 63 C226 85 222 104 224 123 C220 128 212 125 209 119 Z",
  );
  d.ink(
    "tap/dark",
    "M166 23 C189 29 206 44 216 63 C226 85 222 104 224 123 L217 124 C216 107 222 87 211 64 C199 42 185 30 166 23 Z",
  );
  d.outlinedPath("tap/mouth", "M127 69 C132 66 143 69 148 73 L147 79 C141 83 131 80 127 76 Z");
  d.ink("tap/mouth-dark", "M127 75 C135 79 141 80 148 76 L147 79 C141 83 131 80 127 76 Z");
  d.outlinedPath(
    "handle-left",
    "M175 105 L175 99 C168 99 163 96 163 93 C162 88 169 88 176 92 C178 88 181 89 181 94 C189 96 194 100 191 103 C189 106 184 104 181 103 L181 108 C179 111 175 108 175 105 Z",
  );
  d.outlinedPath(
    "handle-right",
    "M239 137 L239 130 C231 130 228 127 230 124 C231 120 236 122 241 124 C244 120 247 123 246 127 C251 128 256 132 253 135 C251 137 247 135 245 134 L245 139 C242 141 239 139 239 137 Z",
  );
  d.outlinedPath(
    "water",
    "M133 81 C132 96 137 104 133 116 C129 128 134 138 131 150 C128 157 126 162 121 164 C124 168 130 166 133 169 C137 166 145 172 148 166 C139 164 140 158 140 152 C141 138 137 126 141 116 C145 106 137 93 142 82 Z",
  );
  d.path(
    "splash",
    "M114 168 C116 174 138 179 153 172 M117 154 C112 152 108 147 110 144 C113 141 117 149 117 154 M151 157 C151 150 155 147 157 150 C159 153 155 157 151 157",
  );
  d.letters(
    "EVERY\nFEATURE",
    [
      [47, 173],
      [165, 241],
      [169, 294],
      [47, 221],
    ],
    "front",
  );
  d.letters(
    "YOU\nNEED",
    [
      [191, 241],
      [263, 176],
      [262, 219],
      [193, 288],
    ],
    "side",
  );

  return d.finish();
}

function heavyComic() {
  const d = new SinkDrawing("sink-b", 1.7);
  d.outlinedPath(
    "body",
    "M29 156 L170 236 L277 148 C275 170 281 190 273 219 L187 309 C182 315 175 313 169 308 L39 232 C30 227 34 207 30 192 Z",
  );
  d.ink(
    "body/side",
    "M171 236 L277 148 C275 170 281 190 273 219 L187 309 C183 313 179 314 176 310 L174 280 Z",
  );
  d.ink(
    "body/foot",
    "M38 210 C42 224 45 227 56 233 L169 296 L178 313 L39 232 C35 229 34 217 38 210 Z",
  );
  d.outlinedPath(
    "rim",
    "M23 141 L131 74 C139 71 144 77 152 81 L279 135 C286 139 284 147 278 154 L180 243 C176 247 171 248 165 243 L25 164 C17 159 19 146 23 141 Z",
  );
  d.ink(
    "rim/underside",
    "M21 153 L168 235 C174 240 178 238 183 233 L283 141 L278 154 L180 243 C176 247 171 248 165 243 L25 164 Z",
  );
  d.outlinedPath(
    "bowl",
    "M44 143 L134 96 C141 92 145 95 153 99 L251 140 C261 145 258 151 251 158 L183 219 C176 226 169 226 162 222 L47 161 C36 156 36 149 44 143 Z",
  );
  d.ink(
    "bowl/dark",
    "M44 143 L134 96 C141 92 145 95 153 99 L251 140 C261 145 258 151 251 158 L225 181 C234 160 232 154 221 149 L154 118 C142 112 135 116 125 119 L44 156 C39 152 38 147 44 143 Z",
  );
  d.path("bowl/bottom", "M54 165 C90 174 137 204 162 213 C172 218 181 216 189 210");
  d.oval("drain", 166, 184, 10, 5, 0.3, true);
  d.path("drain/shine", "M161 183 L169 186", "stroke", "paper");
  d.outlinedPath("tap/base", "M204 112 L219 112 L229 122 C230 127 216 129 205 123 Z");
  d.outlinedPath(
    "tap",
    "M207 119 L204 83 L184 51 L154 39 L142 46 L141 70 C138 77 130 76 127 70 L126 41 C127 35 130 29 137 27 L154 20 C162 18 169 22 177 26 L201 38 L221 73 C226 88 223 106 225 123 L216 125 Z",
  );
  d.ink(
    "tap/dark",
    "M155 20 C162 18 169 22 177 26 L201 38 L221 73 C226 88 223 106 225 123 L216 125 L214 83 L194 45 Z",
  );
  d.outlinedPath("tap/collar", "M124 65 L145 67 L145 78 L131 82 L123 76 Z");
  d.ink("tap/mouth", "M123 74 L137 78 L145 73 L145 78 L131 82 L123 76 Z");
  d.outlinedPath(
    "handle-left",
    "M168 103 L173 90 L164 86 L166 80 L185 89 L183 96 L178 96 L178 108 Z",
  );
  d.outlinedPath(
    "handle-right",
    "M245 138 L244 126 L233 122 L237 115 L260 125 L257 132 L251 129 L251 140 Z",
  );
  d.outlinedPath(
    "water",
    "M129 82 L137 83 L135 108 L141 125 L134 140 L137 153 L148 156 L140 164 L128 161 L121 167 L117 160 L125 154 L123 139 L131 124 L125 109 Z",
  );
  d.path("splash", "M111 152 L106 145 M148 148 L154 142 M111 169 C126 178 146 177 155 170");
  d.letters(
    "EVERY\nFEATURE",
    [
      [44, 173],
      [161, 239],
      [167, 287],
      [49, 220],
    ],
    "front",
    { fill: true },
  );
  d.letters(
    "YOU\nNEED",
    [
      [187, 241],
      [264, 174],
      [263, 216],
      [190, 289],
    ],
    "side",
    { negative: true },
  );

  return d.finish();
}

function rubbery() {
  const d = new SinkDrawing("sink-c", 1.85);
  d.outlinedPath(
    "body",
    "M29 159 C66 184 124 207 169 238 C208 220 251 191 278 165 C273 185 283 215 269 232 C245 261 212 297 185 311 C177 315 170 314 161 309 C129 291 72 263 44 242 C26 230 34 204 29 181 Z",
  );
  d.ink(
    "body/left",
    "M31 182 C40 198 38 222 50 235 C62 248 77 255 96 267 C75 259 54 251 42 240 C30 230 33 205 31 182 Z",
  );
  d.ink(
    "body/side",
    "M271 201 C275 218 268 229 255 243 C232 267 212 290 185 300 L179 313 C207 308 245 262 269 232 C277 222 275 211 271 201 Z",
  );
  d.path("corner", "M170 239 C164 261 175 289 179 313");
  d.outlinedPath(
    "lip",
    "M25 144 C54 122 101 97 128 84 C139 78 146 80 159 87 C191 102 249 130 276 147 C286 154 283 165 273 174 C244 199 209 226 181 243 C171 250 163 245 151 239 C114 214 58 192 28 169 C18 161 16 152 25 144 Z",
  );
  d.ink(
    "lip/low",
    "M24 161 C61 190 117 210 154 235 C166 242 173 244 182 239 L277 160 L273 174 C244 199 209 226 181 243 C171 250 163 245 151 239 C114 214 58 192 28 169 Z",
  );
  d.outlinedPath(
    "bowl",
    "M56 144 C80 127 118 108 137 105 C151 101 160 109 173 113 C201 125 234 136 248 148 C259 158 245 171 234 182 C215 200 196 214 180 222 C169 227 158 220 147 215 C118 200 79 185 55 168 C43 160 45 151 56 144 Z",
  );
  d.ink(
    "bowl/deep",
    "M56 144 C80 127 118 108 137 105 C151 101 160 109 173 113 C201 125 234 136 248 148 C257 156 250 164 242 174 C239 157 217 151 197 141 C171 127 156 118 139 120 C118 123 92 135 56 153 C48 158 52 164 55 168 C43 160 45 151 56 144 Z",
  );
  d.path("bowl/sag", "M77 180 C103 188 134 205 153 209 C161 211 172 218 182 215");
  d.oval("drain", 179, 184, 9, 6, 0.4, true);
  d.path("drain/shimmer", "M175 181 C177 181 181 183 182 185", "stroke", "paper");
  d.outlinedPath(
    "tap/base",
    "M209 123 C215 117 233 119 238 127 C244 136 229 141 215 134 C210 132 206 127 209 123 Z",
  );
  d.outlinedPath(
    "tap",
    "M216 128 C224 107 224 87 212 67 C201 47 176 39 160 46 C147 51 154 69 146 79 C141 86 129 83 127 74 C121 54 128 32 149 25 C174 15 201 27 218 43 C239 63 246 88 242 112 C240 122 237 131 232 134 C225 135 220 132 216 128 Z",
  );
  d.ink(
    "tap/shadow",
    "M180 25 C196 25 208 34 218 43 C239 63 246 88 242 112 C240 122 237 131 232 134 L223 132 C234 119 241 95 229 70 C219 47 204 32 180 25 Z",
  );
  d.outlinedPath(
    "tap/spout",
    "M124 69 C134 68 146 73 152 78 C157 84 151 90 142 90 C130 89 123 83 124 78 Z",
  );
  d.ink("tap/mouth", "M124 80 C137 86 148 89 154 81 C153 89 147 92 136 88 C130 86 125 83 124 80 Z");
  d.outlinedPath(
    "handle-left",
    "M172 108 C167 113 161 108 165 102 C157 101 155 96 158 92 C162 88 169 92 171 97 C172 88 179 88 182 94 C183 97 180 100 178 102 C188 102 190 107 186 111 C181 114 178 109 176 107 Z",
  );
  d.outlinedPath(
    "handle-right",
    "M253 147 C247 150 246 145 248 140 C241 140 237 134 242 131 C245 129 250 132 252 135 C251 128 257 125 260 129 C263 132 259 137 259 138 C267 137 269 143 266 146 C262 148 259 143 257 143 Z",
  );
  d.outlinedPath(
    "water",
    "M133 90 C128 105 142 109 134 123 C127 137 134 142 130 155 C128 162 121 158 119 165 C116 171 126 178 134 175 C145 180 154 171 148 166 C138 166 139 156 143 147 C149 133 140 127 146 114 C152 101 142 98 145 91 Z",
  );
  d.path("water/inside", "M139 118 C135 127 141 132 138 138");
  d.path(
    "splash",
    "M108 177 C116 188 145 191 161 181 M112 160 C105 159 99 154 103 150 C107 147 112 154 112 160 M156 159 C154 151 159 146 163 149 C167 152 161 157 156 159",
  );
  d.letters(
    "EVERY\nFEATURE",
    [
      [49, 183],
      [156, 243],
      [164, 292],
      [47, 233],
    ],
    "front",
  );
  d.letters(
    "YOU\nNEED",
    [
      [186, 246],
      [265, 186],
      [260, 227],
      [193, 294],
    ],
    "side",
    { fill: true },
  );

  return d.finish();
}

function spareFlash() {
  const d = new SinkDrawing("sink-d", 1.55);
  d.outlinedPath(
    "body",
    "M32 157 C70 181 123 213 173 239 L276 161 C275 179 277 208 271 219 C243 242 208 279 183 297 C177 301 174 299 168 296 L45 228 C34 222 38 208 35 192 Z",
  );
  d.ink(
    "body/under",
    "M38 206 C43 216 46 220 57 227 L170 288 C177 291 181 291 187 287 C212 270 241 239 265 219 L269 223 C238 254 207 279 183 297 C177 301 174 299 168 296 L45 228 C38 224 38 218 38 206 Z",
  );
  d.path("body/seam", "M173 239 C172 254 178 282 178 299");
  d.outlinedPath(
    "rim",
    "M23 145 C57 124 103 96 134 79 C141 75 146 78 153 81 L277 141 C286 146 282 152 277 157 L180 242 C175 247 170 244 164 241 L27 163 C20 159 19 151 23 145 Z",
  );
  d.path("rim/lip", "M24 154 C65 179 120 210 173 240");
  d.outlinedPath(
    "bowl",
    "M56 145 C82 127 118 108 139 103 C153 103 198 126 239 146 C251 152 252 157 243 166 L181 218 C176 223 168 223 162 219 C124 199 88 180 58 162 C47 156 47 151 56 145 Z",
  );
  d.ink(
    "bowl/corner",
    "M56 145 C82 127 118 108 139 103 C145 103 152 106 161 109 C135 106 117 126 108 128 C82 140 61 149 58 162 C47 156 47 151 56 145 Z",
  );
  d.path(
    "bowl/back",
    "M139 103 C139 111 142 117 152 121 C180 133 211 148 232 157 M152 121 C133 128 120 135 106 144",
  );
  d.path("bowl/near", "M80 174 C115 185 148 208 171 211");
  d.oval("drain", 177, 184, 9, 4, 0.35, true);
  d.outlinedPath(
    "tap/base",
    "M215 115 C225 114 236 119 237 124 C237 131 225 131 215 126 C211 124 211 119 215 115 Z",
  );
  d.outlinedPath(
    "tap/neck",
    "M218 121 L215 94 C208 89 196 82 184 77 L157 66 C152 65 148 69 146 76 L144 84 C138 88 133 83 133 79 L135 59 C137 52 143 48 150 49 C169 53 195 64 217 75 C225 79 231 86 231 96 L233 125 C227 128 222 124 218 121 Z",
  );
  d.ink(
    "tap/under",
    "M153 60 C172 65 195 76 213 85 C221 88 224 94 224 103 L225 125 L218 121 L215 94 C208 89 196 82 184 77 L157 66 C151 65 148 69 146 76 L144 84 L138 84 L140 70 C142 61 145 59 153 60 Z",
  );
  d.outlinedPath("tap/collar", "M132 75 C139 74 147 77 149 81 L148 87 C144 90 135 87 131 83 Z");
  d.outlinedPath("handle/stem", "M210 81 L211 67 L223 70 L223 87 Z");
  d.outlinedPath(
    "handle/cross",
    "M207 58 C203 54 206 50 211 53 L218 60 L225 55 C231 52 234 57 229 61 L224 64 L233 69 C239 73 236 78 231 76 L219 70 L213 76 C207 80 203 75 208 71 L212 66 L204 63 C198 61 201 55 207 58 Z",
  );
  d.outlinedPath(
    "water",
    "M136 90 C133 108 140 119 135 134 C132 146 134 157 131 167 L142 169 C141 156 143 147 141 134 C145 121 139 106 143 91 Z",
  );
  d.path(
    "splash",
    "M119 167 L126 174 L133 170 L139 176 L148 171 L154 177 M115 179 C126 186 147 187 159 181 M123 157 L119 150 M153 163 L158 157",
  );
  d.letters(
    "EVERY\nFEATURE",
    [
      [48, 176],
      [162, 241],
      [166, 279],
      [49, 218],
    ],
    "front",
    { mode: "pen" },
  );
  d.letters(
    "YOU\nNEED",
    [
      [190, 239],
      [265, 178],
      [264, 214],
      [194, 278],
    ],
    "side",
    { mode: "pen" },
  );

  return d.finish();
}

export const SINK_STUDIES = [
  {
    id: "sink-a",
    letter: "A",
    label: "Soft cartoon",
    note: "Bowed enamel, loose bubble lettering, small pools of shadow.",
    build: softCartoon,
  },
  {
    id: "sink-b",
    letter: "B",
    label: "Heavy comic",
    note: "Bent metal, large black shapes, lettering cut out of the side.",
    build: heavyComic,
  },
  {
    id: "sink-c",
    letter: "C",
    label: "Rubbery",
    note: "Bulging forms, oversized tap, a more exaggerated cartoon gesture.",
    build: rubbery,
  },
  {
    id: "sink-d",
    letter: "D",
    label: "Spare flash",
    note: "Old-fashioned tap, fewer marks, loose pen lettering.",
    build: spareFlash,
  },
].map((study) => ({
  ...study,
  settings: {
    ...REAPER_SETTINGS,
    seed: `${study.id.toUpperCase()}-028`,
    textureScale: 1.2,
    grain: 0.9,
  },
}));
