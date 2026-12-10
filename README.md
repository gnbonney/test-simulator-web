# Examwise

An independent practice certification exam storefront and simulator built with Node.js, React, PostgreSQL, and Stripe Checkout. Accounts can purchase each exam separately and retake purchased exams without a limit. Attempts have a server-enforced deadline, saved answers, a score history, answer explanations, and topic-level study insights.

The initial CCAR-F practice set is **15 original questions**, not a full-length replica. Its 120-minute timer and five domains are informed by the [Claude certification guide](https://github.com/preporato/claude-certification-guide), which describes the actual exam as 60 questions. Practice scores are percentages, not official scaled scores. This product is not affiliated with or endorsed by Anthropic.

The interface simulates a focused testing environment and warns when the browser tab is left. It does **not** provide a human proctor, camera or screen monitoring, identity verification, or secure browser enforcement. It does not record tab switches. Answers are saved while online; an expired attempt is scored using the last answers received by the server.

## Local setup

Requires Node.js 22.12 or newer, npm, and a running PostgreSQL instance. Create an empty database (once), then install dependencies and start the API:

```sh
psql -U postgres -h localhost -c "CREATE DATABASE examwise;"
npm ci
export DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/examwise"
export BASE_URL="http://localhost:5173"
npm run server
```

Replace `YOUR_PASSWORD` with the password for your Postgres user (the one set during install on Windows, or your local role’s password). URL-encode reserved characters in the password (`@`, `#`, `/`, `%`, and so on). If your local Postgres allows passwordless connections (trust/peer auth), you can omit the user and password: `postgresql://localhost/examwise`.

The Node server listens on port 3000 by default and creates its tables on startup; the database user needs permission to create tables and indexes. In another terminal run `npm run dev`, then visit http://localhost:5173. The Vite development server proxies API requests to port 3000. Use `PORT` to change the backend port (and update the Vite proxy if developing on another port).

## Payments

Create a one-time Stripe Price for the CCAR-F product. Set the following environment variables on the **server** (never in client code):

- `STRIPE_SECRET_KEY`: Stripe secret API key.
- `STRIPE_PRICE_CCAR_F`: the ID of the one-time Price.
- `STRIPE_WEBHOOK_SECRET`: the signing secret for the webhook endpoint.

Configure Stripe to send `checkout.session.completed` and `checkout.session.async_payment_succeeded` to `/api/stripe/webhook`. For local development, forward events to `http://localhost:3000/api/stripe/webhook` using the Stripe CLI and use its signing secret. Checkout is unavailable until all three settings are supplied. Granting access depends on a verified, paid webhook, not the browser's success redirect. Delayed payment methods are supported after Stripe confirms payment; the account page can refresh access. Use Stripe test mode and test credentials for development.

## Production

Build with `npm run build`, set `NODE_ENV=production`, `DATABASE_URL`, the Stripe variables, and `BASE_URL` to the exact public HTTPS origin (without a trailing slash), then run `npm run server`. The Node server serves the built application and API on `PORT` (3000 by default). Terminate TLS at a trusted proxy. Configure PostgreSQL connections and backups for the deployment. Set up Stripe webhook delivery and monitor failures; without it purchases will not unlock.

Rate limits are process-local. Behind a proxy, set `TRUST_PROXY` to the trusted proxy's IP address or CIDR (or a comma-separated list) so limits apply to client addresses. Only trust proxies that overwrite forwarded headers, and prevent direct access to the Node server. A multi-instance deployment also needs shared per-client rate limiting and operational monitoring at the edge; ensure Stripe webhook delivery is not blocked. Refunds and disputes do not automatically revoke access; reconcile them and adjust entitlements manually.

## Content and tests

`exams/ccar-f.json` is the source of the question bank. Each question has a stable unique `id`, `topic`, `prompt`, an `options` array, a zero-based `answer` index, and an `explanation`. Keep IDs stable and author original material. Attempts snapshot their questions at start so later content edits do not change past scores or reviews. The current catalog and Stripe price configuration support the initial exam; adding a new exam also requires wiring its catalog and Stripe Price on the server.

Run `npm test` for focused question-bank and scoring checks and `npm run build` for the production frontend build.
