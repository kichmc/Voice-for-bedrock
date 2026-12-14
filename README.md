# Minecraft Bedrock Voice Chat — Stage 3

Stage 3 adds the signaling foundation for one shared Main Voice Room.

## Included
- `cloudflare-signaling/`: Cloudflare Worker + Durable Object WebSocket signaling server.
- `RoomSignalingClient.kt`: Android WebSocket client for the server protocol.
- One fixed room, maximum six connected clients, peer roster, and offer/answer/ICE relay.

## Not yet implemented
- Actual WebRTC peer connections and microphone audio transmission/reception.
- TURN server configuration for restrictive mobile networks.
- Individual invite tickets / per-player authentication (the current shared `ROOM_TOKEN` is a basic private-group gate).
- Wiring the signaling client into the app's Join/Leave UI.
- Minecraft addon command integration.

## Deploy signaling server securely
1. Create a separate Cloudflare Worker project using the files in `cloudflare-signaling/`.
2. In that Worker, open **Settings → Variables and Secrets** and add a secret named `ROOM_TOKEN`. Generate a long, random value and keep it private. Do not use your `HOST_KEY` or `FCM_KEY` for this.
3. Deploy the Worker with Wrangler. The first deployment applies the Durable Object migration.
4. Your WebSocket endpoint will be `wss://<your-worker-subdomain>.workers.dev/ws`.
5. The Android signaling client now requires the same `ROOM_TOKEN` value and sends it as an Authorization bearer header. The client is not yet wired into the app screen, so deployment alone does not connect players.

**Private-room note:** This is shared-token protection, not per-player accounts. Anyone with the token can join. Do not put the token in screenshots, public repositories, or messages; rotate the Cloudflare secret if it is exposed.

This is a prototype signaling endpoint protected by a shared `ROOM_TOKEN`. It is suitable only for a small trusted test group; it does not prove Minecraft identity or provide individual accounts.

## Android project notes
- Existing Firebase notification setup is preserved.
- Existing microphone service remains a mic-level test only.
- `RoomSignalingClient.kt` is a signaling client only; it does not open the microphone or transmit audio.
- No Gradle build was run.
- This ZIP is source code, not an APK.
