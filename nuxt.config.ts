// https://nuxt.com/docs/api/configuration/nuxt-config
import { readFileSync } from 'fs';
const packageJson = readFileSync('package.json', 'utf8');
const version = JSON.parse(packageJson).version;

export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  devtools: { enabled: process.env.NUXT_DEVTOOLS !== 'false' },
  buildDir: process.env.NUXT_BUILD_DIR || '.nuxt',

  future: {
    compatibilityVersion: 4
  },

  ssr: true,

  app: {
    head: {
      link: [
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.svg' }
      ]
    }
  },

  // when enabling ssr option you need to disable inlineStyles and maybe devLogs
  features: {
    inlineStyles: false,
    devLogs: false,
  },

  build: {
    transpile: ['vuetify'],
  },

  vite: {
    ssr: {
      noExternal: ['vuetify'],
    },
  },

  css: [
    '@/assets/global.css'
  ],
  modules: ['@nuxt/fonts', 'vuetify-nuxt-module', '@nuxt/eslint', 'nuxt-auth-utils'],

  vuetify: {
    moduleOptions: {
      prefixComposables: true,
      // check https://nuxt.vuetifyjs.com/guide/server-side-rendering.html
      ssrClientHints: {
        reloadOnFirstRequest: false,
        viewportSize: true,
        prefersColorScheme: false,

        prefersColorSchemeOptions: {
          useBrowserThemeOnly: false,
        },
      },

      // /* If customizing sass global variables ($utilities, $reset, $color-pack, $body-font-family, etc) */
      // disableVuetifyStyles: true,
      styles: {
        configFile: 'assets/settings.scss',
      },
    },
  },

  auth: {
    // @ts-expect-error - 'github' is a valid runtime option but not in ModuleOptions types
    github: {
      enabled: true,
      clientId: '',
      clientSecret: ''
    }
  },
  nitro: {
    plugins: [
      'plugins/http-agent',
      'plugins/db-init',
    ],
  },
  runtimeConfig: {
    githubToken: '',
    githubBillingToken: '',     // NUXT_GITHUB_BILLING_TOKEN — dedicated classic PAT for billing endpoints (manage_billing:enterprise + SSO-authorized). Absent → Billing tab is hidden.
    billingEnterprise: '',      // NUXT_BILLING_ENTERPRISE — enterprise slug to query for billing (overrides dashboard scope; needed when an org's billing is consolidated at an enterprise).
    githubApiBaseUrl: '',       // NUXT_GITHUB_API_BASE_URL — override for GHE.com (e.g. https://api.SUBDOMAIN.ghe.com)
    aiBaseUrl: 'https://api.openai.com/v1',  // NUXT_AI_BASE_URL — any OpenAI-compatible endpoint (OpenAI, Azure OpenAI /openai/v1, Ollama, LiteLLM, OpenRouter...)
    aiApiKey: '',  // NUXT_AI_API_KEY — API key sent as a Bearer token. Server-only.
    aiModel: 'gpt-4o',  // Model or deployment name for AI chat (NUXT_AI_MODEL)
    aiMaxToolRounds: '5',  // Max tool-calling iterations (NUXT_AI_MAX_TOOL_ROUNDS)
    // GitHub App credentials (alternative to PAT — works with any OAuth provider)
    githubAppId: '',            // NUXT_GITHUB_APP_ID — numeric App ID (preferred); GitHub also accepts the Client ID (NUXT_OAUTH_GITHUB_CLIENT_ID)
    githubAppPrivateKey: '',    // NUXT_GITHUB_APP_PRIVATE_KEY (PEM, \n-escaped)
    logLevel: process.env.NUXT_LOG_LEVEL || 'info',
    logFormat: process.env.NUXT_LOG_FORMAT || '',
    logRequests: process.env.NUXT_LOG_REQUESTS || 'false',
    session: {
      // set to 6h - same as the GitHub token
      maxAge: 60 * 60 * 6,
      password: '',
    },
    oauth: {
      github: {
        clientId: '',
        clientSecret: ''
      },
      google: {
        clientId: '',
        clientSecret: ''
      },
      microsoft: {
        clientId: '',
        clientSecret: '',
        tenant: ''
      },
      auth0: {
        clientId: '',
        clientSecret: '',
        domain: ''
      },
      keycloak: {
        clientId: '',
        clientSecret: '',
        serverUrl: '',
        realm: ''
      }
    },
    // Server-only authorization config (NUXT_AUTHORIZED_USERS, NUXT_AUTHORIZED_EMAIL_DOMAINS)
    authorizedUsers: '',
    authorizedEmailDomains: '',
    // Server-only admin allowlist for the per-user billing breakdown tab
    // (NUXT_USAGE_ADMINS). Closed-by-default: empty list = nobody is admin.
    usageAdmins: '',
    auditLogEnabled: process.env.NUXT_AUDIT_LOG_ENABLED || 'false',
    public: {
      billingSummaryForAll: false, // NUXT_PUBLIC_BILLING_SUMMARY_FOR_ALL
      isDataMocked: false,  // can be overridden by NUXT_PUBLIC_IS_DATA_MOCKED environment variable
      scope: 'organization',  // can be overridden by NUXT_PUBLIC_SCOPE environment variable
      githubOrg: '',
      githubEnt: '',
      // Deprecated: use requireAuth + authProviders instead. Kept for backwards compatibility.
      usingGithubAuth: false,
      // Set to true when any OAuth provider is configured (NUXT_PUBLIC_REQUIRE_AUTH)
      requireAuth: false,
      // Comma-separated list of active OAuth providers shown in the UI, e.g. "github,google,microsoft"
      // (NUXT_PUBLIC_AUTH_PROVIDERS)
      authProviders: '',
      version,
      isPublicApp: false,
      // Deployment metadata (set via NUXT_PUBLIC_DEPLOY_INFO for preview environments)
      deployInfo: '',
      // New API migration flags
      useLegacyApi: false,  // Set true to use deprecated /copilot/metrics API (USE_LEGACY_API)
      // Historical mode is on iff DATABASE_URL is set. Derived at boot so the
      // client-side flag can never drift from the server. There is no separate
      // NUXT_PUBLIC_ENABLE_HISTORICAL_MODE env var — set DATABASE_URL to enable both.
      enableHistoricalMode: !!process.env.DATABASE_URL,
      hiddenTabs: '',  // Comma-separated list of tab names to hide (NUXT_PUBLIC_HIDDEN_TABS)
      enableAiChat: true,  // Enable AI-powered chat for metrics Q&A (NUXT_PUBLIC_ENABLE_AI_CHAT)
      entraClientId: '',    // NUXT_PUBLIC_ENTRA_CLIENT_ID — app registration client ID for MSAL popup auth
      entraTenantId: '',    // NUXT_PUBLIC_ENTRA_TENANT_ID — tenant ID (defaults to 'common' for multi-tenant)
      // Optional site-wide announcement banner. When set, an info banner with this
      // text is shown at the top of the dashboard. Users can dismiss it for the
      // current tab session. (NUXT_PUBLIC_ANNOUNCEMENT_MESSAGE)
      announcementMessage: '',
    }
  }
})