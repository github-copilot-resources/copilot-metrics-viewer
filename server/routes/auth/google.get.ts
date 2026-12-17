import { sendRedirect } from 'nuxt/server'
import { emitAuditEvent } from '../../utils/audit'
import { createLogger } from '../../utils/logger'

const logger = createLogger('auth-google')

export default defineOAuthGoogleEventHandler({
  async onSuccess(event, { user }) {
    if (!isUserAuthorized(event, { email: user.email })) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }

    await setUserSession(event, {
      user: {
        login: user.email,
        name: user.name,
        avatarUrl: user.picture
      }
    })

    await emitAuditEvent('auth.login.success', {
      action: 'login',
      outcome: 'allow',
      target: user.email,
      detail: { provider: 'google' },
    }, event)

    // If no default org is configured, let the user pick via the org picker
    const config = useRuntimeConfig()
    const defaultOrg = config.public.githubOrg || config.public.githubEnt
    if (!defaultOrg) {
      return sendRedirect(event, appURL('/select-org', event))
    }

    return sendRedirect(event, getAppBaseURL(event))
  },
  async onError(event, error) {
    await emitAuditEvent('auth.login.error', {
      action: 'login',
      outcome: 'deny',
      detail: { provider: 'google' },
    }, event)
    logger.error('Google OAuth error:', { requestId: event.context.requestId }, error)
    return sendRedirect(event, getAppBaseURL(event))
  }
})
