import { afterEach, describe, expect, it, vi } from "vitest";
import { moderateChatMessage } from "../src/services/chatModeration.js";

describe("local chat moderation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    "Great match!",
    "What a brilliant six!",
    "I disagree with that decision.",
    "Mumbai played really well today.",
    "That was a terrible bowling spell."
  ])("allows ordinary cricket discussion: %s", async (message) => {
    await expect(moderateChatMessage(message)).resolves.toMatchObject({
      allowed: true
    });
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
  ])("blocks configured abusive content: %s", async (message) => {
    await expect(moderateChatMessage(message)).resolves.toMatchObject({
      allowed: false
    });
  });

  it("normalizes case and Unicode compatibility characters", async () => {
    await expect(
      moderateChatMessage("ＧＯ ＤＩＥ")
    ).resolves.toMatchObject({
      allowed: false
    });
  });

  it("does not call an external moderation API", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await moderateChatMessage("Great match!");

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
