# Eventora

Eventora is an event ticket booking system for a test-driven development (TDD) assessment.

## Run locally

Use Node.js 24 or newer.

```sh
npm ci
npm run build
npm start
```

The server defaults to port 3000. Set the `PORT` environment variable to use a different port.

## Run checks

```sh
npm test
npm run typecheck
npm run lint
npm run format:check
```

Use `npm run test:watch` during development and `npm run format` to apply formatting.

[`src/app.ts`](src/app.ts) exports the Express app for Supertest. [`src/server.ts`](src/server.ts) starts the HTTP listener when you run `npm start`.

## Development workflow

Features are developed one at a time using Red–Green–Refactor. Each feature requires approval before work begins. See [AGENTS.md](AGENTS.md) for the workflow.
