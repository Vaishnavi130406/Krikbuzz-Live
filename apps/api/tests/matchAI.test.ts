import { describe, expect, it } from "vitest";
import { buildBallCommentary } from "../src/services/matchAI.js";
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
