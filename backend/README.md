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
- `RAILWAY_PUBLIC_EDGE_ONLY=1` — declares that every caller reaching this listener has passed through the Railway public HTTP edge. Enable only after verifying isolation as described below.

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

Railway's public HTTP edge replaces caller-supplied `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`. Railway does not provide stable edge-peer CIDRs or a signed request marker. Internal and TCP routes bypass HTTP sanitization. The public domain, `Host`, `X-Railway-Edge` and apparent peer address do not establish that a request passed the edge.

Use a backend deployment whose listener is reachable exclusively through Railway's public HTTP edge. After confirming that boundary, set `RAILWAY_PUBLIC_EDGE_ONLY=1`. Analytics then accepts one valid IPv4 or IPv6 address from `X-Real-IP`. The app does not consult `X-Forwarded-For` or `CF-Connecting-IP` to select a visitor IP. For confirmed Cloudflare IPv4 ingress, Railway can supply the original visitor in `X-Real-IP`. Cloudflare IPv6 upstream behavior is unconfirmed. A VPN or a proxy can still make the selected address represent its exit node.

On a private or mixed listener, leave the setting unset. That listener cannot assert a visitor IP and records `unverified-ingress` without a visitor IP. The same applies if the public listener receives an invalid, duplicated or absent `X-Real-IP`. These events still retain visitor ID, attribution and session grouping. The limiter falls back to the socket peer. Admin running behind TLS termination requires the public-edge mode for Express to trust the edge's HTTPS indication. Starting this candidate behind Railway's HTTP edge with the flag unset can prevent secure admin login and suppress new IP enrichment. Keep production on the current release until the topology is verified. Neither legacy `TRUSTED_PROXY_CIDRS` nor the retired review-branch `RAILWAY_INGRESS_CIDRS` activates this policy. DataCamp/CDN77 ranges are used only by the historical marking tool.

Before changing production:

1. In Railway, list all services, private sandboxes, replicas, public HTTP domains and TCP proxies in the target environment. Confirm that no other service, including a database or worker, can initiate a connection that bypasses the HTTP edge to the backend listener. Also check sidecars, tunnels and local port forwarding. A private DNS record or a different port is insufficient evidence of isolation.
2. If a bypass path exists, isolate the public API at the network/environment level or use an authenticated gateway with separately verified transport before enabling forwarded IP trust. Preserve access to the existing database and verify the same session and IPinfo configuration.
3. In a staging environment with the same boundary, verify that public requests receive the correct edge-derived IP and that alternate paths cannot reach the public listener. Verify generated and custom domains actually in use, direct IPv4 and IPv6, Cloudflare where applicable, and secure admin login and rate limits. Record only source labels or boolean results. If an alternate path must reach a backend listener, test it with public-edge trust disabled.

[Railway staff on the public-edge contract](https://station.railway.com/questions/need-authoritative-client-ip-proxy-tru-090eac86) · [Railway private networking](https://docs.railway.com/networking/private-networking/how-it-works)
