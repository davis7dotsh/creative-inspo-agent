---
name: import-youtube-inspo
description: Import public YouTube videos into the local Creative Agent library from video, channel, or playlist URLs and enrich their thumbnails for later search. Use when the user wants to save YouTube inspiration, fill a library gap found during research, or bulk-add public references using a YouTube Data API key.
---

# Import YouTube inspiration

Use the Creative Agent MCP tools for public YouTube reads, staging, embeddings, and persistence. Keep orchestration, visual description, recovery, and progress narration in the task.

## Sign in safely

1. Call `get_library_status` and inspect only its non-secret OpenAI and YouTube configuration flags.
2. When either key is missing, resolve the plugin root by walking two directories up from this skill directory. Run `node <plugin-root>/mcp/setup.mjs` in a real interactive terminal.
3. Let the user type keys directly into the script's no-echo prompts. Never ask for a key in chat, put one in a tool input or shell argument, relay it through a terminal-write tool, or print the credential files.
4. Call `get_library_status` again. Stop with the concrete setup error if either required key is still unavailable. Public imports use a YouTube Data API key; do not configure OAuth.

## Workflow

1. Collect the supplied video, channel, and playlist URLs or bare video IDs. Ask only for a per-source cap when the user wants one.
2. Call `prepare_youtube_import` once with `{ sources, maxVideosPerSource? }`. The tool resolves and expands every source through the native YouTube integration, deduplicates by video ID, excludes every video shorter than 180 seconds, and stages eligible metadata and thumbnails. Do not replace this with `oytc`, `creative-agent`, or repository CLI commands.
3. Report the resolved, excluded-Short, and eligible counts. If no eligible items remain, finish without calling `commit_youtube_import`.
4. Factually describe every staged local thumbnail with a vision-capable model. When sub-agents are available, delegate manageable batches containing only video IDs and local image paths. Require descriptions of visible text, subjects, composition, colors, setting, action, and visual style without inferred themes. Verify every result maps to the correct staged item.
5. Confirm that every prepared video has one non-empty description and a duration of at least 180 seconds. Call `commit_youtube_import` exactly once with `{ batchId, videos: [{ id, thumbnailDescription }] }` containing the complete prepared batch. The tool embeds both searchable fields and performs one atomic upsert.
6. Report inserted or updated videos concisely. On failure, name the failing phase and concrete error; do not imply a partial import or retry with a reduced batch.

## Boundaries

- Import public data only. Treat channels and playlists as one-time snapshots.
- Exclude videos under 180 seconds before description, embedding, or persistence. Exactly 180 seconds is eligible.
- Keep preparation separate from the single atomic commit. If any item fails enrichment or validation, persist nothing.
- Never invent descriptions for thumbnails that were not visually inspected.
- Give short progress updates at resolving, preparing, describing, and committing boundaries rather than noisy per-item narration.
