export type UserRole = 'student' | 'admin'

export interface User {
  id: string
  email: string
  name: string
  role: UserRole
}

export interface EventItem {
  id: string
  title: string
  description: string
  venue: string
  starts_at: string
  capacity: number
  seats_left: number
  created_by?: string
  created_at?: string
}

export interface PaginatedEvents {
  items: EventItem[]
  page: number
  size: number
  total: number
}

export interface BookingResponse {
  ticket_id: string
  ticket_code: string
  qr: string
}

export interface TicketItem {
  id?: string
  ticket_code: string
  status: 'CONFIRMED' | 'CANCELLED'
  event_id?: string
  event_title: string
  starts_at: string
  venue: string
  qr: string
}

export type ServiceState = 'up' | 'degraded' | 'down'

export interface ServiceHealth {
  name: string
  endpoint: string
  status: ServiceState
  latencyMs?: number
}

export interface ApiErrorBody {
  error?: string
  message?: string
  field?: string
}
