// @vitest-environment node
import type { RequestEvent } from 'nuxt/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { sendRedirect } from 'h3'
import type { H3Event } from 'h3'
import { authenticateAndGetGitHubHeaders } from '../server/modules/authentication'

const state = vi.hoisted(() => ({
  config: { public: { githubOrg: 'example', githubEnt: '' } },
  setSession: vi.fn(),
  getSession: vi.fn(),
}))

vi.mock('#app/nuxt', () => ({ useRuntimeConfig: () => state.config }))
vi.mock('../server/utils/audit', () => ({ emitAuditEvent: vi.fn() }))

Object.assign(globalThis, {
  defineOAuthGitHubEventHandler: (options: unknown) => options,
  useRuntimeConfig: () => state.config,
  isUserAuthorized: () => true,
  setUserSession: state.setSession,
  getUserSession: state.getSession,
  getQuery: () => ({}),
  getAppBaseURL: () => '/metrics/',
  sendRedirect,
})

const oauth = (await import('../server/routes/auth/github.get')).default as unknown as {
  onSuccess: (event: RequestEvent, data: {
    user: { login: string; id: number; name: string; avatar_url: string; email: string };
    tokens: { access_token: string; expires_in?: number };
  }) => Promise<unknown>;
}

describe('GitHub OAuth sessions', () => {
  beforeEach(() => {
    state.setSession.mockClear()
  })

  it.each([undefined, 3600])('handles portable OAuth events and token lifetime %s', async expiresIn => {
    const event: RequestEvent = {
      req: new Request('http://localhost/auth/github'),
      url: new URL('http://localhost/auth/github'),
      res: { headers: new Headers() },
      context: {},
    }
    const tokens = { access_token: 'synthetic-oauth-token', ...(expiresIn ? { expires_in: expiresIn } : {}) }
    await oauth.onSuccess(event, {
      user: { login: 'example', id: 1, name: 'Example', avatar_url: '', email: 'example@example.com' },
      tokens,
    })
    expect(event.res.status).toBe(302)
    expect(event.res.headers.get('location')).toBe('/metrics/')
    const session = state.setSession.mock.calls[0]![1]
    expect(session.secure.tokens).toEqual(tokens)
    if (expiresIn) {
      expect(new Date(session.secure.expires_at).getTime()).toBeGreaterThan(Date.now())
    } else {
      expect(session.secure).not.toHaveProperty('expires_at')
    }
  })
})

describe('persisted GitHub token expiration', () => {
  it('rejects expired tokens after their timestamps have been serialized into a cookie', async () => {
    state.getSession.mockResolvedValue({
      secure: { tokens: { access_token: 'expired-token' }, expires_at: '2000-01-01T00:00:00.000Z' },
    })
    await expect(authenticateAndGetGitHubHeaders({} as H3Event)).rejects.toThrow('Authentication required')
  })

  it.each([undefined, '2099-01-01T00:00:00.000Z'])('accepts a usable token with expiration %s', async expiresAt => {
    state.getSession.mockResolvedValue({
      secure: { tokens: { access_token: 'synthetic-token' }, expires_at: expiresAt },
    })
    const headers = await authenticateAndGetGitHubHeaders({} as H3Event)
    expect(headers.get('Authorization')).toBe('token synthetic-token')
  })
})
