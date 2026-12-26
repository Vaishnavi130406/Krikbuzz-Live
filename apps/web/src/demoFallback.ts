import type {
  Ball,
  Match,
  Scorecard,
  TimelineEvent,
  WinProbability,
} from './App'

export const demoMatch: Match = {
  id: 'demo-offline',
  homeTeam: 'Mumbai Meteors',
  awayTeam: 'Delhi Dynamos',
  status: 'live',
  currentInnings: 1,
  result: null,
  completedAt: null,
  innings: [{
    inningsNumber: 1,
    battingTeam: 'Mumbai Meteors',
    runs: 42,
    wickets: 1,
    legalBalls: 24,
    overs: '4.0',
    runRate: 10.5,
  }],
}

export const demoScorecard: Scorecard = {
  matchId: 'demo-offline',
  homeTeam: 'Mumbai Meteors',
  awayTeam: 'Delhi Dynamos',
  status: 'live',
  currentInnings: 1,
  result: null,
  completedAt: null,
  innings: [{
    inningsNumber: 1,
    battingTeam: 'Mumbai Meteors',
    runs: 42,
    wickets: 1,
    legalBalls: 24,
    overs: '4.0',
    runRate: 10.5,
    currentStrikerId: 1,
    currentNonStrikerId: 2,
    currentBowlerId: 12,
    playerDataAvailable: true,
    batting: [
      {
        playerId: 1,
        playerName: 'Aarav Sharma',
        battingOrder: 1,
        role: 'batter',
        runs: 22,
        ballsFaced: 11,
        fours: 2,
        sixes: 1,
        strikeRate: 200,
        dismissal: null,
        currentStriker: true,
        currentNonStriker: false,
      },
      {
        playerId: 2,
        playerName: 'Rohan Malik',
        battingOrder: 2,
        role: 'batter',
        runs: 17,
        ballsFaced: 10,
        fours: 2,
        sixes: 0,
        strikeRate: 170,
        dismissal: null,
        currentStriker: false,
        currentNonStriker: true,
      },
    ],
    bowling: [{
      playerId: 12,
      playerName: 'Arjun Verma',
      overs: '2.0',
      maidens: 0,
      runsConceded: 18,
      wickets: 1,
      economy: 9,
      wides: 1,
      noBalls: 0,
    }],
    extras: {
      total: 1,
      byes: 0,
      legByes: 0,
      wides: 1,
      noBalls: 0,
      penaltyRuns: 0,
      unavailable: 0,
    },
    fallOfWickets: [],
    partnerships: [],
  }],
}

export const demoTimeline: TimelineEvent[] = [{
  id: 'demo-timeline',
  innings: 1,
  seq: null,
  type: 'innings_start',
  title: 'Demo innings',
  description: 'This is a local demonstration because the API is unavailable.',
  over: null,
  createdAt: new Date().toISOString(),
}]

export const demoProbability: WinProbability = {
  home: 55,
  away: 45,
  estimate: 'deterministic',
  explanation: 'Local demo estimate. It is not server data.',
}

export function createDemoBall(seq: number): Ball {
  const runs = [0, 1, 2, 4, 6][seq % 5] ?? 0
  const overNumber = Math.floor((seq - 1) / 6)
  const ballInOver = ((seq - 1) % 6) + 1

  return {
    seq,
    inningsNumber: 1,
    overNumber,
    ballInOver,
    legalDelivery: true,
    batterRuns: runs,
    extras: 0,
    totalRuns: runs,
    wicket: false,
    commentary: `Demo delivery ${overNumber + 1}.${ballInOver}`,
    createdAt: new Date().toISOString(),
  }
}
