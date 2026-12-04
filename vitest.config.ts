import { defineVitestConfig } from '@nuxt/test-utils/config'

export default defineVitestConfig({
  // any custom Vitest config you require
  test: {
    exclude: ['**/node_modules/**', '**/e2e-tests/**'],
    environment: 'nuxt',
    // Vitest 5 clears mock calls before each test by default; several suites assert on module-load calls
    clearMocks: false,
    globals: true, // Use describe, test/expect, etc. without importing
    setupFiles: ['./tests/test.setup.ts']
  }
})
