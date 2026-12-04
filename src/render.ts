import { assetUrl, publicUrl } from "./model";
import { copyrightLine, copyrightYear } from "@podstead/contracts";
import type {
  Show as CanonicalShow,
  Episode as CanonicalEpisode,
  Manifest,
} from "@podstead/contracts";

type Show = CanonicalShow;

export type PublishedEpisode = CanonicalEpisode & { publishAt: string | null };

type Episode = PublishedEpisode;

export type Publication = { manifest: Manifest; at: string };

function publishedEpisode(episode: Episode) {
  if (!episode.audio || !episode.publishAt || !Number.isFinite(Date.parse(episode.publishAt))) {
    throw new Error("Published episodes require audio and a publication timestamp.");
  }

  return { ...episode, audio: episode.audio, publishAt: episode.publishAt };
}

export function escape(value: string | number | boolean | null | undefined): string {
  return String(value ?? "").replaceAll(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c] ?? c,
  );
}

function renderCategories(categories: Show["categories"]): string {
  return categories
    .map(({ category, subcategory }) =>
      subcategory
        ? `<itunes:category text="${escape(category)}"><itunes:category text="${escape(subcategory)}"/></itunes:category>`
        : `<itunes:category text="${escape(category)}"/>`,
    )
    .join("");
}

function renderCopyright(show: Show, publication: Publication): string {
  const line = copyrightLine(
    show.copyrightNotice,
    copyrightYear(publication.manifest) ?? new Date(publication.at).getUTCFullYear(),
    show.author,
  );

  return line ? `<copyright>${escape(line)}</copyright>` : "";
}

function renderLock(show: Show): string {
  if (!show.email) {
    return "";
  }

  return `<podcast:locked owner="${escape(show.email)}">${show.locked ? "yes" : "no"}</podcast:locked>`;
}

function renderContentLinks(episode: Episode): string {
  return episode.contentLinks
    .map(
      (link) =>
        `\n<podcast:contentLink href="${escape(link.href)}">${escape(link.label)}</podcast:contentLink>`,
    )
    .join("");
}

function renderTranscripts(base: string, episode: Episode): string {
  return episode.transcripts
    .map(
      (transcript) =>
        `\n<podcast:transcript url="${escape(assetUrl(base, transcript.file))}" type="${transcript.file.type}"${transcript.language ? ` language="${escape(transcript.language)}"` : ""}${transcript.captions ? ' rel="captions"' : ""}/>`,
    )
    .join("");
}

export function renderFeed(
  show: Show,
  episodes: ReadonlyArray<Episode>,
  base: string,
  publication: Publication,
): string {
  const image = show.cover ? assetUrl(base, show.cover) : "";

  const page =
    show.publicPages === false
      ? (show.website ?? publicUrl(base, show.slug, "feed.xml"))
      : publicUrl(base, show.slug, "index.html");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:podcast="https://podcastindex.org/namespace/1.0">
<channel><title>${escape(show.title)}</title><link>${escape(page)}</link><description>${escape(show.description)}</description>
<language>${escape(show.language)}</language>${renderCopyright(show, publication)}<lastBuildDate>${new Date(publication.at).toUTCString()}</lastBuildDate><generator>Podstead</generator>
<atom:link href="${escape(publicUrl(base, show.slug, "feed.xml"))}" rel="self" type="application/rss+xml"/>
${show.migrationSourceUrl ? `<itunes:new-feed-url>${escape(publicUrl(base, show.slug, "feed.xml"))}</itunes:new-feed-url>` : ""}
${show.podcastGuid ? `<podcast:guid>${escape(show.podcastGuid)}</podcast:guid>` : ""}${renderLock(show)}
<itunes:author>${escape(show.author)}</itunes:author><itunes:owner><itunes:name>${escape(show.author)}</itunes:name><itunes:email>${escape(show.email)}</itunes:email></itunes:owner>
<itunes:explicit>${show.explicit}</itunes:explicit><itunes:type>${show.type}</itunes:type>${renderCategories(show.categories)}
${image ? `<itunes:image href="${escape(image)}"/><image><url>${escape(image)}</url><title>${escape(show.title)}</title><link>${escape(page)}</link></image>` : ""}
${episodes
  .map(publishedEpisode)
  .map(
    (
      e,
    ) => `<item><title>${escape(e.title)}</title><description>${escape(e.description)}</description>
${e.contentEncoded ? `<content:encoded>${escape(e.contentEncoded)}</content:encoded>` : ""}
<guid isPermaLink="${e.importedSource?.guidIsPermaLink ?? false}">${escape(e.guid)}</guid><link>${escape(page)}#${e.id}</link><pubDate>${new Date(e.publishAt).toUTCString()}</pubDate>
<enclosure url="${escape(assetUrl(base, e.audio))}" length="${e.audio.bytes}" type="${e.audio.type}"/>
<itunes:duration>${e.duration}</itunes:duration><itunes:explicit>${e.explicit}</itunes:explicit><itunes:episodeType>${e.type}</itunes:episodeType>
${e.number ? `<itunes:episode>${e.number}</itunes:episode>` : ""}${e.season ? `<itunes:season>${e.season}</itunes:season>` : ""}${e.markers?.length ? `<podcast:chapters url="${escape(publicUrl(base, show.slug, `chapters/${e.id}-${e.revision}.json`))}" type="application/json+chapters"/>` : ""}${renderContentLinks(e)}${renderTranscripts(base, e)}</item>`,
  )
  .join("\n")}
</channel></rss>`;
}

function formatChapterTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function renderChapters(episode: Episode): string {
  if (!episode.markers?.length) {
    return "";
  }

  const items = episode.markers
    .map(
      (marker) =>
        `<li><button type="button" class="chapter-btn" data-audio="audio-${escape(episode.id)}" data-offset="${marker.offset}"><span class="chapter-time">${escape(formatChapterTime(marker.offset))}</span><span>${escape(marker.title)}</span></button></li>`,
    )
    .join("");

  return `<details class="chapters"><summary>Chapters (${episode.markers.length})</summary><ol>${items}</ol></details>`;
}

export function renderPage(show: Show, episodes: ReadonlyArray<Episode>, base: string): string {
  const hasChapters = episodes.some((episode) => episode.markers?.length);

  return `<!doctype html><html lang="${escape(show.language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escape(show.description.slice(0, 160))}"><title>${escape(show.title)}</title><link rel="alternate" type="application/rss+xml" title="${escape(show.title)}" href="${escape(publicUrl(base, show.slug, "feed.xml"))}"><style>
:root{color-scheme:light dark;--bg:#f8f7f3;--fg:#24342c;--muted:#65726a;--border:#d7dfd7;--accent:#26734e;--accent-bg:#256e4b;--accent-fg:#ffffff;--surface:#ffffff}
@media(prefers-color-scheme:dark){:root{--bg:#131715;--fg:#e8efe9;--muted:#9aa9a0;--border:#2b352f;--accent:#6bd49c;--accent-bg:#1e6b45;--accent-fg:#ffffff;--surface:#1b211e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.65 system-ui,sans-serif}main{max-width:820px;margin:auto;padding:72px 24px}header{display:flex;gap:32px;align-items:center;margin-bottom:56px}img{width:180px;height:180px;object-fit:cover;border-radius:18px}h1{font-size:clamp(32px,5vw,48px);line-height:1.1;letter-spacing:-.04em;margin:10px 0}h2{line-height:1.25}a{color:var(--accent)}header a{display:inline-block;background:var(--accent-bg);color:var(--accent-fg);padding:10px 18px;border-radius:8px;text-decoration:none}a:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}article{padding:28px 0;border-top:1px solid var(--border)}p{white-space:pre-wrap}small,footer{color:var(--muted)}audio{width:100%;margin:12px 0}.chapters{margin:12px 0}.chapters summary{cursor:pointer;font-weight:500;color:var(--fg)}.chapters ol{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:4px}.chapter-btn{display:flex;gap:12px;align-items:baseline;width:100%;text-align:left;background:transparent;border:0;padding:8px;border-radius:6px;color:var(--fg);font:inherit;cursor:pointer}.chapter-btn:hover{background:var(--surface)}.chapter-time{font-variant-numeric:tabular-nums;color:var(--muted);min-width:48px}footer{margin-top:48px;font-size:13px}@media(max-width:550px){header{display:block}img{width:140px;height:140px}main{padding-top:32px}}</style></head><body><main><header>${show.cover ? `<img src="${escape(assetUrl(base, show.cover))}" alt="${escape(show.title)} artwork">` : ""}<div><small>${escape(show.author)}</small><h1>${escape(show.title)}</h1><p>${escape(show.description)}</p><a href="${escape(publicUrl(base, show.slug, "feed.xml"))}">Subscribe via RSS ↗</a></div></header>
${
  episodes.length
    ? episodes
        .map(publishedEpisode)
        .map(
          (e) =>
            `<article id="${escape(e.id)}"><small>${escape(new Date(e.publishAt).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }))}${e.number ? ` · Episode ${e.number}` : ""}</small><h2>${escape(e.title)}</h2><p>${escape(e.description)}</p><audio id="audio-${escape(e.id)}" controls preload="none" src="${escape(assetUrl(base, e.audio))}"></audio>${renderChapters(e)}<a href="${escape(assetUrl(base, e.audio))}">Download episode</a></article>`,
        )
        .join("")
    : "<p>The first episode is on its way.</p>"
}
<footer>Published with Podstead · Independent podcast hosting</footer></main>${hasChapters ? `<script>document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest(".chapter-btn");if(!b)return;var a=document.getElementById(b.dataset.audio);if(!a)return;a.currentTime=Number(b.dataset.offset)||0;a.play().catch(function(){});});</script>` : ""}</body></html>`;
}
