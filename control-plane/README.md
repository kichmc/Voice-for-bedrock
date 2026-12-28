# Voice-for-bedrock control plane — A1 and A2

Bun + SQLite service for permanent server-room provisioning and device credentials. It is separate from the audio transport and does not replace the existing Cloudflare signaling prototype.

## Runtime

- Bun 1.2+
- Persistent writable storage for SQLite
- Set `DATABASE_PATH` to a file on a persistent volume.
- Set `CONTROL_PLANE_ADMIN_TOKEN` as a server-side secret.
- Set `PORT` if the hosting platform supplies one.

Start:

```sh
cd control-plane
bun install
bun run start
```

Run tests with `bun test`. Health check: `GET /health`.

## A1 — register a server

`POST /v1/admin/servers`

Header: `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>`

JSON body:

```json
{ "serverKey": "stable-owner-generated-key", "serverName": "My Bedrock Server" }
```

The endpoint creates one server record and one permanent room code. Repeating the same server key returns the same room code; a different key gets a different room. The admin token and server key must never be embedded in a distributable addon.

## A2 — device registration and authentication

### Register this phone

`POST /v1/devices/register`

JSON body: `{ "gamertag": "PlayerOne" }`

A successful response returns a `deviceId`, a random `accessToken` (once only), and `identityStatus: "unverified"`. A typed gamertag is only a display label, not proof of Minecraft account ownership.

The app must store the access token using Android Keystore-backed encrypted storage. Never put it in logs, analytics, a URL, or the repository. This backend stage does not yet wire the Android app to the endpoint.

### Authenticate this phone

Send both headers:

```
X-Device-Id: <deviceId>
Authorization: Bearer <accessToken>
```

- `GET /v1/devices/me` — read the authenticated profile.
- `PATCH /v1/devices/me/gamertag` — update the display name; identity remains unverified.
- `DELETE /v1/devices/me` — revoke this device credential.

The server stores only a SHA-256 hash of the 256-bit random token. The raw token is returned once. The API limits registration to five attempts per source IP per ten minutes per process and rejects request bodies over 4 KiB. The per-process limiter is only a development safeguard; production needs durable edge rate limiting.

## Security and current scope

- Admin route is closed unless the admin secret is configured.
- Device token comparisons use constant-time hash comparison.
- Responses disable caching.
- Database initialization upgrades the A1 devices table in place and preserves existing rows.
- Gamertags are labels only; no Minecraft identity verification is implemented.
- No FCM token registration/delivery, room membership enforcement, addon integration, or audio transport is implemented in A2.
- Deploy only with TLS, a persistent volume, durable rate limiting, backups, and a credential recovery plan. This source is not deployed and is not production-ready.


## A3a — verification challenge lifecycle

A3a exposes a per-device challenge lifecycle only; it does **not** confirm Minecraft ownership.

- `POST /api/verify/challenge` requires the authenticated device headers from A2 and JSON `{ "gamertag": "PlayerOne" }`. The supplied gamertag must match that device's saved profile.
- The response contains a one-time, 10-character hexadecimal code. The database stores only its SHA-256 hash, along with the owning device ID and gamertag.
- Challenges expire after five minutes.
- Each device can create at most three challenges in a rolling ten-minute window.
- `GET /api/verify/status?challengeId=<id>` requires the same device credentials. A different device receives `404`; the endpoint never reveals another device's challenge.
- Status is `pending` until its expiry, then becomes `expired`. The schema also reserves `consumed` and `locked` states for the later confirmation stage.
- The challenge record carries a five-attempt maximum. Failed confirmation attempts cannot be counted yet because the server-confirmation endpoint is deliberately deferred to A3b.

A3a does not provide `POST /api/verify/confirm`, does not mark any player verified, and does not claim that a Bedrock server has seen the code. A3b must implement confirmation only after the Visihost/Bedrock compatibility checks are completed.
