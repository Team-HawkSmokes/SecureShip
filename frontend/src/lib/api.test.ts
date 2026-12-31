import { afterEach, expect, it, vi } from 'vitest'
import { apiFetch, checkServiceHealth, clearToken, eventsApi, getToken, setToken } from './api'
import { requireRole, singleFlight } from './eventActions'

afterEach(() => { clearToken(); vi.unstubAllGlobals() })
it('sends memory token and URL-encodes event identifiers', async () => {
  const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  setToken('memory-token')
  await eventsApi.remove('a/b')
  expect(fetcher.mock.calls[0]?.[0]).toBe('/api/events/a%2Fb')
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe('Bearer memory-token')
})
it('clears expired credentials and reports 401', async () => {
  setToken('expired')
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } })))
  await expect(apiFetch('/api/auth/me')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 })
  expect(getToken()).toBeNull()
})
it('rejects malformed success responses', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Unavailable</html>')))
  await expect(eventsApi.book('42')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
})
it('releases mutation guard after failure', async () => {
  const run = singleFlight()
  await expect(run(async () => { throw new Error('failure') })).rejects.toThrow('failure')
  const next = vi.fn(async () => {})
  await run(next)
  expect(next).toHaveBeenCalledOnce()
})
it('denies anonymous/student admin actions and admin student actions', () => {
  expect(() => requireRole(null, 'admin')).toThrow()
  expect(() => requireRole({ role: 'student' }, 'admin')).toThrow()
  expect(() => requireRole({ role: 'admin' }, 'student')).toThrow()
  expect(() => requireRole({ role: 'admin' }, 'admin')).not.toThrow()
})
it('counts extra status codes as working only when asked (status page sign-in check)', async () => {
  const answer = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })))
  answer(401)
  await expect(checkServiceHealth('Sign-in', '/api/auth/me', [401])).resolves.toMatchObject({ status: 'up' })
  answer(501)
  await expect(checkServiceHealth('Sign-in', '/api/auth/me', [401])).resolves.toMatchObject({ status: 'degraded' })
  answer(502)
  await expect(checkServiceHealth('Sign-in', '/api/auth/me', [401])).resolves.toMatchObject({ status: 'down' })
  answer(401)
  await expect(checkServiceHealth('Website', '/')).resolves.toMatchObject({ status: 'degraded' })
})
