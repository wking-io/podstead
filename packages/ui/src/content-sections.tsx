import React, { useRef, useState } from "react";
import type { RefObject } from "react";
import { Banner } from "@cloudflare/kumo/components/banner";
import { Button } from "@cloudflare/kumo/components/button";
import { Input, Textarea } from "@cloudflare/kumo/components/input";
import { Text } from "@cloudflare/kumo/components/text";
import type {
  Asset,
  EpisodeInput,
  Marker,
  Release,
  ShowInput,
  ValidationReport,
} from "@podstead/contracts";
import { Schema } from "effect";
import { categories, ShowInput as ShowInputSchema } from "@podstead/contracts";
import { EmptyState, ErrorState, StatusBadge } from "./composition";
import { formatDuration, formatRevisionDiff } from "./content-validation";
import type { EpisodeFieldErrors, ShowFieldErrors } from "./content-validation";
import { availableTimeZones } from "./schedule";
import type { ResolvedSchedule } from "./schedule";

export const ConflictNotice = () => (
  <ErrorState message="This resource changed. Reload the current revision and merge your edits before saving." />
);

export const PermissionRequired = ({ capability }: { capability: string }) => (
  <Text as="p" role="status">
    Ask the owner to grant {capability} for this podcast.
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
}: {
  value: string;
  onChange: (v: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
}) => (
  <Textarea
    label="Show notes (plain text)"
    value={value}
    readOnly={readOnly}
    disabled={disabled}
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

export const UploadProgress = ({ busy }: { busy: boolean }) => (
  <Text as="p" role="status">
    {busy ? "Uploading… Keep this view open." : "Upload complete"}
  </Text>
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
  <Text variant="secondary" as="p">
    {asset ? `${asset.type} · ${(asset.bytes / 1024 / 1024).toFixed(2)} MiB` : "No media attached"}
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
  getCurrentTime,
}: {
  markers: ReadonlyArray<Marker>;
  onChange: (v: Array<Marker>) => void;
  readOnly?: boolean;
  disabled?: boolean;
  error?: string;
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
      {error && <ErrorState message={error} />}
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
    <dt>Status</dt>
    <dd>{release.status}</dd>
  </dl>
);

export const PublicationStatus = ({ release }: { release: Release }) => (
  <Text as="p" role="status">
    {release.status}
    {release.at ? ` · ${release.at}` : ""}
    {release.error ? ` · ${release.error}` : ""}
  </Text>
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
        {schedule.iso} · {schedule.utcPreview}
      </Text>
    </div>
  );
}

export const ReturnToAgent = ({ onReturn }: { onReturn: () => void }) => (
  <Button variant="ghost" onClick={onReturn}>
    Return to agent
  </Button>
);

export function ShowFields({
  value,
  onChange,
  readOnly = false,
  disabled = false,
  errors,
  titleRef,
  emailRef,
  languageRef,
}: {
  value: ShowInput;
  onChange: (v: ShowInput) => void;
  readOnly?: boolean;
  disabled?: boolean;
  errors?: ShowFieldErrors;
  titleRef?: RefObject<HTMLInputElement | null>;
  emailRef?: RefObject<HTMLInputElement | null>;
  languageRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div className="podstead-fields">
      <Input
        ref={titleRef}
        label="Show title"
        value={value.title}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.title}
        aria-invalid={!!errors?.title}
        onChange={(e) => onChange({ ...value, title: e.target.value })}
      />
      <Input
        label="Description"
        value={value.description}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, description: e.target.value })}
      />
      <Input
        label="Author"
        value={value.author}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(e) => onChange({ ...value, author: e.target.value })}
      />
      <Input
        ref={emailRef}
        label="Owner email"
        type="email"
        value={value.email}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.email}
        aria-invalid={!!errors?.email}
        onChange={(e) => onChange({ ...value, email: e.target.value })}
      />
      <Input
        ref={languageRef}
        label="Language"
        value={value.language}
        readOnly={readOnly}
        disabled={disabled}
        error={errors?.language}
        aria-invalid={!!errors?.language}
        onChange={(e) => onChange({ ...value, language: e.target.value })}
      />
      <label>
        Category
        <select
          value={value.category}
          disabled={disabled || readOnly}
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
          disabled={disabled || readOnly}
          onChange={(e) => onChange({ ...value, explicit: e.target.checked })}
        />{" "}
        Explicit content
      </label>
      <label>
        <input
          type="checkbox"
          checked={value.publicPages}
          disabled={disabled || readOnly}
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
  readOnly = false,
  disabled = false,
  errors,
  titleRef,
  durationRef,
}: {
  value: EpisodeInput;
  onChange: (v: EpisodeInput) => void;
  readOnly?: boolean;
  disabled?: boolean;
  errors?: EpisodeFieldErrors;
  titleRef?: RefObject<HTMLInputElement | null>;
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
        value={value.description}
        readOnly={readOnly}
        disabled={disabled}
        onChange={(description) => onChange({ ...value, description })}
      />
      <Input
        ref={durationRef}
        label="Duration in seconds (supplied)"
        type="number"
        min={0}
        value={value.duration}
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
