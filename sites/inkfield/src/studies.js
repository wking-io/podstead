import { SINK_STUDIES } from "./art/sink-studies.js";
import { SINK_REFINEMENTS } from "./art/sink-refinements.js";
import { CLOUD_STUDIES } from "./art/cloud-studies.js";
import { CLOUD_REFINEMENTS } from "./art/cloud-refinements.js";
import { CLOUD_B_STUDIES } from "./art/cloud-b-studies.js";

const collection = {
  "cloud-b-studies": {
    studies: CLOUD_B_STUDIES,
    output: "cloud-b-studies",
    reference: "the reaper",
    clouds: true,
  },
  refinements: {
    studies: SINK_REFINEMENTS,
    output: "sink-refinements",
    reference: "original D",
    clouds: false,
  },
  clouds: {
    studies: CLOUD_STUDIES,
    output: "cloud-studies",
    reference: "the reaper",
    clouds: true,
  },
  "cloud-refinements": {
    studies: CLOUD_REFINEMENTS,
    output: "cloud-refinements",
    reference: "previous A",
    clouds: true,
  },
}[document.body.dataset.round] ?? {
  studies: SINK_STUDIES,
  output: "sink-studies",
  reference: "the reaper",
  clouds: false,
};

const { studies, output, reference, clouds } = collection;

const grid = document.querySelector(".studies");

const dialog = document.querySelector("dialog");

let opener;

grid.innerHTML = studies
  .map(
    (study) => `
  <article>
    <div class="study-heading"><span class="letter">${study.letter}</span><div><h2>${study.label}</h2><p>${study.note}</p></div></div>
    <button class="open-study" data-study="${study.id}" aria-label="Compare ${study.letter}, ${study.label}, with ${reference}"><span class="art sink" style="--art: url('/outputs/${output}/${study.id}-black.png')" aria-hidden="true"></span><span class="open-label">Compare with ${reference} ↗</span></button>
    <div class="study-actions"><a href="/?scene=${study.id}">Tweak live ↗</a><a href="/outputs/${output}/${study.id}-transparent.png" download>Transparent PNG ↓</a></div>
  </article>
`,
  )
  .join("");

for (const button of document.querySelectorAll("button[data-theme]")) {
  button.addEventListener("click", () => {
    document.body.dataset.theme = button.dataset.theme;

    for (const option of document.querySelectorAll("button[data-theme]"))
      {option.setAttribute("aria-pressed", String(option === button));}
  });
}

for (const button of document.querySelectorAll("[data-study]")) {
  button.addEventListener("click", () => {
    const study = studies.find((item) => item.id === button.dataset.study);
    opener = button;
    document.querySelector("#detail-title").textContent =
      `${study.letter} / ${study.label}`;
    const art = document.querySelector(".detail-sink");
    art.style.setProperty(
      "--art",
      `url('/outputs/${output}/${study.id}-black.png')`,
    );
    art.setAttribute(
      "aria-label",
      clouds
        ? `${study.label}: ${study.note} Lettering reads Your podcast, your control.`
        : `${study.label} kitchen sink with Every Feature on the front and You Need on the side, with running water`,
    );
    document.querySelector("#detail-workbench").href = `/?scene=${study.id}`;
    document.querySelector("#detail-download").href =
      `/outputs/${output}/${study.id}-transparent.png`;
    dialog.showModal();
  });
}

document
  .querySelector("#close-detail")
  .addEventListener("click", () => dialog.close());

dialog.addEventListener("close", () => opener?.focus());
