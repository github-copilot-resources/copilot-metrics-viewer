// @vitest-environment nuxt
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises, type VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import BillingCreditsViewer from '../app/components/BillingCreditsViewer.vue';

const { useFetchMock } = vi.hoisted(() => ({ useFetchMock: vi.fn() }));
mockNuxtImport('useFetch', () => useFetchMock);

type Vm = {
  perUserSearch: string;
  selectedModel: string | null;
  dataSource: { source: string | null; syncedAt: string | null; reason: string | null };
  topTokensChartData: { labels: string[]; datasets: { data: number[] }[] } | null;
  searchedPerUserRows: { user: string }[];
  perUserPageRows: { user: string }[];
  tableOptions: { page: number };
  onTableOptions: (o: { page: number; itemsPerPage: number; sortBy: never[] }) => void;
};

describe('billing per-user search', () => {
  let wrapper: VueWrapper;
  afterEach(() => {
    wrapper?.unmount();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  async function mountWithUsers(count: number) {
    const users = Array.from({ length: count }, (_, i) => ({ login: `fake-user-${String(i).padStart(3, '0')}` }));
    useFetchMock.mockImplementation(async (url: string) => ({
      data: ref(url === '/api/user-metrics' ? users : { usageItems: [] }),
      pending: ref(false), error: ref(null),
    }));
    const fetch = vi.fn().mockImplementation((_url, { query }) => Promise.resolve({
      usageItems: query.logins.split(',').map((user: string) => ({ user, netQuantity: 1, grossAmount: 1, netAmount: 1 })),
    }));
    vi.stubGlobal('$fetch', fetch);
    wrapper = await mountSuspended(BillingCreditsViewer, {
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, VDataTable: true, VDataTableServer: true, Bar: true } },
    });
    const vm = wrapper.vm as unknown as Vm;
    vm.onTableOptions({ page: 1, itemsPerPage: 25, sortBy: [] });
    await flushPromises();
    fetch.mockClear();
    return { vm, fetch };
  }

  it('searches and ranks all 1,300 paged users without re-fetching on search', async () => {
    const users = Array.from({ length: 1300 }, (_, i) => ({
      login: `user-${String(i).padStart(4, '0')}`,
      totals_by_cli: { token_usage: { prompt_tokens_sum: i, output_tokens_sum: 0 } },
    }));
    const fetch = vi.fn().mockImplementation((url, { query }) => {
      if (url === '/api/user-metrics') {
        const page = Number(query.page);
        return Promise.resolve(users.slice((page - 1) * 500, page * 500));
      }
      return Promise.resolve({ usageItems: [] });
    });
    vi.stubGlobal('$fetch', fetch);
    useFetchMock.mockImplementation(async (url: string, options: { onResponse?: (ctx: unknown) => Promise<void> }) => {
      const response = { ok: true, _data: users.slice(0, 500), headers: new Headers({ 'X-User-Metrics-Total-Pages': '3' }) };
      if (url === '/api/user-metrics') await options.onResponse?.({ response, options: { query: { githubOrg: 'example' } } });
      return { data: ref(url === '/api/user-metrics' ? response._data : { usageItems: [] }), pending: ref(false), error: ref(null) };
    });
    wrapper = await mountSuspended(BillingCreditsViewer, {
      props: { queryParams: { githubOrg: 'example' } },
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, VDataTable: true, VDataTableServer: true, Bar: true } },
    });
    const vm = wrapper.vm as unknown as Vm;
    expect(vm.topTokensChartData?.labels[0]).toBe('user-1299');
    vm.perUserSearch = 'user-1299';
    await flushPromises();
    expect(vm.searchedPerUserRows.map(row => row.user)).toEqual(['user-1299']);
    expect(fetch.mock.calls.filter(([url]) => url === '/api/user-metrics')).toHaveLength(2);
  });

  it.each(['page failure', 'page limit'])('does not show a partial roster on %s', async reason => {
    const users = [{ login: 'partial-user', totals_by_cli: { token_usage: { prompt_tokens_sum: 99, output_tokens_sum: 0 } } }];
    const fetch = vi.fn().mockRejectedValue(new Error('page failed'));
    vi.stubGlobal('$fetch', fetch);
    const refresh = vi.fn();
    useFetchMock.mockImplementation(async (url: string, options: { onResponse?: (ctx: unknown) => Promise<void> }) => {
      if (url !== '/api/user-metrics') return { data: ref({ usageItems: [] }), pending: ref(false), error: ref(null) };
      const response = { ok: true, _data: users, headers: new Headers({ 'X-User-Metrics-Total-Pages': reason === 'page failure' ? '2' : '201' }) };
      let error = null;
      try { await options.onResponse?.({ response, options: { query: {} } }); } catch (e) { error = e; }
      return { data: ref(users), pending: ref(false), error: ref(error), refresh };
    });
    wrapper = await mountSuspended(BillingCreditsViewer, {
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, VDataTable: true, VDataTableServer: true, Bar: true } },
    });
    const vm = wrapper.vm as unknown as Vm;
    expect(vm.searchedPerUserRows).toEqual([]);
    expect(vm.topTokensChartData).toBeNull();
    expect(wrapper.get('[data-testid="billing-user-metrics-error"]').text()).toContain('complete user roster');
    expect(fetch.mock.calls.filter(([url]) => url === '/api/user-metrics')).toHaveLength(reason === 'page failure' ? 1 : 0);
  });

  it('filters the whole roster case-insensitively and loads billing only for visible matches', async () => {
    const { vm, fetch } = await mountWithUsers(60);
    vm.perUserSearch = '  FAKE-USER-05 ';
    await flushPromises();
    // 050..059 live outside the first page of the unfiltered roster.
    expect(vm.searchedPerUserRows).toHaveLength(10);
    expect(vm.perUserPageRows.map(r => r.user)).toEqual(
      Array.from({ length: 10 }, (_, i) => `fake-user-05${i}`),
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![1].query.logins.split(',')).toHaveLength(10);
  });

  it('returns to page 1 when searching from a later page', async () => {
    const { vm } = await mountWithUsers(60);
    vm.onTableOptions({ page: 3, itemsPerPage: 10, sortBy: [] });
    expect(vm.tableOptions.page).toBe(3);
    vm.perUserSearch = 'fake-user-00';
    await flushPromises();
    expect(vm.tableOptions.page).toBe(1);
    expect(vm.perUserPageRows).toHaveLength(10);
  });

  it('shows no rows and makes no billing request when nothing matches, then restores on clear', async () => {
    const { vm, fetch } = await mountWithUsers(30);
    vm.perUserSearch = 'does-not-exist';
    await flushPromises();
    expect(vm.perUserPageRows).toHaveLength(0);
    expect(fetch).not.toHaveBeenCalled();
    vm.perUserSearch = '';
    await flushPromises();
    expect(vm.searchedPerUserRows).toHaveLength(30);
  });
  it('filters the entire roster by model before paging, including users outside the first page', async () => {
    const { vm, fetch } = await mountWithUsers(60);
    fetch.mockImplementation((_url, { query }) => Promise.resolve({
      usageItems: query.logins.split(',').filter((user: string) => user.endsWith('9'))
        .map((user: string) => ({ user, model: 'model-b', netQuantity: 1, discountQuantity: 0, grossAmount: 1, netAmount: 1 })),
    }));
    vm.dataSource = { source: 'db', syncedAt: null, reason: null };
    vm.selectedModel = 'model-b';
    await flushPromises();
    expect(fetch.mock.calls.every(([, options]) => options.query.model === 'model-b')).toBe(true);
    expect(vm.searchedPerUserRows.map(row => row.user)).toEqual(['fake-user-009', 'fake-user-019', 'fake-user-029', 'fake-user-039', 'fake-user-049', 'fake-user-059']);
    expect(vm.perUserPageRows).toHaveLength(6);
  });

  it('filters live rows client-side and restores the roster on clear', async () => {
    const { vm, fetch } = await mountWithUsers(30);
    fetch.mockImplementation((_url, { query }) => Promise.resolve({
      usageItems: query.logins.split(',').map((user: string) => ({ user, model: user.endsWith('9') ? 'model-b' : 'model-a', netQuantity: 1, discountQuantity: 0, grossAmount: 1, netAmount: 1 })),
    }));
    vm.selectedModel = 'model-b';
    await flushPromises();
    expect(fetch.mock.calls.length).toBeGreaterThan(0);
    expect(fetch.mock.calls.every(([, options]) => !options.query.model)).toBe(true);
    expect(vm.searchedPerUserRows.map(row => row.user)).toEqual(['fake-user-009', 'fake-user-019', 'fake-user-029']);
    vm.selectedModel = null;
    await flushPromises();
    expect(vm.searchedPerUserRows).toHaveLength(30);
  });

});
