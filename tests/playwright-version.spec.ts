// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const lock = JSON.parse(read('../package-lock.json'))
const playwrightVersion = lock.packages['node_modules/@playwright/test'].version

describe('Playwright browser compatibility', () => {
  it('uses the same version for the test runner and browser API', () => {
    expect(lock.packages['node_modules/playwright-core'].version).toBe(playwrightVersion)
  })

  it.each(['../Dockerfile', '../.github/workflows/playwright.yml'])(
    'matches the browser image in %s to the installed test runner',
    (path) => {
      const versions = [...read(path).matchAll(/mcr\.microsoft\.com\/playwright:v([\d.]+)-/g)]
        .map(match => match[1])

      expect(versions.length).toBeGreaterThan(0)
      expect(versions).toEqual(versions.map(() => playwrightVersion))
    },
  )
})
