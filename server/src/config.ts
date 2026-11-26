// Reads settings from server/.env. Import `config` instead of using process.env directly.
import "dotenv/config";

export const config = {
  databaseUrl:
    process.env.DATABASE_URL ?? "postgresql://bluebutton:bluebutton@localhost:5433/bluebutton",
  port: Number(process.env.PORT ?? 4000),
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:5173",
  isProduction: process.env.NODE_ENV === "production",

  /** How long a login lasts. */
  sessionDays: 7,
  /** FR-19: lock an account after this many wrong passwords in a row ... */
  maxFailedLogins: 5,
  /** ... for this many minutes. */
  lockMinutes: 15,
  /** Where uploaded chat images and receipts are saved (served at /uploads). */
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  /** FR-97: largest image a user may upload. */
  maxImageBytes: 5 * 1024 * 1024,
  /** Display time zone (NFR-10). */
  timeZone: "Asia/Seoul",
};
