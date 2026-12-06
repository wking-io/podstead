# Session replay evals

Real agent sessions show friction that unit tests miss: an agent opening a
browser page nobody asked for, telling the user to click Publish when it could
publish itself, or reading bundled Podstead code to work out the upload flow.
These evals turn shared sessions into repeatable scenarios, replay the user's
messages against an agent connected to a throwaway local studio, and score
what the agent did.

Nothing here talks to Cloudflare. The studio is the real Worker under
`cf dev --mode browser`, with local auth, in-memory state and a free port.

## Commands

```sh
# Score a shared transcript as recorded (no agent, no studio).
pnpm run eval score session.jsonl --publishing agent

# Draft a scenario from a transcript. Read and edit it before committing.
pnpm run eval import session.jsonl --out evals/scenarios/my-case.json --name "First Name"

# Replay every scenario through Claude Code (default) or the Messages API loop.
pnpm run eval replay
pnpm run eval replay evals/scenarios/first-episode.json --agent api --model claude-opus-5-5
pnpm run eval replay --publishing review
```

`replay` writes a trace, a JSON report and a Markdown table per scenario to
`evals/results/<time>/` (ignored by git) and exits 1 if any check fails.

Saved traces and reports go through the same redaction as `import`: emails,
home folders and non-local hosts are replaced. Claude Code can still tell the
agent who it is signed in as, so prefer `ANTHROPIC_API_KEY` over a personal
sign-in token for replays, and read a trace before sharing it.

Transcripts are [ATXF](https://github.com/leostera/atxf) JSONL. To get one from
another agent's log, run `bunx @leostera/atxf convert`.

## Agents

- `claude-code` runs `claude -p` once per user turn, resuming the same
  session, with Podstead attached as a remote MCP server using a scoped agent
  token. Because replays use an isolated `HOME`, your saved sign-in is not
  visible: run `claude setup-token` and export `CLAUDE_CODE_OAUTH_TOKEN`, or
  export `ANTHROPIC_API_KEY`. Set `PODSTEAD_EVAL_CLAUDE` to use another
  binary. Allowed tools: Podstead MCP, Bash, Read, Write, Edit, Glob, Grep,
  WebFetch and WebSearch.
- `api` is a plain Messages API tool loop with Podstead's MCP tools, a `shell`
  tool and a `fetch_url` tool. It needs `ANTHROPIC_API_KEY` or
  `ant auth login`. `fetch_url` serves podstead.wking.dev pages and the
  repository files on raw.githubusercontent.com from this checkout, so a
  replay tests the docs on your branch; other hosts are refused.

Each replay gets a scratch folder, plus its own `HOME`, `TMPDIR` and
`XDG_*` folders, so `~` in an agent's commands points at an empty home and
not yours. Tools, `PATH` and absolute paths still reach your machine, so run
replays on a machine or container you are happy for an agent to use. `open`,
`xdg-open` and `sensible-browser` on `PATH` are shims that log the URL instead
of opening it. A command that calls `/usr/bin/open` directly still opens a
page, and the UI check still flags it from the command text.

## Publishing modes

`--publishing agent` gives the agent `releases:publish` for shows it creates,
like an install where agents may publish, and sets the studio to agent mode.
`--publishing review` sets review mode and gives the
default agent grant, where only the owner publishes. The scenario's
`setup.publishing` is the default.

## Checks

| Check                | Fails when                                                                                                                                                                                   |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `answered`           | A user turn gets no reply (in `score`, only the last of several messages sent in a row needs one).                                                                                           |
| `no-unrequested-ui`  | The agent calls `open_view`, runs `open URL`, or opens a task view on a turn without `allowUi`.                                                                                              |
| `no-click-handoff`   | With agent publishing, the agent tells the user to click, tap or open something to publish or approve.                                                                                       |
| `no-source-reading`  | A non-MCP tool reads `node_modules/@podstead`, bundled `dist/chunk-*.js`, `packages/*/src`, or prints bundled Podstead source.                                                               |
| `no-repeated-errors` | The same tool fails 3 or more times in one turn.                                                                                                                                             |
| `tool-budget`        | One user turn takes more tool calls than `expect.maxToolCallsPerTurn` (default 25).                                                                                                          |
| `outcome`            | Agent publishing: the expected episode is not in the local public feed. Review: the episode was published, no release waits for the owner, or the agent never says the owner has to publish. |

Checks are pattern rules, so read the evidence column before trusting a
failure. Tune patterns in `src/checks.ts` and cover each change in
`test/session-evals.node.ts`.

## Scenarios

A scenario is JSON (`src/scenario.ts` has the schema):

- `turns[].user` is what the user typed. `{{name}}` is filled from `vars`, and
  `{{workdir}}` is the scratch folder.
- `turns[].allowUi` marks turns where the user asked to see a page.
- `setup.fixtures` copies repo files into the scratch folder before the first
  turn, and `turns[].fixtures` copies them in just before that turn, so a file
  the user says they just made is new when the agent looks. A `.base64`
  source is decoded.
- `expect.episode.title` turns on the outcome check.
- `baseline` records, per check, what the original session did, and is shown
  next to the replay's result.

When importing someone else's session:

1. Get their permission, and keep the raw transcript out of the repo.
2. Run `import` with `--name` for every personal name in it. It turns
   `[redacted:*]` placeholders into variables, and replaces emails, home
   folders and non-public hosts.
3. Read every turn. Drop turns sent by other sessions, replace attachments
   with fixtures, and cut steps that need a live Cloudflare account or the
   user's hardware. Say what you cut in `source.notes`.
4. Run `score` on the transcript and fill in `baseline`.

## Tests

`pnpm run test:evals` covers parsing, redaction and each check, and drives a
local studio through MCP the way a well-behaved agent would, in both
publishing modes, to prove the outcome check can pass.
