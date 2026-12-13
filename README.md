# Eventora

Eventora is an event ticket booking system built for a test-driven development assessment. The API lets attendees discover events, reserve and cancel tickets, and retrieve their booking history. Administrators can create, edit, and soft-delete events and add seats. The browser app currently supports registration, sign-in, and an authenticated Events landing page.

## Local setup

Install Node.js 24 or newer with npm, Docker, and Docker Compose. Run the commands below from the repository root.

1. Copy [`.env.example`](.env.example) to `.env` and replace the sample database passwords. Keep each password and its connection URL in sync. Percent-encode special characters in URL credentials. Generate a signing key, then copy the output into `JWT_SECRET` in `.env`.

   ```sh
   node -p "require('node:crypto').randomBytes(32).toString('base64url')"
   ```

2. Install the backend and frontend dependencies, start PostgreSQL, and apply the migrations. The development install and backend build generate the Prisma client. Run `npm run db:generate` to regenerate it separately.

   ```sh
   npm ci
   docker compose up --wait db
   npm run db:migrate
   npm run build
   npm start
   ```

3. In a second terminal, start Vite and open [the local sign-in page](http://localhost:5173/login).

   ```sh
   npm run dev --workspace frontend
   ```

The API defaults to port `3000`. Check liveness at [`/api/health`](http://localhost:3000/api/health). Vite proxies `/api` to `127.0.0.1:3000`, so keep the default API port for this setup. For production, build the frontend with `npm run build --workspace frontend`, serve `frontend/dist` with an SPA fallback, and route `/api` to Express on the same origin.

### Seed sample data

After migrating the development database, fill in the four `SEED_*` account variables and run `npm run db:seed`. The seed upserts three sample events, a `USER`, and an `ADMIN`. Reruns refresh the accounts' salted scrypt credentials and move past or unscheduled sample dates forward while preserving future dates and seat counts. Use distinct account emails.

### Environment variables

| Variable                                                                                 | Purpose                                                                                                                |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                                           | Prisma connection URL for the development API, migrations, and seed.                                                   |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`                     | Compose settings for `db`. The host port defaults to `5432`.                                                           |
| `TEST_DATABASE_URL`                                                                      | Separate database for Vitest integration tests and `db:migrate:test`.                                                  |
| `TEST_POSTGRES_USER`, `TEST_POSTGRES_PASSWORD`, `TEST_POSTGRES_DB`, `TEST_POSTGRES_PORT` | Compose settings for `db-test`. The host port defaults to `5433`.                                                      |
| `E2E_DATABASE_URL`                                                                       | Separate database for Playwright and `db:migrate:e2e`. The database name must end in `_e2e`.                           |
| `E2E_POSTGRES_USER`, `E2E_POSTGRES_PASSWORD`, `E2E_POSTGRES_DB`, `E2E_POSTGRES_PORT`     | Compose settings for `db-e2e`. The host port defaults to `5434`.                                                       |
| `JWT_SECRET`                                                                             | At least 32 random bytes for signing and verifying access tokens. Playwright generates its own test key.               |
| `PORT`, `EVENTORA_HOST`                                                                  | Optional Express listener settings. The port defaults to `3000`. Set the host to `127.0.0.1` to bind only to loopback. |
| `TRUSTED_PROXY_IPS`                                                                      | Optional comma-separated proxy IPs or CIDR ranges. Leave empty for direct connections.                                 |
| `NODE_ENV`                                                                               | The API sends HSTS when this is `production`.                                                                          |
| `SEED_USER_EMAIL`, `SEED_USER_PASSWORD`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`       | Credentials required by the optional development seed.                                                                 |
| `PLAYWRIGHT_BROWSER_CHANNEL`                                                             | Optional installed browser channel, such as `chrome` or `msedge`. The default is bundled Chromium.                     |

[Compose](compose.yml) uses PostgreSQL 17 and binds the database ports to loopback. Development data persists in a named volume. The test services use temporary storage that clears when the containers stop. For separately provisioned databases, make the `pg_trgm` extension available to the migration user.

## Architecture

- [`frontend/`](frontend/) is a React, TypeScript, Vite, and Tailwind workspace. React Router handles navigation. `AppProviders` creates one TanStack Query client and an in-memory authentication provider. Authentication forms share a same-origin JSON request client.
- [`src/app.ts`](src/app.ts) configures Express, routers, security headers, and centralized error handling. [`src/server.ts`](src/server.ts) owns the HTTP listener so Supertest can exercise the app directly.
- [`src/auth/`](src/auth/), [`src/events/`](src/events/), and [`src/bookings/`](src/bookings/) contain route middleware, Zod validation, controllers, and services. Controllers shape HTTP responses. Services query PostgreSQL through the shared, lazily initialized Prisma client in [`src/db.ts`](src/db.ts).

## Database design

[Prisma schema](prisma/schema.prisma) and [SQL migrations](prisma/migrations/) define the following records.

| Model                | Stored data and relationships                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `User`               | Unique email, password hash, and `USER` or `ADMIN` role. One user can own many bookings.                                                                                             |
| `Event`              | Unique code, title, venue, category, start time, available seats, ticket price, and optional `deletedAt`. One event can have many bookings.                                          |
| `Booking`            | User and event foreign keys, reserved quantity, `CONFIRMED` or `CANCELLED` status, original total, and creation time. The foreign keys restrict deleting referenced users or events. |
| `BookingIdempotency` | Composite primary key on `(userId, key)`, a unique reference to the original booking, and its availability snapshot.                                                                 |

User, event, and booking IDs are PostgreSQL-generated UUIDs. Timestamps use `TIMESTAMPTZ(3)` and serialize as ISO 8601 UTC strings. Ticket prices and stored booking totals use `DECIMAL(12, 2)` and serialize as strings with two decimal places. Changing an event's price leaves previously stored totals intact.

Database checks enforce non-negative seat inventory and positive recorded booking quantities. Legacy bookings can have a null quantity. Some event display fields and start times are nullable in the schema, while the create API requires a title and start time. A trigger blocks inserting a booking for a deleted event or moving a booking to one.

## API endpoints

Authenticated requests use `Authorization: Bearer <token>`. Access tokens are HS256 JWTs with a one-hour lifetime. Verification checks the signature and expiry locally. Admin routes also read the account's current role from PostgreSQL.

| Method and path                  | Access        | Successful response                                                   |
| -------------------------------- | ------------- | --------------------------------------------------------------------- |
| `GET /api/health`                | Public        | `200`, plain text `OK`. Checks HTTP liveness.                         |
| `POST /api/auth/register`        | Public        | `201`, user `id`, `email`, and `role`.                                |
| `POST /api/auth/login`           | Public        | `200`, `{ token, user: { id, email, role } }`.                        |
| `GET /api/events`                | Bearer        | `200`, upcoming events as an array or a paged result.                 |
| `GET /api/events/search`         | Bearer        | `200`, matching upcoming events in the same format.                   |
| `POST /api/events`               | Admin         | `201`, created event.                                                 |
| `PUT /api/events/:id`            | Admin         | `200`, updated event.                                                 |
| `POST /api/events/:id/add-seats` | Admin         | `200`, `{ id, availableSeats }`.                                      |
| `DELETE /api/events/:id`         | Admin         | `204`, empty body after soft deletion.                                |
| `POST /api/events/:id/book`      | Bearer        | `201`, `{ booking, availableSeats }`.                                 |
| `POST /api/bookings`             | Bearer        | `201`, same receipt when the body supplies `eventId`.                 |
| `GET /api/bookings/me`           | Bearer        | `200`, page of the signed-in user's bookings.                         |
| `POST /api/bookings/:id/cancel`  | Booking owner | `200`, `{ booking, availableSeats }` with booking status `CANCELLED`. |

### Authentication and errors

Registration and login accept JSON with `email` and `password`. Emails are trimmed and lowercased. Public registration assigns `USER` and rejects an explicit `ADMIN` role. Registration passwords must contain at least 12 characters, fit within bcrypt's 72-byte UTF-8 limit, and contain a non-whitespace character. Registered passwords use bcrypt. Login returns the same `401` message for an unknown account or incorrect password.

Errors use `{ "error": "message" }`. The API returns `400` for invalid requests, `401` for failed authentication, `403` for insufficient permissions, `404` for unavailable resources, and `409` for conflicts such as duplicate emails, duplicate event codes, or insufficient seats. Unexpected errors return `500` with a short message. Response DTOs exclude stack traces, password hashes, and unrelated records.

JSON endpoints accept up to 16 KiB of uncompressed input. Oversized bodies return `413`. Login and registration share a limit of 30 requests per minute per client IP. Login also allows five failed credential checks per normalized email in five minutes. Throttled requests return `429` with `Retry-After` in seconds.

### Event discovery and administration

Both discovery endpoints exclude past, unscheduled, and deleted events, and sort by `startsAt` and then `id`, ascending. An event response includes `id`, `code`, `title`, `startsAt`, `availableSeats`, and `ticketPrice`.

| Query parameter        | Behavior                                                                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `search`               | Required on `/api/events/search`. A single non-blank value up to 256 characters matches a case-insensitive substring of title or venue. |
| `category`             | Exact category match.                                                                                                                   |
| `startDate`, `endDate` | Optional inclusive time bounds in ISO 8601 with a timezone.                                                                             |
| `minPrice`, `maxPrice` | Optional inclusive decimal bounds with up to two fractional digits.                                                                     |
| `page`, `limit`        | Optional offset pagination. Page numbers start at `1`. Page size ranges from `1` to `50`.                                               |

Filters combine in one request, for example `GET /api/events/search?search=hall&category=Music&maxPrice=50.00&page=1&limit=20`. Invalid values, reversed ranges, unsafe pagination offsets, and unknown discovery parameters return `400`. Omit both pagination parameters for an array. Supply either to get `{ events, hasMore }` with defaults of page `1` and limit `20`. A valid page beyond the final result returns an empty `events` array and `hasMore: false`.

`GET /api/events?page=1&limit=1` can return the following when another event follows the first.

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

Creating an event requires `code`, `title`, `startsAt`, `availableSeats`, and `ticketPrice`. The price is a non-negative decimal string and availability is a non-negative integer. `venue` and `category` are optional write fields and can be used to filter or search. The response omits them.

An edit accepts one or more of `code`, `title`, `startsAt`, `ticketPrice`, `venue`, and `category`. Use the add-seats route with a positive integer `quantity` to increase inventory. The maximum availability is 2,147,483,647. Soft deletion sets `deletedAt` and removes the event from discovery and new bookings. Existing bookings and the associated event row remain available in history.

### Booking and cancellation

Book with `{ "quantity": 2 }` on `/api/events/:id/book`, or include `eventId` on `/api/bookings`. Quantity must be a positive whole number. The server uses the stored event price. A receipt includes `id`, `eventId`, `userId`, `quantity`, `totalPrice`, and `createdAt` inside `booking`, plus the updated `availableSeats`. A deleted or missing event returns `404`. A sold-out, started, or unscheduled event returns `409`, as does a total beyond the stored monetary range.

Supply an optional `Idempotency-Key` to retry either booking endpoint. A key is scoped to the user across both routes, is case-sensitive, and accepts 1–255 printable ASCII characters without spaces. The same event and quantity replay the original `201` receipt and its original seat snapshot. Reusing the key for a different event or quantity returns `409`.

History always returns an array. It uses `page` and `limit`, defaults to the first 20 entries, and caps the page size at 50. Records are sorted by `createdAt` and then `id`, descending. Each includes `id`, `quantity`, `totalPrice`, `createdAt`, and an `event` with `id`, `title`, and `startsAt`. History includes past and soft-deleted events and keeps cancelled bookings.

The owner can cancel a confirmed booking before its event starts, including for a soft-deleted event with a future start. Cancellation restores exactly the reserved quantity and leaves the original total intact. Other users receive `404`. Already-cancelled and legacy bookings with no recorded quantity return `409`, as do events with an elapsed or missing start time and seat restores that would overflow.

## Concurrency handling

- **Booking.** A PostgreSQL `READ COMMITTED` transaction conditionally decrements the event row when it is active, starts after the timestamp captured before the update, and has enough seats. PostgreSQL rechecks the update predicates after a competing writer commits. The same statement returns the availability and ticket price. The booking insert and any idempotency record commit with the decrement. A failed insert rolls the inventory back.
- **Idempotency.** A transaction-scoped PostgreSQL advisory lock serializes requests for the same user and key before checking for a stored receipt. The composite key provides a database uniqueness guarantee. A replay uses the original booking fields and inventory snapshot.
- **Cancellation.** The transaction locks the event row first, using `FOR NO KEY UPDATE`, in the same order as booking. It checks the start time after obtaining the lock, conditionally changes the owner's booking from `CONFIRMED` to `CANCELLED`, then restores seats. Only the request that wins that status transition restores inventory. Failed restoration rolls the status change back.
- **Admin changes.** Seat additions use an atomic increment with an overflow guard. Event edits exclude inventory fields. Soft deletion updates the event row, and the database trigger locks the referenced event during booking inserts or moves to coordinate with deletion.

[PostgreSQL integration tests](test/integration/booking-creation.test.ts) exercise contention for the last seats, concurrent retries and cancellations, and forced failures after an inventory or status change.

## Request and query optimisation

- The auth form validates before fetching, blocks duplicate in-flight submissions, and aborts pending fetches when the form unmounts. Navigation between the public auth pages makes zero API calls. Successful registration redirects to sign-in and waits for a separate login submission.
- JWT verification uses no database query. Admin authorization fetches only the current role before executing any event operation. Booking bodies are validated before the service touches inventory.
- Discovery shares one Prisma query with SQL filters, ordering, and explicit field selection. Paged requests read at most `limit + 1` rows to compute `hasMore` without a total count. The `(starts_at, id)` index supports ordering. A `pg_trgm` GIN index on title and venue supports substring search.
- Booking history uses one bounded SQL join scoped to the authenticated user, with no count or per-booking event lookup. A composite index on `(user_id, created_at DESC, id DESC)` supports the query.
- Successful event updates and seat additions return the updated fields directly. Booking returns the price and availability from its inventory update. A lookup after a failed conditional update distinguishes missing records from state conflicts.

The [database tests](test/integration/) assert query counts and row limits for paged discovery and booking history. The [frontend tests](frontend/src/test/) assert the authentication request counts and specify the future discovery and booking request budgets.

## Tests and CI

Run these commands from the root after `npm ci`.

| Command                                  | What it runs                                           |
| ---------------------------------------- | ------------------------------------------------------ |
| `npm test`                               | Backend Vitest and Supertest tests without PostgreSQL. |
| `npm test --workspace frontend`          | Frontend Vitest, React Testing Library, and MSW tests. |
| `npm run lint`                           | ESLint across the repository.                          |
| `npm run typecheck`                      | Backend and root TypeScript check.                     |
| `npm run typecheck --workspace frontend` | Frontend TypeScript check.                             |
| `npm run format:check`                   | Prettier check.                                        |
| `npm run build`                          | Prisma client generation and backend production build. |
| `npm run build --workspace frontend`     | Frontend type check and production build.              |

Use `npm run test:watch` for backend watch mode, `npm run test:watch --workspace frontend` for frontend watch mode, and `npm run format` to apply formatting.

### PostgreSQL integration tests

```sh
docker compose up --wait db-test
npm run db:migrate:test
npm run test:integration
docker compose stop db-test
```

### Playwright tests

```sh
npx playwright install chromium
docker compose up --wait db-e2e
npm run test:e2e
npm run test:e2e:report
docker compose stop db-e2e
```

On Linux, use `npx playwright install --with-deps chromium` if system browser dependencies are needed. The test script migrates the E2E database, builds both apps, and starts the real API on port `3100` and frontend on port `4173`. The suite runs one worker with per-test database fixtures. Registration and sign-in are exercised in the browser. Discovery, booking, cancellation, and admin operations use Playwright's HTTP client against the real API.

Failed Playwright tests keep screenshots and traces under `test-results/e2e/`. The HTML report is written to `playwright-report/`. [GitHub Actions](.github/workflows/ci.yml) runs lint, type checks, tests, and both builds on pull requests, pushes to `main`, and manual runs. Its independent PostgreSQL jobs apply migrations to separate databases. The workflow uploads JUnit reports, the Playwright HTML report, and available failure diagnostics, including when tests fail.

The assessment follows Red–Green–Refactor with feature approval. See [AGENTS.md](AGENTS.md).

## Known limitations

- The authenticated Events page displays the account email. Discovery, filters, ticket booking, booking history, cancellation, and admin management screens are pending. Five frontend network regression tests currently fail because the event card and search box are absent. The API journeys have Playwright coverage at the HTTP boundary.
- The browser session lives in memory and is lost on reload. The app has no logout UI, refresh-token flow, or automatic token-expiry handling. TanStack Query is configured, with discovery and booking cache updates still pending.
- Keyboard audit runs found focus gaps after auth navigation and failed sign-in. A long account email can overflow the signed-in page on mobile. Booking and cancellation modal focus remains untested until those screens exist.
- Event responses omit `venue` and `category`, even when those fields drive search or filters. Booking history omits status. The cancellation response includes it. A legacy booking without a recorded quantity remains visible in history and cannot be cancelled.
- Event discovery without `page` or `limit` returns an unbounded array for compatibility. Authentication rate-limit counters are per process and reset on restart.

## Screenshots

Captured from the production frontend build with Playwright.

### Desktop sign-in

![Eventora sign-in at 1440 × 900, with the ticket illustration beside the email and password form](docs/screenshots/login-desktop.png)

### Mobile registration

![Eventora registration at 390 × 664, with a single-column form and password length guidance](docs/screenshots/registration-mobile.png)

## My AI Usage

I used Codex as my AI coding assistant for the Eventora work recorded in this conversation. My requests covered these parts of the project.

| Area                                | What I asked Codex to help with                                                                                                                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project setup and backend           | Set up Express, strict TypeScript, and PostgreSQL with Prisma. Write and run tests before implementing authentication, event operations, and booking.                              |
| Booking correctness and performance | Test contention for the last seats, transaction rollback, concurrent cancellation, and idempotent retries. Measure query counts and review response fields and indexes.            |
| Frontend                            | Plan the frontend in Red–Green–Refactor stages, implement the approved authentication stage, and add network regression tests for navigation, search, booking, and cancellation.   |
| Verification and documentation      | Run the desktop and mobile checks and report issues before fixing them. Run the automated suites, produce reports, configure CI, and document the implementation with screenshots. |

I asked Codex to stop at each frontend Red, Green, and meaningful Refactor stage and wait for approval. For the health endpoint, I first asked it to run the failing test and explain the failure. I then sent a separate request to implement the endpoint and rerun the test. For frontend authentication, I explicitly approved Green, scoped the changes to authentication, and asked Codex to preserve valid tests.

I asked Codex to show actual test results. The [known limitations](#known-limitations) record the five frontend network regression failures and the gaps they expose.
