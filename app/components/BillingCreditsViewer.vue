<template>
  <div>
    <v-card variant="outlined" class="mx-4 mt-3 mb-2 pa-3" density="compact">
      <div class="d-flex flex-wrap align-start gap-2 text-body-2">
        <div class="mr-3" style="flex: 1; min-width: 250px;">
          <div class="font-weight-bold text-body-1 mb-1">💳 AI Credit Billing</div>
          <div class="text-medium-emphasis">
            Aggregate breakdown of premium-request spend by model and SKU,
            sourced from the GitHub Billing API. Admin-only — restricted to
            the <code>NUXT_USAGE_ADMINS</code> allowlist.
          </div>
          <div class="text-caption text-medium-emphasis mt-1">
            Per-user attribution uses imported billing usernames or user-filtered live billing requests,
            with deployment-configured aliases when needed.
          </div>
        </div>
        <div style="min-width: 260px;">
          <v-checkbox
            v-model="monthView"
            label="Month view"
            density="compact"
            hide-details
            color="indigo"
            class="mb-1"
            data-testid="billing-month-view-toggle"
          >
            <template #append>
              <v-tooltip location="top" max-width="320">
                <template #activator="{ props: tipProps }">
                  <v-icon v-bind="tipProps" size="16" color="grey">mdi-information-outline</v-icon>
                </template>
                <span>
                  When enabled, use the month picker below and query the live
                  GitHub Billing API (which only supports a single day or a
                  whole calendar month). When disabled, the dashboard-wide
                  date-range picker at the top drives this tab — but that
                  requires the Billing CSV to have been ingested for the
                  selected range via the Admin Panel.
                </span>
              </v-tooltip>
            </template>
          </v-checkbox>
          <template v-if="monthView">
            <v-text-field
              v-model="selectedMonth"
              label="Billing month"
              type="month"
              density="compact"
              hide-details
              variant="outlined"
              prepend-inner-icon="mdi-calendar-month"
              data-testid="billing-month-picker"
            />
            <div class="d-flex justify-space-between mt-1">
              <v-btn
                size="x-small"
                variant="text"
                prepend-icon="mdi-chevron-left"
                aria-label="Previous month"
                @click="shiftMonth(-1)"
              >Prev</v-btn>
              <v-btn
                size="x-small"
                variant="text"
                @click="selectedMonth = currentMonthIso"
              >This month</v-btn>
              <v-btn
                size="x-small"
                variant="text"
                append-icon="mdi-chevron-right"
                :disabled="selectedMonth >= currentMonthIso"
                @click="shiftMonth(1)"
              >Next</v-btn>
            </div>
          </template>
          <div v-else class="text-caption text-medium-emphasis" data-testid="billing-range-caption">
            Using dashboard date range: <strong>{{ dateRangeDescription || 'default' }}</strong>
          </div>
        </div>
      </div>
      <v-autocomplete v-model="selectedModel" :items="modelOptions" label="Billing model filter" clearable density="compact" variant="outlined" hide-details class="mt-3" data-testid="billing-model-filter" />
      <div class="text-caption text-medium-emphasis mt-1">
        Filters billing totals, top spenders, per-user billing, and raw line items. CLI tokens and quota remain all-model.
      </div>
    </v-card>

    <v-main class="p-2">
      <v-container class="elevation-2">
        <v-progress-linear v-if="pending" indeterminate color="indigo" />

        <v-alert v-else-if="error" type="error" density="compact" class="ma-3">
          {{ error.statusMessage || error.message || 'Failed to load billing data' }}
          <div v-if="errorReason === 'usage-admin'" class="mt-1 text-caption">
            Your account is not in <code>NUXT_USAGE_ADMINS</code> — ask the deployment owner to
            add your GitHub login or email.
          </div>
          <div v-else-if="errorReason === 'github-pat-scope'" class="mt-1 text-caption">
            The server-side token does not have permission to call the GitHub Billing API.
            The Billing API only accepts <strong>classic PATs</strong> — set
            <code>NUXT_GITHUB_BILLING_TOKEN</code> to a classic PAT with
            <code>manage_billing:copilot</code> (for organization scope) or
            <code>manage_billing:enterprise</code> (for enterprise scope).
            Fine-grained PATs and GitHub Apps are not supported by these endpoints.
          </div>
          <div v-else-if="errorReason === 'range-requires-db'" class="mt-2 text-caption">
            The dashboard-wide date range doesn't align with a single calendar month, so this
            tab must serve it from the local database. No CSV ingest job covers the requested
            range yet. Either:
            <ul class="ml-4 mt-1">
              <li>Enable <strong>Month view</strong> above to query the live GitHub Billing API for a specific month, or</li>
              <li>Run the <strong>Billing CSV ingest</strong> in the Admin Panel to import data for {{ dateRangeDescription || 'this range' }}.</li>
            </ul>
          </div>
        </v-alert>

        <v-alert v-else-if="!items.length" type="info" density="compact" class="ma-3">
          <div>
            No billing data returned for {{ data?.organization || data?.enterprise }}
            <span v-if="!monthView && dateRangeDescription">
              for <strong>{{ dateRangeDescription }}</strong>
            </span>
            <span v-else-if="periodLabel">in <strong>{{ periodLabel }}</strong></span>
            <span v-else>in this period</span>.
          </div>
          <div v-if="!monthView" class="mt-2 text-caption">
            Enable <strong>Month view</strong> above to query the live GitHub Billing API for
            a specific calendar month, or run the <strong>Billing CSV ingest</strong> in the
            Admin Panel to import billing data for the selected range.
          </div>
          <div v-else-if="!isCurrentMonth" class="mt-2 text-caption">
            GitHub's live billing API typically only returns data for the
            <strong>current calendar month</strong>. Historical months populate
            here once the <em>Billing CSV ingest</em> in the Admin Panel has
            run for that range; a <strong>From DB</strong> badge will appear in
            the period banner when the dashboard is serving stored data.
          </div>
        </v-alert>

        <template v-else>
          <v-alert
            v-if="monthView ? periodLabel : dateRangeDescription"
            type="info"
            variant="tonal"
            density="compact"
            class="mx-3 mt-3 mb-0"
            icon="mdi-calendar-range"
          >
            <div class="d-flex flex-wrap align-center gap-2">
              <span v-if="monthView">
                Showing billing usage for <strong>{{ periodLabel }}</strong>.
                Use the <em>Billing month</em> picker above to view a different
                month. GitHub retains roughly 90 days of detail.
              </span>
              <span v-else>
                Showing billing usage for <strong>{{ dateRangeDescription }}</strong>
                (dashboard date range). This range is served from the local
                database (Billing CSV ingest) — uncheck <em>Month view</em>
                only when the desired range has been ingested via the Admin Panel.
              </span>
              <v-chip
                v-if="dataSourceBadge"
                :color="dataSourceBadge.color"
                :prepend-icon="dataSourceBadge.icon"
                size="small"
                variant="elevated"
                :title="dataSourceBadge.tooltip"
              >
                {{ dataSourceBadge.label }}
              </v-chip>
            </div>
          </v-alert>

          <div class="d-flex flex-wrap gap-3 pa-3">
            <v-card variant="tonal" color="cyan-darken-2" min-width="180">
              <v-card-text>
                <div class="text-caption d-flex align-center">
                  Total credits
                  <v-tooltip location="top" max-width="320">
                    <template #activator="{ props: tipProps }">
                      <v-btn
                        v-bind="tipProps"
                        aria-label="About total credits"
                        icon
                        size="x-small"
                        variant="text"
                        class="ml-1"
                        color="cyan-darken-2"
                      >
                        <v-icon size="14">mdi-information-outline</v-icon>
                      </v-btn>
                    </template>
                    <span>
                      From {{ billingSourceLabel }} for {{ rangeLabel }}.
                      Credits use the same definition as the per-user table:
                      net billed quantity plus discounted quantity.
                    </span>
                  </v-tooltip>
                </div>
                <div class="text-h5 font-weight-bold">
                  {{ totalCredits.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}
                </div>
                <div class="text-caption text-medium-emphasis mt-1">
                  {{ billingSourceLabel }} · {{ rangeLabel }}
                </div>
              </v-card-text>
            </v-card>
            <v-card v-if="monthlyQuota" variant="tonal" color="cyan-darken-2" min-width="180">
              <v-card-text>
                <div class="text-caption">Monthly quota</div>
                <div class="text-h5 font-weight-bold">{{ monthlyQuota.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}</div>
                <div class="text-caption text-medium-emphasis mt-1">Enterprise AI credits · monthly · all models</div>
              </v-card-text>
            </v-card>
            <v-card v-if="monthlyQuota && quotaUsedPercent != null" variant="tonal" color="cyan-darken-2" min-width="180">
              <v-card-text>
                <div class="text-caption">Used % of quota</div>
                <div class="text-h5 font-weight-bold">{{ quotaUsedPercent.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}%</div>
                <div class="text-caption text-medium-emphasis mt-1">Gross AI credits · {{ rangeLabel }} · all models</div>
              </v-card-text>
            </v-card>
            <v-card variant="tonal" color="green" min-width="180">
              <v-card-text>
                <div class="text-caption d-flex align-center">
                  Gross cost (USD)
                  <v-tooltip location="top" max-width="320">
                    <template #activator="{ props: tipProps }">
                      <v-btn
                        v-bind="tipProps"
                        aria-label="About gross cost (usd)"
                        icon
                        size="x-small"
                        variant="text"
                        class="ml-1"
                        color="green"
                      >
                        <v-icon size="14">mdi-information-outline</v-icon>
                      </v-btn>
                    </template>
                    <span>
                      From {{ billingSourceLabel }} for {{ rangeLabel }}.
                      Gross cost is the list-price USD amount before discounts
                      or credits are applied.
                    </span>
                  </v-tooltip>
                </div>
                <div class="text-h5 font-weight-bold">${{ totalGrossAmount.toFixed(2) }}</div>
                <div class="text-caption text-medium-emphasis mt-1">
                  {{ billingSourceLabel }} · {{ rangeLabel }}
                </div>
              </v-card-text>
            </v-card>
            <v-card variant="tonal" color="indigo" min-width="180">
              <v-card-text>
                <div class="text-caption d-flex align-center">
                  Net cost (USD)
                  <v-tooltip location="top" max-width="320">
                    <template #activator="{ props: tipProps }">
                      <v-btn
                        v-bind="tipProps"
                        aria-label="About net cost (usd)"
                        icon
                        size="x-small"
                        variant="text"
                        class="ml-1"
                        color="indigo"
                      >
                        <v-icon size="14">mdi-information-outline</v-icon>
                      </v-btn>
                    </template>
                    <span>
                      From {{ billingSourceLabel }} for {{ rangeLabel }}.
                      Net cost is the USD amount after discounts are applied —
                      the amount billed for the selected window.
                    </span>
                  </v-tooltip>
                </div>
                <div class="text-h5 font-weight-bold">${{ totalNetAmount.toFixed(2) }}</div>
                <div class="text-caption text-medium-emphasis mt-1">
                  {{ billingSourceLabel }} · {{ rangeLabel }}
                </div>
              </v-card-text>
            </v-card>
          </div>

          <v-alert
            type="info"
            variant="tonal"
            class="ma-3"
            data-testid="billing-identity-note"
          >
            Billing identities are not reconciled against a complete Metrics API roster.
            Only requested logins and explicitly configured billing aliases are checked.
            An absent billing row is not evidence of an identity mismatch; other pages are not checked.
            GitHub may supply opaque EMU handles. Deployment administrators can configure
            <code>NUXT_BILLING_USER_ALIASES</code> (billing username → metrics login).
          </v-alert>
          <v-alert
            v-if="failedLogins.size > 0"
            type="warning"
            variant="tonal"
            class="ma-3"
            data-testid="billing-per-user-error"
          >
            Per-user billing is unavailable for some requested users, not zero.
            Check the billing service and administrator alias configuration.
            <v-btn size="small" variant="text" @click="retryBilling">Retry per-user billing</v-btn>
          </v-alert>
          <!-- Per-user breakdown — sourced from /api/user-metrics for the
               full user list, billing $ lazy-loaded per visible v-data-table
               page from /api/billing-credits-by-user. -->
          <v-alert
            v-if="perUserRows.length > 0 && checkedUsersHaveNoSpend"
            type="info"
            variant="tonal"
            density="comfortable"
            class="mx-3 mt-3 mb-2"
            icon="mdi-account-off-outline"
            data-testid="billing-checked-users-empty"
          >
            <div class="font-weight-medium mb-1">No billing spend returned for successfully checked users</div>
            <div class="text-body-2">
              Successfully checked users show zero for this billing period.
              Other users remain unknown until their page is requested.
              This does not establish enterprise-wide attribution or an identity mismatch.
              Use the table pagination to check other users; Metrics API token data remains independent.
            </div>
          </v-alert>

        </template>
          <v-row v-if="!pending && !error" dense class="px-3 mt-2">
            <v-col cols="12" md="6">
              <v-card variant="outlined">
                <v-card-title class="text-subtitle-1">
                  Top spenders by {{ topSpendersMetric === 'grossAmount' ? 'gross' : 'net' }} cost
                  <span class="text-caption text-medium-emphasis ml-2">
                    (top {{ topSpendersCount }} globally)
                  </span>
                </v-card-title>
                <v-card-subtitle class="text-caption text-medium-emphasis pb-2">
                  Source: Billing CSV database · {{ rangeLabel }}
                </v-card-subtitle>
                <v-card-text>
                  <v-progress-linear v-if="topSpendersPending" indeterminate color="indigo" class="mb-2" />
                  <v-alert v-else-if="topSpendersUnavailable" type="info" variant="tonal" density="compact" data-testid="top-spenders-unavailable">
                    <div>{{ topSpendersMessage }}</div>
                    <div class="mt-2">For an enterprise-owned organization, configure PostgreSQL and an enterprise billing token, then run <strong>Billing CSV ingest</strong> for this period in the Admin Panel. Standalone organizations cannot use enterprise CSV exports.</div>
                    <v-btn size="small" variant="text" class="mt-1" @click="$emit('open-admin')">Open Admin Panel</v-btn>
                    <a href="https://github.com/github-copilot-resources/copilot-metrics-viewer#billing-csv-ingest-local-cache-multi-month-windows" target="_blank" rel="noopener noreferrer">Billing CSV import documentation</a>
                  </v-alert>
                  <v-alert v-else-if="topSpendersError" type="error" variant="tonal" density="compact" data-testid="top-spenders-error">
                    {{ topSpendersMessage }}
                  </v-alert>
                  <div v-else-if="topSpendersChartData" style="height: 280px">
                    <Bar :data="topSpendersChartData" :options="topSpendersChartOptions" />
                  </div>
                  <v-alert v-else type="info" variant="tonal" density="compact">
                    {{ topSpendersData ? 'No positive spend for this period.' : 'Top spenders data is unavailable.' }}
                  </v-alert>
                </v-card-text>
              </v-card>
            </v-col>
            <v-col v-if="perUserRows.length > 0 || topTokensChartData" cols="12" md="6">
              <v-card variant="outlined">
                <v-card-title class="text-subtitle-1">
                  Top token users (CLI)
                  <span class="text-caption text-medium-emphasis ml-2">
                    (prompt + output)
                  </span>
                </v-card-title>
                <v-card-subtitle class="text-caption text-medium-emphasis pb-2">
                  Source: Copilot Metrics API (<code>totals_by_cli.token_usage</code>) ·
                  <span class="text-error opacity-100 font-weight-bold" data-testid="billing-token-window">{{ (dateRangeDescription || 'last 28 days').trim() }}</span>
                  · all models
                </v-card-subtitle>
                <v-card-text>
                  <div v-if="topTokensChartData" style="height: 280px">
                    <Bar :data="topTokensChartData" :options="topTokensChartOptions" />
                  </div>
                  <v-alert
                    v-else
                    type="info"
                    variant="tonal"
                    density="compact"
                    data-testid="billing-top-token-users-empty-state"
                  >
                    No CLI token usage was reported for any user in this period.
                  </v-alert>
                </v-card-text>
              </v-card>
            </v-col>
          </v-row>
          <v-card v-if="perUserRows.length > 0 || storedAvailable || storedPending" variant="outlined" class="ma-3">

            <v-card-title class="text-subtitle-1">
              Per-user breakdown
              <span class="text-caption text-medium-emphasis ml-2">
                ({{ storedAvailable || selectedModel ? perUserPageRows.length : loadedLoginsCount }} of {{ perUserTotal }} {{ selectedModel && !storedAvailable ? 'shown' : 'loaded' }})
                <v-progress-circular
                  v-if="perUserLoading || storedPending" indeterminate size="14" width="2" class="ml-2"
                />
              </span>
            </v-card-title>
            <v-card-subtitle class="text-caption text-medium-emphasis pb-2 text-wrap">
              <span class="text-error opacity-100 font-weight-bold" data-testid="billing-usage-window">
                Usage: {{ (dateRangeDescription || (storedAvailable ? 'latest 28 stored days' : 'last 28 days')).trim() }}.
                Tokens include all models and use this window, not the billing month.
              </span>
              Billing: {{ storedAvailable ? storedPeriodLabel || rangeLabel : monthView ? selectedMonth : rangeLabel }}.
              <template v-if="storedAvailable">
                Last imported: {{ storedImportLabel }}. Imported data may be incomplete or out of date.
              </template>
            </v-card-subtitle>
            <div class="text-caption px-4 pb-2" data-testid="billing-page-sort-note">
              <template v-if="storedAvailable">
                Billing columns sort totals across this stored user list before choosing a page.
                Users without stored billing are unknown, not zero.
              </template>
              <template v-else-if="storedPending">
                Checking billing sorting…
              </template>
              <template v-else-if="!storedReason || /^Import billing\b/.test(storedReason)">
                Billing sorting is disabled. Import billing data in the
                <v-btn
                  variant="text"
                  size="small"
                  density="compact"
                  class="pa-0 text-none"
                  data-testid="billing-import-action"
                  @click="$emit('open-admin')"
                >Admin Panel</v-btn>
                to enable it for this period.
              </template>
              <template v-else>
                Billing sorting is disabled. {{ storedReason }}
              </template>
            </div>
            <v-card-text v-if="!storedAvailable" class="pb-0">
              <v-text-field
                v-model="perUserSearch"
                data-testid="billing-per-user-search"
                label="Search users"
                placeholder="Filter by username"
                prepend-inner-icon="mdi-magnify"
                clearable
                density="compact"
                variant="outlined"
                hide-details
              />
            </v-card-text>
            <div v-if="selectedModel && perUserLoading" class="text-caption px-4 py-2">Checking all users for the selected model; results are incomplete until loading finishes.</div>
            <div v-if="selectedModel && failedLogins.size" class="text-caption text-error px-4 py-2">Some users could not be checked; the filtered result is incomplete. Retry per-user billing above.</div>
            <v-alert v-if="storedAvailable && storedReason" type="warning" density="compact">
              {{ storedReason }}
              <v-btn size="small" variant="text" @click="retryStoredPage">Retry stored billing</v-btn>
            </v-alert>
            <v-data-table-server
              v-if="!selectedModel || (!perUserLoading && !failedLogins.size)"
              :items="perUserPageRows"
              :items-length="perUserTotal"

              :headers="perUserHeaders"
              density="compact"
              :page="tableOptions.page"
              :items-per-page="tableOptions.itemsPerPage"
              :items-per-page-options="[10, 25, 50]"
              :sort-by="tableOptions.sortBy"
              :loading="storedPending"
              @update:options="onTableOptions"
            >
              <template #[`item.user`]="{ item }">
                <v-chip
                  :color="userDetailLogin && userDetailLogin.toLowerCase() === (item as PerUserRow).user.toLowerCase() ? 'primary' : 'default'"
                  :variant="userDetailLogin && userDetailLogin.toLowerCase() === (item as PerUserRow).user.toLowerCase() ? 'flat' : 'tonal'"
                  size="small"
                  class="cursor-pointer"
                  :title="`View Copilot activity for ${(item as PerUserRow).user}`"
                  @click="openUserDetail((item as PerUserRow).user)"
                >{{ (item as PerUserRow).user }}</v-chip>
              </template>
              <template #[`item.netAmount`]="{ item }">
                {{ (item as PerUserRow).billingState === 'loaded' ? `$${(item as PerUserRow).netAmount?.toFixed(2)}` : (item as PerUserRow).billingState }}
              </template>
              <template #[`item.grossAmount`]="{ item }">
                {{ (item as PerUserRow).billingState === 'loaded' ? `$${(item as PerUserRow).grossAmount?.toFixed(2)}` : (item as PerUserRow).billingState }}
              </template>
              <template #[`item.credits`]="{ item }">
                {{ (item as PerUserRow).billingState === 'loaded' ? (item as PerUserRow).credits?.toLocaleString(undefined, { maximumFractionDigits: 2 }) : (item as PerUserRow).billingState }}
              </template>
              <template #[`item.models`]="{ item }">
                {{ (item as PerUserRow).billingState === 'loaded' ? (item as PerUserRow).models : (item as PerUserRow).billingState }}
              </template>
              <template #[`item.tokens`]="{ item }">
                {{ (item as PerUserRow).tokens > 0
                    ? (item as PerUserRow).tokens.toLocaleString()
                    : '—' }}
              </template>
            </v-data-table-server>
          </v-card>

          <!-- Admin drill-down: inline "User insights" section.
               No user selected → info banner explaining the feature.
               User selected → MyUsageViewer for that user, remounted via :key. -->
          <v-card
            v-if="perUserRows.length > 0"
            variant="outlined"
            class="ma-3"
            data-testid="user-insights-section"
          >
            <v-card-title class="text-subtitle-1 d-flex align-center">
              <v-icon icon="mdi-account-search" class="mr-2" />
              <span>User insights</span>
              <template v-if="userDetailLogin">
                <span class="text-medium-emphasis mx-2">·</span>
                <span class="text-primary">{{ userDetailLogin }}</span>
              </template>
              <v-spacer />
              <v-btn
                v-if="userDetailLogin"
                size="small"
                variant="text"
                prepend-icon="mdi-close"
                data-testid="user-detail-close"
                @click="userDetailLogin = null"
              >Clear selection</v-btn>
            </v-card-title>
            <v-divider />
            <v-card-text v-if="!userDetailLogin" class="pa-0">
              <v-alert
                type="info"
                variant="tonal"
                density="comfortable"
                border="start"
                class="ma-0"
                rounded="0"
              >
                Select a user from the table above to see their individual usage
                details, language breakdown, model preferences, and activity history.
              </v-alert>
            </v-card-text>
            <v-card-text v-else class="pa-0">
              <MyUsageViewer
                :key="userDetailLogin"
                :query-params="userDetailQueryParams"
                :date-range-description="dateRangeDescription"
              />
            </v-card-text>
          </v-card>

          <v-card v-if="!pending && !error && items.length" variant="outlined" class="ma-3">
            <v-card-title class="text-subtitle-1">Raw billing line items</v-card-title>
            <v-card-subtitle class="text-caption text-medium-emphasis pb-2">
              Source: Billing API (<code>ai_credit/usage</code>) · {{ rangeLabel }} · one aggregate row per product × SKU × model × user
            </v-card-subtitle>
            <v-data-table
              :items="items"
              :headers="headers"
              density="compact"
              items-per-page="25"
            >
              <template #top="{ sortBy }"><CsvExportButton :headers="headers" :items="items" :sort-by="sortBy" filename="items.csv" /></template>
            </v-data-table>
          </v-card>
        <v-progress-linear v-if="userMetricsPending" indeterminate color="indigo" class="ma-3" />
        <v-alert v-else-if="userMetricsError" type="warning" variant="tonal" class="ma-3" data-testid="billing-user-metrics-error">
          The complete user roster could not be loaded. Per-user search and top token users are unavailable.
          <v-btn size="small" variant="text" @click="refreshUserMetrics">Retry</v-btn>
        </v-alert>
      </v-container>
    </v-main>
  </div>
</template>

<script lang="ts">
import { defineComponent, computed, effectScope, reactive, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { Bar } from 'vue-chartjs';
import MyUsageViewer from './MyUsageViewer.vue';
import CsvExportButton from './CsvExportButton.vue';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from 'chart.js';
import { PALETTE } from '@/utils/chartPlugins';
import { buildTopSpendersChartData } from '@/utils/billingTopSpenders';
import { billingCreditsUsed, sumBillingCreditsUsed } from '@/utils/billingCredits';
import type { BillingCreditsResponse, BillingUsageItem } from '../../server/api/billing-credits.get';
import type { TopBillingUsersResponse } from '../../server/services/billing-credit-reader';
import { buildDataSourceBadge } from '#shared/utils/data-source-badge';
import { fetchRemainingUserPages, USER_METRICS_MAX_PAGES, USER_METRICS_PAGE_SIZE } from '../utils/userMetricsPaging';
import { useBillingUserPage } from '../composables/useBillingUserPage';

ChartJS.register(CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend);

interface PerUserRow {
  user: string;
  billingState: 'loaded' | 'Unavailable' | 'Loading' | 'Not loaded' | 'No stored billing data';
  credits: number | null;
  grossAmount: number | null;
  netAmount: number | null;
  tokens: number;
  models: number | null;
}

interface TableOptions {
  page: number;
  itemsPerPage: number;
  sortBy: { key: string; order?: boolean | 'asc' | 'desc' }[];
}

export default defineComponent({
  name: 'BillingCreditsViewer',
  components: { CsvExportButton, Bar, MyUsageViewer },
  props: {
    queryParams: { type: Object as () => Record<string, string>, default: () => ({}) },
    dateRangeDescription: { type: String, default: '' },
  },
  emits: ['open-admin'],
  async setup(props) {
    const billingEffects = effectScope(true);
    onBeforeUnmount(() => billingEffects.stop());
    onMounted(seedBilling);
    // ── Billing month selector ─────────────────────────────────────────────
    // GitHub's /settings/billing/ai_credit/usage endpoint defaults to the
    // current calendar month. We expose a HTML5 `<input type=month>` so admins
    // can browse the ~90 days of history GitHub retains without editing the
    // URL by hand. State is local-only (no URL round-trip yet — keeps the
    // surface area small; a future change can lift it to the route if shared
    // links matter).
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const monthIso = (d: Date) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
    const currentMonthIso = computed(() => monthIso(new Date()));
    const selectedMonth = ref<string>(currentMonthIso.value); // "YYYY-MM"

    function shiftMonth(delta: number): void {
      const parts = selectedMonth.value.split('-').map(Number);
      const y = parts[0] ?? new Date().getUTCFullYear();
      const m = parts[1] ?? (new Date().getUTCMonth() + 1);
      const dt = new Date(Date.UTC(y, (m - 1) + delta, 1));
      const next = monthIso(dt);
      // Don't allow scrolling past the current month (GitHub returns nothing).
      if (next > currentMonthIso.value) return;
      selectedMonth.value = next;
    }

    const isCurrentMonth = computed(() => selectedMonth.value === currentMonthIso.value);

    // ── Month view toggle ─────────────────────────────────────────────────
    // Default = true (matches historical behavior: month picker drives the
    // fetch, ignores the dashboard-wide date-range picker). When false, the
    // dashboard's since/until is forwarded and the server serves DB-only.
    const monthView = ref<boolean>(true);

    // Merge picker state into the parent-provided queryParams.
    // - monthView=true:  strip any since/until from the parent and inject
    //                    year/month from the month picker (live-API-compatible)
    // - monthView=false: forward the parent's since/until as-is; do NOT
    //                    inject year/month (server routes to DB path)
    const billingQuery = computed<Record<string, string>>(() => {
      const parent = { ...(props.queryParams || {}) };
      if (monthView.value) {
        // Strip parent since/until so they don't collide with the month picker
        delete parent.since;
        delete parent.until;
        const [y, m] = selectedMonth.value.split('-');
        if (y && m) {
          parent.year = y;
          parent.month = String(Number(m));
        }
        return parent;
      }
      // Range mode — drop any year/month/day the parent might carry
      delete parent.year;
      delete parent.month;
      delete parent.day;
      return parent;
    });

    const tableOptions = ref<TableOptions>({
      page: 1, itemsPerPage: 25, sortBy: [{ key: 'user', order: 'asc' }],
    });
    const selectedModel = ref<string | null>(null);
    const stored = useBillingUserPage();
    const {
      available: storedAvailable, pending: storedPending, reason: storedReason,
    } = stored;
    const storedQuery = computed(() => ({
      ...billingQuery.value,
      ...(selectedModel.value ? { model: selectedModel.value } : {}),
      ...(props.queryParams.since ? { usageSince: props.queryParams.since } : {}),
      ...(props.queryParams.until ? { usageUntil: props.queryParams.until } : {}),
    }));
    const storedPeriodLabel = computed(() => stored.result.value
      ? `${stored.result.value.window.startDate} → ${stored.result.value.window.endDate}` : '');
    const storedImportLabel = computed(() => stored.result.value?.lastImportAt
      ? new Date(stored.result.value.lastImportAt).toLocaleString() : 'Not recorded');
    const retryStoredPage = () => stored.load(storedQuery.value, tableOptions.value);
    onMounted(() => { void stored.load(storedQuery.value, tableOptions.value); });
    onBeforeUnmount(() => stored.invalidate());
    watch(storedAvailable, available => {
      if (available === false) {
        tableOptions.value = {
          ...tableOptions.value,
          sortBy: tableOptions.value.sortBy.filter(sort => sort.key === 'user' || sort.key === 'tokens'),
        };
        void loadUserMetrics?.();
        loadVisibleBillingPage();
      } else if (available) {
        userMetricsData.value = null;
      }
    });

    const dataSource = ref<{ source: 'db' | 'live' | null; syncedAt: string | null; reason: string | null }>({
      source: null,
      syncedAt: null,
      reason: null,
    });

    watch(selectedModel, () => {
      billingGeneration++;
      billingByLogin.clear();
      loadedLogins.clear();
      failedLogins.clear();
      inFlightLogins.clear();
      perUserLoading.value = false;
      tableOptions.value = { ...tableOptions.value, page: 1 };
      if (storedAvailable.value === false) loadVisibleBillingPage();
      else void stored.load(storedQuery.value, tableOptions.value);
    });

    const { data, pending, error } = await useFetch<BillingCreditsResponse>('/api/billing-credits', {
      query: billingQuery,
      server: false,
      watch: [billingQuery],
      onResponse({ response }) {
        const src = response.headers.get('x-data-source');
        const syncedAt = response.headers.get('x-data-source-synced-at');
        const reason = response.headers.get('x-data-source-reason');
        dataSource.value = {
          source: src === 'db' || src === 'live' ? src : null,
          syncedAt: syncedAt || null,
          reason: reason || null,
        };
      },
    });

    const topSpendersQuery = computed<Record<string, string>>(() => ({
      ...billingQuery.value,
      ...(selectedModel.value ? { model: selectedModel.value } : {}),
      limit: '10',
      metric: 'auto',
    }));
    const {
      data: topSpendersData,
      pending: topSpendersPending,
      error: topSpendersError,
    } = await useFetch<TopBillingUsersResponse>('/api/billing-credits-top-users', {
      query: topSpendersQuery,
      server: false,
      watch: [topSpendersQuery],
    }).catch(() => ({
      data: { value: null },
      pending: ref(false),
      error: ref({ statusMessage: 'Failed to load top spenders.' }),
    }));

    const topSpendersUnavailable = computed(() => {
      const err = topSpendersError.value as { statusCode?: number; data?: { reason?: string; data?: { reason?: string } } } | null;
      return err?.statusCode === 409 && (err.data?.data?.reason ?? err.data?.reason) === 'top-users-requires-db';
    });
    const topSpendersMessage = computed(() => {
      const err = topSpendersError.value as { statusMessage?: string; data?: { statusMessage?: string; message?: string } } | null;
      return err?.data?.statusMessage || err?.statusMessage || err?.data?.message || 'Failed to load top spenders.';
    });

    // Per-user token totals (and the canonical user list) come from
    // /api/user-metrics. We do NOT fan out billing on initial load — instead,
    // the per-user table emits @update:options with explicit paging/sort intent
    // and we batch-fetch billing on demand. A failed roster load is reported
    // rather than displaying incomplete search results or token rankings.
    const { data: userMetricsData, pending: userMetricsPending, error: userMetricsError, refresh: refreshUserMetrics, execute: loadUserMetrics } = await useFetch<{ login: string; totals_by_cli?: { token_usage?: { prompt_tokens_sum: number; output_tokens_sum: number } } }[]>(
      '/api/user-metrics',
      {
        query: computed(() => ({ ...props.queryParams, page: '1', pageSize: String(USER_METRICS_PAGE_SIZE) })),
        server: false,
        immediate: false,
        watch: false,
        async onResponse({ response, options }) {
          if (!response.ok) return;
          if (!Array.isArray(response._data)) throw new Error('Invalid user metrics response');
          if (Number(response.headers.get('X-User-Metrics-Total-Pages')) > USER_METRICS_MAX_PAGES) {
            throw new Error('User metrics roster exceeds the supported page limit');
          }
          const rest = await fetchRemainingUserPages(
            response.headers, { ...options.query },
            query => $fetch<typeof response._data>('/api/user-metrics', { query }),
          );
          response._data = [...response._data, ...rest];
        },
      }
    ).catch(() => ({ data: ref(null), pending: ref(false), error: ref(new Error('Failed to load user metrics')), refresh: () => {}, execute: undefined }));

    // ── Lazy per-user billing state ────────────────────────────────────────
    // Map login (lowercase) → aggregated billing roll-up. Pages we haven't
    // visited yet are absent; only a successful empty response is a zero.
    interface BillingAgg { credits: number; grossAmount: number; netAmount: number; models: Set<string>; display: string }
    const billingByLogin = reactive(new Map<string, BillingAgg>());
    const loadedLogins = reactive(new Set<string>());
    const failedLogins = reactive(new Set<string>());
    const missingStoredLogins = reactive(new Set<string>());
    const inFlightLogins = reactive(new Set<string>());
    const perUserLoading = ref(false);
    const perUserSearch = ref('');
    const visibleLogins = ref<string[]>([]);
    let billingGeneration = 0;
    let metricsDatasetKey = JSON.stringify(props.queryParams);

    // When the user switches month or toggles month view, drop cached
    // per-user roll-ups so the visible page re-fetches against the new window.
    billingEffects.run(() => watch([billingQuery, () => userMetricsData.value], ([query], [previous]) => {
      if (query === previous) {
        loadVisibleBillingPage();
        return;
      }
      billingGeneration++;
      billingByLogin.clear();
      loadedLogins.clear();
      failedLogins.clear();
      missingStoredLogins.clear();
      inFlightLogins.clear();
      perUserLoading.value = false;
      void stored.load(storedQuery.value, tableOptions.value);
      const nextMetricsDatasetKey = JSON.stringify(props.queryParams);
      if (metricsDatasetKey !== nextMetricsDatasetKey) {
        metricsDatasetKey = nextMetricsDatasetKey;
        visibleLogins.value = [];
        userMetricsData.value = null;
        userDetailLogin.value = null;
        return;
      }
      if (storedAvailable.value === false) loadVisibleBillingPage();
    }, { deep: true }));

    async function loadBillingForLogins(logins: string[]): Promise<void> {
      const needed = [...new Set(logins.map(l => l.trim().toLowerCase()))]
        .filter(l => l && !loadedLogins.has(l) && !inFlightLogins.has(l) && !failedLogins.has(l));
      if (needed.length === 0) return;
      const generation = billingGeneration;
      const query = { ...billingQuery.value };
      for (const l of needed) inFlightLogins.add(l);
      perUserLoading.value = true;
      try {
        // Chunk to the endpoint's per-call cap (50).
        for (let i = 0; i < needed.length; i += 50) {
          const chunk = needed.slice(i, i + 50);
          const qp: Record<string, string> = { ...query, logins: chunk.join(',') };
          if (selectedModel.value && dataSource.value.source === 'db') qp.model = selectedModel.value;
          try {
            const resp = await $fetch<BillingCreditsResponse>('/api/billing-credits-by-user', { query: qp });
            if (generation !== billingGeneration) return;
            for (const login of resp.missingStoredLogins ?? []) {
              if (chunk.includes(login.toLowerCase())) missingStoredLogins.add(login.toLowerCase());
            }
            for (const it of resp.usageItems ?? []) {
              if (selectedModel.value && it.model !== selectedModel.value) continue;
              const u = (it.user || '').trim();
              if (!u) continue;
              const key = u.toLowerCase();
              if (!chunk.includes(key)) continue;
              const prev = billingByLogin.get(key) || { credits: 0, grossAmount: 0, netAmount: 0, models: new Set<string>(), display: u };
              prev.credits += billingCreditsUsed(it);
              prev.grossAmount += Number.isFinite(it.grossAmount) ? it.grossAmount : 0;
              prev.netAmount += Number.isFinite(it.netAmount) ? it.netAmount : 0;
              if (it.model) prev.models.add(it.model);
              billingByLogin.set(key, prev);
            }
            for (const login of chunk) loadedLogins.add(login);
          } catch {
            if (generation !== billingGeneration) return;
            for (const login of chunk) failedLogins.add(login);
          } finally {
            if (generation === billingGeneration) {
              for (const login of chunk) inFlightLogins.delete(login);
            }
          }
        }
      } finally {
        if (generation === billingGeneration) perUserLoading.value = inFlightLogins.size > 0;
      }
    }

    function retryBilling(): void {
      const failed = [...failedLogins];
      failedLogins.clear();
      void loadBillingForLogins(failed);
    }

    function compareRows(a: PerUserRow, b: PerUserRow, sorts: TableOptions['sortBy']): number {
      for (const sort of sorts) {
        if (sort.order === false) continue;
        const av = a[sort.key as keyof PerUserRow];
        const bv = b[sort.key as keyof PerUserRow];
        // Unknown/failed/in-flight billing is never a numeric zero, in either direction.
        if (av == null || bv == null) {
          if (av !== bv) return av == null ? 1 : -1;
          continue;
        }
        const comparison = typeof av === 'number' && typeof bv === 'number'
          ? av - bv : String(av).localeCompare(String(bv));
        if (comparison) return sort.order === 'desc' ? -comparison : comparison;
      }
      return a.user.localeCompare(b.user);
    }

    function loadVisibleBillingPage(): void {
      if (storedAvailable.value !== false) return;
      visibleLogins.value = perUserPageRows.value.map(row => row.user);
      const logins = selectedModel.value ? perUserRows.value.map(row => row.user) : visibleLogins.value;
      void loadBillingForLogins(logins);
    }

    // Stored sorting selects pages on the server. Live billing never changes
    // which users are selected for the visible page.
    function onTableOptions(opts: Omit<TableOptions, 'sortBy'> & { sortBy?: TableOptions['sortBy'] }): void {
      tableOptions.value = {
        page: opts.page,
        itemsPerPage: [10, 25, 50].includes(opts.itemsPerPage) ? opts.itemsPerPage : 25,
        sortBy: storedAvailable.value === false
          ? (opts.sortBy ?? []).filter(sort => sort.key === 'user' || sort.key === 'tokens')
          : opts.sortBy ?? [],
      };
      if (storedAvailable.value !== false) void stored.load(storedQuery.value, tableOptions.value);
      else loadVisibleBillingPage();
    }

    const allItems = computed<BillingUsageItem[]>(() => data.value?.usageItems ?? []);
    const modelOptions = computed(() => [...new Set(allItems.value.map(item => item.model).filter(Boolean))].sort());
    const items = computed(() => selectedModel.value ? allItems.value.filter(item => item.model === selectedModel.value) : allItems.value);

    /**
     * Human-readable label for the billing period returned by GitHub.
     * GitHub's /settings/billing/ai_credit/usage endpoint defaults to the
     * current calendar month when no year/month/day is passed; the response
     * echoes the applied window in `timePeriod`. Surface it so the totals
     * aren't ambiguous (the card was previously dateless).
     */
    const periodLabel = computed(() => {
      const tp = data.value?.timePeriod;
      if (!tp || (tp.year == null && tp.month == null && tp.day == null)) return '';
      const year = tp.year;
      const month = tp.month;
      const day = tp.day;
      if (year && month && day) {
        return new Date(Date.UTC(year, month - 1, day))
          .toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
      }
      if (year && month) {
        return new Date(Date.UTC(year, month - 1, 1))
          .toLocaleDateString(undefined, { year: 'numeric', month: 'long', timeZone: 'UTC' });
      }
      if (year) return String(year);
      return '';
    });

    const monthlyQuota = computed(() => data.value?.monthlyQuota && data.value.monthlyQuota > 0 ? data.value.monthlyQuota : null);
    const quotaUsedPercent = computed(() => {
      const used = data.value?.quotaUsedCredits;
      return monthlyQuota.value && used != null && Number.isFinite(used) ? used / monthlyQuota.value * 100 : null;
    });
    const totalCredits = computed(() => sumBillingCreditsUsed(items.value));
    const totalGrossAmount = computed(() =>
      items.value.reduce((s, i) => s + (i.grossAmount || 0), 0)
    );
    const totalNetAmount = computed(() =>
      items.value.reduce((s, i) => s + (i.netAmount || 0), 0)
    );

    // Stored rows are already sorted and paginated. Live rows join the
    // metrics user list with lazy billing, keeping unknown amounts explicit.
    const perUserRows = computed<PerUserRow[]>(() => {
      if (storedAvailable.value === null) return [];
      if (storedAvailable.value) return (stored.result.value?.rows ?? []).map(row => ({
        ...row, billingState: row.credits === null ? 'No stored billing data' : 'loaded',
      }));
      const um = (userMetricsPending.value || userMetricsError.value ? [] : userMetricsData?.value ?? []) as { login: string; totals_by_cli?: { token_usage?: { prompt_tokens_sum: number; output_tokens_sum: number } } }[];
      if (um.length === 0) return [];
      return um.map(u => {
        const key = u.login.toLowerCase();
        const billing = billingByLogin.get(key);
        const tu = u.totals_by_cli?.token_usage;
        const tokens = tu ? (tu.prompt_tokens_sum || 0) + (tu.output_tokens_sum || 0) : 0;
        return {
          user: billing?.display || u.login,
          billingState: missingStoredLogins.has(key) ? 'No stored billing data'
            : loadedLogins.has(key) ? 'loaded'
            : failedLogins.has(key) ? 'Unavailable'
            : inFlightLogins.has(key) ? 'Loading' : 'Not loaded',
          credits: loadedLogins.has(key) && !missingStoredLogins.has(key) ? billing?.credits ?? 0 : null,
          grossAmount: loadedLogins.has(key) && !missingStoredLogins.has(key) ? billing?.grossAmount ?? 0 : null,
          netAmount: loadedLogins.has(key) && !missingStoredLogins.has(key) ? billing?.netAmount ?? 0 : null,
          tokens,
          models: loadedLogins.has(key) && !missingStoredLogins.has(key) ? billing?.models.size ?? 0 : null,
        };
      });
    });
    const searchedPerUserRows = computed<PerUserRow[]>(() => {
      const query = (perUserSearch.value ?? '').trim().toLocaleLowerCase();
      return perUserRows.value.filter(row =>
        (!query || row.user.toLocaleLowerCase().includes(query)) &&
        (!selectedModel.value || billingByLogin.get(row.user.toLowerCase())?.models.has(selectedModel.value))
      );
    });
    const perUserPageRows = computed(() => {
      if (storedAvailable.value) return perUserRows.value;
      const { page, itemsPerPage, sortBy } = tableOptions.value;
      const metricsSort = sortBy.filter(sort => sort.key === 'user' || sort.key === 'tokens');
      const allRows = [...searchedPerUserRows.value].sort((a, b) => compareRows(a, b, metricsSort));
      const start = (page - 1) * itemsPerPage;
      return allRows.slice(start, start + itemsPerPage).sort((a, b) => compareRows(a, b, sortBy));
    });
    // Search narrows the full roster, so matches outside the current page are
    // reachable and only the visible matches trigger billing lookups.
    billingEffects.run(() => watch(perUserSearch, () => {
      tableOptions.value = { ...tableOptions.value, page: 1 };
      loadVisibleBillingPage();
    }));
    const perUserTotal = computed(() => storedAvailable.value ? stored.total.value : searchedPerUserRows.value.length);

    const loadedLoginsCount = computed(() => loadedLogins.size);

    const checkedUsersHaveNoSpend = computed(() => {
      if (storedAvailable.value || missingStoredLogins.size > 0) return false;
      if (loadedLogins.size === 0 || failedLogins.size > 0 || inFlightLogins.size > 0) return false;
      if (totalGrossAmount.value <= 0) return false;
      for (const agg of billingByLogin.values()) {
        if (agg.grossAmount > 0 || agg.netAmount > 0 || agg.credits > 0) return false;
      }
      return true;
    });

    // Pre-populate billingByLogin from the aggregate /api/billing-credits
    // response in mock mode (the fixture has user-tagged items) so Playwright
    // tests + local dev keep working without round-tripping the by-user
    // endpoint. In real mode the aggregate response has no `user` field, so
    // this loop is a no-op there.
    function seedBilling() {
      const seeded = data.value?.usageItems ?? [];
      for (const it of seeded) {
        const u = (it.user || '').trim();
        if (!u) continue;
        const key = u.toLowerCase();
        const prev = billingByLogin.get(key) || { credits: 0, grossAmount: 0, netAmount: 0, models: new Set<string>(), display: u };
        prev.credits += billingCreditsUsed(it);
        prev.grossAmount += Number.isFinite(it.grossAmount) ? it.grossAmount : 0;
        prev.netAmount += Number.isFinite(it.netAmount) ? it.netAmount : 0;
        if (it.model) prev.models.add(it.model);
        billingByLogin.set(key, prev);
        loadedLogins.add(key);
      }
    }

    // Distinguish "our admin gate" 403 from "GitHub billing API" 403 from
    // "custom range with no ingest coverage" 409, since remediation differs.
    const errorReason = computed<'usage-admin' | 'github-pat-scope' | 'range-requires-db' | 'other' | null>(() => {
      const err = error.value as { statusCode?: number; statusMessage?: string; data?: { message?: string; reason?: string } } | null;
      if (!err) return null;
      if (err.statusCode === 409 && err.data?.reason === 'range-requires-db') return 'range-requires-db';
      if (err.statusCode !== 403) return null;
      const msg = (err.statusMessage || '') + ' ' + (err.data?.message || '');
      if (msg.includes('NUXT_USAGE_ADMINS')) return 'usage-admin';
      if (/personal access token|administration|manage_billing|insufficient/i.test(msg)) return 'github-pat-scope';
      return 'other';
    });

    const headers = [
      { title: 'Product', key: 'product', sortable: true },
      { title: 'SKU', key: 'sku', sortable: true },
      { title: 'Model', key: 'model', sortable: true },
      { title: 'User', key: 'user', sortable: true },
      { title: 'Gross Qty', key: 'grossQuantity', sortable: true },
      { title: 'Gross $', key: 'grossAmount', sortable: true },
      { title: 'Discount $', key: 'discountAmount', sortable: true },
      { title: 'Net $', key: 'netAmount', sortable: true },
    ];

    const perUserHeaders = computed(() => [
      { title: 'User', key: 'user', sortable: true },
      { title: 'Credits', key: 'credits', sortable: storedAvailable.value === true, align: 'end' as const },
      { title: 'Tokens (CLI)', key: 'tokens', sortable: true, align: 'end' as const },
      { title: 'Gross $', key: 'grossAmount', sortable: storedAvailable.value === true, align: 'end' as const },
      { title: 'Net $', key: 'netAmount', sortable: storedAvailable.value === true, align: 'end' as const },
      { title: 'Models', key: 'models', sortable: storedAvailable.value === true, align: 'end' as const },
    ]);

    const topSpendersMetric = computed(() => topSpendersData.value?.metric === 'grossAmount' ? 'grossAmount' : 'netAmount');
    const topSpendersChartData = computed(() => buildTopSpendersChartData(
      topSpendersData.value?.users ?? [], PALETTE?.[0]?.bg ?? '#3f51b5', topSpendersMetric.value,
    ));
    const topSpendersCount = computed(() => topSpendersData.value?.users?.length || 10);

    const topSpendersChartOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx: { dataset: { label?: string }; parsed: { x: number | null } }) =>
              ctx.parsed.x === null ? '' : `${ctx.dataset.label}: ${ctx.parsed.x.toLocaleString(undefined, { style: 'currency', currency: 'USD' })}`,
          },
        },
      },
      scales: {
        x: { beginAtZero: true, title: { display: true, text: 'USD' } },
      },
    };

    const topTokensChartData = computed(() => {
      const withTokens = (storedAvailable.value
        ? stored.result.value?.topTokenUsers ?? [] : perUserRows.value).filter(r => r.tokens > 0);
      if (withTokens.length === 0) return null;
      const top = [...withTokens].sort((a, b) => b.tokens - a.tokens).slice(0, 10);
      return {
        labels: top.map(r => r.user),
        datasets: [
          {
            label: 'Tokens',
            data: top.map(r => r.tokens),
            backgroundColor: PALETTE?.[2]?.bg ?? '#7e57c2',
            borderRadius: 4,
          },
        ],
      };
    });

    const topTokensChartOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx: { parsed: { x: number | null } }) =>
              ctx.parsed.x === null ? '' : `${ctx.parsed.x.toLocaleString()} tokens`,
          },
        },
      },
      scales: {
        x: { beginAtZero: true, title: { display: true, text: 'Tokens' } },
      },
    };

    const dataSourceBadge = computed(() => buildDataSourceBadge(dataSource.value));
    const billingSourceLabel = computed(() =>
      dataSource.value.source === 'db' ? 'Billing CSV ingest' : 'GitHub Billing API'
    );

    // Human label for the window covered by the current billing fetch,
    // used in every card/table subtitle so the source+range is unambiguous.
    // Month view → the month/day the picker resolves to (via `periodLabel`).
    // Range view → the dashboard-wide date-range description (e.g.
    //              "From 6/23/2026 to 7/8/2026 (16 days)").
    const rangeLabel = computed(() => {
      if (monthView.value) return periodLabel.value || 'current month';
      return props.dateRangeDescription || 'the selected date range';
    });

    // ── Admin drill-down: click a username → show inline User insights ──────
    // Billing tab is already admin-gated, so we don't add a second check here.
    // The /api/my-usage endpoint enforces its own `requireUsageAdmin` when
    // `?login=<other>` is supplied.
    const userDetailLogin = ref<string | null>(null);
    function openUserDetail(login: string): void {
      if (!login) return;
      // Toggle off if the same user is clicked twice
      if (userDetailLogin.value && userDetailLogin.value.toLowerCase() === login.toLowerCase()) {
        userDetailLogin.value = null;
        return;
      }
      userDetailLogin.value = login;
    }
    const userDetailQueryParams = computed<Record<string, string>>(() => {
      // Reuse parent query params (scope + org/ent) so the report the API
      // fetches matches the current dashboard context; add `login` last so
      // it wins over anything the parent might have set.
      return { ...(props.queryParams || {}), login: userDetailLogin.value || '' };
    });

    return {
      data, pending, error, items, periodLabel,
      selectedMonth, currentMonthIso, shiftMonth, isCurrentMonth,
      monthView, rangeLabel, selectedModel, modelOptions,
      totalCredits, totalGrossAmount, totalNetAmount,
      monthlyQuota, quotaUsedPercent,
      errorReason, headers,
      perUserRows, searchedPerUserRows, perUserPageRows, perUserSearch, perUserHeaders, tableOptions,
      userMetricsPending, userMetricsError, refreshUserMetrics,
      perUserTotal, storedAvailable, storedPending, storedReason, storedPeriodLabel, storedImportLabel, retryStoredPage,
      perUserLoading, loadedLoginsCount, onTableOptions, checkedUsersHaveNoSpend,
      failedLogins, retryBilling,
      topSpendersData, topSpendersError, topSpendersUnavailable, topSpendersMessage, topSpendersChartData, topSpendersChartOptions, topSpendersPending, topSpendersCount, topSpendersMetric,
      topTokensChartData, topTokensChartOptions,
      dataSource, dataSourceBadge, billingSourceLabel,
      userDetailLogin, userDetailQueryParams, openUserDetail,
    };
  },
});
</script>
