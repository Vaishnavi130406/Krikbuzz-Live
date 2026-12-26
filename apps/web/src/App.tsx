import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AppNavbar,
  ConfirmationModal,
  OverTracker,
  PageHeader,
  StatusBadge,
  SyncInspectorDrawer,
} from './components/ui'
import { ScorecardAnalytics } from './components/analytics'
import {
  createDemoBall,
  demoMatch,
  demoProbability,
  demoScorecard,
  demoTimeline,
} from './demoFallback'
import './App.css'

type Achievement = { key: string; earnedAt: string }
type User = {
  id: string
  name: string
  email: string
  role: 'fan' | 'admin'
  achievements?: Achievement[]
}

type Innings = {
  inningsNumber: number
  battingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
}
export type Match = {
  id: string
  homeTeam: string
  awayTeam: string
  status: string
  currentInnings: number
  result: string | null
  completedAt: string | null
  innings: Innings[]
}
type BattingStat = {
  playerId: number
  playerName: string
  battingOrder: number
  role: string
  runs: number
  ballsFaced: number
  fours: number
  sixes: number
  strikeRate: number
  dismissal: string | null
  currentStriker: boolean
  currentNonStriker: boolean
}
type BowlingStat = {
  playerId: number
  playerName: string
  overs: string
  maidens: number
  runsConceded: number
  wickets: number
  economy: number
  wides: number
  noBalls: number
}
type FallOfWicket = {
  playerId: number
  playerName: string
  dismissalKind: string
  score: number
  wickets: number
  over: string
  seq: number
}
type Partnership = {
  playerIds: number[]
  playerNames: string[]
  runs: number
  balls: number
  startSeq: number
  endSeq: number | null
  endedByWicket: boolean
}
type ScorecardInnings = {
  inningsNumber: number
  battingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  runRate: number
  currentStrikerId: number | null
  currentNonStrikerId: number | null
  currentBowlerId: number | null
  playerDataAvailable: boolean
  batting: BattingStat[]
  bowling: BowlingStat[]
  extras: {
    total: number
    byes: number
    legByes: number
    wides: number
    noBalls: number
    penaltyRuns: number
    unavailable: number
  }
  fallOfWickets: FallOfWicket[]
  partnerships: Partnership[]
}
export type Scorecard = {
  matchId: string
  homeTeam: string
  awayTeam: string
  status: string
  currentInnings: number
  result: string | null
  completedAt: string | null
  innings: ScorecardInnings[]
}
export type TimelineEvent = {
  id: string
  innings: number
  seq: number | null
  type: string
  title: string
  description: string
  over: string | null
  createdAt: string
}
export type WinProbability = {
  home: number
  away: number
  estimate: 'deterministic'
  explanation: string
}
export type Ball = {
  seq: number
  inningsNumber: number
  overNumber: number
  ballInOver: number
  legalDelivery: boolean
  batterRuns: number
  extras: number
  totalRuns: number
  wicket: boolean
  commentary?: string | null
  createdAt?: string
  strikerId?: number
  nonStrikerId?: number
  bowlerId?: number
  dismissedPlayerId?: number
  dismissalKind?: string
  shotX?: number
  shotY?: number
}
type Shot = {
  seq: number
  innings: number
  strikerId: number | null
  batterRuns: number
  totalRuns: number
  wicket: boolean
  x: number
  y: number
}
type ChatMessage = {
  id: string
  matchId: string
  userId: string
  name: string
  role: 'fan' | 'admin'
  text: string
  createdAt: string
}
type Leader = {
  user_id: string
  name: string
  points: number
  predictions: number
  scored_predictions: number
  achievements?: Achievement[]
}
type PredictionHistory = {
  history: Array<{
    id: string
    innings: number
    over: number
    bucket: '0-5' | '6-10' | '11+'
    points: number
    scored: boolean
    status: 'pending' | 'correct' | 'adjacent' | 'incorrect'
    createdAt: string
  }>
  summary: {
    totalPredictions: number
    pending: number
    correct: number
    adjacent: number
    incorrect: number
    points: number
    accuracy: number
    currentStreak: number
    bestStreak: number
  }
  achievements: Achievement[]
}
type PredictionSubmission = {
  matchId: string
  innings: number
  over: number
  message: string
}

type AssistantHistoryItem = {
  question: string
  answer: string
}

type Page = 'live' | 'scorecard' | 'predictions' | 'community' | 'assistant'

const PAGE_HASHES: Record<Page, string> = {
  live: 'live',
  scorecard: 'scorecard',
  predictions: 'predictions',
  community: 'community',
  assistant: 'assistant',
}

function pageFromHash(): Page {
  const hash = window.location.hash.replace('#', '')

  if (hash === 'match') return 'live'
  if (hash === 'scorecard') return 'scorecard'
  if (hash === 'predictions') return 'predictions'
  if (hash === 'community') return 'community'
  if (hash === 'assistant') return 'assistant'

  return 'live'
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '')
const API = `${API_BASE_URL}/api`
const MATCH_ID = 'demo-v2'

class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const SUGGESTED_QUESTIONS = [...new Set([
  'What is the current score?',
  'Who is batting?',
  'Who is bowling?',
  'How many overs are remaining?',
  'What happened in the last over?',
  'Show the fall of wickets.',
  'Summarize the current innings.',
  'What is the current run rate?',
])]

const ACHIEVEMENT_LABELS: Record<string, string> = {
  first_prediction: 'First prediction',
  prediction_streak: 'Prediction streak',
  accurate_predictor: 'Accurate predictor',
  active_fan: 'Active fan',
  chat_contributor: 'Chat contributor',
  match_expert: 'Match expert',
}

async function request<T>(
  path: string,
  token?: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 15000, ...fetchOptions } = options
  const headers = new Headers(fetchOptions.headers)
  headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetch(`${API}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    })
    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new ApiError(
        data.error || `Request failed (${response.status})`,
        response.status,
      )
    }

    return data as T
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.', { cause: error })
    }

    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

function overs(balls: number) {
  return `${Math.floor(balls / 6)}.${balls % 6}`
}

function deliveryLabel(ball: Ball) {
  if (ball.wicket) return 'W'
  if (ball.extras > 0 && ball.batterRuns === 0) return `${ball.totalRuns} wd`
  if (ball.totalRuns === 4) return '4'
  if (ball.totalRuns === 6) return '6'
  return String(ball.totalRuns)
}

function teamInitials(name: string | undefined, fallback: string) {
  return name?.trim().split(/\s+/).filter(Boolean).slice(0, 3)
    .map(part => part.charAt(0)).join('').toUpperCase() || fallback
}

function App() {
  const [activePage, setActivePage] = useState<Page>(pageFromHash)
  const [demoMode, setDemoMode] = useState(false)
  const [match, setMatch] = useState<Match | null>(null)
  const [scorecard, setScorecard] = useState<Scorecard | null>(null)
  const [timeline, setTimeline] = useState<TimelineEvent[]>([])
  const [probability, setProbability] = useState<WinProbability | null>(null)
  const [shots, setShots] = useState<Shot[]>([])
  const [wagonBatter, setWagonBatter] = useState('all')
  const [wagonInnings, setWagonInnings] = useState('all')
  const [selectedInnings, setSelectedInnings] = useState(1)
  const [balls, setBalls] = useState<Ball[]>([])
  const [allBalls, setAllBalls] = useState<Ball[]>([])
  const [leaders, setLeaders] = useState<Leader[]>([])
  const [leaderboardLoading, setLeaderboardLoading] = useState(false)
  const [leaderboardError, setLeaderboardError] = useState('')
  const [predictionHistory, setPredictionHistory] = useState<PredictionHistory | null>(null)
  const [predictionHistoryError, setPredictionHistoryError] = useState('')
  const [predictionLoading, setPredictionLoading] = useState(false)
  const [predictionSubmitting, setPredictionSubmitting] = useState(false)
  const [predictionError, setPredictionError] = useState('')
  const [predictionSubmission, setPredictionSubmission] = useState<PredictionSubmission | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [chatLoading, setChatLoading] = useState(false)
  const [chatSending, setChatSending] = useState(false)
  const [chatError, setChatError] = useState('')
  const [user, setUser] = useState<User | null>(null)
  const [token, setToken] = useState(() => localStorage.getItem('krikbuzz_token') || '')
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
  const [authName, setAuthName] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [chatText, setChatText] = useState('')
  const [reactionCounts, setReactionCounts] = useState({
    fire: 0,
    cricket: 0,
    surprise: 0,
    applause: 0,
  })
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [assistantLoading, setAssistantLoading] = useState(false)
  const [assistantError, setAssistantError] = useState('')
  const [assistantHistory, setAssistantHistory] = useState<AssistantHistoryItem[]>([])
  const [bucket, setBucket] = useState<'0-5' | '6-10' | '11+'>('6-10')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'feed' | 'chat' | 'leaderboard'>('feed')
  const [connection, setConnection] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const [cursorValue, setCursorValue] = useState(0)
  const [reconnectAttempts, setReconnectAttempts] = useState(0)
  const [replayedBalls, setReplayedBalls] = useState(0)
  const [replayRequest, setReplayRequest] = useState<{ matchId: string; since: number; through: number; id: number } | null>(null)
  const [replayingMatchId, setReplayingMatchId] = useState<string | null>(null)
  const [lastSync, setLastSync] = useState('Waiting for synchronization')
  const [syncOpen, setSyncOpen] = useState(false)
  const [simulateConfirmOpen, setSimulateConfirmOpen] = useState(false)
  const cursor = useRef(0)
  const replayId = useRef(0)
  const chatMessagesRef = useRef<HTMLDivElement>(null)
  const activeMatchId = match?.id ?? MATCH_ID
  const replaying = replayingMatchId === match?.id

  const startVoiceInput = () => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string
        interimResults: boolean
        onresult: (event: {
          results: ArrayLike<ArrayLike<{ transcript: string }>>
        }) => void
        onerror: () => void
        start: () => void
      }
      webkitSpeechRecognition?: new () => {
        lang: string
        interimResults: boolean
        onresult: (event: {
          results: ArrayLike<ArrayLike<{ transcript: string }>>
        }) => void
        onerror: () => void
        start: () => void
      }
    }
    const Recognition =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition

    if (!Recognition) {
      setAssistantError('Voice input is not supported by this browser.')
      return
    }

    const recognition = new Recognition()
    recognition.lang = 'en-IN'
    recognition.interimResults = false
    recognition.onresult = event => {
      const transcript = event.results[0]?.[0]?.transcript

      if (transcript) {
        setQuestion(transcript)
      }
    }
    recognition.onerror = () => {
      setAssistantError('Voice input was unavailable. Type your question instead.')
    }
    recognition.start()
  }

  const handleUnauthorized = useCallback((error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 401) return false

    localStorage.removeItem('krikbuzz_token')
    setToken('')
    setUser(null)
    setMessages([])
    setPredictionHistory(null)
    setPredictionHistoryError('')
    setPredictionError('')
    setPredictionSubmission(null)
    setChatError('')
    setAuthOpen(true)
    setNotice('Your session expired. Sign in again to continue.')
    return true
  }, [])

  useEffect(() => {
    const handleHashChange = () => setActivePage(pageFromHash())
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const navigateToPage = (page: Page) => {
    setActivePage(page)
    window.location.hash = PAGE_HASHES[page]
  }

  const loadMatch = useCallback(async () => {
    try {
      const data = await request<{ matches: Match[] }>('/matches')
      setDemoMode(false)
      setMatch(previous => {
        const preserved = data.matches.find(item => item.id === previous?.id)
        const liveMatch = data.matches.find(item => item.status === 'live')
        const found = preserved?.status === 'live'
          ? preserved
          : liveMatch ?? preserved ?? data.matches[0]

        return found ?? previous
      })
    } catch (error) {
      setDemoMode(true)
      setMatch(demoMatch)
      setScorecard(demoScorecard)
      setTimeline(demoTimeline)
      setProbability(demoProbability)
      setShots([])
      setConnection('offline')
      setCursorValue(0)
      setBalls([])
      setNotice(error instanceof Error ? error.message : 'Unable to load match')
    }
  }, [])

  useEffect(() => {
    if (!demoMode) return

    const timer = window.setInterval(() => {
      setBalls(previous => {
        const seq = previous.length > 0
          ? Math.max(...previous.map(ball => ball.seq)) + 1
          : 1
        setCursorValue(seq)
        return [createDemoBall(seq), ...previous].slice(0, 35)
      })
      setMatch(previous => {
        if (!previous) return demoMatch

        const innings = previous.innings.find(
          item => item.inningsNumber === previous.currentInnings
        )
        if (!innings) return previous

        const nextLegalBalls = innings.legalBalls + 1
        const nextRuns = innings.runs + (nextLegalBalls % 5)

        return {
          ...previous,
          innings: previous.innings.map(item =>
            item.inningsNumber === previous.currentInnings
              ? {
                  ...item,
                  runs: nextRuns,
                  legalBalls: nextLegalBalls,
                  overs: `${Math.floor(nextLegalBalls / 6)}.${nextLegalBalls % 6}`,
                  runRate: nextLegalBalls > 0
                    ? Number((nextRuns / (nextLegalBalls / 6)).toFixed(2))
                    : 0,
                }
              : item
          ),
        }
      })
    }, 2500)

    return () => window.clearInterval(timer)
  }, [demoMode])

  const loadScorecard = useCallback(async () => {
    try {
      const data = await request<{ scorecard: Scorecard }>(`/matches/${activeMatchId}/scorecard`)
      setScorecard(data.scorecard)
      setSelectedInnings(previous =>
        data.scorecard.innings.some(item => item.inningsNumber === previous)
          ? previous
          : data.scorecard.currentInnings
      )
    } catch {
      // Preserve the last successful scorecard while the API reconnects.
    }
  }, [activeMatchId])

  const loadTimeline = useCallback(async () => {
    try {
      const data = await request<{ timeline: TimelineEvent[] }>(`/matches/${activeMatchId}/timeline`)
      setTimeline(data.timeline)
    } catch {
      // Preserve the last successful timeline.
    }
  }, [activeMatchId])

  const loadProbability = useCallback(async () => {
    try {
      const data = await request<{ probability: WinProbability }>(`/matches/${activeMatchId}/probability`)
      setProbability(data.probability)
    } catch {
      // Preserve the last successful estimate.
    }
  }, [activeMatchId])

  const loadShots = useCallback(async () => {
    try {
      const data = await request<{ shots: Shot[] }>(`/matches/${activeMatchId}/shots`)
      setShots(data.shots)
    } catch {
      // Keep the last successful coordinate set.
    }
  }, [activeMatchId])

  const loadLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true)
    setLeaderboardError('')
    try {
      const data = await request<{ leaderboard: Leader[] }>(`/matches/${activeMatchId}/leaderboard`)
      setLeaders(data.leaderboard)
    } catch (error) {
      setLeaderboardError(
        error instanceof Error ? error.message : 'Unable to load leaderboard.'
      )
    } finally {
      setLeaderboardLoading(false)
    }
  }, [activeMatchId])

  const loadPredictionHistory = useCallback(async (authToken: string) => {
    setPredictionLoading(true)
    setPredictionHistoryError('')
    try {
      const data = await request<{ history: PredictionHistory['history']; summary: PredictionHistory['summary']; achievements: Achievement[] }>(
        `/matches/${activeMatchId}/predictions`,
        authToken
      )
      setPredictionHistory({
        history: data.history,
        summary: data.summary,
        achievements: data.achievements,
      })
    } catch (error) {
      if (handleUnauthorized(error)) return
      setPredictionHistoryError(
        error instanceof Error ? error.message : 'Unable to load prediction history.'
      )
    } finally {
      setPredictionLoading(false)
    }
  }, [activeMatchId, handleUnauthorized])

  const loadChat = useCallback(async (authToken: string) => {
    setChatLoading(true)
    setChatError('')
    try {
      const data = await request<{ messages: ChatMessage[] }>(`/matches/${activeMatchId}/chat`, authToken)
      setMessages(data.messages)
    } catch (error) {
      if (handleUnauthorized(error)) return
      setChatError(error instanceof Error ? error.message : 'Unable to load chat.')
    } finally {
      setChatLoading(false)
    }
  }, [activeMatchId, handleUnauthorized])

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void loadMatch()
      void loadScorecard()
      void loadTimeline()
      void loadProbability()
      void loadShots()
      void loadLeaderboard()
    }, 0)
    const timer = window.setInterval(() => {
      void loadMatch()
      void loadScorecard()
      void loadTimeline()
      void loadProbability()
      void loadShots()
      void loadLeaderboard()
    }, 5000)
    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(timer)
    }
  }, [loadMatch, loadScorecard, loadTimeline, loadProbability, loadShots, loadLeaderboard])

  useEffect(() => {
    if (!token) {
      return
    }
    request<{ user: User }>('/auth/me', token)
      .then(data => {
        setUser(data.user)
      })
      .catch(() => {
        localStorage.removeItem('krikbuzz_token')
        setToken('')
        setUser(null)
        setMessages([])
        setPredictionHistory(null)
      })
  }, [token])

  useEffect(() => {
    const refreshTimer = window.setTimeout(() => {
      if (activePage === 'predictions' && token) {
        void loadMatch()
        void loadPredictionHistory(token)
      }

      if (activePage === 'community' && token) {
        void loadMatch()
        void loadChat(token)
        void loadLeaderboard()
      }

      if (activePage === 'assistant') {
        void loadMatch()
      }
    }, 0)

    return () => window.clearTimeout(refreshTimer)
  }, [
    activePage,
    token,
    loadMatch,
    loadPredictionHistory,
    loadChat,
    loadLeaderboard,
  ])

  useEffect(() => {
    if (!match?.id) return
    const requestedReplay = replayRequest?.matchId === match.id ? replayRequest : null
    if (!requestedReplay) cursor.current = 0
    let firstConnection = true
    let stopped = false
    let socket: WebSocket | null = null
    let retryTimer = 0
    let retryDelay = 1000

    const connect = async () => {
      const initialConnection = firstConnection
      if (firstConnection) {
        if (!requestedReplay) {
          setCursorValue(0)
          setBalls([])
          setAllBalls([])
        } else {
          cursor.current = requestedReplay.since
        }
        firstConnection = false
      }
      setConnection('connecting')
      if (!requestedReplay || !initialConnection) {
        try {
          const data = await request<{ balls: Ball[] }>(`/matches/${match.id}/balls?since=0`)
          if (stopped) return
          const history = data.balls
          const latest = history.length ? Math.max(...history.map(ball => ball.seq)) : 0
          cursor.current = latest
          setCursorValue(latest)
          setBalls(history.slice(-35).reverse())
          setAllBalls(history)
        } catch {
          if (!stopped) setNotice('Could not load the delivery feed.')
        }
      }

      if (stopped) return
      const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
      const wsBase = API_BASE_URL
        ? API_BASE_URL.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:')
        : `${scheme}//${window.location.host}`

      const since = requestedReplay && initialConnection
        ? requestedReplay.since
        : cursor.current

      socket = new WebSocket(
        `${wsBase}/ws?matchId=${encodeURIComponent(match.id)}&since=${since}`
      )

      socket.onopen = () => {
        retryDelay = 1000
        setConnection('live')
        setLastSync(new Date().toISOString())
      }
      socket.onmessage = event => {
        try {
          const payload = JSON.parse(event.data) as Record<string, unknown>
          if (payload.type === 'ball') {
            const ball = payload as unknown as Ball
            if (ball.seq > cursor.current + 1) {
              setReplayedBalls(previous =>
                previous + (ball.seq - cursor.current - 1)
              )
            }
            cursor.current = Math.max(cursor.current, ball.seq)
            setCursorValue(cursor.current)
            if (requestedReplay && ball.seq >= requestedReplay.through) setReplayingMatchId(null)
            setLastSync(new Date().toISOString())
            setBalls(previous =>
              [ball, ...previous.filter(item => item.seq !== ball.seq)]
                .sort((a, b) => b.seq - a.seq)
                .slice(0, 35)
            )
            setAllBalls(previous =>
              [ball, ...previous.filter(item => item.seq !== ball.seq)]
                .sort((a, b) => a.seq - b.seq)
            )
            void loadMatch()
            void loadScorecard()
            void loadTimeline()
            void loadProbability()
            void loadShots()
            void loadLeaderboard()
          } else if (payload.type === 'commentary') {
            const seq = Number(payload.seq)
            setBalls(previous => previous.map(ball =>
              ball.seq === seq ? { ...ball, commentary: String(payload.commentary || '') } : ball,
            ))
          } else if (payload.type === 'chat' && payload.message) {
            const message = payload.message as ChatMessage
            setMessages(previous => previous.some(item => item.id === message.id)
              ? previous
              : [...previous, message].slice(-60))
          }
        } catch {
          // Ignore malformed socket messages without breaking the live connection.
        }
      }
      socket.onclose = () => {
        if (stopped) return
        setConnection('offline')
        setReconnectAttempts(previous => previous + 1)
        retryTimer = window.setTimeout(() => {
          retryDelay = Math.min(retryDelay * 2, 10000)
          void connect()
        }, retryDelay)
      }
      socket.onerror = () => socket?.close()
    }

    void connect()
    return () => {
      stopped = true
      window.clearTimeout(retryTimer)
      socket?.close()
    }
  }, [match?.id, replayRequest, loadMatch, loadScorecard, loadTimeline, loadProbability, loadShots, loadLeaderboard])

  useEffect(() => {
    const container = chatMessagesRef.current

    if (container) {
      container.scrollTop = container.scrollHeight
    }
  }, [messages, activePage])

  const signOut = () => {
    localStorage.removeItem('krikbuzz_token')
    setToken('')
    setUser(null)
    setMessages([])
    setPredictionHistory(null)
    setPredictionHistoryError('')
    setPredictionError('')
    setPredictionSubmission(null)
    setChatError('')
    setNotice('You have signed out.')
  }

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const path = authMode === 'signup' ? '/auth/signup' : '/auth/login'
      const body = authMode === 'signup'
        ? { name: authName, email: authEmail, password: authPassword }
        : { email: authEmail, password: authPassword }
      const data = await request<{ token: string; user: User }>(path, undefined, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      localStorage.setItem('krikbuzz_token', data.token)
      setToken(data.token)
      setUser(data.user)
      setAuthOpen(false)
      setAuthPassword('')
      const welcomeNotice = `Welcome${data.user.name ? `, ${data.user.name}` : ''}.`
      if (!sessionStorage.getItem('krikbuzz_welcome_dismissed')) setNotice(welcomeNotice)
      void loadChat(data.token)
      void loadPredictionHistory(data.token)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Authentication failed.')
    } finally {
      setBusy(false)
    }

  }

  const confirmSimulation = async () => {
    if (!user || user.role !== 'admin' || !token || !match) {
      setSimulateConfirmOpen(false)
      setAuthOpen(true)
      return
    }

    setBusy(true)
    setNotice('')

    try {
      await request<{ ball: Ball }>(
        `/matches/${match.id}/simulate`,
        token,
        { method: 'POST' }
      )
      setNotice('A delivery was simulated.')
      setSimulateConfirmOpen(false)
      void loadMatch()
      void loadScorecard()
      void loadTimeline()
      void loadProbability()
      void loadShots()
    } catch (error) {
      if (handleUnauthorized(error)) {
        setSimulateConfirmOpen(false)
        return
      }
      setNotice(
        error instanceof Error
          ? error.message
          : 'Unable to simulate a delivery.'
      )
    } finally {
      setBusy(false)
    }
  }

  const replayRecentDeliveries = () => {
    if (!match || cursor.current < 1 || replaying) return
    const latest = cursor.current
    const replayCount = Math.min(6, Math.max(1, allBalls.length))
    replayId.current += 1
    setReplayingMatchId(match.id)
    setReplayRequest({
      matchId: match.id,
      since: Math.max(0, latest - replayCount),
      through: latest,
      id: replayId.current,
    })
  }

  const dismissNotice = () => {
    if (notice.startsWith('Welcome')) sessionStorage.setItem('krikbuzz_welcome_dismissed', '1')
    setNotice('')
  }

  const submitPrediction = async () => {
    if (predictionSubmitting) return

    if (!user || !token || !match) {
      setAuthOpen(true)
      return
    }
    const innings = match.innings.find(item => item.inningsNumber === match.currentInnings)
    if (!innings) return
    const currentOver = Math.floor(innings.legalBalls / 6)
    const targetOver = innings.legalBalls % 6 === 0 ? currentOver : currentOver + 1
    setPredictionSubmitting(true)
    setPredictionError('')
    setPredictionSubmission(null)
    setNotice('')
    try {
      await request(`/matches/${match.id}/predictions`, token, {
        method: 'POST',
        body: JSON.stringify({ innings: match.currentInnings, over: targetOver, bucket }),
      })
      const success = `Prediction saved for over ${targetOver + 1}.`
      setPredictionSubmission({
        matchId: match.id,
        innings: match.currentInnings,
        over: targetOver,
        message: success,
      })
      setNotice(success)
      await Promise.all([
        loadLeaderboard(),
        loadPredictionHistory(token),
      ])
    } catch (error) {
      if (handleUnauthorized(error)) return
      const message =
        error instanceof Error ? error.message : 'Prediction failed.'
      setPredictionError(message)
      setNotice(message)
    } finally {
      setPredictionSubmitting(false)
    }
  }

  const submitChat = async (event: FormEvent) => {
    event.preventDefault()
    if (chatSending) return

    if (!token || !user) {
      setAuthOpen(true)
      return
    }
    if (!chatText.trim()) return
    setChatSending(true)
    setChatError('')
    try {
      const data = await request<{ chatMessage: ChatMessage }>(`/matches/${activeMatchId}/chat`, token, {
        method: 'POST',
        body: JSON.stringify({ text: chatText.trim() }),
      })
      setMessages(previous => previous.some(item => item.id === data.chatMessage.id)
        ? previous
        : [...previous, data.chatMessage].slice(-60))
      setChatText('')
      setChatError('')
      setNotice('')
    } catch (error) {
      if (handleUnauthorized(error)) return
      const message =
        error instanceof Error ? error.message : 'Unable to send message.'
      setNotice(message)
      setChatError(message)
    } finally {
      setChatSending(false)
    }
  }

  const submitAssistantQuestion = async (questionText: string) => {
    if (assistantLoading) return

    if (!token || !user) {
      setAuthOpen(true)
      return
    }

    const trimmedQuestion = questionText.trim()

    if (!trimmedQuestion) {
      setAssistantError('Enter a question about the match.')
      return
    }

    setAssistantLoading(true)
    setAssistantError('')
    setAnswer('')

    try {
      const data = await request<{ answer: string }>(`/matches/${activeMatchId}/ask`, token, {
        method: 'POST',
        body: JSON.stringify({ question: trimmedQuestion }),
      })
      setAnswer(data.answer)
      setAssistantHistory(previous => [
        ...previous,
        { question: trimmedQuestion, answer: data.answer },
      ].slice(-8))
    } catch (error) {
      if (handleUnauthorized(error)) return
      setAssistantError(
        error instanceof Error
          ? error.message
          : 'The match assistant is unavailable.'
      )
    } finally {
      setAssistantLoading(false)
    }
  }

  const askMatch = async (event: FormEvent) => {
    event.preventDefault()
    await submitAssistantQuestion(question)
  }

  const current = match?.innings.find(item => item.inningsNumber === match.currentInnings)
  const matchScorecard = scorecard?.matchId === activeMatchId ? scorecard : null
  const activeScorecard = matchScorecard?.innings.find(
    item =>
      item.inningsNumber === (
        activePage === 'scorecard'
          ? selectedInnings
          : matchScorecard?.currentInnings
      )
  ) ?? matchScorecard?.innings.find(
    item => item.inningsNumber === matchScorecard?.currentInnings
  )
  const striker = activeScorecard?.batting.find(
    item => item.playerId === activeScorecard.currentStrikerId
  )
  const nonStriker = activeScorecard?.batting.find(
    item => item.playerId === activeScorecard.currentNonStrikerId
  )
  const bowler = activeScorecard?.bowling.find(
    item => item.playerId === activeScorecard.currentBowlerId
  )
  const strikerRecent = balls
    .filter(ball => ball.strikerId === activeScorecard?.currentStrikerId)
    .slice(0, 5)
  const nonStrikerRecent = balls
    .filter(ball => ball.strikerId === activeScorecard?.currentNonStrikerId)
    .slice(0, 5)
  const bowlerRecent = balls
    .filter(ball => ball.bowlerId === activeScorecard?.currentBowlerId)
    .slice(0, 5)
  const filteredShots = shots.filter(shot =>
    (wagonInnings === 'all' || shot.innings === Number(wagonInnings)) &&
    (wagonBatter === 'all' || shot.strikerId === Number(wagonBatter))
  )
  const recentBalls = balls.filter(ball => ball.inningsNumber === match?.currentInnings).slice(0, 12)
  const inningsTrend = [...recentBalls].reverse()
  const upcomingPredictionOver = current
    ? Math.floor(current.legalBalls / 6) + (current.legalBalls % 6 === 0 ? 0 : 1)
    : null
  const predictionSuccess = predictionSubmission &&
      predictionSubmission.matchId === match?.id &&
      predictionSubmission.innings === match?.currentInnings &&
      predictionSubmission.over === upcomingPredictionOver
    ? predictionSubmission.message
    : ''

  return (
    <div className={`app-shell sectioned-app page-${activePage}`}>
      <AppNavbar
        activePage={activePage}
        connection={demoMode ? 'offline' : connection}
        userName={user?.name}
        userRole={user?.role}
        isAdmin={user?.role === 'admin'}
        simulateBusy={busy}
        latestSequence={cursorValue}
        replaying={replaying}
        onNavigate={navigateToPage}
        onOpenAuth={() => setAuthOpen(true)}
        onSignOut={signOut}
        onOpenSync={() => setSyncOpen(true)}
        onSimulate={() => setSimulateConfirmOpen(true)}
        onReplay={replayRecentDeliveries}
      />

      <main className="main-content">
        <div className="eyebrow-row"><span className="eyebrow">THE FAN-FIRST CRICKET EXPERIENCE</span><span className="date-label">MATCH CENTRE / {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase()}</span></div>
        <PageHeader
          kicker={`KRIKBUZZ LIVE · ${match?.id || 'DEMO'}`}
          title={activePage === 'live' ? 'Live Match' : activePage === 'scorecard' ? 'Full Scorecard' : activePage === 'predictions' ? 'Predictions' : activePage === 'community' ? 'Community' : 'AI Match Assistant'}
          description={activePage === 'live' ? 'Follow the live score, players, deliveries and match momentum.' : activePage === 'scorecard' ? 'Batting, bowling, extras, wickets and partnerships from persisted deliveries.' : activePage === 'predictions' ? 'Lock your over prediction and review points, streaks and achievements.' : activePage === 'community' ? 'Join moderated match chat and see the fan leaderboard.' : 'Ask grounded questions about the live match and recorded innings data.'}
          status={
            <StatusBadge
              label={demoMode ? 'DEMO MODE' : connection === 'live' ? 'LIVE DATA' : connection === 'connecting' ? 'CONNECTING' : 'RECONNECTING'}
              tone={demoMode ? 'neutral' : connection === 'live' ? 'live' : connection === 'offline' ? 'error' : 'neutral'}
            />
          }
        />


        <section className="quick-stats" aria-label="Match statistics" hidden={activePage !== 'live'}>
          <div><span>THIS INNINGS</span><strong>{current?.runs ?? '—'} <small>RUNS</small></strong></div>
          <div><span>WICKETS</span><strong>{current?.wickets ?? '—'} <small>DOWN</small></strong></div>
          <div><span>OVERS</span><strong>{current ? overs(current.legalBalls) : '—'} <small>COMPLETED</small></strong></div>
          <div><span>RUN RATE</span><strong>{current?.runRate?.toFixed(2) ?? '—'} <small>RR</small></strong></div>
        </section>

        <section className="panel scorecard-panel" id="scorecard" hidden={activePage !== 'scorecard'}>
          <div className="panel-heading">
            <div>
              <span className="section-kicker">FULL SCORECARD</span>
              <h3>{activeScorecard ? `${activeScorecard.battingTeam} · ${activeScorecard.runs}/${activeScorecard.wickets}` : 'Innings scorecard'}</h3>
            </div>
            <span className="panel-tag">{activeScorecard ? `${activeScorecard.overs} OV · RR ${activeScorecard.runRate.toFixed(2)}` : 'LOADING'}</span>
          </div>
          <div className="scorecard-tabs" role="tablist" aria-label="Innings scorecard">
            {[1, 2].map(inningsNumber => {
              const innings = scorecard?.innings.find(item => item.inningsNumber === inningsNumber)
              return (
              <button
                key={inningsNumber}
                className={selectedInnings === inningsNumber ? 'active' : ''}
                onClick={() => setSelectedInnings(inningsNumber)}
                disabled={!innings}
                role="tab"
                aria-selected={selectedInnings === inningsNumber}
              >
                Innings {inningsNumber}
              </button>
              )
            })}
          </div>
          {activeScorecard ? (
            <>
              <div className="scorecard-grid">
                <div className="scorecard-table-wrap">
                  <h4>Batting</h4>
                  <table className="scorecard-table">
                    <thead><tr><th>Batter</th><th>Dismissal</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
                    <tbody>
                      {activeScorecard.batting.map(batter => (
                        <tr key={batter.playerId}>
                          <td>
                            <strong>{batter.playerName}</strong>
                            {batter.currentStriker && <span className="striker-tag">STRIKER</span>}
                            {batter.currentNonStriker && <span className="striker-tag">NON-STRIKER</span>}
                          </td>
                          <td><span className="dismissal-text">{batter.dismissal || 'Not out'}</span></td>
                          <td>{batter.runs}</td><td>{batter.ballsFaced}</td>
                          <td>{batter.fours}</td><td>{batter.sixes}</td><td>{batter.strikeRate.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!activeScorecard.batting.length && <div className="empty-state compact">Player identities are unavailable for this innings.</div>}
                </div>
                <div className="scorecard-table-wrap">
                  <h4>Bowling</h4>
                  <table className="scorecard-table">
                    <thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>Eco</th><th>Wd</th><th>Nb</th></tr></thead>
                    <tbody>
                      {activeScorecard.bowling.map(bowler => (
                        <tr key={bowler.playerId}>
                          <td><strong>{bowler.playerName}</strong></td>
                          <td>{bowler.overs}</td><td>{bowler.maidens}</td>
                          <td>{bowler.runsConceded}</td><td>{bowler.wickets}</td>
                          <td>{bowler.economy.toFixed(2)}</td><td>{bowler.wides}</td><td>{bowler.noBalls}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!activeScorecard.bowling.length && <div className="empty-state compact">Bowler identities are unavailable for this innings.</div>}
                </div>
              </div>
          <div className="scorecard-details">
                <div>
                  <span>EXTRAS</span>
                  <strong>{activeScorecard.extras.total}</strong>
                  <small>
                    B {activeScorecard.extras.byes} · LB {activeScorecard.extras.legByes} ·
                    Wd {activeScorecard.extras.wides} · Nb {activeScorecard.extras.noBalls} ·
                    P {activeScorecard.extras.penaltyRuns}
                    {activeScorecard.extras.unavailable > 0 && ` · ${activeScorecard.extras.unavailable} unavailable`}
                  </small>
                </div>
                <div>
                  <span>FALL OF WICKETS</span>
                  {activeScorecard.fallOfWickets.length
                    ? activeScorecard.fallOfWickets.map(wicket => (
                        <small key={wicket.seq}>{wicket.wickets}-{wicket.score} {wicket.playerName} ({wicket.over})</small>
                      ))
                    : <small>{activeScorecard.playerDataAvailable ? 'No wickets recorded.' : 'Wicket data is unavailable.'}</small>}
                </div>
                <div>
                  <span>PARTNERSHIPS</span>
                  {activeScorecard.partnerships.length
                    ? activeScorecard.partnerships.slice(-4).map(partnership => (
                        <small key={`${partnership.startSeq}-${partnership.endSeq ?? 'live'}`}>
                          {partnership.playerNames.join(' + ')} · {partnership.runs} runs / {partnership.balls} balls
                        </small>
                      ))
                    : <small>{activeScorecard.playerDataAvailable ? 'No partnership is currently available.' : 'Partnership data is unavailable.'}</small>}
                </div>
              </div>
              <ScorecardAnalytics
                balls={allBalls}
                inningsNumber={activeScorecard.inningsNumber}
              />
            </>
          ) : <div className="empty-state">Loading the persisted scorecard…</div>}
        </section>

        <section className="panel timeline-panel" id="timeline" hidden={activePage !== 'live'}>
          <div className="panel-heading">
            <div><span className="section-kicker">MATCH TIMELINE</span><h3>Chronological match events</h3></div>
            <span className="panel-tag">{timeline.length} EVENTS</span>
          </div>
          <div className="timeline-list">
            {timeline.length
              ? timeline.slice(-10).reverse().map(event => (
                  <article className={`timeline-event ${event.type}`} key={event.id}>
                    <span className="timeline-marker" />
                    <div>
                      <strong>{event.title}</strong>
                      <p>{event.description}</p>
                      <small>
                        Innings {event.innings}
                        {event.over ? ` · ${event.over}` : ''}
                        {event.seq ? ` · Ball #${event.seq}` : ''}
                      </small>
                    </div>
                  </article>
                ))
              : <div className="empty-state">Timeline events will appear as deliveries are persisted.</div>}
          </div>
        </section>

        <section className="panel player-cards-panel" id="player-cards" hidden={activePage !== 'live'}>
          <div className="panel-heading">
            <div><span className="section-kicker">LIVE PLAYER PERFORMANCE</span><h3>On-field player cards</h3></div>
            <span className="panel-tag">PERSISTED DELIVERY DATA</span>
          </div>
          <div className="player-cards-grid">
            {[{
              label: 'Striker',
              name: striker?.playerName,
              recent: strikerRecent,
              stats: striker ? [
                `${striker.runs} runs`,
                `${striker.ballsFaced} balls`,
                `${striker.strikeRate.toFixed(2)} SR`,
                `${striker.fours} fours`,
                `${striker.sixes} sixes`,
              ] : []
            }, {
              label: 'Non-striker',
              name: nonStriker?.playerName,
              recent: nonStrikerRecent,
              stats: nonStriker ? [
                `${nonStriker.runs} runs`,
                `${nonStriker.ballsFaced} balls`,
                `${nonStriker.strikeRate.toFixed(2)} SR`,
                `${nonStriker.fours} fours`,
                `${nonStriker.sixes} sixes`,
              ] : []
            }, {
              label: 'Current bowler',
              name: bowler?.playerName,
              recent: bowlerRecent,
              stats: bowler ? [
                `${bowler.overs} overs`,
                `${bowler.runsConceded} runs`,
                `${bowler.wickets} wickets`,
                `${bowler.economy.toFixed(2)} economy`,
              ] : []
            }].map(card => (
              <article className="player-card" key={card.label}>
                <span>{card.label}</span>
                <h4>{card.name ?? 'Unavailable'}</h4>
                {card.stats.length
                  ? <div className="player-card-stats">{card.stats.map(stat => <small key={stat}>{stat}</small>)}</div>
                  : <p>Player data is unavailable for this innings.</p>}
                <div className="player-recent">
                  <small>RECENT 5</small>
                  <div>
                    {card.recent.length
                      ? card.recent.map(ball => <span key={ball.seq}>{deliveryLabel(ball)}</span>)
                      : <em>Waiting for deliveries</em>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="panel wagon-panel" id="wagon-wheel" hidden={activePage !== 'scorecard'}>
          <div className="panel-heading">
            <div><span className="section-kicker">WAGON WHEEL</span><h3>Actual shot locations</h3></div>
            <span className="panel-tag">{filteredShots.length} SHOTS</span>
          </div>
          <div className="wagon-controls">
            <label>
              Batter
              <select value={wagonBatter} onChange={event => setWagonBatter(event.target.value)}>
                <option value="all">All batters</option>
                {activeScorecard?.batting.map(batter => (
                  <option key={batter.playerId} value={batter.playerId}>{batter.playerName}</option>
                ))}
              </select>
            </label>
            <label>
              Innings
              <select value={wagonInnings} onChange={event => setWagonInnings(event.target.value)}>
                <option value="all">All innings</option>
                {scorecard?.innings.map(innings => (
                  <option key={innings.inningsNumber} value={innings.inningsNumber}>Innings {innings.inningsNumber}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="wagon-layout">
            <svg className="wagon-wheel" viewBox="0 0 100 100" role="img" aria-label="Cricket wagon wheel showing persisted shot coordinates">
              <circle cx="50" cy="50" r="43" fill="rgba(9,18,32,.86)" stroke="#4f617c" strokeWidth="1" />
              <circle cx="50" cy="50" r="29" fill="none" stroke="#3f506b" strokeWidth=".8" />
              <line x1="50" y1="7" x2="50" y2="93" stroke="#52677f" strokeWidth=".65" />
              <line x1="7" y1="50" x2="93" y2="50" stroke="#52677f" strokeWidth=".65" />
              <rect x="47" y="44" width="6" height="12" fill="#20344b" stroke="#83a0bb" strokeWidth=".7" />
              {filteredShots.map(shot => (
                <circle
                  key={shot.seq}
                  cx={shot.x}
                  cy={shot.y}
                  r={shot.batterRuns >= 4 ? 2.1 : 1.35}
                  className={shot.batterRuns >= 4 ? 'shot boundary' : 'shot'}
                  fill={shot.batterRuns >= 4 ? '#c8ff65' : '#69c9ff'}
                  stroke={shot.batterRuns >= 4 ? '#efffce' : '#d8f3ff'}
                  strokeWidth=".45"
                >
                  <title>{`Ball #${shot.seq}: ${shot.totalRuns} runs`}</title>
                </circle>
              ))}
            </svg>
            <div className="wagon-legend">
              <span><i className="boundary" /> Boundary</span>
              <span><i /> Other scoring shot</span>
              <p>Only persisted shot coordinates are plotted. Older deliveries without coordinates remain unavailable.</p>
            </div>
          </div>
          {!filteredShots.length && <div className="empty-state">No shot coordinates are available for this filter.</div>}
        </section>

        {notice && <div className="notice" role="status"><span>{notice}</span><button onClick={dismissNotice} aria-label="Dismiss notice">×</button></div>}

        <div
          className={`content-grid ${activePage}-layout`}
          hidden={!['live', 'predictions', 'assistant', 'community'].includes(activePage)}
        >
          <div className="primary-column" hidden={!['live', 'assistant'].includes(activePage)}>
        <section className="match-hero" id="match" hidden={activePage !== 'live'}>
          <div className="match-heading">
            <div><span className={`live-pill ${match?.status === 'completed' ? 'completed' : ''}`}><i /> {match?.status === 'completed' ? 'MATCH COMPLETE' : match?.status === 'live' ? 'LIVE MATCH' : (match?.status || 'MATCH STATUS').toUpperCase()}</span><span className="match-id">MATCH #{match?.id || '—'}</span></div>
            <span className="format-label">{match ? `${match.homeTeam} · ${match.awayTeam}` : 'Match centre'}</span>
          </div>
          <div className="scoreboard">
            <div className="team-block">
              <div className="team-emblem home-emblem">{teamInitials(match?.homeTeam, 'H')}</div>
              <div><span className="team-caption">HOME</span><h2>{match?.homeTeam || 'Home team'}</h2></div>
            </div>
            <div className="score-center">
              <div className="score-line"><strong>{current?.runs ?? '—'}<small>/{current?.wickets ?? '—'}</small></strong><span className="score-divider">·</span><strong className="overs">{current ? overs(current.legalBalls) : '—'}<small> OV</small></strong></div>
              <div className="score-meta"><span>INNINGS {match?.currentInnings ?? '—'}</span><span>RUN RATE <b>{current?.runRate?.toFixed(2) ?? '—'}</b></span></div>
            </div>
            <div className="team-block away-team">
              <div><span className="team-caption">AWAY</span><h2>{match?.awayTeam || 'Away team'}</h2></div>
              <div className="team-emblem away-emblem">{teamInitials(match?.awayTeam, 'A')}</div>
            </div>
          </div>
          <div className="match-footer">
            <span>{match?.status === 'completed' ? match.result || 'Match complete' : current ? `${current.battingTeam} batting` : 'Waiting for match data'}</span>
            <span className="footer-dot">●</span>
            <span>{current ? `${current.legalBalls} legal deliveries` : 'Loading scorecard'}</span>
            <span className="footer-spacer" />
            <span className="powered">POWERED BY LIVE BALL SIMULATION</span>
          </div>
          <div className="match-player-strip">
            <div>
              <span>STRIKER</span>
              <strong>{striker?.playerName ?? 'Unavailable'}</strong>
              <small>{striker ? `${striker.runs} runs · ${striker.ballsFaced} balls` : 'No player data'}</small>
            </div>
            <div>
              <span>NON-STRIKER</span>
              <strong>{nonStriker?.playerName ?? 'Unavailable'}</strong>
              <small>{nonStriker ? `${nonStriker.runs} runs · ${nonStriker.ballsFaced} balls` : 'No player data'}</small>
            </div>
            <div>
              <span>BOWLER</span>
              <strong>{bowler?.playerName ?? 'Unavailable'}</strong>
              <small>{bowler ? `${bowler.overs} overs · ${bowler.wickets} wickets` : 'No player data'}</small>
            </div>
          </div>
        </section>
            {activePage === 'live' && current && (
              <section className="panel over-tracker-panel">
                <OverTracker
                  balls={balls}
                  currentOver={Math.floor(current.legalBalls / 6)}
                  inningsNumber={current.inningsNumber}
                />
              </section>
            )}
            <section className="panel innings-chart-panel" hidden={activePage !== 'live'}>
              <div className="panel-heading">
                <div>
                  <span className="section-kicker">LIVE MATCH ANALYTICS</span>
                  <h3>Innings momentum</h3>
                </div>
                <span className="panel-tag">RECENT DELIVERIES</span>
              </div>
              <div className="trend-summary">
                <div>
                  <span>RUNS IN RECENT BALLS</span>
                  <strong>{inningsTrend.reduce((sum, ball) => sum + ball.totalRuns, 0)}</strong>
                </div>
                <div>
                  <span>BOUNDARIES</span>
                  <strong>{inningsTrend.filter(ball => ball.totalRuns === 4 || ball.totalRuns === 6).length}</strong>
                </div>
                <div>
                  <span>WICKETS</span>
                  <strong>{inningsTrend.filter(ball => ball.wicket).length}</strong>
                </div>
              </div>
              <div className="trend-chart" role="img" aria-label="Runs scored on each of the latest recorded deliveries">
                {inningsTrend.length ? inningsTrend.map(ball => (
                  <div className="trend-column" key={ball.seq} title={`${ball.overNumber + 1}.${ball.ballInOver}: ${ball.totalRuns} runs`}>
                    <div className={`trend-bar ${ball.wicket ? 'trend-wicket' : ball.totalRuns >= 4 ? 'trend-boundary' : ''}`}
                      style={{ height: `${Math.max(5, Math.min(70, ball.totalRuns * 10 + 5))}px` }} />
                    <span>{ball.totalRuns}</span>
                  </div>
                )) : <div className="empty-inline">Waiting for delivery data…</div>}
              </div>
              <div className="trend-footer">
                <span>LOW SCORING</span>
                <span className="trend-legend"><i /> BOUNDARY <i className="legend-wicket" /> WICKET</span>
                <span>HIGH SCORING</span>
              </div>
            </section>

            <section className="panel feed-panel commentary-showcase" hidden={activePage !== 'live'}>
              <div className="panel-heading commentary-heading">
                <div className="commentary-title">
                  <span className="section-kicker">BALL BY BALL · LIVE COVERAGE</span>
                  <h3>Live commentary <span className="live-dot" /></h3>
                  <p>Every delivery. Every turning point.</p>
                </div>
                <span className="panel-tag commentary-live-tag"><i /> LIVE UPDATES</span>
              </div>

              <div className="commentary-toolbar">
                <div className="commentary-toolbar-label">
                  <span className="commentary-pulse" />
                  <span>RECENT DELIVERIES</span>
                </div>
                <span className="commentary-count">{balls.length} BALLS</span>
              </div>

              <div className="over-strip commentary-over-strip">
                <div className="ball-chips">
                  {recentBalls.length ? recentBalls.slice(0, 8).reverse().map(ball => (
                    <span
                      key={ball.seq}
                      className={`ball-chip ${ball.wicket ? 'wicket' : ball.totalRuns === 4 || ball.totalRuns === 6 ? 'boundary' : ''}`}
                      title={`Delivery ${ball.seq}`}
                    >
                      {deliveryLabel(ball)}
                    </span>
                  )) : <span className="empty-inline">Waiting for the next delivery…</span>}
                </div>
              </div>

              <div className="feed-list commentary-timeline" aria-live="polite">
                {balls.length ? balls.slice(0, 12).map(ball => (
                  <article
                    className={`feed-item commentary-item ${ball.wicket ? 'commentary-wicket' : ball.totalRuns === 6 ? 'commentary-six' : ball.totalRuns === 4 ? 'commentary-four' : ball.totalRuns === 0 ? 'commentary-dot' : 'commentary-run'}`}
                    key={ball.seq}
                  >
                    <div className="feed-over commentary-over">
                      {ball.overNumber + 1}.{ball.ballInOver}
                      <small>OVER</small>
                    </div>
                    <div className={`feed-result commentary-result ${ball.wicket ? 'wicket' : ball.totalRuns === 4 || ball.totalRuns === 6 ? 'boundary' : ''}`}>
                      {deliveryLabel(ball)}
                    </div>
                    <div className="feed-copy commentary-copy">
                      <div className="commentary-event-label">
                        {ball.wicket ? 'WICKET' : ball.totalRuns === 6 ? 'SIX · MAXIMUM' : ball.totalRuns === 4 ? 'FOUR · BOUNDARY' : ball.totalRuns === 0 ? 'DOT BALL' : 'DELIVERY UPDATE'}
                      </div>
                      <strong>
                        {ball.wicket ? 'Wicket!' : ball.totalRuns === 6 ? 'Maximum!' : ball.totalRuns === 4 ? 'Boundary!' : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}`}
                      </strong>
                      <p>{ball.commentary || (ball.wicket ? 'A wicket has fallen.' : `${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} from the delivery. AI commentary is pending.`)}</p>
                    </div>
                    <span className="seq-label commentary-sequence">SEQ #{ball.seq}</span>
                  </article>
                )) : <div className="empty-state commentary-empty">Deliveries will appear here as the match progresses.</div>}
              </div>

              <div className="feed-bottom commentary-footer">
                <span><i /> Showing latest deliveries</span>
                <strong>SEQUENCE #{cursorValue.toLocaleString('en-IN')}</strong>
              </div>
            </section>

            <section className="panel ask-panel" hidden={activePage !== 'assistant'}>
              <div className="ask-icon">✳</div>
              <div className="ask-content">
                <span className="section-kicker">AI MATCH ASSISTANT</span>
                <h3>Ask the match.</h3>
                <p>Get answers grounded in the live score and recorded deliveries.</p>
                <form className="ask-form" onSubmit={askMatch}>
                  <input value={question} onChange={event => setQuestion(event.target.value)} placeholder="e.g. What is the current run rate?" maxLength={500} aria-label="Ask a question about the match" />
                  <button type="button" className="voice-button" onClick={startVoiceInput} aria-label="Use voice input">
                    MIC
                  </button>
                  <button type="submit" disabled={assistantLoading || !question.trim()}>
                    {assistantLoading ? 'Asking…' : 'Ask'} <span>↗</span>
                  </button>
                </form>
                <div className="suggested-questions" aria-label="Suggested match questions">
                  {SUGGESTED_QUESTIONS.map(suggestion => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => {
                        setQuestion(suggestion)
                        void submitAssistantQuestion(suggestion)
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                {assistantLoading && <div className="assistant-loading" role="status"><span /> Asking the match…</div>}
                {assistantError && <div className="page-feedback error" role="alert">{assistantError}</div>}
                {answer && (
                  <div className="assistant-conversation" aria-live="polite">
                    <div className="assistant-question"><b>YOU</b><p>{assistantHistory.at(-1)?.question ?? question}</p></div>
                    <div className="ai-answer"><b>ASSISTANT</b><p>{answer}</p></div>
                  </div>
                )}
                {assistantHistory.length > (answer ? 1 : 0) && (
                  <div className="assistant-history">
                    <b>EARLIER THIS SESSION</b>
                    {assistantHistory.slice(0, answer ? -1 : undefined).slice(-4).reverse().map((item, index) => (
                      <article key={`${item.question}-${index}`}>
                        <div className="assistant-question"><b>YOU</b><p>{item.question}</p></div>
                        <div className="ai-answer"><b>ASSISTANT</b><p>{item.answer}</p></div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>

            <section className="panel assistant-insights" hidden={activePage !== 'assistant'}>
              <div className="panel-heading">
                <div><span className="section-kicker">MATCH INSIGHTS</span><h3>Grounded innings snapshot</h3></div>
                <span className="panel-tag">DATABASE DATA</span>
              </div>
              <div className="insight-grid">
                <div><span>Current score</span><strong>{current ? `${current.runs}/${current.wickets}` : 'Unavailable'}</strong></div>
                <div><span>Run rate</span><strong>{current ? current.runRate.toFixed(2) : 'Unavailable'}</strong></div>
                <div><span>Overs</span><strong>{current ? overs(current.legalBalls) : 'Unavailable'}</strong></div>
                <div><span>Batting team</span><strong>{current?.battingTeam ?? 'Unavailable'}</strong></div>
                <div><span>Striker</span><strong>{striker?.playerName ?? 'Unavailable'}</strong></div>
                <div><span>Bowler</span><strong>{bowler?.playerName ?? 'Unavailable'}</strong></div>
              </div>
              <p className="insight-note">The assistant uses recorded match information. If a statistic is unavailable, it will say so rather than inventing data.</p>
            </section>
          </div>

          <aside className="side-column" hidden={!['live', 'predictions', 'community', 'assistant'].includes(activePage)}>
            <section className={`panel prediction-panel ${predictionSuccess ? 'submitted' : ''}`} id="predictions" hidden={activePage !== 'predictions' && activePage !== 'live'}>
              <div className="panel-heading">
                <div><span className="section-kicker">PLAY THE MOMENT</span><h3>Predict the over</h3></div>
                <span className="prediction-icon">◎</span>
              </div>
              <p className="panel-description">How many runs will the next available over bring?</p>
              <div className="prediction-target">
                <span>YOUR TARGET</span>
                <strong>{current ? `OVER ${Math.floor(current.legalBalls / 6) + (current.legalBalls % 6 ? 2 : 1)}` : '—'}</strong>
                <small>INNINGS {match?.currentInnings ?? '—'}</small>
              </div>
              <div className="bucket-options" role="group" aria-label="Choose predicted run bucket">
                {(['0-5', '6-10', '11+'] as const).map(value => (
                  <button key={value} className={`${bucket === value ? 'active' : ''} ${predictionSuccess && bucket === value ? 'submitted' : ''}`} onClick={() => setBucket(value)} aria-pressed={bucket === value} disabled={Boolean(predictionSuccess)}>
                    <strong>{value}</strong><small>{value === '0-5' ? 'LOW' : value === '6-10' ? 'MID' : 'HIGH'}</small>
                  </button>
                ))}
              </div>
              <button
                className={`primary-action ${predictionSuccess ? 'locked' : ''}`}
                onClick={submitPrediction}
                disabled={predictionSubmitting || !match || match.status !== 'live' || Boolean(predictionSuccess)}
              >
                {predictionSubmitting ? 'Submitting…' : predictionSuccess ? 'Prediction locked' : match?.status === 'completed' ? 'Match complete' : match?.status !== 'live' ? 'Predictions unavailable' : !user ? 'Sign in to predict' : 'Lock prediction'} <span>↗</span>
              </button>
              <p className="scoring-note">10 PTS EXACT · 3 PTS ADJACENT · 0 PTS MISS</p>
              {predictionError && <div className="page-feedback error" role="alert">{predictionError}</div>}
              {predictionSuccess && <div className="page-feedback success" role="status">{predictionSuccess}</div>}
            </section>

            <section className="panel prediction-history-panel" id="prediction-history" hidden={activePage !== 'predictions'}>
              <div className="panel-heading">
                <div><span className="section-kicker">MY PREDICTIONS</span><h3>History & rewards</h3></div>
                <span className="panel-tag">{predictionHistory ? `${predictionHistory.summary.points} PTS` : 'SIGN IN'}</span>
              </div>
              {predictionLoading ? (
                <div className="empty-state compact loading-state">Loading prediction history…</div>
              ) : predictionHistoryError ? (
                <div className="empty-state compact chat-error" role="alert">{predictionHistoryError}</div>
              ) : predictionHistory ? (
                <>
                  <div className="history-summary">
                    <div><span>Accuracy</span><strong>{predictionHistory.summary.accuracy}%</strong></div>
                    <div><span>Current streak</span><strong>{predictionHistory.summary.currentStreak}</strong></div>
                    <div><span>Best streak</span><strong>{predictionHistory.summary.bestStreak}</strong></div>
                    <div><span>Pending</span><strong>{predictionHistory.summary.pending}</strong></div>
                  </div>
                  <div className="achievement-list">
                    {predictionHistory.achievements.length
                      ? predictionHistory.achievements.map(achievement => (
                          <span key={achievement.key}>{ACHIEVEMENT_LABELS[achievement.key] ?? achievement.key}</span>
                        ))
                      : <small>No achievements earned yet.</small>}
                  </div>
                  <div className="history-list">
                    {predictionHistory.history.slice(-6).reverse().map(item => (
                      <div className="history-row" key={item.id}>
                        <div><strong>Innings {item.innings} · Over {item.over + 1}</strong><small>{item.bucket} bucket</small></div>
                        <span className={`history-status ${item.status}`}>{item.status}</span>
                        <strong>{item.points} pts</strong>
                      </div>
                    ))}
                    {!predictionHistory.history.length && <div className="empty-state compact">Your prediction history will appear here.</div>}
                  </div>
                </>
              ) : <div className="empty-state compact">{user ? 'Prediction history is unavailable.' : 'Sign in to view your persistent prediction history and achievements.'}</div>}
            </section>

            <section className="panel probability-panel probability-showcase" id="win-probability" hidden={activePage !== 'live'}>
              <div className="probability-topline">
                <div className="probability-title">
                  <span className="probability-icon" aria-hidden="true">↗</span>
                  <div>
                    <span className="section-kicker">MATCH INTELLIGENCE</span>
                    <h3>Win probability</h3>
                  </div>
                </div>
                <span className="probability-live-tag"><i /> LIVE ESTIMATE</span>
              </div>

              {probability ? (
                <>
                  <div className="probability-lead">
                    <span className="probability-lead-label">CURRENT EDGE</span>
                    <strong>{probability.home >= probability.away ? match?.homeTeam ?? 'Home' : match?.awayTeam ?? 'Away'}</strong>
                    <span className="probability-lead-caption">Based on the current match situation</span>
                  </div>

                  <div className="probability-team-grid">
                    <div className={`probability-team-card ${probability.home >= probability.away ? 'is-leading' : ''}`}>
                      <span className="probability-team-label">{match?.homeTeam ?? 'Home'}</span>
                      <strong>{probability.home.toFixed(1)}<small>%</small></strong>
                      <span className="probability-team-status">{probability.home >= probability.away ? 'CURRENT FAVOURITE' : 'CHASING THE EDGE'}</span>
                    </div>
                    <div className={`probability-team-card away-team ${probability.away > probability.home ? 'is-leading' : ''}`}>
                      <span className="probability-team-label">{match?.awayTeam ?? 'Away'}</span>
                      <strong>{probability.away.toFixed(1)}<small>%</small></strong>
                      <span className="probability-team-status">{probability.away > probability.home ? 'CURRENT FAVOURITE' : 'CHASING THE EDGE'}</span>
                    </div>
                  </div>

                  <div className="probability-meter-heading">
                    <span>WIN CHANCE SPLIT</span>
                    <span>100%</span>
                  </div>
                  <div className="probability-meter" role="img" aria-label={`${match?.homeTeam ?? 'Home'} ${probability.home}% win estimate and ${match?.awayTeam ?? 'Away'} ${probability.away}% win estimate`}>
                    <span className="probability-meter-home" style={{ width: `${Math.max(0, Math.min(100, probability.home))}%` }} />
                    <span className="probability-meter-away" style={{ width: `${Math.max(0, Math.min(100, probability.away))}%` }} />
                  </div>
                  <div className="probability-meter-labels">
                    <span>{match?.homeTeam ?? 'Home'}</span>
                    <span>{match?.awayTeam ?? 'Away'}</span>
                  </div>

                  <div className="probability-transparency">
                    <span className="probability-info-icon" aria-hidden="true">i</span>
                    <div>
                      <strong>How this estimate works</strong>
                      <p>{probability.explanation}</p>
                      <span className="probability-method">DETERMINISTIC MODEL · NOT A TRAINED HISTORICAL MODEL</span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="probability-loading">
                  <span className="probability-loading-icon">↗</span>
                  <strong>Reading the match situation</strong>
                  <p>Calculating a transparent live estimate…</p>
                </div>
              )}
            </section>

            <section className="panel community-pulse" hidden={activePage !== 'community'}>
              <div className="panel-heading">
                <div><span className="section-kicker">MATCH PULSE</span><h3>Live match context</h3></div>
                <span className="panel-tag">SERVER DATA</span>
              </div>
              <div className="pulse-grid">
                <div><span>Score</span><strong>{current ? `${current.runs}/${current.wickets}` : 'Unavailable'}</strong></div>
                <div><span>Run rate</span><strong>{current ? current.runRate.toFixed(2) : 'Unavailable'}</strong></div>
                <div><span>Overs</span><strong>{current ? overs(current.legalBalls) : 'Unavailable'}</strong></div>
              </div>
              <div className="pulse-reactions" aria-label="Local reaction controls">
                {([
                  ['fire', '🔥', 'Fire reaction'],
                  ['cricket', '🏏', 'Cricket reaction'],
                  ['surprise', '😱', 'Surprise reaction'],
                  ['applause', '👏', 'Applause reaction'],
                ] as const).map(([key, emoji, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-label={label}
                    onClick={() => setReactionCounts(previous => ({
                      ...previous,
                      [key]: previous[key] + 1,
                    }))}
                  >
                    <span>{emoji}</span>
                    <small>{reactionCounts[key]}</small>
                  </button>
                ))}
              </div>
              <p>Reaction controls are local UI only; no server-wide crowd count is implied.</p>
            </section>

            <section className="panel assistant-context" hidden={activePage !== 'assistant'}>
              <div className="panel-heading">
                <div><span className="section-kicker">GROUNDED CONTEXT</span><h3>Current match data</h3></div>
                <span className="panel-tag">DATABASE</span>
              </div>
              <div className="context-grid">
                <div><span>Score</span><strong>{current ? `${current.runs}/${current.wickets}` : 'Unavailable'}</strong></div>
                <div><span>Run rate</span><strong>{current ? current.runRate.toFixed(2) : 'Unavailable'}</strong></div>
                <div><span>Overs</span><strong>{current ? overs(current.legalBalls) : 'Unavailable'}</strong></div>
                <div><span>Batting team</span><strong>{current?.battingTeam ?? 'Unavailable'}</strong></div>
                <div><span>Striker</span><strong>{striker?.playerName ?? 'Unavailable'}</strong></div>
                <div><span>Bowler</span><strong>{bowler?.playerName ?? 'Unavailable'}</strong></div>
              </div>
              <p>Answers are grounded in recorded match data. Missing details are refused rather than invented.</p>
            </section>

            <section className="panel leaderboard-panel" hidden={(activePage !== 'community' && activePage !== 'predictions' && activePage !== 'live') || (activePage === 'community' && activeTab === 'leaderboard')}>
              <div className="panel-heading">
                <div><span className="section-kicker">FAN POWER</span><h3>Leaderboard</h3></div>
                <span className="panel-tag">TOP FANS</span>
              </div>
              {leaderboardLoading ? <div className="empty-state compact loading-state">Loading leaderboard…</div>
                : leaderboardError ? <div className="empty-state compact chat-error" role="alert">{leaderboardError}</div>
                : leaders.length ? <div className="leader-list">
                {leaders.slice(0, activePage === 'live' ? 3 : 5).map((leader, index) => (
                  <div className={`leader-row ${leader.user_id === user?.id ? 'current-user' : ''}`} key={leader.user_id}>
                    <span className={`rank rank-${index + 1}`}>{String(index + 1).padStart(2, '0')}</span>
                    <span className="leader-avatar">{leader.name.slice(0, 1).toUpperCase()}</span>
                    <span className="leader-name">{leader.name}<small>{leader.predictions} predictions · {leader.achievements?.length ?? 0} badges{leader.achievements?.[0] ? ` · ${ACHIEVEMENT_LABELS[leader.achievements[0].key] ?? leader.achievements[0].key}` : ''}</small></span>
                    <strong>{leader.points}<small>PTS</small></strong>
                  </div>
                ))}
              </div> : <div className="empty-state compact">No predictions scored yet. Be the first on the board.</div>}
            </section>
          </aside>
        </div>

        <section className="panel community-panel" id="community" hidden={activePage !== 'community'}>
          <div className="community-heading">
            <div><span className="section-kicker">THE STANDS</span><h3>Fan zone <span>·</span> Live chat</h3></div>
            <div className="tab-switch" role="tablist" aria-label="Fan zone views">
              <button className={activeTab === 'feed' ? 'active' : ''} onClick={() => setActiveTab('feed')} role="tab" aria-selected={activeTab === 'feed'}>Overview</button>
              <button className={activeTab === 'chat' ? 'active' : ''} onClick={() => setActiveTab('chat')} role="tab" aria-selected={activeTab === 'chat'}>Live chat</button>
              <button className={activeTab === 'leaderboard' ? 'active' : ''} onClick={() => setActiveTab('leaderboard')} role="tab" aria-selected={activeTab === 'leaderboard'}>Leaderboard</button>
            </div>
          </div>
          {activeTab === 'leaderboard' ? (
            <div className="community-leaders">
              {leaderboardLoading
                ? <div className="empty-state">Loading leaderboard…</div>
                : leaderboardError
                  ? <div className="empty-state chat-error" role="alert">{leaderboardError}</div>
                  : leaders.length
                    ? leaders.map((leader, index) => <div className="leader-row" key={leader.user_id}><span className="rank">{String(index + 1).padStart(2, '0')}</span><span className="leader-avatar">{leader.name.slice(0, 1).toUpperCase()}</span><span className="leader-name">{leader.name}<small>{leader.scored_predictions} scored predictions · {leader.achievements?.length ?? 0} badges{leader.achievements?.[0] ? ` · ${ACHIEVEMENT_LABELS[leader.achievements[0].key] ?? leader.achievements[0].key}` : ''}</small></span><strong>{leader.points}<small>PTS</small></strong></div>)
                    : <div className="empty-state">Leaderboard will appear when fans submit predictions.</div>}
            </div>
          ) : (
            <>
              <div className="chat-messages" ref={chatMessagesRef}>
                {activeTab === 'feed' && <div className="chat-intro"><span className="chat-live-icon">✦</span><div><strong>Match day, together.</strong><p>Join the conversation as every delivery unfolds. Keep it respectful — messages are moderated.</p></div></div>}
                {chatLoading && <div className="empty-state">Loading the fan conversation…</div>}
                {!chatLoading && chatError && <div className="empty-state chat-error">{chatError}</div>}
                {!chatLoading && !chatError && messages.length
                  ? messages.slice(-20).map((message, index, visible) => (
                      <div
                        className={`chat-message ${index > 0 && visible[index - 1]?.userId === message.userId ? 'grouped' : ''}`}
                        key={message.id}
                      >
                        <span className="chat-avatar">{message.name.slice(0, 1).toUpperCase()}</span>
                        <div>
                          <strong>
                            {message.name}
                            <span className={`role-indicator ${message.role}`}>{message.role}</span>
                            <small>{new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
                          </strong>
                          <p>{message.text}</p>
                        </div>
                      </div>
                    ))
                  : !chatLoading && !chatError && (
                      <div className="empty-state">
                        {user
                          ? 'No chat messages yet. Start the conversation.'
                          : 'Sign in to load the fan conversation.'}
                      </div>
                    )}
              </div>
              <form className="chat-form" onSubmit={submitChat}>
                <textarea
                  value={chatText}
                  onChange={event => setChatText(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      event.currentTarget.form?.requestSubmit()
                    }
                  }}
                  placeholder={user ? 'Share your match thoughts…' : 'Sign in to join the conversation'}
                  maxLength={500}
                  disabled={!user || chatSending}
                  aria-label="Chat message"
                  rows={2}
                />
                <button type="submit" disabled={chatSending || !chatText.trim() || !user}>
                  {chatSending ? 'Sending…' : 'Send'} <span>↗</span>
                </button>
              </form>
              <div className="chat-footnote"><span>✦ Messages are moderated for a safe fan community.</span><span>{messages.length} loaded</span></div>
            </>
          )}
        </section>

        <footer className="footer"><a className="brand" href="#"><span className="brand-mark">K</span><span>krikbuzz<span className="brand-light">live</span></span></a><span>BUILT FOR THE LOVE OF THE GAME.</span><span>LIVE SCORES · REAL FANS · ONE GAME</span></footer>
      </main>

      {authOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setAuthOpen(false) }}>
        <section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
          <button className="modal-close" onClick={() => setAuthOpen(false)} aria-label="Close sign in">×</button>
          <span className="section-kicker">WELCOME TO THE STANDS</span>
          <h2 id="auth-title">{authMode === 'login' ? 'Good to have you back.' : 'Join the fan club.'}</h2>
          <p>Sign in to predict, chat and ask the match.</p>
          <form onSubmit={submitAuth}>
            {authMode === 'signup' && <label>Your name<input value={authName} onChange={event => setAuthName(event.target.value)} minLength={2} maxLength={100} required /></label>}
            <label>Email address<input type="email" value={authEmail} onChange={event => setAuthEmail(event.target.value)} required /></label>
            <label>Password<input type="password" value={authPassword} onChange={event => setAuthPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
            <button className="primary-action" type="submit" disabled={busy}>{busy ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account'} <span>↗</span></button>
          </form>
          <button className="auth-toggle" onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}>
            {authMode === 'login' ? 'New here? Create an account' : 'Already a member? Sign in'}
          </button>
        </section>
      </div>}

      <ConfirmationModal
        open={simulateConfirmOpen}
        title="Simulate a delivery?"
        description="This creates one real persisted delivery for the selected match. It is available only to administrators."
        confirmLabel={busy ? 'Simulating…' : 'Simulate Ball'}
        disabled={busy}
        onConfirm={() => void confirmSimulation()}
        onClose={() => setSimulateConfirmOpen(false)}
      />

      <SyncInspectorDrawer
        open={syncOpen}
        matchId={match?.id ?? MATCH_ID}
        connection={connection}
        latestSequence={cursorValue}
        reconnectAttempts={reconnectAttempts}
        replayedBalls={replayedBalls}
        lastSync={lastSync}
        onClose={() => setSyncOpen(false)}
      />
    </div>
  )
}

export default App

