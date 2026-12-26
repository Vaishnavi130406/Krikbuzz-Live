import type { PoolClient } from "pg";
import { pool } from "../db/pool.js";
import { ensureDemoRoster } from "./demoRoster.js";

const DEMO_PREFIX = "demo-v";
const DEFAULT_HOME_TEAM = "Mumbai Meteors";
const DEFAULT_AWAY_TEAM = "Delhi Dynamos";

function demoCycleNumber(matchId: string): number {
  const match = /^demo-v(\d+)$/.exec(matchId);
  return match ? Number(match[1]) : 0;
}

async function createDemoCycleMatch(
  client: PoolClient,
  matchId: string
): Promise<void> {
  await client.query(
    `INSERT INTO matches (
       id, home_team, away_team, status, current_innings
     )
     VALUES ($1, $2, $3, 'live', 1)
     ON CONFLICT (id) DO NOTHING`,
    [matchId, DEFAULT_HOME_TEAM, DEFAULT_AWAY_TEAM]
  );

  await client.query(
    `INSERT INTO innings (
       match_id, innings_number, batting_team
     )
     VALUES ($1, 1, $2)
     ON CONFLICT (match_id, innings_number) DO NOTHING`,
    [matchId, DEFAULT_HOME_TEAM]
  );

  await ensureDemoRoster(
    client,
    matchId,
    [DEFAULT_HOME_TEAM, DEFAULT_AWAY_TEAM]
  );
}

export async function ensureActiveDemoMatch(): Promise<string> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('krikbuzz_demo_cycle'))"
    );

    const liveResult = await client.query(
      `SELECT id
       FROM matches
       WHERE id LIKE $1
         AND status = 'live'
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [`${DEMO_PREFIX}%`]
    );

    if (liveResult.rows.length > 0) {
      await client.query("COMMIT");
      return liveResult.rows[0].id as string;
    }

    const latestResult = await client.query(
      `SELECT id
       FROM matches
       WHERE id LIKE $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [`${DEMO_PREFIX}%`]
    );

    const latestCycle = latestResult.rows[0]
      ? demoCycleNumber(latestResult.rows[0].id)
      : 1;
    const nextMatchId = `${DEMO_PREFIX}${latestCycle + 1}`;

    await createDemoCycleMatch(client, nextMatchId);
    await client.query("COMMIT");

    return nextMatchId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
