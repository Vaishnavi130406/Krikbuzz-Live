import { pool } from "../db/pool.js";

export type Achievement = {
  key: string;
  earnedAt: string;
};

export async function awardFanAchievements(
  userId: string
): Promise<Achievement[]> {
  const activityResult = await pool.query(
    `SELECT
       (SELECT COUNT(*) FROM predictions WHERE user_id = $1) AS predictions,
       (SELECT COUNT(*) FROM predictions WHERE user_id = $1 AND scored) AS scored,
       (SELECT COUNT(*) FROM predictions WHERE user_id = $1 AND scored AND points = 10) AS exact,
       (SELECT COALESCE(SUM(points), 0) FROM predictions WHERE user_id = $1) AS points,
       (SELECT COUNT(*) FROM chat_messages WHERE user_id = $1) AS chat_messages`,
    [userId]
  );

  const activity = activityResult.rows[0];
  const predictions = Number(activity.predictions);
  const scored = Number(activity.scored);
  const exact = Number(activity.exact);
  const points = Number(activity.points);
  const chatMessages = Number(activity.chat_messages);
  const accuracy = scored > 0 ? (exact / scored) * 100 : 0;

  const streakResult = await pool.query(
    `SELECT points
     FROM predictions
     WHERE user_id = $1 AND scored = TRUE
     ORDER BY created_at ASC, id ASC`,
    [userId]
  );

  let currentStreak = 0;
  let bestStreak = 0;

  for (const row of streakResult.rows) {
    if (Number(row.points) === 10) {
      currentStreak += 1;
      bestStreak = Math.max(bestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }

  const earnedKeys: string[] = [];

  if (predictions > 0) earnedKeys.push("first_prediction");
  if (bestStreak >= 3) earnedKeys.push("prediction_streak");
  if (scored >= 5 && accuracy >= 70) earnedKeys.push("accurate_predictor");
  if (chatMessages > 0) earnedKeys.push("chat_contributor");
  if (chatMessages >= 5) earnedKeys.push("active_fan");
  if (predictions >= 10 || points >= 50) earnedKeys.push("match_expert");

  for (const key of earnedKeys) {
    await pool.query(
      `INSERT INTO user_achievements (user_id, achievement_key)
       VALUES ($1, $2)
       ON CONFLICT (user_id, achievement_key) DO NOTHING`,
      [userId, key]
    );
  }

  const result = await pool.query(
    `SELECT achievement_key, earned_at
     FROM user_achievements
     WHERE user_id = $1
     ORDER BY earned_at ASC`,
    [userId]
  );

  return result.rows.map((row) => ({
    key: row.achievement_key,
    earnedAt: new Date(row.earned_at).toISOString()
  }));
}
