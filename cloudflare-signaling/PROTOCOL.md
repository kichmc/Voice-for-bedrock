# Main Voice Room signaling protocol (Stage 3)

The app connects to `/ws?name=<gamertag>` on this Worker and sends `Authorization: Bearer <ROOM_TOKEN>`. All clients are routed to one Durable Object named `main-voice-room`.

The Worker requires a `ROOM_TOKEN` secret configured in Cloudflare. Requests without the matching bearer token receive HTTP 401 before a WebSocket room connection is created. The token is shared by the trusted group; keep it private and rotate it if it is exposed.

## Server messages
- `welcome`: `{ type, clientId, room, maxPlayers, peers: [{ clientId, name }] }`
- `peer-joined`: `{ type, peer: { clientId, name } }`
- `peer-left`: `{ type, peer: { clientId, name } }`
- `offer`, `answer`, `ice`: relayed to the selected peer and annotated with `from`
- `error`: `{ type, message }`

## Client messages
- `offer`, `answer`, `ice`: `{ type, to: <clientId>, payload: <WebRTC data> }`
- `leave`: `{ type: "leave" }`

This server carries signaling messages only. WebRTC media must flow separately between phones (or through a TURN relay when direct connectivity fails).

## Important prototype limitations
- Authentication is a shared bearer token, not individual player identity. Anyone who obtains the token can join, so share it only with trusted players and rotate it if exposed.
- The six-connection cap is enforced in the Durable Object.
- No durable account identity, invite-ticket verification, abuse protection, or TURN credentials are implemented yet.
- A player name is display text, not proof of Minecraft identity.
- The Android client class is not wired into the screen yet; the app needs a configured `wss://.../ws` endpoint.
