# Creative Agent plugin setup

This guide covers credential setup and validation after the Creative Agent plugin has been
installed in Codex. Plugin installation and marketplace wiring are handled separately.

## Safety boundaries

- Never ask the user to paste an API key into chat or an MCP tool input.
- Never put a key in a command argument, committed file, log, or tool result.
- Run the packaged setup script in a real interactive terminal and let the user type directly into
  its no-echo prompts.
- Use a YouTube Data API key for public videos, channels, playlists, and search. OAuth and private
  YouTube data are outside the first plugin version.

## 1. Inspect plugin status

Call the plugin's `get_library_status` tool. It reports:

- The local storage and database paths.
- The number of stored videos.
- Whether OpenAI and YouTube credentials are configured.

The tool never returns either key. By default, state lives under:

```text
~/.creative-inspo-agent/
  auth.json
  config.json
  creative-agent.sqlite
  assets/thumbnails/
  staging/
  boards/
```

Set `CREATIVE_AGENT_HOME` for the MCP server and setup command when another root is required. Do
not move or merge an existing root without explicit approval.

## 2. Sign in with API keys

If either credential is missing, resolve the installed plugin root from the loaded skill path and
run:

```sh
node <plugin-root>/mcp/setup.mjs
```

The script shows non-secret status, then prompts separately for:

1. An OpenAI API key used for text embeddings.
2. A YouTube Data API key used for public YouTube reads.

It prints direct links for creating the keys:

- OpenAI API keys: <https://platform.openai.com/api-keys>. API usage is billed separately from a
  ChatGPT subscription.
- Enable YouTube Data API v3:
  <https://console.cloud.google.com/apis/library/youtube.googleapis.com>.
- Create and restrict the Google Cloud API key:
  <https://console.cloud.google.com/apis/credentials>.

When a key is already configured, submitting an empty prompt preserves it. The script stores the
keys together in `auth.json` with owner-only permissions and prints only boolean completion status.

Call `get_library_status` again afterward. Do not claim setup succeeded unless both credential
flags are true.

## 3. Verify the library workflow

- Use `list_library_videos` to inspect an existing library without changing it.
- Use `search_library` with keyword mode for a no-cost local smoke test.
- Semantic search requires the configured OpenAI key and makes an embeddings request.
- Public YouTube search and imports require the configured YouTube key.
- Import only user-selected sources. `prepare_youtube_import` stages eligible videos and
  thumbnails; `commit_youtube_import` persists the complete described batch atomically.

An empty library is valid. Do not invent an initial collection.

## Develop from this checkout

Development requires Node.js 24 or newer and pnpm 11:

```sh
pnpm install --frozen-lockfile
pnpm build:mcp
pnpm validate
```

`pnpm build:mcp` creates the installable stdio server, setup command, and the platform-native
SQLite vector extension beneath `mcp/`. `pnpm validate` covers formatting, TypeScript and Effect
diagnostics, linting, tests, the CLI build, the MCP bundle, and all five skills.

Repository-only CLI commands remain available for lower-level development checks:

```sh
pnpm cli status
pnpm cli videos list --limit 5 --format table
```

## Ready checklist

- The plugin manifest and all five skills validate.
- The bundled MCP server starts without repository `node_modules`.
- `get_library_status` reports the intended local root.
- OpenAI and YouTube credential flags are true after interactive setup.
- Local list and keyword search work.
- Any approved semantic or live YouTube smoke test succeeds.
- No secret value appears in chat, command arguments, logs, or MCP results.
