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
  version: "5",
  guide: "docs/ui-design.md",
  foundation: "Kumo 2.19.1; @podstead/ui/style.css",
  rules: [
    "Use the requesting agent task and session as context. Show only what is needed to identify, decide and act; do not repeat the conversation or explain obvious controls. Descriptions and helper text are absent by default. Keep labels, current state, errors and consequential action details visible; offer setup help on demand. Use short, everyday language.",
    "Start with a task recipe, one user decision and the next action; do not build a dashboard shell.",
    "Use ResourceHeader for one 20px/600 h1, Section for 16px/600 h2, and Kumo Text for 14px body copy. Use sentence case and normal letter spacing.",
    "Use semantic Kumo colors, actual Text variants and shared CSS. Do not invent colors, typography or spacing per view.",
    "Use 4px within related text, 8px between controls, 16px between fields, and 24px between sections. Layout width is at most 760px.",
    "Show summary, state and next action first. Put detailed checks and optional forms behind DisclosureRow or Kumo Collapsible; open blockers by default.",
    "Use one primary action in the active task, secondary for supporting actions, ghost for refresh/reload, and LinkButton for navigation. Badge communicates status; Banner explains a problem.",
    "Group related content in one LayerCard; use rows and dividers inside it. Do not nest cards or turn every paragraph into a panel.",
    "Distribution keeps one platform form open and preserves other drafts. Other recipes must choose disclosure for their task; never hide required decisions or blockers.",
    "A completed save stays successful if refresh, preview or host delivery fails. Show a warning and retry only unfinished follow-up work. Preserve edits made during requests, keep upload recovery separate from form edits, and retain the specific conflict message.",
    "At phone widths use one column, 16px page gutters, 44px interactive targets and 16px form input text. Preserve browser zoom and keyboard focus.",
    "Verify screenshots at 320px, 390px and desktop in light and dark modes. Check hierarchy, first-screen usefulness, long text, keyboard behavior and errors, not just overflow.",
  ],
  generationPolicy:
    "Use open_view for a shipped view. A local coding agent can compose an ad hoc view with @podstead/sdk and @podstead/ui using its build and preview tools. Follow shared recipes, source checks and visual review; new layouts do not inherit a recipe's tested status. Use task/session context to remove repeated copy, never to infer permission or saved state. For distribution, use DistributionRecipe with typed data and named callbacks. open_view accepts registered view IDs and context, not generated source. Without local authoring tools, use a shipped view or text/tool results. Never infer authorization from UI state.",
  standaloneRecipes: [
    {
      id: "type-effects",
      purpose: "Adjust a wordmark's elastic distortion and download the rendered artwork.",
      scope: "Standalone PODSTEAD tool; not a server task or inline MCP App.",
      maturity: "tested",
      version: "1",
      implementation: "sites/podstead/src/main.tsx",
      composition: [
        "TaskFrame",
        "ResourceHeader",
        "Section",
        "RangeField",
        "DisclosureRow",
        "TaskActions",
      ],
      supportedHosts: ["browser"],
      testedStates: ["ready", "original", "edited", "empty", "font-error", "load-error", "export"],
      evidence: ["sites/podstead/test/editor.spec.ts", "sites/podstead/test/visual.spec.ts"],
      limitations: [
        "The supplied Die Grotesk wordmark is a raster source for PODSTEAD only",
        "Other text in Die Grotesk requires the user's local font file",
        "PNG export; no vector output or inline host integration",
      ],
    },
  ],
  recipes: [
    {
      id: "edit",
      purpose: "Create or update private metadata.",
      composition: [
        "TaskFrame",
        "ResourceHeader",
        "Section",
        "ShowFields",
        "EpisodeFields",
        "ActionBar",
        "TaskStatus",
      ],
      responsive: "One field column on phones; save is the sole primary action.",
    },
    {
      id: "review",
      purpose: "Inspect media before deciding what to change.",
      composition: [
        "TaskFrame",
        "ResourceHeader",
        "AudioPlayer",
        "WorkingLiveIndicator",
        "Section",
        "MarkerEditor",
        "DisclosureRow",
      ],
      responsive: "Playback and revision state first; detailed differences below a disclosure.",
    },
    {
      id: "release",
      purpose: "Authorize a specific frozen release.",
      composition: [
        "TaskFrame",
        "ResourceHeader",
        "ReleaseSummary",
        "ReadinessReport",
        "ScheduleField",
        "ActionBar",
      ],
      responsive: "Show what will become public before the single publish or schedule action.",
    },
    {
      id: "distribution",
      purpose: "Prepare a feed and track platform setup.",
      composition: [
        "TaskFrame",
        "ResourceHeader",
        "FeedAddress",
        "DistributionReadiness",
        "Section",
        "DisclosureRow",
        "DistributionDestination",
        "TaskStatus",
      ],
      responsive:
        "Compact feed/readiness summary above platform rows. One platform form open at a time.",
    },
  ].map((recipe) => ({
    ...recipe,
    version: "1",
    maturity: recipe.id === "distribution" ? "tested" : "guidance",
    owner: "Podstead maintainers",
    implementation:
      recipe.id === "distribution"
        ? "@podstead/ui#DistributionRecipe"
        : "Existing TaskView; typed recipe migration pending",
    supportedHosts: ["browser", "mcp-app"],
    testedStates:
      recipe.id === "distribution"
        ? [
            "loading",
            "unavailable",
            "empty",
            "ready",
            "read-only",
            "dirty",
            "saving",
            "success",
            "validation-error",
            "conflict",
            "error",
            "handoff-warning",
          ]
        : [],
    evidence:
      recipe.id === "distribution"
        ? [
            "test/browser/distribution-task.spec.ts",
            "test/browser/ui-guardrails.spec.ts",
            "test/visual/recipes.spec.ts",
            "test/ui/recipe-types.ts",
          ]
        : [],
    limitations:
      recipe.id === "distribution"
        ? [
            "Shipped podcast platforms only",
            "No automated directory registration",
            "Automated checks do not replace real-device or assistive-technology review",
          ]
        : ["Composition remains advisory; use the shipped TaskView"],
    constraints:
      recipe.id === "distribution"
        ? [
            "Required report, drafts and named action callbacks in ready state",
            "One open platform; one primary save action",
            "At most two supporting actions per TaskActions",
            "No children, arbitrary markup, styles or action variants in recipe props",
            "Saved badges derive from the server record",
          ]
        : [],
  })),
};

export const registry = {
  version: "1",
  apiVersion: "0.2.0",
  resourceUri: "ui://r2cast/task-v1.html",
  design: designSystem,
  views: viewIds.map((id) => ({
    id,
    purpose: {
      "show-setup": "Create and configure private show metadata and artwork.",
      "episode-create": "Upload finished audio and save a private draft.",
      "episode-review": "Listen, inspect revisions and edit timestamp markers.",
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
  components: [
    "PodcastPicker",
    "EpisodePicker",
    "AssetPicker",
    "ResourceHeader",
    "RangeField",
    "StatusBadge",
    "ShowFields",
    "EpisodeFields",
    "ShowNotesEditor",
    "ShowNotesPreview",
    "ArtworkPicker",
    "ArtworkPreview",
    "UploadControl",
    "UploadProgress",
    "AudioPlayer",
    "MediaDetails",
    "MarkerList",
    "MarkerEditor",
    "TimecodeField",
    "WorkingLiveIndicator",
    "RevisionSummary",
    "RevisionDiff",
    "ConflictNotice",
    "ReadinessReport",
    "ReleaseSummary",
    "ScheduleField",
    "TimezoneSelect",
    "PublicationStatus",
    "TaskFrame",
    "Section",
    "ActionBar",
    "LoadingState",
    "EmptyState",
    "ErrorState",
    "ReturnToAgent",
    "EffectivePermissionSummary",
    "PermissionRequired",
    "FeedAddress",
    "DistributionReadiness",
    "DistributionDestination",
    "DisclosureRow",
    "TaskStatus",
    "TaskActions",
    "TaskFeedbackRegion",
    "DistributionRecipe",
  ].map((id) => ({
    id,
    purpose: id.replaceAll(/([a-z])([A-Z])/g, "$1 $2"),
    controlled: true,
    propsTypes: `@podstead/ui#${id}`,
    states: ["ready", "disabled", "error"],
    compatibility: "React 19; Podstead API 0.2",
    sizing: "Responsive from 320px",
    accessibility: "Use provided labels and callbacks; no privileged credentials in props.",
  })),
};
