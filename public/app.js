import {
  initialNavigation,
  transitionNavigation,
  transitionMutation,
  transitionTransfer,
  transitionAuthentication,
  transitionMetadata,
} from "./studio-state.js";

const $ = (selector, parent = document) => parent.querySelector(selector);

const esc = (value) =>
  String(value ?? "").replaceAll(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

let authentication = {
  phase: "loading",
  session: { mode: "access", configured: true, user: null },
};

let metadata = { phase: "idle", attempt: 0 };

let shows = [],
  showNext = null,
  total = 0,
  categories = [],
  editing = null,
  toastTimer;

let navigation = initialNavigation;

let mutation = { phase: "idle" };

const page = () => navigation.page;

const busy = () => mutation.phase === "working";

function navigate(event) {
  const next = transitionNavigation(navigation, event);
  const changed = next !== navigation;
  navigation = next;

  return changed;
}

function toast(message, error = false) {
  const t = $("#toast");
  t.textContent = message;
  t.className = error ? "error" : "";
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), error ? 12_000 : 5000);
}

async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    redirect: "manual",
    headers: {
      "X-Requested-With": "XMLHttpRequest",
      ...options.headers,
    },
  });

  if (
    response.status === 401 ||
    response.type === "opaqueredirect" ||
    (response.status !== 204 && !response.headers.get("Content-Type")?.includes("application/json"))
  ) {
    showLogin();
    throw new Error("Your session has ended. Sign in again to continue.");
  }

  const data = response.status === 204 ? null : await response.json();

  if (!response.ok) {
    if (response.status === 401) {
      showLogin();
    }

    throw new Error(data?.error ?? "Request failed");
  }

  return data;
}

const jsonOptions = (method, data) => ({
  method,
  body: JSON.stringify(data),
  headers: { "Content-Type": "application/json" },
});

function showLogin() {
  authentication = transitionAuthentication(authentication, { type: "expired" });
  navigate({ type: "signed-out" });
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  $("#studio").hidden = true;
  $("#login").hidden = false;
  $("#access-login").disabled = !authentication.session.configured;
  $("#login-help").textContent = !authentication.session.configured
    ? "This studio’s sign-in needs to be configured. Ask the installation owner to finish setup."
    : "Sign in with the account approved for this studio.";
}

$("#access-login").onclick = () => location.reload();

function handle(task) {
  return (...args) => {
    void (async () => {
      try {
        await task(...args);
      } catch (error) {
        toast(error instanceof Error ? error.message : "Operation failed.", true);
      }
    })();
  };
}

const initials = (title) =>
  title
    .split(/[\s-]+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? "")
    .join("");

const state = (e) =>
  e.status === "draft" ? "draft" : Date.parse(e.publishAt) > Date.now() ? "scheduled" : "live";

const date = (value) =>
  value
    ? new Date(value).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

const showUrl = (file) => `${page().snapshot.publicBaseUrl}/shows/${page().slug}/${file}`;

function nav() {
  $("#show-count").textContent = total;
  $("#show-nav").innerHTML = shows
    .map(
      (s) =>
        `<button class="show-link ${page().slug === s.slug ? "active" : ""}" data-show="${esc(s.slug)}"><span></span>${esc(s.slug)}</button>`,
    )
    .join("");
  $("#more-shows").hidden = !showNext;
  $("#all-shows").classList.toggle("active", !page().slug);
}

async function loadShows(more = false) {
  const data = await api(
    `/shows${more && showNext ? `?after=${encodeURIComponent(showNext)}` : ""}`,
  );

  shows = more ? [...shows, ...data.items] : data.items;
  showNext = data.next;
  total = data.total;
  categories = data.categories;
  nav();
}

function wave() {
  return `<div class="wave" aria-hidden="true">${Array.from({ length: 12 }, () => "<i></i>").join("")}</div>`;
}

async function home() {
  navigate({ type: "home" });
  const attempt = navigation.revision;
  nav();
  $("#breadcrumb").innerHTML = "Workspace <span>/</span> All podcasts";
  $("#content").innerHTML =
    `<div class="page-heading"><div><span class="eyebrow">YOUR INDEPENDENT STUDIO</span><h1>A home for every story.</h1><p>Make something worth listening to. We’ll handle the hosting.</p></div><button class="primary" data-action="create">+ New podcast</button></div><section class="hero"><div><span class="hero-tag">YOUR VOICE, YOUR RULES</span><h2>Small overhead.<br>Room for your next big idea.</h2><p>Every podcast, in one place. Your audio and feeds live in your Cloudflare account, with no per-show subscription.</p></div>${wave()}</section><div class="section-heading"><h2>Your podcasts <span class="pill">${total}</span></h2><small>Built on your own terms</small></div><div id="cards" class="cards">${shows.map((s) => `<button class="show-card" data-show="${esc(s.slug)}"><div class="cover">${esc(initials(s.slug))}</div><h3>${esc(s.slug)}</h3><p class="card-description">Open your podcast studio</p><div class="card-meta"><span>Created ${date(s.createdAt)}</span><span>Manage ↗</span></div></button>`).join("")}</div>${!shows.length ? '<div class="empty"><span class="empty-icon">◉</span><h3>Your first story starts here.</h3><p>Create a podcast, add your artwork, and upload an episode.</p><button class="primary" data-action="create">Create your first podcast ↗</button></div>' : ""}${showNext ? '<button class="secondary load-more" data-action="more-shows">Load more podcasts</button>' : ""}`;
  // Load only the visible page; there is no global query across every podcast.
  await Promise.all(
    shows.map(async (s) => {
      try {
        const data = await api(`/shows/${s.slug}`);

        if (navigation.revision !== attempt) {
          return;
        }

        const card = $(`#cards [data-show="${s.slug}"]`);

        if (!card) {
          return;
        }

        $("h3", card).textContent = data.show.title;
        $(".card-description", card).textContent =
          data.show.description || "Add your details and make this podcast yours.";
        $(".card-meta", card).innerHTML =
          `<span>${data.stats.total} episodes · ${data.stats.live} published</span><span>Manage ↗</span>`;
      } catch {
        /* Keep the navigable card if one podcast is temporarily unavailable. */
      }
    }),
  );
}

async function openShow(slug, more = false) {
  navigate({ type: "show-requested", slug, more });
  const attempt = navigation.revision;

  try {
    const data = await api(
      `/shows/${slug}${more && page().snapshot?.next ? `?after=${encodeURIComponent(page().snapshot.next)}` : ""}`,
    );

    if (navigate({ type: "show-loaded", attempt, data })) {
      nav();
      renderShow();
    }
  } catch (error) {
    navigate({ type: "load-failed", attempt });
    throw error;
  }
}

function episodeStatus(episode) {
  if (state(episode) === "draft") {
    return episode.source === "agent" && !episode.approvedAt ? "Needs review" : "Draft";
  }

  return state(episode) === "live" ? "Published" : "Scheduled";
}

function renderShow() {
  const { show, stats, publication, readiness } = page().snapshot;
  $("#breadcrumb").innerHTML = `Workspace <span>/</span> ${esc(show.title)}`;
  $("#content").innerHTML =
    `<div class="page-heading"><div><span class="eyebrow">YOUR PODCAST</span><h1>${esc(show.title)}</h1><p>${esc(show.description.slice(0, 140) || "A new home for your voice.")}</p></div><div class="actions"><button class="secondary" data-action="distribution">Distribution</button><a class="secondary" href="/task/index.html?view=show-setup&amp;slug=${esc(page().slug)}">Show task ↗</a><button class="secondary" data-action="settings">Settings</button><button class="primary" data-action="episode">+ New episode</button></div></div><div class="actions"><a class="secondary" target="_blank" rel="noopener" href="${esc(showUrl("index.html"))}">Listening page ↗</a><a class="secondary" target="_blank" rel="noopener" href="${esc(showUrl("feed.xml"))}">RSS feed ↗</a><button class="secondary" data-action="copy-feed">Copy feed URL</button></div>${readiness.length ? `<div class="notice"><strong>Before your first release</strong> · ${esc(readiness.join(" · "))}. <button class="quiet" data-action="settings">Open settings ↗</button></div>` : ""}<div class="stats"><div class="stat"><small>Total episodes</small><strong>${stats.total}</strong></div><div class="stat"><small>Published</small><strong>${stats.live}</strong></div><div class="stat"><small>Scheduled</small><strong>${stats.scheduled}</strong></div></div><div class="publication"><span class="dot"></span><span>${esc(publication.error || (publication.publishedRevision < publication.revision ? "Publication queued. Refresh in a few moments." : publication.lastPublishedAt ? `Feed updated ${new Date(publication.lastPublishedAt).toLocaleString()}` : "Prepare and publish a release to make this show public."))}</span><button class="quiet" data-action="refresh">Refresh ↻</button><button class="quiet" data-action="republish">Rebuild feed</button></div><div class="section-heading"><h2>Episode library</h2><small>Your stories, on your schedule</small></div>${
      page().episodes.length
        ? `<div class="table-wrap"><table><thead><tr><th>EPISODE</th><th>STATUS</th><th>PUBLICATION</th><th>DURATION</th><th></th></tr></thead><tbody>${[
            ...page().episodes,
          ]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map(
              (e) =>
                `<tr><td><span class="episode-icon">▷</span>${esc(e.title)}</td><td><span class="pill ${state(e)}">${episodeStatus(e)}</span></td><td>${date(e.publishAt)}</td><td>${Math.floor(e.duration / 60)}:${String(e.duration % 60).padStart(2, "0")}</td><td><a href="/task/index.html?view=episode-review&amp;slug=${esc(page().slug)}&amp;id=${e.id}">Review task ↗</a> <button data-edit="${e.id}">${e.source === "agent" && !e.approvedAt ? "Review ↗" : "Edit ↗"}</button></td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : '<div class="empty"><span class="empty-icon">◉</span><h3>Let’s hear what you have to say.</h3><p>Upload audio, write your show notes, and publish when you’re ready.</p><button class="primary" data-action="episode">Add your first episode ↗</button></div>'
    }${page().snapshot.next ? '<button class="secondary load-more" data-action="more-episodes">Load more episodes</button>' : ""}`;
}

const distributionStatuses = {
  not_submitted: "Not submitted",
  submitted: "Submitted · awaiting listing",
  listed: "Listed",
  needs_attention: "Needs attention",
};

function providerActions(provider, ready, pending, changedFeed) {
  const r = provider.record;

  switch (provider.mode) {
    case "automatic":
      return `<div class="actions"><button type="button" class="primary" data-directory-action="submit" data-provider="${provider.id}" ${!ready || pending || changedFeed || ["submitted", "listed"].includes(r.status) ? "disabled" : ""}>Submit to Podcast Index</button><button type="button" class="secondary" data-directory-action="check" data-provider="${provider.id}" ${pending || changedFeed ? "disabled" : ""}>Check listing</button></div>`;
    case "guided":
      return `<div class="actions">${ready ? `<a class="primary" target="_blank" rel="noopener noreferrer" href="${esc(provider.submitUrl)}">Continue to ${esc(provider.name)} ↗</a>` : '<button type="button" class="secondary" disabled>Complete readiness checks first</button>'}</div>`;
    default:
      return `<p class="notice">Optional automatic integration · setup required</p><a class="secondary" target="_blank" rel="noopener noreferrer" href="${esc(provider.submitUrl)}">Open Podcast Index ↗</a>`;
  }
}

function providerNotices(r, pending, expired, changedFeed) {
  return `${pending ? '<p class="notice">A request is in progress. Refresh in a moment.</p>' : ""}${expired ? '<p class="notice">The previous request was interrupted. Check listing before retrying submission.</p>' : ""}${changedFeed ? '<p class="notice">Your RSS address changed. Update your existing listing with the provider, then save the status here.</p>' : ""}${r.lastError ? `<p class="notice" role="status">${esc(r.lastError)}</p>` : ""}`;
}

async function openDistribution() {
  const slug = page().slug;
  navigate({ type: "distribution-requested", slug });
  const attempt = navigation.revision;
  let data;

  try {
    data = await api(`/shows/${slug}/distribution`);
  } catch (error) {
    navigate({ type: "load-failed", attempt });
    throw error;
  }

  if (!navigate({ type: "distribution-loaded", attempt, data })) {
    return;
  }

  $("#breadcrumb").innerHTML =
    `Workspace <span>/</span> ${esc(data.title)} <span>/</span> Distribution`;
  $("#content").innerHTML = `
    <div class="page-heading"><div><span class="eyebrow">REACH YOUR LISTENERS</span><h1>Distribution</h1><p>${esc(data.title)} · One feed, wherever people listen.</p></div><button class="secondary" data-action="episodes">Back to episodes</button></div>
    <section class="distribution-feed"><div><span class="eyebrow">YOUR PODCAST RSS FEED</span><p class="feed-address">${esc(data.feedUrl)}</p><p>Verification emails go to <strong>${esc(data.ownerEmail || "the owner email in Settings")}</strong>.</p></div><div class="actions"><button class="primary" data-action="copy-distribution-feed">Copy feed URL</button><a class="secondary" href="${esc(data.feedUrl)}" target="_blank" rel="noopener noreferrer">Open feed ↗</a></div></section>
    <section class="readiness-panel"><div class="section-heading"><h2>${data.ready ? "Ready to start submission" : "Get your feed ready"}</h2><button class="secondary" data-action="distribution">Refresh checks</button></div><ul class="readiness-list">${data.checks.map((c) => `<li class="${c.passed ? "passed" : "incomplete"}"><span aria-hidden="true">${c.passed ? "✓" : "○"}</span><div><strong>${esc(c.label)}</strong><p>${esc(c.detail)}</p></div></li>`).join("")}</ul><p class="distribution-scope">${esc(data.scope)}</p><div class="actions"><button class="quiet" data-action="settings">Edit show settings</button><button class="quiet" data-action="republish">Rebuild feed</button></div></section>
    <div class="section-heading"><h2>Listening directories</h2><small>Submit each show once</small></div>
    <p class="distribution-intro">Opening a submission page does not submit your podcast. Finish the provider’s steps, then save your status here. If the show is already listed, claim or update it instead of creating a duplicate.</p>
    <div class="distribution-grid">${data.providers
      .map((provider) => {
        const r = provider.record;
        const pending = r.pendingUntil && r.pendingUntil > Date.now();
        const expired = r.pendingUntil && !pending;
        const changedFeed = r.feedUrl && r.feedUrl !== data.feedUrl;

        const evidence =
          r.source === "api"
            ? r.status === "listed" && r.checkedAt
              ? "Listing confirmed by Podcast Index"
              : "Podcast Index accepted this feed; indexing may still be pending"
            : "Owner-reported status · not independently verified";

        const action = providerActions(provider, data.ready, pending, changedFeed);

        return `<section class="directory-card" data-directory="${provider.id}"><div class="directory-heading"><h3>${esc(provider.name)}</h3><span class="pill ${r.status === "listed" ? "live" : "draft"}">${esc(distributionStatuses[r.status])}</span></div><small class="directory-mode">${{ automatic: "Automatic submission available", guided: "Owner sign-in required", setup_required: "Optional API integration" }[provider.mode]}</small><ol>${provider.instructions.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>${action}<p><a class="directory-help" target="_blank" rel="noopener noreferrer" href="${esc(provider.helpUrl)}">Provider instructions ↗</a></p>${providerNotices(r, pending, expired, changedFeed)}<form data-distribution-form="${provider.id}"><label>Directory status<select name="status">${Object.entries(
          distributionStatuses,
        )
          .map(
            ([value, label]) =>
              `<option value="${value}" ${value === r.status ? "selected" : ""}>${label}</option>`,
          )
          .join(
            "",
          )}</select></label><label>Podcast listening link<input name="listingUrl" type="url" maxlength="2048" placeholder="https://…" value="${esc(r.listingUrl)}" /></label><label>Notes<textarea name="notes" rows="2" maxlength="2000" placeholder="Verification completed, waiting for review…">${esc(r.notes)}</textarea></label><div class="directory-save"><button class="secondary" type="submit">Save status</button>${r.listingUrl ? `<a target="_blank" rel="noopener noreferrer" href="${esc(r.listingUrl)}">View listing ↗</a>` : ""}</div></form><p class="status-evidence">${r.revision ? `${esc(evidence)} · ${esc(new Date(r.checkedAt ?? r.updatedAt).toLocaleString())}` : "No submission recorded yet."}</p></section>`;
      })
      .join("")}</div>`;
}

document.addEventListener(
  "submit",
  handle(async (event) => {
    const form = event.target.closest("[data-distribution-form]");

    if (!form) {
      return;
    }

    event.preventDefault();
    const provider = form.dataset.distributionForm;
    const current = page().distribution.providers.find((p) => p.id === provider).record;
    const slug = page().slug;
    await withBusy(form, async () => {
      await api(
        `/shows/${slug}/distribution/${provider}`,
        jsonOptions("PUT", {
          record: Object.fromEntries(new FormData(form)),
          revision: current.revision,
        }),
      );

      if (page().slug === slug && page().distribution) {
        await openDistribution();
      }

      toast("Directory status saved. This does not submit or change the provider’s listing.");
    });
  }),
);

document.addEventListener(
  "click",
  handle(async (event) => {
    const button = event.target.closest("[data-directory-action]");

    if (!button || button.disabled) {
      return;
    }

    const slug = page().slug,
      provider = button.dataset.provider,
      action = button.dataset.directoryAction;

    const current = page().distribution.providers.find((p) => p.id === provider).record;
    await withBusy(button.closest(".directory-card"), async () => {
      const result = await api(
        `/shows/${slug}/distribution/${provider}/${action}`,
        jsonOptions("POST", { revision: current.revision }),
      );

      if (page().slug === slug && page().distribution) {
        await openDistribution();
      }

      toast(
        result.lastError ||
          (result.source === "api" && result.status === "listed"
            ? "Listing confirmed by Podcast Index."
            : result.source === "api" && result.status === "submitted"
              ? "Feed accepted by Podcast Index. Check listing after indexing."
              : "Your latest saved directory status has been kept."),
        !!result.lastError,
      );
    });
  }),
);

function setField(form, key, value) {
  const f = form.elements.namedItem(key);

  if (!f) {
    return;
  }

  if (f.type === "checkbox") {
    f.checked = !!value;
  } else {
    f.value = value ?? "";
  }
}

function resetProgress(form) {
  $("progress", form).hidden = true;
  $(".upload-status", form).textContent = "";
}

function settings() {
  const form = $("#settings-form");
  form.reset();
  resetProgress(form);
  form.elements.category.innerHTML = categories.map((c) => `<option>${esc(c)}</option>`).join("");

  for (const [k, v] of Object.entries(page().snapshot.show)) {
    setField(form, k, v);
  }

  $("#cover-status").textContent = page().snapshot.show.cover
    ? "Artwork saved. Upload a new image to replace it. Square JPG or PNG, 1400–3000 px."
    : "Square JPG or PNG, 1400–3000 px. Up to 10 MiB.";
  $("#settings-dialog").showModal();
}

function localTime(iso) {
  const d = new Date(iso);

  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function episode(id) {
  editing = page().episodes.find((e) => e.id === id) ?? {
    id: crypto.randomUUID(),
    revision: 0,
    duration: 0,
    status: "draft",
    type: "full",
    audio: null,
  };
  const form = $("#episode-form");
  form.reset();
  resetProgress(form);

  for (const [k, v] of Object.entries(editing)) {
    setField(form, k, v);
  }

  setField(form, "publishAt", localTime(editing.publishAt ?? new Date().toISOString()));
  $("#episode-heading").textContent = editing.revision ? "Edit episode" : "New episode";
  $("#audio-status").textContent = editing.audio
    ? `Saved audio · ${(editing.audio.bytes / 1024 ** 2).toFixed(1)} MiB. Upload to replace.`
    : "MP3 or M4A, up to 2 GiB. Files upload in retryable chunks.";
  const pendingReview = editing.source === "agent" && !editing.approvedAt;
  $("#review-notice").hidden = !pendingReview;

  if (pendingReview) {
    $("#episode-heading").textContent = "Review agent draft";
  }

  const preview = $("#audio-preview");
  preview.hidden = !editing.audio;

  if (editing.audio) {
    preview.src = `/api/shows/${page().slug}/episodes/${editing.id}/audio`;
  } else {
    preview.removeAttribute("src");
  }

  updateEpisodeAction();
  $("#episode-dialog").showModal();
}

function updateEpisodeAction() {
  const status = $("#episode-form").elements.status.value;
  const pending = editing?.source === "agent" && !editing.approvedAt;
  $("#save-episode").textContent =
    pending && status !== "draft"
      ? status === "scheduled"
        ? "Approve & schedule"
        : "Approve & publish"
      : "Save episode";
}

$("#episode-form").elements.status.addEventListener("change", updateEpisodeAction);

$("#episode-dialog").addEventListener("close", () => {
  metadata = transitionMetadata(metadata, { type: "cancelled" });
  const audio = $("#audio-preview");
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
});

async function retry(task) {
  for (let i = 0; ; i++) {
    try {
      return await task();
    } catch (error) {
      if (i >= 2) {
        throw error;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, 500 * 2 ** i);
      });
    }
  }
}

async function upload(file, form) {
  const ext = file.name.split(".").pop().toLowerCase();

  const type = {
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
  }[ext];

  if (!type) {
    throw new Error("Choose an MP3, M4A, JPG, or PNG file.");
  }

  if (type.startsWith("image/")) {
    if (file.size > 10 * 1024 ** 2) {
      throw new Error("Artwork must be smaller than 10 MiB.");
    }

    const image = await createImageBitmap(file);
    const valid = image.width === image.height && image.width >= 1400 && image.width <= 3000;
    image.close();

    if (!valid) {
      throw new Error("Artwork must be square, between 1400 and 3000 pixels.");
    }
  }

  const root = `/shows/${page().slug}/uploads`;
  const session = await api(root, jsonOptions("POST", { type, bytes: file.size }));
  const query = new URLSearchParams({ key: session.key, uploadId: session.uploadId });
  const parts = [];

  const progress = $("progress", form),
    status = $(".upload-status", form);

  progress.hidden = false;
  progress.value = 0;
  let transfer = { phase: "uploading" };

  try {
    for (let offset = 0, part = 1; offset < file.size; offset += session.partBytes, part++) {
      status.textContent = `Uploading ${file.name} · ${Math.round((offset / file.size) * 100)}%`;

      const value = await retry(() =>
        api(`${root}/part?${query}&part=${part}`, {
          method: "PUT",
          body: file.slice(offset, offset + session.partBytes),
        }),
      );

      parts.push(value);
      progress.value = Math.min(100, ((offset + session.partBytes) / file.size) * 100);
    }

    transfer = transitionTransfer(transfer, { type: "complete" });
    const result = await retry(() => api(`${root}/complete?${query}`, jsonOptions("POST", parts)));
    transfer = transitionTransfer(transfer, { type: "confirmed" });
    status.textContent = "Upload complete.";

    return result;
  } catch (error) {
    transfer = transitionTransfer(transfer, { type: "failed" });

    if (transfer.interrupted === "uploading") {
      try {
        await api(`${root}?${query}`, { method: "DELETE" });
      } catch {
        // Report the original upload failure even if aborting also fails.
      }
    }

    throw error;
  }
}

async function withBusy(form, task) {
  if (busy()) {
    return;
  }

  mutation = transitionMutation(mutation, { type: "start" });
  const buttons = [...form.querySelectorAll("button,fieldset")];
  buttons.forEach((b) => (b.disabled = true));

  try {
    await task();
    mutation = transitionMutation(mutation, { type: "succeeded" });
  } catch (error) {
    mutation = transitionMutation(mutation, { type: "failed" });
    throw error;
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}

$("#create-form").addEventListener(
  "submit",
  handle(async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    await withBusy(form, async () => {
      const data = await api("/shows", jsonOptions("POST", Object.fromEntries(new FormData(form))));
      $("#create-dialog").close();
      form.reset();
      await loadShows();
      await openShow(data.show.slug);
      settings();
    });
  }),
);

$("#create-form").elements.title.addEventListener("input", (event) => {
  $("#create-form").elements.slug.value = event.target.value
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "")
    .slice(0, 64);
});

$("#settings-form").addEventListener(
  "submit",
  handle(async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    await withBusy(form, async () => {
      let cover = page().snapshot.show.cover;

      if (fields.coverFile.size) {
        cover = await upload(fields.coverFile, form);
      }

      const show = {
        title: fields.title,
        description: fields.description,
        author: fields.author,
        email: fields.email,
        language: fields.language,
        category: fields.category,
        type: fields.type,
        explicit: form.elements.explicit.checked,
        feedLimit: Number(fields.feedLimit),
        cover,
      };

      const slug = page().slug;

      const saved = await api(
        `/shows/${slug}`,
        jsonOptions("PUT", { show, revision: page().snapshot.show.revision }),
      );

      navigate({ type: "snapshot-saved", slug, snapshot: saved });
      $("#settings-dialog").close();

      if (page().distribution) {
        await openDistribution();
      } else {
        await openShow(page().slug);
      }

      toast("Private settings saved. Open the show setup task to prepare a release.");
    });
  }),
);

$("#episode-form").addEventListener(
  "submit",
  handle(async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    await withBusy(form, async () => {
      let audio = editing.audio;

      if (fields.audioFile.size) {
        audio = await upload(fields.audioFile, form);
      }

      const episode = {
        title: fields.title,
        description: fields.description,
        audio,
        duration: Number(fields.duration),
        explicit: form.elements.explicit.checked,
        type: fields.type,
        number: fields.number ? Number(fields.number) : null,
        season: fields.season ? Number(fields.season) : null,
        status: fields.status,
        publishAt:
          fields.status === "published" && !editing.publishAt
            ? new Date().toISOString()
            : fields.publishAt
              ? new Date(fields.publishAt).toISOString()
              : null,
      };

      await api(
        `/shows/${page().slug}/episodes/${editing.id}`,
        jsonOptions("PUT", { episode, revision: editing.revision }),
      );
      $("#episode-dialog").close();
      await openShow(page().slug);
      toast(
        fields.status === editing.status
          ? "Private edits saved. Prepare a release to publish these changes."
          : fields.status === "draft"
            ? "Draft saved; any pending release was cancelled or withdrawal queued."
            : "Release authorized. Publication is queued.",
      );
    });
  }),
);

$("#episode-form").elements.audioFile.addEventListener("change", () => {
  const file = $("#episode-form").elements.audioFile.files[0];

  metadata = transitionMetadata(metadata, { type: "cancelled" });

  if (!file) {
    return;
  }

  metadata = transitionMetadata(metadata, { type: "started" });
  const attempt = metadata.attempt;
  const url = URL.createObjectURL(file);
  const audio = new Audio(url);

  const cleanup = () => {
    URL.revokeObjectURL(url);
    audio.removeAttribute("src");
    audio.load();
  };

  const timeout = setTimeout(() => {
    metadata = transitionMetadata(metadata, { type: "timed-out", attempt });
    cleanup();
  }, 10_000);

  audio.onloadedmetadata = () => {
    if (
      metadata.phase === "loading" &&
      metadata.attempt === attempt &&
      Number.isFinite(audio.duration)
    ) {
      $("#episode-form").elements.duration.value = Math.round(audio.duration);
    }

    metadata = transitionMetadata(metadata, { type: "loaded", attempt });
    clearTimeout(timeout);
    cleanup();
  };

  audio.onerror = () => {
    metadata = transitionMetadata(metadata, { type: "failed", attempt });
    clearTimeout(timeout);
    cleanup();
  };
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("cancel", (e) => {
    if (busy()) {
      e.preventDefault();
    }
  });
  dialog.addEventListener("click", (e) => {
    if (!busy() && e.target.closest(".close")) {
      dialog.close();
    }
  });
}

const create = () => {
  if (busy()) {
    return;
  }

  $("#create-dialog").showModal();
};

$("#sidebar-new").onclick = create;

$("#all-shows").onclick = handle(async () => {
  if (!busy()) {
    await home();
  }
});

$("#more-shows").onclick = handle(async () => {
  if (busy()) {
    return;
  }

  await loadShows(true);

  if (!page().slug) {
    await home();
  }
});

$("#logout").onclick = () => location.assign("/cdn-cgi/access/logout");

document.addEventListener(
  "click",
  handle(async (event) => {
    if (busy()) {
      return;
    }

    const show = event.target.closest("[data-show]");

    if (show) {
      await openShow(show.dataset.show);

      return;
    }

    const edit = event.target.closest("[data-edit]");

    if (edit) {
      episode(edit.dataset.edit);

      return;
    }

    const action = event.target.closest("[data-action]")?.dataset.action;

    if (!action) {
      return;
    }

    await runAction(action);
  }),
);

async function runAction(action) {
  switch (action) {
    case "create":
      return create();
    case "distribution":
      return openDistribution();
    case "episodes":
    case "refresh":
      return openShow(page().slug);
    case "settings":
      return settings();
    case "episode":
      return episode();
    case "more-episodes":
      return openShow(page().slug, true);
    case "more-shows":
      await loadShows(true);

      return home();
    case "copy-distribution-feed":
      await navigator.clipboard.writeText(page().distribution.feedUrl);

      return toast("Feed URL copied.");
    case "copy-feed":
      await navigator.clipboard.writeText(showUrl("feed.xml"));

      return toast("Feed URL copied.");
    case "republish":
      await api(`/shows/${page().slug}/publish`, { method: "POST" });

      return toast("Feed rebuild queued.");
  }
}

async function start() {
  authentication = transitionAuthentication(authentication, {
    type: "received",
    session: await api("/session"),
  });

  if (!authentication.session.user) {
    showLogin();

    return;
  }

  $("#signed-in").textContent = authentication.session.user.email;
  $("#logout").hidden = authentication.session.mode === "local";
  await loadShows();
  $("#login").hidden = true;
  $("#studio").hidden = false;
  const params = new URLSearchParams(location.search);

  const show = params.get("show"),
    id = params.get("episode");

  if (show && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(show) && id && /^[a-f0-9-]{36}$/.test(id)) {
    await openShow(show);
    const item = await api(`/shows/${show}/episodes/${id}`);

    if (!page().episodes.some((e) => e.id === item.id)) {
      navigate({ type: "episode-added", slug: show, episode: item });
    }

    episode(id);
    history.replaceState(null, "", "/");
  } else if (
    show &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(show) &&
    params.get("view") === "distribution"
  ) {
    await openShow(show);
    await openDistribution();
    history.replaceState(null, "", "/");
  } else {
    await home();
  }
}

try {
  await start();
} catch (error) {
  showLogin();
  toast(error instanceof Error ? error.message : "Could not load the studio.", true);
}
