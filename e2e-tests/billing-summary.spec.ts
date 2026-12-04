import { expect, test } from '@playwright/test';

test.describe('opt-in non-admin billing summary', () => {
  test.use({ baseURL: 'http://127.0.0.1:3011' });

  test('non-admin sees only the opt-in aggregate monthly summary', async ({ page }) => {
    const forbidden: string[] = [];
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path === '/api/billing-credits' || path === '/api/billing-credits-by-user' || path === '/api/billing-credits-top-users') forbidden.push(path);
    });
    await page.route('**/api/auth/usage-admin', route => route.fulfill({ json: { isUsageAdmin: false, billingEnabled: true } }));
    await page.route('**/api/billing-summary?*', route => route.fulfill({ json: {
      timePeriod: { year: 2026, month: 6 }, totals: { credits: 5, grossAmount: 4, netAmount: 3 },
      models: [{ model: 'synthetic-a', credits: 3, grossAmount: 2, netAmount: 1 }, { model: 'synthetic-b', credits: 2, grossAmount: 2, netAmount: 2 }],
    } }));
    await page.goto('/orgs/synthetic-org?mock=true');
    await page.getByRole('tab', { name: 'billing', exact: true }).click();
    await expect(page.getByTestId('billing-summary')).toContainText('synthetic-a');
    await expect(page.getByTestId('billing-summary')).toContainText('synthetic-b');
    await page.getByLabel('Filter models', { exact: true }).fill('synthetic-b');
    await expect(page.getByTestId('billing-summary')).not.toContainText('synthetic-a');
    await expect(page.getByTestId('billing-summary')).toContainText('synthetic-b');
    expect(forbidden).toEqual([]);
  });

  test('non-admin can view a stored summary without a live billing token', async ({ page }) => {
    await page.route('**/api/auth/usage-admin', route => route.fulfill({ json: { isUsageAdmin: false, billingEnabled: false } }));
    await page.route('**/api/billing-summary?*', route => route.fulfill({ json: {
      timePeriod: { year: 2026, month: 6 }, totals: { credits: 5, grossAmount: 4, netAmount: 3 },
      models: [{ model: 'stored-model', credits: 5, grossAmount: 4, netAmount: 3 }],
    } }));
    await page.goto('/orgs/synthetic-org?mock=true');
    await page.getByRole('tab', { name: 'billing', exact: true }).click();
    await expect(page.getByTestId('billing-summary')).toContainText('stored-model');
  });
});

test('admin model filter checks the live roster before paging', async ({ page }) => {
  const requests: string[] = [];
  const users = Array.from({ length: 40 }, (_, i) => `synthetic-user-${String(i).padStart(2, '0')}`);
  const makeItem = (model: string, user?: string) => ({
    product: 'copilot', sku: 'credits', model, unitType: 'credits', pricePerUnit: 1,
    grossQuantity: 1, discountQuantity: 0, netQuantity: 1, grossAmount: 1, discountAmount: 0, netAmount: 1, user,
  });
  await page.route('**/api/auth/usage-admin', route => route.fulfill({ json: { isUsageAdmin: true, billingEnabled: true } }));
  await page.route('**/api/user-metrics?*', route => route.fulfill({ json: users.map(login => ({ login })) }));
  await page.route('**/api/billing-credits?*', route => route.fulfill({
    headers: { 'x-data-source': 'db' }, json: { timePeriod: { year: 2026, month: 6 }, usageItems: [makeItem('model-a'), makeItem('model-b')] },
  }));
  await page.route('**/api/billing-credits-by-user?*', route => {
    const url = new URL(route.request().url());
    const model = url.searchParams.get('model');
    if (model) requests.push(model);
    const logins = (url.searchParams.get('logins') || '').split(',');
    const items = logins.map(user => makeItem(user.endsWith('29') || user.endsWith('39') ? 'model-b' : 'model-a', user))
      .filter(item => !model || item.model === model);
    return route.fulfill({ headers: { 'x-data-source': 'db' }, json: { timePeriod: { year: 2026, month: 6 }, usageItems: items } });
  });
  await page.goto('/orgs/synthetic-org?mock=true');
  await page.getByRole('tab', { name: 'billing', exact: true }).click();
  await page.getByTestId('billing-model-filter').click();
  await page.getByRole('option', { name: 'model-b' }).click();
  const table = page.locator('.v-card').filter({ has: page.locator('.v-card-title').filter({ hasText: 'Per-user breakdown' }) }).last();
  await expect(table.getByRole('row').filter({ hasText: 'synthetic-user-29' })).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: 'synthetic-user-39' })).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: 'synthetic-user-00' })).toHaveCount(0);
  await expect(table).toContainText('1-2 of 2');
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(model => model === 'model-b')).toBe(true);
});

test('admin model filter reloads the stored page and resets it when cleared', async ({ page }) => {
  const seen: string[] = [];
  const item = (model: string) => ({
    product: 'copilot', sku: 'credits', model, unitType: 'credits', pricePerUnit: 1,
    grossQuantity: 1, discountQuantity: 0, netQuantity: 1, grossAmount: 1, discountAmount: 0, netAmount: 1,
  });
  await page.route('**/api/auth/usage-admin', route => route.fulfill({ json: { isUsageAdmin: true, billingEnabled: true } }));
  await page.route('**/api/billing-credits?*', route => route.fulfill({
    headers: { 'x-data-source': 'db' }, json: { timePeriod: { year: 2026, month: 6 }, usageItems: [item('model-a'), item('model-b')] },
  }));
  await page.route('**/api/billing-user-page?*', route => {
    const model = new URL(route.request().url()).searchParams.get('model');
    seen.push(model || '');
    return route.fulfill({ json: {
      available: true, total: 1, topTokenUsers: [], lastImportAt: null,
      window: { startDate: '2026-06-01', endDate: '2026-06-30' },
      rows: [{ user: model === 'model-b' ? 'model-b-user' : 'all-models-user', credits: 1, grossAmount: 1, netAmount: 1, models: 1, tokens: 0 }],
    } });
  });
  await page.goto('/orgs/synthetic-org?mock=true');
  await page.getByRole('tab', { name: 'billing', exact: true }).click();
  const table = page.locator('.v-card').filter({ has: page.locator('.v-card-title').filter({ hasText: 'Per-user breakdown' }) }).last();
  await expect(table).toContainText('all-models-user');
  await page.getByTestId('billing-model-filter').click();
  await page.getByRole('option', { name: 'model-b' }).click();
  await expect(table).toContainText('model-b-user');
  await expect(table).not.toContainText('all-models-user');
  expect(seen).toContain('model-b');
  await page.getByTestId('billing-model-filter').getByRole('button', { name: 'Clear Billing model filter' }).click();
  await expect(table).toContainText('all-models-user');
  expect(seen.at(-1)).toBe('');
});
