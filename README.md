# Voice Chat for Minecraft Bedrock

Stage 2: simplified device setup and the single shared Main Voice Room screen.

## Current behavior
- Device setup asks for the player's exact Minecraft gamertag only.
- Saving subscribes this device to the matching Firebase topic.
- Notification taps open the app and show the Main Voice Room screen.
- Host password and Host/Quick Settings controls are removed from the app manifest and UI.

## Not implemented yet
- WebRTC audio sending/receiving and room signaling.
- Real room membership/presence and the six-player server-side limit.
- Minecraft addon-to-Cloudflare join integration.

The current microphone service is only a microphone-level test; it is not group voice chat.
