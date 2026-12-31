import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { clearToken, getToken } from './lib/api'

vi.mock('qrcode', () => ({ toDataURL: async () => 'data:image/png;base64,AA==' }))
const event = { id: '42', title: 'Last Seat Show', description: 'Campus event', venue: 'Hall B', starts_at: '2099-12-24T19:00:00Z', capacity: 30, seats_left: 1 }
let role = 'student'
let book: () => Promise<Response>
let write: () => Promise<Response>
let reads: number
let seatsLeft: number
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
let fetcher: ReturnType<typeof vi.fn>
beforeEach(() => {
  role = 'student'; reads = 0; seatsLeft = 1
  clearToken()
  window.location.hash = '/signin'
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  book = () => json({ ticket_id: 'ticket-1', ticket_code: 'TCK-1', qr: 'payload' }, 201)
  write = () => json({ id: '43' }, 201)
  fetcher = vi.fn((url: string, init?: RequestInit) => {
    if (url === '/api/auth/login') return json({ token: 'test-token' })
    if (url === '/api/auth/me') return json({ id: 'u1', name: 'Student', email: 'student@example.com', role })
    if (url === '/api/tickets/mine') return json([])
    if (url.endsWith('/book')) return book()
    if (init?.method && ['POST', 'PUT', 'DELETE'].includes(init.method)) return write()
    if (url === '/api/events/42') return json(event)
    reads++
    return json({ items: [{ ...event, seats_left: seatsLeft }], page: 1, size: 100, total: 1 })
  })
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => { cleanup(); clearToken(); vi.unstubAllGlobals() })
async function signIn() {
  render(<App />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'student@example.com' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  await screen.findByRole('heading', { name: role === 'admin' ? 'Manage events' : /Upcoming events/ })
}
async function openEvent() {
  await signIn()
  await userEvent.click(screen.getByRole('link', { name: /Last Seat Show/ }))
  await screen.findByRole('button', { name: 'Book my seat' })
}
const bookingCalls = () => fetcher.mock.calls.filter(([url]) => url.endsWith('/book'))
describe('event integration', () => {
  it('prevents duplicate booking requests, disables processing, confirms and refreshes availability', async () => {
    let complete!: (response: Response) => void
    book = () => new Promise(resolve => { complete = resolve })
    await openEvent()
    const button = screen.getByRole('button', { name: 'Book my seat' })
    fireEvent.click(button); fireEvent.click(button)
    expect(bookingCalls()).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Booking…' }).hasAttribute('disabled')).toBe(true)
    const before = reads
    complete(await json({ ticket_id: 'ticket-1', ticket_code: 'TCK-1', qr: 'payload' }, 201))
    await screen.findByRole('heading', { name: /You're in/ })
    expect(reads).toBeGreaterThan(before)
    expect(screen.getByText('TCK-1')).toBeTruthy()
  })
  it.each([
    ['network failure', () => Promise.reject(new TypeError('Failed to fetch')), /Unable to reach/],
    ['501', () => json({ error: 'NOT_IMPLEMENTED' }, 501), /not available yet/],
    ['sold out', () => json({ error: 'SOLD_OUT' }, 409), /sold out/],
  ])('shows %s without inventing a ticket and allows retry', async (_, failure, message) => {
    book = failure
    await openEvent()
    fireEvent.click(screen.getByRole('button', { name: 'Book my seat' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(message)
    expect(screen.queryByRole('heading', { name: /You're in/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Book my seat' }).hasAttribute('disabled')).toBe(false)
    expect(window.location.hash).toBe('#/event/42')
  })
  it('blocks a student from admin routes and removes role switching', async () => {
    await signIn()
    expect(screen.queryByRole('link', { name: 'Manage events' })).toBeNull()
    window.location.hash = '/admin'
    await screen.findByRole('heading', { name: 'Access restricted' })
    expect(screen.queryByRole('button', { name: 'Create event' })).toBeNull()
    expect(screen.queryByText('Try admin view')).toBeNull()
  })
  it('disables booking for an admin', async () => {
    role = 'admin'; await signIn()
    window.location.hash = '/event/42'
    const button = await screen.findByRole('button', { name: 'Student booking only' })
    fireEvent.click(button)
    expect(button.hasAttribute('disabled')).toBe(true)
    expect(bookingCalls()).toHaveLength(0)
  })
  it('keeps admin form open on create failure and sends only contract fields', async () => {
    role = 'admin'; write = () => json({ error: 'NOT_IMPLEMENTED' }, 501)
    await signIn()
    fireEvent.click(screen.getByRole('button', { name: /Create event/ }))
    const dialog = screen.getByRole('dialog')
    for (const [name, value] of [['Title', 'New campus event'], ['Description', 'Description'], ['Venue', 'Hall A'], ['Start date and time', '2099-12-24T19:00'], ['Capacity', '10']]) {
      fireEvent.change(within(dialog).getByLabelText(name), { target: { value } })
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create event' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not available yet/)
    expect(screen.queryByText('Event created.')).toBeNull()
    const call = fetcher.mock.calls.find(([url, init]) => url === '/api/events' && init?.method === 'POST')!
    expect(Object.keys(JSON.parse(String(call[1]?.body))).sort()).toEqual(['capacity', 'description', 'starts_at', 'title', 'venue'])
  })
  it('saves admin edits through PUT', async () => {
    role = 'admin'
    await signIn()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Last Seat Show' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Updated show' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Event updated.')
    expect(fetcher.mock.calls.some(([url, init]) => url === '/api/events/42' && init?.method === 'PUT')).toBe(true)
  })
  it('asks before deletion and keeps the event when deletion fails', async () => {
    role = 'admin'; seatsLeft = 30
    write = () => json({ error: 'HAS_BOOKINGS' }, 409)
    await signIn()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Last Seat Show' }))
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete event' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/has bookings/)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByText('Event deleted.')).toBeNull()
  })
  it('filters sold-out events, searches venues, sorts seats and resets filters', async () => {
    const items = [
      { ...event, id: '1', title: 'Alpha event', seats_left: 0, venue: 'Hall A' },
      { ...event, id: '2', title: 'Bravo event', seats_left: 20, venue: 'Studio' },
      { ...event, id: '3', title: 'Charlie event', seats_left: 3, venue: 'Hall C' },
    ]
    fetcher.mockImplementationOnce(() => json({ items, total: 3, page: 1, size: 100 }))
    window.location.hash = '/events'
    render(<App />)
    await screen.findByRole('heading', { name: 'Alpha event' })
    fireEvent.click(screen.getByLabelText('Available seats only'))
    expect(screen.queryByRole('heading', { name: 'Alpha event' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'seats' } })
    expect(screen.getAllByRole('heading', { level: 3 }).map(item => item.textContent)).toEqual(['Bravo event', 'Charlie event'])
    fireEvent.change(screen.getByLabelText('Search events'), { target: { value: 'Hall C' } })
    expect(screen.getAllByRole('heading', { level: 3 }).map(item => item.textContent)).toEqual(['Charlie event'])
    fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }))
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3)
    expect(screen.getByLabelText('Available seats only').getAttribute('checked')).toBeNull()
  })
  it('searches the admin catalogue without exposing it to students', async () => {
    role = 'admin'
    await signIn()
    fireEvent.change(screen.getByLabelText('Search managed events'), { target: { value: 'unknown venue' } })
    expect(screen.getByText('No events match your search.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit Last Seat Show' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(screen.getByRole('button', { name: 'Edit Last Seat Show' })).toBeTruthy()
  })
  it('shows a real empty event list', async () => {
    fetcher.mockImplementationOnce(() => json({ items: [], page: 1, size: 100, total: 0 }))
    window.location.hash = '/events'
    render(<App />)
    await screen.findByText('No upcoming events yet.')
    expect(screen.queryByText('Cloud Native Night')).toBeNull()
  })
  it('does not grant a demo session when sign-in fails', async () => {
    fetcher.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')))
    render(<App />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'admin@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'SecureShip1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await screen.findByRole('alert')
    expect(getToken()).toBeNull()
    expect(screen.queryByText('Try the demo')).toBeNull()
    expect(window.location.hash).toBe('#/signin')
  })
  it('shows list failure and reloads on retry', async () => {
    fetcher.mockImplementationOnce(() => json({ error: 'INTERNAL_ERROR' }, 500))
    window.location.hash = '/events'
    render(<App />)
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Last Seat Show')
  })
})
describe('routing', () => {
  it('shows "Page not found" for a link that is not a page, not "Event not found"', async () => {
    window.location.hash = '/nothing'
    render(<App />)
    expect(await screen.findByRole('heading', { name: /Page not found/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /Event not found/ })).toBeNull()
  })
})
