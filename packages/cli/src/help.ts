type CommandHelp = {
  readonly usage: string;
  readonly summary: string;
  readonly options?: ReadonlyArray<string>;
};

const subcommands = new Map<string, CommandHelp>([
  [
    "connect",
    {
      usage:
        "podstead connect URL [--token-file FILE | --access-jwt-file FILE] [--upload-root DIR]",
      summary:
        "Save a connection profile for your management URL. Replaces any saved sign-in headers.",
      options: [
        "--token-file FILE       Agent credential file (JSON with a token field)",
        "--access-jwt-file FILE  File holding your Cloudflare Access sign-in token",
        "--upload-root DIR       Local folder that uploads may read from",
        "--profile FILE          Where to save the profile",
      ],
    },
  ],
  [
    "call",
    {
      usage: "podstead call OPERATION --file input.json",
      summary: "Run any Podstead operation with JSON input. Use --file - to read from stdin.",
    },
  ],
  [
    "podcast",
    {
      usage: "podstead podcast list|get|create|update [SHOW] [--file FILE]",
      summary: "List, inspect, create, or update podcasts.",
      options: [
        "--show SHOW             Podcast slug",
        "--slug SLUG             Podcast slug instead of a positional slug or --show (create)",
        "--title TITLE           Podcast title (create)",
        "--revision N            Draft revision you last read (update)",
        "--after CURSOR          Pagination cursor (list)",
        "--file FILE|-           JSON input file or - for stdin (update)",
      ],
    },
  ],
  [
    "episode",
    {
      usage: "podstead episode create|update|get|validate --show SHOW [--id ID] [--file FILE|-]",
      summary: "Create, update, inspect, or validate episode drafts.",
      options: [
        "--show SHOW             Podcast slug",
        "--id ID                 Episode ID",
        "--revision N            Draft revision you last read",
        "--carry-markers         Keep chapter markers when you replace the audio",
        "--file FILE|-           JSON input file or - for stdin",
      ],
    },
  ],
  [
    "upload",
    {
      usage: "podstead upload [--show] SHOW FILE --upload-root DIR [--key KEY]",
      summary:
        "Upload finished MP3 or M4A audio, PNG or JPEG artwork, or a .srt, .vtt, .json, .html or .txt transcript from the upload folder.",
      options: [
        "--show SHOW             Podcast slug",
        "--upload-root DIR       Local folder that uploads may read from",
        "--key KEY               Idempotency key; reuse it to resume an upload",
      ],
    },
  ],
  [
    "release",
    {
      usage: "podstead release prepare|publish|schedule|cancel|retry|get|list --show SHOW",
      summary: "Prepare, publish, schedule, cancel, retry, or inspect releases.",
      options: [
        "--show SHOW             Podcast slug",
        "--id ID                 Release ID",
        "--episode ID            Episode ID (prepare)",
        "--show-revision N       Podcast draft revision to release (prepare)",
        "--revision N            Episode draft revision to release (prepare)",
        "--withdraw              Prepare a withdrawal release",
        "--at TIMESTAMP          ISO 8601 time with a UTC offset (schedule)",
        "--after CURSOR          Pagination cursor (list)",
        "--wait                  Wait until a queued or publishing release finishes",
        "--key KEY               Idempotency key",
      ],
    },
  ],
  [
    "grant",
    {
      usage: "podstead grant list|create|revoke [ID] [--file FILE|-]",
      summary: "List, create, or revoke scoped agent grants.",
      options: [
        "--file FILE|-           Grant JSON file, or - for stdin (create)",
        "--output-credential F   Where to write the private credential file (create)",
      ],
    },
  ],
  [
    "backup",
    {
      usage: "podstead backup [--out DIR] [--show SHOW]",
      summary:
        "Save each podcast's metadata to SHOW.ndjson plus directory.json. Media is not included; copy both R2 buckets separately.",
      options: [
        "--out DIR               Folder to write to (default: a new backups/TIMESTAMP folder)",
        "--show SHOW             Back up one podcast instead of all of them",
      ],
    },
  ],
  [
    "restore",
    {
      usage: "podstead restore DIR [--dry-run] [--show SHOW]",
      summary:
        "Restore podcasts from a backup folder into empty addresses. Copy the public R2 files into this installation's public bucket first, with the same keys. Safe to run again after an interruption.",
      options: [
        "--dry-run               Check the backup, the target and the public R2 files without changing anything",
        "--show SHOW             Restore one podcast instead of every SHOW.ndjson in DIR",
      ],
    },
  ],
  [
    "view",
    {
      usage: "podstead view VIEW --show SHOW [--episode ID] [--release ID]",
      summary: "Return a link to a focused task view.",
    },
  ],
  [
    "mcp",
    {
      usage: "podstead mcp --stdio [--upload-root DIR]",
      summary: "Start the local stdio MCP server.",
      options: [
        "--stdio                 Required. Talk to the client over stdin and stdout",
        "--upload-root DIR       Local folder for upload_file and migration downloads",
      ],
    },
  ],
  [
    "migration",
    {
      usage: "podstead migration inspect|download|verify|redirect --file FILE|- --upload-root DIR",
      summary: "Inspect, download, verify, or redirect an existing podcast RSS feed.",
      options: [
        "--confirm-owner EMAIL   With inspect and a snapshot: the owner confirms a locked feed is theirs",
      ],
    },
  ],
  [
    "install",
    {
      usage: "podstead install [--validate | --plan] [--file installation.local.json]",
      summary:
        "Run @podstead/installer if it is installed. You can also run podstead-install directly.",
      options: [
        "--file FILE                     Installation file (default: installation.local.json)",
        "--validate                      Check the installation file without changing anything",
        "--plan                          Show infrastructure changes without applying them",
        "--yes                           Apply the reviewed plan without asking",
        "--no-input                      Never prompt",
        "--confirm-media-host-change     Allow moving an installed mediaHost; old feed and audio URLs stop working",
        "--confirm-control-host-change   Allow moving an installed controlHost; MCP clients must reconnect",
      ],
    },
  ],
  [
    "workspace",
    {
      usage:
        "podstead workspace init|install|dev [DIRECTORY] [--local] [--skip-install] [--port 5077]",
      summary: "Create, install, or preview a local workspace for building task views.",
      options: [
        "--local                 Use the Podstead packages bundled with this CLI instead of npm (init)",
        "--skip-install          Write the workspace files without running npm install (init)",
        "--port PORT             Local preview port (dev, default: 5077)",
      ],
    },
  ],
]);

export const topLevelCommands = [
  "connect URL [--token-file FILE | --access-jwt-file FILE]",
  "call OPERATION --file input.json|-",
  "podcast list|get|create|update",
  "episode create|update|get|validate",
  "upload [--show] SHOW FILE --upload-root DIR [--key KEY]",
  "release prepare|publish|schedule|cancel|retry|get|list --show SHOW",
  "grant list|create|revoke",
  "view VIEW --show SHOW [--episode ID]",
  "backup [--out DIR] [--show SHOW]",
  "restore DIR [--dry-run] [--show SHOW]",
  "mcp --stdio",
  "migration inspect|download|verify|redirect --file input.json|- --upload-root DIR",
  "install [--validate | --plan] [--file installation.local.json]",
  "workspace init DIRECTORY [--local] [--skip-install]",
  "workspace install DIRECTORY",
  "workspace dev [DIRECTORY] [--port 5077]",
];

const note =
  "release and episode commands need --show or the show slug as an argument. Reuse a --key to retry the same action safely. --file - reads JSON from stdin. --yes never bypasses server permissions.";

export function helpPayload(family?: string) {
  const entry = family ? subcommands.get(family) : undefined;

  if (entry && family) {
    return { command: family, ...entry };
  }

  return {
    usage: "podstead <command> [--json] [--profile FILE]",
    commands: topLevelCommands,
    note,
  };
}

export function formatHelp(family?: string): string {
  const entry = family ? subcommands.get(family) : undefined;

  if (entry) {
    const lines = [`Usage: ${entry.usage}`, "", entry.summary];

    if (entry.options?.length) {
      lines.push("", "Options:", ...entry.options.map((line) => `  ${line}`));
    }

    return lines.join("\n");
  }

  return [
    "Usage: podstead <command> [--json] [--profile FILE] [-h|--help] [-v|--version]",
    "",
    "Commands:",
    ...topLevelCommands.map((line) => `  ${line}`),
    "",
    note,
    "Run `podstead <command> --help` for subcommand details.",
  ].join("\n");
}
