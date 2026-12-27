import { db } from "./db";
import { createApp } from "./app";

const port = Number(process.env.PORT || 3000);
let server: ReturnType<typeof Bun.serve>;

const app = createApp(db, {
  adminToken: process.env.CONTROL_PLANE_ADMIN_TOKEN || "",
  getClientIp: (request) => server.requestIP(request)?.address || "unknown"
});

server = Bun.serve({ port, fetch: app });
console.log(`Voice-for-bedrock control plane listening on port ${server.port}`);
