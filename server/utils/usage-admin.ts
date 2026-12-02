/** Usage-admin gating for billing, administrative, and per-user data.
 * Authenticated deployments require an explicit login/email allowlist.
 * No-auth PAT deployments remain open and must be network-restricted.
 */

import type { H3Event, EventHandlerRequest } from 'h3'
import type { AuthorizedIdentity } from './authorization'

/** Match an identity against an explicit comma-separated allowlist. */
export function isUsageAdmin(
  identity: AuthorizedIdentity,
  allowlist: string
): boolean {
  const allowed = allowlist
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)

  const login = identity.login?.toLowerCase()
  const email = identity.email?.toLowerCase()
  if (!login && !email) {
    return false
  }

  return allowed.some(entry =>
    (login !== undefined && entry === login) ||
    (email !== undefined && entry === email)
  )
}

/** PAT/no-auth mode is open; authenticated mode requires a listed session. */
export async function isUsageAdminForEvent(
  event: H3Event<EventHandlerRequest>
): Promise<boolean> {
  const config = useRuntimeConfig(event)
  const allowlist = (config.usageAdmins as string | undefined) ?? ''

  // PAT-mode short-circuit: when no OAuth/auth provider is configured, there
  // is no per-user identity to gate on. The deployment operator is implicitly
  // the only "user" — treat them as admin so the Billing tab remains usable.
  // PAT-mode deployments are expected to be locked down at the network layer
  // (e.g. PREVIEW_ALLOWED_IPS) rather than at the row layer.
  const pub = config.public as Record<string, unknown>
  const authConfigured =
    pub.requireAuth || pub.usingGithubAuth || pub.isPublicApp || !!pub.authProviders
  if (!authConfigured) return true

  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { login?: string; email?: string } | undefined
  if (!user) {
    return false
  }

  return isUsageAdmin({ login: user.login, email: user.email }, allowlist)
}

/**
 * Throws 403 if the caller is not a usage admin. Use this at the top of any
 * server handler that returns admin-gated billing data.
 */
export async function requireUsageAdmin(
  event: H3Event<EventHandlerRequest>
): Promise<void> {
  const ok = await isUsageAdminForEvent(event)
  if (!ok) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Forbidden: your account is not on the NUXT_USAGE_ADMINS allowlist.'
    })
  }
}

/**
 * Resolve the session login for filtering per-user data when the caller is
 * NOT a usage admin. Returns `null` when no session is available (e.g.
 * unauthenticated PAT-mode requests) so the caller can decide how to react.
 *
 * Used by /api/user-metrics and /api/seats to enforce issue #398's rule:
 * "non-admins may only see their own user breakdown row".
 */
export async function getSessionLoginForFilter(
  event: H3Event<EventHandlerRequest>
): Promise<string | null> {
  const session = await getUserSession(event).catch(() => null)
  const user = session?.user as { login?: string } | undefined
  return user?.login || null
}

