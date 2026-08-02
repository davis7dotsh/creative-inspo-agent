---
name: creative-inspo
description: Develop YouTube titles and thumbnails from a creative brief through collaborative research, curation, direction selection, generation, and iteration. Use when the user has a video idea and wants the complete Creative Agent workflow, is unsure which focused inspiration skill to invoke, or wants to move from local references to original paired title-and-thumbnail concepts.
---

# Develop YouTube creative inspiration

Lead with the user's video idea. Treat the local library as research material and the conversation as the working state. Keep the loop collaborative: find, curate together, generate, and iterate.

## Workflow

1. Understand the brief from the conversation: the video idea, audience, credible claims, constraints, and whether title, thumbnail, or both need work. Ask only for missing information that materially changes the search.
2. Use `get_library_status`, then invoke `find-youtube-inspo` to search the local library. If credentials are missing, follow the sign-in boundary below. Do not start with an import when local references may be sufficient.
3. If the results are weak or the library has a clear coverage gap, explain the gap and suggest a targeted public YouTube search. Use `search_youtube` after the user agrees, then invoke `import-youtube-inspo` only for references the user wants to keep.
4. Present a concise, visual shortlist. Explain briefly what each reference contributes, retain useful variation, and then pause for the user to add, remove, or approve references. Do not generate concepts before this curation checkpoint.
5. Invoke `generate-inspo` with the approved selection. Propose materially distinct paired title-and-thumbnail directions, then pause for the user to choose or combine a direction.
6. Generate assets only after direction selection. Inspect every output and iterate non-destructively, preserving previous rounds, prompts, reference choices, and feedback in the task.
7. Keep the work in the conversation by default. Invoke `create-inspo-page` only when the user asks to save, preview, edit, or publish a standalone board. Never publish without an explicit request.

## Sign-in boundary

- Check `get_library_status` before setup. Treat its authentication fields as status only; never request or expose key values through MCP tools, chat, command arguments, or logs.
- Resolve the plugin root by walking two directories up from this skill directory, then run `node <plugin-root>/mcp/setup.mjs` in a real interactive terminal. Let the user type OpenAI and YouTube API keys directly into the script's no-echo prompts. Do not relay key text through a terminal-write tool.
- Run `get_library_status` again after setup. Use the YouTube API key only for public YouTube data; this workflow does not require OAuth.

## Boundaries

- Exclude videos under 180 seconds; exactly 180 seconds is eligible.
- Preserve the user's factual claims and avoid near-copies of source thumbnails.
- Keep research and generation recoverable. Do not overwrite earlier assets or discard earlier rounds.
- Do not create a board merely to present a shortlist; use the inline review path in `find-youtube-inspo`.
