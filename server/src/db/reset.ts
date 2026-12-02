// Deletes EVERYTHING in your local database (used by `npm run db:reset`, which then
// re-runs migrations and the seed). Never point this at a shared or production database.
import { pool } from "./index";

// Safety: refuse to wipe anything that isn't on this computer unless explicitly confirmed,
// e.g. the shared Neon database. To really wipe it: set CONFIRM_RESET=yes for that one command.
const url = process.env.DATABASE_URL ?? "";
const isLocal = /@(localhost|127\.0\.0\.1|db)(:|\/)/.test(url);
if (!isLocal && process.env.CONFIRM_RESET !== "yes") {
  console.error(
    "Refusing to wipe a non-local database (" + url.replace(/\/\/[^@]*@/, "//***@") + ").\n" +
      "This would delete the data for everyone using it. If you really mean it, run with CONFIRM_RESET=yes.",
  );
  process.exit(1);
}

await pool.query("DROP SCHEMA IF EXISTS public CASCADE");
await pool.query("DROP SCHEMA IF EXISTS drizzle CASCADE"); // migration history
await pool.query("CREATE SCHEMA public");
console.log("Database wiped.");
await pool.end();
