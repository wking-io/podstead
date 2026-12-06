type CommandHelp = {
  readonly usage: string;
  readonly summary: string;
  readonly options?: ReadonlyArray<string>;
};

const subcommands = new Map<string, CommandHelp>([
  [
    "login",
    {
      usage: "podstead login [URL] [--no-browser] [--upload-root DIR]",
      summary:
        "Sign in as yourself through your browser. The CLI keeps the session fresh on its own; it ends after 30 days without use or when you run podstead logout.",
      options: [
        "--no-browser            Print the sign-in link instead of opening it; paste the final address if the browser is elsewhere",
        "--upload-root DIR       Local folder that uploads may read from",
        "--profile FILE          Where to save the profile",
      ],
    },
  ],
  [
    "logout",
    {
      usage: "podstead logout [--profile FILE]",
      summary: "End the saved sign-in session on the studio and remove it from your profile.",
    },
  ],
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
        "--key KEY               Idempotency key; reuse it to retry safely (create, update)",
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
        "--key KEY               Idempotency key; reuse it to retry safely",
      ],
    },
  ],
  [
    "upload",
    {
      usage: "podstead upload [--show] SHOW FILE --upload-root DIR [--key KEY]",
      summary:
        "Upload finished MP3 or M4A audio, PNG or JPEG artwork, or a .srt, .vtt, .json, .html or .txt transcript. FILE must be inside the upload root. A relative FILE is read from the current folder when you run the command inside the upload root, and from the upload root otherwise.",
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
        "--key KEY               Idempotency key; reuse it to retry safely (create, revoke)",
      ],
    },
  ],
  [
    "access",
    {
      usage: "podstead access [show|full|set|mode] [review|agent] [--show SHOW] [--file FILE|-]",
      summary: "See or change this agent's own access, or switch the installation's agent mode.",
      options: [
        "show [--show SHOW]      Per-show summary of what you can publish, schedule, cancel and withdraw (default)",
        "full                    Give this agent every show and every permission it may hold",
        "set --file FILE|-       Apply capabilities, shows and allShows from JSON",
        "mode review|agent       Owner only: require review for releases, or give agents full access",
        "--key KEY               Idempotency key; reuse it to retry safely",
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
      summary:
        "Create, install, or preview a local workspace for building temporary UI on request.",
      options: [
        "--local                 Use the Podstead packages bundled with this CLI instead of npm (init)",
        "--skip-install          Write the workspace files without running npm install (init)",
        "--port PORT             Local preview port (dev, default: 5077)",
      ],
    },
  ],
]);

const showOption = "--show SHOW             Podcast slug";

const keyOption = "--key KEY               Idempotency key; reuse it to retry safely";

const fileOption = "--file FILE|-           JSON input file or - for stdin";

const releaseIdOption = "--id ID                 Release ID";

const waitOption = "--wait                  Wait until a queued or publishing release finishes";

const afterOption = "--after CURSOR          Pagination cursor";

const actions = new Map<string, CommandHelp>([
  [
    "podcast list",
    {
      usage: "podstead podcast list [--after CURSOR]",
      summary: "List podcasts.",
      options: [afterOption],
    },
  ],
  [
    "podcast get",
    {
      usage: "podstead podcast get SHOW",
      summary: "Read a podcast's draft and released settings.",
    },
  ],
  [
    "podcast create",
    {
      usage: "podstead podcast create SHOW [--title TITLE] [--key KEY]",
      summary: "Create a podcast. Nothing is published.",
      options: ["--title TITLE           Podcast title (default: the slug)", keyOption],
    },
  ],
  [
    "podcast update",
    {
      usage: "podstead podcast update SHOW --file FILE|- [--revision N] [--key KEY]",
      summary: "Save show settings as a private draft. Fields you leave out keep their values.",
      options: [
        fileOption,
        "--revision N            Draft revision you last read (default: the current draft)",
        keyOption,
      ],
    },
  ],
  [
    "episode create",
    {
      usage: "podstead episode create --show SHOW --file FILE|- [--id ID] [--key KEY]",
      summary: "Create a private episode draft.",
      options: [
        showOption,
        fileOption,
        "--id ID                 Episode ID (default: made from --key)",
        keyOption,
      ],
    },
  ],
  [
    "episode update",
    {
      usage:
        "podstead episode update --show SHOW --id ID --file FILE|- [--revision N] [--carry-markers] [--key KEY]",
      summary: "Save changes to a private episode draft. Fields you leave out keep their values.",
      options: [
        showOption,
        "--id ID                 Episode ID",
        fileOption,
        "--revision N            Draft revision you last read (default: the current draft)",
        "--carry-markers         Keep chapter markers when you replace the audio",
        keyOption,
      ],
    },
  ],
  [
    "episode get",
    {
      usage: "podstead episode get --show SHOW --id ID",
      summary: "Read an episode's draft and released revisions.",
      options: [showOption, "--id ID                 Episode ID"],
    },
  ],
  [
    "episode validate",
    {
      usage: "podstead episode validate --show SHOW [--id ID]",
      summary: "Check that the show, or an episode, is ready to release.",
      options: [showOption, "--id ID                 Episode ID (default: check the show)"],
    },
  ],
  [
    "release prepare",
    {
      usage:
        "podstead release prepare --show SHOW [--show-revision N] [--episode ID --revision N] [--withdraw] [--key KEY]",
      summary: "Freeze the revisions to release. Nothing is public yet.",
      options: [
        showOption,
        "--show-revision N       Show draft revision to release (required for the first release)",
        "--episode ID            Episode ID",
        "--revision N            Episode draft revision to release",
        "--withdraw              Remove the episode from the feed instead",
        keyOption,
      ],
    },
  ],
  [
    "release publish",
    {
      usage: "podstead release publish --show SHOW --id ID [--wait] [--key KEY]",
      summary: "Publish a prepared release.",
      options: [showOption, releaseIdOption, waitOption, keyOption],
    },
  ],
  [
    "release schedule",
    {
      usage: "podstead release schedule --show SHOW --id ID --at TIMESTAMP [--key KEY]",
      summary: "Publish a prepared release at a later time.",
      options: [
        showOption,
        releaseIdOption,
        "--at TIMESTAMP          ISO 8601 time with a UTC offset",
        keyOption,
      ],
    },
  ],
  [
    "release cancel",
    {
      usage: "podstead release cancel --show SHOW --id ID [--key KEY]",
      summary: "Cancel a release before it starts.",
      options: [showOption, releaseIdOption, keyOption],
    },
  ],
  [
    "release retry",
    {
      usage: "podstead release retry --show SHOW --id ID [--wait] [--key KEY]",
      summary: "Retry an accepted release that failed.",
      options: [showOption, releaseIdOption, waitOption, keyOption],
    },
  ],
  [
    "release get",
    {
      usage: "podstead release get --show SHOW --id ID [--wait]",
      summary: "Read a release's status.",
      options: [showOption, releaseIdOption, waitOption],
    },
  ],
  [
    "release list",
    {
      usage: "podstead release list --show SHOW [--after CURSOR]",
      summary: "List releases.",
      options: [showOption, afterOption],
    },
  ],
  [
    "grant create",
    {
      usage: "podstead grant create --file FILE|- [--output-credential FILE] [--key KEY]",
      summary: "Create a scoped agent grant and save its credential to a private file.",
      options: [
        "--file FILE|-           Grant JSON file, or - for stdin",
        "--output-credential F   Where to write the private credential file",
        keyOption,
      ],
    },
  ],
  [
    "grant revoke",
    {
      usage: "podstead grant revoke ID [--key KEY]",
      summary: "Revoke an agent grant.",
      options: [keyOption],
    },
  ],
]);

const helpEntry = (family?: string, action?: string) => {
  const specific = family && action ? actions.get(`${family} ${action}`) : undefined;

  if (specific) {
    return { command: `${family} ${action}`, entry: specific };
  }

  const entry = family ? subcommands.get(family) : undefined;

  return entry && family ? { command: family, entry } : undefined;
};

const topLevelCommands = [
  "login [URL] [--no-browser]",
  "logout",
  "connect URL [--token-file FILE | --access-jwt-file FILE]",
  "call OPERATION --file input.json|-",
  "podcast list|get|create|update",
  "episode create|update|get|validate",
  "upload [--show] SHOW FILE --upload-root DIR [--key KEY]",
  "release prepare|publish|schedule|cancel|retry|get|list --show SHOW",
  "grant list|create|revoke",
  "access [show|full|set|mode review|agent] [--show SHOW]",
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

export function helpPayload(family?: string, action?: string) {
  const found = helpEntry(family, action);

  if (found) {
    return { command: found.command, ...found.entry };
  }

  return {
    usage: "podstead <command> [--json] [--profile FILE]",
    commands: topLevelCommands,
    note,
  };
}

export function formatHelp(family?: string, action?: string): string {
  const entry = helpEntry(family, action)?.entry;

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
