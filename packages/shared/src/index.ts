export type UserRole = "fan" | "admin";

export type RunsBucket = "0-5" | "6-10" | "11+";

export interface BallEvent {
  type: "ball";
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  totalRuns: number;
  wickets: number;
  legal: boolean;
  commentary?: string;
}
