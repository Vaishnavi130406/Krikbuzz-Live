import { WebSocket } from "ws";

const baseUrl = "http://localhost:8000";
const matchId = process.env.WS_TEST_MATCH_ID ?? "demo-v2";

function connectAndReceive(since: number, count: number): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(
      `ws://localhost:8000/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`
    );

    const sequences: number[] = [];
    let finished = false;

    const timer = setTimeout(() => {
      if (finished) return;
      finished = true;
      socket.close();
      reject(new Error(`Timed out. Received ${sequences.length}/${count}`));
    }, 12000);

    socket.on("message", (data) => {
      if (finished || sequences.length >= count) return;

      const message = JSON.parse(data.toString());

      if (message.type !== "ball" || !Number.isInteger(message.seq)) {
        finished = true;
        clearTimeout(timer);
        socket.close();
        reject(new Error("Invalid WebSocket event"));
        return;
      }

      sequences.push(message.seq);
      console.log("Received:", message.type, "seq =", message.seq);

      if (sequences.length === count) {
        finished = true;
        clearTimeout(timer);
        resolve(sequences);
        socket.close();
      }
    });

    socket.on("error", (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function main() {
  console.log("===== INITIAL CONNECTION =====");
  const first = await connectAndReceive(0, 3);

  console.log("Initial sequences:", first);

  if (first[1] !== first[0] + 1 || first[2] !== first[1] + 1) {
    throw new Error("Initial sequence is not consecutive");
  }

  console.log("===== RECONNECT REPLAY =====");
  const second = await connectAndReceive(first[2], 2);

  console.log("Reconnect sequences:", second);

  if (second[0] !== first[2] + 1 || second[1] !== second[0] + 1) {
    throw new Error("Reconnect did not resume from the correct sequence");
  }

  console.log("===== LIVE DELIVERY =====");

  const response = await fetch(
    `${baseUrl}/api/matches/${encodeURIComponent(matchId)}/balls?since=0`
  );
  const body = await response.json() as { balls: { seq: number }[] };

  const latestSeq = Math.max(...body.balls.map((ball) => ball.seq));
  console.log("Latest persisted sequence:", latestSeq);

  const live = await connectAndReceive(latestSeq, 1);

  console.log("Live sequence:", live);

  if (live[0] !== latestSeq + 1) {
    throw new Error(`Expected ${latestSeq + 1}, received ${live[0]}`);
  }

  console.log("SUCCESS: All three WebSocket checks passed.");
}

main().catch((error) => {
  console.error("FAILED:", error);
  process.exitCode = 1;
});
