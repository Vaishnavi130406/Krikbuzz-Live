
import { pool } from "../db/pool.js";
import { groqChatCompletion } from "./groqClient.js";
import type { SimulatedBall } from "./ballSimulator.js";
import { getMatchScorecard } from "./cricketStats.js";

/**
 * Creates factual commentary locally for every delivery.
 * Uses deterministic local commentary as a fallback when Groq is unavailable.
 */
export function buildBallCommentary(ball: SimulatedBall): string {
  const delivery = `${ball.overNumber + 1}.${ball.ballInOver}`;

  if (ball.wicket) {
    const runsText =
      ball.totalRuns > 0
        ? ` The delivery also resulted in ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"}.`
        : "";

    return `WICKET! A batter is dismissed at ${delivery}.${runsText}`;
  }

  if (!ball.legalDelivery) {
    return `Extra delivery at ${delivery}. ${ball.totalRuns} extra run${ball.totalRuns === 1 ? "" : "s"} added. The legal-ball count remains unchanged.`;
  }

  if (ball.batterRuns === 6) {
    return `SIX! The batter clears the boundary at ${delivery}.`;
  }

  if (ball.batterRuns === 4) {
    return `FOUR! The batter finds the boundary at ${delivery}.`;
  }

  if (ball.totalRuns === 0) {
    return `Dot ball at ${delivery}. No runs scored.`;
  }

  return `${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"} taken at ${delivery}.`;
}

/**
 * Generates optional AI commentary using verified delivery data only.
 * Returns null when Groq is unavailable or returns unusable content.
 */
export async function generateBallCommentary(
  ball: SimulatedBall
): Promise<string | null> {
  try {
    const response = await groqChatCompletion(
      [
        {
          role: "system",
          content: [
            "You write concise live-cricket ball commentary.",
            "Use only the supplied delivery data.",
            "Never invent player names, teams, shots, field positions, or match situations.",
            "Mention the wicket only when wicket is true.",
            "Distinguish batter runs from extras.",
            "Return one natural commentary sentence, maximum 200 characters.",
            "Return commentary only, without quotation marks or labels."
          ].join(" ")
        },
        {
          role: "user",
          content: JSON.stringify({
            innings: ball.inningsNumber,
            over: ball.overNumber + 1,
            delivery: ball.ballInOver,
            legalDelivery: ball.legalDelivery,
            batterRuns: ball.batterRuns,
            extras: ball.extras,
            totalRuns: ball.totalRuns,
            wicket: ball.wicket,
            extraKind: ball.extraKind,
            dismissalKind: ball.dismissalKind
          })
        }
      ],
      100
    );

    const commentary = response.trim();

    if (!commentary || /[\r\n]/.test(commentary)) {
      return null;
    }

    return commentary.slice(0, 200);
  } catch {
    return null;
  }
}

/**
 * Answers questions using persisted match information.
 * Returns null when the requested match does not exist.
 */
export async function answerMatchQuestion(
  matchId: string,
  question: string
): Promise<string | null> {
  const matchResult = await pool.query(
    `SELECT id, home_team, away_team, status, current_innings
     FROM matches
     WHERE id = $1`,
    [matchId]
  );

  if (matchResult.rows.length === 0) {
    return null;
  }

  const match = matchResult.rows[0];

  const inningsResult = await pool.query(
    `SELECT innings_number, batting_team, total_runs, wickets, legal_balls,
            striker_id, non_striker_id, current_bowler_id
     FROM innings
     WHERE match_id = $1
     ORDER BY innings_number ASC`,
    [matchId]
  );

  const ballsResult = await pool.query(
    `SELECT innings_number, over_number, ball_in_over,
            legal_delivery, batter_runs, extras, total_runs,
            wicket, commentary
     FROM balls
     WHERE match_id = $1
     ORDER BY seq DESC
     LIMIT 18`,
    [matchId]
  );

  const [playersResult, wicketsResult] = await Promise.all([
    pool.query(
      `SELECT id, player_name
       FROM match_players
       WHERE match_id = $1`,
      [matchId]
    ),
    pool.query(
      `SELECT over_number, ball_in_over, dismissed_player_id,
              dismissal_kind, total_runs
       FROM balls
       WHERE match_id = $1
         AND innings_number = $2
         AND wicket = TRUE
       ORDER BY seq ASC`,
      [matchId, match.current_innings]
    )
  ]);

  const playersById = new Map(
    playersResult.rows.map((row) => [
      Number(row.id),
      row.player_name
    ])
  );

  const context = {
    match: {
      homeTeam: match.home_team,
      awayTeam: match.away_team,
      status: match.status,
      currentInnings: Number(match.current_innings)
    },
    innings: inningsResult.rows.map((row) => ({
      inningsNumber: Number(row.innings_number),
      battingTeam: row.batting_team,
      runs: Number(row.total_runs),
      wickets: Number(row.wickets),
      legalBalls: Number(row.legal_balls),
      strikerId: row.striker_id === null
        ? null
        : Number(row.striker_id),
      nonStrikerId: row.non_striker_id === null
        ? null
        : Number(row.non_striker_id),
      bowlerId: row.current_bowler_id === null
        ? null
        : Number(row.current_bowler_id)
    })),
    recentDeliveries: ballsResult.rows.reverse().map((row) => ({
      inningsNumber: Number(row.innings_number),
      overNumber: Number(row.over_number),
      over: `${row.over_number}.${row.ball_in_over}`,
      legalDelivery: row.legal_delivery,
      batterRuns: Number(row.batter_runs),
      extras: Number(row.extras),
      totalRuns: Number(row.total_runs),
      wicket: row.wicket,
      commentary: row.commentary
    })),
    wickets: wicketsResult.rows.map((row) => ({
      over: `${Number(row.over_number) + 1}.${Number(row.ball_in_over)}`,
      playerName: row.dismissed_player_id === null
        ? "Unavailable"
        : playersById.get(Number(row.dismissed_player_id)) ?? "Unavailable",
      dismissalKind: row.dismissal_kind ?? "other",
      runs: Number(row.total_runs)
    }))
  };

  const currentInnings = inningsResult.rows.find(
    (row) =>
      Number(row.innings_number) === Number(match.current_innings)
  );

  const normalizedQuestion = question.toLowerCase();

  const unavailable =
    "I can't verify that information from the recorded match data.";

  const isSummaryQuestion =
    /summarize|summary|innings summary/.test(normalizedQuestion);

  // Fetch the complete persisted scorecard only for summary questions.
  const scorecard = isSummaryQuestion
    ? await getMatchScorecard(matchId).catch(() => null)
    : null;

  const summaryInnings = scorecard?.innings.find(
    (innings) =>
      innings.inningsNumber === Number(match.current_innings)
  );

  /**
   * Builds a factual innings recap using persisted scorecard statistics.
   * Missing player data is explicitly identified rather than invented.
   */
  const buildInningsSummary = (): string | null => {
    if (!summaryInnings) {
      return null;
    }

    const innings = summaryInnings;

    const sections = [
      `${innings.battingTeam}: ${innings.runs}/${innings.wickets} after ${innings.overs} overs (run rate ${innings.runRate.toFixed(2)}).`
    ];

    if (innings.playerDataAvailable) {
      const batters = [...innings.batting]
        .sort((a, b) => b.runs - a.runs)
        .slice(0, 3);

      if (batters.length > 0) {
        sections.push(
          `Batting: ${batters.map((batter) =>
            `${batter.playerName} ${batter.runs} off ${batter.ballsFaced} balls (${batter.fours} fours, ${batter.sixes} sixes, SR ${batter.strikeRate.toFixed(2)})`
          ).join("; ")}.`
        );
      }

      const bowlers = [...innings.bowling]
        .sort((a, b) =>
          b.wickets - a.wickets ||
          a.runsConceded - b.runsConceded
        )
        .slice(0, 3);

      if (bowlers.length > 0) {
        sections.push(
          `Bowling: ${bowlers.map((bowler) =>
            `${bowler.playerName} ${bowler.overs} overs, ${bowler.runsConceded} runs, ${bowler.wickets} wickets (economy ${bowler.economy.toFixed(2)})`
          ).join("; ")}.`
        );
      }

      const partnership =
        innings.partnerships[innings.partnerships.length - 1];

      if (partnership) {
        sections.push(
          `Latest partnership: ${partnership.playerNames.join(" and ")} added ${partnership.runs} runs from ${partnership.balls} legal balls.`
        );
      }
    } else {
      sections.push(
        "Individual batting and bowling statistics are unavailable in the recorded deliveries."
      );
    }

    const extras = innings.extras;

    sections.push(
      `Extras: ${extras.total} (byes ${extras.byes}, leg-byes ${extras.legByes}, wides ${extras.wides}, no-balls ${extras.noBalls}, penalty ${extras.penaltyRuns}${extras.unavailable > 0 ? `, unclassified ${extras.unavailable}` : ""}).`
    );

    if (innings.fallOfWickets.length > 0) {
      sections.push(
        `Fall of wickets: ${innings.fallOfWickets.map((wicket) =>
          `${wicket.playerName} ${wicket.score}/${wicket.wickets} at ${wicket.over}`
        ).join("; ")}.`
      );
    } else {
      sections.push(
        "No wickets are recorded in the fall-of-wickets data."
      );
    }

    return sections.join("\n");
  };

  const fallbackAnswer = (): string => {
    if (!currentInnings) {
      return "Current innings information is not available in the match database.";
    }

    const runs = Number(currentInnings.total_runs);
    const wickets = Number(currentInnings.wickets);
    const legalBalls = Number(currentInnings.legal_balls);

    const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
    const oversRemaining = Math.max(0, 20 - (legalBalls / 6));

    const runRate = legalBalls > 0
      ? (runs / (legalBalls / 6)).toFixed(2)
      : "0.00";

    const strikerName = currentInnings.striker_id === null
      ? null
      : playersById.get(Number(currentInnings.striker_id)) ?? null;

    const nonStrikerName = currentInnings.non_striker_id === null
      ? null
      : playersById.get(Number(currentInnings.non_striker_id)) ?? null;

    const bowlerName = currentInnings.current_bowler_id === null
      ? null
      : playersById.get(Number(currentInnings.current_bowler_id)) ?? null;

    const currentOverNumber = legalBalls > 0
      ? Math.floor((legalBalls - 1) / 6)
      : 0;

    const lastOver = context.recentDeliveries
      .filter((delivery) => delivery.overNumber === currentOverNumber)
      .reverse();

    if (
      /who scored|top scorer|highest scorer|most runs by|leading scorer|which batter/.test(
        normalizedQuestion
      )
    ) {
      return "Individual batter statistics are not available from the recorded deliveries.";
    }

    if (
      /current score|scorecard|team score|how many runs|runs scored|how many wickets|wickets fallen/.test(
        normalizedQuestion
      )
    ) {
      return `${currentInnings.batting_team} are ${runs}/${wickets} after ${overs} overs in innings ${match.current_innings}.`;
    }

    if (/who is batting|batting team|which team is batting/.test(normalizedQuestion)) {
      const batters = [strikerName, nonStrikerName].filter(Boolean);

      return batters.length > 0
        ? `${currentInnings.batting_team} are batting. At the crease: ${batters.join(" and ")}.`
        : `${currentInnings.batting_team} are currently batting. Current batter identities are unavailable.`;
    }

    if (/who is bowling|bowler|who is bowling/.test(normalizedQuestion)) {
      return bowlerName
        ? `${bowlerName} is the current bowler.`
        : "The current bowler identity is unavailable in the recorded match data.";
    }

    if (/overs remaining|remaining overs|how many overs/.test(normalizedQuestion)) {
      return `${oversRemaining.toFixed(1)} overs remain in the T20 innings.`;
    }

    if (/last over|previous over|what happened/.test(normalizedQuestion)) {
      if (lastOver.length === 0) {
        return "No deliveries from the latest over are recorded.";
      }

      const summary = lastOver.map((delivery) =>
        delivery.wicket
          ? "wicket"
          : delivery.legalDelivery
            ? `${delivery.totalRuns} run${delivery.totalRuns === 1 ? "" : "s"}`
            : "extra"
      ).join(", ");

      return `The latest over recorded ${summary}.`;
    }

    if (/fall of wickets|wickets fallen|wicket fall/.test(normalizedQuestion)) {
      if (context.wickets.length === 0) {
        return "No wickets are recorded in the current innings.";
      }

      return context.wickets.map(
        (wicket) =>
          `${wicket.playerName} (${wicket.dismissalKind}) at ${wicket.over}`
      ).join("; ") + ".";
    }

    if (isSummaryQuestion) {
      const batterSummary = [strikerName, nonStrikerName]
        .filter(Boolean)
        .join(" and ");

      return `${currentInnings.batting_team} are ${runs}/${wickets} after ${overs} overs. Run rate ${runRate}.${batterSummary ? ` At the crease: ${batterSummary}.` : ""}${bowlerName ? ` Current bowler: ${bowlerName}.` : ""}`;
    }

    if (/overs|how far|deliveries bowled/.test(normalizedQuestion)) {
      return `${overs} overs have been completed (${legalBalls} legal deliveries).`;
    }

    if (/run rate|scoring rate/.test(normalizedQuestion)) {
      return `The current run rate is ${runRate}.`;
    }

    if (
      /match status|is the match live|status of the match/.test(
        normalizedQuestion
      )
    ) {
      return `The match status recorded in the database is "${match.status}".`;
    }

    if (/which innings|current innings/.test(normalizedQuestion)) {
      return `The match is currently in innings ${match.current_innings}.`;
    }

    if (
      /which teams|playing teams|teams playing|who is playing/.test(
        normalizedQuestion
      )
    ) {
      return `The match is between ${match.home_team} and ${match.away_team}.`;
    }

    return unavailable;
  };

  // Do not claim batter statistics that are not stored.
  if (
    /who scored|top scorer|highest scorer|most runs by|leading scorer|which batter/.test(
      normalizedQuestion
    )
  ) {
    return "Individual batter statistics are not available in the current match data.";
  }

  // Use the detailed scorecard summary when available.
  // Retain the original deterministic answer as a fallback.
  const groundedAnswer = isSummaryQuestion
    ? buildInningsSummary() ?? fallbackAnswer()
    : fallbackAnswer();

  if (
    groundedAnswer === unavailable ||
    groundedAnswer === "Current innings information is not available in the match database."
  ) {
    return groundedAnswer;
  }

  // Groq improves the wording but cannot introduce unsupported facts.
  try {
    const aiAnswer = await groqChatCompletion(
      [
        {
          role: "system",
          content: [
            "You answer questions about a live cricket match.",
            "Rewrite the verified answer as clear, readable cricket commentary.",
            "Treat verifiedAnswer as the complete and exclusive source of facts.",
            "Preserve every statistic, name, score, and qualification accurately.",
            "Do not use outside knowledge or invent events, trends, momentum, or explanations.",
            "Do not omit important statistics from a detailed innings summary.",
            "If you cannot preserve the meaning exactly, return the verified answer unchanged.",
            "Return only the revised answer."
          ].join(" ")
        },
        {
          role: "user",
          content: JSON.stringify({
            question,
            verifiedAnswer: groundedAnswer
          })
        }
      ],
      500
    );

    const cleanedAnswer = aiAnswer.trim();

    return cleanedAnswer
      ? cleanedAnswer.slice(0, 3000)
      : groundedAnswer;
  } catch {
    return groundedAnswer;
  }
}
