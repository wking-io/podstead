import { assetUrl, publicUrl } from "./model";
import type { Show as CanonicalShow, Episode as CanonicalEpisode } from "@podstead/contracts";

type Show = Omit<CanonicalShow, "publicPages" | "website"> &
  Partial<Pick<CanonicalShow, "publicPages" | "website">>;

type Episode = Pick<
  CanonicalEpisode,
  | "id"
  | "guid"
  | "importedSource"
  | "title"
  | "description"
  | "contentEncoded"
  | "audio"
  | "duration"
  | "explicit"
  | "type"
  | "number"
  | "season"
> & { publishAt: string | null; revision?: number; markers?: CanonicalEpisode["markers"] };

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

export function renderFeed(
  show: Show,
  episodes: ReadonlyArray<Episode>,
  base: string,
  now: Date,
): string {
  const image = show.cover ? assetUrl(base, show.cover) : "";

  const page =
    show.publicPages === false
      ? (show.website ?? publicUrl(base, show.slug, "feed.xml"))
      : publicUrl(base, show.slug, "index.html");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:podcast="https://podcastindex.org/namespace/1.0">
<channel><title>${escape(show.title)}</title><link>${escape(page)}</link><description>${escape(show.description)}</description>
<language>${escape(show.language)}</language><lastBuildDate>${now.toUTCString()}</lastBuildDate><generator>Podstead</generator>
<atom:link href="${escape(publicUrl(base, show.slug, "feed.xml"))}" rel="self" type="application/rss+xml"/>
${show.migrationSourceUrl ? `<itunes:new-feed-url>${escape(publicUrl(base, show.slug, "feed.xml"))}</itunes:new-feed-url>` : ""}
${show.podcastGuid ? `<podcast:guid>${escape(show.podcastGuid)}</podcast:guid>` : ""}
<itunes:author>${escape(show.author)}</itunes:author><itunes:owner><itunes:name>${escape(show.author)}</itunes:name><itunes:email>${escape(show.email)}</itunes:email></itunes:owner>
<itunes:explicit>${show.explicit}</itunes:explicit><itunes:type>${show.type}</itunes:type><itunes:category text="${escape(show.category)}"/>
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
${e.number ? `<itunes:episode>${e.number}</itunes:episode>` : ""}${e.season ? `<itunes:season>${e.season}</itunes:season>` : ""}${e.markers?.length ? `<podcast:chapters url="${escape(publicUrl(base, show.slug, `chapters/${e.id}-${e.revision}.json`))}" type="application/json+chapters"/>` : ""}</item>`,
  )
  .join("\n")}
</channel></rss>`;
}

export function renderPage(show: Show, episodes: ReadonlyArray<Episode>, base: string): string {
  return `<!doctype html><html lang="${escape(show.language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${escape(show.description.slice(0, 160))}"><title>${escape(show.title)}</title><link rel="alternate" type="application/rss+xml" title="${escape(show.title)}" href="${escape(publicUrl(base, show.slug, "feed.xml"))}"><style>
*{box-sizing:border-box}body{margin:0;background:#f8f7f3;color:#24342c;font:17px/1.65 system-ui,sans-serif}main{max-width:820px;margin:auto;padding:72px 24px}header{display:flex;gap:32px;align-items:center;margin-bottom:56px}img{width:180px;height:180px;object-fit:cover;border-radius:18px}h1{font-size:clamp(32px,5vw,48px);line-height:1.1;letter-spacing:-.04em;margin:10px 0}h2{line-height:1.25}a{color:#26734e}header a{display:inline-block;background:#256e4b;color:white;padding:10px 18px;border-radius:8px;text-decoration:none}article{padding:28px 0;border-top:1px solid #d7dfd7}p{white-space:pre-wrap}small,footer{color:#65726a}audio{width:100%;margin:12px 0}footer{margin-top:48px;font-size:13px}@media(max-width:550px){header{display:block}img{width:140px;height:140px}main{padding-top:32px}}</style></head><body><main><header>${show.cover ? `<img src="${escape(assetUrl(base, show.cover))}" alt="${escape(show.title)} artwork">` : ""}<div><small>${escape(show.author)}</small><h1>${escape(show.title)}</h1><p>${escape(show.description)}</p><a href="${escape(publicUrl(base, show.slug, "feed.xml"))}">Subscribe via RSS ↗</a></div></header>
${
  episodes.length
    ? episodes
        .map(publishedEpisode)
        .map(
          (e) =>
            `<article id="${e.id}"><small>${escape(new Date(e.publishAt).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }))}${e.number ? ` · Episode ${e.number}` : ""}</small><h2>${escape(e.title)}</h2><p>${escape(e.description)}</p><audio controls preload="none" src="${escape(assetUrl(base, e.audio))}"></audio><a href="${escape(assetUrl(base, e.audio))}">Download episode</a></article>`,
        )
        .join("")
    : "<p>The first episode is on its way.</p>"
}
<footer>Published with Podstead · Independent podcast hosting</footer></main></body></html>`;
}
