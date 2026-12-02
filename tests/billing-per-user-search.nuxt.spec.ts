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
