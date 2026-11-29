# CLAUDE.md

Read `docs/architecture.md` before changing structure. Work from a GitHub issue; if its acceptance criteria are missing or unclear, ask before coding.

## Commands

Run all of these before calling work done:

- Type check: `pnpm typecheck`
- Lint and format: `pnpm lint` (fix with `pnpm format`)
- Unit and API tests: `pnpm test` (needs `DATABASE_URL` to a real PostgreSQL)
- End-to-end tests: `pnpm build && pnpm test:e2e` (needs `DATABASE_URL`)
- Build: `pnpm build`
- Translation keys: `pnpm check:i18n`

## Rules

- Everything in the repository is English: code, comments, commits, pull requests, issues, docs, test names and test data.
- No issue, pull request or story numbers in code, comments or test names.
- Comments explain why, never what. No comments narrating a change, no commented-out code.
- No names like `new`, `v2`, `enhanced`, `improved`. No emojis.
- Change only what the issue requires. No drive-by refactoring, no unrequested files.
- No new dependency without asking first. Never import a workspace package that is not declared in `package.json`, and never reverse the dependency direction in `docs/architecture.md`.
- No dead code, no compatibility layers. Remove what is replaced.
- Do not build non-goals listed in `docs/architecture.md`, and do not add abstractions for them.
- No `any`. No disabled lint or type rule without a written reason next to it.
- No swallowed errors, no silent fallback values.
- No hard-coded user-facing strings; use translation keys in `apps/web/src/locales`.
- Tests follow the testing section of `docs/architecture.md`. Never edit, skip or delete a test to make a change pass.
- If something the architecture marks as Verify turns out differently, stop and report it.
