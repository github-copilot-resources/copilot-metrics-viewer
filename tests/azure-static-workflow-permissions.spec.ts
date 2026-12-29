// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync(new URL('../.github/workflows/azure-static-web-apps-ashy-sky-02a7d0403.yml', import.meta.url), 'utf8')
const jobs = workflow.split(/^ {2}(?=\w+:)/m)

describe('Azure Static Web Apps workflow permissions', () => {
  it('limits the deployment token to checkout and pull request integration', () => {
    const job = jobs.find(block => block.startsWith('build_and_deploy_job:'))
    expect(job).toMatch(/^ {4}permissions:\r?\n {6}contents: read\r?\n {6}pull-requests: write\r?\n(?= {4}\S)/m)
  })

  it('grants no repository token permissions to the close job', () => {
    const job = jobs.find(block => block.startsWith('close_pull_request_job:'))
    expect(job).toMatch(/^ {4}permissions: \{\}$/m)
  })
})
