import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Schema } from "effect";
import {
  ArtworkPreview,
  ConflictNotice,
  EmptyState,
  EpisodeFields,
  ErrorState,
  FeedAddress,
  LoadingState,
  MarkerList,
  MediaDetails,
  PermissionRequired,
  ReadinessReport,
  ResourceHeader,
  Section,
  ShowFields,
  ShowNotesPreview,
  StatusBadge,
  TaskFrame,
  TaskStatus,
  UploadProgress,
  WorkingLiveIndicator,
} from "../../../packages/ui/src/index";
import { EpisodeInput, ShowInput } from "../../../packages/contracts/src/index";

const longTitle =
  "A deliberately long episode title that has to wrap cleanly on a narrow phone screen without overflowing";

function Gallery() {
  const [show, setShow] = useState(
    Schema.decodeUnknownSync(ShowInput)({
      title: "Gallery Show",
      description: "Weekly conversations about independent audio.",
      author: "Host Name",
      email: "host@example.com",
    }),
  );

  const [episode, setEpisode] = useState(
    Schema.decodeUnknownSync(EpisodeInput)({ title: longTitle, description: "Show notes." }),
  );

  return (
    <TaskFrame>
      <ResourceHeader title="UI kit gallery" subtitle="Gallery Show" />
      <Section title="Status">
        <StatusBadge status="Ready" tone="success" />
        <StatusBadge status="Needs attention" tone="warning" />
        <TaskStatus message="Saved." tone="success" />
        <WorkingLiveIndicator working={3} released={2} />
        <LoadingState />
        <EmptyState message="No episodes yet." />
        <ErrorState message="The studio is unavailable. Retry in a moment." />
        <ConflictNotice />
        <PermissionRequired capability="releases:publish" />
      </Section>
      <Section title="Show">
        <ShowFields value={show} onChange={setShow} copyrightYear={2026} />
      </Section>
      <Section title="Episode">
        <EpisodeFields value={episode} onChange={setEpisode} />
        <ShowNotesPreview value={episode.description} />
        <MediaDetails
          asset={{ key: "uploads/gallery/audio.mp3", bytes: 2_621_440, type: "audio/mpeg" }}
        />
        <ArtworkPreview />
        <MarkerList
          markers={[
            { id: "intro", offset: 0, title: "Introduction", url: null },
            { id: "main", offset: 65, title: longTitle, url: null },
          ]}
          onSeek={() => {}}
        />
        <UploadProgress
          busy
          progress={{
            completedParts: 1,
            totalParts: 2,
            uploadedBytes: 3_000_000,
            totalBytes: 6_000_000,
            partNumber: 2,
          }}
          onCancel={() => {}}
        />
        <ReadinessReport
          report={{
            valid: false,
            checks: [
              {
                id: "show.description",
                severity: "error",
                path: "description",
                message: "Add a show description.",
                remediation: "Save a working description.",
              },
            ],
          }}
        />
      </Section>
      <Section title="Distribution">
        <FeedAddress
          feedUrl="https://podcasts.example.com/shows/gallery-show/feed.xml"
          ownerEmail="host@example.com"
          onCopy={() => {}}
        />
      </Section>
    </TaskFrame>
  );
}

document.documentElement.dataset.mode = matchMedia("(prefers-color-scheme: dark)").matches
  ? "dark"
  : "light";

const root = document.getElementById("root");

if (root) {
  createRoot(root).render(<Gallery />);
}
