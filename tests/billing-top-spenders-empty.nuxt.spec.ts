// @vitest-environment nuxt
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import BillingCreditsViewer from '../app/components/BillingCreditsViewer.vue';
import billing from '../public/mock-data/billing-credits.json';

const { useFetchMock } = vi.hoisted(() => ({ useFetchMock: vi.fn() }));
mockNuxtImport('useFetch', () => useFetchMock);

describe('top spenders availability', () => {
  afterEach(() => vi.clearAllMocks());
  async function render(topError: object | null, topData: object | null = null, empty = false) {
    useFetchMock.mockImplementation(async (url: string) => ({
      data: ref(url.includes('top-users') ? topData : url.includes('user-metrics') ? [] : empty ? { ...billing, usageItems: [] } : billing),
      pending: ref(false), error: ref(url.includes('top-users') ? topError : null),
    }));
    return mountSuspended(BillingCreditsViewer, { global: { stubs: {
      VMain: { template: '<main><slot /></main>' }, VDataTable: true, VDataTableServer: true,
      Bar: { name: 'Bar', props: ['data'], template: '<canvas />' },
    } } });
  }
  it.each([false, true])('explains unavailable coverage and offers import guidance, even with no aggregate rows (empty=%s)', async empty => {
    const reason = 'No ingested billing data covers 2026-05-01 → 2026-05-31. Top spenders requires DB-backed enterprise billing data.';
    const wrapper = await render({ statusCode: 409, statusMessage: reason, data: { data: { reason: 'top-users-requires-db' } } }, null, empty);
    const state = wrapper.get('[data-testid="top-spenders-unavailable"]');
    expect(state.text()).toContain(reason);
    expect(state.classes()).not.toContain('v-alert--error');
    expect(state.text()).toContain('Billing CSV ingest');
    expect(state.get('a').attributes('href')).toContain('#billing-csv-ingest-local-cache-multi-month-windows');
    await state.get('button').trigger('click');
    expect(wrapper.emitted('open-admin')).toHaveLength(1);
    wrapper.unmount();
  });
  it('shows the configuration reason instead of a stale chart', async () => {
    const reason = 'Top spenders requires DB-backed enterprise billing data.';
    const wrapper = await render({ statusCode: 409, data: { statusMessage: reason, data: { reason: 'top-users-requires-db' } } },
      { metric: 'grossAmount', users: [{ user: 'old-user', grossAmount: 2, netAmount: 0 }] });
    expect(wrapper.get('[data-testid="top-spenders-unavailable"]').text()).toContain(reason);
    expect(wrapper.findComponent({ name: 'Bar' }).exists()).toBe(false);
    wrapper.unmount();
  });
  it('distinguishes unexpected errors from missing coverage', async () => {
    const wrapper = await render({ statusCode: 500, statusMessage: 'Synthetic server failure' });
    expect(wrapper.get('[data-testid="top-spenders-error"]').text()).toContain('Synthetic server failure');
    expect(wrapper.find('[data-testid="top-spenders-unavailable"]').exists()).toBe(false);
    wrapper.unmount();
  });
  it('renders actual ranking and distinguishes successful zero spend', async () => {
    const wrapper = await render(null, { metric: 'grossAmount', users: [{ user: 'example', grossAmount: 2, netAmount: 0, credits: 1 }] });
    expect(wrapper.findComponent({ name: 'Bar' }).props('data')).toMatchObject({ labels: ['example'] });
    wrapper.unmount();
    const zero = await render(null, { metric: 'netAmount', users: [] });
    expect(zero.text()).toContain('No positive spend for this period.');
    zero.unmount();
  });
});
