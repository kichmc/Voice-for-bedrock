# Voice-for-bedrock control plane

Bun + SQLite service for server enrollment and device identity. It is separate from the audio transport and does not replace the existing Cloudflare signaling prototype.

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

Run helper tests with `bun test`. Health check: `GET /health`.

## A1 — register a server (admin-only bootstrap)

`POST /v1/admin/servers`

Header: `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>`

JSON body:

```json
{
  "serverKey": "a-stable-owner-generated-key",
  "serverName": "My Bedrock Server"
}
```

The endpoint creates one server record and one permanent room code. Repeating the same server key returns the same room code; a different key gets a different room. The admin token and server key must never be embedded in a distributable addon or committed to the repository.

## A2 — device registration and authentication

### Register this phone

`POST /v1/devices/register`

JSON body:

```json
{ "gamertag": "PlayerOne" }
```

Successful response contains:
- `deviceId`: unique server-issued device identifier;
- `accessToken`: random device credential, returned only once;
- `identityStatus: "unverified"`: a typed gamertag is not proof of Minecraft account ownership.

The app must store the access token using Android Keystore-backed encrypted storage. Never put it in logs, analytics, a URL, or the repository. If the token is lost, revoke the old device through an authenticated session where possible and register again.

### Authenticate this phone

Send both headers on authenticated requests:

```
X-Device-Id: <deviceId>
Authorization: Bearer <accessToken>
```

- `GET /v1/devices/me` — read the authenticated device profile.
- `PATCH /v1/devices/me/gamertag` — update the displayed gamertag; identity remains unverified.
- `DELETE /v1/devices/me` — revoke the current device credential. Revocation is permanent for that credential.

The server stores only a SHA-256 hash of the high-entropy random device token. The raw token is returned once. The registration endpoint has a small per-process throttle (five registrations per source IP per ten minutes); a production deployment must add durable edge rate limiting.

## Security and current scope

- The admin route is closed unless `CONTROL_PLANE_ADMIN_TOKEN` is configured.
- Device credentials are random 256-bit values; comparisons use constant-time hash comparison.
- All responses disable caching.
- Gamertags are labels only until the Minecraft/server verification stage is implemented.
- Device registration does not enroll a server, add room membership, or grant room access.
- FCM token registration/delivery, player verification, membership enforcement, addon integration, and audio transport are not implemented in these stages.
- Deploy with a persistent volume. Ephemeral storage would lose permanent room assignments and device records.
- Do not consider the service production-ready until durable rate limiting, TLS, backups, credential recovery policy, and end-to-end tests are in place.

## Deployment

Source only; not deployed. Configure a persistent volume and secrets on the chosen host before deployment. Do not deploy with an ephemeral SQLite path.
