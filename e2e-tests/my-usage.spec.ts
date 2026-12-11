import { expect, test } from '@playwright/test';
import { DashboardPage } from './pages/DashboardPage';
import { MyUsageTab } from './pages/MyUsageTab';

const tag = { tag: ['@org', '@my-usage'] };

test.describe('Accepted lines explanation', () => {
    const explanation = 'Lines added from accepted completions and agent edits. Chat / ask-only usage adds no lines, so this can be 0 even with many interactions.';

    for (const lines of [0, 1234]) {
        test(`explains accepted lines on hover and keyboard focus (${lines} lines)`, tag, async ({ page }, testInfo) => {
            await page.route('**/api/my-usage?*', route => route.fulfill({
                json: {
                    user: { login: 'synthetic-tooltip-user' },
                    totals: {
                        total_active_days: 3,
                        user_initiated_interaction_count: 42,
                        loc_added_sum: lines,
                        totals_by_ide: [],
                        totals_by_model_feature: [],
                    },
                    dayRecords: [],
                },
            }));
            await page.goto('/orgs/octo-demo-org?mock=true');
            const dashboard = new DashboardPage(page);
            await dashboard.expectMetricLabelsVisible();
            await dashboard.gotoMyUsageTab();
            const myUsage = new MyUsageTab(page);
            await myUsage.expectShowsLogin('synthetic-tooltip-user');
            await expect.poll(() => myUsage.readTile('Interactions')).toBe('42');
            const expectedLines = lines === 0 ? /^0$/ : /^1[,\s]?234$/;
            await expect.poll(async () => (await myUsage.readTile('Accepted lines')).trim()).toMatch(expectedLines);

            const trigger = page.getByTestId('my-usage-accepted-lines-tooltip');
            const tooltip = page.getByRole('tooltip').getByText(explanation, { exact: true });
            await trigger.hover();
            await expect(tooltip).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath('accepted-lines-hover.png'), animations: 'disabled' });
            await page.mouse.move(0, 0);
            await expect(tooltip).toBeHidden();

            await trigger.focus();
            await expect(trigger).toBeFocused();
            await page.keyboard.press('Shift+Tab');
            await page.keyboard.press('Tab');
            await expect(trigger).toBeFocused();
            await expect(trigger).toHaveRole('button');
            await expect(trigger).toHaveAccessibleName('About accepted lines');
            await expect(tooltip).toBeVisible();
            await expect(trigger).toHaveAccessibleDescription(explanation);
            await page.screenshot({ path: testInfo.outputPath('accepted-lines-keyboard.png'), animations: 'disabled' });
            expect((await myUsage.readTile('Accepted lines')).trim()).toMatch(expectedLines);
            expect((await myUsage.readTile('Interactions')).trim()).toBe('42');
        });
    }
});

test('named personal chart layouts preserve keyboard selection and rendered layout', async ({ page }) => {
    await page.goto('/orgs/octo-demo-org?mock=true');
    const dashboard = new DashboardPage(page);
    await dashboard.expectMetricLabelsVisible();
    await dashboard.gotoMyUsageTab();
    const panel = page.locator('.v-window-item--active');
    const single = panel.getByRole('button', { name: 'Single column layout', exact: true });
    const two = panel.getByRole('button', { name: 'Two column layout', exact: true });
    const full = panel.getByRole('button', { name: 'Full width layout', exact: true });
    const container = panel.locator('.v-container').filter({ has: page.getByRole('button', { name: 'Single column layout', exact: true }) });
    await single.focus();
    await page.keyboard.press('Enter');
    await expect(single).toHaveAttribute('aria-pressed', 'true');
    await expect(two).toHaveAttribute('aria-pressed', 'false');
    await expect(container.locator('.v-col--cols-md-6')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(two).toBeFocused();
    await page.keyboard.press('Space');
    await expect(two).toHaveAttribute('aria-pressed', 'true');
    await expect(single).toHaveAttribute('aria-pressed', 'false');
    await expect(container.locator('.v-col--cols-md-6').first()).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(full).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(full).toHaveAttribute('aria-pressed', 'true');
    await expect(container).toHaveClass(/v-container--fluid/);
});

/**
 * Mock-mode bypass: when NUXT_PUBLIC_IS_DATA_MOCKED=true the /api/my-usage
 * endpoint falls back to the fixture user "octocat" so the tab is exercisable
 * without OAuth. See server/api/my-usage.get.ts.
 */
test.describe('My Usage tab', () => {
    test.describe.configure({ mode: 'serial' });

    let dashboard: DashboardPage;

    test.beforeAll(async ({ browser }) => {
        const page = await browser.newPage();
        await page.goto('/orgs/octo-demo-org?mock=true');

        dashboard = new DashboardPage(page);
        await dashboard.expectMetricLabelsVisible();
    });

    test.afterAll(async () => {
        await dashboard?.close();
    });

    test('my usage tab is visible', tag, async () => {
        await expect(dashboard.myUsageTabLink).toBeVisible();
    });

    test('my usage tab shows personal tiles', tag, async () => {
        const myUsage = await dashboard.gotoMyUsageTab();
        await myUsage.expectVisible();
    });

    test('my usage tab shows the signed-in user', tag, async () => {
        const myUsage = await dashboard.gotoMyUsageTab();
        // octocat is the deterministic fixture user (see server/api/my-usage.get.ts)
        await myUsage.expectShowsLogin('octocat');
    });

    test('my usage tab renders non-zero metrics from the fixture', tag, async () => {
        const myUsage = await dashboard.gotoMyUsageTab();

        const activeDays = await myUsage.readTile('Active days');
        expect(parseInt(activeDays, 10)).toBeGreaterThan(0);

        const interactions = await myUsage.readTile('Interactions');
        // toLocaleString may produce commas; strip them before parsing.
        expect(parseInt(interactions.replace(/,/g, ''), 10)).toBeGreaterThan(0);

        const accepted = await myUsage.readTile('Accepted lines');
        expect(parseInt(accepted.replace(/,/g, ''), 10)).toBeGreaterThan(0);
    });

    test('my usage tab displays the AI credits used tile', tag, async () => {
        const myUsage = await dashboard.gotoMyUsageTab();
        // The tile is always rendered; value may be a number, "—" when the
        // field is undefined on the fixture, or "0" when zero.
        await expect(myUsage.aiCreditsLabel).toBeVisible();
        const credits = await myUsage.readTile('AI credits used');
        expect(credits.trim().length).toBeGreaterThan(0);
    });

    test('my usage tab renders adoption phase chip on Active Days card', tag, async () => {
        // PR feat/my-usage: the mock fixture has ai_adoption_phase populated
        // for octocat, so the chip should be rendered next to "Active days".
        // It carries the phase label returned by GitHub (e.g. "Phase 1").
        await dashboard.gotoMyUsageTab();
        const chip = dashboard.page.locator('.v-chip').filter({ hasText: /Phase \d/ }).first();
        await expect(chip).toBeVisible();
    });

    test('my usage tab renders GitHub CLI usage card when fixture has CLI totals', tag, async () => {
        // PR feat/my-usage: totals_by_cli is populated for octocat in the
        // 28-day mock. The card surfaces request count + token usage + last
        // known cli version.
        await dashboard.gotoMyUsageTab();
        const cliCard = dashboard.page.locator('.v-card').filter({ hasText: 'GitHub CLI' }).first();
        await expect(cliCard).toBeVisible();
    });

    test('my usage tab renders Your AI credit spend card from mock billing fixture', tag, async () => {
        // The mock my-usage endpoint injects a synthetic MyUsageSpend payload so
        // the spend card is exercisable without a live billing token.
        // See server/api/my-usage.get.ts mock branch.
        await dashboard.gotoMyUsageTab();
        const title = dashboard.page.locator('.v-card-title').filter({ hasText: 'Your AI credit spend' }).first();
        await expect(title).toBeVisible();
        const card = title.locator('xpath=ancestor::*[contains(@class,"v-card")][1]');
        await expect(card).toContainText('Total spend');
        await expect(card).toContainText('Credits used');
        await expect(card.locator('tbody tr').first()).toBeVisible();
    });

    test('my usage tab renders daily AI credit spend chart', tag, async () => {
        // Daily $ spend chart derives from ai_credits_used × price-per-credit
        // for each day record. Mock mode always populates dayRecords for octocat.
        await dashboard.gotoMyUsageTab();
        const title = dashboard.page.locator('.v-card-title').filter({ hasText: 'Daily AI credit spend' }).first();
        await expect(title).toBeVisible();
        const card = title.locator('xpath=ancestor::*[contains(@class,"v-card")][1]');
        await expect(card.locator('canvas')).toBeVisible();
    });

    test('my usage tab renders daily CLI token usage chart', tag, async () => {
        // Daily CLI tokens chart sums totals_by_cli.token_usage per day.
        // Mock fixture seeds this field for octocat day records.
        await dashboard.gotoMyUsageTab();
        const title = dashboard.page.locator('.v-card-title').filter({ hasText: 'Daily CLI token usage' }).first();
        await expect(title).toBeVisible();
        const card = title.locator('xpath=ancestor::*[contains(@class,"v-card")][1]');
        await expect(card.locator('canvas')).toBeVisible();
    });
});
