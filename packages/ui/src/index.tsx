import React, { useCallback, useEffect, useRef, useState } from "react";

import { Banner } from "@cloudflare/kumo/components/banner";
import {
  TaskFrame,
  ResourceHeader,
  Section,
  ActionBar,
  StatusBadge,
  LoadingState,
  EmptyState,
  ErrorState,
  TaskStatus,
  TaskFeedbackRegion,
  TaskActions,
} from "./composition";

export {
  TaskFrame,
  ResourceHeader,
  Section,
  ActionBar,
  StatusBadge,
  LoadingState,
  EmptyState,
  ErrorState,
  TaskStatus,
  DisclosureRow,
} from "./composition";

import { Button } from "@cloudflare/kumo/components/button";
import { Input, Textarea } from "@cloudflare/kumo/components/input";
import type {
  Asset,
  Episode,
  EpisodeInput,
  ShowInput,
  Show,
  Marker,
  Release,
  ValidationReport,
  EncodedInput,
  Output,
  Operation,
} from "@podstead/contracts";
import { Schema } from "effect";
import {
  categories,
  remoteError,
  ShowInput as ShowInputSchema,
  EpisodeInput as EpisodeInputSchema,
} from "@podstead/contracts";
import type { ViewId } from "./registry";
import type { DistributionReport, DistributionDraft, Destination } from "./distribution";

export { FeedAddress, DistributionReadiness, DistributionDestination } from "./distribution";

export { registry } from "./registry";

export { DistributionRecipe, type DistributionRecipeProps } from "./recipes";

export { TaskActions, TaskFeedbackRegion, RangeField, type TaskAction } from "./composition";

export { useTaskAction, type TaskFeedback, type TaskNotice } from "./task-action";

import { DistributionRecipe } from "./recipes";
import { useTaskAction } from "./task-action";
import type { TaskFollowUp } from "./task-action";
import {
  contentLoadTransition,
  contentPermissions,
  distributionLoadTransition,
} from "./task-load-state";
import type {
  ContentLoadState,
  ContentLoadEvent,
  DistributionLoadState,
  DistributionLoadEvent,
} from "./task-load-state";
import { uploadAttemptTransition } from "./upload-attempt";
import type { UploadAttempt } from "./upload-attempt";

export type OperationClient = {
  call: <K extends Operation>(name: K, input: EncodedInput<K>) => Promise<Output<K>>;
  upload?: (slug: string, file: File, key: string) => Promise<Asset>;
  result?: <T>(value: T) => Promise<void>;
  openLink?: (url: string) => Promise<void>;
};

export const ConflictNotice = () => (
  <ErrorState message="This resource changed. Reload the current revision and merge your edits before saving." />
);

export const PermissionRequired = ({ capability }: { capability: string }) => (
  <p role="status">Ask the owner to grant {capability} for this podcast.</p>
);

export const EffectivePermissionSummary = ({
  permissions,
}: {
  permissions: ReadonlyArray<string>;
}) => <p className="podstead-muted">Available actions: {permissions.join(", ") || "read only"}</p>;

export function PodcastPicker({
  items,
  value,
  onChange,
  label = "Podcast",
}: {
  items: ReadonlyArray<{ id: string; title: string }>;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.title}
          </option>
        ))}
      </select>
    </label>
  );
}

export const EpisodePicker = PodcastPicker;

export const AssetPicker = PodcastPicker;

export const ShowNotesEditor = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <label>
    Show notes (plain text)
    <Textarea value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

export const ShowNotesPreview = ({ value }: { value: string }) => (
  <div className="podstead-notes">{value}</div>
);

export const ArtworkPreview = ({ url }: { url?: string }) =>
  url ? (
    <img className="podstead-art" src={url} alt="Podcast artwork" />
  ) : (
    <EmptyState message="No artwork selected." />
  );

export const UploadProgress = ({ busy }: { busy: boolean }) => (
  <p role="status">{busy ? "Uploading… Keep this view open." : "Upload complete"}</p>
);

export function UploadControl({
  accept,
  onFile,
  disabled = false,
  label = "Finished audio",
}: {
  accept: string;
  onFile: (f: File) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];

          if (file) {
            e.target.value = "";
            onFile(file);
          }
        }}
      />
    </label>
  );
}

export const ArtworkPicker = ({
  onFile,
  disabled,
}: {
  onFile: (f: File) => void;
  disabled?: boolean;
}) => (
  <UploadControl
    label="Square artwork"
    accept="image/png,image/jpeg"
    onFile={onFile}
    disabled={disabled}
  />
);

export const MediaDetails = ({ asset }: { asset: Asset | null }) => (
  <p className="podstead-muted">
    {asset ? `${asset.type} · ${(asset.bytes / 1024 / 1024).toFixed(2)} MiB` : "No media attached"}
  </p>
);

export function TimecodeField({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Input
      type="number"
      label="Time (seconds)"
      min={0}
      step={0.1}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export const MarkerList = ({
  markers,
  onSeek,
}: {
  markers: ReadonlyArray<Marker>;
  onSeek: (seconds: number) => void;
}) => (
  <ol className="podstead-markers">
    {markers.map((m) => (
      <li key={m.id}>
        <Button variant="ghost" onClick={() => onSeek(m.offset)}>
          {m.offset.toFixed(1)}s · {m.title}
        </Button>
      </li>
    ))}
  </ol>
);

export function MarkerEditor({
  markers,
  onChange,
}: {
  markers: ReadonlyArray<Marker>;
  onChange: (v: Array<Marker>) => void;
}) {
  return (
    <div>
      {markers.map((m, i) => (
        <div className="podstead-marker" key={m.id}>
          <TimecodeField
            value={m.offset}
            onChange={(offset) => onChange(markers.map((x, j) => (i === j ? { ...x, offset } : x)))}
          />
          <Input
            label="Marker title"
            value={m.title}
            onChange={(e) =>
              onChange(markers.map((x, j) => (i === j ? { ...x, title: e.target.value } : x)))
            }
          />
          <Button
            variant="ghost"
            aria-label={`Remove marker ${m.title}`}
            onClick={() => onChange(markers.filter((_, j) => i !== j))}
          >
            Remove
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        onClick={() =>
          onChange([
            ...markers,
            {
              id: crypto.randomUUID(),
              offset: (markers.at(-1)?.offset ?? -1) + 1,
              title: "New marker",
              url: null,
            },
          ])
        }
      >
        Add marker
      </Button>
    </div>
  );
}

export function AudioPlayer({
  url,
  markers = [],
}: {
  url?: string;
  markers?: ReadonlyArray<Marker>;
}) {
  const audio = useRef<HTMLAudioElement>(null);

  return (
    <div>
      {url ? (
        <audio ref={audio} controls preload="metadata" src={url} />
      ) : (
        <EmptyState message="Audio preview unavailable." />
      )}
      <MarkerList
        markers={markers}
        onSeek={(time) => {
          if (audio.current) {
            audio.current.currentTime = time;
          }
        }}
      />
    </div>
  );
}

export const WorkingLiveIndicator = ({
  working,
  released,
}: {
  working: number;
  released: number | null;
}) => (
  <p>
    <StatusBadge status={released === working ? "Released" : "Private changes"} /> Working {working}{" "}
    · Released {released ?? "none"}
  </p>
);

export const RevisionSummary = ({
  revision,
}: {
  revision: { title: string; revision: number };
}) => (
  <p>
    {revision.title} · revision {revision.revision}
  </p>
);

export function RevisionDiff({
  working,
  released,
}: {
  working: Schema.JsonObject;
  released: Schema.JsonObject | null;
}) {
  const keys = Object.keys(working).filter(
    (k) => JSON.stringify(working[k]) !== JSON.stringify(released?.[k]),
  );

  return (
    <table>
      <caption>Changes from released content</caption>
      <thead>
        <tr>
          <th>Field</th>
          <th>Released</th>
          <th>Working</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k}>
            <th>{k}</th>
            <td>{JSON.stringify(released?.[k] ?? null)}</td>
            <td>{JSON.stringify(working[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const ReadinessReport = ({ report }: { report: ValidationReport }) => (
  <div role="status">
    {report.valid ? (
      <StatusBadge status="Ready for release" tone="success" />
    ) : (
      <Banner
        variant="alert"
        title="Complete before publishing"
        description={
          <ul className="podstead-validation-checks">
            {report.checks.map((c) => (
              <li key={c.id}>{c.message}</li>
            ))}
          </ul>
        }
      />
    )}
  </div>
);

export const ReleaseSummary = ({ release }: { release: Release }) => (
  <dl>
    <dt>Release</dt>
    <dd>{release.id}</dd>
    <dt>Show revision</dt>
    <dd>{release.showRevision ?? "Keep current released show"}</dd>
    <dt>Episode revision</dt>
    <dd>{release.episodeRevision ?? "No episode change"}</dd>
    <dt>Status</dt>
    <dd>{release.status}</dd>
  </dl>
);

export const PublicationStatus = ({ release }: { release: Release }) => (
  <p role="status">
    {release.status}
    {release.at ? ` · ${release.at}` : ""}
    {release.error ? ` · ${release.error}` : ""}
  </p>
);

export const ScheduleField = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <Input
    label="Publication time (ISO 8601 with timezone offset)"
    placeholder="2026-12-04T09:00:00-06:00"
    value={value}
    onChange={(e) => onChange(e.target.value)}
  />
);

export const TimezoneSelect = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) => (
  <Input
    label="Timezone reference"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    description="The publication timestamp must include its explicit UTC offset."
  />
);

export const ReturnToAgent = ({ onReturn }: { onReturn: () => void }) => (
  <Button variant="ghost" onClick={onReturn}>
    Return to agent
  </Button>
);

export function ShowFields({
  value,
  onChange,
}: {
  value: ShowInput;
  onChange: (v: ShowInput) => void;
}) {
  const field = (key: "title" | "description" | "author" | "email" | "language", label: string) => (
    <Input
      key={key}
      label={label}
      value={value[key]}
      onChange={(e) => onChange({ ...value, [key]: e.target.value })}
    />
  );

  return (
    <div className="podstead-fields">
      {field("title", "Show title")}
      {field("description", "Description")}
      {field("author", "Author")}
      {field("email", "Owner email")}
      {field("language", "Language")}
      <label>
        Category
        <select
          value={value.category}
          onChange={(e) =>
            onChange({
              ...value,
              category: Schema.decodeUnknownSync(ShowInputSchema.fields.category)(e.target.value),
            })
          }
        >
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={value.explicit}
          onChange={(e) => onChange({ ...value, explicit: e.target.checked })}
        />{" "}
        Explicit content
      </label>
      <label>
        <input
          type="checkbox"
          checked={value.publicPages}
          onChange={(e) => onChange({ ...value, publicPages: e.target.checked })}
        />{" "}
        Generate public listening page
      </label>
    </div>
  );
}

export function EpisodeFields({
  value,
  onChange,
}: {
  value: EpisodeInput;
  onChange: (v: EpisodeInput) => void;
}) {
  return (
    <div className="podstead-fields">
      <Input
        label="Episode title"
        value={value.title}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <ShowNotesEditor
        value={value.description}
        onChange={(description) => onChange({ ...value, description })}
      />
      <Input
        label="Duration in seconds (supplied)"
        type="number"
        min={0}
        value={value.duration}
        onChange={(e) =>
          onChange({ ...value, duration: Number(e.target.value), durationProvenance: "supplied" })
        }
      />
      <label>
        <input
          type="checkbox"
          checked={value.explicit}
          onChange={(e) => onChange({ ...value, explicit: e.target.checked })}
        />{" "}
        Explicit content
      </label>
    </div>
  );
}

const blankEpisode: EpisodeInput = {
  title: "",
  description: "",
  audio: null,
  duration: 0,
  durationProvenance: "supplied",
  explicit: false,
  type: "full",
  season: null,
  number: null,
  markers: [],
};

export type TaskViewProps = {
  view: ViewId;
  slug: string;
  id?: string;
  releaseId?: string;
  client: OperationClient;
};

export function TaskView(props: TaskViewProps) {
  return props.view === "distribution" ? (
    <DistributionTaskView key={props.slug} slug={props.slug} client={props.client} />
  ) : (
    <ContentTaskView
      key={`${props.view}/${props.slug}/${props.id ?? ""}/${props.releaseId ?? ""}`}
      {...props}
      view={props.view}
    />
  );
}

function distributionDrafts(providers: DistributionReport["providers"] = []) {
  const blank: DistributionDraft = { status: "not_submitted", listingUrl: "", notes: "" };
  const drafts = { apple: blank, spotify: blank, amazon: blank, podcast_index: blank };

  for (const provider of providers) {
    const { status, listingUrl, notes } = provider.record;
    drafts[provider.id] = { status, listingUrl, notes };
  }

  return drafts;
}

function draftOf(record: Destination["record"]): DistributionDraft {
  return { status: record.status, listingUrl: record.listingUrl, notes: record.notes };
}

function DistributionTaskView({ slug, client }: Pick<TaskViewProps, "slug" | "client">) {
  const loadState = useRef<DistributionLoadState>({ kind: "inactive", request: 0 });
  const [state, setState] = useState<DistributionLoadState>({ kind: "inactive", request: 0 });
  const sequence = useRef(0);
  const [drafts, setDrafts] = useState(distributionDrafts);
  const [expanded, setExpanded] = useState<Destination["id"] | null>(null);
  const [attempt, setAttempt] = useState(0);

  const sendLoad = useCallback((event: DistributionLoadEvent) => {
    const next = distributionLoadTransition(loadState.current, event);

    if (next !== loadState.current) {
      loadState.current = next;
      setState(next);
    }
  }, []);

  const keys = useRef<Record<string, string>>({});
  const { busy, run, feedbackFor } = useTaskAction();
  useEffect(() => {
    const request = ++sequence.current;
    sendLoad({ type: "load", request });

    const load = async () => {
      try {
        const [next, caps] = await Promise.all([
          client.call("get_distribution", { slug }),
          client.call("capabilities", { slug }),
        ]);

        if (loadState.current.kind !== "loading" || loadState.current.request !== request) {
          return;
        }

        setDrafts(distributionDrafts(next.providers));
        sendLoad({
          type: "loaded",
          request,
          report: next,
          canSave: caps.operations.some((op) => op.name === "save_distribution" && op.available),
        });
      } catch (error) {
        sendLoad({
          type: "failed",
          request,
          message: error instanceof Error ? error.message : "Could not load distribution.",
        });
      }
    };

    void load();

    return () => {
      loadState.current = distributionLoadTransition(loadState.current, {
        type: "cancel",
        request,
      });
    };
  }, [slug, client, attempt, sendLoad]);

  function updateRecord(
    id: Destination["id"],
    record: Destination["record"],
    submitted?: DistributionDraft,
  ) {
    if (loadState.current.kind !== "ready" || loadState.current.request !== state.request) {
      return;
    }

    sendLoad({ type: "record-saved", request: state.request, id, record });
    setDrafts((current) => ({
      ...current,
      [id]: submitted && current[id] !== submitted ? current[id] : draftOf(record),
    }));
    delete keys.current[id];
  }

  if (state.kind !== "ready") {
    return (
      <DistributionRecipe
        slug={slug}
        state={
          state.kind === "failed"
            ? {
                kind: "unavailable",
                message: state.message,
                onRetry: () => {
                  setAttempt((n) => n + 1);
                },
              }
            : { kind: "loading" }
        }
      />
    );
  }

  const { report, canSave } = state;

  return (
    <DistributionRecipe
      slug={slug}
      state={{
        kind: "ready",
        report,
        drafts,
        canSave,
        busy,
        expanded,
        feedbackFor,
        onExpand: setExpanded,
        onChange: (id, value) => {
          keys.current[id] = crypto.randomUUID();
          setDrafts((current) => ({ ...current, [id]: value }));
        },
        onCopy: () =>
          void run("feed", "Copying feed…", async () => {
            try {
              await navigator.clipboard.writeText(report.feedUrl);

              return { tone: "success", message: "RSS feed copied." };
            } catch {
              return {
                tone: "info",
                message: "Select and copy the feed address.",
              };
            }
          }),
        onRefresh: () =>
          void run("readiness", "Checking readiness…", async () => {
            const next = await client.call("get_distribution", { slug });
            sendLoad({ type: "checks-refreshed", request: state.request, report: next });

            return {
              tone: "success",
              message: "Checks updated.",
            };
          }),
        onOpenLink: client.openLink
          ? (url, scope) =>
              void run(
                scope,
                "Opening link…",
                async () => {
                  await client.openLink?.(url);
                },
                () => {
                  if (scope !== "feed") {
                    setExpanded(scope);
                  }
                },
              )
          : undefined,
        onSave: (id) =>
          void run(
            id,
            "Saving…",
            async () => {
              const destination = report.providers.find((p) => p.id === id);

              if (!destination) {
                throw new Error("This platform is unavailable. Your edits are still here.");
              }

              const submitted = drafts[id];

              const record = await client.call("save_distribution", {
                slug,
                provider: id,
                revision: destination.record.revision,
                record: submitted,
                idempotencyKey: (keys.current[id] ??= crypto.randomUUID()),
              });

              updateRecord(id, record, submitted);

              return {
                tone: "success",
                message: "Saved.",
                followUp: [
                  {
                    run: async () => {
                      await client.result?.({ view: "distribution", slug, provider: id, record });
                    },
                    failure: "Return to the agent to share it.",
                  },
                ],
              };
            },
            () => setExpanded(id),
          ),
        onReload: (id) =>
          void run(
            id,
            "Reloading…",
            async () => {
              const next = await client.call("get_distribution", { slug });
              const latest = next.providers.find((p) => p.id === id);

              if (!latest) {
                throw new Error("This platform is unavailable. Your edits are still here.");
              }

              updateRecord(id, latest.record);

              return { tone: "info", message: "Reloaded." };
            },
            () => setExpanded(id),
          ),
        onReturn: client.result
          ? () =>
              void run("return", "Returning progress…", async () => {
                await client.result?.({
                  view: "distribution",
                  slug,
                  feedUrl: report.feedUrl,
                  ready: report.ready,
                  providers: report.providers.map(({ id, record }) => ({
                    id,
                    status: record.status,
                    listingUrl: record.listingUrl,
                  })),
                });

                return { tone: "success", message: "Sent to agent." };
              })
          : undefined,
      }}
    />
  );
}

async function validateArtwork(file: File) {
  const image = await createImageBitmap(file);
  const valid = image.width === image.height && image.width >= 1400 && image.width <= 3000;
  image.close();

  if (!valid) {
    throw new Error("Artwork must be square, between 1400 and 3000 pixels.");
  }
}

async function previewUrl(
  client: OperationClient,
  slug: string,
  asset: Asset | null | undefined,
  enabled: boolean,
) {
  if (!enabled || !asset) {
    return undefined;
  }

  return (await client.call("preview_asset", { slug, key: asset.key })).url;
}

const extraUnavailable = {
  audio: "Audio preview is unavailable.",
  art: "Artwork preview is unavailable.",
  checks: "Readiness checks are unavailable.",
};

async function loadContentExtras(
  { view, slug, id, client }: Pick<TaskViewProps, "view" | "slug" | "id" | "client">,
  media: { audio?: Asset | null; cover?: Asset | null; allowed: boolean },
) {
  const validationInput = id ? { slug, id } : { slug };

  const [preview, art, report] = await Promise.allSettled([
    previewUrl(client, slug, media.audio, media.allowed),
    previewUrl(client, slug, media.cover, media.allowed),
    view.startsWith("release") ? Promise.resolve(null) : client.call("validate", validationInput),
  ]);

  const unavailable: Array<keyof typeof extraUnavailable> = [];

  if (preview.status === "rejected") {
    unavailable.push("audio");
  }

  if (art.status === "rejected") {
    unavailable.push("art");
  }

  if (report.status === "rejected") {
    unavailable.push("checks");
  }

  return {
    preview: preview.status === "fulfilled" ? preview.value : undefined,
    art: art.status === "fulfilled" ? art.value : undefined,
    report: report.status === "fulfilled" ? report.value : null,
    unavailable,
  };
}

async function loadContentTask({ view, slug, id, releaseId, client }: TaskViewProps) {
  const caps = await client.call("capabilities", { slug });
  const permissions = caps.operations.flatMap((op) => (op.available ? [op.name] : []));
  let current;

  try {
    current = await client.call("get_podcast", { slug });
  } catch (error) {
    if (view === "show-setup" && remoteError(error)?.code === "NotFound") {
      return { missing: true as const, permissions };
    }

    throw error;
  }

  const episode = id ? await client.call("get_episode", { slug, id }) : null;
  const release = releaseId ? await client.call("get_release", { slug, releaseId }) : null;

  const extras = await loadContentExtras(
    { view, slug, id, client },
    {
      audio: episode?.working.audio,
      cover: current.show.cover,
      allowed: permissions.includes("preview_asset"),
    },
  );

  return {
    missing: false as const,
    permissions,
    show: current.show,
    episode,
    release,
    ...extras,
  };
}

function ContentTaskView({
  view,
  slug,
  id,
  releaseId,
  client,
}: {
  view: Exclude<ViewId, "distribution">;
  slug: string;
  id?: string;
  releaseId?: string;
  client: OperationClient;
}) {
  const loadState = useRef<ContentLoadState>({ kind: "inactive", request: 0 });
  const [state, setState] = useState<ContentLoadState>({ kind: "inactive", request: 0 });
  const sequence = useRef(0);

  const sendLoad = useCallback((event: ContentLoadEvent) => {
    const next = contentLoadTransition(loadState.current, event);

    if (next !== loadState.current) {
      loadState.current = next;
      setState(next);
    }
  }, []);

  const show = state.kind === "ready" ? state.show : null;
  const permissions = contentPermissions(state);
  const [savedShow, setSavedShow] = useState<Show | null>(null);
  const [newTitle, setNewTitle] = useState("");

  const [releaseLinks, setReleaseLinks] = useState<{ publish: string; schedule?: string } | null>(
    null,
  );

  const [episode, setEpisode] = useState<Episode | null>(null);
  const [draft, setDraft] = useState<EpisodeInput>(blankEpisode);
  const [live, setLive] = useState<Episode | null>(null);
  const [release, setRelease] = useState<Release | null>(null);
  const [report, setReport] = useState<ValidationReport | null>(null);
  const [preview, setPreview] = useState<string>();
  const [art, setArt] = useState<string>();
  const [unavailable, setUnavailable] = useState<Array<keyof typeof extraUnavailable>>([]);
  const extrasWarning = unavailable.map((extra) => extraUnavailable[extra]).join(" ");

  const uploadAttempts = useRef<Record<"audio" | "art", UploadAttempt>>({
    audio: { kind: "idle" },
    art: { kind: "idle" },
  });

  const { busy, run, feedbackFor, retryFor } = useTaskAction();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [at, setAt] = useState("");
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const key = useRef(crypto.randomUUID());
  const episodeId = useRef(id ?? crypto.randomUUID());
  const deliverResult = client.result;

  const dirty =
    view === "show-setup"
      ? JSON.stringify(show) !== JSON.stringify(savedShow)
      : !!episode && JSON.stringify(draft) !== JSON.stringify(episode);

  useEffect(() => {
    key.current = crypto.randomUUID();
  }, [show, draft, at]);

  const applyLoaded = useCallback(
    (request: number, data: Awaited<ReturnType<typeof loadContentTask>>) => {
      if (loadState.current.kind !== "loading" || loadState.current.request !== request) {
        return;
      }

      if (data.missing) {
        sendLoad({ type: "missing", request, permissions: data.permissions });

        return;
      }

      sendLoad({ type: "loaded", request, show: data.show, permissions: data.permissions });
      setSavedShow(data.show);

      if (data.episode) {
        setEpisode(data.episode.working);
        setDraft(data.episode.working);
        setLive(data.episode.released);
      }

      setPreview(data.preview);
      setArt(data.art);
      setRelease(data.release);
      setReport(data.report);
      setUnavailable(data.unavailable);
    },
    [sendLoad],
  );

  async function refreshCreated(created: Output<"create_podcast">) {
    const caps = await client.call("capabilities", { slug });

    const available = caps.operations.flatMap((operation) =>
      operation.available ? [operation.name] : [],
    );

    sendLoad({ type: "permissions-refreshed", request: state.request, permissions: available });

    const extras = await loadContentExtras(
      { view, slug, client },
      { cover: created.show.cover, allowed: available.includes("preview_asset") },
    );

    setArt(extras.art);
    setReport(extras.report);
    setUnavailable(extras.unavailable);
  }

  useEffect(() => {
    const request = ++sequence.current;
    sendLoad({ type: "load", request });

    const load = async () => {
      try {
        const data = await loadContentTask({ view, slug, id, releaseId, client });

        applyLoaded(request, data);
      } catch (error) {
        sendLoad({
          type: "failed",
          request,
          message: error instanceof Error ? error.message : "Could not load this task.",
        });
      }
    };

    void load();

    return () => {
      loadState.current = contentLoadTransition(loadState.current, { type: "cancel", request });
    };
  }, [view, slug, id, releaseId, client, applyLoaded, loadAttempt, sendLoad]);

  const work = <T,>(
    command: () => Promise<T>,
    successMessage = "Saved.",
    followUp?: { run: (value: T) => Promise<void>; failure: string },
  ) =>
    run("task", "Working…", async () => {
      const value = await command();
      key.current = crypto.randomUUID();
      const steps: Array<TaskFollowUp> = [];

      if (followUp) {
        steps.push({ run: () => followUp.run(value), failure: followUp.failure });
      }

      const deliver = client.result;

      if (deliver) {
        steps.push({
          run: () => deliver(value),
          failure: "Return to the agent to share it.",
        });
      }

      return { tone: "success", message: successMessage, followUp: steps };
    });

  const upload = async (file: File, kind: "audio" | "art") =>
    work(
      async () => {
        if (!client.upload) {
          throw new Error(
            "This host cannot transfer local files. Use the CLI upload command, then choose the returned asset.",
          );
        }

        if (kind === "art") {
          await validateArtwork(file);
        }

        const source = JSON.stringify([file.name, file.size, file.type, file.lastModified]);

        const attempt = uploadAttemptTransition(uploadAttempts.current[kind], {
          type: "select",
          source,
          key: crypto.randomUUID(),
        });

        if (attempt.kind !== "uploading") {
          throw new Error("Upload is not ready.");
        }

        uploadAttempts.current[kind] = attempt;
        const uploadKey = attempt.key;
        let asset;

        try {
          asset = await client.upload(slug, file, uploadKey);
        } catch (error) {
          const failure = remoteError(error);
          const conflicted = failure?.code === "Conflict" && !failure.retryable;
          uploadAttempts.current[kind] = uploadAttemptTransition(uploadAttempts.current[kind], {
            type: conflicted ? "conflicted" : "interrupted",
            key: uploadKey,
          });

          if (conflicted) {
            throw new Error("Upload stopped. Select the file again to start a new upload.", {
              cause: error,
            });
          }

          throw error;
        }

        uploadAttempts.current[kind] = uploadAttemptTransition(uploadAttempts.current[kind], {
          type: "completed",
          key: uploadKey,
        });

        if (kind === "art") {
          sendLoad({ type: "cover-attached", request: state.request, asset });
          setArt(undefined);
        } else {
          setDraft((d) => ({ ...d, audio: asset, markers: [], duration: 0 }));
          setPreview(undefined);
        }

        return { asset };
      },
      "Upload ready. Save a private revision to keep these changes.",
      {
        run: async ({ asset }) => {
          const { url } = await client.call("preview_asset", { slug, key: asset.key });

          if (kind === "art") {
            setArt(url);
          } else {
            setPreview(url);
          }

          setUnavailable((current) => current.filter((extra) => extra !== kind));
        },
        failure: "Preview is unavailable.",
      },
    );

  const retryExtras = () =>
    run("task", "Retrying…", async () => {
      const extras = await loadContentExtras(
        { view, slug, id: episode?.id ?? id, client },
        {
          audio: draft.audio,
          cover: show?.cover,
          allowed: permissions.includes("preview_asset"),
        },
      );

      setPreview(extras.preview);
      setArt(extras.art);
      setReport(extras.report);
      setUnavailable(extras.unavailable);

      if (!extras.unavailable.length) {
        return { tone: "success", message: "Media and checks loaded." };
      }
    });

  const save = () =>
    work(
      async () => {
        if (view === "show-setup" && show) {
          const { slug: _slug, revision, ...content } = show;

          const result = await client.call("save_podcast", {
            slug,
            show: content,
            revision,
            idempotencyKey: key.current,
          });

          sendLoad({ type: "saved", request: state.request, previous: show, show: result });
          setSavedShow(result);
          setReport(null);

          return result;
        }

        const content = Schema.decodeUnknownSync(EpisodeInputSchema)(draft);

        const result = await client.call("save_episode", {
          slug,
          id: episodeId.current,
          revision: episode?.revision ?? 0,
          episode: content,
          carryMarkers: true,
          idempotencyKey: key.current,
        });

        setEpisode(result);
        setDraft((current) => (current === draft ? result : current));
        setReport(null);

        return result;
      },
      "Saved.",
      {
        run: async (result) => {
          const input = "id" in result ? { slug, id: result.id } : { slug };
          setReport(await client.call("validate", input));
          setUnavailable((current) => current.filter((extra) => extra !== "checks"));
        },
        failure: "Readiness checks are unavailable.",
      },
    );

  const prepare = () =>
    work(
      async () => {
        const targetEpisode = view === "show-setup" ? null : episode;

        if (!show || (view !== "show-setup" && !targetEpisode)) {
          throw new Error("Save a private revision first.");
        }

        const current = await client.call("get_podcast", { slug });

        const result = await client.call("prepare_release", {
          slug,
          episodeId: targetEpisode ? targetEpisode.id : null,
          episodeRevision: targetEpisode ? targetEpisode.revision : null,
          showRevision: view === "show-setup" || !current.manifest.show ? show.revision : null,
          expectedShow: current.manifest.show,
          expectedEpisode: targetEpisode
            ? (current.manifest.episodes[targetEpisode.id]?.revision ?? null)
            : null,
          idempotencyKey: key.current,
        });

        setRelease(result);
        setReleaseLinks(null);

        return result;
      },
      "Release prepared.",
      {
        run: async (result) => {
          const publish = await client.call("open_view", {
            slug,
            view: "release-publish",
            releaseId: result.id,
          });

          const schedule = !result.showRevision
            ? await client.call("open_view", {
                slug,
                view: "release-schedule",
                releaseId: result.id,
              })
            : null;

          setReleaseLinks({ publish: publish.url, schedule: schedule?.url });
        },
        failure: "Review links are unavailable.",
      },
    );

  function renderDetails() {
    if (!show) {
      return null;
    }

    return view === "show-setup" ? (
      <Section title="Show details">
        <ShowFields
          value={show}
          onChange={(v) =>
            sendLoad({ type: "edited", request: state.request, show: { ...show, ...v } })
          }
        />
        <ArtworkPreview url={art} />
        <ArtworkPicker disabled={busy} onFile={(f) => void upload(f, "art")} />
      </Section>
    ) : view.startsWith("release") ? (
      <Section title="Frozen release">
        {release ? (
          <>
            <ReleaseSummary release={release} />
            <PublicationStatus release={release} />
            {view === "release-schedule" && (
              <>
                <ScheduleField value={at} onChange={setAt} />
                <TimezoneSelect value={zone} onChange={setZone} />
              </>
            )}
          </>
        ) : (
          <EmptyState message="Supply a prepared release ID to review." />
        )}
      </Section>
    ) : (
      <>
        <Section title="Episode">
          <EpisodeFields value={draft} onChange={setDraft} />
          <UploadControl
            disabled={busy}
            accept="audio/mpeg,audio/mp4"
            onFile={(f) => void upload(f, "audio")}
          />
          <MediaDetails asset={draft.audio} />
          <AudioPlayer url={preview} markers={draft.markers} />
        </Section>
        <Section title="Timestamp markers">
          <MarkerEditor
            markers={draft.markers}
            onChange={(markers) => setDraft({ ...draft, markers })}
          />
        </Section>
        {episode && (
          <Section title="Working and released">
            <WorkingLiveIndicator working={episode.revision} released={live?.revision ?? null} />
            <RevisionDiff working={episode} released={live} />
          </Section>
        )}
      </>
    );
  }

  function renderSaveOrRelease() {
    return view.startsWith("release") ? (
      release && (
        <>
          <Button
            variant="primary"
            disabled={
              busy ||
              release.status !== "prepared" ||
              !permissions.includes(
                view === "release-schedule" ? "schedule_release" : "publish_release",
              )
            }
            onClick={() =>
              void work(async () => {
                const result =
                  view === "release-schedule"
                    ? await client.call("schedule_release", {
                        slug,
                        releaseId: release.id,
                        at,
                        idempotencyKey: key.current,
                      })
                    : await client.call("publish_release", {
                        slug,
                        releaseId: release.id,
                        idempotencyKey: key.current,
                      });

                setRelease(result);

                return result;
              })
            }
          >
            {view === "release-schedule" ? "Authorize schedule" : "Publish this release"}
          </Button>
          <Button
            variant="secondary-destructive"
            disabled={busy || !permissions.includes("cancel_release")}
            onClick={() =>
              void work(async () => {
                const result = await client.call("cancel_release", {
                  slug,
                  releaseId: release.id,
                  idempotencyKey: key.current,
                });

                setRelease(result);

                return result;
              })
            }
          >
            Cancel pending release
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              void work(async () => {
                const result = await client.call("get_release", {
                  slug,
                  releaseId: release.id,
                });

                setRelease(result);

                return result;
              }, "Release status refreshed.")
            }
          >
            Refresh status
          </Button>
        </>
      )
    ) : (
      <Button
        variant="primary"
        disabled={
          busy || !permissions.includes(view === "show-setup" ? "save_podcast" : "save_episode")
        }
        onClick={() => void save()}
      >
        Save private revision
      </Button>
    );
  }

  function renderFeedback() {
    return (
      <>
        {extrasWarning && <Banner variant="alert" role="note" description={extrasWarning} />}
        {feedbackFor("task") ? (
          <TaskFeedbackRegion feedback={feedbackFor("task")} />
        ) : (
          <TaskStatus message="" />
        )}
      </>
    );
  }

  function renderCreation() {
    return (
      <TaskFrame>
        <ResourceHeader title="Create podcast" subtitle={slug} />
        {renderFeedback()}
        <Input label="Show title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
        {permissions.includes("create_podcast") ? (
          <Button
            variant="primary"
            disabled={busy || !newTitle}
            onClick={() =>
              void work(
                async () => {
                  const result = await client.call("create_podcast", {
                    slug,
                    title: newTitle,
                    idempotencyKey: key.current,
                  });

                  sendLoad({ type: "created", request: state.request, show: result.show });
                  setSavedShow(result.show);

                  return result;
                },
                "Podcast created.",
                { run: refreshCreated, failure: "Could not refresh podcast details." },
              )
            }
          >
            Create podcast
          </Button>
        ) : (
          <PermissionRequired capability="podcasts:create" />
        )}
      </TaskFrame>
    );
  }

  function renderPreparedLinks() {
    return (
      <>
        {(episode || view === "show-setup") && !view.startsWith("release") && (
          <Button
            variant="secondary"
            disabled={busy || dirty || !permissions.includes("prepare_release")}
            onClick={() => void prepare()}
          >
            Prepare release
          </Button>
        )}
        {releaseLinks && (
          <>
            <a href={releaseLinks.publish} target="_blank" rel="noopener noreferrer">
              Review publication
            </a>
            {releaseLinks.schedule && (
              <a href={releaseLinks.schedule} target="_blank" rel="noopener noreferrer">
                Review schedule
              </a>
            )}
          </>
        )}
      </>
    );
  }

  function renderReleasePermission() {
    return (
      view.startsWith("release") &&
      !permissions.includes(
        view === "release-schedule" ? "schedule_release" : "publish_release",
      ) && (
        <PermissionRequired
          capability={view === "release-schedule" ? "releases:schedule" : "releases:publish"}
        />
      )
    );
  }

  if (state.kind === "missing") {
    return renderCreation();
  }

  if (!show) {
    return (
      <TaskFrame>
        {state.kind === "failed" ? (
          <TaskActions
            feedback={{ kind: "error", message: state.message }}
            primary={{
              label: "Try again",
              onAction: () => {
                setLoadAttempt((attempt) => attempt + 1);
              },
            }}
          />
        ) : (
          <LoadingState />
        )}
      </TaskFrame>
    );
  }

  return (
    <TaskFrame>
      <ResourceHeader
        title={
          {
            "show-setup": "Set up podcast",
            "episode-create": "Create episode",
            "episode-review": "Review episode",
            "release-publish": "Publish release",
            "release-schedule": "Schedule release",
            "episode-correct": "Correct episode",
          }[view]
        }
        subtitle={show.title}
      />
      {renderFeedback()}
      {renderDetails()}
      {report && <ReadinessReport report={report} />} {renderReleasePermission()}
      <ActionBar>
        {renderSaveOrRelease()}
        {renderPreparedLinks()}
        {extrasWarning && (
          <Button variant="ghost" disabled={busy} onClick={() => void retryExtras()}>
            Retry media and checks
          </Button>
        )}
        {retryFor("task") && (
          <Button variant="ghost" disabled={busy} onClick={() => void retryFor("task")?.()}>
            Retry follow-up
          </Button>
        )}
        {deliverResult && (
          <ReturnToAgent
            onReturn={() =>
              void run("task", "Returning result…", async () => {
                await deliverResult({ slug, id: episode?.id, releaseId: release?.id });

                return { tone: "success", message: "Sent to agent." };
              })
            }
          />
        )}
      </ActionBar>
    </TaskFrame>
  );
}
