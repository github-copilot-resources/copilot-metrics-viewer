import { expect, test } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';

test.describe('Top token users guidance', () => {
    test('searches and charts users beyond the first metrics page', { tag: ['@org', '@billing'] }, async ({ page }) => {
        const users = Array.from({ length: 1300 }, (_, i) => ({
            login: `paged-user-${String(i).padStart(4, '0')}`,
            totals_by_cli: { token_usage: { prompt_tokens_sum: i === 1299 ? 500 : 0, output_tokens_sum: 0 } },
        }));
        const requests: number[] = [];
        await page.route('**/api/user-metrics?*', route => {
            const pageNumber = Number(new URL(route.request().url()).searchParams.get('page') || 1);
            requests.push(pageNumber);
            return route.fulfill({ json: users.slice((pageNumber - 1) * 500, pageNumber * 500), headers: {
                'X-User-Metrics-Total-Pages': '3',
            } });
        });
        await page.goto('/orgs/octo-demo-org?mock=true');
        const dashboard = new DashboardPage(page);
        await expect(dashboard.billingTabLink).toBeVisible({ timeout: 15000 });
        await dashboard.gotoBillingTab();
        const card = page.locator('.v-card').filter({ has: page.locator('.v-card-title').filter({ hasText: 'Top token users (CLI)' }) }).last();
        await expect(card.locator('canvas')).toBeVisible();
        const search = page.getByTestId('billing-per-user-search').locator('input');
        await expect(search).toBeVisible();
        const count = requests.length;
        await search.fill('paged-user-1299');
        await expect(page.getByRole('row').filter({ hasText: 'paged-user-1299' })).toBeVisible();
        expect(requests.length).toBe(count);
        expect(requests).toContain(2);
        expect(requests).toContain(3);
    });

    for (const hasTokens of [false, true]) {
        test(`shows ${hasTokens ? 'the CLI token chart' : 'empty guidance'} without visiting User Metrics`, {
            tag: ['@org', '@billing'],
        }, async ({ page }, testInfo) => {
            await page.route('**/api/user-metrics?*', async route => {
                const response = await route.fetch();
                expect(response.ok()).toBe(true);
                const users = await response.json();
                // A request sent before the date range is clamped can legitimately return no users.
                if (users.length === 0) {
                    await route.fulfill({ response, json: users });
                    return;
                }
                await route.fulfill({
                    response,
                    json: users.map((user: Record<string, unknown>, index: number) => ({
                        ...user,
                        totals_by_cli: {
                            token_usage: {
                                prompt_tokens_sum: hasTokens && index === 0 ? 120 : 0,
                                output_tokens_sum: hasTokens && index === 0 ? 30 : 0,
                            },
                        },
                    })),
                });
            });
            await page.goto('/orgs/octo-demo-org?mock=true');
            const dashboard = new DashboardPage(page);
            await expect(dashboard.billingTabLink).toBeVisible({ timeout: 15000 });
            await dashboard.gotoBillingTab();

            const card = page.locator('.v-card').filter({
                has: page.locator('.v-card-title').filter({ hasText: 'Top token users (CLI)' }),
            }).last();
            await expect(card).toBeVisible();
            const guidance = card.getByTestId('billing-top-token-users-empty-state');
            if (hasTokens) {
                await expect(card.locator('canvas')).toBeVisible();
                await expect(guidance).toHaveCount(0);
            } else {
                await expect(guidance).toHaveText('No CLI token usage was reported for any user in this period.');
                await expect(card.locator('canvas')).toHaveCount(0);
            }
            await expect(page.getByText(/load the User Metrics tab/i)).toHaveCount(0);
            await expect(dashboard.userMetricsTabLink).toHaveAttribute('aria-selected', 'false');
            await card.screenshot({ path: testInfo.outputPath(hasTokens ? 'cli-token-chart.png' : 'cli-token-empty-guidance.png') });
        });
    }
});
