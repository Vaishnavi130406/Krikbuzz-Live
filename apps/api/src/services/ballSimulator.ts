
import type { PoolClient } from "pg";
import { pool } from "../db/pool.js";
import {
  ensureDemoRoster,
  getTeamRoster
} from "./demoRoster.js";
import { ensureActiveDemoMatch } from "./demoCycle.js";

export type SimulatedBall = {
  matchId: string;
  seq: number;
  inningsNumber: number;
  overNumber: number;
  ballInOver: number;
  legalDelivery: boolean;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  wicket: boolean;
  commentary: string;
  createdAt: string;
  strikerId?: number;
  nonStrikerId?: number;
  bowlerId?: number;
  dismissedPlayerId?: number;
  dismissalKind?: string;
  shotX?: number;
  shotY?: number;
  extraKind?: string;
  byes?: number;
  legByes?: number;
  wides?: number;
  noBalls?: number;
  penaltyRuns?: number;
};

type BallOutcome = {
  legalDelivery: boolean;
  batterRuns: number;
  extras: number;
  totalRuns: number;
  wicket: boolean;
  extraKind?: "wide" | "no_ball";
  byes: number;
  legByes: number;
  wides: number;
  noBalls: number;
  penaltyRuns: number;
  dismissalKind?: "bowled" | "caught" | "lbw" | "run_out" | "stumped" | "hit_wicket";
  shotX?: number;
  shotY?: number;
};

type InningsState = {
  strikerId: number | null;
  nonStrikerId: number | null;
  currentBowlerId: number | null;
  nextBatterOrder: number;
};

function randomInt(max: number): number {
  return Math.floor(Math.random() * max);
}

export function createOutcome(
  seq: number,
  consecutiveIllegalDeliveries: number
): BallOutcome {
  if (
    consecutiveIllegalDeliveries < 2 &&
    Math.random() < 0.08
  ) {
    const isNoBall = Math.random() < 0.35;

    return {
      legalDelivery: false,
      batterRuns: 0,
      extras: 1,
      totalRuns: 1,
      wicket: false,
      extraKind: isNoBall ? "no_ball" : "wide",
      byes: 0,
      legByes: 0,
      wides: isNoBall ? 0 : 1,
      noBalls: isNoBall ? 1 : 0,
      penaltyRuns: 0
    };
  }

  const outcomes = [0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6];
  const batterRuns = outcomes[randomInt(outcomes.length)] ?? 0;
  const wicket = Math.random() < 0.035;
  const dismissalKinds: Array<NonNullable<BallOutcome["dismissalKind"]>> = [
    "bowled",
    "caught",
    "lbw",
    "run_out",
    "stumped",
    "hit_wicket"
  ];

  let shotX: number | undefined;
  let shotY: number | undefined;

  if (batterRuns > 0) {
    const angle = ((seq * 137) % 360) * (Math.PI / 180);
    const radius = 22 + (seq % 18);
    shotX = Math.round((50 + Math.cos(angle) * radius) * 100) / 100;
    shotY = Math.round((50 + Math.sin(angle) * radius) * 100) / 100;
  }

  return {
    legalDelivery: true,
    batterRuns: wicket ? 0 : batterRuns,
    extras: 0,
    totalRuns: wicket ? 0 : batterRuns,
    wicket,
    byes: 0,
    legByes: 0,
    wides: 0,
    noBalls: 0,
    penaltyRuns: 0,
    dismissalKind: wicket
      ? dismissalKinds[seq % dismissalKinds.length]
      : undefined,
    shotX,
    shotY
  };
}

function createCommentary(
  outcome: BallOutcome,
  overNumber: number,
  ballInOver: number
): string {
  const delivery = `${overNumber + 1}.${ballInOver}`;

  if (outcome.wicket) {
    return `WICKET! A batter is dismissed at ${delivery}.`;
  }

  if (!outcome.legalDelivery) {
    const extraName = outcome.extraKind === "no_ball" ? "No-ball" : "Wide";
    return `${extraName} at ${delivery}. The legal-ball count remains unchanged.`;
  }

  if (outcome.batterRuns === 6) {
    return `SIX! The batter clears the boundary at ${delivery}.`;
  }

  if (outcome.batterRuns === 4) {
    return `FOUR! The batter finds the boundary at ${delivery}.`;
  }

  if (outcome.totalRuns === 0) {
    return `Dot ball at ${delivery}. No runs scored.`;
  }

  return `${outcome.totalRuns} run${outcome.totalRuns === 1 ? "" : "s"} taken at ${delivery}.`;
}

async function initializeInningsState(
  client: PoolClient,
  matchId: string,
  inningsNumber: number,
  battingTeam: string,
  bowlingTeam: string
): Promise<InningsState> {
  await ensureDemoRoster(client, matchId, [battingTeam, bowlingTeam]);

  const inningsResult = await client.query(
    `SELECT striker_id, non_striker_id, current_bowler_id, next_batter_order
     FROM innings
     WHERE match_id = $1 AND innings_number = $2
     FOR UPDATE`,
    [matchId, inningsNumber]
  );

  const current = inningsResult.rows[0];

  if (!current) {
    throw new Error("Innings state was not found.");
  }

  const battingRoster = await getTeamRoster(client, matchId, battingTeam);
  const bowlingRoster = await getTeamRoster(client, matchId, bowlingTeam);
  const opener = battingRoster.find((player) => player.battingOrder === 1);
  const nonStriker = battingRoster.find((player) => player.battingOrder === 2);
  const openingBowler = bowlingRoster.find(
    (player) => player.role === "bowler" || player.role === "all_rounder"
  );

  if (!opener || !nonStriker || !openingBowler) {
    throw new Error("The demo roster is incomplete.");
  }

  const state: InningsState = {
    strikerId: current.striker_id === null
      ? opener.id
      : Number(current.striker_id),
    nonStrikerId: current.non_striker_id === null
      ? nonStriker.id
      : Number(current.non_striker_id),
    currentBowlerId: current.current_bowler_id === null
      ? openingBowler.id
      : Number(current.current_bowler_id),
    nextBatterOrder: Number(current.next_batter_order ?? 3)
  };

  await client.query(
    `UPDATE innings
     SET striker_id = $1,
         non_striker_id = $2,
         current_bowler_id = $3,
         next_batter_order = $4
     WHERE match_id = $5 AND innings_number = $6`,
    [
      state.strikerId,
      state.nonStrikerId,
      state.currentBowlerId,
      state.nextBatterOrder,
      matchId,
      inningsNumber
    ]
  );

  return state;
}

async function insertEvent(
  client: PoolClient,
  matchId: string,
  inningsNumber: number,
  eventType: "innings_start" | "innings_end" | "wicket" | "boundary" | "milestone" | "over_complete" | "partnership" | "match_result",
  title: string,
  description: string,
  eventKey: string,
  ballSeq?: number
): Promise<void> {
  await client.query(
    `INSERT INTO match_events (
       match_id, innings_number, ball_seq, event_type,
       title, description, event_key
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT DO NOTHING`,
    [
      matchId,
      inningsNumber,
      ballSeq ?? null,
      eventType,
      title,
      description,
      eventKey
    ]
  );
}

async function selectNextBowler(
  client: PoolClient,
  matchId: string,
  bowlingTeam: string,
  currentBowlerId: number
): Promise<number> {
  const roster = await getTeamRoster(client, matchId, bowlingTeam);
  const bowlers = roster.filter(
    (player) => player.role === "bowler" || player.role === "all_rounder"
  );

  if (bowlers.length === 0) {
    throw new Error("The bowling team has no configured bowler.");
  }

  const currentIndex = bowlers.findIndex(
    (player) => player.id === currentBowlerId
  );
  const nextIndex = currentIndex < 0
    ? 0
    : (currentIndex + 1) % bowlers.length;

  return bowlers[nextIndex]!.id;
}

async function scorePredictions(
  client: PoolClient,
  matchId: string,
  inningsNumber: number,
  overNumber: number
): Promise<void> {
  const overRunsResult = await client.query(
    `SELECT COALESCE(SUM(total_runs), 0) AS total_runs
     FROM balls
     WHERE match_id = $1
       AND innings_number = $2
       AND over_number = $3`,
    [matchId, inningsNumber, overNumber]
  );

  const overRuns = Number(overRunsResult.rows[0].total_runs);
  const actualBucket =
    overRuns <= 5 ? "0-5" :
    overRuns <= 10 ? "6-10" :
    "11+";

  await client.query(
    `UPDATE predictions
     SET points = CASE
       WHEN bucket = $4 THEN 10
       WHEN (
         (bucket = '0-5' AND $4 = '6-10') OR
         (bucket = '6-10' AND $4 IN ('0-5', '11+')) OR
         (bucket = '11+' AND $4 = '6-10')
       ) THEN 3
       ELSE 0
     END,
     scored = TRUE
     WHERE match_id = $1
       AND innings_number = $2
       AND over_number = $3
       AND scored = FALSE`,
    [matchId, inningsNumber, overNumber, actualBucket]
  );
}

export async function simulateOneBall(
  matchId: string
): Promise<SimulatedBall | null> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const matchResult = await client.query(
      `SELECT id, current_innings, status, home_team, away_team
       FROM matches
       WHERE id = $1
       FOR UPDATE`,
      [matchId]
    );

    const match = matchResult.rows[0];

    if (!match || (match.status !== "live" && match.status !== "completed")) {
      await client.query("ROLLBACK");
      return null;
    }

    await ensureDemoRoster(
      client,
      matchId,
      [match.home_team, match.away_team]
    );

    const inningsResult = await client.query(
      `SELECT innings_number, batting_team, total_runs, wickets, legal_balls,
              striker_id, non_striker_id, current_bowler_id, next_batter_order
       FROM innings
       WHERE match_id = $1 AND innings_number = $2
       FOR UPDATE`,
      [matchId, match.current_innings]
    );

    const innings = inningsResult.rows[0];

    if (!innings) {
      throw new Error("Current innings was not found.");
    }

    const currentInnings = Number(match.current_innings);
    let target: number | null = null;

    if (currentInnings === 2) {
      const firstInningsResult = await client.query(
        `SELECT total_runs
         FROM innings
         WHERE match_id = $1 AND innings_number = 1
         FOR SHARE`,
        [matchId]
      );

      target = firstInningsResult.rows[0]
        ? Number(firstInningsResult.rows[0].total_runs) + 1
        : null;
    }

    const inningsFinished =
      Number(innings.legal_balls) >= 120 ||
      Number(innings.wickets) >= 10 ||
      (target !== null && Number(innings.total_runs) >= target);

    if (inningsFinished) {
      // Settle predictions for the final over, including an innings
      // that ended early because of wickets or a successful chase.
      const finalOverResult = await client.query(
        `SELECT MAX(over_number) AS over_number
         FROM balls
         WHERE match_id = $1
           AND innings_number = $2`,
        [matchId, currentInnings]
      );

      const finalOverNumber = finalOverResult.rows[0]?.over_number;

      if (finalOverNumber !== null && finalOverNumber !== undefined) {
        await scorePredictions(
          client,
          matchId,
          currentInnings,
          Number(finalOverNumber)
        );
      }

      await insertEvent(
        client,
        matchId,
        currentInnings,
        "innings_end",
        "Innings complete",
        `${innings.batting_team} completed their innings.`,
        `innings-end-${currentInnings}`
      );

      if (currentInnings >= 2) {
        const firstInningsResult = await client.query(
          `SELECT batting_team, total_runs
           FROM innings
           WHERE match_id = $1 AND innings_number = 1
           FOR SHARE`,
          [matchId]
        );
        const firstInnings = firstInningsResult.rows[0];
        const firstRuns = firstInnings
          ? Number(firstInnings.total_runs)
          : 0;
        const secondRuns = Number(innings.total_runs);
        const secondWickets = Number(innings.wickets);
        const result = calculateMatchResult(
          firstInnings?.batting_team ?? match.home_team,
          innings.batting_team,
          firstRuns,
          secondRuns,
          secondWickets
        );

        await client.query(
          `UPDATE matches
           SET status = 'completed',
               result = $2,
               completed_at = NOW()
           WHERE id = $1`,
          [matchId, result]
        );

        await insertEvent(
          client,
          matchId,
          currentInnings,
          "match_result",
          "Match result",
          result,
          `match-result-${currentInnings}`
        );

        await client.query("COMMIT");
        return null;
      }

      const nextBattingTeam =
        innings.batting_team === match.home_team
          ? match.away_team
          : match.home_team;

      await client.query(
        `INSERT INTO innings (
           match_id, innings_number, batting_team
         )
         VALUES ($1, $2, $3)
         ON CONFLICT (match_id, innings_number) DO NOTHING`,
        [matchId, currentInnings + 1, nextBattingTeam]
      );

      await initializeInningsState(
        client,
        matchId,
        currentInnings + 1,
        nextBattingTeam,
        innings.batting_team
      );

      await client.query(
        `UPDATE matches
         SET current_innings = $2, status = 'live'
         WHERE id = $1`,
        [matchId, currentInnings + 1]
      );

      await insertEvent(
        client,
        matchId,
        currentInnings + 1,
        "innings_start",
        "Innings start",
        `${nextBattingTeam} begin their chase.`,
        `innings-start-${currentInnings + 1}`
      );

      await client.query("COMMIT");
      return null;
    }

    if (match.status === "completed") {
      await client.query("ROLLBACK");
      return null;
    }

    const bowlingTeam =
      innings.batting_team === match.home_team
        ? match.away_team
        : match.home_team;

    const state = await initializeInningsState(
      client,
      matchId,
      currentInnings,
      innings.batting_team,
      bowlingTeam
    );

    await insertEvent(
      client,
      matchId,
      currentInnings,
      "innings_start",
      "Innings start",
      `${innings.batting_team} began their innings.`,
      `innings-start-${currentInnings}`
    );

    if (!state.strikerId || !state.nonStrikerId || !state.currentBowlerId) {
      throw new Error("The innings player state is incomplete.");
    }

    const seqResult = await client.query(
      "SELECT COALESCE(MAX(seq), 0) AS last_seq FROM balls WHERE match_id = $1",
      [matchId]
    );

    const seq = Number(seqResult.rows[0].last_seq) + 1;
    const legalBalls = Number(innings.legal_balls);
    const overNumber = Math.floor(legalBalls / 6);
    const countResult = await client.query(
      `SELECT COUNT(*) AS deliveries
       FROM balls
       WHERE match_id = $1
         AND innings_number = $2
         AND over_number = $3
         AND legal_delivery = TRUE`,
      [matchId, currentInnings, overNumber]
    );

    const ballInOver = Number(countResult.rows[0].deliveries) + 1;
    const recentDeliveryResult = await client.query(
      `SELECT legal_delivery
       FROM balls
       WHERE match_id = $1 AND innings_number = $2
       ORDER BY seq DESC
       LIMIT 4`,
      [matchId, currentInnings]
    );
    let consecutiveIllegalDeliveries = 0;

    for (const row of recentDeliveryResult.rows) {
      if (row.legal_delivery) break;
      consecutiveIllegalDeliveries += 1;
    }

    const outcome = createOutcome(seq, consecutiveIllegalDeliveries);
    const commentary = createCommentary(outcome, overNumber, ballInOver);
    const ballBowlerId = state.currentBowlerId;
    const dismissedPlayerId = outcome.wicket
      ? state.strikerId
      : undefined;

    const insertResult = await client.query(
      `INSERT INTO balls (
        match_id, innings_number, seq, over_number, ball_in_over,
        legal_delivery, batter_runs, extras, total_runs, wicket,
        commentary, striker_id, non_striker_id, bowler_id,
        dismissed_player_id, dismissal_kind, shot_x, shot_y,
        extra_kind, byes, leg_byes, wides, no_balls, penalty_runs
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17, $18,
        $19, $20, $21, $22, $23, $24
      )
      RETURNING created_at`,
      [
        matchId,
        currentInnings,
        seq,
        overNumber,
        ballInOver,
        outcome.legalDelivery,
        outcome.batterRuns,
        outcome.extras,
        outcome.totalRuns,
        outcome.wicket,
        commentary,
        state.strikerId,
        state.nonStrikerId,
        state.currentBowlerId,
        dismissedPlayerId ?? null,
        outcome.dismissalKind ?? null,
        outcome.shotX ?? null,
        outcome.shotY ?? null,
        outcome.extraKind ?? null,
        outcome.byes,
        outcome.legByes,
        outcome.wides,
        outcome.noBalls,
        outcome.penaltyRuns
      ]
    );

    let strikerId: number | null = state.strikerId;
    let nonStrikerId: number | null = state.nonStrikerId;
    let nextBatterOrder = state.nextBatterOrder;

    if (outcome.wicket) {
      const battingRoster = await getTeamRoster(
        client,
        matchId,
        innings.batting_team
      );
      const nextBatter = battingRoster.find(
        (player) => player.battingOrder === nextBatterOrder
      );

      strikerId = nextBatter?.id ?? null;
      nextBatterOrder = nextBatter ? nextBatterOrder + 1 : 12;
    } else if (outcome.legalDelivery && outcome.batterRuns % 2 === 1) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
    }

    const updatedLegalBalls =
      legalBalls + (outcome.legalDelivery ? 1 : 0);

    if (updatedLegalBalls > 0 && updatedLegalBalls % 6 === 0) {
      [strikerId, nonStrikerId] = [nonStrikerId, strikerId];
      const nextBowler = await selectNextBowler(
        client,
        matchId,
        bowlingTeam,
        state.currentBowlerId
      );

      state.currentBowlerId = nextBowler;
    }

    await client.query(
      `UPDATE innings
       SET total_runs = total_runs + $1,
           wickets = wickets + $2,
           legal_balls = legal_balls + $3,
           striker_id = $4,
           non_striker_id = $5,
           current_bowler_id = $6,
           next_batter_order = $7
       WHERE match_id = $8 AND innings_number = $9`,
      [
        outcome.totalRuns,
        outcome.wicket ? 1 : 0,
        outcome.legalDelivery ? 1 : 0,
        strikerId,
        nonStrikerId,
        state.currentBowlerId,
        nextBatterOrder,
        matchId,
        currentInnings
      ]
    );

    if (outcome.wicket) {
      await insertEvent(
        client,
        matchId,
        currentInnings,
        "wicket",
        "Wicket",
        `${outcome.dismissalKind ?? "Dismissal"} at ${overNumber + 1}.${ballInOver}.`,
        `wicket-${seq}`,
        seq
      );
    }

    if (outcome.batterRuns === 4 || outcome.batterRuns === 6) {
      await insertEvent(
        client,
        matchId,
        currentInnings,
        "boundary",
        outcome.batterRuns === 6 ? "Six" : "Four",
        `${outcome.batterRuns} runs scored at ${overNumber + 1}.${ballInOver}.`,
        `boundary-${seq}`,
        seq
      );
    }

    const runsBefore = Number(innings.total_runs);
    const runsAfter = runsBefore + outcome.totalRuns;

    for (const threshold of [50, 100, 150]) {
      if (runsBefore < threshold && runsAfter >= threshold) {
        await insertEvent(
          client,
          matchId,
          currentInnings,
          "milestone",
          `${threshold} runs`,
          `${innings.batting_team} reached ${threshold} runs.`,
          `team-milestone-${currentInnings}-${threshold}`,
          seq
        );
      }
    }

    if (updatedLegalBalls > 0 && updatedLegalBalls % 6 === 0) {
      await insertEvent(
        client,
        matchId,
        currentInnings,
        "over_complete",
        "Over complete",
        `Over ${overNumber + 1} has been completed.`,
        `over-${currentInnings}-${overNumber + 1}`,
        seq
      );

      await scorePredictions(
        client,
        matchId,
        currentInnings,
        overNumber
      );
    }

    if (!outcome.wicket) {
      const lastWicketResult = await client.query(
        `SELECT COALESCE(MAX(seq), 0) AS last_wicket
         FROM balls
         WHERE match_id = $1
           AND innings_number = $2
           AND wicket = TRUE`,
        [matchId, currentInnings]
      );
      const partnershipResult = await client.query(
        `SELECT COALESCE(SUM(total_runs), 0) AS runs
         FROM balls
         WHERE match_id = $1
           AND innings_number = $2
           AND seq > $3
           AND striker_id IN ($4, $5)
           AND non_striker_id IN ($4, $5)`,
        [
          matchId,
          currentInnings,
          Number(lastWicketResult.rows[0].last_wicket),
          state.strikerId,
          state.nonStrikerId
        ]
      );
      const partnershipRuns = Number(partnershipResult.rows[0].runs);

      for (const threshold of [50, 100]) {
        if (partnershipRuns >= threshold) {
          await insertEvent(
            client,
            matchId,
            currentInnings,
            "partnership",
            `${threshold}-run partnership`,
            `The current batting pair reached ${threshold} runs.`,
            `partnership-${currentInnings}-${threshold}`,
            seq
          );
        }
      }
    }

    await client.query("COMMIT");

    return {
      matchId,
      seq,
      inningsNumber: currentInnings,
      overNumber,
      ballInOver,
      ...outcome,
      commentary,
      createdAt: new Date(insertResult.rows[0].created_at).toISOString(),
      strikerId: state.strikerId,
      nonStrikerId: state.nonStrikerId,
      bowlerId: ballBowlerId,
      dismissedPlayerId,
      shotX: outcome.shotX,
      shotY: outcome.shotY
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function calculateMatchResult(
  firstTeam: string,
  secondTeam: string,
  firstRuns: number,
  secondRuns: number,
  secondWickets: number
): string {
  if (secondRuns > firstRuns) {
    const wicketsRemaining = Math.max(0, 10 - secondWickets);
    return `${secondTeam} won by ${wicketsRemaining} wickets.`;
  }

  if (secondRuns < firstRuns) {
    return `${firstTeam} won by ${firstRuns - secondRuns} runs.`;
  }

  return "The match was tied.";
}

export function startBallSimulator(
  onBall?: (ball: SimulatedBall) => void
): () => void {
  let running = false;

  const timer = setInterval(async () => {
    if (running) return;

    running = true;

    try {
      const matchId = await ensureActiveDemoMatch();
      const ball = await simulateOneBall(matchId);

      if (ball) {
        onBall?.(ball);
      }
    } catch (error) {
      console.error("Ball simulation failed:", error);
    } finally {
      running = false;
    }
  }, 2500);

  console.log("Controlled demo ball simulator scheduled every 2.5 seconds.");

  return () => clearInterval(timer);
}
