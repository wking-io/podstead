import React, { useRef, useState } from "react";
import type { RefObject } from "react";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Input, Textarea } from "@cloudflare/kumo/components/input";
import { Text } from "@cloudflare/kumo/components/text";
import type {
  Asset,
  ContentLink,
  CopyrightNotice,
  EpisodeInput,
  Transcript,
  Marker,
  Release,
  ShowCategory,
  ShowInput,
  ValidationReport,
} from "@podstead/contracts";
import type { Schema } from "effect";
import {
  categories,
  copyrightLine,
  formatFileSize,
  isSubcategoryOf,
  maxContentLinks,
  maxTranscripts,
  subcategories,
} from "@podstead/contracts";
import { EmptyState, ErrorState, StatusBadge } from "./composition";
import {
  formatDuration,
  formatFileDetails,
  formatRevisionDiff,
  transcriptName,
} from "./content-validation";
import type { EpisodeFieldErrors, ShowFieldErrors } from "./content-validation";
import { availableTimeZones } from "./schedule";
import type { ResolvedSchedule } from "./schedule";
import { formatUploadProgress } from "./upload-attempt";
import type { UploadProgressEvent } from "./upload-attempt";

const capabilityLabels = new Map<string, string>([
  ["podcasts:read", "view access"],
  ["podcasts:create", "podcast creation access"],
  ["drafts:write", "edit access"],
  ["assets:upload", "upload access"],
  ["assets:preview", "preview access"],
  ["releases:prepare", "release preparation access"],
  ["releases:publish", "publishing access"],
  ["releases:schedule", "scheduling access"],
  ["releases:cancel", "release cancellation access"],
  ["distribution:write", "distribution tracking access"],
  ["grants:manage", "access management"],
]);

const releaseStatusLabels: Record<Release["status"], string> = {
  prepared: "Prepared",
  queued: "Queued",
  scheduled: "Scheduled",
  publishing: "Publishing",
  completed: "Published",
  cancelled: "Cancelled",
  conflicted: "Conflicted",
};

const releaseStatusTones: Record<Release["status"], "neutral" | "success" | "warning" | "error"> = {
  prepared: "neutral",
  queued: "neutral",
  scheduled: "neutral",
  publishing: "neutral",
  completed: "success",
  cancelled: "warning",
  conflicted: "error",
};

export const ConflictNotice = () => (
  <ErrorState message="This resource changed. Reload the current revision and merge your edits before saving." />
);

export const PermissionRequired = ({ capability }: { capability: string }) => (
  <Text as="p" role="status">
    Ask the owner to grant {capabilityLabels.get(capability) ?? capability} for this podcast.
  </Text>
);

export const EffectivePermissionSummary = ({
  permissions,
}: {
  permissions: ReadonlyArray<string>;
}) => (
  <Text variant="secondary" as="p">
    Available actions: {permissions.join(", ") || "read only"}
  </Text>
);

export function PodcastPicker({
  items,
  value,
  onChange,
  label = "Podcast",
  disabled = false,
}: {
  items: ReadonlyArray<{ id: string; title: string }>;
  value: string;
  onChange: (id: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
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
  readOnly = false,
  disabled = false,
  error,
  textareaRef,
}: {
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
  error?: string;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}) => (
  <Textarea
    ref={textareaRef}
    label="Show notes (plain text)"
    value={value}
    readOnly={readOnly}
    disabled={disabled}
    error={error}
    aria-invalid={!!error}
    onChange={(e) => onChange(e.target.value)}
  />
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

export const UploadProgress = ({
  busy,
  progress,
  onCancel,
}: {
  busy: boolean;
  progress?: UploadProgressEvent | null;
  onCancel?: () => void;
}) => (
  <div className="podstead-actions">
    <Text as="p" role="status">
      {busy ? formatUploadProgress(progress) : "Upload complete"}
    </Text>
    {busy && onCancel && (
      <Button variant="secondary" onClick={onCancel}>
        Cancel upload
      </Button>
    )}
  </div>
);

export function UploadControl({
  accept,
  onFile,
  disabled = false,
  label = "Finished audio",
  inputRef,
}: {
  accept: string;
  onFile: (f: File) => void;
  disabled?: boolean;
  label?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <label>
      {label}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          const file = e.target.files?.[0];

          if (file) {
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
  inputRef,
}: {
  onFile: (f: File) => void;
  disabled?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) => (
  <UploadControl
    label="Square artwork"
    accept="image/png,image/jpeg"
    onFile={onFile}
    disabled={disabled}
    inputRef={inputRef}
  />
);

export const MediaDetails = ({ asset }: { asset: Asset | null }) => (
  <Text variant="secondary" as="p">
    {asset ? formatFileDetails(asset) : "No media attached"}
  </Text>
);

export function TimecodeField({
  value,
  onChange,
  readOnly = false,
  disabled = false,
}: {
  value: number;
  onChange: (value: number) => void;
  readOnly?: boolean;
  disabled?: boolean;
}) {
  return (
    <Input
      type="number"
      label="Time (seconds)"
      min={0}
      step={0.1}
      value={value}
      readOnly={readOnly}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

export const MarkerList = ({
  markers,
  onSeek,
  activeId,
}: {
  markers: ReadonlyArray<Marker>;
  onSeek: (seconds: number, id: string) => void;
  activeId?: string | null;
}) => {
  if (!markers.length) {
    return null;
  }

  return (
    <ol className="podstead-markers">
      {markers.map((m) => (
        <li key={m.id}>
          <Button
            variant="ghost"
            aria-current={activeId === m.id ? "true" : undefined}
            onClick={() => onSeek(m.offset, m.id)}
          >
            {formatDuration(m.offset)} · {m.title}
          </Button>
        </li>
      ))}
    </ol>
  );
};

export function MarkerEditor({
  markers,
  onChange,
  readOnly = false,
  disabled = false,
  error,
  errorRef,
  getCurrentTime,
}: {
  markers: ReadonlyArray<Marker>;
  onChange: (v: Array<Marker>) => void;
  readOnly?: boolean;
  disabled?: boolean;
  error?: string;
  errorRef?: RefObject<HTMLDivElement | null>;
  getCurrentTime?: () => number | undefined;
}) {
  const nextOffset = () => {
    const playhead = getCurrentTime?.();

    if (playhead !== undefined && Number.isFinite(playhead) && playhead > 0) {
      return Math.round(playhead * 10) / 10;
    }

    return (markers.at(-1)?.offset ?? -1) + 1;
  };

  return (
    <div className="podstead-fields">
      {error && (
        <div ref={errorRef} tabIndex={-1} className="podstead-feedback-error">
          <ErrorState message={error} />
        </div>
      )}
      {markers.map((m, i) => (
        <div className="podstead-marker" key={m.id}>
          <TimecodeField
            value={m.offset}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(offset) => onChange(markers.map((x, j) => (i === j ? { ...x, offset } : x)))}
          />
          <Input
            label="Marker title"
            value={m.title}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(e) =>
              onChange(markers.map((x, j) => (i === j ? { ...x, title: e.target.value } : x)))
            }
          />
          {!readOnly && (
            <Button
              variant="ghost"
              disabled={disabled}
              aria-label={`Remove marker ${m.title}`}
              onClick={() => onChange(markers.filter((_, j) => i !== j))}
            >
              Remove
            </Button>
          )}
        </div>
      ))}
      {!readOnly && (
        <div>
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() =>
              onChange([
                ...markers,
                {
                  id: crypto.randomUUID(),
                  offset: nextOffset(),
                  title: "New marker",
                  url: null,
                },
              ])
            }
          >
            Add marker
          </Button>
        </div>
      )}
    </div>
  );
}

export function ContentLinkEditor({
  links,
  onChange,
  readOnly = false,
  disabled = false,
  error,
  errorRef,
}: {
  links: ReadonlyArray<ContentLink>;
  onChange: (v: Array<ContentLink>) => void;
  readOnly?: boolean;
  disabled?: boolean;
  error?: string;
  errorRef?: RefObject<HTMLDivElement | null>;
}) {
  const update = (index: number, change: Partial<ContentLink>) =>
    onChange(links.map((link, i) => (i === index ? { ...link, ...change } : link)));

  return (
    <div className="podstead-fields">
      {error && (
        <div ref={errorRef} tabIndex={-1} className="podstead-feedback-error">
          <ErrorState message={error} />
        </div>
      )}
      {!links.length && readOnly && <EmptyState message="No video links." />}
      {links.map((link, i) => (
        <div className="podstead-link-row" key={i}>
          <Input
            label="Video link"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={link.href}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(e) => update(i, { href: e.target.value })}
          />
          <Input
            label="Link text"
            placeholder="Watch on YouTube"
            value={link.label}
            readOnly={readOnly}
            disabled={disabled}
            onChange={(e) => update(i, { label: e.target.value })}
          />
          {!readOnly && (
            <Button
              variant="ghost"
              disabled={disabled}
              aria-label={`Remove video link ${i + 1}`}
              onClick={() => onChange(links.filter((_, j) => i !== j))}
            >
              Remove
            </Button>
          )}
        </div>
      ))}
      {!readOnly && links.length < maxContentLinks && (
        <div>
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => onChange([...links, { href: "", label: "" }])}
          >
            Add video link
          </Button>
        </div>
      )}
    </div>
  );
}

const transcriptAccept =
  ".srt,.vtt,.json,.html,.htm,.txt,application/x-subrip,text/vtt,application/json,text/html,text/plain";

export function TranscriptEditor({
  transcripts,
  onChange,
  onFile,
  readOnly = false,
  disabled = false,
  inputRef,
}: {
  transcripts: ReadonlyArray<Transcript>;
  onChange: (v: Array<Transcript>) => void;
  onFile: (file: File, replaceAt: number | null) => void;
  readOnly?: boolean;
  disabled?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceAt = useRef<number | null>(null);

  return (
    <div className="podstead-fields">
      {!transcripts.length && readOnly && <EmptyState message="No transcripts." />}
      {transcripts.map((transcript, i) => (
        <div className="podstead-transcript-row" key={transcript.file.key}>
          <div className="podstead-text-group">
            <Text bold as="span">
              {transcriptName(transcript)}
            </Text>
            <Text variant="secondary" as="span">
              {formatFileSize(transcript.file.bytes)}
              {transcript.language ? ` · ${transcript.language}` : ""}
            </Text>
          </div>
          <label>
            <input
              type="checkbox"
              checked={transcript.captions}
              disabled={disabled || readOnly}
              onChange={(e) =>
                onChange(
                  transcripts.map((t, j) => (i === j ? { ...t, captions: e.target.checked } : t)),
                )
              }
            />{" "}
            Captions
          </label>
          {!readOnly && (
            <div className="podstead-actions">
              <Button
                variant="secondary"
                disabled={disabled}
                aria-label={`Replace ${transcriptName(transcript)}`}
                onClick={() => {
                  replaceAt.current = i;
                  replaceRef.current?.click();
                }}
              >
                Replace
              </Button>
              <Button
                variant="ghost"
                disabled={disabled}
                aria-label={`Remove ${transcriptName(transcript)}`}
                onClick={() => onChange(transcripts.filter((_, j) => i !== j))}
              >
                Remove
              </Button>
            </div>
          )}
        </div>
      ))}
      {!readOnly && (
        <input
          ref={replaceRef}
          type="file"
          accept={transcriptAccept}
          className="podstead-sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];

            if (file) {
              e.target.value = "";
              onFile(file, replaceAt.current);
            }
          }}
        />
      )}
      {!readOnly && transcripts.length < maxTranscripts && (
        <UploadControl
          label="Transcript file"
          accept={transcriptAccept}
          disabled={disabled}
          inputRef={inputRef}
          onFile={(file) => onFile(file, null)}
        />
      )}
    </div>
  );
}

export function AudioPlayer({
  url,
  markers = [],
  audioRef,
}: {
  url?: string;
  markers?: ReadonlyArray<Marker>;
  audioRef?: RefObject<HTMLAudioElement | null>;
}) {
  const internalRef = useRef<HTMLAudioElement>(null);
  const playerRef = audioRef ?? internalRef;
  const [activeId, setActiveId] = useState<string | null>(null);

  return (
    <div className="podstead-fields">
      {url ? (
        <audio ref={playerRef} controls preload="metadata" src={url} />
      ) : (
        <EmptyState message="Audio preview unavailable." />
      )}
      <MarkerList
        markers={markers}
        activeId={activeId}
        onSeek={(time, id) => {
          setActiveId(id);

          if (playerRef.current) {
            playerRef.current.currentTime = time;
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
  <div className="podstead-row-status">
    <StatusBadge
      status={released === working ? "Released" : "Private changes"}
      tone={released === working ? "success" : "neutral"}
    />
    <Text variant="secondary" as="span">
      Working {working} · Released {released ?? "none"}
    </Text>
  </div>
);

export const RevisionSummary = ({
  revision,
}: {
  revision: { title: string; revision: number };
}) => (
  <Text as="p">
    {revision.title} · revision {revision.revision}
  </Text>
);

export function RevisionDiff({
  working,
  released,
}: {
  working: Schema.JsonObject;
  released: Schema.JsonObject | null;
}) {
  if (!released) {
    return <EmptyState message="Not yet published." />;
  }

  const entries = formatRevisionDiff(working, released);

  if (!entries.length) {
    return <EmptyState message="Matches the published revision." />;
  }

  return (
    <div className="podstead-diff-list">
      {entries.map((entry) => (
        <div className="podstead-diff-row" key={entry.key}>
          <Text bold as="span">
            {entry.label}
          </Text>
          <div className="podstead-diff-values">
            <div className="podstead-diff-column">
              <Text variant="secondary" as="span">
                Released
              </Text>
              <Text as="span">{entry.released}</Text>
            </div>
            <div className="podstead-diff-column">
              <Text variant="secondary" as="span">
                Working
              </Text>
              <Text as="span">{entry.working}</Text>
            </div>
          </div>
        </div>
      ))}
    </div>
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
  </dl>
);

const releaseTime = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});

export const PublicationStatus = ({ release }: { release: Release }) => (
  <div className="podstead-row-status" role="status">
    <StatusBadge
      status={releaseStatusLabels[release.status]}
      tone={releaseStatusTones[release.status]}
    />
    {release.at && (
      <Text variant="secondary" as="span">
        {releaseTime.format(new Date(release.at))}
      </Text>
    )}
    {release.error && (
      <Text variant="secondary" as="span">
        {release.error}
      </Text>
    )}
  </div>
);

export const ScheduleField = ({
  value,
  onChange,
  readOnly = false,
  disabled = false,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
  error?: string;
}) => (
  <Input
    type="datetime-local"
    label="Publication date and time"
    value={value}
    readOnly={readOnly}
    disabled={disabled}
    error={error}
    aria-invalid={!!error}
    onChange={(e) => onChange(e.target.value)}
  />
);

export const TimezoneSelect = ({
  value,
  onChange,
  disabled = false,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) => {
  const zones = availableTimeZones(value);

  return (
    <label>
      Timezone
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {zones.map((tz) => (
          <option key={tz} value={tz}>
            {tz}
          </option>
        ))}
      </select>
    </label>
  );
};

export function SchedulePreview({ schedule }: { schedule: ResolvedSchedule | null }) {
  if (!schedule) {
    return null;
  }

  return (
    <div className="podstead-schedule-preview" role="status">
      <Text bold as="span">
        Scheduled for {schedule.localPreview}
      </Text>
      <Text variant="secondary" as="span">
        {schedule.utcPreview}
      </Text>
      {schedule.dstAdjusted && (
        <Text variant="secondary" as="span">
          Adjusted forward for daylight saving time.
        </Text>
      )}
    </div>
  );
}

export const ReturnToAgent = ({ onReturn }: { onReturn: () => void }) => (
  <Button variant="ghost" onClick={onReturn}>
    Return to agent
  </Button>
);

function CategoryField({
  label,
  subcategoryLabel,
  value,
  exclude,
  onChange,
  disabled,
}: {
  label: string;
  subcategoryLabel: string;
  value: ShowCategory | undefined;
  exclude?: ShowCategory["category"];
  onChange: (next: ShowCategory | undefined) => void;
  disabled: boolean;
}) {
  const choices = value
    ? subcategories.filter((name) => isSubcategoryOf(value.category, name))
    : [];

  return (
    <>
      <label>
        {label}
        <select
          value={value?.category ?? ""}
          disabled={disabled}
          onChange={(e) => {
            const category = categories.find((name) => name === e.target.value);

            onChange(
              category &&
                (value?.subcategory && isSubcategoryOf(category, value.subcategory)
                  ? { category, subcategory: value.subcategory }
                  : { category }),
            );
          }}
        >
          {exclude && <option value="">None</option>}
          {categories
            .filter((name) => name !== exclude)
            .map((name) => (
              <option key={name}>{name}</option>
            ))}
        </select>
      </label>
      {value && choices.length > 0 && (
        <label>
          {subcategoryLabel}
          <select
            value={value.subcategory ?? ""}
            disabled={disabled}
            onChange={(e) => {
              const subcategory = choices.find((name) => name === e.target.value);

              onChange(
                subcategory
                  ? { category: value.category, subcategory }
                  : { category: value.category },
              );
            }}
          >
            <option value="">None</option>
            {choices.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
    </>
  );
}

function ShowSettingsFields({
  value,
  onChange,
  disabled,
}: {
  value: ShowInput;
  onChange: (v: ShowInput) => void;
  disabled: boolean;
}) {
  const [primary, secondary] = value.categories;

  return (
    <>
      <CategoryField
        label="Category"
        subcategoryLabel="Subcategory"
        value={primary}
        disabled={disabled}
        onChange={(next) => {
          if (!next) {
            return;
          }

          if (secondary?.category === next.category) {
            onChange({ ...value, categories: [secondary, primary ?? next] });
          } else {
            onChange({ ...value, categories: secondary ? [next, secondary] : [next] });
          }
        }}
      />
      {primary && (
        <CategoryField
          label="Second category"
          subcategoryLabel="Second subcategory"
          value={secondary}
          exclude={primary.category}
          disabled={disabled}
          onChange={(next) =>
            onChange({ ...value, categories: next ? [primary, next] : [primary] })
          }
        />
      )}
      <label>
        <input
          type="checkbox"
          checked={value.explicit}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, explicit: e.target.checked })}
        />{" "}
        Explicit content
      </label>
      <label>
        <input
          type="checkbox"
          checked={value.publicPages}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, publicPages: e.target.checked })}
        />{" "}
        Generate public listening page
      </label>
      <label>
        <input
          type="checkbox"
          checked={value.locked}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, locked: e.target.checked })}
        />{" "}
        {"Lock feed so other hosts can't import it"}
      </label>
      {value.locked && !value.email && (
        <Text variant="secondary" as="p">
          Add an owner email to lock the feed.
        </Text>
      )}
    </>
  );
}

function CopyrightField({
  value,
  year,
  author,
  onChange,
  readOnly,
  disabled,
  error,
  inputRef,
}: {
  value: CopyrightNotice;
  year: number;
  author: string;
  onChange: (v: CopyrightNotice) => void;
  readOnly: boolean;
  disabled: boolean;
  error?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [drafts, setDrafts] = useState({
    holder: value.mode === "automatic" ? value.holder : "",
    text: value.mode === "custom" ? value.text : "",
  });

  const line = copyrightLine(value, year, author);

  const toggle = (custom: boolean) => {
    if (custom && value.mode === "automatic") {
      setDrafts({ ...drafts, holder: value.holder });
      onChange({ mode: "custom", text: drafts.text || line });
    } else if (!custom && value.mode === "custom") {
      setDrafts({ ...drafts, text: value.text });
      onChange({ mode: "automatic", holder: drafts.holder });
    }
  };

  return (
    <>
      {value.mode === "automatic" ? (
        <Input
          ref={inputRef}
          label="Copyright holder"
          value={value.holder}
          placeholder={author || undefined}
          readOnly={readOnly}
          disabled={disabled}
          error={error}
          aria-invalid={!!error}
          description={line ? `Feed shows “${line}”` : undefined}
          onChange={(e) => onChange({ mode: "automatic", holder: e.target.value })}
        />
      ) : (
        <Input
          ref={inputRef}
          label="Copyright wording"
          value={value.text}
          readOnly={readOnly}
          disabled={disabled}
          error={error}
          aria-invalid={!!error}
          onChange={(e) => onChange({ mode: "custom", text: e.target.value })}
        />
      )}
      <label>
        <input
          type="checkbox"
          checked={value.mode === "custom"}
          disabled={disabled || readOnly}
          onChange={(e) => toggle(e.target.checked)}
        />{" "}
        Custom copyright wording
      </label>
    </>
  );
}

export function ShowFields({
  value,
  onChange,
  readOnly = false,
  disabled = false,
  errors,
  titleRef,
  descriptionRef,
  authorRef,
  emailRef,
  languageRef,
  copyrightRef,
  copyrightYear,
}: {
  value: ShowInput;
  onChange: (v: ShowInput) => void;
  readOnly?: boolean;
  disabled?: boolean;
  errors?: ShowFieldErrors;
  titleRef?: RefObject<HTMLInputElement | null>;
  descriptionRef?: RefObject<HTMLInputElement | null>;
  authorRef?: RefObject<HTMLInputElement | null>;
  emailRef?: RefObject<HTMLInputElement | null>;
  languageRef?: RefObject<HTMLInputElement | null>;
  copyrightRef?: RefObject<HTMLInputElement | null>;
  copyrightYear: number;
}) {
  const fieldErrors = errors ?? {};

  return (
    <div className="podstead-fields">
      <Input
        ref={titleRef}
        label="Show title"
        value={value.title}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.title}
        aria-invalid={!!fieldErrors.title}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <Input
        ref={descriptionRef}
        label="Description"
        value={value.description}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.description}
        aria-invalid={!!fieldErrors.description}
        onChange={(e) => onChange({ ...value, description: e.target.value })}
      />
      <Input
        ref={authorRef}
        label="Author"
        value={value.author}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.author}
        aria-invalid={!!fieldErrors.author}
        onChange={(e) => onChange({ ...value, author: e.target.value })}
      />
      <Input
        ref={emailRef}
        label="Owner email"
        type="email"
        value={value.email}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.email}
        aria-invalid={!!fieldErrors.email}
        onChange={(e) => onChange({ ...value, email: e.target.value })}
      />
      <Input
        ref={languageRef}
        label="Language"
        value={value.language}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.language}
        aria-invalid={!!fieldErrors.language}
        onChange={(e) => onChange({ ...value, language: e.target.value })}
      />
      <CopyrightField
        value={value.copyrightNotice}
        year={copyrightYear}
        author={value.author}
        readOnly={readOnly}
        disabled={disabled}
        error={fieldErrors.copyright}
        inputRef={copyrightRef}
        onChange={(copyrightNotice) => onChange({ ...value, copyrightNotice })}
      />
      <ShowSettingsFields value={value} onChange={onChange} disabled={disabled || readOnly} />
    </div>
  );
}

export function EpisodeFields({
  value,
  onChange,
  readOnly = false,
  disabled = false,
  errors,
  titleRef,
  descriptionRef,
  durationRef,
}: {
  value: EpisodeInput;
  onChange: (v: EpisodeInput) => void;
  readOnly?: boolean;
  disabled?: boolean;
  errors?: EpisodeFieldErrors;
  titleRef?: RefObject<HTMLInputElement | null>;
  descriptionRef?: RefObject<HTMLTextAreaElement | null>;
  durationRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="podstead-fields">
      <Input
        ref={titleRef}
        label="Episode title"
        value={value.title}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.title}
        aria-invalid={!!errors?.title}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <ShowNotesEditor
        textareaRef={descriptionRef}
        value={value.description}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.description}
        onChange={(description) => onChange({ ...value, description })}
      />
      <Input
        ref={durationRef}
        label="Duration in seconds"
        type="number"
        min={0}
        value={value.duration || ""}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.duration}
        aria-invalid={!!errors?.duration}
        onChange={(e) =>
          onChange({ ...value, duration: Number(e.target.value), durationProvenance: "supplied" })
        }
      />
      <label>
        <input
          type="checkbox"
          checked={value.explicit}
          disabled={disabled || readOnly}
          onChange={(e) => onChange({ ...value, explicit: e.target.checked })}
        />{" "}
        Explicit content
      </label>
    </div>
  );
}
