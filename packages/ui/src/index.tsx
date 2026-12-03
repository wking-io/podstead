import React, { useCallback, useEffect, useRef, useState } from "react";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Input } from "@cloudflare/kumo/components/input";
import { LayerCard } from "@cloudflare/kumo/components/layer-card";
import { Text } from "@cloudflare/kumo/components/text";
import {
  TaskFrame,
  ResourceHeader,
  Section,
  ActionBar,
  LoadingState,
  EmptyState,
  TaskStatus,
  TaskFeedbackRegion,
  TaskActions,
  DisclosureRow,
  ExternalLink,
} from "./composition";
import {
  PermissionRequired,
  ArtworkPreview,
  ArtworkPicker,
  UploadControl,
  UploadProgress,
  MediaDetails,
  MarkerEditor,
  ContentLinkEditor,
  TranscriptEditor,
  AudioPlayer,
  WorkingLiveIndicator,
  RevisionDiff,
  ReadinessReport,
  ReleaseSummary,
  PublicationStatus,
  ScheduleField,
  TimezoneSelect,
  SchedulePreview,
  ReturnToAgent,
  ShowFields,
  EpisodeFields,
} from "./content-sections";
import type {
  Asset,
  Episode,
  EpisodeInput,
  Show,
  Release,
  ValidationReport,
  EncodedInput,
  Output,
  Operation,
} from "@podstead/contracts";
import { Result, Schema } from "effect";
import {
  copyrightYear,
  remoteError,
  normalizeMediaType,
  transcriptMaxBytes,
  formatFileSize,
  TranscriptType,
  EpisodeInput as EpisodeInputSchema,
} from "@podstead/contracts";
import type { ViewId } from "./registry";
import type { DistributionReport, DistributionDraft, Destination } from "./distribution";
import { DistributionRecipe } from "./recipes";
import { useTaskAction } from "./task-action";
import type { TaskFollowUp, TaskNotice } from "./task-action";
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
import type { UploadAttempt, UploadEvent, UploadOptions } from "./upload-attempt";
import {
  formatContentLinks,
  formatTranscripts,
  validateEpisodeFields,
  validateShowFields,
} from "./content-validation";
import type { EpisodeFieldErrors, ShowFieldErrors } from "./content-validation";
import { resolveScheduledTimestamp } from "./schedule";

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
  ExternalLink,
  TaskActions,
  TaskFeedbackRegion,
  RangeField,
  type TaskAction,
} from "./composition";

export {
  ConflictNotice,
  PermissionRequired,
  EffectivePermissionSummary,
  PodcastPicker,
  EpisodePicker,
  AssetPicker,
  ShowNotesEditor,
  ShowNotesPreview,
  ArtworkPreview,
  UploadProgress,
  UploadControl,
  ArtworkPicker,
  MediaDetails,
  TimecodeField,
  MarkerList,
  MarkerEditor,
  ContentLinkEditor,
  TranscriptEditor,
  AudioPlayer,
  WorkingLiveIndicator,
  RevisionSummary,
  RevisionDiff,
  ReadinessReport,
  ReleaseSummary,
  PublicationStatus,
  ScheduleField,
  TimezoneSelect,
  SchedulePreview,
  ReturnToAgent,
  ShowFields,
  EpisodeFields,
} from "./content-sections";

export { FeedAddress, DistributionReadiness, DistributionDestination } from "./distribution";

export { registry } from "./registry";

export { DistributionRecipe, type DistributionRecipeProps } from "./recipes";

export { useTaskAction, type TaskFeedback, type TaskNotice } from "./task-action";

export type { UploadOptions, UploadProgressEvent } from "./upload-attempt";

export type OperationClient = {
  call: <K extends Operation>(name: K, input: EncodedInput<K>) => Promise<Output<K>>;
  upload?: (slug: string, file: File, key: string, options?: UploadOptions) => Promise<Asset>;
  result?: <T>(value: T) => Promise<void>;
  openLink?: (url: string) => Promise<void>;
};

type UploadKind = "audio" | "art" | "transcript";

type UploadAttempts = Readonly<Record<UploadKind, UploadAttempt>>;

const idleUploads: UploadAttempts = {
  audio: { kind: "idle" },
  art: { kind: "idle" },
  transcript: { kind: "idle" },
};

const uploadScope = (kind: UploadKind) => (kind === "transcript" ? "transcript" : "upload");

const releaseOutcomes: Record<Release["status"], TaskNotice> = {
  prepared: { tone: "info", message: "Not published yet." },
  queued: { tone: "success", message: "Queued to publish." },
  scheduled: { tone: "success", message: "Scheduled." },
  publishing: { tone: "success", message: "Publishing now." },
  completed: { tone: "success", message: "Published." },
  cancelled: { tone: "info", message: "Release cancelled." },
  conflicted: {
    tone: "warning",
    message: "Not published. The podcast changed after this release was prepared.",
  },
};

const releaseOutcome = (release: Release) => releaseOutcomes[release.status];

const alreadyPublishing = "Already publishing; it can't be stopped now.";

const cancelOutcomes: Record<Release["status"], TaskNotice> = {
  ...releaseOutcomes,
  publishing: { tone: "warning", message: alreadyPublishing },
  completed: { tone: "warning", message: "Already published." },
  cancelled: { tone: "info", message: "Cancelled." },
};

const cancelOutcome = (release: Release) => cancelOutcomes[release.status];

const releaseCancellation: Record<Release["status"], "open" | "started" | "closed"> = {
  prepared: "open",
  queued: "open",
  scheduled: "open",
  publishing: "started",
  completed: "closed",
  cancelled: "closed",
  conflicted: "closed",
};

const success = (message: string) => (): TaskNotice => ({ tone: "success", message });

const saved = success("Saved.");

function uploadInFlight(attempts: UploadAttempts) {
  return [attempts.audio, attempts.art, attempts.transcript].find(
    (attempt) => attempt.kind === "uploading",
  );
}

function readinessToShow(
  report: ValidationReport | null,
  view: ContentViewId,
  episode: Episode | null,
  edits: { dirty: boolean; uploading: boolean },
) {
  const describesView = !edits.uploading && !edits.dirty && (view === "show-setup" || !!episode);

  return report && (!report.valid || describesView) ? report : null;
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
  contentLinks: [],
  transcripts: [],
};

function checkTranscriptFile(file: File) {
  if (!Schema.is(TranscriptType)(normalizeMediaType(file.type, file.name))) {
    throw new Error("Choose an SRT, WebVTT, JSON, HTML or text transcript.");
  }

  if (file.size > transcriptMaxBytes) {
    throw new Error(`Transcripts must be ${formatFileSize(transcriptMaxBytes)} or smaller.`);
  }
}

async function checkUploadFile(file: File, kind: UploadKind) {
  if (kind === "art") {
    await validateArtwork(file);
  } else if (kind === "transcript") {
    checkTranscriptFile(file);
  }
}

function withTranscript(episode: EpisodeInput, asset: Asset, replaceAt: number | null) {
  if (!Schema.is(TranscriptType)(asset.type)) {
    throw new Error("This file is not a transcript.");
  }

  const current = replaceAt === null ? undefined : episode.transcripts[replaceAt];

  const next = {
    file: { key: asset.key, bytes: asset.bytes, type: asset.type },
    language: current?.language ?? null,
    captions:
      current?.captions ?? (asset.type === "application/x-subrip" || asset.type === "text/vtt"),
  };

  return {
    ...episode,
    transcripts: current
      ? episode.transcripts.map((transcript, index) => (index === replaceAt ? next : transcript))
      : [...episode.transcripts, next],
  };
}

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
    copyrightYear: copyrightYear(current.manifest) ?? new Date().getUTCFullYear(),
    episode,
    release,
    ...extras,
  };
}

type ContentViewId = Exclude<ViewId, "distribution">;

const viewTitles: Record<ContentViewId, string> = {
  "show-setup": "Set up podcast",
  "episode-create": "Create episode",
  "episode-review": "Review episode",
  "release-publish": "Publish release",
  "release-schedule": "Schedule release",
  "episode-correct": "Correct episode",
};

function focusFirstShowError(
  errors: ShowFieldErrors,
  refs: {
    title: React.RefObject<HTMLInputElement | null>;
    description: React.RefObject<HTMLInputElement | null>;
    author: React.RefObject<HTMLInputElement | null>;
    email: React.RefObject<HTMLInputElement | null>;
    language: React.RefObject<HTMLInputElement | null>;
    copyright: React.RefObject<HTMLInputElement | null>;
  },
) {
  const ordered = [
    [errors.title, refs.title],
    [errors.description, refs.description],
    [errors.author, refs.author],
    [errors.email, refs.email],
    [errors.language, refs.language],
    [errors.copyright, refs.copyright],
  ] as const;

  for (const [message, ref] of ordered) {
    if (message) {
      ref.current?.focus();

      return false;
    }
  }

  return true;
}

function focusFirstEpisodeError(
  errors: EpisodeFieldErrors,
  refs: {
    title: React.RefObject<HTMLInputElement | null>;
    description: React.RefObject<HTMLTextAreaElement | null>;
    duration: React.RefObject<HTMLInputElement | null>;
  },
) {
  if (errors.title) {
    refs.title.current?.focus();

    return false;
  }

  if (errors.description) {
    refs.description.current?.focus();

    return false;
  }

  if (errors.duration) {
    refs.duration.current?.focus();

    return false;
  }

  return !errors.markers && !errors.contentLinks;
}

function EpisodeCreateSections({
  draft,
  preview,
  audioRef,
  upload,
  uploading,
  fields,
  markers,
  extras,
}: {
  draft: EpisodeInput;
  preview?: string;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  upload: React.ReactNode;
  uploading: boolean;
  fields: React.ReactNode;
  markers: React.ReactNode;
  extras: React.ReactNode;
}) {
  return (
    <>
      <Section title="Audio">
        {upload}
        {(draft.audio || !uploading) && <MediaDetails asset={draft.audio} />}
        {draft.audio && <AudioPlayer url={preview} markers={draft.markers} audioRef={audioRef} />}
      </Section>
      <Section title="Episode">{fields}</Section>
      {(draft.audio || draft.markers.length > 0) && markers}
      {extras}
    </>
  );
}

function EpisodeCorrectSections({
  episode,
  live,
  draft,
  preview,
  audioRef,
  upload,
  uploading,
  fields,
  markers,
  extras,
}: {
  episode: Episode | null;
  live: Episode | null;
  draft: EpisodeInput;
  preview?: string;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  upload: React.ReactNode;
  uploading: boolean;
  fields: React.ReactNode;
  markers: React.ReactNode;
  extras: React.ReactNode;
}) {
  return (
    <>
      {episode && (
        <Section title="Changes from published">
          <WorkingLiveIndicator working={episode.revision} released={live?.revision ?? null} />
          <RevisionDiff working={episode} released={live} />
        </Section>
      )}
      <Section title="Episode">
        {fields}
        {upload}
        {(draft.audio || !uploading) && <MediaDetails asset={draft.audio} />}
        {draft.audio && <AudioPlayer url={preview} markers={draft.markers} audioRef={audioRef} />}
      </Section>
      {markers}
      {extras}
    </>
  );
}

function EpisodeReviewSections({
  episode,
  live,
  draft,
  preview,
  diffOpen,
  onDiffOpenChange,
  audioRef,
  upload,
  uploading,
  fields,
  markers,
  extras,
}: {
  episode: Episode | null;
  live: Episode | null;
  draft: EpisodeInput;
  preview?: string;
  diffOpen: boolean;
  onDiffOpenChange: (open: boolean) => void;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  upload: React.ReactNode;
  uploading: boolean;
  fields: React.ReactNode;
  markers: React.ReactNode;
  extras: React.ReactNode;
}) {
  return (
    <>
      <Section title="Playback">
        {episode && (
          <WorkingLiveIndicator working={episode.revision} released={live?.revision ?? null} />
        )}
        <AudioPlayer url={preview} markers={draft.markers} audioRef={audioRef} />
        {(draft.audio || !uploading) && <MediaDetails asset={draft.audio} />}
      </Section>
      <Section title="Episode">
        {fields}
        {upload}
      </Section>
      {markers}
      {extras}
      {episode && (
        <LayerCard>
          <DisclosureRow
            title="Revision changes"
            open={diffOpen}
            onOpenChange={onDiffOpenChange}
            summary={
              <Text variant="secondary" as="span">
                Working {episode.revision} · Released {live?.revision ?? "none"}
              </Text>
            }
          >
            <RevisionDiff working={episode} released={live} />
          </DisclosureRow>
        </LayerCard>
      )}
    </>
  );
}

function ContentFooter({
  feedback,
  note,
  primaryActions,
  preparedLinks,
  showRetryExtras,
  onRetryExtras,
  retryFollowUp,
  busy,
  onReturn,
}: {
  feedback: React.ReactNode;
  note: string | null;
  primaryActions: React.ReactNode;
  preparedLinks: React.ReactNode;
  showRetryExtras: boolean;
  onRetryExtras: () => void;
  retryFollowUp?: () => Promise<void>;
  busy: boolean;
  onReturn?: () => void;
}) {
  return (
    <div className="podstead-fields">
      {feedback}
      {note && <Text variant="secondary">{note}</Text>}
      <ActionBar>
        {primaryActions}
        {preparedLinks}
        {showRetryExtras && (
          <Button variant="ghost" disabled={busy} onClick={onRetryExtras}>
            Retry media and checks
          </Button>
        )}
        {retryFollowUp && (
          <Button variant="ghost" disabled={busy} onClick={() => void retryFollowUp()}>
            Retry follow-up
          </Button>
        )}
        {onReturn && <ReturnToAgent onReturn={onReturn} />}
      </ActionBar>
    </div>
  );
}

function ContentLoadingOrFailed({
  state,
  onRetry,
}: {
  state: ContentLoadState;
  onRetry: () => void;
}) {
  return (
    <TaskFrame>
      {state.kind === "failed" ? (
        <TaskActions
          feedback={{ kind: "error", message: state.message }}
          primary={{ label: "Try again", onAction: onRetry }}
        />
      ) : (
        <LoadingState />
      )}
    </TaskFrame>
  );
}

function ContentHeaderNotices({
  extrasWarning,
  readOnly,
}: {
  extrasWarning: string;
  readOnly: boolean;
}) {
  return (
    <>
      {extrasWarning && <Banner variant="alert" role="note" description={extrasWarning} />}
      {readOnly && (
        <Text as="p" role="status">
          Read-only. Ask the owner for edit access.
        </Text>
      )}
    </>
  );
}

function canSaveView(view: ContentViewId, permissions: ReadonlyArray<string>) {
  return permissions.includes(view === "show-setup" ? "save_podcast" : "save_episode");
}

function scheduleForView(view: ContentViewId, at: string, zone: string) {
  return view === "release-schedule" ? resolveScheduledTimestamp(at, zone) : null;
}

function showNeedsSaveBeforePrepare(view: ContentViewId, dirty: boolean, episode: Episode | null) {
  return dirty && !view.startsWith("release") && (!!episode || view === "show-setup");
}

function ContentTaskView({
  view,
  slug,
  id,
  releaseId,
  client,
}: {
  view: ContentViewId;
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
  const canSave = canSaveView(view, permissions);
  const [savedShow, setSavedShow] = useState<Show | null>(null);
  const [showCopyrightYear, setShowCopyrightYear] = useState(() => new Date().getUTCFullYear());
  const [newTitle, setNewTitle] = useState("");
  const [showErrors, setShowErrors] = useState<ShowFieldErrors>({});
  const [episodeErrors, setEpisodeErrors] = useState<EpisodeFieldErrors>({});
  const [diffOpen, setDiffOpen] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [transcriptsOpen, setTranscriptsOpen] = useState(false);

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

  const audioRef = useRef<HTMLAudioElement>(null);
  const showTitleRef = useRef<HTMLInputElement>(null);
  const showDescriptionRef = useRef<HTMLInputElement>(null);
  const showAuthorRef = useRef<HTMLInputElement>(null);
  const showEmailRef = useRef<HTMLInputElement>(null);
  const showLanguageRef = useRef<HTMLInputElement>(null);
  const showCopyrightRef = useRef<HTMLInputElement>(null);
  const episodeTitleRef = useRef<HTMLInputElement>(null);
  const episodeDescriptionRef = useRef<HTMLTextAreaElement>(null);
  const episodeDurationRef = useRef<HTMLInputElement>(null);
  const episodeMarkersErrorRef = useRef<HTMLDivElement>(null);
  const episodeLinksErrorRef = useRef<HTMLDivElement>(null);

  const activeUploadController = useRef<AbortController | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const transcriptInputRef = useRef<HTMLInputElement>(null);

  const uploadAttempts = useRef<UploadAttempts>(idleUploads);
  const [uploadState, setUploadState] = useState<UploadAttempts>(idleUploads);

  const sendUpload = useCallback((kind: UploadKind, event: UploadEvent) => {
    const next = uploadAttemptTransition(uploadAttempts.current[kind], event);

    if (next !== uploadAttempts.current[kind]) {
      uploadAttempts.current = { ...uploadAttempts.current, [kind]: next };
      setUploadState(uploadAttempts.current);
    }

    return next;
  }, []);

  const inFlightUpload = uploadInFlight(uploadState);

  useEffect(
    () => () => {
      activeUploadController.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const fieldError = episodeErrors.title || episodeErrors.description || episodeErrors.duration;

    if (fieldError) {
      return;
    }

    if (episodeErrors.markers) {
      episodeMarkersErrorRef.current?.focus();
    } else if (episodeErrors.contentLinks) {
      episodeLinksErrorRef.current?.focus();
    }
  }, [episodeErrors]);

  const { busy, run, feedbackFor, retryFor } = useTaskAction();
  const focusUploadAfterCancel = useRef<React.RefObject<HTMLInputElement | null> | null>(null);

  useEffect(() => {
    if (!busy && focusUploadAfterCancel.current) {
      focusUploadAfterCancel.current.current?.focus();
      focusUploadAfterCancel.current = null;
    }
  }, [busy]);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [at, setAt] = useState("");
  const [zone, setZone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [scheduleNow, setScheduleNow] = useState(() => Date.now());
  const key = useRef(crypto.randomUUID());
  const episodeId = useRef(id ?? crypto.randomUUID());
  const deliverResult = client.result;

  const resolvedSchedule = scheduleForView(view, at, zone);
  const scheduleInPast = !!resolvedSchedule && resolvedSchedule.epochMs <= scheduleNow;

  const isDirty = (currentShow: Show | null) =>
    view === "show-setup"
      ? JSON.stringify(currentShow) !== JSON.stringify(savedShow)
      : !!episode && JSON.stringify(draft) !== JSON.stringify(episode);

  const dirty = isDirty(show);

  const visibleReport = readinessToShow(report, view, episode, {
    dirty,
    uploading: !!inFlightUpload,
  });

  useEffect(() => {
    key.current = crypto.randomUUID();
  }, [show, draft, at, zone]);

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
      setShowCopyrightYear(data.copyrightYear);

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
    notice: (value: T) => TaskNotice = saved,
    followUp?: { run: (value: T) => Promise<void>; failure: string },
    pendingMessage = "Working…",
  ) =>
    run("task", pendingMessage, async () => {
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

      return { ...notice(value), followUp: steps };
    });

  const uploadFollowUp = (kind: UploadKind, asset: Asset) => {
    const steps: Array<TaskFollowUp> = [];

    if (kind !== "transcript") {
      steps.push({
        run: async () => {
          const { url } = await client.call("preview_asset", { slug, key: asset.key });

          if (kind === "art") {
            setArt(url);
          } else {
            setPreview(url);
          }

          setUnavailable((current) => current.filter((extra) => extra !== kind));
        },
        failure: "Preview is unavailable.",
      });
    }

    const deliver = client.result;

    if (deliver) {
      steps.push({
        run: () => deliver({ asset }),
        failure: "Return to the agent to share it.",
      });
    }

    return steps;
  };

  const uploadInput = (kind: UploadKind) =>
    kind === "transcript" ? transcriptInputRef : uploadInputRef;

  const clearFileSelection = (kind: UploadKind) => {
    const input = uploadInput(kind).current;

    if (input) {
      input.value = "";
    }
  };

  const recordUploadFailure = (
    kind: UploadKind,
    uploadKey: string,
    aborted: boolean,
    conflicted: boolean,
  ) => {
    clearFileSelection(kind);
    sendUpload(kind, {
      type: !aborted && conflicted ? "conflicted" : "interrupted",
      key: uploadKey,
    });
  };

  const beginUpload = async (file: File, kind: UploadKind) => {
    if (!client.upload) {
      throw new Error(
        "This host cannot transfer local files. Use the CLI upload command, then attach the returned asset via your agent or CLI.",
      );
    }

    await checkUploadFile(file, kind);

    const attempt = sendUpload(kind, {
      type: "select",
      source: JSON.stringify([file.name, file.size, file.type, file.lastModified]),
      key: crypto.randomUUID(),
      fileName: file.name,
    });

    if (attempt.kind !== "uploading") {
      throw new Error("Upload is not ready.");
    }

    return { send: client.upload, uploadKey: attempt.key };
  };

  const attachUpload = (kind: UploadKind, asset: Asset, replaceAt: number | null) => {
    if (kind === "art") {
      sendLoad({ type: "cover-attached", request: state.request, asset });
      setArt(undefined);
    } else if (kind === "audio") {
      setDraft((d) => ({ ...d, audio: asset }));
      setPreview(undefined);
    } else {
      setDraft((d) => withTranscript(d, asset, replaceAt));
    }
  };

  const upload = async (file: File, kind: UploadKind, replaceAt: number | null = null) => {
    const replacingWithMarkers = kind === "audio" && !!draft.audio && draft.markers.length > 0;

    const uploadNotice = replacingWithMarkers
      ? "Upload ready. Existing markers were kept; review their timestamps and save a private revision."
      : "Upload ready. Save a private revision to keep these changes.";

    return run(uploadScope(kind), "Uploading… Keep this view open.", async () => {
      let started;

      try {
        started = await beginUpload(file, kind);
      } catch (error) {
        clearFileSelection(kind);
        throw error;
      }

      const { send, uploadKey } = started;

      const controller = new AbortController();
      activeUploadController.current = controller;
      let asset;

      try {
        asset = await send(slug, file, uploadKey, {
          signal: controller.signal,
          onProgress: (progress) => {
            sendUpload(kind, { type: "progress", key: uploadKey, progress });
          },
        });
      } catch (error) {
        const failure = remoteError(error);
        const conflicted = failure?.code === "Conflict" && !failure.retryable;
        recordUploadFailure(kind, uploadKey, controller.signal.aborted, conflicted);

        if (controller.signal.aborted) {
          return { tone: "info", message: "Upload cancelled." };
        }

        if (conflicted) {
          throw new Error("Upload stopped. Select the file again to start a new upload.", {
            cause: error,
          });
        }

        throw error;
      } finally {
        if (activeUploadController.current === controller) {
          activeUploadController.current = null;
        }
      }

      sendUpload(kind, { type: "completed", key: uploadKey });
      attachUpload(kind, asset, replaceAt);
      key.current = crypto.randomUUID();

      return { tone: "success", message: uploadNotice, followUp: uploadFollowUp(kind, asset) };
    });
  };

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

  const validateBeforeSave = () => {
    if (view === "show-setup" && show) {
      const errors = validateShowFields(show);
      setShowErrors(errors);

      return focusFirstShowError(errors, {
        title: showTitleRef,
        description: showDescriptionRef,
        author: showAuthorRef,
        email: showEmailRef,
        language: showLanguageRef,
        copyright: showCopyrightRef,
      });
    }

    const errors = validateEpisodeFields(draft);
    setEpisodeErrors(errors);

    if (errors.contentLinks) {
      setLinksOpen(true);
    }

    return focusFirstEpisodeError(errors, {
      title: episodeTitleRef,
      description: episodeDescriptionRef,
      duration: episodeDurationRef,
    });
  };

  const save = () => {
    if (!validateBeforeSave()) {
      return;
    }

    void work(
      async () => {
        if (view === "show-setup" && show) {
          const { slug: _slug, revision, ...content } = show;

          const result = await client.call("save_podcast", {
            slug,
            show: {
              ...content,
              title: content.title.trim(),
              email: content.email.trim(),
              language: content.language.trim(),
              copyrightNotice:
                content.copyrightNotice.mode === "automatic"
                  ? { mode: "automatic", holder: content.copyrightNotice.holder.trim() }
                  : { mode: "custom", text: content.copyrightNotice.text.trim() },
            },
            revision,
            idempotencyKey: key.current,
          });

          sendLoad({ type: "saved", request: state.request, previous: show, show: result });
          setSavedShow(result);
          setReport(null);

          return result;
        }

        const decoded = Schema.decodeUnknownResult(EpisodeInputSchema)({
          ...draft,
          title: draft.title.trim(),
          contentLinks: draft.contentLinks.map((link) => ({
            href: link.href.trim(),
            label: link.label.trim(),
          })),
        });

        if (Result.isFailure(decoded)) {
          throw new Error("Check the episode fields and try again.");
        }

        const result = await client.call("save_episode", {
          slug,
          id: episodeId.current,
          revision: episode?.revision ?? 0,
          episode: decoded.success,
          carryMarkers: true,
          idempotencyKey: key.current,
        });

        setEpisode(result);
        setDraft((current) => (current === draft ? result : current));
        setReport(null);

        return result;
      },
      saved,
      {
        run: async (result) => {
          const input = "id" in result ? { slug, id: result.id } : { slug };
          setReport(await client.call("validate", input));
          setUnavailable((current) => current.filter((extra) => extra !== "checks"));
        },
        failure: "Readiness checks are unavailable.",
      },
    );
  };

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
      success("Release prepared."),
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

  const openExternal = client.openLink
    ? (url: string) =>
        void run("task", "Opening link…", async () => {
          await client.openLink?.(url);
        })
    : undefined;

  const getCurrentTime = () => audioRef.current?.currentTime;

  function renderEpisodeEditFields() {
    return (
      <EpisodeFields
        value={draft}
        readOnly={!canSave}
        errors={episodeErrors}
        titleRef={episodeTitleRef}
        descriptionRef={episodeDescriptionRef}
        durationRef={episodeDurationRef}
        onChange={(next) => {
          setEpisodeErrors({});
          setDraft(next);
        }}
      />
    );
  }

  function renderEpisodeMarkers() {
    return (
      <Section title="Timestamp markers">
        <MarkerEditor
          markers={draft.markers}
          readOnly={!canSave}
          error={episodeErrors.markers}
          errorRef={episodeMarkersErrorRef}
          getCurrentTime={getCurrentTime}
          onChange={(markers) => {
            setEpisodeErrors((current) => ({ ...current, markers: undefined }));
            setDraft({ ...draft, markers });
          }}
        />
      </Section>
    );
  }

  function renderEpisodeExtras() {
    return (
      <LayerCard>
        <DisclosureRow
          title="Video links"
          open={linksOpen || !!episodeErrors.contentLinks}
          onOpenChange={setLinksOpen}
          summary={
            <Text variant="secondary" as="span">
              {formatContentLinks(draft.contentLinks)}
            </Text>
          }
        >
          <ContentLinkEditor
            links={draft.contentLinks}
            readOnly={!canSave}
            error={episodeErrors.contentLinks}
            errorRef={episodeLinksErrorRef}
            onChange={(contentLinks) => {
              setEpisodeErrors((current) => ({ ...current, contentLinks: undefined }));
              setDraft({ ...draft, contentLinks });
            }}
          />
        </DisclosureRow>
        <DisclosureRow
          title="Transcripts"
          open={transcriptsOpen}
          onOpenChange={setTranscriptsOpen}
          summary={
            <Text variant="secondary" as="span">
              {formatTranscripts(draft.transcripts)}
            </Text>
          }
        >
          <TranscriptEditor
            transcripts={draft.transcripts}
            readOnly={!canSave}
            disabled={busy}
            inputRef={transcriptInputRef}
            onFile={(file, replaceAt) => void upload(file, "transcript", replaceAt)}
            onChange={(transcripts) => setDraft({ ...draft, transcripts })}
          />
          {renderUploadStatus("transcript")}
        </DisclosureRow>
      </LayerCard>
    );
  }

  function renderUploadStatus(kind: UploadKind = "audio") {
    const scope = uploadScope(kind);
    const attempt = uploadState[kind];

    if (attempt.kind === "uploading") {
      return (
        <UploadProgress
          busy
          progress={attempt.progress}
          onCancel={() => {
            focusUploadAfterCancel.current = uploadInput(kind);
            activeUploadController.current?.abort();
          }}
        />
      );
    }

    const feedback = feedbackFor(scope);
    const retryUpload = retryFor(scope);

    return (
      <>
        {feedback && <TaskFeedbackRegion feedback={feedback} />}
        {retryUpload && (
          <ActionBar>
            <Button variant="ghost" disabled={busy} onClick={() => void retryUpload()}>
              Retry follow-up
            </Button>
          </ActionBar>
        )}
      </>
    );
  }

  const audioUpload = (
    <>
      <UploadControl
        inputRef={uploadInputRef}
        disabled={busy || !canSave}
        accept="audio/mpeg,audio/mp4,.mp3,.m4a"
        onFile={(file) => void upload(file, "audio")}
      />
      {renderUploadStatus()}
    </>
  );

  function renderEpisodeView() {
    const fields = renderEpisodeEditFields();
    const markers = renderEpisodeMarkers();
    const extras = renderEpisodeExtras();

    if (view === "episode-create") {
      return (
        <EpisodeCreateSections
          draft={draft}
          preview={preview}
          audioRef={audioRef}
          upload={audioUpload}
          uploading={uploadState.audio.kind === "uploading"}
          fields={fields}
          markers={markers}
          extras={extras}
        />
      );
    }

    if (view === "episode-correct") {
      return (
        <EpisodeCorrectSections
          episode={episode}
          live={live}
          draft={draft}
          preview={preview}
          audioRef={audioRef}
          upload={audioUpload}
          uploading={uploadState.audio.kind === "uploading"}
          fields={fields}
          markers={markers}
          extras={extras}
        />
      );
    }

    return (
      <EpisodeReviewSections
        episode={episode}
        live={live}
        draft={draft}
        preview={preview}
        diffOpen={diffOpen}
        onDiffOpenChange={setDiffOpen}
        audioRef={audioRef}
        upload={audioUpload}
        uploading={uploadState.audio.kind === "uploading"}
        fields={fields}
        markers={markers}
        extras={extras}
      />
    );
  }

  function renderDetails() {
    if (!show) {
      return null;
    }

    if (view === "show-setup") {
      return (
        <Section title="Show details">
          <ShowFields
            value={show}
            readOnly={!canSave}
            errors={showErrors}
            titleRef={showTitleRef}
            descriptionRef={showDescriptionRef}
            authorRef={showAuthorRef}
            emailRef={showEmailRef}
            languageRef={showLanguageRef}
            copyrightRef={showCopyrightRef}
            copyrightYear={showCopyrightYear}
            onChange={(v) => {
              setShowErrors({});
              sendLoad({ type: "edited", request: state.request, show: { ...show, ...v } });
            }}
          />
          <ArtworkPreview url={art} />
          <ArtworkPicker
            inputRef={uploadInputRef}
            disabled={busy || !canSave}
            onFile={(f) => void upload(f, "art")}
          />
          {renderUploadStatus("art")}
        </Section>
      );
    }

    if (view.startsWith("release")) {
      return (
        <Section title="Release contents">
          {release ? (
            <>
              <ReleaseSummary release={release} />
              <PublicationStatus release={release} />
              {view === "release-schedule" && release.status === "prepared" && (
                <div className="podstead-fields">
                  <ScheduleField
                    value={at}
                    disabled={busy}
                    error={scheduleInPast ? "Choose a future date and time." : undefined}
                    onChange={(next) => {
                      setScheduleNow(Date.now());
                      setAt(next);
                    }}
                  />
                  <TimezoneSelect
                    value={zone}
                    disabled={busy}
                    onChange={(next) => {
                      setScheduleNow(Date.now());
                      setZone(next);
                    }}
                  />
                  <SchedulePreview schedule={scheduleInPast ? null : resolvedSchedule} />
                </div>
              )}
            </>
          ) : (
            <EmptyState message="Supply a prepared release ID to review." />
          )}
        </Section>
      );
    }

    return renderEpisodeView();
  }

  function renderReleaseActions() {
    if (!release) {
      return null;
    }

    const isSchedule = view === "release-schedule";
    const requiredPermission = isSchedule ? "schedule_release" : "publish_release";

    const canAuthorize =
      !busy &&
      release.status === "prepared" &&
      permissions.includes(requiredPermission) &&
      (!isSchedule || (!!resolvedSchedule && !scheduleInPast));

    const cancellation = releaseCancellation[release.status];

    const canCancel = !busy && cancellation === "open" && permissions.includes("cancel_release");

    return (
      <>
        <Button
          variant="primary"
          disabled={!canAuthorize}
          onClick={() =>
            void work(
              async () => {
                const result =
                  isSchedule && resolvedSchedule
                    ? await client.call("schedule_release", {
                        slug,
                        releaseId: release.id,
                        at: resolvedSchedule.iso,
                        idempotencyKey: key.current,
                      })
                    : await client.call("publish_release", {
                        slug,
                        releaseId: release.id,
                        idempotencyKey: key.current,
                      });

                setRelease(result);

                return result;
              },
              releaseOutcome,
              undefined,
              isSchedule ? "Scheduling…" : undefined,
            )
          }
        >
          {isSchedule ? "Authorize schedule" : "Publish this release"}
        </Button>
        {cancellation !== "closed" && (
          <Button
            variant="secondary-destructive"
            disabled={!canCancel}
            onClick={() =>
              void work(async () => {
                const result = await client.call("cancel_release", {
                  slug,
                  releaseId: release.id,
                  idempotencyKey: key.current,
                });

                setRelease(result);

                return result;
              }, cancelOutcome)
            }
          >
            Cancel pending release
          </Button>
        )}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void work(async () => {
              const result = await client.call("get_release", {
                slug,
                releaseId: release.id,
              });

              setRelease(result);

              return result;
            }, success("Release status refreshed."))
          }
        >
          Refresh status
        </Button>
      </>
    );
  }

  function renderSaveOrRelease() {
    if (view.startsWith("release")) {
      return renderReleaseActions();
    }

    if (!canSave || inFlightUpload) {
      return null;
    }

    return (
      <Button
        variant="primary"
        disabled={busy || ((view === "show-setup" || !!episode) && !dirty)}
        onClick={save}
      >
        Save private revision
      </Button>
    );
  }

  function renderActionFeedback() {
    const feedback = feedbackFor("task");

    return feedback ? <TaskFeedbackRegion feedback={feedback} /> : <TaskStatus message="" />;
  }

  function renderCreation() {
    return (
      <TaskFrame>
        <ResourceHeader title="Create podcast" subtitle={slug} />
        <Input label="Show title" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
        {renderActionFeedback()}
        {permissions.includes("create_podcast") ? (
          <ActionBar>
            <Button
              variant="primary"
              disabled={busy || !newTitle.trim()}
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
                  success("Podcast created."),
                  { run: refreshCreated, failure: "Could not refresh podcast details." },
                )
              }
            >
              Create podcast
            </Button>
          </ActionBar>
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
            <ExternalLink url={releaseLinks.publish} onOpen={openExternal} variant="secondary">
              Review publication
            </ExternalLink>
            {releaseLinks.schedule && (
              <ExternalLink url={releaseLinks.schedule} onOpen={openExternal}>
                Review schedule
              </ExternalLink>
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

  function renderCancelPermission() {
    return (
      view.startsWith("release") &&
      release &&
      releaseCancellation[release.status] === "open" &&
      !permissions.includes("cancel_release") && <PermissionRequired capability="releases:cancel" />
    );
  }

  function footerNote() {
    if (showNeedsSaveBeforePrepare(view, dirty, episode)) {
      return "Save your changes before preparing a release.";
    }

    const publishingStarted =
      view.startsWith("release") && release && releaseCancellation[release.status] === "started";

    return publishingStarted && feedbackFor("task")?.message !== alreadyPublishing
      ? alreadyPublishing
      : null;
  }

  if (state.kind === "missing") {
    return renderCreation();
  }

  if (!show) {
    return (
      <ContentLoadingOrFailed
        state={state}
        onRetry={() => {
          setLoadAttempt((attempt) => attempt + 1);
        }}
      />
    );
  }

  const returnToAgent = deliverResult
    ? () =>
        void run("task", "Returning result…", async () => {
          await deliverResult({ slug, id: episode?.id, releaseId: release?.id });

          return { tone: "success", message: "Sent to agent." };
        })
    : undefined;

  return (
    <TaskFrame>
      <ResourceHeader title={viewTitles[view]} subtitle={show.title} />
      <ContentHeaderNotices
        extrasWarning={extrasWarning}
        readOnly={!view.startsWith("release") && !canSave}
      />
      {renderDetails()}
      {visibleReport && <ReadinessReport report={visibleReport} />}
      {renderReleasePermission()}
      {renderCancelPermission()}
      <ContentFooter
        feedback={renderActionFeedback()}
        note={footerNote()}
        primaryActions={renderSaveOrRelease()}
        preparedLinks={renderPreparedLinks()}
        showRetryExtras={!!extrasWarning}
        onRetryExtras={() => void retryExtras()}
        retryFollowUp={retryFor("task")}
        busy={busy}
        onReturn={returnToAgent}
      />
    </TaskFrame>
  );
}
