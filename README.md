# Prowider

Prowider collects service enquiries and assigns each eligible enquiry to three providers. The evaluation app uses Next.js App Router and PostgreSQL.

| Page | Access | Purpose |
| --- | --- | --- |
| `/request-service` | Public | Submit a service enquiry, with or without a service |
| `/dashboard` | Reviewer key | View all eight providers, quotas and assigned enquiries. Updates every three seconds |
| `/test-tools` | Reviewer key | Generate concurrent leads, simulate payments, inspect pending work and retry notifications |

The dashboard and test panel share a reviewer session. The dashboard shows live capacity totals above the provider cards, and the test panel has links to jump to each operation and history table. Use fictional customer information. Share the reviewer key with evaluators privately.

## Install and run

Requirements are Node.js 24, pnpm 11, and PostgreSQL 15 or later. The included Compose file runs PostgreSQL 17.

```bash
docker compose up -d --wait postgres
cp .env.example .env
pnpm install --frozen-lockfile
```

Set `REVIEWER_KEY` and `WEBHOOK_SECRET` in `.env` to two independently generated secrets of at least 24 characters. For each value, run `openssl rand -hex 32`. Change `DATABASE_URL` if you use an existing PostgreSQL instance. Next.js loads `.env` automatically, and the migration script supports the same file.

```bash
pnpm db:migrate
pnpm dev
```

Open [the local enquiry form](http://localhost:3000/request-service). Use `pnpm build` and `pnpm start` to run a production build locally.

## Deploy to Railway

1. Push this directory to the root of a GitHub repository accessible to both the evaluator and Railway.
2. Create a Railway project, add a PostgreSQL service with persistent storage, and deploy the repository as a separate app service. Leave PostgreSQL on the private network.
3. Set `DATABASE_URL` on the app service to `${{Postgres.DATABASE_URL}}`. Replace `Postgres` with the database service name if it differs. Set new `REVIEWER_KEY` and `WEBHOOK_SECRET` values on the app service.
4. Deploy the app using the commands in [railway.toml](railway.toml). If Railway leaves the deployment commands blank, set `pnpm db:migrate` as the pre-deploy command, `pnpm start` as the start command, and `/api/health` as the health check path in the app service settings. The migration seeds the provider matrix once and preserves application data on redeploy.
5. Generate a domain under the app service's networking settings. Verify the health endpoint returns `{"status":"ok"}`, then sign into the dashboard and exercise the test panel.

[Railway Next.js guide](https://railway.com/guides/nextjs) · [Railway PostgreSQL guide](https://docs.railway.com/databases/postgresql)

## Database and lead distribution

| Tables | Purpose |
| --- | --- |
| `services`, `providers`, `provider_services` | Provider availability, offered services and mandatory routing rules |
| `enquiries`, `assignments` | Customer requests, pending reasons and provider deliveries |
| `monthly_usage`, `rotation`, `allocation_state` | UTC monthly usage and subscription balance, durable per-service cursors and the transaction lock |
| `payments`, `payment_events` | Payment lifecycle and verified callback history |
| `notifications` | Durable notification outbox keyed by assignment |

| Service | Mandatory | Rotating pool |
| --- | --- | --- |
| Service 1 | Provider 1 | Providers 2, 3, 4 |
| Service 2 | Provider 5 | Providers 6, 7, 8 |
| Service 3 | Providers 1 and 4 | Providers 2, 3, 5, 6, 7, 8 |

The transaction locks a singleton PostgreSQL row before changing allocation state. It checks all mandatory providers, then fills the open places by scanning forward from that service's persisted cursor, skipping inactive providers and providers at capacity. The cursor advances past the final optional provider on each successful allocation. Assignment rows, monthly usage, cursor, enquiry status and outbox entries commit together. PostgreSQL enforces a unique mobile/service pair, a unique enquiry/provider pair, and a maximum monthly counter of 10. The database lock coordinates concurrent app instances and keeps retries and payment resets in the same order as allocation decisions.

If the required providers cannot accept a lead, the enquiry remains pending with a reason and zero assignments. A reviewer can classify service-less enquiries and retry classified pending enquiries. Pending retry visits older enquiries first. Mobile numbers are stored as digits after removing formatting, with a unique unclassified enquiry per mobile.

New UTC calendar months start with capacity of 10. A verified successful payment activates the subscription and restores the current month's subscription balance to 10. Effective remaining capacity is the lower of the restored balance and the remaining calendar-month allowance. This preserves the brief's hard cap of 10 deliveries per provider per month even when the provider pays mid-month. Seeded providers can receive baseline leads from the first run.

The dashboard query returns quotas and matching leads from a single statement. Search matches name, mobile, city and description. The selected page applies to all provider sections, with five matches per provider per page.

## Payment event security

The prototype uses a signed simulation of a gateway callback. The server calculates HMAC-SHA256 over `timestamp + "." + rawRequestBody`, checks the signature in constant time, and rejects timestamps outside a five-minute tolerance. The signing key is server-side. A reviewer session is required to create subscription requests or exercise the payment simulator.

A unique event ID rejects repeated callbacks. Only the first verified terminal event for a payment can apply changes. Later verified events with a different ID are retained as ignored history. Finalizing the payment, recording the event, and updating the subscription and quota balance occur in one transaction. Failed payments are recorded without activating a subscription. The signature check takes place before applying any payment state.

## Notification recovery

An outbox job is created inside the allocation transaction for each provider. The application attempts delivery after allocation commits. If delivery fails, the outbox records the attempt and error. Reviewers can also retry queued jobs left by an interrupted process. The retry claims one job per row lock and never writes assignments.

The default transport simulates delivery so the evaluator can exercise both failure and recovery without mail credentials. Enable **Fail the first notification attempt** before generating a lead to see three failed jobs, then select **Retry notifications**. To deliver actual mail, configure `SMTP_URL` and `SMTP_FROM` and set each provider's `email` to a deliverable address. Delivery attempts are at least once. A stable Message-ID accompanies SMTP retries if a process stops after sending and before recording success.

## Verify the assignment

- Open the dashboard and enquiry form in separate tabs. Choose Service 2 and submit a fictional enquiry. Provider 5 and two rotating providers should update automatically.
- Submit the same formatted mobile and service again to see the duplicate error. Change the service to see it accepted.
- Use the concurrent generators and inspect the allocation summary and pending reasons. Once a mandatory provider reaches 10 for the month, subsequent enquiries for that service remain pending.
- Exercise success, failure, duplicate and invalid payment events. Compare subscription state, remaining capacity and payment history.
- Use failure simulation and retry to see notifications recover while the lead remains assigned.

The automated HTTP suite requires a fresh migrated database whose name ends in `_test`, a running local app pointed at that database, and matching test environment variables. It creates synthetic leads and leaves the test data available for inspection.

```bash
TEST_BASE_URL=http://127.0.0.1:3000 pnpm test
```

See [API.md](API.md) for routes, request bodies and response behavior.
