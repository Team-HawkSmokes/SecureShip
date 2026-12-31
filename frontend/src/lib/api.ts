import type {
  ApiErrorBody,
  BookingResponse,
  EventItem,
  PaginatedEvents,
  ServiceHealth,
  TicketItem,
  User,
} from '../types/api'

let authToken: string | null = null

export function getToken(): string | null {
  return authToken
}

export function setToken(token: string): void {
  authToken = token
}

export function clearToken(): void {
  authToken = null
}

/**
 * Plain-language error messages per FRS §5.
 */
export const API_ERROR_MESSAGES: Record<string, string> = {
  NOT_IMPLEMENTED: 'This feature is not available yet. Please try again later.',
  UNAUTHORIZED: 'Please log in to continue.',
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  FORBIDDEN: 'You do not have permission to do this.',
  EVENT_NOT_FOUND: 'This event could not be found.',
  EMAIL_TAKEN: 'An account with this email already exists.',
  SOLD_OUT: 'Sorry, this event is sold out.',
  ALREADY_BOOKED: 'You already have a ticket for this event.',
  HAS_BOOKINGS: 'This event has bookings and cannot be deleted.',
  PAYLOAD_TOO_LARGE: 'The request is too large.',
  VALIDATION_ERROR: 'Please check the highlighted fields.',
  EVENT_CLOSED: 'Booking for this event has closed.',
  CAPACITY_TOO_LOW: 'Capacity cannot be lower than seats already booked.',
  TOO_MANY_REQUESTS: 'Too many attempts. Please wait a moment.',
  INTERNAL_ERROR: 'Something went wrong. Please try again.',
  SERVICE_UNAVAILABLE: 'The service is temporarily unavailable.',
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly field?: string

  constructor(status: number, code: string, message: string, field?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.field = field
  }
}

export function resolveErrorMessage(status: number, body?: ApiErrorBody): { code: string; message: string } {
  if (status === 502 || status === 503) {
    return { code: 'SERVICE_UNAVAILABLE', message: API_ERROR_MESSAGES.SERVICE_UNAVAILABLE }
  }
  if (status === 429) {
    return { code: 'TOO_MANY_REQUESTS', message: API_ERROR_MESSAGES.TOO_MANY_REQUESTS }
  }
  if (status === 413) {
    return { code: 'PAYLOAD_TOO_LARGE', message: API_ERROR_MESSAGES.PAYLOAD_TOO_LARGE }
  }

  if (status === 501) return { code: 'NOT_IMPLEMENTED', message: API_ERROR_MESSAGES.NOT_IMPLEMENTED }
  if (status === 401) return { code: 'UNAUTHORIZED', message: API_ERROR_MESSAGES.UNAUTHORIZED }
  if (status === 403) return { code: 'FORBIDDEN', message: API_ERROR_MESSAGES.FORBIDDEN }

  const code = body?.error || (status >= 500 ? 'INTERNAL_ERROR' : 'VALIDATION_ERROR')
  if (code === 'VALIDATION_ERROR' && body?.message) {
    return { code, message: body.message }
  }
  return {
    code,
    message: API_ERROR_MESSAGES[code] || body?.message || API_ERROR_MESSAGES.INTERNAL_ERROR,
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  if (authToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${authToken}`)
  }

  const response = await fetch(path, { ...init, headers })

  if (response.status === 204) {
    return undefined as T
  }

  let body: ApiErrorBody | undefined
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    body = (await response.json().catch(() => undefined)) as ApiErrorBody | undefined
  }

  if (!response.ok) {
    if (response.status === 401 && authToken) {
      clearToken()
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('secureship:session-expired'))
    }
    const { code, message } = resolveErrorMessage(response.status, body)
    throw new ApiError(response.status, code, message, body?.field)
  }

  if (!body) throw new ApiError(response.status, 'INVALID_RESPONSE', 'The service returned an invalid response. Please try again.')
  return body as T
}

export const authApi = {
  register(payload: { name: string; email: string; password: string }) {
    return apiFetch<{ id: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  login(payload: { email: string; password: string }) {
    return apiFetch<{ token: string; access_token?: string; user?: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  me() {
    return apiFetch<User>('/api/auth/me')
  },
}

export const eventsApi = {
  list(page = 1, size = 20) {
    return apiFetch<PaginatedEvents>(`/api/events?page=${page}&size=${size}`)
  },
  get(id: string) {
    return apiFetch<EventItem>(`/api/events/${encodeURIComponent(id)}`)
  },
  create(payload: { title: string; description: string; venue: string; starts_at: string; capacity: number }) {
    return apiFetch<{ id: string }>('/api/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  update(
    id: string,
    payload: { title: string; description: string; venue: string; starts_at: string; capacity: number },
  ) {
    return apiFetch<EventItem>(`/api/events/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  remove(id: string) {
    return apiFetch<void>(`/api/events/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
  },
  book(id: string) {
    return apiFetch<BookingResponse>(`/api/events/${encodeURIComponent(id)}/book`, {
      method: 'POST',
    })
  },
}

export const ticketsApi = {
  mine() {
    return apiFetch<TicketItem[]>('/api/tickets/mine')
  },
}

/**
 * upStatuses: other status codes that also mean "working". The sign-in check
 * asks /api/auth/me without a token: 401 means login is running, while 501
 * means the service is up but login is not built, so it shows as limited.
 */
export async function checkServiceHealth(name: string, endpoint: string, upStatuses: number[] = []): Promise<ServiceHealth> {
  const started = performance.now()
  try {
    const res = await fetch(endpoint, { cache: 'no-store' })
    const latencyMs = Math.round(performance.now() - started)
    if (res.ok || upStatuses.includes(res.status)) {
      return { name, endpoint, status: latencyMs > 1500 ? 'degraded' : 'up', latencyMs }
    }
    // 502, 503 and 504 come from the gateway when the service does not answer.
    return { name, endpoint, status: [502, 503, 504].includes(res.status) ? 'down' : 'degraded', latencyMs }
  } catch {
    return { name, endpoint, status: 'down' }
  }
}
