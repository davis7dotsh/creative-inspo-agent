---
name: find-youtube-inspo
description: Search, curate, and visually review the local Creative Agent YouTube library for title and thumbnail inspiration. Use for creative briefs, title iteration, thumbnail directions, reference images or videos, conversational exploration, selecting diverse examples, and showing a working selection as an inline thumbnail grid.
---

# Find YouTube inspiration

Use the Creative Agent MCP tools as research primitives. Let the brief determine whether title signals, thumbnail signals, metadata, or a combination matters.

Only use normal YouTube videos. Treat anything under 180 seconds as a Short and exclude it; exactly 180 seconds is eligible.

## Workflow

1. Understand the creative goal and constraints already present in the conversation. Do not force a questionnaire when the intent is clear.
2. Call `get_library_status`. Use `search_library` with keyword or semantic mode and the title or thumbnail signal as useful; apply `filters.minDurationSeconds: 180` on every search. Use `list_library_videos` to browse and `get_library_videos` with `{ ids }` to recover exact records for known references.
3. For a reference image, create a factual visual description with a vision-capable model and semantically search that description against the thumbnail signal. For a stored reference video, verify its duration before using its title, thumbnail, and description.
4. Combine and rerank candidates with agent judgment. Favor relevance while retaining useful variation in channels, visual approaches, title formulas, and popularity. Review metadata broadly, then visually inspect only a manageable set of promising local thumbnails.
5. If local results are weak, explain the specific coverage gap and suggest a targeted public search. After the user agrees, use `search_youtube` with `{ query, maxResults? }`. Invoke `import-youtube-inspo` only when the user wants selected public results saved to the library.
6. Return a concise, manageable visual shortlist with one useful reason per item. Let the brief and result quality determine its size. Read [references/inline-thumbnail-grid.md](references/inline-thumbnail-grid.md) completely and render the grid by default when the visualization capability is available; otherwise show the thumbnails inline with the same concise metadata.
7. Pause for the user to add, remove, or approve references. Maintain the working selection in the current task. Do not persist an inline grid or continue directly into generation.
8. Hand the approved selection to `generate-inspo` when the user wants original paired directions. Invoke `create-inspo-page` only when the user asks for a saved, editable, previewed, or published board.

## Sign-in boundary

If public search or semantic search reports missing credentials, follow the no-echo setup procedure in `creative-inspo` or `import-youtube-inspo`. Never accept a key through chat or an MCP tool input.
