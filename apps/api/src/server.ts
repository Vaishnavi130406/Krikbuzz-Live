
import express from "express";
import cors from "cors";
import { createServer } from "node:http";

import { checkDatabase, pool } from "./db/pool.js";

import authRouter from "./routes/auth.js";
import matchesRouter from "./routes/matches.js";
import predictionsRouter from "./routes/predictions.js";
import chatRouter from "./routes/chat.js";
import askRouter from "./routes/ask.js";

import { attachLiveHub } from "./services/liveHub.js";
import { startBallSimulator } from "./services/ballSimulator.js";

import {
  buildBallCommentary,
  generateBallCommentary
} from "./services/matchAI.js";

const app = express();

app.use(
  cors({
    origin: process.env.WEB_ORIGIN ?? "http://localhost:5173"
  })
);

app.use(express.json());

app.use("/api/auth", authRouter);
app.use("/api/matches", matchesRouter);
app.use("/api/matches", predictionsRouter);
app.use("/api/matches", chatRouter);
app.use("/api/matches", askRouter);

app.get("/api/health", async (_req, res) => {
  try {
    const connected = await checkDatabase();

    if (!connected) {
      return res.status(503).json({
        status: "error",
        database: "disconnected"
      });
    }

    return res.status(200).json({
      status: "ok",
      database: "connected"
    });
  } catch (error) {
    console.error(
      "Health check failed:",
      error instanceof Error ? error.message : "Unknown error"
    );

    return res.status(503).json({
      status: "error",
      database: "disconnected"
    });
  }
});

const server = createServer(app);

const liveHub = attachLiveHub(server);

const stopBallSimulator = startBallSimulator((ball) => {
  // Publish the persisted delivery immediately.
  liveHub.broadcastBall(ball);

  // Every delivery receives factual local commentary.
  const baselineCommentary = buildBallCommentary(ball);

  void (async () => {
    const result = await pool.query(
      `UPDATE balls
       SET commentary = $1
       WHERE match_id = $2 AND seq = $3`,
      [baselineCommentary, ball.matchId, ball.seq]
    );

    if ((result.rowCount ?? 0) > 0) {
      liveHub.broadcastCommentary({
        matchId: ball.matchId,
        seq: ball.seq,
        commentary: baselineCommentary
      });
    }

    // Use Groq only for significant deliveries.
    if (!ball.wicket && ball.batterRuns !== 4 && ball.batterRuns !== 6) {
      return;
    }

    // Groq commentary is optional and never blocks the simulator.
    try {
      const aiCommentary = await generateBallCommentary(ball);

      if (!aiCommentary) {
        return;
      }

      const aiResult = await pool.query(
        `UPDATE balls
         SET commentary = $1
         WHERE match_id = $2 AND seq = $3`,
        [aiCommentary, ball.matchId, ball.seq]
      );

      if ((aiResult.rowCount ?? 0) > 0) {
        liveHub.broadcastCommentary({
          matchId: ball.matchId,
          seq: ball.seq,
          commentary: aiCommentary
        });
      }
    } catch (error) {
      console.error(
        `AI commentary enhancement failed for ball ${ball.seq}:`,
        error instanceof Error ? error.message : "Unknown error"
      );
    }
  })().catch((error) => {
    console.error(
      `Commentary persistence failed for ball ${ball.seq}:`,
      error instanceof Error ? error.message : "Unknown error"
    );
  });
});

const port = Number(process.env.PORT ?? 8000);

server.listen(port, "0.0.0.0", () => {
  console.log(`Krikbuzz API listening on port ${port}`);
});

let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  console.log("Shutting down Krikbuzz API...");

  stopBallSimulator();
  liveHub.close();

  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
