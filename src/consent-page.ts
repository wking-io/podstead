import { defaultAgentCapabilities } from "@podstead/contracts";
import type { AgentMode, Capability } from "@podstead/contracts";
import { escape } from "./render";

type CapabilityCopy = {
  label: string;
  consequence?: string;
};

const capabilityDescriptions: Record<Capability, CapabilityCopy> = {
  "podcasts:read": { label: "View podcasts and episodes" },
  "podcasts:create": {
    label: "Create new podcasts",
    consequence:
      "New shows start private. Publishing permissions you allow here also apply to shows this app creates.",
  },
  "drafts:write": { label: "Edit private drafts" },
  "assets:upload": { label: "Upload audio and artwork" },
  "assets:preview": { label: "Preview private media" },
  "releases:prepare": { label: "Prepare releases for review" },
  "releases:publish": {
    label: "Publish releases",
    consequence: "Makes episodes public immediately.",
  },
  "releases:schedule": {
    label: "Schedule releases",
    consequence: "Publishes automatically at the scheduled time.",
  },
  "releases:cancel": { label: "Cancel pending releases" },
  "releases:withdraw": {
    label: "Withdraw published episodes",
    consequence: "Removes episodes from the public feed.",
  },
  "distribution:write": { label: "Track directory listings" },
  "grants:manage": { label: "Manage who has access" },
};

type ConsentPageInput = {
  clientName: string;
  clientDomain?: string | null;
  redirectHost: string;
  redirectIsLoopback: boolean;
  handle: string;
  shows: ReadonlyArray<{ slug: string; title?: string }>;
  capabilities: ReadonlyArray<Capability>;
  selectedShows?: ReadonlyArray<string>;
  selectedCapabilities?: ReadonlyArray<Capability>;
  agentPublishing?: AgentPublishing;
  offerAllShows?: boolean;
  selectedAllShows?: boolean;
  error?: string | null;
};

export type AgentPublishing = AgentMode;

const consentStyles = `
:root {
  color-scheme: light dark;
  --color-kumo-canvas: light-dark(oklch(98.75% 0 0), oklch(10% 0 0));
  --color-kumo-base: light-dark(#fff, oklch(17% 0 0));
  --color-kumo-elevated: light-dark(oklch(98% 0 0), oklch(12% 0 0));
  --color-kumo-control: light-dark(#fff, oklch(21% 0.006 285.885));
  --color-kumo-tint: light-dark(oklch(97% 0 0), oklch(26.9% 0 0));
  --color-kumo-brand: light-dark(oklch(0.5772 0.2324 260), color-mix(in oklch, oklch(0.5772 0.2324 260), black 10%));
  --color-kumo-brand-hover: oklch(48.8% 0.243 264.376);
  --color-kumo-line: light-dark(oklch(14.5% 0 0 / 0.12), oklch(32% 0 0));
  --color-kumo-hairline: light-dark(oklch(93.5% 0 0), oklch(26.9% 0 0));
  --color-kumo-danger: light-dark(oklch(63.7% 0.237 25.331), oklch(57.7% 0.245 27.325));
  --color-kumo-danger-tint: light-dark(oklch(93.6% 0.032 17.7 / 0.42), oklch(42.9% 0.176 28.7 / 0.17));
  --text-color-kumo-default: light-dark(oklch(21% 0.006 285.885), oklch(97% 0 0));
  --text-color-kumo-subtle: light-dark(oklch(55.6% 0 0), oklch(70.8% 0 0));
  --text-color-kumo-danger: light-dark(oklch(50.5% 0.213 27.518), oklch(70.4% 0.191 22.216));
}
[data-mode="dark"] {
  color-scheme: dark;
}
[data-mode="light"] {
  color-scheme: light;
}
*, *::before, *::after {
  box-sizing: border-box;
}
body {
  margin: 0;
  min-height: 100vh;
  background: var(--color-kumo-canvas);
  color: var(--text-color-kumo-default);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
main {
  max-width: 760px;
  margin-inline: auto;
  padding: 40px 24px;
  display: grid;
  gap: 24px;
}
h1, h2, p, ul {
  margin: 0;
}
header {
  display: grid;
  gap: 16px;
}
.context {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--text-color-kumo-subtle);
}
.title-group {
  display: grid;
  gap: 4px;
}
h1 {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
}
.secondary {
  color: var(--text-color-kumo-subtle);
}
.meta {
  display: grid;
  gap: 4px;
  padding: 16px;
  background: var(--color-kumo-base);
  border: 1px solid var(--color-kumo-line);
  border-radius: 10px;
}
.meta strong {
  font-weight: 500;
}
.banner {
  padding: 12px 16px;
  border-radius: 8px;
  border: 1px solid var(--color-kumo-danger);
  background: var(--color-kumo-danger-tint);
  color: var(--text-color-kumo-danger);
  font-weight: 500;
}
form {
  display: grid;
  gap: 24px;
}
fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  display: grid;
  gap: 12px;
}
legend {
  padding: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}
.card {
  background: var(--color-kumo-base);
  border: 1px solid var(--color-kumo-line);
  border-radius: 10px;
  overflow: hidden;
}
.option {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
  padding: 12px 16px;
  min-height: 44px;
  cursor: pointer;
}
.option + .option {
  border-top: 1px solid var(--color-kumo-hairline);
}
.option:hover {
  background: var(--color-kumo-tint);
}
.option input[type="checkbox"] {
  width: 18px;
  height: 18px;
  margin: 2px 0 0;
  accent-color: var(--color-kumo-brand);
}
.option-text {
  display: grid;
  gap: 2px;
}
.option-label {
  font-weight: 500;
}
.option-detail {
  color: var(--text-color-kumo-subtle);
}
.empty {
  padding: 16px;
  color: var(--text-color-kumo-subtle);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
button {
  font: inherit;
  font-weight: 500;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 8px;
  cursor: pointer;
  border: 1px solid transparent;
}
.btn-primary {
  background: var(--color-kumo-brand);
  color: #fff;
}
.btn-primary:hover {
  background: var(--color-kumo-brand-hover);
}
.btn-secondary {
  background: var(--color-kumo-control);
  color: var(--text-color-kumo-default);
  border-color: var(--color-kumo-line);
}
.btn-secondary:hover {
  background: var(--color-kumo-tint);
}
:focus-visible {
  outline: 2px solid var(--color-kumo-brand);
  outline-offset: 2px;
}
@media (max-width: 480px) {
  main {
    padding: 24px 16px;
  }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
`;

export function renderConsentPage(input: ConsentPageInput): string {
  const selectedShows = new Set(input.selectedShows ?? []);

  const agentPublishes = input.agentPublishing === "agent";

  const selectedCapabilities = new Set(
    input.selectedCapabilities ?? (agentPublishes ? input.capabilities : defaultAgentCapabilities),
  );

  const allShowsChecked = (input.selectedAllShows ?? agentPublishes) ? " checked" : "";

  const allShowsMarkup = input.offerAllShows
    ? `<label class="option"><input type="checkbox" name="allShows" value="1"${allShowsChecked}><span class="option-text"><span class="option-label">Every podcast</span><span class="option-detail">Includes podcasts created later.</span></span></label>`
    : "";

  const showsMarkup = input.shows.length
    ? input.shows
        .map((show) => {
          const checked = selectedShows.has(show.slug) ? " checked" : "";

          return `<label class="option"><input type="checkbox" name="show" value="${escape(show.slug)}"${checked}><span class="option-text"><span class="option-label">${escape(show.title ?? show.slug)}</span>${show.title && show.title !== show.slug ? `<span class="option-detail">${escape(show.slug)}</span>` : ""}</span></label>`;
        })
        .join("")
    : `<p class="empty">No podcasts available yet.</p>`;

  const capabilitiesMarkup = input.capabilities
    .map((capability) => {
      const copy = capabilityDescriptions[capability];
      const checked = selectedCapabilities.has(capability) ? " checked" : "";

      return `<label class="option"><input type="checkbox" name="capability" value="${escape(capability)}"${checked}><span class="option-text"><span class="option-label">${escape(copy.label)}</span>${copy.consequence ? `<span class="option-detail">${escape(copy.consequence)}</span>` : ""}</span></label>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to Podstead</title>
<style>${consentStyles}</style>
</head>
<body>
<main>
<header>
  <div class="context"><span>Podstead</span><span aria-hidden="true">/</span><span>Connect app</span></div>
  <div class="title-group">
    <h1>Allow ${escape(input.clientName)} to use Podstead?</h1>
    <p class="secondary">${input.clientDomain ? `From ${escape(input.clientDomain)}` : "This app name is not verified."}</p>
  </div>
</header>
<section class="meta" aria-label="Connection destination">
  <p>Returns to <strong>${escape(input.redirectHost)}</strong>.</p>
  ${input.redirectIsLoopback ? `<p class="secondary">Only continue if you started signing in from this local app.</p>` : ""}
</section>
${input.error ? `<div class="banner" role="alert">${escape(input.error)}</div>` : ""}
<form method="post">
  <input type="hidden" name="handle" value="${escape(input.handle)}">
  <fieldset>
    <legend>Podcasts</legend>
    <div class="card">${allShowsMarkup}${showsMarkup}</div>
  </fieldset>
  <fieldset>
    <legend>Permissions</legend>
    <div class="card">${capabilitiesMarkup}</div>
  </fieldset>
  <p class="secondary">${agentPublishes ? "This installation gives agents full access, so everything starts checked. Uncheck anything you want to keep for yourself. The agent can change its own access later." : "This installation is in review mode, so you review and publish each release yourself."} Scheduled releases still publish if you disconnect this app later. Cancel them separately.</p>
  <div class="actions">
    <button class="btn-primary" type="submit" name="decision" value="approve">Allow selected access</button>
    <button class="btn-secondary" type="submit" name="decision" value="deny">Deny</button>
  </div>
</form>
</main>
</body>
</html>`;
}

type SessionConsentInput = {
  clientName: string;
  redirectHost: string;
  handle: string;
  email: string;
};

export function renderSessionConsentPage(input: SessionConsentInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in the Podstead CLI</title>
<style>${consentStyles}</style>
</head>
<body>
<main>
<header>
  <div class="context"><span>Podstead</span><span aria-hidden="true">/</span><span>Command-line sign-in</span></div>
  <div class="title-group">
    <h1>Sign in ${escape(input.clientName)} as ${escape(input.email)}?</h1>
    <p class="secondary">This app name is not verified.</p>
  </div>
</header>
<section class="meta" aria-label="Connection destination">
  <p>Returns to <strong>${escape(input.redirectHost)}</strong>.</p>
  <p class="secondary">Only continue if you just ran <code>podstead login</code> on this computer.</p>
</section>
<p>The command line will be able to do everything you can do in this studio, including publishing, until you run <code>podstead logout</code> or it goes unused for 30 days.</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(input.handle)}">
  <input type="hidden" name="session" value="1">
  <div class="actions">
    <button class="btn-primary" type="submit" name="decision" value="approve">Sign in</button>
    <button class="btn-secondary" type="submit" name="decision" value="deny">Cancel</button>
  </div>
</form>
</main>
</body>
</html>`;
}
