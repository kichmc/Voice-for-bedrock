# Main Voice Room signaling protocol (Stage 3)

The app connects to `/ws?name=<gamertag>` on this Worker. All clients are routed to one Durable Object named `main-voice-room`.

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
- The room is currently public to anyone who knows the Worker URL. Do not deploy this as a private production room yet.
- The six-connection cap is enforced in the Durable Object.
- No durable account identity, invite-ticket verification, abuse protection, or TURN credentials are implemented yet.
- A player name is display text, not proof of Minecraft identity.
- The Android client class is not wired into the screen yet; the app needs a configured `wss://.../ws` endpoint.
