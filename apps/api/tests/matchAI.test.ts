import { describe, expect, it } from "vitest";
import { buildBallCommentary, generateBallCommentary } from "../src/services/matchAI.js";
import {
  calculateMatchResult,
  createOutcome,
  type SimulatedBall
} from "../src/services/ballSimulator.js";

function makeBall(
  overrides: Partial<SimulatedBall> = {}
): SimulatedBall {
  return {
    matchId: "demo",
    seq: 1,
    inningsNumber: 1,
    overNumber: 0,
    ballInOver: 1,
    legalDelivery: true,
    batterRuns: 0,
    extras: 0,
    totalRuns: 0,
    wicket: false,
    commentary: "",
    createdAt: new Date().toISOString(),
    ...overrides
  };
}

describe("buildBallCommentary", () => {
  it("describes a wicket", () => {
    const result = buildBallCommentary(
      makeBall({ wicket: true })
    );

    expect(result).toContain("WICKET!");
    expect(result).toContain("1.1");
  });

  describe("demo match lifecycle", () => {
    it("forces a legal delivery after two consecutive illegal deliveries", () => {
      const outcome = createOutcome(1, 2);

      expect(outcome.legalDelivery).toBe(true);
    });

    it("calculates a run win", () => {
      expect(
        calculateMatchResult("Mumbai Meteors", "Delhi Dynamos", 180, 150, 5)
      ).toBe("Mumbai Meteors won by 30 runs.");
    });

    it("calculates a wicket win", () => {
      expect(
        calculateMatchResult("Mumbai Meteors", "Delhi Dynamos", 180, 181, 5)
      ).toBe("Delhi Dynamos won by 5 wickets.");
    });

    it("calculates a tie", () => {
      expect(
        calculateMatchResult("Mumbai Meteors", "Delhi Dynamos", 180, 180, 5)
      ).toBe("The match was tied.");
    });
  });

  it("includes runs when a wicket delivery also has runs", () => {
    const result = buildBallCommentary(
      makeBall({
        wicket: true,
        totalRuns: 1
      })
    );

    expect(result).toContain("1 run");
  });

  it("describes an illegal delivery without counting a legal ball", () => {
    const result = buildBallCommentary(
      makeBall({
        legalDelivery: false,
        extras: 1,
        totalRuns: 1
      })
    );

    expect(result).toContain("Extra delivery");
    expect(result).toContain("legal-ball count remains unchanged");
  });

  it("describes a six", () => {
    const result = buildBallCommentary(
      makeBall({
        batterRuns: 6,
        totalRuns: 6
      })
    );

    expect(result).toContain("SIX!");
    expect(result).toContain("1.1");
  });

  it("describes a four", () => {
    const result = buildBallCommentary(
      makeBall({
        batterRuns: 4,
        totalRuns: 4
      })
    );

    expect(result).toContain("FOUR!");
  });

  it("describes a dot ball", () => {
    const result = buildBallCommentary(makeBall());

    expect(result).toContain("Dot ball");
    expect(result).toContain("No runs scored");
  });

  it("describes ordinary runs with correct singular wording", () => {
    const oneRun = buildBallCommentary(
      makeBall({
        batterRuns: 1,
        totalRuns: 1
      })
    );

    const twoRuns = buildBallCommentary(
      makeBall({
        batterRuns: 2,
        totalRuns: 2
      })
    );

    expect(oneRun).toContain("1 run taken");
    expect(twoRuns).toContain("2 runs taken");
  });

  it("formats later overs correctly", () => {
    const result = buildBallCommentary(
      makeBall({
        overNumber: 9,
        ballInOver: 4,
        batterRuns: 1,
        totalRuns: 1
      })
    );

    expect(result).toContain("10.4");
  });
});


import { afterEach, vi } from "vitest";

const { queryMock, groqMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  groqMock: vi.fn()
}));

vi.mock("../src/db/pool.js", () => ({
  pool: { query: queryMock }
}));

vi.mock("../src/services/groqClient.js", () => ({
  groqChatCompletion: groqMock
}));

import { answerMatchQuestion } from "../src/services/matchAI.js";

describe("Groq-backed Ask Match", () => {
  afterEach(() => {
    queryMock.mockReset();
    groqMock.mockReset();
  });

  function setupMatchQueries() {
    queryMock
      .mockResolvedValueOnce({
        rows: [{
          id: "demo",
          home_team: "Mumbai Meteors",
          away_team: "Delhi Dynamos",
          status: "live",
          current_innings: 1
        }]
      })
      .mockResolvedValueOnce({
        rows: [{
          innings_number: 1,
          batting_team: "Mumbai Meteors",
          total_runs: 42,
          wickets: 2,
          legal_balls: 30,
          striker_id: 1,
          non_striker_id: 2,
          current_bowler_id: 3
        }]
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          { id: 1, player_name: "Batter One" },
          { id: 2, player_name: "Batter Two" },
          { id: 3, player_name: "Bowler One" }
        ]
      })
      .mockResolvedValueOnce({ rows: [] });
  }

  it("uses Groq for a supported score question", async () => {
    setupMatchQueries();
    groqMock.mockResolvedValue("Mumbai Meteors are 42/2 after 5.0 overs.");

    const answer = await answerMatchQuestion("demo", "What is the current score?");

    expect(answer).toBe("Mumbai Meteors are 42/2 after 5.0 overs.");
    expect(groqMock).toHaveBeenCalledOnce();

    const messages = groqMock.mock.calls[0][0];
    const suppliedData = JSON.parse(messages[1].content);

    expect(suppliedData).toHaveProperty("question");
    expect(suppliedData).toHaveProperty("verifiedAnswer");
    expect(suppliedData).not.toHaveProperty("matchContext");
    expect(messages[0].content).toContain(
  "Treat verifiedAnswer as the complete and exclusive source of facts."
);
  });

  it("does not call Groq for an unsupported question", async () => {
    setupMatchQueries();

    const answer = await answerMatchQuestion("demo", "What will happen tomorrow?");

    expect(answer).toBe(
      "I can't verify that information from the recorded match data."
    );
    expect(groqMock).not.toHaveBeenCalled();
  });

  it("returns the deterministic answer if Groq fails", async () => {
    setupMatchQueries();
    groqMock.mockRejectedValue(new Error("Provider unavailable"));

    const answer = await answerMatchQuestion("demo", "What is the current score?");

    expect(answer).toBe(
      "Mumbai Meteors are 42/2 after 5.0 overs in innings 1."
    );
  });

  it("refuses unavailable batter statistics without calling Groq", async () => {
    setupMatchQueries();

    const answer = await answerMatchQuestion("demo", "Who is the top scorer?");

    expect(answer).toBe(
      "Individual batter statistics are not available in the current match data."
    );
    expect(groqMock).not.toHaveBeenCalled();
  });

  it("returns null for a missing match", async () => {
    queryMock.mockResolvedValueOnce({ rows: [] });

    const answer = await answerMatchQuestion("missing", "What is the score?");

    expect(answer).toBeNull();
    expect(groqMock).not.toHaveBeenCalled();
  });

  it("uses the deterministic fallback when scorecard retrieval fails", async () => {
    setupMatchQueries();
    queryMock.mockRejectedValueOnce(new Error("Scorecard unavailable"));

    const answer = await answerMatchQuestion("demo", "Summarize the innings");

    expect(answer).toContain("Mumbai Meteors are 42/2 after 5.0 overs.");
    expect(answer).toContain("Run rate 8.40.");
    expect(groqMock).toHaveBeenCalledOnce();
  });
});


describe("Groq ball commentary", () => {
  afterEach(() => {
    groqMock.mockReset();
  });

  it("generates commentary from verified delivery data", async () => {
    groqMock.mockResolvedValue("A boundary! Four runs from the delivery.");

    const ball = makeBall({
      overNumber: 2,
      ballInOver: 3,
      batterRuns: 4,
      totalRuns: 4
    });

    const result = await generateBallCommentary(ball);

    expect(result).toBe("A boundary! Four runs from the delivery.");
    expect(groqMock).toHaveBeenCalledOnce();

    const messages = groqMock.mock.calls[0][0];
    const suppliedData = JSON.parse(messages[1].content);

    expect(suppliedData).toMatchObject({
      innings: 1,
      over: 3,
      delivery: 3,
      batterRuns: 4,
      totalRuns: 4,
      wicket: false
    });
  });

  it("returns null when Groq returns empty commentary", async () => {
    groqMock.mockResolvedValue("   ");

    const result = await generateBallCommentary(makeBall());

    expect(result).toBeNull();
  });

  it("rejects multiline commentary", async () => {
    groqMock.mockResolvedValue("A boundary!\nUnsupported extra claim.");

    const result = await generateBallCommentary(makeBall());

    expect(result).toBeNull();
  });

  it("returns null when Groq is unavailable", async () => {
    groqMock.mockRejectedValue(new Error("Provider unavailable"));

    const result = await generateBallCommentary(makeBall());

    expect(result).toBeNull();
  });
});
