import { useCallback, useEffect, useState } from 'react'
import {
  connectMinutes, fetchFlightConnections, isTight, subscribeFlightConnections, tightness,
  type SharedConnection, type Tightness,
} from '../services/connections'
import { supabase } from '../lib/supabase'
import { NO_BACKEND, friendlyError } from '../lib/errors'

export interface CrewConnection extends SharedConnection {
  minutes: number | null
  level: Tightness | null
}

export interface CrewConnections {
  ready: boolean
  error: string | null
  all: CrewConnection[] // tightest first
  tight: CrewConnection[] // under 75 min (or already missed)
  veryTight: CrewConnection[] // under 45 min
  retry: () => Promise<void>
}

// Connections passengers shared with crew, kept live. Minutes use our latest
// arrival estimate, so a delay moves people into "tight" on its own.
export function useCrewConnections(flightId: string, arrivalUtc: string | null, enabled: boolean): CrewConnections {
  const [rows, setRows] = useState<SharedConnection[]>([])
  const [ready, setReady] = useState(!supabase || !enabled)
  const [error, setError] = useState<string | null>(supabase ? null : NO_BACKEND)

  const refresh = useCallback(async () => {
    if (!enabled) return
    try {
      setRows(await fetchFlightConnections(flightId))
      setError(null)
    } catch (e) {
      setError(friendlyError(e, "We couldn't load connections."))
    } finally {
      setReady(true)
    }
  }, [flightId, enabled])

  useEffect(() => {
    if (!supabase || !enabled) return
    // State updates in refresh() happen after an await, not synchronously.
    // oxlint-disable-next-line react/set-state-in-effect
    void refresh()
    return subscribeFlightConnections(flightId, () => void refresh())
  }, [flightId, enabled, refresh])

  const all = rows
    .map((r) => {
      const minutes = connectMinutes(arrivalUtc, r.departs_utc)
      return { ...r, minutes, level: tightness(minutes) }
    })
    .sort((a, b) => (a.minutes ?? Infinity) - (b.minutes ?? Infinity))

  return {
    ready,
    error,
    all,
    tight: all.filter((c) => isTight(c.level)),
    veryTight: all.filter((c) => c.level === 'very' || c.level === 'missed'),
    retry: refresh,
  }
}
