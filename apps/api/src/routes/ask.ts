import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { answerMatchQuestion } from "../services/matchAI.js";

const router = Router();

router.post("/:id/ask", requireAuth, async (req, res) => {
  const matchId = req.params.id;

  if (typeof matchId !== "string" || !matchId.trim()) {
    return res.status(400).json({ error: "A valid match ID is required." });
  }

  const question =
    typeof req.body?.question === "string"
      ? req.body.question.trim()
      : "";

  if (!question || question.length > 500) {
    return res.status(400).json({
      error: "Question must contain between 1 and 500 characters."
    });
  }

  try {
    const answer = await answerMatchQuestion(matchId, question);

    if (answer === null) {
      return res.status(404).json({ error: "Match not found." });
    }

    return res.status(200).json({ answer });
  } catch (error) {
    console.error(
      "Ask the Match failed:",
      error instanceof Error ? error.message : "Unknown error"
    );

    return res.status(503).json({
      error: "The match assistant is temporarily unavailable. Please retry."
    });
  }
});

export default router;