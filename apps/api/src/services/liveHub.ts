import type { Server } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { pool } from "../db/pool.js";
import type { SimulatedBall } from "./ballSimulator.js";

type ClientState = {
  socket: WebSocket;
  matchId: string;
  replaying: boolean;
  pending: SimulatedBall[];
};

const clients = new Map<string, Set<ClientState>>();

function removeClient(state: ClientState) {
  const matchClients = clients.get(state.matchId);

  if (!matchClients) return;

  matchClients.delete(state);

  if (matchClients.size === 0) {
    clients.delete(state.matchId);
  }
}

function sendBall(state: ClientState, ball: SimulatedBall) {
  if (state.socket.readyState !== WebSocket.OPEN) return;

  state.socket.send(JSON.stringify({
    type: "ball",
    ...ball
  }));
}

function mapDatabaseBall(row: any, matchId: string): SimulatedBall {
  return {
    matchId,
    seq: Number(row.seq),
    inningsNumber: Number(row.innings_number),
    overNumber: Number(row.over_number),
    ballInOver: Number(row.ball_in_over),
    legalDelivery: row.legal_delivery,
    batterRuns: Number(row.batter_runs),
    extras: Number(row.extras),
    totalRuns: Number(row.total_runs),
    wicket: row.wicket,
    commentary: row.commentary,
    createdAt: new Date(row.created_at).toISOString(),
    strikerId: row.striker_id === null ? undefined : Number(row.striker_id),
    nonStrikerId: row.non_striker_id === null
      ? undefined
      : Number(row.non_striker_id),
    bowlerId: row.bowler_id === null ? undefined : Number(row.bowler_id),
    dismissedPlayerId: row.dismissed_player_id === null
      ? undefined
      : Number(row.dismissed_player_id),
    dismissalKind: row.dismissal_kind ?? undefined,
    shotX: row.shot_x === null ? undefined : Number(row.shot_x),
    shotY: row.shot_y === null ? undefined : Number(row.shot_y),
    extraKind: row.extra_kind ?? undefined,
    byes: Number(row.byes ?? 0),
    legByes: Number(row.leg_byes ?? 0),
    wides: Number(row.wides ?? 0),
    noBalls: Number(row.no_balls ?? 0),
    penaltyRuns: Number(row.penalty_runs ?? 0)
  };
}

async function replayMissedBalls(
  state: ClientState,
  since: number
) {
  try {
    const matchResult = await pool.query(
      "SELECT id FROM matches WHERE id = $1",
      [state.matchId]
    );

    if (matchResult.rows.length === 0) {
      state.socket.close(1008, "Match not found");
      removeClient(state);
      return;
    }

    const highWatermarkResult = await pool.query(
      `SELECT COALESCE(MAX(seq), 0)::text AS high_watermark
       FROM balls
       WHERE match_id = $1`,
      [state.matchId]
    );

    const highWatermark = Number(
      highWatermarkResult.rows[0].high_watermark
    );

    const replayResult = await pool.query(
      `SELECT
         seq, innings_number, over_number, ball_in_over,
         legal_delivery, batter_runs, extras, total_runs,
         wicket, commentary, created_at,
         striker_id, non_striker_id, bowler_id,
         dismissed_player_id, dismissal_kind,
         shot_x, shot_y, extra_kind,
         byes, leg_byes, wides, no_balls, penalty_runs
       FROM balls
       WHERE match_id = $1
         AND seq > $2
         AND seq <= $3
       ORDER BY seq ASC`,
      [state.matchId, since, highWatermark]
    );

    for (const row of replayResult.rows) {
      sendBall(state, mapDatabaseBall(row, state.matchId));
    }

    // Deliver events committed after the replay watermark.
    const pending = state.pending
      .filter((ball) => ball.seq > Math.max(highWatermark, since))
      .sort((a, b) => a.seq - b.seq);

    const sentSequences = new Set<number>();

    for (const ball of pending) {
      if (sentSequences.has(ball.seq)) continue;

      sendBall(state, ball);
      sentSequences.add(ball.seq);
    }

    state.pending = [];
    state.replaying = false;
  } catch (error) {
    console.error("WebSocket replay failed:", error);
    state.socket.close(1011, "Unable to replay deliveries");
    removeClient(state);
  }
}


// Broadcast an accepted chat message to connected clients for its match.
export function broadcastChatMessage(
  matchId: string,
  message: {
    id: string;
    matchId: string;
    userId: string;
    name: string;
    role: "fan" | "admin";
    text: string;
    createdAt: string;
  }
) {
  const matchClients = clients.get(matchId);

  if (!matchClients) return;

  const event = JSON.stringify({
    type: "chat",
    message
  });

  for (const state of matchClients) {
    if (state.socket.readyState === WebSocket.OPEN) {
      state.socket.send(event);
    }
  }
}
export function attachLiveHub(server: Server) {
  const wss = new WebSocketServer({
    noServer: true
  });

  server.on("upgrade", (request, socket, head) => {
    let url: URL;

    try {
      url = new URL(request.url ?? "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }

    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }

    const matchId = url.searchParams.get("matchId");
    const sinceRaw = url.searchParams.get("since") ?? "0";

    if (
      !matchId ||
      !/^\d+$/.test(sinceRaw) ||
      !Number.isSafeInteger(Number(sinceRaw))
    ) {
      socket.write(
        "HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"
      );
      socket.destroy();
      return;
    }

    const since = Number(sinceRaw);

    wss.handleUpgrade(request, socket, head, (webSocket) => {
      const state: ClientState = {
        socket: webSocket,
        matchId,
        replaying: true,
        pending: []
      };

      if (!clients.has(matchId)) {
        clients.set(matchId, new Set());
      }

      clients.get(matchId)!.add(state);

      webSocket.on("close", () => removeClient(state));
      webSocket.on("error", () => removeClient(state));

      void replayMissedBalls(state, since);
    });
  });

  function broadcastBall(ball: SimulatedBall) {
    const matchClients = clients.get(ball.matchId);

    if (!matchClients) return;

    for (const state of matchClients) {
      if (state.replaying) {
        state.pending.push(ball);
      } else {
        sendBall(state, ball);
      }
    }
  }

  function broadcastCommentary(update: {
    matchId: string;
    seq: number;
    commentary: string;
  }) {
    const matchClients = clients.get(update.matchId);

    if (!matchClients) return;

    const event = JSON.stringify({
      type: "commentary",
      ...update
    });

    for (const state of matchClients) {
      if (state.socket.readyState === WebSocket.OPEN) {
        state.socket.send(event);
      }
    }
  }

  function close() {
    for (const matchClients of clients.values()) {
      for (const state of matchClients) {
        state.socket.close(1001, "Server shutting down");
      }
    }

    clients.clear();
    wss.close();
  }

  console.log("WebSocket live hub initialized.");

  return {
    broadcastBall,
    broadcastCommentary,
    close
  };
}
