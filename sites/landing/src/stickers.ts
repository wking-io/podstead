export const wordmark = `
<svg class="wordmark-sticker" viewBox="0 0 760 230" role="img" aria-label="Podstead" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <text id="word" x="40" y="159" font-family="Die Grotesk, sans-serif" font-size="142" font-weight="900" letter-spacing="-6">Podstead</text>
    <filter id="word-shadow" x="-10%" y="-30%" width="130%" height="170%"><feDropShadow dx="0" dy="5" stdDeviation="0" flood-color="#173c35" flood-opacity=".16"/></filter>
  </defs>
  <g transform="translate(0 12) rotate(-5 380 115) skewX(-8)" stroke-linejoin="round" paint-order="stroke fill" filter="url(#word-shadow)">
    <use href="#word" transform="translate(18 20)" stroke="#fffdf5" stroke-width="23" fill="#fffdf5"/>
    <use href="#word" stroke="#fffdf5" stroke-width="23" fill="#fffdf5"/>
    <use href="#word" transform="translate(18 20)" stroke="#173c35" stroke-width="10" fill="#70bdc8"/>
    <use href="#word" transform="translate(14 15)" stroke="#173c35" stroke-width="7" fill="#70bdc8"/>
    <use href="#word" transform="translate(8 9)" stroke="#173c35" stroke-width="7" fill="#70bdc8"/>
    <use href="#word" stroke="#173c35" stroke-width="7" fill="#b7cb8c"/>
    <use href="#word" stroke="#e3eccb" stroke-width="1" fill="#b7cb8c"/>
  </g>
</svg>`;

const keyboard = Array.from({ length: 4 }, (_, row) =>
  Array.from(
    { length: 10 },
    (_, col) => `<path d="M${291 + col * 14 - row * 7} ${549 + row * 9}l10 1 -5 5 -10 -1z"/>`,
  ).join(""),
).join("");

export const listeningScene = `
<div class="listening-scene" id="listening-scene">
  <svg class="scene-svg" id="scene-svg" viewBox="0 0 560 720" aria-label="Headphones with a draggable cord and a laptop" role="group" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="sticker-shadow" x="-20%" y="-20%" width="150%" height="150%"><feDropShadow dx="1" dy="6" stdDeviation="0" flood-color="#173c35" flood-opacity=".13"/></filter>
      <path id="headband" d="M259 183C228 99 263 47 325 44C397 39 441 91 429 168L407 166C417 104 386 69 330 70C282 70 262 112 281 174Z"/>
    </defs>
    <g class="little-spark" stroke="#547665" stroke-width="3" stroke-linecap="round" fill="none" aria-hidden="true">
      <path d="M188 94l-10-11m22-1-2-14m-21 40-14-1M457 258l10 9m-20 1 1 13"/>
    </g>
    <g class="headphones" stroke="#173c35" stroke-width="4" stroke-linejoin="round" filter="url(#sticker-shadow)" aria-hidden="true">
      <use href="#headband" stroke="#fffdf5" stroke-width="20"/>
      <path d="M252 150q-14 2-10 23l12 45q4 16 19 12l28-8-19-79zM404 142q17-8 23 8l13 50q3 15-12 19l-26 5-15-76z" stroke="#fffdf5" stroke-width="19" fill="#fffdf5"/>
      <use href="#headband" fill="#3d8e9b"/>
      <path d="M260 139C249 78 282 48 327 47C382 43 423 77 428 123" stroke="#a9dce0" stroke-width="7" fill="none"/>
      <path d="M270 125C272 92 293 71 329 70C366 69 391 86 403 114L394 124C374 95 354 90 331 91C305 91 290 105 285 132Z" fill="#173c35"/>
      <path d="M252 150q-14 2-10 23l12 45q4 16 19 12l28-8-19-79z" fill="#e88c3e"/>
      <path d="M261 155l12 63" stroke="#ffd397" stroke-width="8"/>
      <rect x="272" y="142" width="34" height="88" rx="13" fill="#b7cb8c" transform="rotate(-15 289 186)"/>
      <path d="M291 156l14 55" stroke="#e2eacb" stroke-width="6"/>
      <path d="M404 142q17-8 23 8l13 50q3 15-12 19l-26 5-15-76z" fill="#3d8e9b"/>
      <rect x="382" y="144" width="35" height="84" rx="13" fill="#b7cb8c" transform="rotate(-15 399 186)"/>
      <path d="M391 159l12 51" stroke="#e2eacb" stroke-width="6"/>
      <path d="M273 229l4 16" stroke="#173c35" stroke-width="12"/>
    </g>
    <g class="laptop" stroke="#173c35" stroke-width="3.5" stroke-linejoin="round" filter="url(#sticker-shadow)" aria-hidden="true">
      <path d="M271 432q-2-13 12-11l207 27q11 1 10 14l-9 116 20 23q8 9-6 14l-184 40q-7 2-15-2l-98-45q-12-5-2-15l54-46z" fill="#fffdf5" stroke="#fffdf5" stroke-width="19"/>
      <path d="M271 432q-2-13 12-11l207 27q11 1 10 14l-9 116-231-31z" fill="#8bc0ce"/>
      <path d="M282 434l205 27-8 103-208-27z" fill="#173c35"/>
      <path d="M293 446l182 24-7 81-182-23z" fill="#b7cb8c" stroke-width="2"/>
      <path d="M296 450l176 23" stroke="#e5efcf" stroke-width="3"/>
      <g stroke-width="4" stroke-linecap="round" class="waveform">
        <path d="M321 486v15m10-21v29m10-42v56m10-39v25m10-18v16m10-29v43m10-53v62m10-45v33m10-46v60m10-41v25m10-17v11m10-23v39m10-23v12"/>
      </g>
      <path d="M260 547l231 31 20 23-188 40-116-43z" fill="#c0d8d5"/>
      <path d="M207 598v10l113 47 188-41 3-13-188 40z" fill="#659aa8"/>
      <path d="M320 641v14"/>
      <g fill="#659aa8" stroke-width="1.2">${keyboard}</g>
      <path d="M318 591l56 8-31 12-54-11z" fill="#91b9bf" stroke-width="2"/>
      <path d="M451 579l24 3" stroke="#eaf3e9" stroke-width="2"/>
      <path d="M236 613l13 5" stroke="#173c35" stroke-width="6" stroke-linecap="round"/>
      <circle cx="273" cy="625" r="3" fill="#b7cb8c" stroke="none"/>
    </g>
    <g id="socket-target" aria-hidden="true">
      <ellipse class="socket-halo" cx="243" cy="616" rx="24" ry="24" fill="none" stroke="#de7a39" stroke-width="2" stroke-dasharray="3 5"/>
      <circle cx="243" cy="616" r="8" fill="#173c35" stroke="#fffdf5" stroke-width="3"/>
      <circle cx="243" cy="616" r="3" fill="#b7cb8c"/>
    </g>
    <g id="cord" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path id="cord-border" stroke="#fffdf5" stroke-width="15"/>
      <path id="cord-ink" stroke="#173c35" stroke-width="8"/>
      <path id="cord-color" stroke="#3d8e9b" stroke-width="3"/>
      <path id="cord-hit" stroke="transparent" stroke-width="32" pointer-events="stroke"/>
    </g>
    <g id="plug" transform="translate(155 461)" stroke-linejoin="round" aria-hidden="true">
      <path d="M-8-11h16v28H5v24H-5V17h-3z" fill="#fffdf5" stroke="#fffdf5" stroke-width="12"/>
      <path d="M-4 16h8v23l-4 4-4-4z" fill="#eab16d" stroke="#173c35" stroke-width="3"/>
      <path d="M-4 28h8m-8 6h8" stroke="#173c35" stroke-width="2"/>
      <rect x="-9" y="-14" width="18" height="32" rx="5" fill="#f4a24e" stroke="#173c35" stroke-width="3"/>
      <path d="M-4-7v16" stroke="#ffd3a1" stroke-width="3" stroke-linecap="round"/>
      <circle r="30" cy="10" fill="transparent" stroke="none" id="plug-hit"/>
    </g>
    <g class="drag-note" fill="#547665" aria-hidden="true">
      <text x="35" y="556" transform="rotate(-8 35 556)" font-size="17">A little less scroll.</text>
      <text x="40" y="579" transform="rotate(-8 40 579)" font-size="17">A little more listen.</text>
      <path d="M78 529q-5-31 49-39m-12-5 13 5-8 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    </g>
  </svg>
  <div class="scene-caption">
    <span class="status-dot" aria-hidden="true"></span>
    <span id="scene-status" role="status">Drag the plug into the laptop</span>
  </div>
  <div class="audio-controls">
    <button id="listen-button" class="text-button" type="button">Or click to connect <span aria-hidden="true">↗</span></button>
    <button id="unplug-button" class="text-button" type="button" hidden>Unplug</button>
    <span id="audio-time" hidden>0:00 / 0:15</span>
  </div>
  <audio id="demo-audio" src="/audio/demo.mp3" preload="none"></audio>
</div>`;
