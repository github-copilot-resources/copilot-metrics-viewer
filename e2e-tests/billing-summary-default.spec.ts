import { expect, test } from '@playwright/test';

test('non-admin billing tab stays hidden when summary is disabled', async ({ page }) => {
  const summaryRequests: string[] = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/billing-summary') summaryRequests.push(request.url());
  });
  await page.route('**/api/auth/usage-admin', route => route.fulfill({ json: { isUsageAdmin: false, billingEnabled: true } }));
  await page.goto('/orgs/synthetic-org?mock=true');
  await expect(page.getByRole('tab', { name: 'languages', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'billing', exact: true })).toHaveCount(0);
  expect(summaryRequests).toEqual([]);
});
