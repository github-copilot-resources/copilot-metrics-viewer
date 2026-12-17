import { sendRedirect } from 'nuxt/server'
import { emitAuditEvent } from '../../utils/audit'
import { createLogger } from '../../utils/logger'

const logger = createLogger('auth-keycloak')

export default defineOAuthKeycloakEventHandler({
  async onSuccess(event, { user }) {
    const email: string = user.email || ''
    if (!isUserAuthorized(event, { login: user.preferred_username, email })) {
      throw createError({ statusCode: 403, statusMessage: 'Access denied' })
    }

    await setUserSession(event, {
      user: {
        login: user.preferred_username || email,
        name: user.name,
        avatarUrl: ''
      }
    })

    await emitAuditEvent('auth.login.success', {
      action: 'login',
      outcome: 'allow',
      target: user.preferred_username || email,
      detail: { provider: 'keycloak' },
    }, event)

    const config = useRuntimeConfig()
    const defaultOrg = config.public.githubOrg || config.public.githubEnt
    return sendRedirect(event, defaultOrg ? getAppBaseURL(event) : appURL('/select-org', event))
  },
  async onError(event, error) {
    await emitAuditEvent('auth.login.error', {
      action: 'login',
      outcome: 'deny',
      detail: { provider: 'keycloak' },
    }, event)
    logger.error('Keycloak OAuth error:', { requestId: event.context.requestId }, error)
    return sendRedirect(event, getAppBaseURL(event))
  }
})
