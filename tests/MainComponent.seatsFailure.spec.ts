import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, test, vi } from 'vitest'
import { ref } from 'vue'
import MainComponent from '../app/components/MainComponent.vue'

describe('MainComponent seat failures', () => {
  test('keeps metrics errors separate and makes the seats failure terminal and retryable', async () => {
    const error = ref<{ statusCode: number } | null>({ statusCode: 500 })
    const data = ref<{ page: number } | null>(null)
    const execute = vi.fn(async () => {})
    const state = {
      seatsReady: false,
      seatsLoadError: undefined as string | undefined,
      seatsCurrentPage: 1,
      apiError: 'Existing metrics error' as string | undefined,
      seatsFetch: { execute, error, data },
    }
    const fetchSeats = () => MainComponent.methods!.fetchSeats.call(state as never)

    await fetchSeats()
    expect(state.apiError).toBe('Existing metrics error')
    expect(state.seatsReady).toBe(true)
    expect(state.seatsLoadError).toContain('Unable to load seat')

    error.value = null
    data.value = { page: 2 }
    await fetchSeats()
    expect(state.apiError).toBe('Existing metrics error')
    expect(state.seatsLoadError).toBeUndefined()
    expect(state.seatsReady).toBe(true)
    expect(state.seatsCurrentPage).toBe(2)
  })

  test('pagination failures stop loading and stay isolated even when execution throws', async () => {
    const state = {
      seatsReady: true,
      seatsLoadError: undefined as string | undefined,
      seatsCurrentPage: 1,
      apiError: undefined as string | undefined,
      seatsFetch: { execute: vi.fn().mockRejectedValue(new Error('private details')), data: ref(null), error: ref(null) },
      fetchSeats: async () => {},
    }
    state.fetchSeats = () => MainComponent.methods!.fetchSeats.call(state as never)
    await MainComponent.methods!.handleSeatsPageChange.call(state as never, 3)
    expect(state.seatsCurrentPage).toBe(3)
    expect(state.seatsReady).toBe(true)
    expect(state.seatsLoadError).toContain('Unable to load seat')
    expect(state.seatsLoadError).not.toContain('private details')
    expect(state.apiError).toBeUndefined()
  })

  test('initial load isolates a seats error while continuing user metrics', async () => {
    const error = ref({ statusCode: 500, message: 'seat request failed' })
    const state = {
      billingEnabled: true,
      isUsageAdmin: false,
      tabItems: [] as string[],
      route: { params: {}, query: {} },
      $watch: vi.fn(),
      signInRequired: false,
      fetchMetrics: vi.fn(async () => {}),
      fetchSeats: vi.fn(async () => {}),
      seatsFetch: { data: ref(null), error, execute: vi.fn(async () => {}) },
      fetchUserMetrics: vi.fn(async () => {}),
      fetchHistory: vi.fn(async () => {}),
      processError: vi.fn(),
    }
    await MainComponent.mounted!.call(state as never)
    expect(state.fetchSeats).toHaveBeenCalledOnce()
    expect(state.processError).not.toHaveBeenCalled()
    expect(state.fetchUserMetrics).toHaveBeenCalledOnce()
  })

  test('shows a seat-specific error without hiding metric and billing content', async () => {
    const component = {
      ...MainComponent,
      setup: () => ({
        route: { params: {}, query: {} }, itemName: 'organization', signInRequired: false,
        teamName: '', reportsToName: '', orgLabel: 'test-org', dataRange: null,
        adminQueryParams: {}, myUsageQueryParams: {}, seatsQueryParams: {}, sessionEmail: '',
        userMetrics: [], userSummary: null, seats: [],
      }),
      created: () => {},
      mounted: () => {},
      data() {
        return {
          ...MainComponent.data!.call({} as never, {} as never),
          tab: 'seat analysis',
          tabItems: ['organization', 'seat analysis', 'billing', 'user metrics'],
          metrics: [],
          metricsReady: false,
          seatsReady: true,
          seatsLoadError: 'Unable to load seat data. Please try again.',
        }
      },
    }
    const wrapper = await mountSuspended(component, {
      shallow: true,
      global: { stubs: {
        VWindow: { template: '<div class="window"><slot /></div>' },
        VWindowItem: { template: '<div class="window-item"><slot /></div>' },
        VCard: { template: '<div><slot /></div>' },
        VAlert: { template: '<div class="alert"><slot /></div>' },
      } },
    })
    try {
      expect(wrapper.find('.window').isVisible()).toBe(true)
      expect(wrapper.text()).toContain('Unable to load seat data')
      expect(wrapper.find('seats-analysis-viewer-stub').exists()).toBe(false)
      await wrapper.setData({ tab: 'organization', metrics: [{}], metricsReady: true })
      expect(wrapper.find('.window').isVisible()).toBe(true)
      expect(wrapper.find('metrics-viewer-stub').exists()).toBe(true)
      await wrapper.setData({ tab: 'billing' })
      expect(wrapper.find('.window').isVisible()).toBe(true)
      expect(wrapper.find('billing-credits-viewer-stub').exists()).toBe(true)
      await wrapper.setData({ apiError: '500 Internal Server Error' })
      expect(wrapper.find('.window').element.parentElement?.style.display).toBe('none')
      expect(wrapper.text()).toContain('500 Internal Server Error')
    } finally {
      wrapper.unmount()
    }
  })
})
