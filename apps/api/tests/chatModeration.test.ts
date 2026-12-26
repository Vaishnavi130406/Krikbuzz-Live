import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from "vitest";

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: HeadersInit
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers
    }
  });
}

function moderationResponse(allowed: boolean, reason: string): Response {
  return jsonResponse({
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({ allowed, reason })
            }
          ]
        }
      }
    ]
  });
}

describe("chat moderation", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    process.env.GEMINI_API_KEY = "test-api-key";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  it("allows ordinary content and uses the configured generateContent endpoint", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      moderationResponse(true, "ordinary cricket discussion")
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );

    await expect(
      moderateChatMessage("Great match!")
    ).resolves.toEqual({
      allowed: true,
      reason: "ordinary cricket discussion"
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
      "gemini-3.5-flash-lite:generateContent"
    );
  });

  it("returns an abusive-content decision without saving or rewriting it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      moderationResponse(false, "abusive personal attack")
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );

    await expect(
      moderateChatMessage("Abusive sample")
    ).resolves.toEqual({
      allowed: false,
      reason: "abusive personal attack"
    });
  });

  it("recovers from a transient 503 with bounded retry", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        jsonResponse({
          error: {
            code: 503,
            status: "UNAVAILABLE",
            message: "Service temporarily unavailable."
          }
        }, 503)
      )
      .mockResolvedValueOnce(
        moderationResponse(true, "ok")
      );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );
    const promise = moderateChatMessage("Harmless cricket chat");

    await vi.runAllTimersAsync();

    await expect(promise).resolves.toEqual({
      allowed: true,
      reason: "ok"
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails closed after transient retries are exhausted", async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(jsonResponse({
        error: {
          code: 503,
          status: "UNAVAILABLE",
          message: "Service unavailable."
        }
      }, 503))
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );
    const promise = moderateChatMessage("Harmless cricket chat");
    const assertion = expect(promise).rejects.toMatchObject({
      httpStatus: 503,
      providerStatus: "UNAVAILABLE",
      attempts: 3
    });

    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("sets a cooldown after 429 and shares it across concurrent calls", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        jsonResponse({
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message: "Quota exceeded."
          }
        }, 429, { "Retry-After": "60" })
      )
      .mockResolvedValueOnce(
        moderationResponse(true, "ok")
      );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );
    const first = moderateChatMessage("First harmless message");

    await vi.advanceTimersByTimeAsync(0);

    const second = moderateChatMessage("Second harmless message");

    await expect(second).rejects.toMatchObject({
      httpStatus: 429,
      providerStatus: "RESOURCE_EXHAUSTED",
      attempts: 0
    });

    await vi.advanceTimersByTimeAsync(60_000);

    await expect(first).resolves.toEqual({
      allowed: true,
      reason: "ok"
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry invalid API keys or permission failures", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        error: {
          code: 400,
          status: "INVALID_ARGUMENT",
          message: "API key not valid."
        }
      }, 400)
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );

    await expect(
      moderateChatMessage("Harmless cricket chat")
    ).rejects.toMatchObject({
      httpStatus: 400,
      providerStatus: "INVALID_ARGUMENT",
      attempts: 1
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed on timeout without retrying", async () => {
    const fetchMock = vi.fn().mockRejectedValue(
      new DOMException("Timed out", "TimeoutError")
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );

    await expect(
      moderateChatMessage("Harmless cricket chat")
    ).rejects.toMatchObject({
      httpStatus: 504,
      providerStatus: "TIMEOUT",
      attempts: 1
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent identical moderation requests", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      moderationResponse(true, "ok")
    );
    vi.stubGlobal("fetch", fetchMock);

    const { moderateChatMessage } = await import(
      "../src/services/chatModeration.js"
    );

    const first = moderateChatMessage("Same harmless message");
    const second = moderateChatMessage("Same harmless message");

    await expect(Promise.all([first, second])).resolves.toEqual([
      { allowed: true, reason: "ok" },
      { allowed: true, reason: "ok" }
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
