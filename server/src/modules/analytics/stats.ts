// Statistics for the admin dashboard (SRS FR-137 to FR-146). OWNER: A
//
// Definitions (from the SRS glossary / SDD):
//  - matched party: start time has passed, not cancelled, at least 2 members
//  - match rate: matched parties / parties whose start time has passed
//  - fill rate: parties that ever became FULL / parties created
//  - time to closing: first time a party became FULL or CLOSED minus its creation time
//  - cancellation share: cancelled parties / parties created
//  - no-show rate: participants marked no-show (B's attendance feature) / participants of
//    parties that already started
// All numbers cover parties CREATED in the chosen window (default: last 30 days).
import { sql } from "drizzle-orm";
import { db } from "../../db";

type Row = Record<string, unknown>;
async function rows<T = Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}
const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const ratio = (a: number, b: number) => (b === 0 ? null : a / b);

/** Live numbers for the dashboard (FR-137). */
export async function overview() {
  const [r] = await rows(sql`
    SELECT
      (SELECT count(*) FROM users WHERE status = 'ACTIVE')                                   AS active_users,
      (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days'
                                    AND status <> 'DELETED')                                  AS new_users_7d,
      (SELECT count(DISTINCT user_id) FROM activity_log
         WHERE user_id IS NOT NULL AND created_at > now() - interval '24 hours')              AS active_users_24h,
      (SELECT count(*) FROM parties WHERE status = 'RECRUITING' AND start_at > now()
                                      AND hidden_by_admin_at IS NULL)                         AS recruiting,
      (SELECT count(*) FROM parties WHERE status = 'FULL' AND start_at > now())               AS full_upcoming,
      (SELECT count(*) FROM parties WHERE status <> 'CANCELLED' AND start_at > now()
                                      AND start_at < now() + interval '24 hours')             AS starting_24h,
      (SELECT count(*) FROM activity_log WHERE event_type = 'member.joined'
                                           AND created_at > now() - interval '24 hours')      AS joins_24h,
      (SELECT count(*) FROM messages WHERE created_at > now() - interval '24 hours')          AS messages_24h,
      (SELECT count(*) FROM reports WHERE status = 'OPEN')                                    AS open_reports
  `);
  return {
    activeUsers: num(r.active_users),
    newUsers7d: num(r.new_users_7d),
    activeUsers24h: num(r.active_users_24h),
    recruitingParties: num(r.recruiting),
    fullUpcomingParties: num(r.full_upcoming),
    startingIn24h: num(r.starting_24h),
    joins24h: num(r.joins_24h),
    messages24h: num(r.messages_24h),
    openReports: num(r.open_reports),
  };
}

/** Matching quality (FR-142 to FR-146) for parties created in the last `days` days. */
export async function matching(days: number) {
  const since = sql`now() - make_interval(days => ${days})`;

  const [base] = await rows(sql`
    SELECT
      count(*)                                                                       AS created,
      count(*) FILTER (WHERE start_at <= now())                                      AS started,
      count(*) FILTER (WHERE start_at <= now() AND status <> 'CANCELLED'
                         AND member_count >= 2)                                      AS matched,
      count(*) FILTER (WHERE status = 'CANCELLED')                                   AS cancelled,
      count(*) FILTER (WHERE status = 'FULL' OR EXISTS (
          SELECT 1 FROM activity_log a WHERE a.party_id = p.id
            AND a.event_type = 'party.status_changed' AND a.meta->>'to' = 'FULL'))   AS filled
    FROM parties p
    WHERE p.created_at >= ${since}
  `);

  const [closing] = await rows(sql`
    SELECT avg(extract(epoch FROM first_close - created_at)) / 3600 AS avg_hours, count(*) AS n
    FROM (
      SELECT p.created_at, min(a.created_at) AS first_close
      FROM parties p
      JOIN activity_log a ON a.party_id = p.id
       AND a.event_type = 'party.status_changed' AND a.meta->>'to' IN ('FULL', 'CLOSED')
      WHERE p.created_at >= ${since}
      GROUP BY p.id
    ) t
  `);

  const [noShow] = await rows(sql`
    SELECT
      (SELECT count(*) FROM party_members m JOIN parties p ON p.id = m.party_id
         WHERE m.no_show AND p.created_at >= ${since})                              AS no_shows,
      (SELECT count(*) FROM party_members m JOIN parties p ON p.id = m.party_id
         WHERE m.role = 'PARTICIPANT' AND m.state = 'ACTIVE' AND p.start_at <= now()
           AND p.status <> 'CANCELLED' AND p.created_at >= ${since})               AS participants
  `);

  const popular = await rows<{ game: string; parties: string; players: string }>(sql`
    SELECT game_name AS game, count(*) AS parties, sum(member_count) AS players
    FROM parties
    WHERE created_at >= ${since} AND status <> 'CANCELLED'
    GROUP BY game_name
    ORDER BY count(*) DESC, sum(member_count) DESC
    LIMIT 5
  `);

  const created = num(base.created);
  const started = num(base.started);
  return {
    days,
    partiesCreated: created,
    partiesStarted: started,
    matchRate: ratio(num(base.matched), started), //            FR-142
    fillRate: ratio(num(base.filled), created), //              FR-143
    avgHoursToClosing: closing.avg_hours === null ? null : Number(closing.avg_hours), // FR-146
    closedOrFilledCount: num(closing.n),
    cancellationShare: ratio(num(base.cancelled), created), //  FR-144
    noShowRate: ratio(num(noShow.no_shows), num(noShow.participants)), // FR-145
    popularGames: popular.map((g) => ({
      game: g.game,
      parties: num(g.parties),
      players: num(g.players),
    })),
  };
}

/** One user's recent activity (FR-138). */
export async function userActivity(userId: string) {
  return rows<{
    id: number;
    event_type: string;
    party_id: string | null;
    party_title: string | null;
    meta: unknown;
    created_at: Date;
  }>(sql`
    SELECT a.id, a.event_type, a.party_id, p.title AS party_title, a.meta, a.created_at
    FROM activity_log a
    LEFT JOIN parties p ON p.id = a.party_id
    WHERE a.user_id = ${userId}
    ORDER BY a.created_at DESC
    LIMIT 100
  `).then((list) =>
    list.map((a) => ({
      id: a.id,
      eventType: a.event_type,
      partyId: a.party_id,
      partyTitle: a.party_title,
      meta: a.meta,
      createdAt: a.created_at,
    })),
  );
}

/**
 * Accounts worth a closer look (FR-141). Rules (proposed, see SDD decisions):
 *  - 3 or more open reports against the user
 *  - 3 or more no-shows in the last 30 days
 *  - 5 or more parties created within the last hour
 */
export async function flaggedUsers() {
  const list = await rows<{
    id: string;
    nickname: string;
    status: string;
    open_reports: string;
    no_shows_30d: string;
    parties_last_hour: string;
  }>(sql`
    SELECT u.id, u.nickname, u.status,
      (SELECT count(*) FROM reports r
         WHERE r.status = 'OPEN' AND r.target_type = 'USER' AND r.target_id = u.id::text)       AS open_reports,
      (SELECT count(*) FROM attendance_incidents i
         WHERE i.user_id = u.id AND i.type = 'NO_SHOW' AND i.revoked_at IS NULL
           AND i.occurred_at > now() - interval '30 days')                                    AS no_shows_30d,
      (SELECT count(*) FROM parties p
         WHERE p.host_id = u.id AND p.created_at > now() - interval '1 hour')                 AS parties_last_hour
    FROM users u
    WHERE u.status <> 'DELETED'
  `);
  return list
    .map((u) => {
      const reasons: string[] = [];
      if (num(u.open_reports) >= 3) reasons.push(`${num(u.open_reports)} open reports`);
      if (num(u.no_shows_30d) >= 3) reasons.push(`${num(u.no_shows_30d)} no-shows in 30 days`);
      if (num(u.parties_last_hour) >= 5)
        reasons.push(`${num(u.parties_last_hour)} parties created in the last hour`);
      return { id: u.id, nickname: u.nickname, status: u.status, reasons };
    })
    .filter((u) => u.reasons.length > 0);
}
