# Voice-for-bedrock control plane (A1)

A small Bun + SQLite control plane foundation. It is separate from the audio transport and does not replace the existing Cloudflare signaling prototype.

## Runtime

- Bun 1.2+
- Persistent writable storage for SQLite
- Set `DATABASE_PATH` to a file on a persistent volume.
- Set `CONTROL_PLANE_ADMIN_TOKEN` as a server-side secret.
- Set `PORT` if the hosting platform supplies one.

Start locally:

```sh
cd control-plane
bun install
bun run start
```

Health check: `GET /health`

## Register a server (admin-only bootstrap)

`POST /v1/admin/servers`

Header: `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>`

JSON body:

```json
{
  "serverKey": "a-stable-owner-generated-key",
  "serverName": "My Bedrock Server"
}
```

The endpoint creates one server record and one permanent room code. Repeating the same server key returns the same room code; it does not create another room. Different server keys receive different room codes. The room-code uniqueness constraint is enforced by SQLite.

The admin token and server key must never be embedded in a distributable Minecraft addon or committed to the repository. This bootstrap endpoint is intended for controlled provisioning only. The later device-registration and verification-challenge stages will replace any need to expose admin credentials to players or addons.

## Database

SQLite creates its schema on startup. Tables are reserved for:
- servers and their one-to-one permanent rooms;
- registered devices and room membership;
- expiring verification challenges.

The latter tables are schema foundations only in A1; their API flows are not implemented yet.

## Security and current scope

- Admin route is closed unless `CONTROL_PLANE_ADMIN_TOKEN` is configured.
- Bearer token comparison uses a constant-time comparison after checking equal lengths.
- Responses disable caching.
- No FCM sending, player verification, membership enforcement, Minecraft addon endpoint, or audio relay is implemented in A1.
- Do not treat a gamertag or room code as proof of identity.
- Deploy with a persistent volume. Ephemeral storage would lose permanent room assignments.

## Deployment note

This source is not deployed yet. Configure a persistent volume and secrets on the chosen host before deployment. The app must not be considered production-ready until device authentication, challenge verification, rate limits, backups, and integration tests are complete.
