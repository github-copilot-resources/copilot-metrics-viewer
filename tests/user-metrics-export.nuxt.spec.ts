import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import UserMetricsViewer from '@/components/UserMetricsViewer.vue';
import { downloadCSV } from '@/utils/csvExport';
import type { UserTotals } from '../server/services/github-copilot-usage-api';

vi.mock('@/utils/csvExport', async importOriginal => ({
  ...await importOriginal<typeof import('@/utils/csvExport')>(), downloadCSV: vi.fn(),
}));
const user = (login: string, days = 7): UserTotals => ({
  login, user_id: 1, total_active_days: days,
  user_initiated_interaction_count: 10, code_generation_activity_count: 4,
  code_acceptance_activity_count: 2, loc_added_sum: 3,
  loc_deleted_sum: 0, loc_suggested_to_add_sum: 6, loc_suggested_to_delete_sum: 0,
  totals_by_ide: [], totals_by_feature: [], totals_by_language_feature: [], totals_by_model_feature: [],
});

describe('user metrics CSV scope', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
  it.each([false, true])('exports only the server-supplied rows (admin=%s), without expanding the roster', async admin => {
    const fetch = vi.fn().mockResolvedValue({ isUsageAdmin: admin });
    vi.stubGlobal('$fetch', fetch);
    const wrapper = await mountSuspended(UserMetricsViewer, {
      props: { userMetrics: [user('permitted-viewer')] },
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, Line: true, Bar: true, Doughnut: true } },
    });
    try {
      await wrapper.get('[data-testid="user-metrics-export"]').trigger('click');
      await flushPromises();
      const csv = vi.mocked(downloadCSV).mock.calls[0]![0];
      expect(csv).toContain('permitted-viewer,7,10,4,2,50.0,3');
      expect(csv.split('\r\n')).toHaveLength(2);
      expect(csv.split('\r\n')[0]).toContain('Top IDE,Top Language,Chat,Agent,Agent LOC,AI Credits,Phase');
      expect(csv).not.toContain('Trend');
      expect(fetch.mock.calls.map(call => call[0])).toEqual(['/api/auth/usage-admin']);
    } finally { wrapper.unmount(); }
  });
  it('exports the supplied roster across local pages, respecting activity, search and sort', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ isUsageAdmin: true }));
    const wrapper = await mountSuspended(UserMetricsViewer, {
      props: { userMetrics: Array.from({ length: 60 }, (_, i) => user(`viewer-${String(i).padStart(2, '0')}`, i)) },
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, Line: true, Bar: true, Doughnut: true } },
    });
    try {
      const vm = wrapper.vm as unknown as { search: string; activityFilter: string };
      vm.activityFilter = 'active';
      vm.search = 'viewer-';
      await flushPromises();
      await wrapper.find('thead th').trigger('click');
      await wrapper.find('thead th').trigger('click');
      await wrapper.get('[data-testid="user-metrics-export"]').trigger('click');
      const csv = vi.mocked(downloadCSV).mock.calls[0]![0];
      expect(csv.split('\r\n')).toHaveLength(54);
      expect(csv).not.toContain('viewer-06');
      expect(csv.split('\r\n')[1]).toContain('viewer-59');
      expect(csv.split('\r\n').at(-1)).toContain('viewer-07');
    } finally { wrapper.unmount(); }
  });
  it('sorts by derived columns (Chat, Agent LOC, Phase) that have no matching row field', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({ isUsageAdmin: true }));
    const feat = (feature: string, n: number) => ({ feature, user_initiated_interaction_count: n, code_generation_activity_count: 0, code_acceptance_activity_count: 0, loc_added_sum: 0, loc_deleted_sum: 0, loc_suggested_to_add_sum: 0, loc_suggested_to_delete_sum: 0 });
    const withChat = (login: string, n: number, phase: number) => ({
      ...user(login), totals_by_feature: [feat('chat_panel_ask_mode', n)], ai_adoption_phase: { phase: `p${phase}`, phase_number: phase, version: 'v1' },
    }) as unknown as UserTotals;
    const wrapper = await mountSuspended(UserMetricsViewer, {
      props: { userMetrics: [withChat('low', 1, 3), withChat('high', 99, 1), withChat('mid', 50, 2)] },
      global: { stubs: { VMain: { template: '<main><slot /></main>' }, Line: true, Bar: true, Doughnut: true } },
    });
    try {
      const order = () => wrapper.findAll('tbody tr').map(r => r.find('td').text().split(' ')[0]);
      const th = (title: string) => wrapper.findAll('thead th').find(h => h.text().startsWith(title))!;
      await th('Chat').trigger('click');
      expect(order()).toEqual(['low', 'mid', 'high']);
      await th('Phase').trigger('click');
      expect(order()).toEqual(['high', 'mid', 'low']);
    } finally { wrapper.unmount(); }
  });
});
