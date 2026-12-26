import type { ReactNode } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  RotateCcw,
  X,
} from 'lucide-react'

export type PageId =
  | 'live'
  | 'scorecard'
  | 'predictions'
  | 'community'
  | 'assistant'

export function GlassCard({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return <section className={`glass-card ${className}`}>{children}</section>
}

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string
  tone?: 'live' | 'neutral' | 'error' | 'success'
}) {
  return (
    <span className={`status-badge status-${tone}`}>
      <i aria-hidden="true" />
      {label}
    </span>
  )
}

export function OverTracker({
  balls,
  currentOver,
  inningsNumber,
}: {
  balls: Array<{
    seq: number
    inningsNumber: number
    overNumber: number
    ballInOver: number
    legalDelivery: boolean
    batterRuns: number
    extras: number
    totalRuns: number
    wicket: boolean
  }>
  currentOver: number
  inningsNumber: number
}) {
  const deliveries = balls
    .filter(ball => ball.inningsNumber === inningsNumber && ball.overNumber === currentOver)
    .sort((a, b) => a.ballInOver - b.ballInOver || a.seq - b.seq)
  const legalDeliveries = deliveries.filter(ball => ball.legalDelivery).length

  return (
    <div className="over-tracker" aria-label={`Current over ${currentOver + 1}`}>
      <div className="over-tracker-heading">
        <div>
          <span>Current over</span>
          <strong>Over {currentOver + 1}</strong>
        </div>
        <small>{legalDeliveries}/6 legal deliveries{legalDeliveries < 6 ? ` · Next: ${legalDeliveries + 1}` : ''}</small>
      </div>
      <div className="over-tracker-balls">
        {Array.from({ length: 6 }, (_, index) => {
          const slot = deliveries.filter(item => item.ballInOver === index + 1)

          if (!slot.length) {
            const upcoming = index === legalDeliveries && legalDeliveries < 6
            return <span
              key={`over-${currentOver}-slot-${index}`}
              className={`empty-ball ${upcoming ? 'upcoming' : ''}`}
              aria-label={upcoming ? 'Upcoming delivery' : `Delivery slot ${index + 1}`}
            >{upcoming ? '+' : index + 1}</span>
          }

          const runs = slot.reduce((total, ball) => total + ball.totalRuns, 0)
          const wicket = slot.some(ball => ball.wicket)
          const boundary = slot.some(ball => ball.batterRuns === 4 || ball.batterRuns === 6)
          const hasExtra = slot.some(ball => !ball.legalDelivery)
          const label = wicket
            ? 'W'
            : hasExtra
              ? `${runs}E`
              : String(runs)

          return (
            <span
              key={`over-${currentOver}-slot-${index}`}
              className={`tracked-ball ${wicket ? 'wicket' : boundary ? 'boundary' : runs === 0 ? 'dot' : 'runs'}`}
              title={`Over ${currentOver + 1}, ball ${index + 1}: ${runs} runs${hasExtra ? ', including extras' : ''}`}
            >
              {label}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export function PageHeader({
  kicker,
  title,
  description,
  status,
}: {
  kicker: string
  title: string
  description: string
  status: ReactNode
}) {
  return (
    <header className="page-header">
      <div>
        <span className="section-kicker">{kicker}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {status}
    </header>
  )
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function EmptyState({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <div className="empty-state">
      <strong>{title}</strong>
      <p>{description}</p>
    </div>
  )
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string
  onRetry?: () => void
}) {
  return (
    <div className="error-banner" role="alert">
      <AlertTriangle aria-hidden="true" />
      <span>{message}</span>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  )
}

export function ConfirmationModal({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
  disabled = false,
}: {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  onConfirm: () => void
  onClose: () => void
  disabled?: boolean
}) {
  if (!open) return null

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="confirmation-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmation-title"
        onMouseDown={event => event.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close">
          <X aria-hidden="true" />
        </button>
        <h2 id="confirmation-title">{title}</h2>
        <p>{description}</p>
        <div>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="confirm-action" onClick={onConfirm} disabled={disabled}>
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}

export function SyncInspectorDrawer({
  open,
  matchId,
  connection,
  latestSequence,
  reconnectAttempts,
  replayedBalls,
  lastSync,
  onClose,
}: {
  open: boolean
  matchId: string
  connection: 'connecting' | 'live' | 'offline'
  latestSequence: number
  reconnectAttempts: number
  replayedBalls: number
  lastSync: string
  onClose: () => void
}) {
  if (!open) return null

  return (
    <aside className="sync-drawer" aria-label="Sync and replay inspector">
      <div className="sync-drawer-heading">
        <div>
          <Activity aria-hidden="true" />
          <span>Sync & Replay Inspector</span>
        </div>
        <button type="button" onClick={onClose} aria-label="Close inspector">
          <X aria-hidden="true" />
        </button>
      </div>
      <dl>
        <div><dt>Connection</dt><dd>{connection}</dd></div>
        <div><dt>Match ID</dt><dd>{matchId}</dd></div>
        <div><dt>Latest sequence</dt><dd>{latestSequence}</dd></div>
        <div><dt>Reconnect attempts</dt><dd>{reconnectAttempts}</dd></div>
        <div><dt>Missed balls replayed</dt><dd>{replayedBalls}</dd></div>
        <div><dt>Last synchronization</dt><dd>{lastSync}</dd></div>
      </dl>
      <div className="sync-drawer-note">
        <CheckCircle2 aria-hidden="true" />
        Values are derived from the active WebSocket session.
      </div>
    </aside>
  )
}

export function AppNavbar({
  activePage,
  connection,
  userName,
  userRole,
  isAdmin,
  simulateBusy,
  latestSequence,
  replaying,
  onNavigate,
  onOpenAuth,
  onSignOut,
  onOpenSync,
  onSimulate,
  onReplay,
}: {
  activePage: PageId
  connection: 'connecting' | 'live' | 'offline'
  userName?: string
  userRole?: 'fan' | 'admin'
  isAdmin: boolean
  simulateBusy: boolean
  latestSequence: number
  replaying: boolean
  onNavigate: (page: PageId) => void
  onOpenAuth: () => void
  onSignOut: () => void
  onOpenSync: () => void
  onSimulate: () => void
  onReplay: () => void
}) {
  const items: Array<[PageId, string]> = [
    ['live', 'Live Match'],
    ['scorecard', 'Scorecard'],
    ['predictions', 'Predictions'],
    ['community', 'Community'],
    ['assistant', 'AI Match Assistant'],
  ]

  return (
    <header className="topbar">
      <button
        type="button"
        className="brand"
        aria-label="Krikbuzz Live home"
        onClick={() => onNavigate('live')}
      >
        <span className="brand-mark">K</span>
        <span>krikbuzz<span className="brand-light">live</span></span>
      </button>
      <nav className="top-links" aria-label="Main navigation">
        {items.map(([page, label]) => (
          <button
            type="button"
            key={page}
            className={activePage === page ? 'selected' : ''}
            aria-current={activePage === page ? 'page' : undefined}
            onClick={() => onNavigate(page)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="account-area">
        <button
          type="button"
          className={`connection ${connection}`}
          onClick={onOpenSync}
          aria-label="Open sync and replay inspector"
        >
          <i />
          {connection === 'live'
            ? 'LIVE DATA'
            : connection === 'connecting'
              ? 'CONNECTING'
              : 'RECONNECTING'}
        </button>
        <button
          type="button"
          className={`sequence-replay ${replaying ? 'replaying' : ''}`}
          onClick={onReplay}
          disabled={latestSequence < 1 || replaying}
          title={replaying ? 'Replaying recent deliveries from the server' : 'Replay the six most recent deliveries'}
          aria-label={replaying ? `Replaying deliveries through sequence ${latestSequence}` : `Replay recent deliveries through sequence ${latestSequence}`}
        >
          {replaying ? 'REPLAYING…' : `SEQ #${latestSequence.toLocaleString('en-IN')}`}
        </button>
        {isAdmin && (
          <button type="button" className="simulate-button" onClick={onSimulate} disabled={simulateBusy}>
            {simulateBusy ? 'Simulating…' : 'Simulate Ball'}
          </button>
        )}
        {userName
          ? (
              <button type="button" className="profile-button" onClick={onSignOut}>
                <span>{userName.slice(0, 1).toUpperCase()}</span>
                <span>{userName.split(' ')[0]}</span>
                {userRole && <small>{userRole}</small>}
              </button>
            )
          : (
              <button type="button" className="login-button" onClick={onOpenAuth}>
                Sign in
              </button>
            )}
      </div>
    </header>
  )
}
