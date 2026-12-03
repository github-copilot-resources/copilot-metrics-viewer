import { expect, test } from '@playwright/test'

test('dashboard hydrates without mismatches and still shows the available data range', async ({ page }) => {
  const problems: string[] = []
  page.on('console', (msg) => {
    if (msg.text().includes('Hydration')) problems.push(msg.text())
  })
  await page.goto('/orgs/mocked-org?mock=true')
  await page.waitForLoadState('networkidle')
  await expect(page.getByText(/Data available:/)).toBeAttached()
  expect(problems).toEqual([])
})
