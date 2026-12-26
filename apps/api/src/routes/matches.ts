import { Router } from "express";
import { pool } from "../db/pool.js";
import { getMatchScorecard } from "../services/cricketStats.js";
import { getWinProbability } from "../services/winProbability.js";
import { simulateOneBall } from "../services/ballSimulator.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";

const router = Router();

// List matches and their innings scores.
router.get("/", async (_req, res) => {
  try {
    const matchesResult = await pool.query(`
      SELECT id, home_team, away_team, status, current_innings,
             result, completed_at, created_at
      FROM matches
      ORDER BY created_at DESC
    `);

    const matchIds = matchesResult.rows.map((match) => match.id);

    let inningsRows: any[] = [];

    if (matchIds.length > 0) {
      const inningsResult = await pool.query(`
        SELECT
          match_id,
          innings_number,
          batting_team,
          total_runs,
          wickets,
          legal_balls
        FROM innings
        WHERE match_id = ANY($1::text[])
        ORDER BY match_id, innings_number
      `, [matchIds]);

      inningsRows = inningsResult.rows;
    }

    const matches = matchesResult.rows.map((match) => ({
      id: match.id,
      homeTeam: match.home_team,
      awayTeam: match.away_team,
      status: match.status,
      currentInnings: match.current_innings,
      result: match.result ?? null,
      completedAt: match.completed_at
        ? new Date(match.completed_at).toISOString()
        : null,
      innings: inningsRows
        .filter((innings) => innings.match_id === match.id)
        .map((innings) => ({
          inningsNumber: innings.innings_number,
          battingTeam: innings.batting_team,
          runs: innings.total_runs,
          wickets: innings.wickets,
          legalBalls: innings.legal_balls,
          overs: `${Math.floor(innings.legal_balls / 6)}.${innings.legal_balls % 6}`,
          runRate: innings.legal_balls > 0
            ? Number(
                (innings.total_runs / (innings.legal_balls / 6)).toFixed(2)
              )
            : 0
        }))
    }));

    return res.status(200).json({ matches });
  } catch (error) {
    console.error("Match listing failed:", error);
    return res.status(500).json({ error: "Unable to retrieve matches." });
  }
});

router.get("/:id/scorecard", async (req, res) => {
  try {
    const scorecard = await getMatchScorecard(req.params.id);

    if (!scorecard) {
      return res.status(404).json({ error: "Match not found." });
    }

    return res.status(200).json({ scorecard });
  } catch (error) {
    console.error("Scorecard retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to retrieve the scorecard."
    });
  }
});

router.get("/:id/timeline", async (req, res) => {
  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [req.params.id]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(
      `SELECT e.id::text AS id, e.innings_number, e.ball_seq,
              e.event_type, e.title, e.description, e.created_at,
              b.over_number, b.ball_in_over
       FROM match_events e
       LEFT JOIN balls b
         ON b.match_id = e.match_id AND b.seq = e.ball_seq
       WHERE e.match_id = $1
       ORDER BY e.created_at ASC, e.id ASC`,
      [req.params.id]
    );

    return res.status(200).json({
      timeline: result.rows.map((row) => ({
        id: row.id,
        innings: Number(row.innings_number),
        seq: row.ball_seq === null ? null : Number(row.ball_seq),
        type: row.event_type,
        title: row.title,
        description: row.description,
        over:
          row.over_number === null
            ? null
            : `${Number(row.over_number) + 1}.${Number(row.ball_in_over)}`,
        createdAt: new Date(row.created_at).toISOString()
      }))
    });
  } catch (error) {
    console.error("Timeline retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to retrieve the match timeline."
    });
  }
});

router.get("/:id/shots", async (req, res) => {
  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [req.params.id]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(
      `SELECT seq, innings_number, striker_id, batter_runs,
              total_runs, wicket, shot_x, shot_y
       FROM balls
       WHERE match_id = $1
         AND shot_x IS NOT NULL
         AND shot_y IS NOT NULL
       ORDER BY seq ASC`,
      [req.params.id]
    );

    return res.status(200).json({
      shots: result.rows.map((row) => ({
        seq: Number(row.seq),
        innings: Number(row.innings_number),
        strikerId: row.striker_id === null ? null : Number(row.striker_id),
        batterRuns: Number(row.batter_runs),
        totalRuns: Number(row.total_runs),
        wicket: row.wicket,
        x: Number(row.shot_x),
        y: Number(row.shot_y)
      }))
    });
  } catch (error) {
    console.error("Shot retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to retrieve shot coordinates."
    });
  }
});

router.get("/:id/probability", async (req, res) => {
  try {
    const probability = await getWinProbability(req.params.id);

    if (!probability) {
      return res.status(404).json({ error: "Match not found." });
    }

    return res.status(200).json({ probability });
  } catch (error) {
    console.error("Win probability retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to calculate win probability."
    });
  }
});

router.post(
  "/:id/simulate",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const matchId = req.params.id;

    if (typeof matchId !== "string" || !matchId.trim()) {
      return res.status(400).json({
        error: "A valid match ID is required."
      });
    }

    try {
      const ball = await simulateOneBall(matchId);

      if (!ball) {
        return res.status(409).json({
          error: "The match is not accepting new deliveries."
        });
      }

      return res.status(201).json({ ball });
    } catch (error) {
      console.error("Manual simulation failed:", error);
      return res.status(500).json({
        error: "Unable to simulate a delivery."
      });
    }
  }
);

// Return every persisted delivery after the supplied sequence.
router.get("/:id/balls", async (req, res) => {
  const matchId = req.params.id;
  const sinceRaw = req.query.since;

  let since = 0;

  if (sinceRaw !== undefined) {
    if (
      typeof sinceRaw !== "string" ||
      !/^\d+$/.test(sinceRaw) ||
      !Number.isSafeInteger(Number(sinceRaw))
    ) {
      return res.status(400).json({
        error: "The since parameter must be a non-negative integer."
      });
    }

    since = Number(sinceRaw);
  }

  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [matchId]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(`
      SELECT
        seq,
        innings_number,
        over_number,
        ball_in_over,
        legal_delivery,
        batter_runs,
        extras,
        total_runs,
        wicket,
        commentary,
        created_at,
        striker_id,
        non_striker_id,
        bowler_id,
        dismissed_player_id,
        dismissal_kind,
        shot_x,
        shot_y,
        extra_kind,
        byes,
        leg_byes,
        wides,
        no_balls,
        penalty_runs
      FROM balls
      WHERE match_id = $1 AND seq > $2
      ORDER BY seq ASC
    `, [matchId, since]);

    const balls = result.rows.map((ball) => ({
      seq: Number(ball.seq),
      inningsNumber: ball.innings_number,
      overNumber: ball.over_number,
      ballInOver: ball.ball_in_over,
      legalDelivery: ball.legal_delivery,
      batterRuns: ball.batter_runs,
      extras: ball.extras,
      totalRuns: ball.total_runs,
      wicket: ball.wicket,
      commentary: ball.commentary,
      createdAt: ball.created_at,
      strikerId: ball.striker_id === null ? undefined : Number(ball.striker_id),
      nonStrikerId: ball.non_striker_id === null
        ? undefined
        : Number(ball.non_striker_id),
      bowlerId: ball.bowler_id === null ? undefined : Number(ball.bowler_id),
      dismissedPlayerId: ball.dismissed_player_id === null
        ? undefined
        : Number(ball.dismissed_player_id),
      dismissalKind: ball.dismissal_kind ?? undefined,
      shotX: ball.shot_x === null ? undefined : Number(ball.shot_x),
      shotY: ball.shot_y === null ? undefined : Number(ball.shot_y),
      extraKind: ball.extra_kind ?? undefined,
      byes: Number(ball.byes ?? 0),
      legByes: Number(ball.leg_byes ?? 0),
      wides: Number(ball.wides ?? 0),
      noBalls: Number(ball.no_balls ?? 0),
      penaltyRuns: Number(ball.penalty_runs ?? 0)
    }));

    return res.status(200).json({ balls });
  } catch (error) {
    console.error("Ball retrieval failed:", error);
    return res.status(500).json({ error: "Unable to retrieve deliveries." });
  }
});

export default router;
