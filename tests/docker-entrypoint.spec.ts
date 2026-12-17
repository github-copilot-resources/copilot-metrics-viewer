// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8')
const entrypoint = [...dockerfile.matchAll(/echo '([^']*)' >>? \/entrypoint\.sh/g)]
  .map(match => match[1]!)
  .filter(line => line !== 'node /app/server/index.mjs')
  .concat('printf "%s" "$NUXT_APP_SECRET"')
  .join('\n')

describe('Docker session-secret compatibility', () => {
  it.each([
    [{ NUXT_APP_SECRET: 'new-secret', NUXT_SESSION_PASSWORD: 'old-secret' }, 'new-secret'],
    [{ NUXT_SESSION_PASSWORD: 'old-secret' }, 'old-secret'],
    [{ SESSION_SECRET: 'legacy' }, 'legacy'.repeat(4)],
    [{ NUXT_GITHUB_TOKEN: 'legacy-token' }, 'legacy-token'.repeat(2)],
  ])('maps legacy settings without overriding the new setting: %j', (env, expected) => {
    expect(execFileSync('/bin/sh', ['-c', entrypoint], { env, encoding: 'utf8' })).toBe(expected)
  })
})
