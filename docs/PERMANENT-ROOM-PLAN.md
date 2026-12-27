# Permanent server room implementation plan

## Fixed decisions

- One enrolled Bedrock server maps to exactly one permanent voice room.
- The room identifier is generated once and stored in the control-plane database.
- Restarting the server, app, or control plane must not regenerate the room ID.
- A different enrolled server receives a different room ID.
- A room has at most six distinct registered players.
- The existing audio transport protocol must not be silently replaced by WebRTC or a different relay.
- Minecraft addon packages must not contain backend admin secrets.
- A notification never starts the microphone. The player must tap Join and grant/retain microphone permission.

## Delivery stages

1. **A1 — Control-plane foundation:** Bun service, SQLite schema, health endpoint, and admin-only server provisioning that creates one permanent room per server.
2. **A2 — Device registration/authentication:** bind a device to a gamertag and issue revocable device credentials.
3. **A3a — Verification challenges:** expiring, rate-limited challenges and attempt limits.
4. **A3b — Server confirmation:** only after actual Visihost/Bedrock compatibility is verified.
5. **A4 — Android integration:** authenticated device registration and FCM token lifecycle.
6. **A5 — Room membership:** server-scoped membership, six-player cap, and room lookup.
7. **A6 — Existing audio transport audit:** document the exact current relay create/join protocol before integrating it.
8. **A7 — Android join flow:** tap Join, validate membership, connect to the existing audio transport, and only then start microphone capture with explicit user action.
9. **A8 — Tests:** persistence, isolation between servers, six-player limit, FCM delivery, and two-device audio test.
10. **A9 — Minecraft addon integration:** only after the actual server version and Script API event support are verified.

## A1 implementation boundary

A1 deliberately does not claim that player identity, Minecraft identity, FCM delivery, or voice audio works. The device, membership, and challenge tables are prepared for later stages, but their endpoints are not exposed yet.
