import { describe, it, expect } from 'vitest';
import { normalizeInstallationAccount } from '../server/utils/installation-account';

describe('normalizeInstallationAccount', () => {
  it('uses login for org/user accounts', () => {
    expect(normalizeInstallationAccount({ login: 'octo-org', type: 'Organization' }))
      .toEqual({ login: 'octo-org', type: 'Organization' });
  });

  it('falls back to slug for Enterprise accounts', () => {
    expect(normalizeInstallationAccount({ slug: 'octo-ent', type: 'Enterprise' }))
      .toEqual({ login: 'octo-ent', type: 'Enterprise' });
  });

  it('prefers login when both are present', () => {
    expect(normalizeInstallationAccount({ login: 'a', slug: 'b', type: 'Organization' })?.login).toBe('a');
  });

  it.each([
    [null],
    [undefined],
    ['str'],
    [{ type: 'Enterprise' }],
    [{ login: '', slug: '  ', type: 'Organization' }],
    [{ login: 5, type: 'Organization' }],
    [{ login: 'x' }],
    [{ login: 'x', type: 'Bogus' }],
  ])('returns null for malformed account %j', (account) => {
    expect(normalizeInstallationAccount(account)).toBeNull();
  });
});

describe('listAppInstallations', () => {
  it('lists Enterprise installations by slug and skips malformed accounts', async () => {
    const { generateKeyPairSync } = await import('node:crypto');
    const { vi } = await import('vitest');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const fetchMock = vi.fn().mockResolvedValue([
      { id: 1, account: { login: 'octo-org', type: 'Organization' } },
      { id: 2, account: { slug: 'octo-ent', type: 'Enterprise' } },
      { id: 3, account: null },
    ]);
    (globalThis as { $fetch?: unknown }).$fetch = fetchMock;
    vi.resetModules();
    const { listAppInstallations } = await import('../server/modules/github-app-auth');
    const result = await listAppInstallations('123', pem);
    expect(result).toEqual([
      { id: 1, login: 'octo-org', type: 'Organization' },
      { id: 2, login: 'octo-ent', type: 'Enterprise' },
    ]);
  });
});
