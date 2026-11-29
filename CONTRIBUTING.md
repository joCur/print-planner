# Contributing

## Requirements

- Node.js 26 (see `.nvmrc`)
- pnpm 12 (the version is pinned in `package.json`; `npm install --global pnpm@12` or Corepack)
- Docker, for PostgreSQL

## Local setup

```sh
pnpm install
cp .env.example .env
docker run -d --name print-planner-db -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:18-alpine
```

Run the API and the web app in two terminals:

```sh
pnpm dev:api   # http://localhost:3000, reads .env
pnpm dev:web   # http://localhost:5173, proxies /api to the API
```

## Checks

| Command           | What it does                                                                         |
| ----------------- | ------------------------------------------------------------------------------------ |
| `pnpm typecheck`  | TypeScript in every package                                                          |
| `pnpm lint`       | Biome lint and format check (`pnpm format` fixes)                                    |
| `pnpm test`       | Unit and API tests; needs `DATABASE_URL` pointing to PostgreSQL                      |
| `pnpm test:e2e`   | Playwright tests against the built app; run `pnpm build` first, needs `DATABASE_URL` |
| `pnpm build`      | Production build of the web app                                                      |
| `pnpm check:i18n` | Every translation key exists in every language                                       |

Install the Playwright browser once with `pnpm --filter @print-planner/e2e exec playwright install chromium`.

API and end-to-end tests run against a real PostgreSQL. Use a database you do not mind losing.

## Database migrations

The schema lives in `packages/db/src/schema.ts`. After changing it, run `pnpm db:generate` and commit the generated migration. Migrations run when the API starts.

## Workflow

- Every change starts from a GitHub issue with acceptance criteria in Given/When/Then form.
- One branch and one pull request per issue. The description contains `Closes #<n>` and says which test covers which acceptance criterion.
- Pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/); the title becomes the squash commit.
- Tests exist because of an acceptance criterion or a real bug. See the testing rules in [docs/architecture.md](docs/architecture.md#testing).
- Everything in the repository is written in English.

Releases are created by Release Please from the commit history.
