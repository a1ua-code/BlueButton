// Entry point: starts the HTTP server (REST API + Socket.IO chat on the same port).
import { createServer } from "node:http";
import { createApp } from "./app";
import { config } from "./config";
import { pool } from "./db";
import { registerActivityListeners } from "./modules/analytics/track";
import { registerEmailNotifications } from "./modules/email/notifications";
import { emailMode } from "./modules/email/service";
import { initChatSocket } from "./modules/chat/socket";
import { registerInAppNotifications } from "./modules/notifications/listeners";

async function main() {
  await pool.query("SELECT 1"); // fail fast with a clear message if the database is not running

  const httpServer = createServer(createApp());
  initChatSocket(httpServer);
  registerActivityListeners();
  registerEmailNotifications();
  registerInAppNotifications();

  httpServer.listen(config.port, () => {
    console.log(`API ready on http://localhost:${config.port}  (health check: /api/health)`);
    if (emailMode() === "console") {
      console.log("Emails: development mode - they are printed here instead of being sent (set SMTP_* in server/.env to send).");
    }
  });
}

main().catch((err) => {
  console.error("\nCould not start the server.");
  console.error("Is the database running? Try `npm run db:up` from the project root.\n");
  console.error(err);
  process.exit(1);
});
