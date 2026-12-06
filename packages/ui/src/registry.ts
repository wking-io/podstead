export const viewIds = [
  "show-setup",
  "episode-create",
  "episode-review",
  "release-publish",
  "release-schedule",
  "episode-correct",
  "distribution",
] as const;

export type ViewId = (typeof viewIds)[number];

export const designSystem = {
  version: "6",
  guide: "docs/ui-design.md",
  foundation: "Kumo 2.19.1; @podstead/ui/style.css",
  rules: [
    "Use the requesting agent task and session as context. Show only what is needed to identify, decide and act; do not repeat the conversation or explain obvious controls. Descriptions and helper text are absent by default. Keep labels, current state, errors and consequential action details visible; offer setup help on demand. Use short, everyday language.",
    "Compose what the user asked to see in this moment: one user decision and the next action. Do not build a dashboard shell or a reusable admin page.",
    "Use ResourceHeader for one 20px/600 h1, Section for 16px/600 h2, and Kumo Text for 14px body copy. Use sentence case and normal letter spacing.",
    "Use semantic Kumo colors, actual Text variants and shared CSS. Do not invent colors, typography or spacing per view.",
    "Use 4px within related text, 8px between controls, 16px between fields, and 24px between sections. Layout width is at most 760px.",
    "Show summary, state and next action first. Put detailed checks and optional forms behind DisclosureRow or Kumo Collapsible; open blockers by default.",
    "Use one primary action in the active task, secondary for supporting actions, ghost for refresh/reload, and LinkButton for navigation. Badge communicates status; Banner explains a problem.",
    "Group related content in one LayerCard; use rows and dividers inside it. Do not nest cards or turn every paragraph into a panel.",
    "Choose disclosure for the task at hand; never hide required decisions or blockers. When editing several items, keep one form open and preserve the other drafts.",
    "A completed save stays successful if refresh, preview or host delivery fails. Show a warning and retry only unfinished follow-up work. Preserve edits made during requests, keep upload recovery separate from form edits, and retain the specific conflict message. Show upload progress, Cancel and the upload result beside the file control.",
    "At phone widths use one column, 16px page gutters, 44px interactive targets and 16px form input text. Preserve browser zoom and keyboard focus.",
    "Verify screenshots at 320px, 390px and desktop in light and dark modes. Check hierarchy, first-screen usefulness, long text, keyboard behavior and errors, not just overflow.",
  ],
  generationPolicy:
    "Podstead ships no hosted pages and no recipes. Build a temporary view only when the user asks to see or edit something visually, and shape it around that request. A local coding agent composes it from @podstead/sdk and the @podstead/ui components using its build and preview tools, then closes the preview when the task ends. Follow the design rules, source checks and visual review. Use task/session context to remove repeated copy, never to infer permission or saved state. Without local authoring tools, keep the result in chat. Never infer authorization from UI state.",
};

export const registry = {
  version: "1",
  apiVersion: "0.1.0",
  design: designSystem,
  views: viewIds.map((id) => ({
    id,
    purpose: {
      "show-setup": "Create and configure private show metadata and artwork.",
      "episode-create": "Upload finished audio and save a private draft.",
      "episode-review":
        "Listen, inspect revisions and edit timestamp markers, video links and transcripts.",
      "release-publish": "Review exact frozen revisions and authorize publication.",
      "release-schedule": "Schedule or cancel a pinned episode release.",
      "episode-correct": "Compare working and released content; prepare a correction.",
      distribution: "Check the public feed, follow platform steps and track listing progress.",
    }[id],
    props: {
      slug: "string",
      id: "episode ID when applicable",
      releaseId: "release ID for release views",
    },
    operations:
      id === "distribution"
        ? ["get_distribution", "save_distribution"]
        : id.startsWith("release")
          ? ["get_release", "publish_release", "schedule_release", "cancel_release"]
          : [
              "get_podcast",
              "get_episode",
              "save_podcast",
              "save_episode",
              "prepare_upload",
              "preview_asset",
              "validate",
            ],
    permission: {
      distribution: "distribution:write",
      "release-publish": "releases:publish",
      "release-schedule": "releases:schedule",
      "show-setup": "drafts:write",
      "episode-create": "drafts:write",
      "episode-review": "drafts:write",
      "episode-correct": "drafts:write",
    }[id],
    states: ["loading", "empty", "ready", "saving", "conflict", "forbidden", "error"],
    delivery: ["react", "browser", "mcp-app"],
    minWidth: 320,
    accessibility: "Keyboard labeled controls, live status and native audio playback.",
    example: { view: id, slug: "my-show" },
  })),
  components: Object.entries({
    PodcastPicker: "Select a podcast from a list of options.",
    EpisodePicker: "Select an episode from a list of options.",
    AssetPicker: "Select an uploaded media asset from a list of options.",
    ResourceHeader: "Display the Podstead context breadcrumb and 20px/600 task title.",
    RangeField: "Continuous numeric slider with persistent label and output value.",
    StatusBadge: "Compact semantic badge for short resource or revision state.",
    ShowFields:
      "Controlled metadata fields for podcast title, notes, author, email, language, copyright holder or custom wording with a live preview, categories and flags.",
    EpisodeFields:
      "Controlled metadata fields for episode title, show notes, duration and explicit flag.",
    ShowNotesEditor: "Multiline plain-text editor for episode show notes.",
    ShowNotesPreview: "Pre-wrapped read-only display of plain-text show notes.",
    ArtworkPicker: "File input for square JPEG or PNG podcast artwork.",
    ArtworkPreview: "Square thumbnail preview of podcast artwork or empty state.",
    UploadControl: "Labeled file input for audio or image uploads.",
    UploadProgress: "Live status indicator for in-progress or completed uploads.",
    AudioPlayer: "Native HTML5 audio player with clickable chapter markers.",
    MediaDetails: "Summary of attached audio format and file size, such as MP3 · 2.5 MB.",
    MarkerList: "Ordered list of chapter marker seek buttons.",
    MarkerEditor: "Editable timestamp markers with playhead-aware addition and removal.",
    ContentLinkEditor:
      "Editable podcast:contentLink rows (Video link https address and Link text), at most 10.",
    TranscriptEditor:
      "podcast:transcript files with upload, replace, remove and a Captions toggle; at most 5.",
    TimecodeField: "Numeric seconds input for a chapter marker offset.",
    WorkingLiveIndicator:
      "Badge and revision numbers comparing working draft against released content.",
    RevisionSummary: "Compact summary of a resource title and revision number.",
    RevisionDiff:
      "Human-readable comparison of changed fields between working and released revisions.",
    ConflictNotice: "Alert banner explaining a revision conflict.",
    ReadinessReport: "Validation status badge or alert banner listing release blockers.",
    ReleaseSummary: "Definition list showing frozen release ID, revisions and status.",
    ScheduleField: "Native datetime-local picker for scheduled publication.",
    TimezoneSelect: "IANA timezone selector paired with ScheduleField.",
    SchedulePreview: "Resolved local time and UTC preview for a future scheduled release.",
    PublicationStatus: "Live status line for a release state, scheduled time and error.",
    TaskFrame: "Centered 760px max-width task container with responsive gutters.",
    Section: "Semantic 16px/600 h2 section wrapper with consistent field spacing.",
    ActionBar: "Wrapping horizontal bar for task action buttons and links.",
    LoadingState: "Live loading indicator with spinner icon.",
    EmptyState: "Secondary text message when no content is present.",
    ErrorState: "Error banner with alert role for recoverable failures.",
    ReturnToAgent: "Ghost button to send task results back to an embedded host.",
    EffectivePermissionSummary: "Secondary summary of operations available to the current actor.",
    PermissionRequired: "Status note naming the capability required from the podcast owner.",
    FeedAddress: "Read-only RSS feed input with copy button, verification email and external link.",
    DistributionReadiness: "Collapsible readiness summary and check list for directory submission.",
    DistributionDestination: "Collapsible platform row with setup links and progress form.",
    DisclosureRow:
      "Accessible collapsible section with heading trigger and visible status summary.",
    ExternalLink: "Kumo LinkButton that routes clicks through host openLink when embedded.",
    TaskStatus: "Polite live region for success, info or warning feedback.",
    TaskActions: "Feedback region paired with one primary action and up to two supporting actions.",
    TaskFeedbackRegion:
      "Focused error alert, pending spinner or polite status notice beside an action.",
  }).map(([id, purpose]) => ({
    id,
    purpose,
    controlled: true,
    propsTypes: `@podstead/ui#${id}`,
    states: ["ready", "disabled", "error"],
    compatibility: "React 19; Podstead API 0.1",
    sizing: "Responsive from 320px",
    accessibility: "Use provided labels and callbacks; no privileged credentials in props.",
  })),
};
