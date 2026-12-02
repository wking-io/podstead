export const CONCEPTS = [
  {
    id: "01",
    name: "Industrial terminal",
    note: "Deep casing, articulated clamps, and lettering wrapped in cable.",
  },
  {
    id: "02",
    name: "Longwave",
    note: "A slouching, long-limbed character with a heavy screen head.",
  },
  {
    id: "03",
    name: "Hardcase",
    note: "A compact angular machine leaning into oversized lowercase lettering.",
  },
  {
    id: "04",
    name: "Signal rig",
    note: "A suspended screen between support rails, closest to the reference.",
  },
];

const grid = document.querySelector(".studies");

const dialog = document.querySelector("dialog");

const imagePath = (id) =>
  `/outputs/agent-round-two/agent-${id}-transparent.png`;

let opener;

grid.innerHTML = CONCEPTS.map(
  (concept) => `
  <article>
    <div class="study-heading"><span class="letter">${concept.id}</span><div><h2>${concept.name}</h2><p>${concept.note}</p></div></div>
    <button class="open-study" data-study="${concept.id}" aria-label="Open ${concept.id}, ${concept.name}"><span class="art sink" style="--art: url('${imagePath(concept.id)}')" aria-hidden="true"></span><span class="open-label">View with the reaper ↗</span></button>
    <div class="study-actions"><a href="${imagePath(concept.id)}" download>Transparent PNG ↓</a></div>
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
    const concept = CONCEPTS.find((item) => item.id === button.dataset.study);
    opener = button;
    document.querySelector("#detail-title").textContent =
      `${concept.id} / ${concept.name}`;
    const art = document.querySelector(".detail-sink");
    art.style.setProperty("--art", `url('${imagePath(concept.id)}')`);
    art.setAttribute(
      "aria-label",
      `${concept.name}, a robot with Agent First lettering`,
    );
    document.querySelector("#detail-download").href = imagePath(concept.id);
    dialog.showModal();
  });
}

document
  .querySelector("#close-detail")
  .addEventListener("click", () => dialog.close());

dialog.addEventListener("close", () => opener?.focus());
