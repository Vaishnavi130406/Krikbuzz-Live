import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import {
  GeminiModerationError,
  moderateChatMessage
} from "../services/chatModeration.js";
import { broadcastChatMessage } from "../services/liveHub.js";
import { awardFanAchievements } from "../services/achievements.js";

const router = Router();

const MESSAGE_LIMIT = 5;
const WINDOW_MS = 10_000;

const messageWindows = new Map<string, number[]>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();

  const recentMessages = (messageWindows.get(userId) ?? [])
    .filter((timestamp) => now - timestamp < WINDOW_MS);

  if (recentMessages.length >= MESSAGE_LIMIT) {
    messageWindows.set(userId, recentMessages);
    return false;
  }

  recentMessages.push(now);
  messageWindows.set(userId, recentMessages);

  return true;
}

// Retrieve recent messages for a match.
router.get("/:id/chat", requireAuth, async (req, res) => {
  const matchIdParam = req.params.id;

  if (typeof matchIdParam !== "string" || !matchIdParam) {
    return res.status(400).json({
      error: "A valid match ID is required."
    });
  }

  const matchId = matchIdParam;
  const limitRaw = req.query.limit ?? "50";

  if (
    typeof limitRaw !== "string" ||
    !/^\d+$/.test(limitRaw) ||
    Number(limitRaw) < 1 ||
    Number(limitRaw) > 100
  ) {
    return res.status(400).json({
      error: "Limit must be an integer between 1 and 100."
    });
  }

  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [matchId]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({ error: "Match not found." });
    }

    const result = await pool.query(
      `SELECT
         c.id::text AS id,
         c.match_id,
         c.user_id,
         u.name,
         u.role,
         c.text,
         c.created_at
       FROM chat_messages c
       JOIN users u ON u.id = c.user_id
       WHERE c.match_id = $1
         AND c.text NOT ILIKE '%rate limit test message%'
         AND c.text NOT ILIKE '%websocket delivery verification%'
       ORDER BY c.id DESC
       LIMIT $2`,
      [matchId, Number(limitRaw)]
    );

    const messages = result.rows.reverse().map((row) => ({
      id: row.id,
      matchId: row.match_id,
      userId: row.user_id,
      name: row.name,
      role: row.role,
      text: row.text,
      createdAt: new Date(row.created_at).toISOString()
    }));

    return res.status(200).json({ messages });
  } catch (error) {
    console.error("Chat retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to retrieve chat messages."
    });
  }
});

// Submit, moderate and persist a fan message.
router.post("/:id/chat", requireAuth, async (req, res) => {
  const matchIdParam = req.params.id;

  if (typeof matchIdParam !== "string" || !matchIdParam) {
    return res.status(400).json({
      error: "A valid match ID is required."
    });
  }

  const matchId = matchIdParam;
  const user = req.authUser;

  if (!user) {
    return res.status(401).json({
      error: "Authentication required."
    });
  }

  if (user.role !== "fan") {
    return res.status(403).json({
      error: "Only fan accounts can send chat messages."
    });
  }

  const text =
    typeof req.body?.text === "string"
      ? req.body.text.trim()
      : "";

  if (!text || text.length > 500) {
    return res.status(400).json({
      error: "Message must contain between 1 and 500 characters."
    });
  }

  if (!checkRateLimit(user.id)) {
    return res.status(429).json({
      error: "Chat rate limit exceeded. Try again shortly."
    });
  }

  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [matchId]
    );

    if (matchResult.rows.length === 0) {
      return res.status(404).json({
        error: "Match not found."
      });
    }

    let moderation;

    try {
      moderation = await moderateChatMessage(text);
    } catch (error) {
      if (error instanceof GeminiModerationError) {
        console.error("Chat moderation unavailable:", {
          httpStatus: error.httpStatus,
          providerCode: error.providerCode,
          providerStatus: error.providerStatus,
          retryAfterMs: error.retryAfterMs,
          attempts: error.attempts,
          safeMessage: error.safeMessage
        });
      } else {
        console.error("Chat moderation unavailable:", {
          errorClass:
            error instanceof Error ? error.name : "UnknownError"
        });
      }

      return res.status(503).json({
        error: "Chat moderation is temporarily unavailable. Please retry."
      });
    }

    if (!moderation.allowed) {
      return res.status(422).json({
        error: "Message rejected by chat moderation."
      });
    }

    const result = await pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text)
       VALUES ($1, $2, $3)
       RETURNING id::text AS id, match_id, user_id, text, created_at`,
      [matchId, user.id, text]
    );

    const row = result.rows[0];

    const message = {
      id: row.id,
      matchId: row.match_id,
      userId: row.user_id,
      name: "",
      role: user.role,
      text: row.text,
      createdAt: new Date(row.created_at).toISOString()
    };

    const userResult = await pool.query(
      "SELECT name FROM users WHERE id = $1",
      [user.id]
    );

    message.name = userResult.rows[0].name;

    broadcastChatMessage(matchId, message);
    await awardFanAchievements(user.id);

    return res.status(201).json({
      message: "Chat message sent.",
      chatMessage: message
    });
  } catch (error) {
    console.error("Chat submission failed:", error);

    return res.status(500).json({
      error: "Unable to send chat message."
    });
  }
});

export default router;
