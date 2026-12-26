# Dellivery TMS API

Base URL: https://d2fx6o52qv8n2b.cloudfront.net

The official docs are one short page. This is that page, plus the things it doesn't tell us.

## Getting in

Create a key with `POST /v1/sandbox/tenants` and a body of `{"name": "..."}`. Send it on every call after that:

    Authorization: Bearer <key>

Each key gets 30 requests per minute. Go over and you get a 429 with a `Retry-After` header. The service also throws 5xx errors at random, and those should be retried.

## Reading

| Call | What you get |
|---|---|
| `GET /v1/ndr?status=open&page=1&per_page=50` | NDR events. `status` is `open` or `closed`. Keep going until `next_page` is null. |
| `GET /v1/ndr?awb=...` | The NDR for one shipment |
| `GET /v1/shipments/{awb}` | Shipment, status and timeline |
| `GET /v1/pincodes/{pincode}` | Whether we deliver there |

## Writing

| Call | Body |
|---|---|
| `POST /v1/shipments/{awb}/reattempt` | `{"date": "YYYY-MM-DD", "slot": "morning", "note": "..."}` |
| `POST /v1/shipments/{awb}/address` | `{"line1", "landmark", "city", "pincode"}` |
| `POST /v1/shipments/{awb}/payment-mode` | `{"mode": "prepaid"}` |
| `POST /v1/shipments/{awb}/rto` | `{"reason"}` |
| `POST /v1/shipments/{awb}/opt-out` | `{}` |

`slot` is `morning`, `afternoon` or `evening`.

A re-attempt can be today or up to 3 days ahead, in IST, and never on a Sunday.

All of these accept an `Idempotency-Key` header. Always send one. If a write times out, retry it with the same key, because the first try may have gone through. A new key on a retry is how a customer ends up with two deliveries booked.

## Webhooks and test data

`POST /v1/webhooks` with `{"url"}` sends us `ndr.created` events.

`POST /v1/sandbox/ndr` with `{"reason_code", "language", "customer_name"}` creates a fresh NDR to play with.

## What it really sends back

We called the sandbox on 25 Dec and wrote down what came back.

### An NDR

`GET /v1/ndr` wraps the list like this:

```json
{ "data": [], "page": 1, "per_page": 50, "total": 2000, "next_page": 2 }
```

One item in `data`:

```json
{
  "ndr_id": "NDR434700001",
  "awb": "DLV4347100000",
  "brand": "Wakefit",
  "reason_code": "CUSTOMER_NOT_REACHABLE",
  "courier_remark": "Phone switched off, no answer at door",
  "attempt_no": 2,
  "attempted_at": "2026-12-22T08:34:38.799Z",
  "payment_mode": "COD",
  "cod_amount": 399,
  "customer": { "name": "Kavya Sharma", "phone": "9167021521", "preferred_language": null },
  "address": { "line1": "108, Civil Lines", "city": "Mumbai", "pincode": "400013" },
  "items": [{ "sku": "SKU8413", "name": "Kurta", "qty": 1 }]
}
```

- Asking with `?awb=` adds a `status` of `open` or `closed`. The normal list doesn't have it.
- An unknown AWB gives an empty list, not an error.
- 50 per page is the most you get. We asked for 500 and got 50.
- Reason codes in the data: `CUSTOMER_NOT_REACHABLE`, `ADDRESS_ISSUE`, `FUTURE_DELIVERY_REQUESTED`, `CUSTOMER_REFUSED`, `COD_NOT_READY`.
- Languages in the data: `hi`, `en`, `ta` or null.

### A shipment

`GET /v1/shipments/{awb}`:

```json
{
  "awb": "DLVSD139A2FD",
  "brand": "Wakefit",
  "status": "REATTEMPT_SCHEDULED",
  "payment_mode": "COD",
  "cod_amount": 399,
  "address": { "line1": "Flat 1, Test Road", "landmark": "SBI ATM", "city": "Mumbai", "pincode": "400021" },
  "next_attempt": { "date": "2026-12-28", "slot": "morning" },
  "opted_out": false,
  "timeline": [
    { "at": "2026-12-25T16:09:02.897Z", "event": "DELIVERY_FAILED", "detail": "ADDRESS_ISSUE" },
    { "at": "2026-12-25T16:09:03.735Z", "event": "ADDRESS_UPDATED", "detail": "Flat 1, Test Road, 400021" },
    { "at": "2026-12-25T16:09:05.432Z", "event": "REATTEMPT_SCHEDULED", "detail": "2026-12-28 morning" }
  ]
}
```

Once a payment link exists, there is a `payment_link` too.

### Writes

All five return the same shape: `awb`, `status`, `next_attempt`, `address`, `payment_mode`, `payment_link`, `opted_out`. What each one changes:

| Write | Shipment status after | Timeline event |
|---|---|---|
| `reattempt` | `REATTEMPT_SCHEDULED` | `REATTEMPT_SCHEDULED` |
| `address` | stays `NDR` | `ADDRESS_UPDATED` |
| `payment-mode` | stays `NDR`, payment becomes `PREPAID_PENDING` | `PAYMENT_LINK_SENT` |
| `rto` | `RTO_CONFIRMED` | `RTO_CONFIRMED` |
| `opt-out` | stays `NDR`, `opted_out` becomes true | `CUSTOMER_OPTED_OUT` |

### A pincode

`{ "pincode": "999999", "valid": true, "serviceable": false }`. Check both flags. Letters in the pincode give a 404.

### Errors

Always `{ "error": { "code": "...", "message": "..." } }`.

| Status | Code | When |
|---|---|---|
| 401 | `UNAUTHORIZED` | Key is missing or wrong |
| 404 | `NOT_FOUND` | No such shipment or route |
| 409 | `OPTED_OUT` | Re-attempt after the customer opted out |
| 422 | `SUNDAY`, `BAD_DATE`, `BAD_SLOT` | Re-attempt rules |
| 422 | `BAD_PINCODE`, `NOT_SERVICEABLE`, `BAD_ADDRESS` | Address rules. `BAD_ADDRESS` means line1 is missing or too short. |
| 422 | `BAD_MODE` | Anything except prepaid |
| 429 | `RATE_LIMITED` | Too fast. `Retry-After` is in seconds. |
| 500 | `INTERNAL` | The random failure. Retry it. |

## Traps

- **An idempotency key covers the whole account, not one parcel.** We reused a key on a different parcel and got a 200 back with the first parcel's data. The second parcel was never touched. So put the AWB in the key, and check that the `awb` in the response is the one we asked for.
- **Same key, different body:** the new body is ignored and the old answer comes back with `Idempotent-Replay: true`.
- **A new key books again.** Two keys gave two `REATTEMPT_SCHEDULED` events on one parcel. This is the double booking Karan warned about.
- **The TMS won't stop a re-attempt after an RTO.** It accepted ours. That check is our job.
- **Every NDR we made with `/v1/sandbox/ndr` had the same phone number.** A STOP list by phone number alone would silence every other test parcel.
- **Those test NDRs also share one courier remark**, whatever the reason. Trust `reason_code`, not the remark.
- **New NDRs land at the end of the list**, on the last page. Polling page 1 for new ones finds nothing.
- **The list with no `status` shows only open NDRs.** As they close, everything after them moves up, so reading pages while closing NDRs can skip some.
- **An opted-out NDR stays open.** It comes back on every poll, so we have to remember to leave it alone.
- **It accepts a slot that is already over.** At 9:40 PM it let us book "today, morning". Our code has to block that.

After a 422, the same key can be used again with a corrected body. The failed try isn't remembered.

## Still open

- **We have never seen a "delivered" status**, and there may not be one. Every call here is about the stretch between a failed delivery and either a new attempt or a return.
- **The lost response.** None of our writes failed, so we haven't seen one that saved but didn't answer. The graders say theirs does it, so we'll fake it in our own tests.
- **Webhooks.** An empty POST returns `{}`. Seeing a real event needs a public URL, so this waits for the first deploy.
- **Landmark.** We don't know if an address is accepted without one.

## What our testing changed

We added 11 parcels to our own sandbox and closed 6 of them. All of their AWBs start with `DLVS`. The 2,000 original NDRs weren't touched, so the list now shows 2,005 open.

It doesn't affect the graders, because each key has its own copy. On our side the extra parcels would sit in our console and skew the numbers a little. One has the reason code `BANANA`, which is handy: the app shouldn't fall over when it meets a reason it doesn't know. For the live demo we'll create a fresh key and start clean.
