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
      summary: "Save a control-plane connection profile. Resets previously saved auth headers.",
      options: [
        "--token-file FILE       Bearer token JSON file",
        "--access-jwt-file FILE  Cloudflare Access JWT file",
        "--upload-root DIR       Authorized local folder for uploads",
        "--profile FILE          Profile path",
      ],
    },
  ],
  [
    "call",
    {
      usage: "podstead call OPERATION --file input.json",
      summary: "Invoke any canonical Podstead operation with JSON input (use --file - for stdin).",
    },
  ],
  [
    "podcast",
    {
      usage: "podstead podcast list|get|create|update [SHOW] [--file FILE]",
      summary: "List, inspect, create, or update podcasts.",
      options: [
        "--show SHOW             Podcast slug",
        "--title TITLE           Podcast title (create)",
        "--revision N            Expected working revision (update)",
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
        "--revision N            Expected working revision",
        "--carry-markers         Preserve existing chapter markers on audio replacement",
        "--file FILE|-           JSON input file or - for stdin",
      ],
    },
  ],
  [
    "upload",
    {
      usage: "podstead upload [--show] SHOW FILE --upload-root DIR [--key KEY]",
      summary:
        "Upload finished MP3, M4A, PNG, JPEG, or a .srt, .vtt, .json, .html or .txt transcript from the authorized local folder.",
      options: [
        "--show SHOW             Podcast slug",
        "--upload-root DIR       Authorized local upload folder",
        "--key KEY               Idempotency key for resumable uploads",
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
        "--show-revision N       Show working revision (prepare)",
        "--revision N            Episode working revision (prepare)",
        "--withdraw              Prepare a withdrawal release",
        "--at TIMESTAMP          ISO-8601 timestamp with offset (schedule)",
        "--wait                  Wait for queued or publishing releases to finish",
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
        "--file FILE|-           Grant specification JSON or - for stdin (create)",
        "--output-credential F   Path to write the private credential file (create)",
      ],
    },
  ],
  [
    "view",
    {
      usage: "podstead view VIEW --show SHOW [--episode ID] [--release ID]",
      summary: "Open a focused task view link.",
    },
  ],
  [
    "mcp",
    {
      usage: "podstead mcp --stdio [--upload-root DIR]",
      summary: "Start the local stdio MCP server.",
      options: [
        "--stdio                 Required flag to start stdio transport",
        "--upload-root DIR       Authorized local folder for upload_file and migrations",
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
      summary: "Run @podstead/installer when installed, or use podstead-install directly.",
      options: [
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
      summary: "Initialize, install, or preview a local task-UI workspace.",
      options: [
        "--local                 Pack local Podstead tarballs instead of using npm registry pins",
        "--skip-install          Prepare workspace files without running npm install",
        "--port PORT             Loopback preview port (default: 5077)",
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
  "mcp --stdio",
  "migration inspect|download|verify|redirect --file input.json|- --upload-root DIR",
  "install [--validate | --plan] --file installation.local.json",
  "workspace init DIRECTORY [--local] [--skip-install]",
  "workspace install DIRECTORY",
  "workspace dev [DIRECTORY] [--port 5077]",
];

const note =
  "release and episode operations require --show or a positional show; --key reuses idempotency; --file - reads JSON from stdin. --yes never bypasses server permissions.";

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
