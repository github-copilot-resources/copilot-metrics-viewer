// @vitest-environment nuxt
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ref } from 'vue';
import BillingCreditsViewer from '../app/components/BillingCreditsViewer.vue';
import billing from '../public/mock-data/billing-credits.json';

const { useFetchMock } = vi.hoisted(() => ({ useFetchMock: vi.fn() }));
mockNuxtImport('useFetch', () => useFetchMock);

describe('BillingCreditsViewer Top token users empty state', () => {
  let wrapper: VueWrapper;

  afterEach(() => {
    wrapper?.unmount();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderUsers(users: object[]) {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ available: false, reason: 'Import billing' }));
    useFetchMock.mockImplementation(async (url: string) => ({
      data: ref(url === '/api/user-metrics' ? users : billing),
      pending: ref(false),
      error: ref(null),
    }));
    wrapper = await mountSuspended(BillingCreditsViewer, {
      props: { queryParams: { isDataMocked: 'true', githubOrg: 'octodemo' } },
      global: {
        stubs: {
          VMain: { template: '<main><slot /></main>' },
          VDataTable: true,
          Bar: { name: 'Bar', props: ['data'], template: '<canvas />' },
        },
      },
    });
    await flushPromises();
    return wrapper.findAll('.v-card').find(card => card.text().includes('Top token users (CLI)'))!;
  }

  test.each([
    { login: 'monalisa' },
    { login: 'monalisa', totals_by_cli: { token_usage: { prompt_tokens_sum: 0, output_tokens_sum: 0 } } },
  ])('renders accurate guidance for absent or zero CLI tokens: %j', async user => {
    const card = await renderUsers([user]);
    expect(card.get('[data-testid="billing-top-token-users-empty-state"]').text())
      .toBe('No CLI token usage was reported for any user in this period.');
    expect(card.find('canvas').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('load the User Metrics tab');
  });

  test('shows the usage window in the error colour', async () => {
    const card = await renderUsers([{ login: 'monalisa' }]);
    expect(card.get('[data-testid="billing-token-window"]').classes()).toContain('text-error');
  });

  test('renders reported CLI tokens without empty guidance or a User Metrics tab visit', async () => {
    const card = await renderUsers([
      { login: 'monalisa', totals_by_cli: { token_usage: { prompt_tokens_sum: 120, output_tokens_sum: 30 } } },
    ]);
    expect(card.find('[data-testid="billing-top-token-users-empty-state"]').exists()).toBe(false);
    expect(card.getComponent({ name: 'Bar' }).props('data')).toMatchObject({
      labels: ['monalisa'],
      datasets: [{ data: [150] }],
    });
  });

  test('omits chart tooltip labels for missing values', async () => {
    await renderUsers([{ login: 'monalisa' }]);
    const vm = wrapper.vm as unknown as {
      topSpendersChartOptions: { plugins: { tooltip: { callbacks: { label: (ctx: { dataset: { label: string }; parsed: { x: null } }) => string } } } };
      topTokensChartOptions: { plugins: { tooltip: { callbacks: { label: (ctx: { parsed: { x: null } }) => string } } } };
    };
    expect(vm.topSpendersChartOptions.plugins.tooltip.callbacks.label({ dataset: { label: 'Cost' }, parsed: { x: null } })).toBe('');
    expect(vm.topTokensChartOptions.plugins.tooltip.callbacks.label({ parsed: { x: null } })).toBe('');
  });
});
