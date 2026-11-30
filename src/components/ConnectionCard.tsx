import { useState, type FormEvent } from 'react'
import { useFlight } from '../context/useFlight'
import { useUndo } from '../context/useUndo'
import { departClock, statusLabel } from '../data/flight'
import { DEMO_CONNECTION_NUMBER, connectTime, isTight } from '../services/connections'
import type { Connection } from '../hooks/useConnection'

// Passenger: their connecting flight on Flight Info. Nothing is shared with
// crew until they tap "Tell the crew".
export default function ConnectionCard({ conn }: { conn: Connection }) {
  const { flight, isDemo } = useFlight()
  const undo = useUndo()
  const [value, setValue] = useState('')
  const [editing, setEditing] = useState(false)
  const info = conn.info
  const tight = isTight(conn.level)
  const canceled = info && statusLabel(info.status).label === 'Canceled'

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim()) return
    void conn.check(value).then(() => { setValue(''); setEditing(false) })
  }

  const stopSharing = () => undo.defer({ key: 'conn:unshare', message: 'Stopped sharing your connection', commit: conn.unshare })

  if (!conn.ready) return null

  if (!info || editing) {
    return (
      <div className="info-card info-wide">
        <p className="eyebrow section-label">Your connection</p>
        <p className="conn-lede">Catching another flight? Add it to see its status and how long you'll have after landing.</p>
        <form className="lookup" onSubmit={submit}>
          <div className="lookup-row">
            <input
              className="lookup-input"
              value={value}
              onChange={(e) => setValue(e.target.value.toUpperCase())}
              placeholder="Flight no. e.g. AA 1234"
              maxLength={8}
              aria-label="Connecting flight number"
              aria-invalid={!!conn.error}
            />
            <button className="lookup-btn" disabled={conn.checking || !value.trim()}>{conn.checking ? 'Checking…' : 'Check flight'}</button>
            {editing && <button type="button" className="lookup-reset" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
          {conn.error ? <p className="hint hint-error">{conn.error}</p>
            : isDemo && <p className="hint">Demo flight: try {DEMO_CONNECTION_NUMBER}.</p>}
        </form>
      </div>
    )
  }

  const status = statusLabel(info.status)
  const gate = [info.departureGate && `Gate ${info.departureGate}`, info.departureTerminal && `Terminal ${info.departureTerminal}`].filter(Boolean).join(' · ')

  return (
    <div className="info-card info-wide">
      <div className="ride-head">
        <p className="eyebrow section-label">Your connection</p>
        {conn.shared && <span className="pill pill-done">Crew know</span>}
      </div>
      <p className="conn-route">
        {info.flightNumber} <span className="dim">{info.origin.code} →</span> {info.destination.code}
        {info.destination.city && <span className="conn-city"> {info.destination.city}</span>}
      </p>

      <dl className="pass-fields info-fields conn-fields">
        <div><dt>Status</dt><dd className={`status status-${status.tone}`}>{status.label}</dd></div>
        <div><dt>Departs</dt><dd>{departClock(info) || '—'} <span className="tz">{info.origin.code} time</span></dd></div>
        <div><dt>Gate</dt><dd>{info.departureGate ?? '—'} <span className="tz">{info.departureTerminal ? `Terminal ${info.departureTerminal}` : info.departureGate ? '' : 'Not posted yet'}</span></dd></div>
        <div>
          <dt>Time to connect</dt>
          <dd className={tight ? 'conn-tight' : ''}>{conn.minutes === null ? '—' : conn.minutes <= 0 ? 'None' : connectTime(conn.minutes)} <span className="tz">after landing, estimated</span></dd>
        </div>
      </dl>

      {conn.error && <p className="hint hint-error">{conn.error}</p>}

      {conn.wrongAirport ? (
        <p className="notice notice-warn conn-notice">This flight leaves from {info.origin.code}, but we land at {flight.destination.code}. Check the number and try again.</p>
      ) : conn.shared ? (
        <div className="notice notice-ok notice-row conn-notice">
          <span>The crew know about your connection{gate && ` (${gate})`}.{tight && ' They can help you get off quickly after landing.'}</span>
          <button className="btn-quiet" disabled={conn.busy} onClick={stopSharing}>Stop sharing</button>
        </div>
      ) : (
        <div className={`notice notice-row conn-notice${tight || canceled ? ' notice-warn' : ''}`}>
          <span>
            {canceled ? 'This flight shows as canceled. Tell the crew, and they can tell you where to go after landing.'
              : conn.level === 'missed' ? 'Right now it leaves before we land. Tell the crew, and they can tell you what to do next.'
                : tight ? "That's a tight connection. Tell the crew, so they can help you get off the plane quickly."
                  : 'You should have time to make it. You can still let the crew know.'}
          </span>
          <button className={`btn ${tight || canceled ? 'btn-primary' : 'btn-outline'}`} disabled={conn.busy} onClick={() => void conn.share()}>
            {conn.busy ? 'Sending…' : 'Tell the crew'}
          </button>
        </div>
      )}

      <div className="conn-actions">
        <button className="btn-quiet" onClick={() => setEditing(true)}>Change flight</button>
        <button className="btn-quiet" disabled={conn.busy} onClick={() => void conn.remove()}>Remove</button>
      </div>
      <p className="info-meta">
        Times are estimates and update as both flights change. Boarding usually closes before the departure time shown.
        Only the crew on this flight can see your connection, and only after you tap Tell the crew.
      </p>
    </div>
  )
}
