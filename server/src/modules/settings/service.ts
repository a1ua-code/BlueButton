// System settings that admins can change without a code change (SRS FR-16, NFR-10). OWNER: A
//
//   const s = await getSettings();   // { timeZone: "Asia/Seoul", ... }
//
// Values are stored in the `settings` table; anything not stored uses the default below.
// To add a setting: add it to the schema + defaults here, and to the admin Settings tab.
import { z } from "zod";
import { db, settings } from "../../db";

export const settingsSchema = z.object({
  /** IANA time zone used to display all times (NFR-10). */
  timeZone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone. Use a name like Asia/Seoul."),
  /** Notice shown at the top of every page, e.g. planned maintenance. Empty = none. */
  announcement: z.string().trim().max(200),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = {
  timeZone: "Asia/Seoul",
  announcement: "",
};

let cache: Settings | undefined;

export async function getSettings(): Promise<Settings> {
  if (cache) return cache;
  const rows = await db.select().from(settings);
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  cache = settingsSchema.parse({ ...DEFAULT_SETTINGS, ...stored });
  return cache;
}

export async function updateSettings(changes: Partial<Settings>): Promise<Settings> {
  const next = settingsSchema.parse({ ...(await getSettings()), ...changes });
  for (const key of Object.keys(changes) as (keyof Settings)[]) {
    const value = next[key];
    await db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  }
  cache = next;
  return next;
}
