# Eventora

Eventora is an event ticket booking system for a test-driven development (TDD) assessment.

## Run locally

Use Node.js 24 or newer and Docker Compose. Copy `.env.example` to `.env` and replace the example passwords. Keep the database names, ports, and credentials in each connection URL in sync with the corresponding `POSTGRES_*` or `TEST_POSTGRES_*` settings. Percent-encode any special characters in URL credentials.

```sh
npm ci
docker compose up --wait db
npm run db:migrate
npm run build
npm start
```

The server defaults to port 3000. Set the `PORT` environment variable to use a different port.

The development PostgreSQL service uses port 5432 and a persistent volume. Prisma reads `DATABASE_URL` and shares one client per process through [`getPrisma()`](src/db.ts). The development install and backend build generate the client from [`prisma/schema.prisma`](prisma/schema.prisma). Run `npm run db:generate` to regenerate it separately.

Set `JWT_SECRET` in `.env` to a randomly generated signing key of at least 32 bytes before using `POST /api/auth/login`. Login tokens expire after one hour.

## Seed sample data

After applying migrations to your development database, fill in `SEED_USER_EMAIL`, `SEED_USER_PASSWORD`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` in your local `.env`.

```sh
npm run db:seed
```

The seed creates three upcoming events and a `USER` and `ADMIN` account. It requires distinct emails and stores salted password hashes. Rerunning it refreshes the two seed accounts' credentials and moves expired sample events forward while preserving future dates and existing seat counts.

## Frontend

The React app lives in the [`frontend`](frontend/) npm workspace. Run these commands from the repository root after `npm ci`.

```sh
npm run dev --workspace frontend
npm run lint --workspace frontend
npm run typecheck --workspace frontend
npm test --workspace frontend
npm run build --workspace frontend
```

`frontend/src/app` holds the router and query providers, `frontend/src/styles` holds Tailwind CSS, and `frontend/src/test` holds the React Testing Library setup and smoke test. `frontend/src/pages` is reserved for future pages.

## Run checks

```sh
npm test
npm run typecheck
npm run lint
npm run format:check
```

Use `npm run test:watch` during development and `npm run format` to apply formatting.

[`src/app.ts`](src/app.ts) exports the Express app for Supertest. [`src/server.ts`](src/server.ts) starts the HTTP listener when you run `npm start`.

## Run integration tests

Run these commands from the project root after `npm ci` with `.env` configured.

```sh
docker compose up --wait db-test
npm run db:migrate:test
npm run test:integration
docker compose stop db-test
```

The integration suite uses `TEST_DATABASE_URL` and the dedicated PostgreSQL service on port 5433. Stopping that service clears its temporary data. The regular `npm test` command runs without PostgreSQL.

## Development workflow

Features are developed one at a time using Red–Green–Refactor. Each feature requires approval before work begins. See [AGENTS.md](AGENTS.md) for the workflow.
