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
    ).rejects.toThrow("AI moderation provider unavailable.");
  });

  it("fails closed when Groq returns invalid JSON", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    mockGroqResponse("not valid JSON");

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
