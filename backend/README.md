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
- `TRUSTED_PROXY_CIDRS` — comma-separated trusted ingress networks. Used to validate socket peers. With the optional Railway mode below, an allowlist is required for forwarding and HTTPS session detection.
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

The default preserves the existing order of Cloudflare, X-Forwarded-For, X-Real-IP and socket. Railway metadata alone does not change this selection. Before enabling the optional `RAILWAY_TRUST_X_REAL_IP=1` mode, configure `TRUSTED_PROXY_CIDRS` for the immediate ingress peers observed for this service and confirm that ingress replaces `X-Real-IP`. Use the ingress peers seen by the app, which can differ from Railway's public edge addresses.

In strict Railway mode, forwarded client IP detection and rate limiting use a single valid `X-Real-IP` from an allowlisted socket peer. Without a match, the socket address is used. Secure admin cookies also require Express to trust the HTTPS-terminating peer. A missing or inaccurate allowlist can group clients under the same address and prevent the admin session from being set. The crawler verifier requires a direct public socket IP even when a forwarded address is accepted for reporting.

Use the [Railway public networking header reference](https://docs.railway.com/networking/public-networking/specs-and-limits) when validating the active ingress configuration.
