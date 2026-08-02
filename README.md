# Creative Agent

Creative Agent is a local-first Codex plugin for researching and developing YouTube titles and thumbnails. It combines five focused skills with a bundled MCP server and keeps the user's library under `~/.creative-inspo-agent/`.

## Core loop

1. Start with a video idea or creative brief.
2. Search the local inspiration library.
3. If the library is weak, search public YouTube and import selected references.
4. Review a concise visual shortlist and curate it together.
5. Develop paired title-and-thumbnail directions and choose one.
6. Generate and iterate without overwriting earlier rounds.
7. Create or publish a standalone board only when requested.

## Skills

- `creative-inspo` leads the complete brief-first workflow.
- `import-youtube-inspo` imports public videos, channels, and playlists atomically.
- `find-youtube-inspo` searches and curates title and thumbnail references.
- `generate-inspo` develops paired directions and iterates on selected assets.
- `create-inspo-page` creates an optional standalone visual board.

## Sign in

The plugin needs an OpenAI API key for embeddings and a YouTube Data API key for public YouTube reads. Run the packaged setup script from the installed plugin root:

```sh
node mcp/setup.mjs
```

Enter both keys only into the script's interactive no-echo prompts. Never paste them into a Codex conversation, MCP tool input, command argument, or log. The keys are stored locally with restrictive permissions. OAuth is not required.

## MCP tools

The bundled `creative-inspo-agent` server exposes:

- `get_library_status`
- `search_library`
- `list_library_videos`
- `get_library_videos`
- `search_youtube`
- `prepare_youtube_import`
- `commit_youtube_import`

Import is deliberately two-phase. Preparation resolves sources, excludes videos under 180 seconds, and stages thumbnails. Commit accepts the completed factual thumbnail descriptions, creates embeddings, and applies one atomic upsert.

## Develop from a checkout

Use Node.js 24 and pnpm 11:

```sh
pnpm install
node mcp/setup.mjs
pnpm validate
```

Repository CLI commands remain available for development:

```sh
pnpm cli status
pnpm cli videos list
```

The plugin manifest lives at `.codex-plugin/plugin.json`, its server configuration lives at `.mcp.json`, and the canonical skills live under `skills/`.
