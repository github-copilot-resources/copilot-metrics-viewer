import { authenticateAndGetGitHubHeaders } from '../modules/authentication';
import { isDbConfigured } from '../storage/db-config';
import { requireUsageAdmin } from '../utils/usage-admin';

type Scope = 'org' | 'ent';

export default defineEventHandler(async (event) => {

    // get runtime config
    const config = useRuntimeConfig(event);

    event.context.ent = config.public.githubEnt
    event.context.org = config.public.githubOrg
    event.context.team = ''

    if (event.context.org) {
        event.context.scope = 'org' as Scope;
    }
    else if (event.context.ent) {
        event.context.scope = 'ent' as Scope;
    }

    // Only apply authentication to API routes
    const url = event.node.req.url || '';

    const healthCheckPaths = ['/api/health', '/api/live', '/api/ready'];
    // Skip authentication for non-API routes, health checks, auth session, AI chat, and org picker
    if (!url.startsWith('/api/') || healthCheckPaths.includes(url) || url.startsWith('/api/_auth/') || url.startsWith('/api/auth/') || url.startsWith('/api/ai/') || url.startsWith('/api/installations') || url.startsWith('/api/msal/')) {
        return;
    }

    // A request header is not a validated identity. Auth-enabled deployments
    // require a session for all protected APIs, including admin routes.
    const requireAuth = config.public.requireAuth || config.public.usingGithubAuth || config.public.isPublicApp || !!config.public.authProviders;
    if (requireAuth) {
        const session = await getUserSession(event).catch(() => null);
        if (!session?.user) {
            throw createError({ statusCode: 401, statusMessage: 'Unauthorized' });
        }
    }

    if (url.startsWith('/api/admin/')) {
        await requireUsageAdmin(event);
    }

    // When historical mode is enabled, metrics come from DB — auth is optional
    // (the handler will request auth only if it needs to sync from the API)
    const historicalMode = isDbConfigured();
    const storedBillingPage = url === '/api/billing-user-page' || url.startsWith('/api/billing-user-page?');
    if (historicalMode && (storedBillingPage || url.startsWith('/api/metrics') || url.startsWith('/api/seats') || url.startsWith('/api/user-metrics'))) {
        try {
            event.context.headers = await authenticateAndGetGitHubHeaders(event);
        } catch {
            // No auth available — that's fine, the handler will use DB
            event.context.headers = new Headers();
        }
        return;
    }

    // get github headers - this also authenticates the user 
    // and throws exception when authentication is required but not provided
    event.context.headers = await authenticateAndGetGitHubHeaders(event);
})