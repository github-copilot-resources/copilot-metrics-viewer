import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { MockedFunction } from 'vitest'
import type { H3Event } from 'h3'
import { isDbConfigured } from '../server/storage/db-config'

vi.mock('../server/storage/db-config', () => ({ isDbConfigured: vi.fn(() => false) }))

// Stub Nuxt/h3 helper used at module import time so defineEventHandler calls in
// the middleware file don't throw during tests.
vi.stubGlobal('defineEventHandler', (handler: unknown) => handler)

// Mock the authentication module so the middleware uses the mocked function.
vi.mock('../server/modules/authentication', () => ({
  authenticateAndGetGitHubHeaders: vi.fn()
}))

// We'll import the mocked auth module and the middleware dynamically after the
// defineEventHandler stub is installed (static imports are hoisted and would
// otherwise attempt to evaluate the middleware file too early).
let authenticateAndGetGitHubHeaders: MockedFunction<typeof import('../server/modules/authentication').authenticateAndGetGitHubHeaders>
let middlewareHandler: typeof import('../server/middleware/github').default

function makeEvent(url: string): H3Event {
  return { node: { req: { url } }, context: {} } as unknown as H3Event
}

beforeEach(async () => {
  vi.clearAllMocks()
  vi.mocked(isDbConfigured).mockReturnValue(false)

  // Minimal runtime config used by the middleware
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      githubEnt: undefined,
      githubOrg: undefined,
      version: 'test'
    }
  }))

  // Dynamically import the mocked authentication module and middleware
  const auth = await import('../server/modules/authentication')
  authenticateAndGetGitHubHeaders = vi.mocked(auth.authenticateAndGetGitHubHeaders)

  const mw = await import('../server/middleware/github')
  middlewareHandler = mw.default
})

describe('GitHub middleware authentication guard', () => {
  it('lets stored billing pages reach the admin-gated handler without a live GitHub credential', async () => {
    vi.mocked(isDbConfigured).mockReturnValue(true)
    authenticateAndGetGitHubHeaders.mockRejectedValue(new Error('No live GitHub credential'))
    const event = makeEvent('/api/billing-user-page?page=2')
    await middlewareHandler(event)
    expect(event.context.headers).toBeInstanceOf(Headers)
    expect(event.context.headers?.has('Authorization')).toBe(false)
  })

  it('skips authentication for health endpoints', async () => {
    // If the auth function is called during this test, fail the test
    authenticateAndGetGitHubHeaders.mockImplementation(() => { throw new Error('authenticate called unexpectedly') })

    const event = makeEvent('/api/health')

    await expect(middlewareHandler(event)).resolves.not.toThrow()
    expect(authenticateAndGetGitHubHeaders).not.toHaveBeenCalled()
  })

  it('skips authentication for live and ready endpoints', async () => {
    authenticateAndGetGitHubHeaders.mockImplementation(() => { throw new Error('authenticate called unexpectedly') })

    const liveEvent = makeEvent('/api/live')
    const readyEvent = makeEvent('/api/ready')

    await expect(middlewareHandler(liveEvent)).resolves.not.toThrow()
    await expect(middlewareHandler(readyEvent)).resolves.not.toThrow()
    expect(authenticateAndGetGitHubHeaders).not.toHaveBeenCalled()
  })

  it('requires authentication for other api routes', async () => {
    // Return a resolved Headers object to simulate successful authentication
    authenticateAndGetGitHubHeaders.mockResolvedValue(new Headers({ Authorization: 'token x' }))

    const event = makeEvent('/api/metrics')

    await middlewareHandler(event)

    expect(authenticateAndGetGitHubHeaders).toHaveBeenCalled()
    expect(event.context.headers).toBeInstanceOf(Headers)
  })
})
