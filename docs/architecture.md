# Architecture

Print Planner is a React single-page app and a standalone HTTP API in one pnpm monorepo. Both ship as one Docker image in which the API also serves the built web app.

## Scope

v1 covers accounts, import by MakerWorld URL, manual projects, 3MF attachments, an ordered print queue, a printed history, due-date hints, a PWA with share target, and German and English.

Not in v1, and not to be prepared for: scheduling or calendars, per-plate tracking, priorities, post-processing steps, filament inventory, printer configuration or multiple printers, actual print durations, collection sync, any connection to the printer or Bambu Cloud, offline mode, admin roles, object storage, thumbnail generation, billing.

## Repository layout

| Path                 | Purpose                                                            |
| -------------------- | ------------------------------------------------------------------ |
| `apps/web`           | React SPA (Vite, Tailwind CSS, TanStack Router and Query, i18next) |
| `apps/api`           | Hono server; serves the built web app in production                |
| `packages/contracts` | Zod schemas and shared API types                                   |
| `packages/core`      | Pure domain logic (queue ordering, due hints)                      |
| `packages/importers` | `ModelSource` interface, MakerWorld adapter, recorded fixtures     |
| `packages/threemf`   | Pure 3MF parser with sample files                                  |
| `packages/db`        | Drizzle schema and migrations                                      |
| `packages/storage`   | Storage interface and filesystem adapter                           |
| `e2e`                | Playwright tests                                                   |

### Dependency direction

- `contracts` depends on nothing internal.
- `core`, `importers`, `threemf` and `storage` depend on `contracts` only.
- `db` depends on `contracts`.
- `api` depends on all packages.
- `web` depends on `contracts` and, type-only, on the API's route types for the typed Hono client.

A package can import only what its `package.json` declares; pnpm's strict layout makes undeclared imports fail. Workspace packages export TypeScript source and run on Node's built-in type stripping, so source uses erasable syntax only and relative imports carry the `.ts` extension.

### API contract

Request and response shapes are Zod schemas in `contracts`. The API validates requests with them, and the web app calls the API through the typed Hono client (`hc<AppType>`). A contract change breaks the type check, not the runtime.

## Domain model

- **Project**: a model and its data, owned by one user. Title, locally stored cover image, notes; source `makerworld` (with external model id, chosen profile id and URL) or `manual`; ordered plates with estimated time and filament usage (display only); filaments (type, colour, grams); estimate origin `makerworld`, `threemf` or `manual`; optional due date; optional 3MF.
- **Print job**: one intended print of a project. Status `queued`, `in_progress` or `done`; manual queue position; completion timestamp.
- **Collection**: a named group of a user's projects, optional, for keeping ideas apart. Names are unique per user regardless of letter case. A project is in at most one collection; membership is a table of its own, so that a project in several collections stays possible without moving data. A project keeps its collection while it is queued or printed.

Views: **Ideas** are projects without jobs, those in a collection shown inside it and the rest loose; **Queue** is jobs that are queued or in progress, by position; **Printed** is done jobs, newest first. Queuing a quantity of n creates n jobs. A done job can go back to queued. Deleting a collection keeps its projects.

Rules:

- Every row belongs to a user and every query is scoped to the current user.
- Duplicate detection: same user, same source, same external model id.
- A 3MF with slice data replaces the project's plates, filaments and totals and is not kept, because Bambu Studio leaves the model out of a sliced file. A 3MF without slice data is kept as the file Bambu Studio opens. Jobs carry no plate state.
- A job's due hint is the estimated time of all jobs ahead of it plus its own.

## MakerWorld integration

There is no official API. The importer uses internal endpoints documented by the community and must be treated as unstable. Every assumption is verified against live responses before code depends on it.

- Assumed model detail endpoint: `GET https://api.bambulab.com/v1/design-service/design/{modelId}`, reportedly without login. The `makerworld.com/api/...` path sits behind Cloudflare and is avoided.
- The response is expected to contain print profiles (`instances`) with print time, filament weights and plate layout. The model id is the number in `/models/<id>-<slug>`.
- 3MF download needs a Bambu login and is out of scope.

Design rules:

- The importer sits behind the `ModelSource` interface. Nothing outside `packages/importers` knows MakerWorld's response shape.
- Real responses are recorded as fixtures and the mapping is built against them.
- Accept only MakerWorld model URLs, extract the numeric id, and call a fixed host. Never fetch a user-supplied URL.
- Timeouts, a small cache per model id, and a per-user rate limit.
- A scheduled, non-blocking workflow compares live responses with the fixtures and opens an issue on drift.
- If an import fails, the user lands on the manual form with the URL prefilled.

## Authentication

Better Auth with email and password and sessions in PostgreSQL. `REGISTRATION_ENABLED` turns sign-up off. Password reset by email when SMTP is configured, plus a CLI command. No admin role.

## Files

Files live on a mounted volume behind a storage interface with three operations: put, read and delete. Only a filesystem adapter exists.

- Stored as `uploads/<userId>/<fileId>`; original name, size and media type are in the database.
- Nothing is public. The API checks access before serving any file. Bambu Studio gets a short-lived signed URL for exactly one 3MF; the API signs it with `DOWNLOAD_LINK_SECRET` and checks the signature and expiry in place of a session.
- Deleting a project deletes its files. Upload size is limited by configuration.
- 3MF entries are read in memory with a cap on uncompressed size; the XML parser has external entities disabled.

## Internationalisation

i18next with German and English. Every user-facing string is a translation key in `apps/web/src/locales`. `pnpm check:i18n` fails when a key is missing in any language. The language is a user setting that defaults to the browser language.

## Deployment

- One image on GitHub Container Registry, tagged with the version and `latest` when a release is published.
- `compose.yaml` runs the app and PostgreSQL with one volume for uploads and one for the database.
- Migrations run on start.
- All configuration comes from environment variables documented in `.env.example`.

## Testing

A test exists because of an acceptance criterion or a bug that really happened. Before writing one, all three answers must be yes:

1. Would it still pass after the internals were rewritten with the same behaviour?
2. Can you name a realistic defect it would catch?
3. Is the behaviour not already covered at another level?

Do not write tests of library or framework behaviour, trivial code, things the type checker guarantees, snapshots, one-test-per-function habits, tests that mock the unit under test or assert on internal calls, or tests written for coverage. There is no coverage target. Prefer table-driven tests for parsers and mappings.

| Level      | Tool                           | Covers                                                                  |
| ---------- | ------------------------------ | ----------------------------------------------------------------------- |
| End to end | Playwright                     | Core user flows                                                         |
| API        | Vitest against real PostgreSQL | Each acceptance criterion at the HTTP boundary; isolation between users |
| Unit       | Vitest                         | Pure logic with real branching                                          |

- Mocks only at the system boundary: MakerWorld HTTP, clock, mail.
- Recorded MakerWorld responses and sample 3MF files are committed as fixtures. No test touches the network.
- Tests are in English, run in the English locale, and never locate or assert on translated text; use roles and test ids.
- An existing test changes only when the required behaviour changed, and the pull request says which criterion changed and why.

CI requires type check, Biome, unit and API tests, end-to-end tests, build, translation key parity and the pull request title format.

## Releases

Release Please keeps one version for the whole repository. Merging its release pull request tags the version, updates `CHANGELOG.md` and publishes the image. It runs with a dedicated token because pull requests opened with the default workflow token do not trigger the required checks.
