
import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import { awardFanAchievements } from "../services/achievements.js";

const router = Router();

router.get("/:id/predictions", requireAuth, async (req, res) => {
  const user = req.authUser;

  if (!user) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [req.params.id]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(
      `SELECT id::text AS id, innings_number, over_number, bucket,
              points, scored, created_at
       FROM predictions
       WHERE match_id = $1 AND user_id = $2
       ORDER BY created_at ASC, id ASC`,
      [req.params.id, user.id]
    );

    const history = result.rows.map((row) => ({
      id: row.id,
      innings: Number(row.innings_number),
      over: Number(row.over_number),
      bucket: row.bucket,
      points: Number(row.points),
      scored: row.scored,
      status: !row.scored
        ? "pending"
        : Number(row.points) === 10
          ? "correct"
          : Number(row.points) === 3
            ? "adjacent"
            : "incorrect",
      createdAt: new Date(row.created_at).toISOString()
    }));

    const scored = history.filter((item) => item.scored);
    const correct = scored.filter((item) => item.status === "correct");

    let currentStreak = 0;
    let bestStreak = 0;

    for (const item of scored) {
      if (item.status === "correct") {
        currentStreak += 1;
        bestStreak = Math.max(bestStreak, currentStreak);
      } else {
        currentStreak = 0;
      }
    }

    const achievements = await awardFanAchievements(user.id);

    return res.status(200).json({
      history,
      summary: {
        totalPredictions: history.length,
        pending: history.filter((item) => item.status === "pending").length,
        correct: correct.length,
        adjacent: history.filter((item) => item.status === "adjacent").length,
        incorrect: history.filter((item) => item.status === "incorrect").length,
        points: history.reduce((sum, item) => sum + item.points, 0),
        accuracy: scored.length > 0
          ? Number(((correct.length / scored.length) * 100).toFixed(1))
          : 0,
        currentStreak,
        bestStreak
      },
      achievements
    });
  } catch (error) {
    console.error("Prediction history retrieval failed:", error);

    return res.status(500).json({
      error: "Unable to retrieve prediction history."
    });
  }
});

// Submit one prediction for the current or next available over.
router.post("/:id/predictions", requireAuth, async (req, res) => {
  const matchId = req.params.id;
  const user = req.authUser;

  if (!user) {
    return res.status(401).json({ error: "Authentication required." });
  }

  if (user.role !== "fan") {
    return res.status(403).json({
      error: "Only fan accounts can submit predictions."
    });
  }

  const { innings, over, bucket } = req.body ?? {};

  if (
    !Number.isInteger(innings) ||
    innings < 1 ||
    !Number.isInteger(over) ||
    over < 0 ||
    !["0-5", "6-10", "11+"].includes(bucket)
  ) {
    return res.status(400).json({
      error: "Provide a valid innings, over and bucket (0-5, 6-10, 11+)."
    });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock the innings row so a delivery cannot start the over
    // while this prediction is being accepted.
    const inningsResult = await client.query(
      `SELECT
         m.status,
         m.current_innings,
         i.legal_balls
       FROM matches m
       JOIN innings i ON i.match_id = m.id
       WHERE m.id = $1 AND i.innings_number = $2
       FOR UPDATE OF i`,
      [matchId, innings]
    );

    if (inningsResult.rows.length === 0) {
      await client.query("ROLLBACK");

      return res.status(404).json({
        error: "Match or innings not found."
      });
    }

    const matchInnings = inningsResult.rows[0];

    if (matchInnings.status !== "live") {
      await client.query("ROLLBACK");

      return res.status(409).json({
        error: "Predictions are only available for live matches."
      });
    }

    if (Number(matchInnings.current_innings) !== innings) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        error: "Predictions are only available for the current innings."
      });
    }

    const currentOver = Math.floor(
      Number(matchInnings.legal_balls) / 6
    );

    if (over < currentOver) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        error: "This over has already passed."
      });
    }

    // Check whether the current over has already received a delivery.
    const startedResult = await client.query(
      `SELECT EXISTS (
         SELECT 1
         FROM balls
         WHERE match_id = $1
           AND innings_number = $2
           AND over_number = $3
       ) AS started`,
      [matchId, innings, currentOver]
    );

    const currentOverStarted = startedResult.rows[0].started;

    // Before the first delivery, predict the current over.
    // Once it starts, only the following over is available.
    const nextAvailableOver =
      currentOver + (currentOverStarted ? 1 : 0);

    if (over > nextAvailableOver) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        error: "Predictions are only available for the next available over."
      });
    }

    if (over === currentOver && currentOverStarted) {
      await client.query("ROLLBACK");

      return res.status(409).json({
        error: "Predictions for this over are locked."
      });
    }

    const result = await client.query(
      `INSERT INTO predictions (
         match_id,
         user_id,
         innings_number,
         over_number,
         bucket
       )
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, match_id, innings_number, over_number,
                 bucket, points, scored, created_at`,
      [matchId, user.id, innings, over, bucket]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      message: "Prediction submitted.",
      prediction: result.rows[0]
    });
  } catch (error: any) {
    await client.query("ROLLBACK");

    if (error?.code === "23505") {
      return res.status(409).json({
        error: "You have already predicted for this over."
      });
    }

    console.error("Prediction submission failed:", error);

    return res.status(500).json({
      error: "Unable to submit prediction."
    });
  } finally {
    client.release();
  }
});

// Return the current points leaderboard for a match.
router.get("/:id/leaderboard", async (req, res) => {
  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [req.params.id]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(
      `SELECT
         u.id AS user_id,
         u.name,
         COALESCE(SUM(p.points), 0)::integer AS points,
         COUNT(p.id)::integer AS predictions,
         COUNT(p.id) FILTER (WHERE p.scored)::integer AS scored_predictions
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY points DESC, scored_predictions DESC, u.name ASC`,
      [req.params.id]
    );

    const userIds = result.rows.map((row) => row.user_id);

    const achievementResult = userIds.length > 0
      ? await pool.query(
          `SELECT user_id, achievement_key, earned_at
           FROM user_achievements
           WHERE user_id = ANY($1::uuid[])`,
          [userIds]
        )
      : { rows: [] };

    const achievementsByUser = new Map<
      string,
      Array<{
        key: string;
        earnedAt: string;
      }>
    >();

    for (const row of achievementResult.rows) {
      const list = achievementsByUser.get(row.user_id) ?? [];

      list.push({
        key: row.achievement_key,
        earnedAt: new Date(row.earned_at).toISOString()
      });

      achievementsByUser.set(row.user_id, list);
    }

    return res.status(200).json({
      leaderboard: result.rows.map((row) => ({
        ...row,
        achievements: achievementsByUser.get(row.user_id) ?? []
      }))
    });
  } catch (error) {
    console.error("Leaderboard retrieval failed:", error);

    return res.status(500).json({
      error: "Unable to retrieve leaderboard."
    });
  }
});

export default router;
