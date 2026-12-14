# Minecraft Bedrock Voice Chat — Stage 3

Stage 3 adds the signaling foundation for one shared Main Voice Room.

## Included
- `cloudflare-signaling/`: Cloudflare Worker + Durable Object WebSocket signaling server.
- `RoomSignalingClient.kt`: Android WebSocket client for the server protocol.
- One fixed room, maximum six connected clients, peer roster, and offer/answer/ICE relay.

## Not yet implemented
- Actual WebRTC peer connections and microphone audio transmission/reception.
- TURN server configuration for restrictive mobile networks.
- Secure invite tickets / private room authentication.
- Wiring the signaling client into the app's Join/Leave UI.
- Minecraft addon command integration.

## Deploy signaling server
1. Create a separate Cloudflare Worker project using the files in `cloudflare-signaling/`.
2. Deploy it with Wrangler. The first deployment applies the Durable Object migration.
3. Your WebSocket endpoint will be `wss://<your-worker-subdomain>.workers.dev/ws`.
4. Configure that endpoint in the Android app in the next integration step.

This is a prototype signaling endpoint, not a private production service. Anyone who knows its URL can attempt to join. Do not share it publicly until invite-ticket authentication is added.

## Android project notes
- Existing Firebase notification setup is preserved.
- Existing microphone service remains a mic-level test only.
- `RoomSignalingClient.kt` is a signaling client only; it does not open the microphone or transmit audio.
- No Gradle build was run.
- This ZIP is source code, not an APK.
