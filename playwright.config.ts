import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { defineConfig, devices } from '@playwright/test'
import type { ConfigOptions } from '@nuxt/test-utils/playwright'
import { isCI } from 'std-env'

// set the runtimeConfig values for the test
process.env.NUXT_PUBLIC_USING_GITHUB_AUTH = 'false'
process.env.NUXT_PUBLIC_IS_DATA_MOCKED = 'true'
// Enable historical mode for e2e tests so the teams tab is visible for teams-comparison tests.
// Historical mode is now derived from DATABASE_URL at boot (see nuxt.config.ts) —
// use a sentinel value; the mock-mode server never actually connects to Postgres.
process.env.DATABASE_URL = 'postgres://mock:mock@localhost:5432/mock'
// Hide 'agent activity' tab to test the configurable tabs feature
process.env.NUXT_PUBLIC_HIDDEN_TABS = 'agent activity'
// Enable AI chat for e2e testing (uses mock responses in mock mode)
process.env.NUXT_PUBLIC_ENABLE_AI_CHAT = 'true'

export default defineConfig<ConfigOptions>({
    testDir: 'e2e-tests',
    /* Run tests in files in parallel */
    fullyParallel: true,
    /* Fail the build on CI if you accidentally left test.only in the source code. */
    forbidOnly: !!isCI,
    /* Retry on CI only */
    retries: isCI ? 2 : 0,
    /* Opt out of parallel tests on CI. */
    workers: isCI ? 1 : undefined,
    /* Reporter to use. See https://playwright.dev/docs/test-reporters */
    reporter: isCI ?
        [
            ['html', { open: 'never' }],
            ['github'],
            ['junit', { outputFile: 'results.xml' }]
        ] :
        [
            ['list'],
            ['html', { open: 'never' }]
        ],
    use: {
        /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
        trace: 'on-first-retry',
        baseURL: 'http://localhost:3000',
        screenshot: 'on',
        nuxt: {
            rootDir: fileURLToPath(new URL('.', import.meta.url)),
        }
    },
    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },

        {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'] },
        },

        {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
        },
    ],

    webServer: [{
        command: `NUXT_PUBLIC_BILLING_SUMMARY_FOR_ALL=false ${process.env.RUN_COMMAND || 'npm run dev'}`,
        url: 'http://localhost:3000',
        reuseExistingServer: true,
    }, {
        command: `NUXT_PUBLIC_BILLING_SUMMARY_FOR_ALL=true NUXT_BUILD_DIR=node_modules/.cache/nuxt-billing-summary-e2e NITRO_PORT=3011 PORT=3011 ${process.env.RUN_COMMAND || (isCI ? 'node .output/server/index.mjs' : 'npm run dev')}`,
        url: 'http://127.0.0.1:3011',
        env: { NUXT_SESSION_PASSWORD: process.env.NUXT_SESSION_PASSWORD || randomBytes(32).toString('hex') },
        reuseExistingServer: false,
    }],
})
