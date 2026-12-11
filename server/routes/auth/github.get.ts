import type { SecureSessionData } from '#auth-utils';
import { sendRedirect } from 'nuxt/server';
import { emitAuditEvent } from '../../utils/audit';
import { createLogger } from '../../utils/logger'

const logger = createLogger('auth-github')

export default defineOAuthGitHubEventHandler({
  config: {
    // Default scopes: read:user for profile, read:org for org membership (used by org picker).
    // Override via NUXT_OAUTH_GITHUB_CLIENT_SCOPE (comma-separated) when needed.
    scope: process.env.NUXT_OAUTH_GITHUB_CLIENT_SCOPE
      ? process.env.NUXT_OAUTH_GITHUB_CLIENT_SCOPE.split(',')
      : ['read:user'],
  },
  async onSuccess(event, { user, tokens }) {
    const config = useRuntimeConfig();
    const apiBaseUrl = config.githubApiBaseUrl || 'https://api.github.com';

    // Authorize before creating a session
    if (!isUserAuthorized(event, { login: user.login, email: user.email ?? undefined })) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }

    const sessionTokens: SecureSessionData['tokens'] = tokens;
    const expiresIn = sessionTokens.expires_in;
    await setUserSession(event, {
      user: {
        login: user.login,
        githubId: user.id,
        name: user.name,
        avatarUrl: user.avatar_url,
        email: user.email ?? undefined,
      },
      secure: {
        tokens: sessionTokens,
        ...(typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
          ? { expires_at: new Date(Date.now() + expiresIn * 1000).toISOString() }
          : {})
      }
    })

    await emitAuditEvent('auth.login.success', {
      action: 'login',
      outcome: 'allow',
      target: user.login,
      detail: { provider: 'github' },
    }, event)

    // If a default org/ent is pinned via env var, go straight to the home page.
    const defaultOrg = config.public.githubOrg || config.public.githubEnt
    if (defaultOrg) {
      return sendRedirect(event, getAppBaseURL(event))
    }

    // Public app: enumerate this user's accessible installations using the fresh token.
    // /user/installations is scoped to the specific GitHub App (matched by client ID),
    // so it only returns orgs where THIS app is installed AND the user has access.
    if (config.public.isPublicApp) {
      try {
        const data = await $fetch<{ installations: Array<{ account: { login: string; type: string } }> }>(
          `${apiBaseUrl}/user/installations?per_page=100`,
          {
            headers: {
              Authorization: `token ${tokens.access_token}`,
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28'
            }
          }
        )
        const organizations = (data.installations || []).map(i => ({
          login: i.account.login,
          type: i.account.type
        }))

        // Store in session so select-org page can read it without another API call.
        await setUserSession(event, { organizations })

        // Single org: skip the picker, go straight to the dashboard.
        if (organizations.length === 1) {
          return sendRedirect(event, appURL(`/orgs/${organizations[0]!.login}`, event))
        }
      } catch (err) {
        logger.warn('Error fetching installations:', { requestId: event.context.requestId }, err)
        // Fall through to /select-org which shows a text input fallback.
      }
    }

    return sendRedirect(event, appURL('/select-org', event))
  },
  // Optional, will return a json error and 401 status code by default
  async onError(event, error) {
    await emitAuditEvent('auth.login.error', {
      action: 'login',
      outcome: 'deny',
      detail: { provider: 'github' },
    }, event)
    logger.error('GitHub OAuth error:', { requestId: event.context.requestId }, error)
    return sendRedirect(event, getAppBaseURL(event))
  },
})