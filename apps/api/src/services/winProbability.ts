import { pool } from "../db/pool.js";

export type WinProbability = {
  home: number;
  away: number;
  estimate: "deterministic";
  explanation: string;
};

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export async function getWinProbability(
  matchId: string
): Promise<WinProbability | null> {
  const matchResult = await pool.query(
    `SELECT id, home_team, away_team, current_innings
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  if (matchResult.rows.length === 0) {
    return null;
  }

  const match = matchResult.rows[0];
  const inningsResult = await pool.query(
    `SELECT innings_number, batting_team, total_runs, wickets, legal_balls
     FROM innings
     WHERE match_id = $1
     ORDER BY innings_number ASC`,
    [matchId]
  );

  const current = inningsResult.rows.find(
    (row) => Number(row.innings_number) === Number(match.current_innings)
  );

  if (!current) {
    return {
      home: 50,
      away: 50,
      estimate: "deterministic",
      explanation:
        "A deterministic estimate is unavailable because the current innings is missing."
    };
  }

  const runs = Number(current.total_runs);
  const wickets = Number(current.wickets);
  const legalBalls = Number(current.legal_balls);
  const ballsRemaining = Math.max(0, 120 - legalBalls);
  const currentRunRate = legalBalls > 0
    ? runs / (legalBalls / 6)
    : 0;
  const projectedRuns =
    runs + currentRunRate * (ballsRemaining / 6);
  const battingIsHome = current.batting_team === match.home_team;
  let battingProbability = 50;

  if (Number(match.current_innings) === 1) {
    battingProbability =
      50 +
      (projectedRuns - 165) * 0.25 +
      (10 - wickets) * 0.45;
  } else {
    const firstInnings = inningsResult.rows.find(
      (row) => Number(row.innings_number) === 1
    );
    const target = firstInnings
      ? Number(firstInnings.total_runs) + 1
      : null;

    if (target !== null) {
      const runsNeeded = Math.max(0, target - runs);
      const requiredRunRate = ballsRemaining > 0
        ? (runsNeeded / (ballsRemaining / 6))
        : runsNeeded > 0
          ? 99
          : 0;
      const runRateGap = currentRunRate - requiredRunRate;
      battingProbability =
        50 +
        runRateGap * 3 +
        (10 - wickets) * 1.25;
    }
  }

  battingProbability = clamp(battingProbability, 10, 90);
  const homeProbability = battingIsHome
    ? battingProbability
    : 100 - battingProbability;

  return {
    home: Number(homeProbability.toFixed(1)),
    away: Number((100 - homeProbability).toFixed(1)),
    estimate: "deterministic",
    explanation:
      "Transparent estimate using score, wickets, overs remaining and target when available. It is not an official prediction or a trained historical model."
  };
}
