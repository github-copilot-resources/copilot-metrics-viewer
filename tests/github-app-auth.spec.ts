import { generateKeyPairSync } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockFetch = vi.hoisted(() => {
  const fetch = vi.fn()
  ;(globalThis as { $fetch?: unknown }).$fetch = fetch
  return fetch
})

vi.mock('ofetch', () => ({ $fetch: mockFetch }))

import { listAppInstallations } from '../server/modules/github-app-auth'

describe('listAppInstallations', () => {
  it('uses an enterprise account slug when its installation has no login', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    mockFetch.mockResolvedValueOnce([
      {
        id: 42,
        account: { slug: 'my-real-ent', type: 'Enterprise' },
      },
    ])

    const installations = await listAppInstallations(
      '12345',
      privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    )

    expect(installations).toEqual([
      { id: 42, login: 'my-real-ent', type: 'Enterprise' },
    ])
  })

  // Installations are cached per module instance.
  beforeEach(() => { vi.resetModules(); mockFetch.mockReset() })

  const pem = () => generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

  it('prefers installation target_type over account.type and keeps org/user logins', async () => {
    const { listAppInstallations: list } = await import('../server/modules/github-app-auth')
    mockFetch.mockResolvedValueOnce([
      { id: 1, target_type: 'Enterprise', account: { slug: 'ent', type: 'Organization' } },
      { id: 2, target_type: 'Organization', account: { login: 'org' } },
      { id: 3, account: { login: 'someone', type: 'User' } },
    ])
    expect(await list('777', pem())).toEqual([
      { id: 1, login: 'ent', type: 'Enterprise' },
      { id: 2, login: 'org', type: 'Organization' },
      { id: 3, login: 'someone', type: 'User' },
    ])
  })

  it('skips installations with null accounts, unknown types or blank identifiers', async () => {
    const { listAppInstallations: list } = await import('../server/modules/github-app-auth')
    mockFetch.mockResolvedValueOnce([
      { id: 1, account: null },
      { id: 2, target_type: 'Bot', account: { login: 'x' } },
      { id: 3, target_type: 'Enterprise', account: { login: 'wrong-field' } },
      { id: 4, target_type: 'Enterprise', account: { slug: '   ' } },
      { id: 5, target_type: 'Organization', account: { login: 'ok' } },
    ])
    expect(await list('888', pem())).toEqual([{ id: 5, login: 'ok', type: 'Organization' }])
  })

  it('paginates through full pages of installations', async () => {
    const { listAppInstallations: list } = await import('../server/modules/github-app-auth')
    const page1 = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, target_type: 'Organization', account: { login: `o${i}` } }))
    mockFetch.mockResolvedValueOnce(page1)
    mockFetch.mockResolvedValueOnce([{ id: 101, target_type: 'Enterprise', account: { slug: 'ent' } }])
    const result = await list('999', pem())
    expect(result).toHaveLength(101)
    expect(result[100]).toEqual({ id: 101, login: 'ent', type: 'Enterprise' })
    expect(mockFetch.mock.calls[1]![0]).toContain('page=2')
  })
})
