export type InstallationAccountType = 'Organization' | 'User' | 'Enterprise'

export interface NormalizedInstallationAccount {
  login: string
  type: InstallationAccountType
}

const VALID_TYPES: readonly string[] = ['Organization', 'User', 'Enterprise']

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

/**
 * Normalize a GitHub App installation `account` object.
 * Organization/User accounts expose `login`; Enterprise accounts expose `slug`.
 * Returns null for malformed shapes so callers never match on `undefined`.
 */
export function normalizeInstallationAccount(account: unknown): NormalizedInstallationAccount | null {
  if (!account || typeof account !== 'object') return null
  const { login, slug, type } = account as Record<string, unknown>
  const name = nonEmptyString(login) ?? nonEmptyString(slug)
  if (!name || typeof type !== 'string' || !VALID_TYPES.includes(type)) return null
  return { login: name, type: type as InstallationAccountType }
}
