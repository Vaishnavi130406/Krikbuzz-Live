type Delivery = {
  seq: number
  inningsNumber: number
  overNumber: number
  ballInOver: number
  totalRuns: number
  wicket: boolean
}

export function ScorecardAnalytics({
  balls,
  inningsNumber,
}: {
  balls: Delivery[]
  inningsNumber: number
}) {
  const inningsBalls = balls
    .filter(ball => ball.inningsNumber === inningsNumber)
    .sort((a, b) => a.seq - b.seq)

  const overTotals = new Map<number, number>()
  const wickets = new Map<number, number>()

  for (const ball of inningsBalls) {
    overTotals.set(
      ball.overNumber,
      (overTotals.get(ball.overNumber) ?? 0) + ball.totalRuns
    )

    if (ball.wicket) {
      wickets.set(ball.overNumber, (wickets.get(ball.overNumber) ?? 0) + 1)
    }
  }

  const overNumbers = [...overTotals.keys()].sort((a, b) => a - b)
  const maxRuns = Math.max(1, ...overTotals.values())
  const wormPoints = inningsBalls.reduce<number[]>((points, ball) => {
    points.push((points.at(-1) ?? 0) + ball.totalRuns)
    return points
  }, [])
  const cumulativeRuns = wormPoints.at(-1) ?? 0
  const maxCumulative = Math.max(1, ...wormPoints)
  const wormPath = wormPoints
    .map((runs, index) => {
      const x = wormPoints.length > 1
        ? (index / (wormPoints.length - 1)) * 100
        : 0
      const y = 100 - (runs / maxCumulative) * 100
      return `${x},${y}`
    })
    .join(' ')

  return (
    <div className="scorecard-analytics">
      <article className="analytics-card">
        <div className="analytics-heading">
          <div>
            <span>MANHATTAN</span>
            <h4>Runs by over</h4>
          </div>
          <small>{overNumbers.length} overs</small>
        </div>
        {overNumbers.length ? (
          <div className="manhattan-chart" role="img" aria-label="Runs scored in each over">
            {overNumbers.map(over => (
              <div key={over} className="manhattan-column">
                <span
                  className={wickets.has(over) ? 'has-wicket' : ''}
                  style={{
                    height: `${Math.max(8, ((overTotals.get(over) ?? 0) / maxRuns) * 100)}%`,
                  }}
                  title={`Over ${over + 1}: ${overTotals.get(over) ?? 0} runs`}
                />
                <small>{over + 1}</small>
              </div>
            ))}
          </div>
        ) : <p className="analytics-empty">No over data is available.</p>}
      </article>

      <article className="analytics-card">
        <div className="analytics-heading">
          <div>
            <span>RUN WORM</span>
            <h4>Cumulative runs</h4>
          </div>
          <small>{cumulativeRuns} runs</small>
        </div>
        {wormPoints.length ? (
          <svg
            className="run-worm"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label="Cumulative runs across deliveries"
          >
            <polyline points={wormPath} />
            {inningsBalls.map((ball, index) => {
              if (!ball.wicket) return null
              const x = wormPoints.length > 1
                ? (index / (wormPoints.length - 1)) * 100
                : 0
              const y = 100 - (wormPoints[index] / maxCumulative) * 100

              return (
                <circle
                  key={ball.seq}
                  cx={x}
                  cy={y}
                  r="2"
                  className="wicket-marker"
                >
                  <title>{`Wicket at delivery ${ball.seq}`}</title>
                </circle>
              )
            })}
          </svg>
        ) : <p className="analytics-empty">No run-worm data is available.</p>}
      </article>
    </div>
  )
}
