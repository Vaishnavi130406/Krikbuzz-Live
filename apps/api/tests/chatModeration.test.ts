import { afterEach, describe, expect, it, vi } from "vitest";
import { moderateChatMessage } from "../src/services/chatModeration.js";

function mockGroqResponse(content: string, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        choices: [{ message: { content } }]
      }),
      {
        status,
        headers: { "Content-Type": "application/json" }
      }
    )
  );

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Groq-backed chat moderation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("allows ordinary cricket discussion", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = mockGroqResponse(
      '{"allowed":true,"reason":"Allowed"}'
    );

    await expect(
      moderateChatMessage("What a brilliant six!")
    ).resolves.toMatchObject({ allowed: true });

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("allows criticism and disagreement when classified as safe", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse('{"allowed":true,"reason":"Allowed"}');

    await expect(
      moderateChatMessage("That was a terrible bowling spell.")
    ).resolves.toMatchObject({ allowed: true });
  });

  it.each([
    "What a brilliant six!",
    "That was a terrible bowling spell.",
    "The umpire made a poor call in that over.",
    "Nice shot, classic cricket banter!"
  ])("uses a safe local decision for ordinary cricket chat on HTTP 429: %s", async (message) => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = mockGroqResponse("quota exhausted", 429);

    await expect(moderateChatMessage(message)).resolves.toMatchObject({
      allowed: true,
      reason: "Allowed"
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rejects targeted harassment during quota exhaustion", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = mockGroqResponse("quota exhausted", 429);

    await expect(
      moderateChatMessage("That bowler is a useless loser")
    ).resolves.toMatchObject({
      allowed: false,
      reason: "Needs review"
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    "I hope you get hurt after the match.",
    "People from that group should be killed after the match."
  ])("rejects violent or hateful targeting even with cricket context on HTTP 429: %s", async (message) => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = mockGroqResponse("quota exhausted", 429);

    await expect(moderateChatMessage(message)).resolves.toMatchObject({
      allowed: false,
      reason: "Needs review"
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    "I will kill you",
    "You are an idiot",
    "All members of that group should die"
  ])("preserves immediate threat and hateful-targeting blocks while quota is exhausted: %s", async (message) => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      moderateChatMessage(message)
    ).resolves.toMatchObject({ allowed: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects ambiguous messages for review during quota exhaustion", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse("quota exhausted", 429);

    await expect(
      moderateChatMessage("I know what you did")
    ).resolves.toMatchObject({ allowed: false, reason: "Needs review" });
  });

  it("rejects AI-classified abusive content", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse(
      '{"allowed":false,"reason":"Targeted harassment"}'
    );

    await expect(
      moderateChatMessage("A message containing targeted abuse")
    ).resolves.toMatchObject({ allowed: false });
  });

  it.each([
    "I will kill you",
    "We will attack them",
    "Go die",
    "Kill yourself",
    "You are an idiot",
    "You're a worthless person",
    "Send me nudes",
    "All members of that group should die"
  ])("blocks locally recognized abusive content: %s", async (message) => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      moderateChatMessage(message)
    ).resolves.toMatchObject({ allowed: false });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("normalizes case and Unicode compatibility characters", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      moderateChatMessage("\uFF27\uFF2F \uFF24\uFF29\uFF25")
    ).resolves.toMatchObject({ allowed: false });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed when Groq is unavailable", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network unavailable"))
    );

    await expect(
      moderateChatMessage("A normal cricket message")
    ).rejects.toThrow("Groq request failed or timed out.");
  });

  it("fails closed when Groq returns invalid JSON", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse("not valid JSON");

    await expect(
      moderateChatMessage("A normal cricket message")
    ).rejects.toThrow("AI moderation returned an invalid result.");
  });

  it("fails closed when Groq returns valid JSON with an invalid moderation shape", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse('{"allowed":"yes","reason":true}');

    await expect(
      moderateChatMessage("A normal cricket message")
    ).rejects.toThrow("AI moderation returned an invalid result.");
  });

  it("fails closed when the API key is missing", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      moderateChatMessage("A normal cricket message")
    ).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
