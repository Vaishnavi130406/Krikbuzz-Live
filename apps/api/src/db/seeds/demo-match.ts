import { pool } from "../pool.js";
import { ensureDemoRoster } from "../../services/demoRoster.js";

async function seedDemoMatch() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      INSERT INTO matches (
        id, home_team, away_team, status, current_innings
      )
      VALUES (
        'demo-v2', 'Mumbai Meteors', 'Delhi Dynamos', 'live', 1
      )
      ON CONFLICT (id) DO NOTHING
    `);

    await client.query(`
      INSERT INTO innings (
        match_id, innings_number, batting_team
      )
      VALUES ('demo-v2', 1, 'Mumbai Meteors')
      ON CONFLICT (match_id, innings_number) DO NOTHING
    `);

    await ensureDemoRoster(
      client,
      "demo",
      ["Mumbai Meteors", "Delhi Dynamos"]
    );

    const match = await client.query(
      "SELECT id, home_team, away_team, status, current_innings FROM matches WHERE id = 'demo-v2'"
    );

    const innings = await client.query(
      `SELECT match_id, innings_number, batting_team,
              total_runs, wickets, legal_balls
       FROM innings
       WHERE match_id = 'demo-v2'
       ORDER BY innings_number`
    );

    await client.query("COMMIT");

    console.log("Demo match initialized:");
    console.table(match.rows);
    console.table(innings.rows);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seedDemoMatch().catch((error) => {
  console.error("Demo match initialization failed:", error.message);
  process.exitCode = 1;
});
