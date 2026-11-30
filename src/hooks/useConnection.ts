import { useCallback, useEffect, useRef, useState } from 'react'
import { lookupFlight } from '../services/flightLookup'
import {
  DEMO_CONNECTION_NUMBER, connectMinutes, demoConnection, fetchMyConnection, fromShared, shareConnection, tightness, unshareConnection,
  type Tightness,
} from '../services/connections'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import type { FlightInfo } from '../types'

const REFRESH_MS = 15 * 60_000 // a little over the server's 10 min cache

export interface Connection {
  ready: boolean
  info: FlightInfo | null // the looked-up connecting flight
  minutes: number | null // from our landing to its departure
  level: Tightness | null
  wrongAirport: boolean // it doesn't leave from where we land
  shared: boolean // crew can see it
  checking: boolean
  busy: boolean
  error: string | null
  check: (number: string) => Promise<void>
  remove: () => Promise<void>
  share: () => Promise<void>
  unshare: () => Promise<void>
  retry: () => void
}

const norm = (n: string) => n.toUpperCase().replace(/\s+/g, '')

// The passenger's connecting flight. Kept in memory until they tap "Tell the
// crew"; only then is it saved, so crew can see it. `seat` is null for crew.
export function useConnection(flight: FlightInfo, flightId: string, seat: string | null, isDemo: boolean): Connection {
  const [number, setNumber] = useState<string | null>(null)
  const [info, setInfo] = useState<FlightInfo | null>(null)
  const [shared, setShared] = useState(false)
  const [ready, setReady] = useState(!supabase || !seat)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const arrival = flight.arrivalUtc
  // Latest values for the refresh timer, without restarting it.
  const latest = useRef({ flight, isDemo, shared, info })
  useEffect(() => { latest.current = { flight, isDemo, shared, info } })

  const find = useCallback(async (n: string) => {
    const { flight: f, isDemo: demo } = latest.current
    if (demo && norm(n) === norm(DEMO_CONNECTION_NUMBER)) return demoConnection(f)
    return lookupFlight(n, f.arrivalUtc)
  }, [])

  // New flight or seat: start over, and restore a connection shared earlier.
  useEffect(() => {
    if (!supabase || !seat) return
    let cancelled = false
    const load = async () => {
      setInfo(null); setNumber(null); setShared(false); setError(null)
      try {
        const mine = await fetchMyConnection(flightId, seat)
        if (cancelled || !mine) return
        setShared(true)
        setNumber(mine.number)
        // Lookup down? Show what crew already have instead of an empty form.
        const fresh = await find(mine.number).catch(() => fromShared(mine, latest.current.flight))
        if (!cancelled) setInfo(fresh)
      } catch (e) {
        if (!cancelled) setError(friendlyError(e, "We couldn't load your connection."))
      } finally {
        if (!cancelled) setReady(true)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [flightId, seat, find, attempt])

  // Delays and gate changes: re-check, and keep crew's copy current.
  useEffect(() => {
    if (!number || !seat) return
    const t = setInterval(async () => {
      try {
        const fresh = await find(number)
        const old = latest.current.info
        setInfo(fresh)
        const changed = !old || old.departureUtc !== fresh.departureUtc || old.departureGate !== fresh.departureGate || old.status !== fresh.status
        if (latest.current.shared && changed) await shareConnection(flightId, seat, fresh)
      } catch {
        // Keep the last good status; the next check may work.
      }
    }, REFRESH_MS)
    return () => clearInterval(t)
  }, [number, seat, flightId, find])

  const check = useCallback(async (n: string) => {
    if (!seat) return
    setChecking(true)
    setError(null)
    try {
      const found = await find(n)
      setInfo(found)
      setNumber(found.flightNumber)
      // Switching flights while shared: crew get the new one.
      if (latest.current.shared) await shareConnection(flightId, seat, found)
    } catch (e) {
      setError(friendlyError(e, "We couldn't find that flight. Check the number and try again."))
    } finally {
      setChecking(false)
    }
  }, [seat, flightId, find])

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(friendlyError(e, "That didn't go through. Please try again."))
    } finally {
      setBusy(false)
    }
  }, [])

  const minutes = info ? connectMinutes(arrival, info.departureUtc) : null

  return {
    ready,
    info,
    minutes,
    level: tightness(minutes),
    wrongAirport: !!info && info.origin.code !== flight.destination.code,
    shared,
    checking,
    busy,
    error,
    check,
    retry: () => setAttempt((a) => a + 1),
    share: () => run(async () => { if (seat && info) { await shareConnection(flightId, seat, info); setShared(true) } }),
    unshare: () => run(async () => { if (seat) { await unshareConnection(flightId, seat); setShared(false) } }),
    remove: () => run(async () => {
      if (seat && latest.current.shared) await unshareConnection(flightId, seat)
      setShared(false); setInfo(null); setNumber(null)
    }),
  }
}
