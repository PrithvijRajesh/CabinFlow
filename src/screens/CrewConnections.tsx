import ErrorNotice from '../components/ErrorNotice'
import { useFlight } from '../context/useFlight'
import { arriveClock, statusLabel } from '../data/flight'
import { connectTime } from '../services/connections'
import type { CrewConnection, CrewConnections as State } from '../hooks/useCrewConnections'

const LEVEL: Record<string, { tag: string; urgent: boolean }> = {
  missed: { tag: 'leaves before we land', urgent: true },
  very: { tag: 'very tight', urgent: true },
  tight: { tag: 'tight', urgent: false },
}

// Departure on our destination's clock (the connection leaves from there).
function departs(c: CrewConnection, timeZone: string | null | undefined) {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: timeZone ?? undefined }).format(new Date(c.departs_utc))
  } catch {
    return ''
  }
}

// Glance-only list: who needs to get off first. Nothing to manage.
export default function CrewConnections({ connections }: { connections: State }) {
  const { flight } = useFlight()
  const tz = flight.destination.timeZone
  const others = connections.all.filter((c) => !LEVEL[c.level ?? ''])

  return (
    <section className="crew-requests">
      <div className="hero">
        <p className="eyebrow">Connections</p>
        <h1 className="display">
          {String(connections.tight.length).padStart(2, '0')} <span className="dim">tight{connections.veryTight.length > 0 && ` · ${connections.veryTight.length} very tight`}</span>
        </h1>
        <p className="lede">Passengers who shared a connection, tightest first. Minutes count from our arrival estimate ({arriveClock(flight)} {flight.destination.code}), so delays update them.</p>
      </div>

      {connections.error && <ErrorNotice message={connections.error} onRetry={connections.retry} />}

      {!connections.ready ? (
        <p className="crew-empty">Loading connections…</p>
      ) : connections.all.length === 0 ? (
        <p className="crew-empty">No passengers have shared a connection yet.</p>
      ) : (
        <div className="cart-grid">
          <div className="crew-list">
            <p className="eyebrow section-label">Tight · {connections.tight.length}</p>
            {connections.tight.length === 0 ? (
              <p className="crew-empty">No tight connections.</p>
            ) : (
              <ul className="crew-rows">{connections.tight.map((c) => <Row key={c.seat} c={c} time={departs(c, tz)} />)}</ul>
            )}
          </div>
          <div className="crew-list">
            <p className="eyebrow section-label">Comfortable · {others.length}</p>
            {others.length === 0 ? (
              <p className="crew-empty">None.</p>
            ) : (
              <ul className="crew-rows">{others.map((c) => <Row key={c.seat} c={c} time={departs(c, tz)} />)}</ul>
            )}
          </div>
        </div>
      )}
      <p className="info-meta">Passengers choose to share this. It's removed if they stop sharing.</p>
    </section>
  )
}

function Row({ c, time }: { c: CrewConnection; time: string }) {
  const level = LEVEL[c.level ?? '']
  const status = statusLabel(c.status)
  const gate = [c.gate && `Gate ${c.gate}`, c.terminal && `Terminal ${c.terminal}`].filter(Boolean).join(' · ')
  return (
    <li className={`req-row${level?.urgent ? ' is-urgent' : ''}`}>
      <span className="crew-seat">{c.seat}</span>
      <span className="req-text">
        <span className="req-label">
          {c.number} → {c.destination}
          {level && <span className={`cart-tag${level.urgent ? ' tag-urgent' : ''}`}>{level.tag}</span>}
          {(status.tone === 'warn' || status.tone === 'bad') && <span className="cart-tag tag-urgent">{status.label}</span>}
        </span>
        <span className="req-note">Departs {time || '—'}{gate && ` · ${gate}`}</span>
        <span className="crew-wait">{c.minutes === null ? '—' : c.minutes <= 0 ? 'no time to connect' : `${connectTime(c.minutes)} to connect`}</span>
      </span>
    </li>
  )
}
