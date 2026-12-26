import type { PoolClient } from "pg";

type RosterPlayer = {
  id: number;
  teamName: string;
  playerName: string;
  battingOrder: number;
  role: "batter" | "all_rounder" | "bowler" | "wicket_keeper";
};

const DEMO_ROSTERS: Record<string, Array<Omit<RosterPlayer, "id" | "teamName">>> = {
  "Mumbai Meteors": [
    { playerName: "Aarav Sharma", battingOrder: 1, role: "batter" },
    { playerName: "Rohan Malik", battingOrder: 2, role: "batter" },
    { playerName: "Kabir Singh", battingOrder: 3, role: "batter" },
    { playerName: "Dev Arora", battingOrder: 4, role: "all_rounder" },
    { playerName: "Ishaan Rao", battingOrder: 5, role: "wicket_keeper" },
    { playerName: "Neil Kapoor", battingOrder: 6, role: "all_rounder" },
    { playerName: "Vihaan Mehta", battingOrder: 7, role: "bowler" },
    { playerName: "Karan Joshi", battingOrder: 8, role: "bowler" },
    { playerName: "Aditya Nair", battingOrder: 9, role: "bowler" },
    { playerName: "Samar Bhat", battingOrder: 10, role: "bowler" },
    { playerName: "Yuvraj Sen", battingOrder: 11, role: "bowler" }
  ],
  "Delhi Dynamos": [
    { playerName: "Arjun Verma", battingOrder: 1, role: "batter" },
    { playerName: "Vivaan Khanna", battingOrder: 2, role: "batter" },
    { playerName: "Reyansh Gill", battingOrder: 3, role: "batter" },
    { playerName: "Nirvaan Iyer", battingOrder: 4, role: "all_rounder" },
    { playerName: "Shaurya Das", battingOrder: 5, role: "wicket_keeper" },
    { playerName: "Rudra Bose", battingOrder: 6, role: "all_rounder" },
    { playerName: "Zain Khan", battingOrder: 7, role: "bowler" },
    { playerName: "Dhruv Sethi", battingOrder: 8, role: "bowler" },
    { playerName: "Om Patel", battingOrder: 9, role: "bowler" },
    { playerName: "Tarun Reddy", battingOrder: 10, role: "bowler" },
    { playerName: "Veer Sharma", battingOrder: 11, role: "bowler" }
  ]
};

export async function ensureDemoRoster(
  client: PoolClient,
  matchId: string,
  teamNames: string[]
): Promise<void> {
  for (const teamName of teamNames) {
    const roster = DEMO_ROSTERS[teamName];

    if (!roster) {
      throw new Error(`No deterministic roster is configured for ${teamName}.`);
    }

    for (const player of roster) {
      await client.query(
        `INSERT INTO match_players (
           match_id, team_name, player_name, batting_order, role
         )
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (match_id, team_name, batting_order) DO NOTHING`,
        [
          matchId,
          teamName,
          player.playerName,
          player.battingOrder,
          player.role
        ]
      );
    }
  }
}

export async function getTeamRoster(
  client: PoolClient,
  matchId: string,
  teamName: string
): Promise<RosterPlayer[]> {
  const result = await client.query(
    `SELECT id, team_name, player_name, batting_order, role
     FROM match_players
     WHERE match_id = $1 AND team_name = $2
     ORDER BY batting_order ASC`,
    [matchId, teamName]
  );

  return result.rows.map((row) => ({
    id: Number(row.id),
    teamName: row.team_name,
    playerName: row.player_name,
    battingOrder: Number(row.batting_order),
    role: row.role
  }));
}
