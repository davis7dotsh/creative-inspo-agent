# Creative Agent product specification

## Product

Creative Agent is a personal, local-first Codex plugin for collecting and searching YouTube inspiration. It combines five skills with a bundled MCP server so an agent can import public YouTube videos, enrich their thumbnails for retrieval, search the resulting library conversationally, and help develop titles and thumbnail directions.

The first version is for one user and focuses only on YouTube videos. Simplicity is the primary design constraint.

## Core workflow

1. Invoke `creative-inspo` with a creative brief, reference image, reference video, title idea, thumbnail direction, or any combination.
2. The skill searches the existing local library through the bundled MCP server and returns a concise visual shortlist.
3. If local references are weak, the skill explains the gap and offers a targeted public YouTube search. Selected videos, channels, or playlists can be prepared through the native YouTube integration.
4. `import-youtube-inspo` uses staged local thumbnails and a vision-capable model to create factual thumbnail descriptions, then submits the completed batch for embedding and one atomic upsert.
5. The user curates the shortlist before generation begins.
6. `generate-inspo` develops materially different paired title-and-thumbnail directions, then pauses for the user to select or combine a direction.
7. The skill generates and iterates on assets non-destructively after direction selection.
8. `create-inspo-page` creates, previews, or publishes an independent React/Vite inspiration wall only when requested.
9. Run `pnpm assets:dev` to casually browse the complete live corpus in the local Assets Explorer.

## V1 scope

### Included

- A self-contained Codex plugin with `.codex-plugin/plugin.json` and a bundled stdio MCP server.
- A `creative-agent` TypeScript CLI for repository development.
- A searchable local YouTube video library.
- Imports from video URLs, channel URLs, and playlist URLs.
- Global deduplication by YouTube video ID.
- Repeat imports update existing records.
- Atomic batch persistence after all enrichment succeeds.
- Title, thumbnail-description, keyword, and filtered search primitives.
- Listing, showing, deleting, and reindexing videos.
- Interactive no-echo setup and safe status for OpenAI and YouTube API keys.
- JSON-first command input and output with optional human-readable tables.
- Plugin-local `creative-inspo`, `import-youtube-inspo`, `find-youtube-inspo`, `generate-inspo`, and `create-inspo-page` skills under `skills/`.
- A canonical, self-contained React/Vite inspiration-page template.
- Independent local boards with optional Sites publishing.
- A single-user, read-only Assets Explorer for the live local YouTube corpus.

### Deferred

- Generic local assets.
- Hosted APIs and browser authentication.
- Cloudflare D1, R2, and Vectorize implementations.
- Recurring statistics refresh.
- Persistent search-session selections.
- Named board templates.
- OAuth and private YouTube channel or Analytics access.

## YouTube video data

Each stored video contains:

- YouTube video ID as the stable primary key.
- Title.
- Channel ID and channel title.
- Published timestamp.
- Duration.
- All thumbnail URLs returned by YouTube.
- The locally retained best available thumbnail.
- Current public statistics, including view count and comment count when available.
- A factual thumbnail description generated with `gpt-5.6-luna`.
- A title embedding.
- A thumbnail-description embedding.
- Embedding model and dimensions so records can be reindexed safely.
- Created and updated timestamps.

Each distinct YouTube channel has one normalized record keyed by channel ID containing its current
title, every source avatar URL and dimension returned by YouTube, the locally retained
highest-resolution avatar, and created and updated timestamps. Legacy video-only batches create a
channel identity with nullable avatar data; a later import enriches it without duplicating the
channel.

Descriptions should capture visible text, subjects, composition, colors, setting, action, and visual style without inventing subjective themes or broad tags.

Transcripts, descriptions, YouTube tags, comments, private analytics, like counts, and historical statistics are outside v1.

## Search behavior

Search is hybrid and agent-directed. The runtime exposes primitives rather than a hard-coded creative workflow. The skill decides which signals matter for each prompt and may combine:

- Semantic title similarity.
- Semantic thumbnail-description similarity.
- Keyword title matching.
- Channel, publish-date, duration, view-count, and asset-type filters.
- Selective visual inspection and reranking of promising thumbnails.

Search should favor relevance while retaining useful diversity across channels, visual approaches, title formulas, and popularity levels. Results should include local thumbnail paths, metadata, scores, and matched signal information so the agent can decide what to inspect and recommend.

Reference images are described with a vision-capable model and searched through their textual descriptions in v1. OpenAI's embedding endpoint is text-only, so direct raw-image vector search is deferred.

## Local storage

All user state is created automatically beneath `~/.creative-inspo-agent/`:

```text
~/.creative-inspo-agent/
  auth.json
  config.json
  creative-agent.sqlite
  assets/
    thumbnails/
    channel-avatars/
  staging/
  boards/
```

- `auth.json` stores the OpenAI and YouTube API keys with file mode `0600` and must never be printed or logged.
- SQLite stores structured video metadata and local vectors.
- A local SQLite vector extension provides similarity search.
- Only the best thumbnail is downloaded; all source thumbnail URLs remain in SQLite.
- Only the best channel avatar is downloaded; all source avatar URLs remain in SQLite.
- Videos under 180 seconds are treated as Shorts and excluded before thumbnail download, description, embedding, or persistence. Videos exactly 180 seconds long remain eligible.
- Staging keeps incomplete imports invisible. A failed batch leaves no visible database records.

The future hosted architecture will keep the same high-level capability contracts while implementing metadata in D1, blobs in R2, and vectors in Vectorize.

## Assets Explorer

The v1 explorer is a desktop-first React/Vite application under `apps/assets-explorer/` with a
functional two-column mobile layout. It presents one raw YouTube video per dense grid card, opens
cards on YouTube in a new tab, and has no authentication or mutation actions.

The top area contains avatar-backed creator controls that wrap into multiple rows and allow exactly
one creator filter at a time. The available orders are ephemeral random (the default), newest,
oldest, and most viewed. Results load through cursor-based infinite scrolling. Missing or invalid
local media is not rendered. Card metadata includes title, creator, published date, view count, and
duration. The top controls hide while scrolling down and return while scrolling up.

The browser client talks to a loopback-only Effect v4 HTTP server. Typed `HttpApi` endpoints expose
creator and asset JSON, while raw guarded routes stream thumbnails and avatars without returning
filesystem paths. Portable `AssetCatalog` and `AssetMedia` service contracts separate the HTTP API
from the local read-only SQLite/filesystem Layers. A hosted deployment can replace those Layers with
remote metadata and blob implementations without changing the client contract.

## Runtime design

The plugin bundles a Node 24 stdio MCP server named `creative-inspo-agent`. The repository also retains the `creative-agent` CLI for development and lower-level validation. Both are built around the same Effect v4 services.

Use Effect services and Layers to separate capability contracts from local and future hosted implementations. Use Effect for CLI parsing, configuration, filesystem access, SQL, HTTP, child processes, resource scopes, typed errors, and test Layers. Avoid an ORM; use Effect SQL and explicit migrations.

The runtime provides small, composable capabilities. The Codex skills own orchestration, progress narration, recovery, and creative judgment.

Initial capability groups:

- `auth`: interactive setup, removal, and safe status for the OpenAI and YouTube API keys.
- `config` or `status`: initialize and inspect local state safely.
- `embed`: create OpenAI text embeddings for prepared inputs.
- `videos`: atomically upsert a prepared JSON batch, search with flexible signals and filters, list, show, delete, and reindex.
- `channels`: atomically upsert channel avatar metadata, list normalized channels, and show one channel.

The plugin-facing MCP surface is:

- `get_library_status`
- `search_library`
- `list_library_videos`
- `get_library_videos`
- `search_youtube`
- `prepare_youtube_import`
- `commit_youtube_import`

`prepare_youtube_import` accepts video, channel, and playlist sources, expands them through the native YouTube Data API integration, excludes Shorts, and stages eligible metadata and thumbnails. `commit_youtube_import` accepts the complete set of factual thumbnail descriptions, embeds the title and thumbnail text, and performs one atomic upsert.

Canonical agent I/O is JSON. Batch ingestion accepts JSON through stdin. Human-readable tables are optional presentation modes, not the data contract.

Default models:

- Thumbnail description: `gpt-5.6-luna`.
- Text embeddings: `text-embedding-3-large`, shortened to 1,536 dimensions.

Model IDs remain configurable. Embedding dimensions are fixed at 1,536 in v1 because the local SQLite vector schema has fixed-width columns.

## Skill design

Skills should remain concise and high-freedom. They describe available capabilities, hard boundaries, recovery behavior, and success criteria without scripting every conversational decision.

### `import-youtube-inspo`

- Accept video, channel, and playlist URLs from the conversation.
- Use the plugin's native YouTube MCP tools for public data; do not require `oytc` or a globally linked CLI.
- Help the user run the packaged interactive setup script when an OpenAI or YouTube API key is missing. Never accept secrets through chat or tool inputs.
- Use available sub-agents with GPT-5.6 Luna to describe thumbnails, with a sequential fallback when parallel agents are unavailable.
- Keep the user informed about meaningful phases without exposing secrets or dumping noisy logs.
- Commit only after every video has been fetched, downloaded, described, and embedded.
- Finish with a concise import report.

### `creative-inspo`

- Start from the user's brief and use the local library before suggesting an import.
- Move through explicit curation and direction-selection checkpoints.
- Route into the four focused skills while keeping task state, prior rounds, and user feedback intact.
- Treat board creation and publishing as optional exits.

### `find-youtube-inspo`

- Interpret whether the user is exploring titles, thumbnails, or both.
- Use one or more CLI search primitives as useful for the brief.
- Work with text, video, and image references supplied in the conversation.
- Use metadata and stored descriptions broadly, then inspect a manageable visual shortlist when useful.
- Keep a working selection within the Codex task and provide concise recommendations with reasoning.
- Favor relevance while introducing enough diversity to support inspiration.

### `generate-inspo`

- Start from a meaningful working selection, invoking `find-youtube-inspo` first when discovery is incomplete.
- Distill roughly three closest title and thumbnail references into transferable creative traits.
- Develop distinct title-and-thumbnail directions and pause for selection before using image generation.
- Iterate non-destructively from user feedback while preserving prior rounds.
- Append generated concepts to an active inspiration-page project only when the user wants that board updated, then validate it.

### `create-inspo-page`

- Turn the current task's working selection into an independent React/Vite project.
- Start from the canonical template without introducing a shared renderer or board manifest.
- Copy selected thumbnails and avatars into the board and keep video metadata and links together.
- Iterate directly on the copied project and validate it before presentation.
- Preview locally or create a fresh Sites binding and publish when requested.

## Inspiration boards

Board creation is deliberately loose:

- Each board is an independent TypeScript React Vite project under `~/.creative-inspo-agent/boards/<name>/`.
- Boards do not share a renderer, package, schema, or runtime dependency.
- There is no `board.json` requirement.
- The plugin-local `create-inspo-page` skill starts from plugin-relative guidelines and a strong example template, then lets the agent create, edit, preview, and optionally publish the actual Vite project.
- The default visual direction is a polished, responsive wall of thumbnails with titles, channel information, and restrained statistics—minimal chrome, no walls of text, unnecessary subheadings, or all-caps decoration.
- Clicking a video opens YouTube in a new tab.
- Browser automation may be used for preview and visual validation; browser login is deferred.

## Tooling and quality

- Node.js 24.
- pnpm.
- TypeScript.
- Effect v4 with exact matching versions pinned because current v4 APIs are beta.
- Biome for formatting and linting.
- Vitest for tests.
- Effect semantic diagnostics included in the check command.
- Avoid explicit return types unless necessary.
- Do not use `as any`; keep real type safety and prefer inference.

Required validation commands should cover formatting, type and Effect semantic checks, linting, unit tests, SQLite integration tests, CLI JSON contracts, and skill validation. Live OpenAI and YouTube smoke tests are opt-in and run only when credentials are available.

## V1 completion criteria

V1 is complete when:

1. Codex can load the packaged plugin and start its bundled MCP server without repository `node_modules`.
2. The runtime automatically creates safe local state beneath `~/.creative-inspo-agent/`.
3. OpenAI and YouTube API-key setup and status behave safely without revealing either key.
4. A prepared multi-video batch containing only videos of at least 180 seconds can be embedded and atomically imported into SQLite; shorter videos are rejected by the runtime backstop.
5. Repeat imports update records without duplication.
6. Videos can be searched through title semantics, thumbnail-description semantics, keywords, and supported filters.
7. Videos can be listed, inspected, deleted, and reindexed.
8. JSON output is stable and human-readable output is useful.
9. All five plugin-local skills validate and accurately orchestrate their intended workflows.
10. The canonical inspiration-page template validates and builds without a persisted Sites binding.
11. The plugin manifest, MCP contracts, clean-package runtime, format, check, lint, and test commands pass.
