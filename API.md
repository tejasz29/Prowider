# Prowider API

Requests with a JSON body use `Content-Type: application/json`. Error responses include an `error` message. Reviewer routes require the HttpOnly session cookie from `POST /api/session`.

| Method | Route | Inputs and behavior |
| --- | --- | --- |
| GET | `/api/health` | Confirms database connectivity and schema readiness |
| GET | `/api/services` | Returns available service IDs and names |
| POST | `/api/enquiries` | Accepts `name`, `mobile`, `city`, `description` and optional `serviceId`. Returns `201` with `id`, `status`, `reason` and `providerIds`. Repeated mobile and service pairs return `409` |
| POST | `/api/session` | Accepts `{"key":"<reviewer key>"}`. Returns a reviewer cookie when valid. `DELETE` clears it |
| GET | `/api/dashboard` | Reviewer. Optional `q`, `service` and `page` parameters. Returns `providers`, `page` and `limit` |
| POST | `/api/subscribe` | Reviewer. Accepts `{"providerId":1}` and creates a pending payment. Returns `201` with payment ID, provider ID, status and creation time |
| POST | `/api/webhook/payment-success` | Valid signed callback. Accepts a successful or failed event. Returns `200` when applied, `409` for duplicate events or finalized payments, and `401` for invalid or expired signatures |
| GET | `/api/test-tools` | Reviewer. Lists quotas, recent pending leads, outstanding notifications and payment history |
| POST | `/api/test-tools` | Reviewer. Runs one test or recovery operation |

## Enquiry example

```json
{
  "name": "Alex Patel",
  "mobile": "9999999999",
  "city": "Pune",
  "serviceId": 2,
  "description": "Fictional enquiry for the evaluation."
}
```

Service IDs are 1, 2 and 3. Omit `serviceId` to record an unclassified enquiry. Pending enquiries have an empty `providerIds` array. The public form and API return a reference ID for both allocated and pending enquiries.

## Payment callback

Send `X-Payment-Timestamp` as Unix seconds and `X-Payment-Signature` as `sha256=<hex digest>`. Sign the raw body using HMAC-SHA256 and `WEBHOOK_SECRET`. The signed input is the timestamp, a period and the raw body bytes. The body contains `eventId` and `paymentId` as UUIDs and `status` as `succeeded` or `failed`.

## Test operations

| Action | Additional inputs |
| --- | --- |
| `generate` | `count` of 1, 10 or 20, `serviceId` of 1, 2, 3 or `"mixed"`, optional `failNotification` boolean |
| `payment-success`, `payment-failed`, `payment-duplicate`, `payment-invalid` | `providerId` to create a payment or `paymentId` to use an existing payment |
| `classify` | Unclassified enquiry UUID as `id`, target `serviceId` |
| `retry-allocations`, `retry-notifications` | Action only |
