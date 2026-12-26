type GroqMessage = {
  role: "system" | "user";
  content: string;
};

type GroqResponse = {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
};

export class GroqRequestError extends Error {
  constructor(
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "GroqRequestError";
  }
}

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_OUTPUT_TOKENS = 300;

export async function groqChatCompletion(
  messages: GroqMessage[],
  maxTokens = 300
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  const model = process.env.GROQ_MODEL || "openai/gpt-oss-20b";

  if (!apiKey) {
    throw new GroqRequestError("Groq is not configured.");
  }

  const boundedTokens = Math.max(
    1,
    Math.min(Math.floor(maxTokens), MAX_OUTPUT_TOKENS)
  );

  let response: Response;

  try {
    response = await fetch(GROQ_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages,
        max_completion_tokens: boundedTokens,
        temperature: 0.2
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new GroqRequestError("Groq request failed or timed out.");
  }

  if (!response.ok) {
    throw new GroqRequestError(
      `Groq returned HTTP ${response.status}.`,
      response.status
    );
  }

  let data: GroqResponse;

  try {
    data = await response.json() as GroqResponse;
  } catch {
    throw new GroqRequestError("Groq returned an invalid response.");
  }

  const content = data.choices?.[0]?.message?.content?.trim();

  if (!content) {
    throw new GroqRequestError("Groq returned an empty response.");
  }

  return content;
}
