// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RequestEvent } from 'nuxt/server'
import { createApp, createError, defineEventHandler, getQuery, readBody, sendRedirect, setHeader, toWebHandler, toWebRequest } from 'h3'

const state = vi.hoisted(() => ({
  config: { usageAdmins: '', public: { requireAuth: true, githubOrg: 'example' } } as { usageAdmins: string; githubToken?: string; public: Record<string, string | boolean> },
  session: {} as { user?: { login?: string; githubId?: number } },
  clear: vi.fn(async () => 1),
  sync: vi.fn(async (_options: { headers: Headers }) => ({ success: true })),
}))

vi.mock('#app/nuxt', () => ({ useRuntimeConfig: () => state.config, defineNuxtPlugin: (h: unknown) => h }))
vi.mock('../server/storage/db-config', () => ({ isDbConfigured: () => true }))
vi.mock('../server/storage/db', () => ({ isDbConfigured: () => true, getPool: vi.fn() }))
vi.mock('../server/storage/sync-storage', () => ({ clearFailedSyncsForScope: state.clear, getFailedSyncsForScope: vi.fn(), getPendingSyncs: vi.fn(async () => []), getFailedSyncs: vi.fn(async () => []), getPendingSyncsForScope: vi.fn() }))
vi.mock('../server/services/sync-service', () => ({ syncMetricsForDate: state.sync, syncMetricsForDateRange: vi.fn(), syncGaps: vi.fn(), syncBulk: vi.fn(), getSyncStats: vi.fn() }))
vi.mock('../server/services/github-copilot-usage-api-mock', () => ({ isMockMode: () => false }))
vi.mock('../server/storage/user-metrics-storage', () => ({ getUserMetricsByDateRange: vi.fn(async () => ({ userTotals: [{ login: 'alice' }, { login: 'bob' }] })) }))
vi.mock('../server/storage/user-day-metrics-storage', () => ({ getUserDayMetricsByDateRange: vi.fn(), baseScope: (s: string) => s }))
vi.mock('../server/api/seats', () => ({ fetchAllTeamMembers: vi.fn() }))
vi.mock('../server/storage/billing-csv-sync-status-storage', () => ({ createBillingCsvJob: vi.fn(), cancelInFlightBillingCsvJobs: vi.fn(), dismissBillingCsvJob: vi.fn(), BillingCsvJobInFlightError: class extends Error {}, getInFlightBillingCsvJob: vi.fn(), listRecentBillingCsvJobs: vi.fn() }))
vi.mock('../server/services/billing-csv-ingester', () => ({ runBillingCsvIngester: vi.fn() }))

Object.assign(globalThis, {
  defineEventHandler, createError, getQuery, readBody, sendRedirect, setHeader,
  useRuntimeConfig: () => state.config,
  defineOAuthGitHubEventHandler: (options: unknown) => options,
  setUserSession: async (_event: unknown, data: object) => { Object.assign(state.session, data) },
  getUserSession: async () => state.session,
  getAppBaseURL: () => '/', appURL: (path: string) => path,
})

const { isUserAuthorized } = await import('../server/utils/authorization')
Object.assign(globalThis, { isUserAuthorized })
const oauth = (await import('../server/routes/auth/github.get')).default as unknown as { onSuccess: (event: RequestEvent, data: { user: { login: string; id: number; name: string; email: string }; tokens: { access_token: string; expires_in: number } }) => Promise<unknown> }
const middleware = (await import('../server/middleware/github')).default
const metrics = (await import('../server/api/user-metrics')).default
const sync = (await import('../server/api/admin/sync.post')).default
const overview = (await import('../server/api/admin/overview.get')).default
const status = (await import('../server/api/admin/sync-status.get')).default
const probe = (await import('../server/api/auth/usage-admin.get')).default

const app = createApp()
app.use(middleware)
app.use('/login', defineEventHandler(async event => {
  const req = toWebRequest(event)
  const res = { status: 200, headers: new Headers() }
  const body = await oauth.onSuccess({ req, url: new URL(req.url), res, context: event.context }, {
    user: { login: 'alice', id: 1, name: 'Alice', email: 'alice@example.com' },
    tokens: { access_token: 'oauth-token', expires_in: 3600 },
  })
  return new Response(String(body), res)
}))
app.use('/api/user-metrics', metrics)
app.use('/api/auth/usage-admin', probe)
app.use('/api/admin/sync-status', status)
app.use('/api/admin/overview', overview)
app.use('/api/admin/sync', sync)
const request = toWebHandler(app)

beforeEach(() => {
  state.config = { usageAdmins: '', public: { requireAuth: true, githubOrg: 'example' } }
  state.session = {}
  state.clear.mockClear()
  state.sync.mockClear()
})
const login = () => request(new Request('http://localhost/login'))
const syncRequest = () => request(new Request('http://localhost/api/admin/sync', { method: 'POST', headers: { authorization: 'anything', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'clear-failed', scope: 'organization', githubOrg: 'example' }) }))

describe('real OAuth session and admin guards', () => {
  it('keeps cross-user metrics visible when the allowlist is empty', async () => {
    await login()
    expect(state.session.user).toMatchObject({ login: 'alice', githubId: 1 })
    const response = await request(new Request('http://localhost/api/user-metrics?scope=organization&githubOrg=example'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ login: 'alice' }, { login: 'bob' }])
  })
  it.each(['', '   ', ',,,'])('grants admin status for an empty allowlist %j', async allowlist => {
    state.config.usageAdmins = allowlist
    await login()
    const response = await request(new Request('http://localhost/api/auth/usage-admin'))
    expect((await response.json()).isUsageAdmin).toBe(true)
  })
  it.each(['usingGithubAuth', 'isPublicApp', 'authProviders'])('enforces the allowlist when %s enables auth', async flag => {
    state.config.public.requireAuth = false
    state.config.public[flag] = true
    state.config.usageAdmins = 'bob'
    await login()
    expect((await request(new Request('http://localhost/api/admin/overview'))).status).toBe(403)
  })
  it('does not accept an arbitrary authorization header as an admin session', async () => {
    const response = await syncRequest()
    expect(response.status).toBe(401)
    expect(state.clear).not.toHaveBeenCalled()
  })
  it.each(['/api/admin/overview', '/api/admin/sync-status', '/api/admin/sync?scope=organization'])('requires a session for %s despite an authorization header', async path => {
    const response = await request(new Request(`http://localhost${path}`, { headers: { authorization: 'bogus' } }))
    expect(response.status).toBe(401)
  })
  it.each(['/api/admin/overview', '/api/admin/sync-status'])('forbids signed-in non-admin access to %s', async path => {
    state.config.usageAdmins = 'bob'
    await login()
    expect((await request(new Request(`http://localhost${path}`))).status).toBe(403)
  })
  it('forbids a signed-in non-admin from changing sync state', async () => {
    state.config.usageAdmins = 'bob'
    await login()
    expect((await syncRequest()).status).toBe(403)
    expect(state.clear).not.toHaveBeenCalled()
  })
  it.each(['sync-date', 'sync-range', 'sync-gaps', 'sync-last-28', 'sync-bulk', 'retry-failed', 'clear-failed', 'sync-billing-csv', 'sync-billing-csv-range', 'sync-billing-csv-cancel', 'sync-billing-csv-dismiss'])('rejects non-admin sync action %s', async action => {
    state.config.usageAdmins = 'bob'
    await login()
    const response = await request(new Request('http://localhost/api/admin/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, scope: 'organization', githubOrg: 'example' }) }))
    expect(response.status).toBe(403)
  })
  it('permits an authenticated user to access admin sync with an empty allowlist', async () => {
    await login()
    expect((await syncRequest()).status).toBe(200)
    expect(state.clear).toHaveBeenCalledOnce()
  })
  it.each(['/api/admin/overview', '/api/admin/sync-status'])('permits an authenticated user to access %s with an empty allowlist', async path => {
    await login()
    expect((await request(new Request(`http://localhost${path}`))).status).toBe(200)
  })
  it('permits an allowlisted OAuth admin', async () => {
    state.config.usageAdmins = 'alice'
    await login()
    expect((await syncRequest()).status).toBe(200)
    expect(state.clear).toHaveBeenCalledOnce()
  })
  it('uses the OAuth session token rather than the request authorization header', async () => {
    await login()
    const response = await request(new Request('http://localhost/api/admin/sync', { method: 'POST', headers: { authorization: 'bogus', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sync-date', scope: 'organization', githubOrg: 'example', date: '2026-01-01' }) }))
    expect(response.status).toBe(200)
    expect(state.sync.mock.calls[0]?.[0].headers.get('Authorization')).toBe('token oauth-token')
  })
  it('retains the open no-auth deployment mode', async () => {
    state.config.public.requireAuth = false
    state.config.githubToken = 'server-token'
    state.config.usageAdmins = 'bob'
    expect((await syncRequest()).status).toBe(200)
    expect(state.clear).toHaveBeenCalledOnce()
  })
})
