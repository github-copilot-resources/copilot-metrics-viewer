import { sendRedirect } from 'nuxt/server'
import { emitAuditEvent } from '../../utils/audit'
import { createLogger } from '../../utils/logger'

const logger = createLogger('auth-microsoft')

export default defineOAuthMicrosoftEventHandler({
  async onSuccess(event, { user }) {
    const email: string = user.mail || user.userPrincipalName || ''
    if (!isUserAuthorized(event, { email })) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }

    await setUserSession(event, {
      user: {
        login: email,
        name: user.displayName,
        avatarUrl: ''
      }
    })

    await emitAuditEvent('auth.login.success', {
      action: 'login',
      outcome: 'allow',
      target: email,
      detail: { provider: 'microsoft' },
    }, event)

    const config = useRuntimeConfig()
    const defaultOrg = config.public.githubOrg || config.public.githubEnt
    return sendRedirect(event, defaultOrg ? getAppBaseURL(event) : appURL('/select-org', event))
  },
  async onError(event, error) {
    await emitAuditEvent('auth.login.error', {
      action: 'login',
      outcome: 'deny',
      detail: { provider: 'microsoft' },
    }, event)
    logger.error('Microsoft OAuth error:', { requestId: event.context.requestId }, error)
    return sendRedirect(event, getAppBaseURL(event))
  }
})
