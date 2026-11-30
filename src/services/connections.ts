import { supabase } from '../lib/supabase'
import type { FlightInfo } from '../types'

// All connection backend calls live here, so Supabase can later be swapped
// for an onboard server (or the airline's booking data) without touching the UI.

// What crew see. Only exists while the passenger shares it.
export interface SharedConnection {
  seat: string
  number: string
  destination: string
  departs_utc: string
  gate: string | null
  terminal: string | null
  status: string
  shared_at: string
  updated_at: string
}

// Minutes from our landing to the connection's departure.
export function connectMinutes(arrivalUtc: string | null | undefined, departsUtc: string | null | undefined) {
  if (!arrivalUtc || !departsUtc) return null
  return Math.round((new Date(departsUtc).getTime() - new Date(arrivalUtc).getTime()) / 60_000)
}

// Under 45 min is very tight, under 75 is tight. Rough on purpose: real
// minimum connection times vary by airport and airline.
export type Tightness = 'missed' | 'very' | 'tight' | 'ok'
export function tightness(minutes: number | null): Tightness | null {
  if (minutes === null) return null
  if (minutes <= 0) return 'missed'
  if (minutes < 45) return 'very'
  if (minutes < 75) return 'tight'
  return 'ok'
}

// "50 min", "1 h 20 min". Exact, since a few minutes matter here.
export function connectTime(m: number) {
  const a = Math.abs(m)
  return a < 60 ? `${a} min` : `${Math.floor(a / 60)} h${a % 60 ? ` ${a % 60} min` : ''}`
}

export const isTight = (t: Tightness | null) => t === 'missed' || t === 'very' || t === 'tight'

// Demo: a connection that leaves 50 min after the demo flight lands, so the
// "tight" path works in a demo without a real flight.
export const DEMO_CONNECTION_NUMBER = 'CF 1190'
export function demoConnection(flight: FlightInfo): FlightInfo {
  const dep = flight.arrivalUtc ? new Date(new Date(flight.arrivalUtc).getTime() + 50 * 60_000).toISOString() : null
  const arr = dep ? new Date(new Date(dep).getTime() + 135 * 60_000).toISOString() : null
  return {
    flightNumber: DEMO_CONNECTION_NUMBER,
    airline: 'CabinFlow Demo',
    aircraft: 'Airbus A321',
    status: 'Expected',
    origin: { ...flight.destination },
    destination: { code: 'ORD', city: 'Chicago', timeZone: 'America/Chicago' },
    departureTime: '',
    arrivalTime: '',
    departureUtc: dep,
    arrivalUtc: arr,
    departureGate: 'C14',
    departureTerminal: 'C',
  }
}

// The saved row as a flight, for when a fresh lookup fails after a reload.
export function fromShared(c: SharedConnection, flight: FlightInfo): FlightInfo {
  return {
    flightNumber: c.number,
    airline: '',
    aircraft: '',
    status: c.status,
    origin: { ...flight.destination },
    destination: { code: c.destination, city: '', timeZone: null },
    departureTime: '',
    arrivalTime: '',
    departureUtc: c.departs_utc,
    arrivalUtc: null,
    departureGate: c.gate,
    departureTerminal: c.terminal,
  }
}

function client() {
  if (!supabase) throw new Error('Supabase is not configured. Add .env.local and restart the dev server.')
  return supabase
}

// Passenger: their own shared connection, if any.
export async function fetchMyConnection(flightId: string, seat: string): Promise<SharedConnection | null> {
  const { data, error } = await client().rpc('connection_mine', { p_flight: flightId, p_seat: seat })
  if (error) throw error
  return (data as SharedConnection[])[0] ?? null
}

// Crew: every shared connection on this flight.
export async function fetchFlightConnections(flightId: string): Promise<SharedConnection[]> {
  const { data, error } = await client()
    .from('connections')
    .select('seat, number, destination, departs_utc, gate, terminal, status, shared_at, updated_at')
    .eq('flight_id', flightId)
    .order('departs_utc')
  if (error) throw error
  return data
}

export async function shareConnection(flightId: string, seat: string, c: FlightInfo) {
  const { error } = await client().rpc('connection_share', {
    p_flight: flightId,
    p_seat: seat,
    p_number: c.flightNumber.replace(/\s/g, ''),
    p_destination: c.destination.code,
    p_departs: c.departureUtc,
    p_gate: c.departureGate ?? null,
    p_terminal: c.departureTerminal ?? null,
    p_status: c.status,
  })
  if (error) throw error
}

export async function unshareConnection(flightId: string, seat: string) {
  const { error } = await client().rpc('connection_unshare', { p_flight: flightId, p_seat: seat })
  if (error) throw error
}

// Crew: calls onChange when any connection on this flight changes.
export function subscribeFlightConnections(flightId: string, onChange: () => void): () => void {
  const channel = client()
    .channel(`connections-crew:${flightId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'connections', filter: `flight_id=eq.${flightId}` }, onChange)
    .subscribe()
  return () => { void client().removeChannel(channel) }
}
