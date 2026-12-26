import { WebSocket } from "ws";

async function main() {
  const token = process.env.CHAT_TEST_TOKEN;
  if (!token) throw new Error("CHAT_TEST_TOKEN is missing.");

  const matchId = process.env.CHAT_TEST_MATCH_ID;

  if (
    !matchId ||
    matchId === "demo" ||
    matchId.startsWith("demo-v")
  ) {
    throw new Error(
      "CHAT_TEST_MATCH_ID must reference a non-public test match."
    );
  }

  const testText = `WebSocket delivery verification ${Date.now()}`;

  const socket = new WebSocket(
    `ws://localhost:8000/ws?matchId=${encodeURIComponent(matchId)}&since=999999999`
  );

  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
      setTimeout(() => reject(new Error("WebSocket connection timed out.")), 10000);
    });

    console.log("WebSocket connected.");

    const chatEvent = new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Timed out waiting for chat event.")),
        15000
      );

      socket.on("message", (raw) => {
        try {
          const event = JSON.parse(raw.toString());
          if (event.type === "chat" && event.message?.text === testText) {
            clearTimeout(timeout);
            resolve(event);
          }
        } catch {
          // Ignore non-JSON messages.
        }
      });
    });

    const response = await fetch(
      `http://localhost:8000/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ text: testText })
      }
    );

    const result = await response.json() as any;

    if (!response.ok) {
      throw new Error(`Chat POST failed: HTTP ${response.status}`);
    }

    console.log("HTTP chat POST succeeded.");

    const event = await chatEvent;

    console.log("WebSocket chat event received.");
    console.log("Message ID matches:", event.message.id === result.chatMessage.id);
    console.log("Message text matches:", event.message.text === testText);

    if (
      event.message.id !== result.chatMessage.id ||
      event.message.text !== testText
    ) {
      throw new Error("WebSocket event did not match the HTTP response.");
    }

    console.log("SUCCESS: Real-time chat delivery verified.");
  } finally {
    socket.close();
  }
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
});
