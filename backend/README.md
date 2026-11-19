# Portfolio Analytics Backend

Node.js and Express backend for portfolio analytics, visitor and interaction reporting, and voluntary contact capture.

## Features

- First-party visitor IDs, optional device fingerprints, page and section events.
- IP history, IP-source attribution, approximate geolocation, device, operating-system, browser, and network-provider details.
- Private admin dashboard protected by server-side sessions and CSRF validation.
- Returning-visitor context and voluntary lead capture.
- PostgreSQL migrations and integration tests.

Game routes and dashboard components are retired. Existing game schemas and historical records remain in the database; no destructive game-table migration is included.

## Environment

- `DATABASE_URL` — PostgreSQL connection string.
- `PORT` — optional server port (default `4000`).
- `SESSION_SECRET` — strong secret used to sign administrator sessions.
- `ADMIN_USERNAME` and `ADMIN_PASSWORD_HASH` — admin credentials.
- `CORS_ORIGIN` — allowed frontend origin.
- `BACKEND_PUBLIC_URL` — optional public URL used by CORS.
- `IPINFO_TOKEN` — optional IPinfo token for approximate, cached geolocation.
- `TRUSTED_PROXY_CIDRS` — existing compatibility allowlist. Used only while `RAILWAY_INGRESS_CIDRS` is absent.
- `RAILWAY_INGRESS_CIDRS` — optional comma-separated immediate Railway ingress peers verified for this service. Defining it selects the dedicated ingress policy.
- `DEBUG_IP=1` — temporarily log request IP selection details during diagnosis.

The analytics API records the selected `ip_source`, which identifies the header or socket used, not a person's identity. IP-derived location is approximate.

## Install and run

```bash
cd backend
npm install
npm run migrate
npm run dev
```

`npm start` applies pending migrations before starting the server. This release adds no migrations. The pre-existing 90-day analytics retention runs on startup and daily.

## Endpoints

- `GET /health`
- `POST /api/analytics/track`
- `POST /api/leads`
- `POST /admin/login`
- `POST /admin/logout`
- `GET /admin` — session-protected analytics dashboard.
- `GET /api/admin/overview`
- `GET /api/admin/visitors` and `/api/admin/visitors/:visitorId`
- `GET /api/admin/fingerprint/:fp`
- `GET /api/admin/ips` and `/api/admin/ips/:ip`
- `GET /api/admin/tracking` and `/api/admin/tracking/:ref`

Admin analytics endpoints and dashboard assets require an authenticated admin session. The visitor profile accepts `history_page` to page the timeline and event lists, while totals, session metrics and last-recognized values cover the retained visitor history.

## Verification

Run local regression checks with:

```bash
npm test
```

PostgreSQL integration tests require a disposable, migrated database configured through `TEST_DATABASE_URL`:

```bash
npm run test:integration
```

## Historical proxy classification

`node scripts/mark_proxy_ips.js --dry-run` previews classification, and `node scripts/mark_proxy_ips.js` applies it to eligible legacy analytics events. It only marks events with a non-null IP and a null source; existing attribution is not overwritten. Classification is a heuristic, not recovery of original visitor IPs or proof that an address belongs to a VPN or proxy.

## Railway ingress

When `RAILWAY_INGRESS_CIDRS` is absent the service retains its deployed IP selection order. To switch policies, set that variable to the narrow, verified socket peer networks for this service. That policy ignores `TRUSTED_PROXY_CIDRS`, `CF-Connecting-IP` and `X-Forwarded-For`. Keep historical DataCamp/CDN77 ranges in the historical marking tool. Entries in that tool establish no trust in an incoming peer.

In the dedicated policy, analytics accepts one syntactically valid `X-Real-IP` from an allowlisted socket peer. With an unlisted peer or a missing, malformed or duplicate value, the event is recorded with no visitor IP and `ip_source=unverified-ingress`. The request still counts and its first-party visitor ID, attribution and session grouping work as usual. The IP limiter uses the socket peer in that case. Ingress CIDRs also gate Express trust in the HTTPS-terminating peer, so verify secure login and the rate limiter in staging before enabling the policy. A forwarded IP remains ineligible for crawler origin verification.

Railway documents `X-Real-IP` as identifying the remote client IP. Obtain answers for the following before enabling the dedicated policy:

1. Does the public edge discard every incoming `X-Real-IP` instance and replace it with exactly one value derived from the network connection, including requests with duplicate fields or an upstream CDN? If a CDN is present, whose address does Railway emit?
2. Which socket peers can reach this service through the public ingress, how stable are those peer ranges across regions and failover, and are the ranges exclusive to Railway ingress? How can private networking, TCP proxy or other alternate paths reach the same listener, and are they excluded from the verified peer ranges?
3. Does the public proxy replace the forwarded HTTPS protocol header on each route used by the dashboard? What happens to incoming `X-Forwarded-For` and `CF-Connecting-IP` in the current configuration?

Validate a staging request path matching production, using IPv4 and IPv6 when available. Compare the resulting source and whether it matches the expected network exit, including VPN and frontend-access cases. Use only boolean comparisons or source labels in diagnostics, with no raw addresses or header values. Keep the deployed selection policy until Railway's answers and the results agree. Once the dedicated policy is proven in normal operation, retire the compatibility code in a separate release.

[Railway public networking headers](https://docs.railway.com/networking/public-networking/specs-and-limits) · [Railway edge networking](https://docs.railway.com/networking/edge-networking)
