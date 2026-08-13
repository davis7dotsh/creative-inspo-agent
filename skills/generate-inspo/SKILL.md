---
name: generate-inspo
description: Generate original paired YouTube title-and-thumbnail directions from a curated working selection, then create and iterate on selected thumbnail assets. Use after find-youtube-inspo when the user wants distinct creative directions, generated thumbnail mockups, focused back-and-forth iteration, or new concepts appended to an existing inspiration page.
---

# Generate inspiration

Turn an approved research selection into original creative directions and thumbnail assets. Treat references as ingredients to analyze and recombine, not images to copy.

## Workflow

1. Establish the video idea, audience, factual constraints, and approved working selection from the current task. If the references have not been curated with the user, invoke `find-youtube-inspo` and stop at its curation checkpoint first.
2. Use `get_library_videos` with `{ ids }` when exact stored metadata or local thumbnail paths are missing. Verify every reference is at least 180 seconds, then visually inspect the closest and most instructive thumbnails. Distinguish title references from thumbnail references.
3. Summarize only transferable traits: hook, composition, subject treatment, text strategy, contrast, color, emotion, and curiosity mechanism.
4. Propose several materially different paired directions. Give each a concise premise, title options, thumbnail treatment, relevant remixed traits, and the reason it differs from the others. Preserve the user's claims and constraints.
5. Pause for the user to choose, reject, or combine a direction. Do not generate images before this selection checkpoint.
6. After selection, use the available image-generation skill to create a small set of strong alternatives for that direction. Label source images as references rather than edit targets and include required thumbnail text verbatim.
7. Visually inspect every output for composition, text accuracy, reference leakage, and fit with its paired titles. Present viable assets with concise rationale and state concrete flaws.
8. Iterate through focused changes. Preserve the chosen direction and unaffected elements, change one major variable at a time, and create a new version rather than overwriting an older asset. Keep references, title options, prompts, asset paths, and feedback in the task.

## Inspiration page integration

- Keep generation inline by default. Invoke `create-inspo-page` only when the user asks to create, save, edit, preview, or publish a board.
- If a board already exists and the user wants it updated, copy generated assets into a clear folder under its `public/` directory with descriptive, versioned filenames. Append concepts without replacing references or earlier rounds.
- Validate a changed board with its documented command. Do not publish or redeploy unless the user explicitly asks.

## Boundaries

- Generate new concepts; do not make near-copies of source thumbnails or copy creator identity, logos, or signature treatments.
- Do not invent factual claims, results, people, products, or endorsements.
- Do not discard previous rounds or claim that an asset or board update succeeded without verifying it.
