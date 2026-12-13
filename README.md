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

## API request limits

Routes that accept JSON bodies allow up to 16 KiB of uncompressed JSON. Oversized bodies return `413`, and invalid input returns `400`. Event listing and search accept only their documented query parameters. Search terms can contain up to 256 characters.

Login and registration share a limit of 30 requests per minute per client IP. Login also allows five failed credential checks per normalized email in a five-minute window. A blocked request returns `429` with `Retry-After` in seconds. Counters are kept in memory per server process.

When deploying behind a reverse proxy, set `TRUSTED_PROXY_IPS` to the proxy IP addresses or CIDR ranges, separated by commas. Leave it empty for direct connections.

## Seed sample data

After applying migrations to your development database, fill in `SEED_USER_EMAIL`, `SEED_USER_PASSWORD`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` in your local `.env`.

```sh
npm run db:seed
```

The seed creates three upcoming events and a `USER` and `ADMIN` account. It requires distinct emails and stores salted password hashes. Rerunning it refreshes the two seed accounts' credentials and moves expired sample events forward while preserving future dates and existing seat counts.

## List events

`GET /api/events` requires an `Authorization: Bearer <token>` header and returns `401` when authentication fails. It lists upcoming, non-deleted events in ascending `startsAt` order, with ascending `id` as the tie-breaker.

Each event contains `id`, `code`, `title`, `startsAt`, `availableSeats`, and `ticketPrice`. The start time is an ISO 8601 UTC string, and the price is a string with two decimal places.

Omit both `page` and `limit` to receive a JSON array. Supply either parameter to receive an object with `events` and `hasMore`.

| Parameter | Accepted values               | Default when paginating |
| --------- | ----------------------------- | ----------------------- |
| `page`    | Whole number starting at `1`  | `1`                     |
| `limit`   | Whole number from `1` to `50` | `20`                    |

For example, `GET /api/events?page=1&limit=1` can return the following response when another event follows the first.

```json
{
  "events": [
    {
      "id": "5fa2a4bb-1c55-4873-8819-4a0f2a23f8c5",
      "code": "SEED-JAZZ",
      "title": "Riverside Jazz Night",
      "startsAt": "2027-01-15T18:00:00.000Z",
      "availableSeats": 120,
      "ticketPrice": "24.00"
    }
  ],
  "hasMore": true
}
```

The server fetches up to `limit + 1` rows in one query to determine `hasMore`. A page past the final result returns `{"events": [], "hasMore": false}`. Invalid pagination values, including an offset outside the safe integer range, return `400` with `{"error": "Invalid event pagination."}`.

### Filter events

Use any combination of these query parameters on `GET /api/events` or `GET /api/events/search`. All supplied filters apply before pagination.

| Parameters             | Match                                                              |
| ---------------------- | ------------------------------------------------------------------ |
| `category`             | Exact category name                                                |
| `startDate`, `endDate` | Inclusive start-time bounds as ISO 8601 timestamps with a timezone |
| `minPrice`, `maxPrice` | Inclusive ticket-price bounds with up to two decimal places        |

Each range bound is optional. Invalid values and reversed ranges return `400`. Administrators can supply an optional `category` when creating an event.

### Search events

`GET /api/events/search?search=recital` uses the same bearer authentication, event fields, ordering, and optional pagination as `GET /api/events`. It returns upcoming, non-deleted events whose title or venue contains the search text, ignoring case.

Supply one non-blank `search` value. Missing, blank, or repeated values return `400`. A search with no matches returns an empty list, with `hasMore` set to `false` when pagination is enabled.

The search index uses PostgreSQL `pg_trgm`. The database needs this extension available when running migrations.

Administrators can supply an optional `venue` string when creating an event with `POST /api/events`.

### Update an event

Administrators can send `PUT /api/events/:id` with one or more of `code`, `title`, `venue`, `category`, `startsAt`, and `ticketPrice`. A successful update returns `200` with the public event fields. Existing booking totals and seat counts are preserved.

Invalid IDs and payloads return `400`, including requests with inventory or booking fields. Missing or deleted events return `404`. Duplicate event codes return `409`.

### Add seats

Administrators can send `POST /api/events/:id/add-seats` with a positive integer `quantity`, such as `{"quantity": 5}`. A successful request returns `200` with `id` and `availableSeats`. The operation increments available inventory atomically and preserves existing bookings.

Invalid IDs or quantities return `400`. Missing or deleted events return `404`. An addition that would raise availability above 2,147,483,647 returns `409`.

### Book tickets

Send `POST /api/events/:id/book` with a bearer token and a positive whole-number `quantity`, such as `{"quantity": 2}`. The server uses the event's stored ticket price and reserves seats in the same transaction that creates the booking.

A successful request returns `201` with `availableSeats` and a `booking` containing `id`, `eventId`, `userId`, `quantity`, `totalPrice`, and `createdAt`. The total is a decimal string with two fractional digits. `POST /api/bookings` accepts the same request with an additional `eventId` in the body.

Send an optional `Idempotency-Key` header to retry a booking safely. Use a fresh key for each new booking and reuse that key to retry the same event and quantity. Keys are case-sensitive and accept 1 to 255 printable ASCII characters without spaces. A successful retry returns the original `201` receipt and its seat availability snapshot. Changing the event or quantity with the same key returns `409`. The key is scoped to the authenticated user across both booking routes and is saved only when the booking commits.

Invalid IDs or request bodies return `400`. Missing or deleted events return `404`. Booking requires a scheduled start time in the future. Requests return `409` when the event has reached its start time, the event is unscheduled, there are too few seats, or the total exceeds the database price range.

### View your bookings

`GET /api/bookings/me` requires a bearer token and returns the signed-in user's bookings in descending `createdAt` order, with descending `id` as the tie-breaker. Users with no bookings receive `[]`. Booking history includes past and soft-deleted events.

The response is an array for the requested `page` and `limit`. The defaults are page `1` and `20` bookings. The maximum page size is `50`. Invalid pagination returns `400`.

Each record contains `id`, `quantity`, `totalPrice`, `createdAt`, and an `event` with `id`, `title`, and `startsAt`. The original booking total is a string with two decimal places. Legacy bookings can have `null` for `quantity`, and unscheduled events can have `null` for `startsAt`.

### Cancel a booking

The owner can send `POST /api/bookings/:id/cancel` with a bearer token before the event starts. The transaction changes a `CONFIRMED` booking to `CANCELLED` and restores its reserved seats. Success returns `200` with the updated `booking` and `availableSeats`. The booking includes `status` and retains its original quantity and total.

An invalid ID returns `400`. Missing bookings and bookings belonging to another user return `404`. An already-cancelled booking, a booking without a recorded quantity, an event without a future start time, or inventory that cannot accommodate the restored seats returns `409`.

### Delete an event

Administrators can send `DELETE /api/events/:id`. A successful request records a deletion timestamp and returns `204` with an empty body. An invalid UUID returns `400`. Missing or already-deleted events return `404`.

Deleted events disappear from listings and search. PostgreSQL rejects new bookings for a deleted event, including changes that move a booking to it. The event and its existing bookings are retained for history, with their seat counts and booking totals preserved.

## Frontend

The React app lives in the [`frontend`](frontend/) npm workspace. Run these commands from the repository root after `npm ci`.

```sh
npm run dev --workspace frontend
npm run lint --workspace frontend
npm run typecheck --workspace frontend
npm test --workspace frontend
npm run build --workspace frontend
```

The login and registration pages use the Express API. Vite development and preview forward `/api` requests to `127.0.0.1:3000`. In production, serve the frontend and `/api` on the same origin.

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

## Run end-to-end tests

Copy the E2E database settings from `.env.example` into `.env` and set a matching password in `E2E_POSTGRES_PASSWORD` and `E2E_DATABASE_URL`. Use a dedicated database with a name ending in `_e2e`. The Compose service uses port 5434 and temporary storage.

```sh
npx playwright install chromium
docker compose up --wait db-e2e
npm run test:e2e
npm run test:e2e:report
docker compose stop db-e2e
```

The test script applies migrations to the E2E database and builds both apps. Playwright starts the API on port 3100 and the frontend on port 4173, then stops them after the run. Tests use one worker and reset the seeded attendee, administrator, event, and booking before each test. The smoke test signs in through the browser against the real API.

Failed tests save screenshots and traces in `test-results/e2e/`. The HTML report lives in `playwright-report/`. To use an installed browser instead of bundled Chromium, set `PLAYWRIGHT_BROWSER_CHANNEL` to `chrome` or `msedge`.

## Development workflow

Features are developed one at a time using Red–Green–Refactor. Each feature requires approval before work begins. See [AGENTS.md](AGENTS.md) for the workflow.
