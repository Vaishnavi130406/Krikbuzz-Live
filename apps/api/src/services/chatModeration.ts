export type ModerationResult = {
  allowed: boolean;
  reason: string;
};

// Kept for compatibility with the existing chat route.
export class GeminiModerationError extends Error {
  readonly httpStatus?: number;
  readonly providerCode?: number;
  readonly providerStatus?: string;
  readonly retryAfterMs?: number;
  readonly attempts?: number;
  readonly safeMessage: string;

  constructor(message: string) {
    super(message);
    this.name = "GeminiModerationError";
    this.safeMessage = message;
  }
}

function normalizeMessage(message: string): string {
  return message
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const BLOCK_RULES: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern: /\b(?:i will|i'll|we will|we'll)\s+(?:kill|hurt|beat|attack|shoot|stab|rape)\s+(?:you|them|him|her)\b/i,
    reason: "Threatening violence"
  },
  {
    pattern: /\b(?:go die|kill yourself|hurt yourself|you deserve to die)\b/i,
    reason: "Encouraging self-harm or violence"
  },
  {
    pattern: /\b(?:you are|you're|you absolute|such a)\s+(?:(?:an?|the)\s+)?(?:idiot|moron|imbecile|dumbass|scumbag|worthless)\b/i,
    reason: "Abusive personal attack"
  },
  {
    pattern: /\b(?:send me nudes|show me your naked body|i want to rape you|i will rape you)\b/i,
    reason: "Sexual harassment"
  },
  {
    pattern: /\b(?:all|every)\s+(?:members of|people from)\s+(?:that group|those people)\s+(?:should|deserve to)\s+(?:die|be killed|be hurt)\b/i,
    reason: "Hateful or violent targeting"
  }
];

export async function moderateChatMessage(
  message: string
): Promise<ModerationResult> {
  const normalized = normalizeMessage(message);

  for (const rule of BLOCK_RULES) {
    if (rule.pattern.test(normalized)) {
      return {
        allowed: false,
        reason: rule.reason
      };
    }
  }

  return {
    allowed: true,
    reason: "No configured local moderation rule was triggered."
  };
}
