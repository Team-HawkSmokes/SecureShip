import type { EventItem } from '../types/api'

export function errorMessage(error: unknown): string {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message
    : 'Unable to reach the service. Check your connection and try again. If you were booking, check My tickets before retrying.'
}

export function requireRole(user: { role: string } | null, role: 'admin' | 'student') {
  if (user?.role !== role) throw new Error('You do not have permission to do this.')
}

/** Synchronous guard: repeated clicks in the same render cannot send another mutation. */
export function singleFlight() {
  let pending = false
  return async (action: () => Promise<void>) => {
    if (pending) return
    pending = true
    try { await action() } finally { pending = false }
  }
}

export function eventFromApi(item: EventItem) {
  if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.venue !== 'string' || typeof item.description !== 'string' || !Number.isFinite(+new Date(item.starts_at)) || !Number.isInteger(item.capacity) || item.capacity < 1 || !Number.isInteger(item.seats_left) || item.seats_left < 0 || item.seats_left > item.capacity) {
    throw new Error('The service returned invalid event information. Please try again.')
  }
  return {
    id: item.id, title: item.title, kind: 'Talk' as const,
    venue: item.venue, starts: +new Date(item.starts_at), capacity: item.capacity,
    baseBooked: Math.max(0, item.capacity - item.seats_left), description: item.description,
  }
}
