import { DryDrawing } from "./dry-drawing.js";
import { controlLettering } from "./control-lettering.js";

const BODY =
  "M85 99 C79 81 87 62 106 59 C119 55 134 61 140 72 C146 57 166 52 183 59 C197 65 204 78 201 91 C219 90 231 102 231 115 C249 120 255 137 249 150 C262 162 254 180 240 187 C240 205 222 217 205 212 C194 225 175 222 165 216 C153 225 132 219 127 211 C112 216 98 207 95 194 C78 195 67 184 70 169 C53 160 54 143 67 133 C60 116 69 103 85 99 Z";

function stance(d) {
  d.shape(
    "legs/back",
    "M130 202 L146 208 C142 225 134 238 125 249 L113 243 C123 227 128 216 130 202 Z",
  );
  d.ink(
    "legs/back-under",
    "M139 205 L146 208 C142 225 134 238 125 249 L120 246 C131 228 137 218 139 205 Z",
  );
  d.shape(
    "legs/front",
    "M190 204 L208 199 C209 212 220 226 232 234 L225 243 C208 236 195 222 190 204 Z",
  );
  d.ink(
    "legs/front-under",
    "M190 204 L196 203 C204 223 216 231 229 238 L225 243 C208 236 195 222 190 204 Z",
  );
  d.shape(
    "shoes/back",
    "M116 237 C126 232 136 239 136 247 L143 255 C132 263 112 265 96 260 C91 255 94 253 105 250 L108 243 Z",
  );
  d.ink(
    "shoes/back-upper",
    "M116 237 C126 232 136 239 136 247 L140 251 C129 257 111 260 96 257 C97 253 100 252 105 250 L108 243 Z",
  );
  d.path(
    "shoes/back-cap",
    "M98 254 C106 253 112 255 114 258",
    "stroke",
    "paper",
  );
  d.shape(
    "shoes/front",
    "M222 232 C233 229 247 237 251 242 L269 244 C277 244 281 250 279 256 C268 266 244 263 229 254 L216 244 C215 240 218 235 222 232 Z",
  );
  d.ink(
    "shoes/front-upper",
    "M222 232 C233 229 247 237 251 242 L269 244 C275 244 278 248 279 252 C269 259 249 258 231 249 L216 242 C216 238 218 235 222 232 Z",
  );
  d.path(
    "shoes/front-toe",
    "M253 246 C263 246 271 249 275 253 C269 256 263 256 257 254 Z",
    "fill",
    "paper",
  );
  d.path(
    "shoes/laces",
    "M230 238 L237 243 M237 238 L245 244",
    "stroke",
    "paper",
  );
}

function headphoneBand(d) {
  d.shape(
    "headphones/band",
    "M70 127 L65 106 C53 73 69 44 104 35 C151 23 204 40 224 72 C234 90 235 109 233 132 L226 132 C229 109 224 91 218 80 C198 52 149 40 108 43 C78 49 62 72 77 101 L81 123 Z",
  );
  d.ink(
    "headphones/band-inner",
    "M70 127 L65 106 C57 86 61 66 69 56 C61 73 66 90 77 101 L81 123 Z",
  );
  d.ink(
    "headphones/band-right",
    "M190 44 C205 50 216 60 224 72 C234 90 235 109 233 132 L228 132 C233 93 220 65 190 44 Z",
  );
  d.shape("headphones/back-slider", "M222 103 L236 104 L236 128 L224 128 Z");
}

function farHeadphone(d) {
  d.ink(
    "headphones/back-pad",
    "M231 116 C241 113 251 121 253 133 L254 151 C253 162 247 167 239 166 C230 163 226 153 226 143 C225 131 225 120 231 116 Z",
  );
  d.path(
    "headphones/back-foam-seam",
    "M240 122 C247 133 249 149 244 160",
    "stroke",
    "paper",
  );
}

function cloudVolume(d) {
  d.shape("cloud/body", BODY);
  d.ink(
    "cloud/shadow",
    "M85 99 C79 81 87 62 106 59 C89 64 85 83 95 95 C101 100 104 103 102 109 C83 111 79 128 89 138 C73 141 74 160 87 165 C80 181 98 188 111 184 C108 202 129 207 140 198 C151 213 171 210 180 203 C190 217 212 212 219 203 C233 206 242 195 240 187 C240 205 222 217 205 212 C194 225 175 222 165 216 C153 225 132 219 127 211 C112 216 98 207 95 194 C78 195 67 184 70 169 C53 160 54 143 67 133 C60 116 69 103 85 99 Z",
  );
  d.path("cloud/crown-fold", "M140 72 C143 79 141 83 137 87");
  d.path("cloud/front-fold", "M201 91 C197 95 196 99 197 103");
  d.path("cloud/temple", "M231 115 C227 116 224 119 224 124");
  d.shape(
    "face/left-eye",
    "M141 131 C149 124 160 126 168 132 L165 144 C155 148 147 144 142 138 Z",
  );
  d.ink(
    "face/left-lid",
    "M141 131 C149 124 160 126 168 132 L165 136 C155 132 148 134 144 139 Z",
  );
  d.oval("face/left-pupil", 158, 138, 2.5, 5, { fill: true, angle: 0.12 });
  d.shape(
    "face/right-eye",
    "M183 129 C190 124 200 122 206 127 L205 138 C197 144 189 142 185 139 Z",
  );
  d.ink(
    "face/right-lid",
    "M183 129 C190 124 200 122 206 127 L204 131 C197 128 190 131 185 134 Z",
  );
  d.oval("face/right-pupil", 199, 134, 2.4, 4.6, { fill: true, angle: 0.1 });
  d.path("face/nose", "M179 132 L176 142 L183 144");
  d.ink(
    "face/mouth",
    "M175 147 C183 153 195 149 201 142 C198 151 186 156 179 154 Z",
  );
  d.path("face/mouth-corner", "M173 145 L178 148");
}

function nearHeadphone(d) {
  d.shape("headphones/near-slider", "M67 104 L63 89 L74 85 L82 103 Z");
  d.ink("headphones/near-slider-shadow", "M63 89 L67 88 L75 106 L69 108 Z");
  d.group({ x: 79, y: 133, rotation: -0.22 }, (pad) => {
    pad.ink(
      "headphones/near-foam",
      "M-16 -27 C-8 -35 8 -34 18 -25 C25 -14 26 10 18 25 C10 34 -4 33 -14 27 C-24 16 -26 -13 -16 -27 Z",
    );
    pad.shape(
      "headphones/near-shell",
      "M-20 -23 C-16 -27 -8 -26 -5 -20 C1 -10 4 10 0 21 C-2 28 -9 29 -15 25 C-23 20 -28 -13 -20 -23 Z",
    );
    pad.ink(
      "headphones/near-shell-under",
      "M-20 -23 C-23 -7 -20 15 -13 23 L-8 28 C-12 28 -16 25 -19 21 C-26 10 -28 -13 -20 -23 Z",
    );
    pad.path(
      "headphones/foam-seam",
      "M10 -23 C19 -14 21 11 12 24",
      "stroke",
      "paper",
    );
    pad.oval("headphones/rivet", -12, -15, 1.4, 1.4, { fill: true });
  });
}

function arms(d) {
  d.shape(
    "arms/back",
    "M93 175 C70 176 52 191 57 207 C61 222 78 229 96 224 L100 214 C80 214 68 207 69 201 C70 194 83 190 96 188 Z",
  );
  d.ink(
    "arms/back-shadow",
    "M58 202 C61 217 78 222 97 219 L96 224 C78 229 61 222 57 207 Z",
  );
  d.shape(
    "arms/raised",
    "M222 185 C243 187 263 171 267 152 L257 148 C251 165 237 173 227 173 Z",
  );
  d.ink(
    "arms/raised-shadow",
    "M224 179 C242 182 259 166 262 151 L267 152 C263 171 243 187 222 185 Z",
  );
  d.shape(
    "hand/raised-cuff",
    "M251 156 L257 148 L270 155 L267 164 C260 165 256 161 251 156 Z",
  );
  d.ink(
    "hand/raised-cuff-under",
    "M251 156 C258 159 262 159 269 158 L267 164 C260 165 256 161 251 156 Z",
  );
  d.shape(
    "hand/raised",
    "M258 160 C251 159 247 153 246 147 L241 140 C237 137 237 131 241 130 C245 129 248 134 251 137 L248 127 C246 123 241 124 237 125 C231 126 229 121 233 117 C240 112 249 113 254 118 L258 125 C256 118 250 113 247 111 C242 108 244 103 248 104 C258 106 264 114 267 124 L271 137 C274 146 266 157 258 160 Z",
  );
  d.path("hand/raised-palm", "M251 137 C258 138 263 145 260 151");
  d.ink(
    "hand/raised-under",
    "M245 146 C250 155 255 157 261 157 L265 161 C258 162 250 158 247 153 Z",
  );
}

export function cassetteDeck(
  d,
  placement = { x: 95, y: 181, rotation: -0.18 },
) {
  d.group(placement, (tape) => {
    tape.shape("player/top", "M0 0 L10 -7 L94 -7 L84 0 Z");
    tape.shape(
      "player/buttons",
      "M12 -2 L12 -10 L23 -10 L23 -2 M29 -2 L29 -10 L40 -10 L40 -2 M46 -2 L46 -10 L57 -10 L57 -2",
    );
    tape.ink("player/side", "M84 0 L94 -7 L94 56 L84 63 Z");
    tape.shape("player/face", "M0 0 L84 0 L84 63 L0 63 Z");
    tape.ink("player/base", "M0 57 C27 58 57 57 84 57 L84 63 L0 63 Z");
    tape.shape("player/window", "M9 9 L73 9 L74 43 L9 44 Z");
    tape.ink("player/cassette", "M13 13 L69 13 L70 40 L13 40 Z");
    tape.path("player/tape-bridge", "M28 28 L55 28", "stroke", "paper");
    tape.oval("player/reel-left", 28, 26, 8, 8, { fill: true, color: "paper" });
    tape.oval("player/reel-right", 55, 26, 8, 8, {
      fill: true,
      color: "paper",
    });
    tape.oval("player/hub-left", 28, 26, 2.5, 2.5, { fill: true });
    tape.oval("player/hub-right", 55, 26, 2.5, 2.5, { fill: true });
    tape.path(
      "player/tape-guide",
      "M27 35 L53 35 L58 40 L22 40 Z",
      "fill",
      "paper",
    );
    tape.path("player/nameplate", "M13 50 L43 50");
    tape.ink("player/play", "M55 47 L62 50 L55 54 Z");
    tape.path("player/stop", "M67 48 L72 48 L72 53 L67 53 Z");
    tape.shape("player/jack", "M79 0 L79 -8 L84 -8 L84 0 Z");
    tape.ink("player/side-key", "M88 12 L92 9 L92 20 L88 23 Z");
  });
}

function cassettePlayer(d) {
  cassetteDeck(d);
  d.shape(
    "hand/holding",
    "M84 213 C79 205 84 198 90 199 L96 207 L98 197 C100 191 104 193 105 198 L106 210 L117 205 C125 202 128 207 121 211 L113 216 L125 213 C132 211 134 216 128 220 L116 225 L125 223 C132 224 130 229 122 232 L103 238 C92 239 83 232 82 219 Z",
  );
  d.path("hand/holding-fold", "M96 211 C102 213 105 219 103 225");
  d.ink(
    "hand/holding-under",
    "M82 219 C87 229 94 233 104 234 L116 231 L103 238 C92 239 83 232 82 219 Z",
  );
}

export function listeningCloud() {
  const d = new DryDrawing("cloud-walkman");
  d.group({ x: 10, y: -10, scale: 0.94 }, (figure) => {
    figure.path(
      "headphones/cord",
      "M244 155 C268 173 284 205 274 231 C264 255 240 273 213 268 C195 265 186 247 184 224 L175 159",
    );
    stance(figure);
    headphoneBand(figure);
    cloudVolume(figure);
    farHeadphone(figure);
    nearHeadphone(figure);
    arms(figure);
    cassettePlayer(figure);
    figure.ink(
      "flash/star",
      "M41 164 L45 175 L58 172 L50 182 L58 193 L44 188 L36 201 L36 186 L22 182 L36 178 Z",
    );
    figure.oval("flash/dot", 31, 161, 1.7, 1.7, { fill: true });
    figure.path("sound/marks", "M252 77 L261 69 M256 89 L269 85");
  });
  controlLettering(d);

  return d.finish();
}

export { stance, headphoneBand, cloudVolume, farHeadphone, nearHeadphone };
