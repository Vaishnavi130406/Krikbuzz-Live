import { pool } from "../db/pool.js";

type Player = {
  id: number;
  teamName: string;
  playerName: string;
  battingOrder: number;
  role: "batter" | "all_rounder" | "bowler" | "wicket_keeper";
};

type BallRow = {
  seq: number;
  innings_number: number;
  over_number: number;
  ball_in_over: number;
  legal_delivery: boolean;
  batter_runs: number;
  extras: number;
  total_runs: number;
  wicket: boolean;
  striker_id: number | null;
  non_striker_id: number | null;
  bowler_id: number | null;
  dismissed_player_id: number | null;
  dismissal_kind: string | null;
  extra_kind: string | null;
  byes: number;
  leg_byes: number;
  wides: number;
  no_balls: number;
  penalty_runs: number;
};

export type BattingStat = {
  playerId: number;
  playerName: string;
  battingOrder: number;
  role: Player["role"];
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  dismissal: string | null;
  currentStriker: boolean;
  currentNonStriker: boolean;
};

export type BowlingStat = {
  playerId: number;
  playerName: string;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
};

export type FallOfWicket = {
  playerId: number;
  playerName: string;
  dismissalKind: string;
  score: number;
  wickets: number;
  over: string;
  seq: number;
};

export type Partnership = {
  playerIds: number[];
  playerNames: string[];
  runs: number;
  balls: number;
  startSeq: number;
  endSeq: number | null;
  endedByWicket: boolean;
};

export type ScorecardInnings = {
  inningsNumber: number;
  battingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  currentStrikerId: number | null;
  currentNonStrikerId: number | null;
  currentBowlerId: number | null;
  playerDataAvailable: boolean;
  batting: BattingStat[];
  bowling: BowlingStat[];
  extras: {
    total: number;
    byes: number;
    legByes: number;
    wides: number;
    noBalls: number;
    penaltyRuns: number;
    unavailable: number;
  };
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
};

export type MatchScorecard = {
  matchId: string;
  homeTeam: string;
  awayTeam: string;
  status: string;
  currentInnings: number;
  result: string | null;
  completedAt: string | null;
  innings: ScorecardInnings[];
};

function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

function buildPartnerships(
  balls: BallRow[],
  playersById: Map<number, Player>
): Partnership[] {
  const partnerships: Partnership[] = [];
  let current: Partnership | null = null;

  for (const ball of balls) {
    if (ball.striker_id === null || ball.non_striker_id === null) {
      continue;
    }

    const pair = [ball.striker_id, ball.non_striker_id].sort((a, b) => a - b);
    const pairKey = pair.join("-");

    if (!current || current.playerIds.join("-") !== pairKey) {
      if (current) {
        partnerships.push(current);
      }

      current = {
        playerIds: pair,
        playerNames: pair.map(
          (id) => playersById.get(id)?.playerName ?? "Unavailable"
        ),
        runs: 0,
        balls: 0,
        startSeq: ball.seq,
        endSeq: null,
        endedByWicket: false
      };
    }

    current.runs += Number(ball.total_runs);
    if (ball.legal_delivery) current.balls += 1;

    if (ball.wicket) {
      current.endSeq = ball.seq;
      current.endedByWicket = true;
      partnerships.push(current);
      current = null;
    }
  }

  if (current) {
    partnerships.push(current);
  }

  return partnerships;
}

export async function getMatchScorecard(
  matchId: string
): Promise<MatchScorecard | null> {
  const matchResult = await pool.query(
    `SELECT id, home_team, away_team, status, current_innings,
            result, completed_at
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  if (matchResult.rows.length === 0) {
    return null;
  }

  const [inningsResult, playersResult, ballsResult] = await Promise.all([
    pool.query(
      `SELECT innings_number, batting_team, total_runs, wickets, legal_balls,
              striker_id, non_striker_id, current_bowler_id, next_batter_order
       FROM innings
       WHERE match_id = $1
       ORDER BY innings_number ASC`,
      [matchId]
    ),
    pool.query(
      `SELECT id, team_name, player_name, batting_order, role
       FROM match_players
       WHERE match_id = $1
       ORDER BY team_name, batting_order`,
      [matchId]
    ),
    pool.query(
      `SELECT seq, innings_number, over_number, ball_in_over,
              legal_delivery, batter_runs, extras, total_runs, wicket,
              striker_id, non_striker_id, bowler_id,
              dismissed_player_id, dismissal_kind,
              extra_kind, byes, leg_byes, wides, no_balls, penalty_runs
       FROM balls
       WHERE match_id = $1
       ORDER BY seq ASC`,
      [matchId]
    )
  ]);

  const match = matchResult.rows[0];
  const players = playersResult.rows.map((row) => ({
    id: Number(row.id),
    teamName: row.team_name,
    playerName: row.player_name,
    battingOrder: Number(row.batting_order),
    role: row.role
  })) as Player[];

  const playersById = new Map(
    players.map((player) => [player.id, player])
  );
  const balls = ballsResult.rows.map((row) => ({
    seq: Number(row.seq),
    innings_number: Number(row.innings_number),
    over_number: Number(row.over_number),
    ball_in_over: Number(row.ball_in_over),
    legal_delivery: row.legal_delivery,
    batter_runs: Number(row.batter_runs),
    extras: Number(row.extras),
    total_runs: Number(row.total_runs),
    wicket: row.wicket,
    striker_id: row.striker_id === null ? null : Number(row.striker_id),
    non_striker_id: row.non_striker_id === null
      ? null
      : Number(row.non_striker_id),
    bowler_id: row.bowler_id === null ? null : Number(row.bowler_id),
    dismissed_player_id: row.dismissed_player_id === null
      ? null
      : Number(row.dismissed_player_id),
    dismissal_kind: row.dismissal_kind,
    extra_kind: row.extra_kind,
    byes: Number(row.byes ?? 0),
    leg_byes: Number(row.leg_byes ?? 0),
    wides: Number(row.wides ?? 0),
    no_balls: Number(row.no_balls ?? 0),
    penalty_runs: Number(row.penalty_runs ?? 0)
  })) as BallRow[];

  const innings = inningsResult.rows.map((inningsRow) => {
    const inningsNumber = Number(inningsRow.innings_number);
    const inningsBalls = balls.filter(
      (ball) => ball.innings_number === inningsNumber
    );
    const playerDataAvailable = inningsBalls.some(
      (ball) =>
        ball.striker_id !== null ||
        ball.non_striker_id !== null ||
        ball.bowler_id !== null
    );
    const battingTeam = inningsRow.batting_team;
    const bowlingTeam =
      battingTeam === match.home_team
        ? match.away_team
        : match.home_team;
    const battingRoster = players.filter(
      (player) => player.teamName === battingTeam
    );
    const bowlingRoster = players.filter(
      (player) => player.teamName === bowlingTeam
    );
    const battingStats = new Map<number, BattingStat>();
    const bowlingStats = new Map<number, BowlingStat>();
    const bowlingDetails = new Map<number, {
      legalBalls: number;
      runsConceded: number;
      wickets: number;
      wides: number;
      noBalls: number;
      overs: Map<number, { runs: number; legalBalls: number }>;
    }>();

    for (const player of battingRoster) {
      battingStats.set(player.id, {
        playerId: player.id,
        playerName: player.playerName,
        battingOrder: player.battingOrder,
        role: player.role,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        dismissal: null,
        currentStriker:
          Number(inningsRow.striker_id) === player.id,
        currentNonStriker:
          Number(inningsRow.non_striker_id) === player.id
      });
    }

    for (const player of bowlingRoster) {
      if (player.role !== "bowler" && player.role !== "all_rounder") {
        continue;
      }

      bowlingStats.set(player.id, {
        playerId: player.id,
        playerName: player.playerName,
        overs: "0.0",
        maidens: 0,
        runsConceded: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0
      });
      bowlingDetails.set(player.id, {
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        overs: new Map()
      });
    }

    let cumulativeRuns = 0;
    let cumulativeWickets = 0;
    const fallOfWickets: FallOfWicket[] = [];

    for (const ball of inningsBalls) {
      cumulativeRuns += Number(ball.total_runs);

      if (ball.striker_id !== null) {
        const batter = battingStats.get(ball.striker_id);

        if (batter) {
          batter.runs += Number(ball.batter_runs);
          if (ball.legal_delivery) batter.ballsFaced += 1;
          if (ball.batter_runs === 4) batter.fours += 1;
          if (ball.batter_runs === 6) batter.sixes += 1;
        }
      }

      if (ball.bowler_id !== null) {
        const detail = bowlingDetails.get(ball.bowler_id);
        const bowler = bowlingStats.get(ball.bowler_id);

        if (detail && bowler) {
          const breakdownKnown = ball.extra_kind !== null;
          const runsConceded = breakdownKnown
            ? Number(ball.total_runs) -
              Number(ball.byes) -
              Number(ball.leg_byes) -
              Number(ball.penalty_runs)
            : Number(ball.total_runs);

          detail.runsConceded += runsConceded;
          detail.wides += Number(ball.wides);
          detail.noBalls += Number(ball.no_balls);
          if (ball.legal_delivery) detail.legalBalls += 1;

          const over = detail.overs.get(ball.over_number) ?? {
            runs: 0,
            legalBalls: 0
          };
          over.runs += runsConceded;
          if (ball.legal_delivery) over.legalBalls += 1;
          detail.overs.set(ball.over_number, over);

          if (
            ball.wicket &&
            ball.dismissal_kind !== "run_out"
          ) {
            detail.wickets += 1;
          }
        }
      }

      if (ball.wicket && ball.dismissed_player_id !== null) {
        cumulativeWickets += 1;
        const dismissed = playersById.get(ball.dismissed_player_id);

        fallOfWickets.push({
          playerId: ball.dismissed_player_id,
          playerName: dismissed?.playerName ?? "Unavailable",
          dismissalKind: ball.dismissal_kind ?? "other",
          score: cumulativeRuns,
          wickets: cumulativeWickets,
          over: `${ball.over_number + 1}.${ball.ball_in_over}`,
          seq: ball.seq
        });

        const batter = battingStats.get(ball.dismissed_player_id);

        if (batter) {
          batter.dismissal =
            `${ball.dismissal_kind ?? "dismissed"} at ${ball.over_number + 1}.${ball.ball_in_over}`;
        }
      }
    }

    for (const [playerId, detail] of bowlingDetails) {
      const bowler = bowlingStats.get(playerId);

      if (!bowler) continue;

      const overs = detail.legalBalls / 6;
      bowler.overs = formatOvers(detail.legalBalls);
      bowler.runsConceded = detail.runsConceded;
      bowler.wickets = detail.wickets;
      bowler.economy = overs > 0
        ? Number((detail.runsConceded / overs).toFixed(2))
        : 0;
      bowler.wides = detail.wides;
      bowler.noBalls = detail.noBalls;
      bowler.maidens = [...detail.overs.values()].filter(
        (over) => over.legalBalls === 6 && over.runs === 0
      ).length;
    }

    for (const batter of battingStats.values()) {
      batter.strikeRate = batter.ballsFaced > 0
        ? Number(((batter.runs / batter.ballsFaced) * 100).toFixed(2))
        : 0;
    }

    const extrasTotal = inningsBalls.reduce(
      (sum, ball) => sum + Number(ball.extras),
      0
    );
    const breakdownTotal = inningsBalls.reduce(
      (sum, ball) =>
        sum +
        Number(ball.byes) +
        Number(ball.leg_byes) +
        Number(ball.wides) +
        Number(ball.no_balls) +
        Number(ball.penalty_runs),
      0
    );

    return {
      inningsNumber,
      battingTeam,
      runs: Number(inningsRow.total_runs),
      wickets: Number(inningsRow.wickets),
      legalBalls: Number(inningsRow.legal_balls),
      overs: formatOvers(Number(inningsRow.legal_balls)),
      runRate: Number(inningsRow.legal_balls) > 0
        ? Number(
            (
              Number(inningsRow.total_runs) /
              (Number(inningsRow.legal_balls) / 6)
            ).toFixed(2)
          )
        : 0,
      currentStrikerId: inningsRow.striker_id === null
        ? null
        : Number(inningsRow.striker_id),
      currentNonStrikerId: inningsRow.non_striker_id === null
        ? null
        : Number(inningsRow.non_striker_id),
      currentBowlerId: inningsRow.current_bowler_id === null
        ? null
        : Number(inningsRow.current_bowler_id),
      playerDataAvailable,
      batting: [...battingStats.values()]
        .filter(
          (batter) =>
            batter.runs > 0 ||
            batter.ballsFaced > 0 ||
            batter.dismissal !== null ||
            batter.currentStriker ||
            batter.currentNonStriker
        )
        .sort((a, b) => a.battingOrder - b.battingOrder),
      bowling: [...bowlingStats.values()].filter(
        (bowler) =>
          bowler.runsConceded > 0 ||
          bowler.overs !== "0.0" ||
          bowler.wickets > 0 ||
          bowler.playerId === Number(inningsRow.current_bowler_id)
      ),
      extras: {
        total: extrasTotal,
        byes: inningsBalls.reduce(
          (sum, ball) => sum + Number(ball.byes),
          0
        ),
        legByes: inningsBalls.reduce(
          (sum, ball) => sum + Number(ball.leg_byes),
          0
        ),
        wides: inningsBalls.reduce(
          (sum, ball) => sum + Number(ball.wides),
          0
        ),
        noBalls: inningsBalls.reduce(
          (sum, ball) => sum + Number(ball.no_balls),
          0
        ),
        penaltyRuns: inningsBalls.reduce(
          (sum, ball) => sum + Number(ball.penalty_runs),
          0
        ),
        unavailable: Math.max(0, extrasTotal - breakdownTotal)
      },
      fallOfWickets,
      partnerships: buildPartnerships(inningsBalls, playersById)
    };
  });

  return {
    matchId,
    homeTeam: match.home_team,
    awayTeam: match.away_team,
    status: match.status,
    currentInnings: Number(match.current_innings),
    result: match.result ?? null,
    completedAt: match.completed_at
      ? new Date(match.completed_at).toISOString()
      : null,
    innings
  };
}
