import { AGENT_STUDIES } from "./art/agent-studies.js";

const grid = document.querySelector(".studies");

const dialog = document.querySelector("dialog");

let opener;

grid.innerHTML = AGENT_STUDIES.map(
  (study) => `
  <article>
    <div class="study-heading"><span class="letter">${study.letter}</span><div><h2>${study.label}</h2><p>${study.note}</p></div></div>
    <button class="open-study" data-study="${study.id}" aria-label="Compare ${study.letter}, ${study.label}, with the reaper"><span class="art sink" style="--art: url('/outputs/agent-studies/${study.id}-black.png')" aria-hidden="true"></span><span class="open-label">View with the reaper ↗</span></button>
    <div class="study-actions"><a href="/?scene=${study.id}">Tweak live ↗</a><a href="/outputs/agent-studies/${study.id}-transparent.png" download>Transparent PNG ↓</a></div>
  </article>
`,
).join("");

for (const button of document.querySelectorAll("button[data-theme]")) {
  button.addEventListener("click", () => {
    document.body.dataset.theme = button.dataset.theme;

    for (const option of document.querySelectorAll("button[data-theme]"))
      {option.setAttribute("aria-pressed", String(option === button));}
  });
}

for (const button of document.querySelectorAll("[data-study]")) {
  button.addEventListener("click", () => {
    const study = AGENT_STUDIES.find(
      (item) => item.id === button.dataset.study,
    );

    opener = button;
    document.querySelector("#detail-title").textContent =
      `${study.letter} / ${study.label}`;
    const art = document.querySelector(".detail-sink");
    art.style.setProperty(
      "--art",
      `url('/outputs/agent-studies/${study.id}-black.png')`,
    );
    art.setAttribute(
      "aria-label",
      `${study.label}, a retro robot with hand-drawn Agent First lettering`,
    );
    document.querySelector("#detail-workbench").href = `/?scene=${study.id}`;
    document.querySelector("#detail-download").href =
      `/outputs/agent-studies/${study.id}-transparent.png`;
    dialog.showModal();
  });
}

document
  .querySelector("#close-detail")
  .addEventListener("click", () => dialog.close());

dialog.addEventListener("close", () => opener?.focus());
