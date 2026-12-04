<template>
  <div>
    <!-- Info panel -->
    <v-card variant="outlined" class="mx-4 mt-3 mb-4 pa-3" density="compact">
      <div class="d-flex flex-wrap align-start gap-2 text-body-2">
        <div class="mr-3" style="flex: 1; min-width: 250px;">
          <div class="font-weight-bold text-body-1 mb-1">💺 Seat Analysis</div>
          <div class="text-medium-emphasis">
            Scope-wide seat totals are anonymous. Permitted seat details below follow your access
            permissions and may contain only your own seat. "No show" seats were assigned but never activated.
          </div>
        </div>
        <v-divider vertical class="mx-2 hidden-sm-and-down" />
        <div class="d-flex flex-column gap-1 flex-shrink-0">
          <div class="text-caption text-medium-emphasis font-weight-medium mb-1">LEARN MORE</div>
          <a
            href="https://docs.github.com/en/copilot/managing-copilot/managing-copilot-for-your-enterprise/managing-copilot-licenses-for-your-enterprise" target="_blank" rel="noopener"
             class="text-decoration-none d-flex align-center gap-1 text-body-2" style="color: inherit;">
            <v-icon size="x-small" color="primary">mdi-open-in-new</v-icon>
            <span class="text-primary">Managing Copilot licenses</span>
          </a>
          <a
            href="https://docs.github.com/en/copilot/managing-copilot/managing-copilot-for-your-organization/reviewing-activity-related-to-github-copilot-in-your-organization" target="_blank" rel="noopener"
             class="text-decoration-none d-flex align-center gap-1 text-body-2" style="color: inherit;">
            <v-icon size="x-small" color="primary">mdi-open-in-new</v-icon>
            <span class="text-primary">Reviewing Copilot activity</span>
          </a>
        </div>
      </div>
    </v-card>
    <v-alert v-if="!summary || summary.never_used === null" type="info" variant="tonal" class="mx-4 my-2">
      Scope-wide seat activity summary unavailable. A partial page cannot determine never-used or inactive counts.
    </v-alert>

    <!-- Summary tiles -->
    <div class="tiles-container">
      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <div class="tiles-text">
            <div class="spacing-10"/>
            <v-tooltip location="bottom start" open-on-hover open-delay="200" close-delay="200">
              <template #activator="{ props }">
                <div v-bind="props" class="text-h6 mb-1">Total Assigned</div>
              </template>
              <v-card class="pa-3 metric-tooltip">
                <span class="tooltip-text">This metric represents the total number of Copilot seats assigned {{ isTeamView ? `to team "${currentTeam}"` : 'within the current organization/enterprise' }}.</span>
              </v-card>
            </v-tooltip>
            <div class="text-caption text-medium-emphasis">{{ isTeamView ? `Seats in team "${currentTeam}"` : 'Currently assigned seats' }}</div>
            <p class="kpi-value text-primary mt-1">{{ summary?.assigned ?? 'Unavailable' }}</p>
          </div>
        </v-card-item>
      </v-card>

      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <div class="tiles-text">
            <div class="spacing-10"/>
            <v-tooltip location="bottom start" open-on-hover open-delay="200" close-delay="200">
              <template #activator="{ props }">
                <div v-bind="props" class="text-h6 mb-1">Never Used</div>
              </template>
              <v-card class="pa-3 metric-tooltip">
                <span class="tooltip-text">Seats that were assigned but never used {{ isTeamView ? `within team "${currentTeam}"` : 'within the current organization/enterprise' }}.</span>
              </v-card>
            </v-tooltip>
            <div class="text-caption text-medium-emphasis">Scope-wide no show seats</div>
            <p class="kpi-value text-warning mt-1">{{ noshowSeats }}</p>
          </div>
        </v-card-item>
      </v-card>

      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <div class="tiles-text">
            <div class="spacing-10"/>
            <v-tooltip location="bottom start" open-on-hover open-delay="200" close-delay="200">
              <template #activator="{ props }">
                <div v-bind="props" class="text-h6 mb-1">Inactive 7 Days</div>
              </template>
              <v-card class="pa-3 metric-tooltip">
                <span class="tooltip-text">Seats with no Copilot activity in the past 7 days.</span>
              </v-card>
            </v-tooltip>
            <div class="text-caption text-medium-emphasis">Scope-wide, no use in last 7 days</div>
            <p class="kpi-value text-error mt-1">{{ unusedSeatsInSevenDays }}</p>
          </div>
        </v-card-item>
      </v-card>

      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <div class="tiles-text">
            <div class="spacing-10"/>
            <v-tooltip location="bottom start" open-on-hover open-delay="200" close-delay="200">
              <template #activator="{ props }">
                <div v-bind="props" class="text-h6 mb-1">Inactive 30 Days</div>
              </template>
              <v-card class="pa-3 metric-tooltip">
                <span class="tooltip-text">Previously used seats with no Copilot activity in the last 30 days. Never-used seats are counted separately.</span>
              </v-card>
            </v-tooltip>
            <div class="text-caption text-medium-emphasis">Scope-wide, no use in last 30 days</div>
            <p class="kpi-value text-error mt-1">{{ unusedSeatsInThirtyDays }}</p>
          </div>
        </v-card-item>
      </v-card>
    </div>

    <!-- Seats history chart (historical / DB mode only) -->
    <v-container :fluid="chartColumns === 'full'" :class="['elevation-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
      <div class="d-flex justify-end mb-2">
        <v-btn-toggle v-model="chartColumns" density="compact" variant="outlined" mandatory>
          <v-btn value="1" size="small" title="Single column" aria-label="Single column layout" :aria-pressed="chartColumns === '1'"><v-icon size="18">mdi-view-agenda</v-icon></v-btn>
          <v-btn value="2" size="small" title="Two columns" aria-label="Two column layout" :aria-pressed="chartColumns === '2'"><v-icon size="18">mdi-view-grid</v-icon></v-btn>
          <v-btn value="full" size="small" title="Full width" aria-label="Full width layout" :aria-pressed="chartColumns === 'full'"><v-icon size="18">mdi-fullscreen</v-icon></v-btn>
        </v-btn-toggle>
      </div>
      <v-row v-if="seatsHistory.length > 0" class="mb-4">
        <v-col cols="12">
          <v-card variant="elevated" elevation="2">
            <v-card-title class="text-subtitle-1 font-weight-medium pt-3 px-4">Seat Count History</v-card-title>
            <v-card-subtitle class="px-4 pb-2">Daily snapshots collected by the sync job</v-card-subtitle>
            <v-card-text>
              <LineChart :data="historyChartData" :options="historyChartOptions" />
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>

      <!-- Seats table with server-side pagination -->
      <v-row class="mb-4">
        <v-col cols="12">
          <v-card variant="elevated" elevation="2">
            <v-card-title class="text-subtitle-1 font-weight-medium pt-3 px-4">Permitted seat details</v-card-title>
            <v-card-subtitle v-if="totalPages > 1" class="px-4 pb-2">
              Showing page {{ currentPage }} of {{ totalPages }} ({{ totalSeatsCount }} permitted seats, {{ seats.length }} on this page)
            </v-card-subtitle>
            <v-card-text class="pa-0">
              <v-data-table :headers="headers" :items="sortedSeats" :items-per-page="-1" hide-default-footer class="elevation-0">
                <template #top="{ items }">
                  <div class="px-4 py-2">
                    <v-btn
                      size="small"
                      variant="outlined"
                      prepend-icon="mdi-download"
                      :disabled="items.length === 0"
                      @click="exportCurrentPage(items)"
                    >
                      Export current page (CSV)
                    </v-btn>
                    <p class="text-caption text-medium-emphasis mt-2">
                      {{ items.length ? 'Only the permitted rows and columns displayed on this page are exported.' : 'No permitted seats on this page to export.' }}
                    </p>
                  </div>
                </template>
                <template #item="{ item, index }">
                  <tr>
                    <td>{{ (currentPage - 1) * perPage + index + 1 }}</td>
                    <td>{{ item.login }}</td>
                    <td>{{ item.id }}</td>
                    <td>{{ item.team }}</td>
                    <td>{{ item.created_at }} {{ item.plan_type }}</td>
                    <td>{{ item.last_activity_at }}</td>
                    <td>{{ item.last_activity_editor }}</td>
                  </tr>
                </template>
              </v-data-table>

              <!-- Paginator -->
              <div v-if="totalPages > 1" class="d-flex justify-center mt-4 pb-4">
                <v-pagination
                  :model-value="currentPage"
                  :length="totalPages"
                  :total-visible="7"
                  @update:model-value="$emit('page-change', $event)"
                />
              </div>
            </v-card-text>
          </v-card>
        </v-col>
      </v-row>
    </v-container>
  </div>
</template>

<script lang="ts">
import { defineComponent, computed, type PropType } from 'vue';
import type { SeatsSummary } from '#shared/utils/anonymous-kpis';
import type { Seat } from '@/model/Seat';
import type { SeatHistoryEntry } from '../../server/storage/seats-storage';
import { convertSeatPageToCSV, downloadCSV } from '@/utils/csvExport';
import { Line as LineChart } from 'vue-chartjs';
import {
  Chart as ChartJS,
  ArcElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js';

ChartJS.register(
  ArcElement,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend
);

export default defineComponent({
  name: 'SeatsAnalysisViewer',
  components: { LineChart },
  props: {
    summary: {
      type: Object as PropType<SeatsSummary | null>,
      default: null
    },
    seats: {
      type: Array as PropType<Seat[]>,
      default: () => []
    },
    /** Total seats count from the API (may be larger than seats.length on paginated responses) */
    totalSeatsCount: {
      type: Number,
      default: 0
    },
    currentPage: {
      type: Number,
      default: 1
    },
    totalPages: {
      type: Number,
      default: 1
    },
    perPage: {
      type: Number,
      default: 300
    },
    /** Time-series seat history (DB / historical mode only). Empty array hides the chart. */
    seatsHistory: {
      type: Array as PropType<SeatHistoryEntry[]>,
      default: () => []
    }
  },
  emits: ['page-change'],
  setup(props) {
    const exportCurrentPage = (items: readonly Seat[]) => {
      const csv = convertSeatPageToCSV(items, (props.currentPage - 1) * props.perPage + 1);
      if (csv) downloadCSV(csv, `seats-page-${props.currentPage}.csv`);
    };

    const noshowSeats = computed(() => props.summary?.never_used ?? 'Unavailable');
    const unusedSeatsInSevenDays = computed(() => props.summary?.inactive_7 ?? 'Unavailable');
    const unusedSeatsInThirtyDays = computed(() => props.summary?.inactive_30 ?? 'Unavailable');

    // Sort seats: null activity first, then ascending by date
    const sortedSeats = computed(() =>
      [...props.seats].sort((a, b) => {
        if (!a.last_activity_at) return -1;
        if (!b.last_activity_at) return  1;
        return new Date(a.last_activity_at) > new Date(b.last_activity_at) ? 1 : -1;
      })
    );

    const config      = useRuntimeConfig();
    const isTeamView  = computed(() => !!config.public.githubTeam);
    const currentTeam = computed(() => config.public.githubTeam || '');

    // Seats history chart datasets
    const historyChartData = computed(() => ({
      labels: props.seatsHistory.map(e => e.snapshot_date),
      datasets: [
        {
          label: 'Total Seats',
          data: props.seatsHistory.map(e => e.total_seats),
          borderColor: 'rgba(63, 81, 181, 1)',
          backgroundColor: 'rgba(63, 81, 181, 0.15)',
          fill: true,
          tension: 0.3,
        },
        {
          label: 'Never Active',
          data: props.seatsHistory.map(e => e.never_active),
          borderColor: 'rgba(244, 67, 54, 0.9)',
          backgroundColor: 'rgba(244, 67, 54, 0.1)',
          fill: false,
          tension: 0.3,
        },
        {
          label: 'Inactive 7d',
          data: props.seatsHistory.map(e => e.inactive_7d),
          borderColor: 'rgba(255, 152, 0, 0.9)',
          backgroundColor: 'rgba(255, 152, 0, 0.1)',
          fill: false,
          tension: 0.3,
        },
      ],
    }));

    const historyChartOptions = {
      responsive: true,
      maintainAspectRatio: true,
      layout: { padding: { left: 80, right: 80, top: 20, bottom: 40 } },
      scales: { y: { beginAtZero: true } },
    };

    return {
      exportCurrentPage,
      noshowSeats,
      unusedSeatsInSevenDays,
      unusedSeatsInThirtyDays,
      sortedSeats,
      isTeamView,
      currentTeam,
      historyChartData,
      historyChartOptions,
    };
  },
  data() {
    return {
      headers: [
        { title: 'S.No',                 key: 'serialNumber' },
        { title: 'Login',                key: 'login' },
        { title: 'GitHub ID',            key: 'id' },
        { title: 'Assigning team',       key: 'team' },
        { title: 'Assigned time',        key: 'created_at' },
        { title: 'Last Activity At',     key: 'last_activity_at' },
        { title: 'Last Activity Editor', key: 'last_activity_editor' },
      ],
      chartColumns: '2',
    };
  },
});
</script>
