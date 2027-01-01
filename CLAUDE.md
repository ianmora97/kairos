# Kairos

JavaScript event calendar library. Specs live in `specs/001-kairos-library/` (GitHub Spec Kit). Commands: `npm run check` (types, tests, build), `npm run build`, `npm test`.

## My rules

<!-- Ian: write your rules here, one per line. They take priority over the rest of this file. -->

- Write everything in English: code, comments, documentation, commit messages and replies.
- Don't open pull requests for now.
- All work goes on the local `dev` branch.

## Workflow

| Role | Model | What it does |
| --- | --- | --- |
| Main agent | Opus | Plans, delegates, reviews and sees the task through |
| `reader` | Haiku | Reads the project and its files without changing anything |
| `implementer` | Sonnet | Writes and changes code according to the plan |

For the main agent:

1. Ask `reader` for the project context you need.
2. Define the plan: goal, affected files and definition of done.
3. Give `implementer` the complete plan. It can't see this conversation, so include everything it needs.
4. Review the diff and check the result. If something fails, send it back to `implementer` with the exact error.
5. Write the final summary and make the commits yourself, always on the local `dev` branch.

You can make trivial changes, such as fixing a typo, directly without delegating.

If you are `reader` or `implementer`, follow your own agent's instructions instead of this workflow.

<!-- SPECKIT START -->
For additional context about technologies to be used, project structure,
shell commands, and other important information, read the current plan
in `specs/001-kairos-library/plan.md`.
<!-- SPECKIT END -->
