<template>
  <div>
    <v-toolbar color="transparent" elevation="0" class="app-toolbar">
      <v-icon class="mx-4" aria-hidden="true">mdi-github</v-icon>

      <v-toolbar-title class="toolbar-title">{{ displayName }}</v-toolbar-title>
      <h2 class="error-message"> {{ mockedDataMessage }} </h2>
      <v-spacer />

      <v-btn icon :title="showDateRange ? 'Hide date range' : 'Show date range'" :aria-label="showDateRange ? 'Hide date range' : 'Show date range'" @click="showDateRange = !showDateRange">
        <v-icon>{{ showDateRange ? 'mdi-calendar-check' : 'mdi-calendar' }}</v-icon>
      </v-btn>

      <v-btn
        v-if="!signInRequired && isUsageAdmin"
        icon
        title="Admin panel"
        aria-label="Open admin panel"
        @click="showAdminPanel = true"
      >
        <v-icon>mdi-shield-crown</v-icon>
      </v-btn>

      <v-btn icon :title="isDark ? 'Switch to light mode' : 'Switch to dark mode'" :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
        <v-icon>{{ isDark ? 'mdi-weather-sunny' : 'mdi-weather-night' }}</v-icon>
      </v-btn>

      <!-- Logged-in user avatar + logout (OAuth mode) -->
      <AuthState>
        <template #default="{ loggedIn, user: authUser }">
          <div v-show="loggedIn" class="user-info">
            Welcome,
            <v-avatar class="user-avatar">
              <v-img v-if="authUser?.avatarUrl" :alt="authUser?.name" :src="authUser?.avatarUrl" />
              <v-icon v-else>mdi-account-circle</v-icon>
            </v-avatar> {{ authUser?.name }}
          </div>
          <v-btn v-if="showLogoutButton && loggedIn" class="logout-button" @click="logout">Logout</v-btn>
        </template>
      </AuthState>

      <!-- PAT-mode info button: visible when auth is not required -->
      <v-btn v-if="!isAuthRequired" icon title="Authentication info" aria-label="Open authentication information" @click="showAuthInfoDialog = true">
        <v-icon>mdi-shield-account</v-icon>
      </v-btn>

      <!-- Auth info dialog -->
      <v-dialog v-model="showAuthInfoDialog" max-width="520">
        <v-card>
          <v-card-title class="d-flex align-center ga-2">
            <v-icon color="primary">mdi-shield-account</v-icon>
            Authentication Options
          </v-card-title>
          <v-card-text>
            <p class="mb-3">
              This app is currently running in <strong>PAT / anonymous mode</strong> — user authentication is
              not required. You can enable OAuth login by configuring one of the supported providers:
            </p>
            <v-list density="compact">
              <v-list-item prepend-icon="mdi-github" title="GitHub OAuth" subtitle="NUXT_OAUTH_GITHUB_CLIENT_ID / SECRET" />
              <v-list-item prepend-icon="mdi-google" title="Google OAuth" subtitle="NUXT_OAUTH_GOOGLE_CLIENT_ID / SECRET" />
              <v-list-item prepend-icon="mdi-microsoft" title="Microsoft / Entra ID" subtitle="NUXT_OAUTH_MICROSOFT_CLIENT_ID / SECRET / TENANT" />
              <v-list-item prepend-icon="mdi-lock-check" title="Auth0" subtitle="NUXT_OAUTH_AUTH0_CLIENT_ID / SECRET / DOMAIN" />
              <v-list-item prepend-icon="mdi-key-chain" title="Keycloak" subtitle="NUXT_OAUTH_KEYCLOAK_CLIENT_ID / SECRET / SERVER_URL / REALM" />
            </v-list>
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn
              color="primary"
              variant="text"
              href="https://github.com/github-copilot-resources/copilot-metrics-viewer/blob/main/DEPLOYMENT.md#authentication"
              target="_blank"
              prepend-icon="mdi-open-in-new"
            >
              Docs
            </v-btn>
            <v-btn variant="text" @click="showAuthInfoDialog = false">Close</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <template #extension>

        <v-tabs v-model="tab" align-tabs="title">
          <v-tab v-for="item in tabItems" :key="item" :value="item">
            {{ item }}
          </v-tab>
        </v-tabs>

      </template>

    </v-toolbar>

      <!-- Site-wide announcement banner (NUXT_PUBLIC_ANNOUNCEMENT_MESSAGE) -->
    <v-banner
      v-if="showAnnouncementBanner"
      color="info"
      icon="mdi-information"
      lines="two"
      class="announcement-banner"
    >
      <v-banner-text>
        <span style="white-space: pre-line">{{ announcementMessage }}</span>
      </v-banner-text>
      <template #actions>
        <v-btn text="Dismiss" @click="dismissAnnouncement" />
      </template>
    </v-banner>

    <!-- Team scope indicator — shown when viewing a team-scoped URL -->
    <v-alert
      v-if="teamName"
      variant="flat"
      icon="mdi-account-group"
      density="compact"
      class="ma-2"
      style="background-color: #1565C0; color: #FFD600;"
    >
      All metrics are scoped to team <strong>{{ teamName }}</strong> — every tab shows data for team members only.
      <v-btn
        v-if="parentUrl"
        :to="parentUrl"
        variant="outlined"
        size="x-small"
        append-icon="mdi-arrow-right"
        class="ml-2"
        style="color: #FFD600; border-color: #FFD600;"
        :aria-label="`Return to ${orgLabel} organization view`"
      >Back to {{ orgLabel }}</v-btn>
    </v-alert>

    <!-- Reports-to scope indicator — shown when viewing a /reportsto/:upn URL -->
    <v-alert
      v-if="reportsToName && !teamName"
      variant="flat"
      icon="mdi-account-supervisor"
      density="compact"
      class="ma-2"
      style="background-color: #2E7D32; color: #FFFFFF;"
    >
      All metrics are scoped to reports under <strong>{{ reportsToName }}</strong>.
      <v-btn
        v-if="parentUrl"
        :to="parentUrl"
        variant="outlined"
        size="x-small"
        append-icon="mdi-arrow-right"
        class="ml-2"
        style="color: #FFFFFF; border-color: #FFFFFF;"
        :aria-label="`Return to ${orgLabel} organization view`"
      >Back to {{ orgLabel }}</v-btn>
    </v-alert>

    <!-- Date Range Selector - shown only when calendar icon toggled -->
    <ClientOnly>
      <DateRangeSelector
        v-show="showDateRange && tab !== 'seat analysis' && !signInRequired"
        :loading="isLoading"
        :min-date="dataRange?.earliest"
        :max-date="dataRange?.latest"
        @date-range-changed="handleDateRangeChange" />
    </ClientOnly>

    <!-- Admin panel dialog -->
    <AdminPanel
      v-model="showAdminPanel"
      :query-params="adminQueryParams"
      @synced="onAdminSynced" />

    <!-- Organization info for seats tab -->
    <div v-if="tab === 'seat analysis'" class="organization-info">
      <v-card flat class="pa-3 mb-2">
        <div class="text-body-2 text-center">
          <template v-if="teamName">
            Displaying seat data for team: <strong>{{ teamName }}</strong> (seats filtered to team members)
          </template>
          <template v-else>
            Displaying data for organization: <strong>{{ orgLabel }}</strong>
          </template>
        </div>
      </v-card>
    </div>

    <!-- API Error Message -->
    <v-alert
      v-if="apiError && !signInRequired"
      type="error"
      variant="tonal"
      closable
      class="mb-4"
      @click:close="apiError = undefined"
    >
      <div class="font-weight-medium">{{ apiError }}</div>
    </v-alert>
    <AuthState>
      <template #default="{ loggedIn }">
        <div v-show="signInRequired" class="github-login-container">
          <template v-if="!loggedIn && signInRequired">
            <NuxtLink
              v-for="provider in activeProviders"
              :key="provider.id"
              :to="`${appBaseURL}auth/${provider.id}`"
              external
              class="github-login-button"
            >
              <v-icon left>{{ provider.icon }}</v-icon>
              Sign in with {{ provider.label }}
            </NuxtLink>
          </template>
        </div>
      </template>
      <template #placeholder>
        <button disabled>Loading...</button>
      </template>
    </AuthState>


    <div v-show="!apiError">
      <v-progress-linear v-show="showActiveTabLoading" indeterminate color="indigo" />
      <v-window v-show="(metricsReady && metrics.length) || (seatsReady && tab === 'seat analysis') || (userMetricsReady && tab === 'user metrics') || tab === 'my usage' || tab === 'billing' || (metricsReady && reportData.length > 0 && (tab === 'languages' || tab === 'editors'))" v-model="tab">
        <v-window-item v-for="item in tabItems" :key="item" :value="item">
          <v-card flat>
            <MetricsViewer v-if="item === getDisplayTabName(itemName)" :metrics="metrics" :report-data="reportData" :date-range-description="dateRangeDescription" :team-name="teamName" />
            <TeamsComponent v-if="item === 'teams'" :date-range-description="dateRangeDescription" :date-range="dateRange" :entra-enabled="entraEnabled" :initial-upn="(route.params.upn as string) || ''" />
            <BreakdownComponent
              v-if="item === 'languages'" :metrics="metrics" :breakdown-key="'language'"
              :date-range-description="dateRangeDescription" :report-data="reportData"
              :user-metrics="userMetrics" />
            <BreakdownComponent
              v-if="item === 'editors'" :metrics="metrics" :breakdown-key="'editor'"
              :date-range-description="dateRangeDescription" :report-data="reportData"
              :user-metrics="userMetrics" />
            <CopilotChatViewer
v-if="item === 'copilot chat'" :metrics="metrics"
              :date-range-description="dateRangeDescription" />
            <AgentActivityViewer v-if="item === 'agent activity'" :report-data="reportData" :date-range-description="dateRangeDescription" />
            <PullRequestViewer v-if="item === 'pull requests'" :report-data="reportData" :date-range-description="dateRangeDescription" />
            <AgentModeViewer v-if="item === 'models'" :original-metrics="originalMetrics" :date-range="dateRange" :date-range-description="dateRangeDescription" :report-data="reportData" />
            <SeatsAnalysisViewer
              v-if="item === 'seat analysis' && !seatsLoadError"
              :seats="seats"
              :summary="seatsSummary"
              :total-seats-count="seatsTotalCount"
              :current-page="seatsCurrentPage"
              :total-pages="seatsTotalPages"
              :per-page="seatsPerPage"
              :seats-history="seatsHistory"
              @page-change="handleSeatsPageChange"
            />
            <v-alert
              v-if="item === 'seat analysis' && seatsLoadError"
              type="error"
              variant="tonal"
              class="ma-4"
            >
              {{ seatsLoadError }}
              <v-btn variant="text" @click="fetchSeats">Retry</v-btn>
            </v-alert>
            <UserMetricsViewer
              v-if="item === 'user metrics' && !userMetricsLoadError"
              :user-metrics="userMetrics"
              :summary="userSummary"
              :date-range-description="dateRangeDescription"
              :user-metrics-history="userMetricsHistory"
              :query-params="seatsQueryParams"
              :session-email="sessionEmail"
            />
            <v-alert
              v-if="item === 'user metrics' && userMetricsLoadError"
              type="error"
              variant="tonal"
              class="ma-4"
            >
              {{ userMetricsLoadError }}
            </v-alert>
            <MyUsageViewer
              v-if="item === 'my usage'"
              :date-range-description="dateRangeDescription"
              :query-params="myUsageQueryParams"
            />
            <BillingSummaryViewer
              v-if="item === 'billing' && !isUsageAdmin && String(config?.public.billingSummaryForAll) === 'true'"
              :query-params="myUsageQueryParams"
            />
            <BillingCreditsViewer
              v-else-if="item === 'billing' && billingEnabled"
              :query-params="myUsageQueryParams"
              :date-range-description="dateRangeDescription"
              @open-admin="!signInRequired && isUsageAdmin && (showAdminPanel = true)"
            />
            <BillingNotConfigured v-else-if="item === 'billing'" />
            <ApiResponse
v-if="item === 'api response'" :metrics="metrics" :original-metrics="originalMetrics"
              :seats="seats" />
          </v-card>
        </v-window-item>
        <v-alert
          v-show="(metricsReady && metrics.length == 0 && tab !== 'seat analysis' && tab !== 'user metrics' && tab !== 'my usage' && tab !== 'billing') || (seatsReady && !seatsLoadError && seats.length == 0 && tab === 'seat analysis') || (userMetricsReady && !userMetricsLoadError && userMetrics.length == 0 && tab === 'user metrics')"
          density="compact" text="No data available to display" title="No data" type="warning" />
      </v-window>

    </div>

    <!-- AI Chat Panel (feature-gated) -->
    <ClientOnly>
      <AiChatPanel
        v-if="config?.public?.enableAiChat === true"
        :current-tab="tab ?? undefined"
        :query-params="aiQueryParams"
        :metrics="metrics"
        :seats="seats"
        :total-seats="seatsTotalCount"
        :user-metrics="userMetrics"
        :report-data="reportData"
      />
    </ClientOnly>

  </div>
</template>
<script lang='ts'>
import type { Metrics } from '@/model/Metrics';
import type { CopilotMetrics } from '@/model/Copilot_Metrics';
import type { MetricsApiResponse } from '@/types/metricsApiResponse';
import type { Seat } from "@/model/Seat";
import type { SeatsApiResponse } from '#server/api/seats';
import type { ReportDayTotals, UserTotals } from '#server/services/github-copilot-usage-api';
import type { SeatHistoryEntry } from '#server/storage/seats-storage';
import type { UserMetricsHistoryEntry } from '#server/storage/user-metrics-storage';
import type { H3Error } from 'h3'
import { parseSeatsSummary, parseUserSummaryHeader, USER_SUMMARY_HEADER, type UserSummary } from '#shared/utils/anonymous-kpis';
import { currentKpiResponse, kpiResponseKey } from '../utils/anonymousKpis';
import { fetchRemainingUserPages } from '../utils/userMetricsPaging';

//Components
import MetricsViewer from './MetricsViewer.vue'
import BreakdownComponent from './BreakdownComponent.vue'
import CopilotChatViewer from './CopilotChatViewer.vue'
import SeatsAnalysisViewer from './SeatsAnalysisViewer.vue'
import TeamsComponent from './TeamsComponent.vue'
import ApiResponse from './ApiResponse.vue'
import AgentModeViewer from './AgentModeViewer.vue'
import AgentActivityViewer from './AgentActivityViewer.vue'
import PullRequestViewer from './PullRequestViewer.vue'
import DateRangeSelector from './DateRangeSelector.vue'
import UserMetricsViewer from './UserMetricsViewer.vue'
import MyUsageViewer from './MyUsageViewer.vue'
import BillingCreditsViewer from './BillingCreditsViewer.vue'
import BillingSummaryViewer from './BillingSummaryViewer.vue'
import BillingNotConfigured from './BillingNotConfigured.vue'
import AiChatPanel from './AiChatPanel.vue'
import AdminPanel from './AdminPanel.vue'
import { Options } from '@/model/Options';
import { useRoute } from 'vue-router';
import { applyHiddenTabs, applyHistoricalModeFilter, getInitialRouteTab, shouldShowActiveTabLoading } from '@/utils/tabUtils';
import { routeParamStr } from '@/utils/routeUtils';
import { resolveDisplayName } from '#shared/utils/resolveDisplayName';

interface UserMetricsPayload {
  rows: UserTotals[];
  summary: UserSummary | null;
  requestKey: string;
}
interface SeatsPayload extends Omit<SeatsApiResponse, 'summary'> {
  summary: ReturnType<typeof parseSeatsSummary>;
  requestKey: string;
}

export default defineNuxtComponent({
  name: 'MainComponent',
  components: {
    MetricsViewer,
    BreakdownComponent,
    CopilotChatViewer,
    SeatsAnalysisViewer,
    TeamsComponent,
    ApiResponse,
    AgentModeViewer,
    AgentActivityViewer,
    PullRequestViewer,
    DateRangeSelector,
    UserMetricsViewer,
    MyUsageViewer,
    BillingCreditsViewer,
    BillingSummaryViewer,
    BillingNotConfigured,
    AiChatPanel,
    AdminPanel
  },
  computed: {
    announcementMessage(): string {
      return (this.config?.public?.announcementMessage as string) || '';
    },
    showAnnouncementBanner(): boolean {
      return !!this.announcementMessage && !this.announcementDismissed;
    },
    showActiveTabLoading(): boolean {
      return shouldShowActiveTabLoading({
        tab: this.tab,
        signInRequired: this.signInRequired,
        metricsReady: this.metricsReady,
        seatsReady: this.seatsReady,
        userMetricsReady: this.userMetricsReady,
      });
    },
  },
  methods: {
    dismissAnnouncement() {
      this.announcementDismissed = true;
      if (import.meta.client) {
        try {
          sessionStorage.setItem('announcementDismissed', this.announcementMessage);
        } catch { /* sessionStorage unavailable */ }
      }
    },
    logout() {
      const { clear } = useUserSession()
      this.metrics = [];
      this.seatsFetch.clear();
      this.userMetricsFetch.clear();
      clear();
    },
    async onAdminSynced() {
      // Re-fetch data range bounds, then reload metrics for the current range.
      await this.fetchDataRange();
      await this.fetchMetrics();
      if (this.signInRequired) return;
      await this.fetchUserMetrics();
    },
    getDisplayTabName(itemName: string): string {
      return itemName;
    },
    async handleDateRangeChange(newDateRange: { 
      since?: string; 
      until?: string; 
      description: string;
      excludeHolidays?: boolean;
    }) {
      this.dateRangeDescription = newDateRange.description;
      this.dateRange = {
        since: newDateRange.since,
        until: newDateRange.until
      };

      // Store holiday options
      this.holidayOptions = {
        excludeHolidays: newDateRange.excludeHolidays ?? false,
      };

      await this.fetchMetrics();

      // Re-fetch user metrics with updated date range
      if (this.signInRequired) return;
      await this.fetchUserMetrics();
    },
    async fetchUserMetrics() {
      this.userMetricsReady = false;
      this.userMetricsLoadError = undefined;
      const { execute: executeUserMetrics, error: userMetricsError } = this.userMetricsFetch;
      await executeUserMetrics();
      if (userMetricsError.value) {
        const status = userMetricsError.value.statusCode;
        const label = status === 500 ? '500 Internal Server Error' : status ? `${status} Error` : 'Request failed';
        this.userMetricsLoadError = `${label} — Unable to load user metrics. Please apply the date range to try again.`;
      }
      this.userMetricsReady = true;
    },
    async fetchMetrics() {
      if (this.signInRequired || !this.dateRange.since || !this.dateRange.until || this.isLoading) {
        return;
      }
      this.isLoading = true;
      // Clear previous API errors when making a new request
      this.apiError = undefined;

      try {
        const options = Options.fromRoute(this.route, this.dateRange.since, this.dateRange.until);
        
        // Add holiday options if they're set
        if (this.holidayOptions?.excludeHolidays) {
          options.excludeHolidays = this.holidayOptions.excludeHolidays;
        }
        
        const params = options.toParams();

        const queryString = new URLSearchParams(params).toString();
        const apiUrl = queryString ? `/api/metrics?${queryString}` : '/api/metrics';

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const response = await ($fetch as any)(apiUrl) as MetricsApiResponse;

        this.metrics = response.metrics || [];
        this.originalMetrics = response.usage || [];
        this.reportData = response.reportData || [];
        this.metricsReady = true;

        if (this.metrics.length === 0 && !this.apiError) {
          this.apiError = 'No data returned from API - check if the organization exists and has any activity';
        }

      } catch (error: unknown) {
        this.processError(error as H3Error<{ message?: string }>);
      } finally {
        this.isLoading = false;
      }
    },
    processError(error: H3Error<{ message?: string }>) {
      console.error(error || 'No data returned from API');
      // Check the status code of the error response
      if (error && error.statusCode) {
        switch (error.statusCode) {
          case 401:
            this.apiError = '401 Unauthorized access returned by GitHub API - check if your token in the .env (for local runs). Check PAT token and GitHub permissions.';
            break;
          case 404:
            this.apiError = `404 Not Found - is the ${this.config?.public?.scope || ''} org:"${this.config?.public?.githubOrg || ''}" ent:"${this.config?.public?.githubEnt || ''}" team:"${this.config?.public?.githubTeam}" correct? ${error.message}`;
            break;
          case 422:
            this.apiError = `422 Unprocessable Entity - Is the Copilot Metrics API enabled for the Org/Ent? When changing filters, try adjusting the "from" date.  ${error.message}`;
            break;
          case 500:
            this.apiError = `500 Internal Server Error - most likely a bug in the app. Error: ${error.message}`;
            break;
          case 403: {
            const ghMessage = error?.data?.message || error.message || '';
            this.apiError = `403 Forbidden from GitHub: ${ghMessage}. Common causes: (1) classic PAT missing 'read:org' scope (required for seats and per-user metrics), (2) fine-grained PAT not supported for this endpoint, (3) account lacks org owner / billing manager / Copilot admin role, or (4) PAT not SSO-authorized for this org.`;
            break;
          }
          default:
            this.apiError = `${error.statusCode} Error: ${error.message}`;
            break;
        }
      }
    },
    async fetchSeats() {
      this.seatsReady = false;
      this.seatsLoadError = undefined;
      const { data, error, execute } = this.seatsFetch;
      try {
        await execute();
        if (error.value) {
          const status = error.value.statusCode;
          const label = status === 500 ? '500 Internal Server Error'
            : status === 403 ? '403 Forbidden from GitHub'
              : status ? `${status} Error` : 'Request failed';
          this.seatsLoadError = `${label} — Unable to load seat data. Please try again.`;
        } else if (data.value) {
          this.seatsCurrentPage = data.value.page || this.seatsCurrentPage;
        }
      } catch {
        this.seatsLoadError = 'Unable to load seat data. Please try again.';
      } finally {
        this.seatsReady = true;
      }
    },
    /** Handle page navigation from SeatsAnalysisViewer paginator */
    async handleSeatsPageChange(page: number) {
      // Update setup ref so the reactive query re-evaluates with the new page
      this.seatsCurrentPage = page;
      await this.fetchSeats();
    },
    /** Fetch seats and user-metrics history (DB / historical mode) */
    async fetchHistory() {
      const options = Options.fromRoute(this.route);
      const params  = options.toParams();
      const qs      = new URLSearchParams(params).toString();

      try {
        const [seatsH, userH] = await Promise.all([
          $fetch<SeatHistoryEntry[]>(`/api/seats-history${qs ? '?' + qs : ''}`).catch(() => []),
          $fetch<UserMetricsHistoryEntry[]>(`/api/user-metrics-history${qs ? '?' + qs : ''}`).catch(() => []),
        ]);
        this.seatsHistory        = seatsH;
        this.userMetricsHistory  = userH;
      } catch {
        // history is non-critical — swallow errors
      }
    }
  },

  // eslint-disable-next-line vue/order-in-components -- Preserve the existing mixed-API layout.
  data() {
    return {
      tabItems: ['languages', 'editors', 'copilot chat', 'agent activity', 'pull requests', 'models', 'seat analysis', 'user metrics', 'my usage', 'billing', 'api response'],
      tab: null as string | null,
      dateRangeDescription: 'Over the last 28 days',
      metricsReady: false,
      metrics: [] as Metrics[],
      originalMetrics: [] as CopilotMetrics[],
      reportData: [] as ReportDayTotals[],
      seatsReady: false,
      seatsLoadError: undefined as string | undefined,
      seatsPerPage:     300,
      seatsHistory:     [] as SeatHistoryEntry[],
      userMetricsReady: false,
      userMetricsLoadError: undefined as string | undefined,
      userMetricsHistory: [] as UserMetricsHistoryEntry[],
      apiError: undefined as string | undefined,
      announcementDismissed: false,
      showDateRange: false,
      showAdminPanel: false,
      billingEnabled: true,
      isUsageAdmin: true,
      config: null as ReturnType<typeof useRuntimeConfig> | null,
      holidayOptions: {
        excludeHolidays: false,
      }
    }
  },
  // eslint-disable-next-line vue/order-in-components -- Preserve the existing mixed-API layout.
  created() {
    this.tabItems.unshift(this.getDisplayTabName(this.itemName));
    
    this.config = useRuntimeConfig();

    // Restore prior dismissal of the announcement banner (per-tab session),
    // keyed on the exact message so a new announcement re-appears.
    if (import.meta.client && this.announcementMessage) {
      try {
        const dismissed = sessionStorage.getItem('announcementDismissed');
        if (dismissed === this.announcementMessage) {
          this.announcementDismissed = true;
        }
      } catch { /* sessionStorage unavailable */ }
    }

    // Add teams tab for organization/enterprise to allow team comparison
    if (this.itemName === 'organization' || this.itemName === 'enterprise') {
      this.tabItems.splice(1, 0, 'teams'); // Insert after the first tab
    }

    // "My Usage" requires a logged-in user (server filters by session.user.login),
    // so hide it when authentication is not configured — unless we're in mock
    // mode, where the server falls back to a fixture user so the tab is
    // discoverable during local dev / Playwright runs.
    const isMocked = this.config.public.isDataMocked === true
      || String(this.config.public.isDataMocked) === 'true';
    const authRequired = this.config.public.requireAuth
      || this.config.public.usingGithubAuth
      || this.config.public.isPublicApp
      || !!this.config.public.authProviders;
    if (!authRequired && !isMocked) {
      this.tabItems = this.tabItems.filter(t => t !== 'my usage');
    }

    // Strip the "billing" tab unconditionally here; mounted() re-adds it after
    // probing /api/auth/usage-admin. The probe decides whether to show:
    //   - the real BillingCreditsViewer (admin + NUXT_GITHUB_BILLING_TOKEN set)
    //   - the BillingNotConfigured placeholder (anyone, when token unset)
    //   - nothing (non-admin in a configured deployment)
    this.tabItems = this.tabItems.filter(t => t !== 'billing');

    // Auto-hide teams tab when historical mode is disabled (team metrics require DB)
    this.tabItems = applyHistoricalModeFilter(this.tabItems, this.config.public.enableHistoricalMode as boolean | string);

    // Filter out hidden tabs based on NUXT_PUBLIC_HIDDEN_TABS environment variable
    this.tabItems = applyHiddenTabs(this.tabItems, this.config.public.hiddenTabs as string);

    const initialRouteTab = getInitialRouteTab(this.tabItems, this.route?.params || {});
    if (initialRouteTab) this.tab = initialRouteTab;
  },
  // eslint-disable-next-line vue/order-in-components -- Preserve the existing mixed-API layout.
  async mounted() {
    // Probe the admin gate AND billing-token-configured flag. The endpoint never
    // throws — returns {isUsageAdmin:false} when no session is present or the user
    // isn't on the allowlist, and {billingEnabled:false} when the deployment has
    // not configured NUXT_GITHUB_BILLING_TOKEN.
    //
    // Tab visibility:
    //   - billingEnabled === false  → show tab to everyone (renders a
    //     BillingNotConfigured placeholder explaining how to enable the
    //     feature). This is a discoverability aid for operators of the
    //     dashboard who otherwise wouldn't know the tab exists.
    //   - billingEnabled === true   → admin-only (existing behavior); the tab
    //     renders the real BillingCreditsViewer.
    try {
      const probe = await $fetch<{ isUsageAdmin: boolean; billingEnabled?: boolean }>('/api/auth/usage-admin');
      this.billingEnabled = probe?.billingEnabled !== false;
      this.isUsageAdmin = !!probe?.isUsageAdmin;
      const shouldShowBilling = !this.billingEnabled || !!probe?.isUsageAdmin || String(this.config?.public.billingSummaryForAll) === 'true';
      if (shouldShowBilling && !this.tabItems.includes('billing')) {
        // Insert just before 'api response' (or at the end if that tab is hidden)
        const apiIdx = this.tabItems.indexOf('api response');
        if (apiIdx >= 0) this.tabItems.splice(apiIdx, 0, 'billing');
        else this.tabItems.push('billing');
        // Re-apply hidden-tabs filter so NUXT_PUBLIC_HIDDEN_TABS still wins
        this.tabItems = applyHiddenTabs(this.tabItems, (this.config!.public.hiddenTabs as string));
      }
    } catch {
      // Probe failures are non-fatal — just leave Billing hidden.
    }
    // React to client-side navigation between /reportsto/ URLs
    this.$watch(() => (this.route as ReturnType<typeof useRoute>).params.upn, (newUpn: string | string[] | undefined) => {
      if (newUpn && this.tabItems.includes('teams')) {
        this.tab = 'teams';
      }
    });
    this.$watch(() => (this.route as ReturnType<typeof useRoute>).params.team, (newTeam: string | string[] | undefined) => {
      if (newTeam && this.tabItems.includes('team')) {
        this.tab = 'team';
      }
    });

    // Re-run fetchMetrics when ?users= changes (after TeamsComponent resolves logins
    // and encodes them into the URL — MetricsViewer needs to re-fetch with the new scope).
    this.$watch(() => (this.route as ReturnType<typeof useRoute>).query.users, () => {
      if ((this.route as ReturnType<typeof useRoute>).params.upn) {
        this.fetchMetrics();
      }
    });

    // Load initial data
    try {

      await this.fetchMetrics();

      if (!this.signInRequired) {
        await this.fetchSeats();

        await this.fetchUserMetrics();

        // Fetch history data if historical mode is enabled
        const config = useRuntimeConfig();
        if (config.public.enableHistoricalMode) {
          await this.fetchHistory();
        }
      }

    } catch (error) {
      console.error('Error loading initial data:', error);
    }
  },
  // eslint-disable-next-line vue/order-in-components -- Preserve the existing mixed-API layout.
  async setup() {
    const themeState = useState('app-theme', () => 'light');
    const isDark = computed(() => themeState.value === 'dark');
    function toggleTheme() {
      const next = isDark.value ? 'light' : 'dark';
      themeState.value = next;
      if (import.meta.client) localStorage.setItem('copilot-metrics-theme', next);
    }

    const { loggedIn, user } = useUserSession()
    const config = useRuntimeConfig();

    // requireAuth: new NUXT_PUBLIC_REQUIRE_AUTH flag; falls back to usingGithubAuth for backwards compat
    const isAuthRequired = computed(() => config.public.requireAuth || config.public.usingGithubAuth || config.public.isPublicApp || !!config.public.authProviders);
    const showLogoutButton = computed(() => isAuthRequired.value && loggedIn.value);
    const showAuthInfoDialog = ref(false);

    // Base URL for auth provider links — respects NUXT_APP_BASE_URL for sub-path deployments
    const appBaseURL = useAppBaseURL();

    const PROVIDER_META: Record<string, { label: string; icon: string }> = {
      github: { label: 'GitHub', icon: 'mdi-github' },
      google: { label: 'Google', icon: 'mdi-google' },
      microsoft: { label: 'Microsoft', icon: 'mdi-microsoft' },
      auth0: { label: 'Auth0', icon: 'mdi-lock-check' },
      keycloak: { label: 'Keycloak', icon: 'mdi-key-chain' },
    };

    // Active providers derived from NUXT_PUBLIC_AUTH_PROVIDERS; falls back to "github" when usingGithubAuth
    const activeProviders = computed(() => {
      const raw = config.public.authProviders
        || ((config.public.usingGithubAuth || config.public.isPublicApp) ? 'github' : '');
      return raw
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
        .map(id => ({ id, ...(PROVIDER_META[id] ?? { label: id, icon: 'mdi-login' }) }));
    });

    const mockedDataMessage = computed(() => config.public.isDataMocked ? 'Using mock data - see README if unintended' : '');
    const dateRange = ref({ since: undefined as string | undefined, until: undefined as string | undefined });
    const isLoading = ref(false);
    const route = ref(useRoute());
    const seatsCurrentPage = ref(1);

    const itemName = computed(() =>
      route.value.params.team ? 'team' : (config.public.scope as string)
    );
    const teamName = computed(() => routeParamStr(route.value.params, 'team'));
    const reportsToName = computed<string>(() => {
      const upn = routeParamStr(route.value.params, 'upn');
      if (!upn) return '';
      // Prefer the human-readable label passed as ?name=, fall back to the UPN
      return (route.value.query.name as string) || upn;
    });
    const isMockMode = computed(() =>
      !!config.public.isDataMocked ||
      route.value.query.mock === 'true' || route.value.query.mock === '1'
    );
    const orgLabel = computed(() =>
      routeParamStr(route.value.params, 'org') ||
      routeParamStr(route.value.params, 'ent') ||
      (isMockMode.value ? 'octodemo' : (config.public.githubOrg || config.public.githubEnt || ''))
    );
    const parentUrl = computed<string | null>(() => {
      const org = routeParamStr(route.value.params, 'org');
      const ent = routeParamStr(route.value.params, 'ent');
      const team = routeParamStr(route.value.params, 'team');
      const upn = routeParamStr(route.value.params, 'upn');
      if (org && team) return `/orgs/${org}`;
      if (ent && team) return `/enterprises/${ent}`;
      if (org && upn) return `/orgs/${org}`;
      if (ent && upn) return `/enterprises/${ent}`;
      return null;
    });
    const displayName = computed(() => resolveDisplayName({
      urlOrg: routeParamStr(route.value.params, 'org'),
      urlEnt: routeParamStr(route.value.params, 'ent'),
      isMockMode: isMockMode.value,
      configOrg: config.public.githubOrg as string,
      configEnt: config.public.githubEnt as string,
      configScope: config.public.scope as string,
      teamName: teamName.value,
    }));

    const signInRequired = computed(() => {
      return isAuthRequired.value && !loggedIn.value;
    });

    const seatsQuery = computed(() => {
      const options = Options.fromRoute(route.value);
      return { ...options.toParams(), page: String(seatsCurrentPage.value), per_page: '300' };
    });
    const seatsFetch = useFetch<SeatsPayload>('/api/seats', {
      server: true,
      immediate: !signInRequired.value,
      query: seatsQuery,
      onResponse({ response, request }) {
        if (!response.ok) return;
        const payload = response._data as SeatsApiResponse;
        let summary: ReturnType<typeof parseSeatsSummary> = null;
        try {
          summary = parseSeatsSummary(payload.summary);
          if (!summary) console.warn('Scope-wide seat summary unavailable');
        } catch {
          console.warn('Invalid anonymous seat summary; scope-wide KPIs unavailable');
        }
        response._data = { ...payload, summary, requestKey: kpiResponseKey(request) } satisfies SeatsPayload;
      },
    });
    const currentSeats = computed(() => signInRequired.value ? null : currentKpiResponse(seatsFetch.data.value, seatsFetch.status.value, seatsQuery.value));
    const seats = computed<Seat[]>(() => currentSeats.value?.seats ?? []);
    const seatsSummary = computed(() => currentSeats.value?.summary ?? null);
    const seatsTotalCount = computed(() => currentSeats.value?.total_seats ?? 0);
    const seatsTotalPages = computed(() => currentSeats.value?.total_pages ?? 1);

    /** Scope + org/ent params forwarded to history endpoints and user-trend API */
    const seatsQueryParams = computed(() => {
      const options = Options.fromRoute(route.value);
      const p = options.toParams();
      // Only forward identity params, not pagination
      const { since: _s, until: _u, ...rest } = p;
      return rest;
    });

    const myUsageQueryParams = computed(() => {
      const options = Options.fromRoute(route.value, dateRange.value.since, dateRange.value.until);
      return options.toParams();
    });

    const userMetricsQuery = computed(() => {
      const options = Options.fromRoute(route.value, dateRange.value.since, dateRange.value.until);
      return options.toParams();
    });
    const requestFetch = useRequestFetch();
    const userMetricsFetch = useFetch<UserMetricsPayload>('/api/user-metrics', {
      server: true,
      immediate: false,
      query: userMetricsQuery,
      async onResponse({ response, request }) {
        if (!response.ok) return;
        if (!Array.isArray(response._data)) throw createError({ statusCode: 502, statusMessage: 'Invalid user metrics response' });
        const rows = response._data as UserTotals[];
        // The API pages users (bounded server memory); the dashboard needs the full roster.
        rows.push(...await fetchRemainingUserPages<UserTotals>(
          response.headers, userMetricsQuery.value,
          query => requestFetch<UserTotals[]>('/api/user-metrics', { query }),
        ));
        let summary: UserSummary | null = null;
        try {
          summary = parseUserSummaryHeader(response.headers.get(USER_SUMMARY_HEADER));
          if (!summary) console.warn('Scope-wide user summary unavailable');
        } catch {
          console.warn('Invalid anonymous user summary; scope-wide KPIs unavailable');
        }
        response._data = {
          rows, summary, requestKey: kpiResponseKey(request),
        } satisfies UserMetricsPayload;
      },
    });
    const currentUsers = computed(() => signInRequired.value ? null : currentKpiResponse(userMetricsFetch.data.value, userMetricsFetch.status.value, userMetricsQuery.value));
    const userMetrics = computed(() => currentUsers.value?.rows ?? []);
    const userSummary = computed(() => currentUsers.value?.summary ?? null);

    /** Available data range for the current scope — used to clamp the date picker. */
    const dataRange = ref<{ earliest: string; latest: string; mode: string } | null>(null);
    const fetchDataRange = async () => {
      try {
        const options = Options.fromRoute(route.value);
        const params = options.toParams();
        // Only forward identity params (no since/until)
        const { since: _s, until: _u, ...identity } = params;
        const qs = new URLSearchParams(identity).toString();
        dataRange.value = await $fetch<{ earliest: string; latest: string; mode: string }>(
          `/api/data-range${qs ? '?' + qs : ''}`
        );
      } catch (err) {
        console.warn('Failed to fetch /api/data-range, falling back to client defaults:', err);
        dataRange.value = null;
      }
    };
    if (!signInRequired.value) {
      // Fire & forget — DateRangeSelector handles the late-arriving bounds via watch.
      fetchDataRange();
    }

    const aiQueryParams = computed(() => {
      const options = Options.fromRoute(route.value, dateRange.value.since, dateRange.value.until);
      return options.toParams();
    });

    const entraEnabled = computed(() =>
      config.public.isDataMocked || !!config.public.entraClientId
    );
    const sessionEmail = computed(() => {
      if (!user.value) return '';
      // GitHub OAuth stores email separately; Microsoft OAuth stores email as login
      return (user.value as unknown as Record<string, unknown>).email as string
        || (user.value.login && user.value.login.includes('@') ? user.value.login : '')
        || '';
    });

    /** Identity-only params (scope/org/ent/team) used by the admin panel. */
    const adminQueryParams = computed<Record<string, string>>(() => {
      const options = Options.fromRoute(route.value);
      const p = options.toParams();
      const { since: _s, until: _u, ...identity } = p;
      return identity;
    });

    return {
      isDark,
      toggleTheme,
      showLogoutButton,
      isAuthRequired,
      showAuthInfoDialog,
      activeProviders,
      appBaseURL,
      mockedDataMessage,
      itemName,
      displayName,
      teamName,
      reportsToName,
      orgLabel,
      parentUrl,
      signInRequired,
      user,
      seatsFetch,
      userMetricsFetch,
      seats,
      seatsSummary,
      seatsTotalCount,
      seatsTotalPages,
      userMetrics,
      userSummary,
      dateRange,
      isLoading,
      route,
      seatsCurrentPage,
      seatsQueryParams,
      myUsageQueryParams,
      aiQueryParams,
      entraEnabled,
      sessionEmail,
      dataRange,
      adminQueryParams,
      fetchDataRange,
    };
  },
})
</script>

<style scoped>
.toolbar-title {
  white-space: nowrap;
  overflow: visible;
  text-overflow: clip;

}

.error-message {
  color: red;
}

.logout-button {
  margin-left: auto;
}

.github-login-container {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
  margin-top: 20px;
}

.github-login-button {
  display: flex;
  align-items: center;
  background-color: #24292e;
  color: white;
  padding: 10px 20px;
  border-radius: 5px;
  text-decoration: none;
  font-weight: bold;
  font-size: 14px;
}

.github-login-button:hover {
  background-color: #444d56;
}

.github-login-button v-icon {
  margin-right: 8px;
}

.user-info {
  display: flex;
  align-items: center;
}

.user-avatar {
  margin-right: 8px;
  margin-left: 8px;
  border: 2px solid white;
}

.organization-info {
  background-color: #f5f5f5;
  border-left: 4px solid #1976d2;
}
</style>