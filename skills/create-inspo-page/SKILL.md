---
name: create-inspo-page
description: Create, iterate on, preview, and optionally publish standalone React and Vite inspiration boards from selected YouTube references and generated concepts. Use only when the user asks to save the working selection as a board, revise an existing board, view a local preview, or publish it through Sites.
---

# Create an inspiration page

Turn the selected references in the current task into an independent visual project. Use the plugin's canonical template as a strong starting point, then edit the copied project for the user's brief.

## Workflow

1. Confirm the approved working selection, board name, and creative direction already established in the task. Keep only videos with a verified duration of at least 180 seconds. Use `get_library_videos` with `{ ids }` to recover missing metadata or local assets.
2. Resolve the plugin root by walking two directories up from this skill directory. Read `<plugin-root>/INSPO_PAGE_SPEC.md` and `<plugin-root>/templates/inspo-page/README.md`. Treat `<plugin-root>/templates/inspo-page/` as a starting point, not a shared renderer or rigid schema.
3. Create a unique directory under `~/.creative-inspo-agent/boards/<name>/` and copy the template there without `node_modules`, `dist`, or `.openai/hosting.json`. Never overwrite an existing board or modify the plugin's canonical template while building a board.
4. Replace example content with the selected videos. Copy every used thumbnail and avatar into the new project's `public/` directory. Keep titles, channels, useful public statistics, and YouTube links together; each item must open its source video in a new tab.
5. Shape the React/Vite project around the user's intent. Favor an immersive, responsive wall with minimal chrome; avoid dashboards, excess explanation, unnecessary headings, and card-heavy layout.
6. Install dependencies only when absent, then run the copied project's documented validation command. Fix failures before presenting it. Run a development server and inspect the page visually when the user asks to preview or iterate.
7. Iterate directly on the copied project without discarding earlier generation rounds or modifying the task's working selection unless requested.
8. Publish only when requested. Use the available Sites building and hosting skills on the copied board, create a fresh Sites binding, validate the exact source, and return the production URL. Never reuse another board's binding.

## Boundaries

- Do not create a board unless the user asks for one.
- Do not introduce `board.json`, a shared renderer, or a runtime dependency between boards.
- Do not publish, replace an existing board, or change access settings without an explicit request.
- Keep every board self-contained so it can be edited, run, archived, and deployed independently.

Report the board path and video count concisely. Include the local URL when a preview is running and the production URL only after publishing succeeds.
