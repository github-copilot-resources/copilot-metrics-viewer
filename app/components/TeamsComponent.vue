<template>
  <div style="position: relative;">
    <!-- Loading overlay while fetching team metrics -->
    <v-overlay
      :model-value="isLoading || entraOrgLoading"
      contained
      persistent
      class="align-center justify-center"
    >
      <v-progress-circular indeterminate color="primary" size="48" />
    </v-overlay>

    <!-- Description card (matches org style) -->
    <v-card variant="outlined" class="mx-4 mt-3 mb-1 pa-3" density="compact">
      <div class="d-flex flex-wrap align-start gap-2 text-body-2">
        <div style="flex: 1; min-width: 250px;">
          <div class="font-weight-bold text-body-1 mb-1">🏢 Teams Dashboard</div>
          <div class="text-medium-emphasis">
            Compare Copilot usage across teams. Select <strong>one team</strong> for a full deep-dive view with charts and per-user metrics, or <strong>multiple teams</strong> to compare them side by side.
          </div>
        </div>
      </div>
    </v-card>

    <v-alert type="info" variant="tonal" density="compact" class="mx-4 mb-1">
      <strong>Current-membership view:</strong> All days are filtered to today's team members, not membership on each activity day.
      Historical team changes can affect attribution; overlapping teams must not be summed into organization totals.
      GitHub's historical team recipe requires daily user-teams joins and excludes teams with fewer than 5 seated users.
      <a href="https://docs.github.com/en/copilot/reference/copilot-usage-metrics/team-level-metrics" target="_blank" rel="noopener">Team-level metrics guidance</a>
    </v-alert>

    <!-- Rate limit warning when not using historical/DB mode -->
    <v-alert
      v-if="!isHistoricalMode"
      type="warning"
      variant="tonal"
      density="compact"
      class="mx-4 mb-1"
      closable
    >
      <strong>Performance notice:</strong> Team metrics are computed by fetching enterprise-wide user data and filtering by team membership.
      Each team selection triggers a full user-metrics download, which may hit GitHub API rate limits with frequent use.
      For production use, enable <strong>historical mode</strong> (set <code>DATABASE_URL</code>) to cache data in the database and avoid repeated API calls.
    </v-alert>

    <!-- Team selector -->
    <v-card variant="outlined" class="mx-4 mb-2 pa-3" density="compact">
      <!-- Organization dropdown (enterprise scope) -->
      <div v-if="scopeType === 'enterprise'" class="mb-2">
        <v-autocomplete
          v-model="selectedOrg"
          :items="availableOrgs"
          item-value="login"
          item-title="name"
          label="Filter by organization (optional)"
          clearable
          variant="outlined"
          density="compact"
          :menu-props="{
            maxHeight: 360,
            scrim: false,
            offset: 8
          }"
          :hint="isFullGhec ? 'Select an org to browse its teams, or leave blank for enterprise-level teams' : 'No organizations found for this enterprise'"
          persistent-hint
          :disabled="!isFullGhec"
          prepend-inner-icon="mdi-domain"
        >
          <template #item="{ props, item }">
            <v-list-item v-bind="props" :title="item.raw.name" :subtitle="item.raw.login" />
          </template>
          <template v-if="selectedOrg" #append-inner>
            <v-tooltip text="Switch to org view" location="top">
              <template #activator="{ props: tooltipProps }">
                <v-btn
                  v-bind="tooltipProps"
                  :to="`/orgs/${selectedOrg}`"
                  icon="mdi-open-in-new"
                  aria-label="Switch to organization view"
                  variant="text"
                  size="small"
                  density="compact"
                />
              </template>
            </v-tooltip>
          </template>
        </v-autocomplete>
      </div>
      <div class="d-flex align-start gap-2">
        <v-autocomplete
          v-model="selectedTeams"
          :items="availableTeams"
          item-value="slug"
          item-title="name"
          label="Search and select teams"
          multiple
          chips
          clearable
          variant="outlined"
          density="compact"
          :menu-props="{
            maxHeight: 360,
            scrim: false,
            closeOnContentClick: false,
            offset: 8
          }"
          :hint="`Type to filter · 1 team = deep dive · 2+ teams = comparison`"
          persistent-hint
          class="flex-grow-1"
        >
          <template #item="{ props, item }">
            <v-list-item v-bind="props" :title="item.raw.name" :subtitle="item.raw.description" />
          </template>
          <template #chip="{ props, item }">
            <v-chip v-bind="props" class="select-chip" :text="item.raw.name" closable />
          </template>
        </v-autocomplete>
        <div class="d-flex align-center gap-4 flex-shrink-0 mt-1 ml-2">
          <v-chip v-if="singleTeamMode" color="primary" size="small" prepend-icon="mdi-view-dashboard">Deep Dive</v-chip>
          <v-chip v-else-if="comparisonMode" color="secondary" size="small" prepend-icon="mdi-compare">Comparison</v-chip>
          <v-chip v-else-if="entraOnlyMode" color="indigo" size="small" prepend-icon="mdi-account-supervisor-outline">Org Filter</v-chip>
          <v-btn v-if="selectedTeams.length > 0" variant="outlined" size="small" class="ml-2" @click="clearSelection">Clear All</v-btn>
        </div>
      </div>

      <!-- Entra ID manager filter (shown when entraEnabled) -->
      <div v-if="entraEnabled" class="mt-3 pt-3" style="border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity))">
        <div class="text-caption text-medium-emphasis mb-2">Or filter by reporting hierarchy</div>
        <ReportsToFilter :user-metrics="allUserMetrics" :initial-upn="resolvedInitialUpn" @select="onEntraSelect" />
      </div>
    </v-card>

    <!-- ═══════════════════════════════════════════════ SINGLE TEAM DEEP DIVE + ENTRA FILTER -->
    <div v-if="singleTeamMode || entraOnlyMode">
      <!-- Team header — single team mode -->
      <v-container v-if="singleTeamMode" fluid class="px-4 pb-0">
        <v-row dense>
          <v-col v-for="card in comparisonSummaryCards" :key="card.teamName" cols="12" sm="6" md="4" lg="3">
            <v-card elevation="3" class="pa-3" :style="`border-left: 4px solid ${card.color.border}`">
              <div class="d-flex align-center gap-2 mb-1">
                <v-icon size="18" :color="card.color.border">mdi-account-group</v-icon>
                <span class="text-subtitle-2 font-weight-medium">{{ card.teamName }}</span>
                <v-spacer />
                <v-btn
                  variant="text"
                  size="x-small"
                  icon
                  title="Deselect team"
                  aria-label="Deselect team"
                  @click="selectedTeams = []"
                >
                  <v-icon size="14">mdi-close</v-icon>
                </v-btn>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Active Users (period)</span>
                <span class="font-weight-medium">{{ isUsageAdmin !== false && singleTeamUserMetrics.length ? `${singleTeamUserMetrics.filter(u => u.total_active_days > 0).length} / ${singleTeamUserMetrics.length}` : card.activeUsers }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Acceptance Rate</span>
                <span class="font-weight-medium">{{ card.acceptanceRate }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Interactions</span>
                <span class="font-weight-medium">{{ card.totalInteractions.toLocaleString() }}</span>
              </div>
              <div class="d-flex align-center justify-space-between mt-2">
                <div class="text-caption text-medium-emphasis">{{ dateRangeDesc }}</div>
                <v-btn
                  :to="getTeamDetailUrl(card.slug)"
                  variant="outlined"
                  size="small"
                  append-icon="mdi-open-in-new"
                  :aria-label="`Navigate to detailed metrics for ${card.teamName}`"
                >VIEW TEAM</v-btn>
              </div>
            </v-card>
          </v-col>
        </v-row>
      </v-container>

      <!-- Entra hierarchy card (styled like team summary card) -->
      <v-container v-else-if="entraOnlyMode" fluid class="px-4 pb-0">
        <v-row dense>
          <v-col cols="12" sm="6" md="4" lg="3">
            <v-card elevation="3" class="pa-3" style="border-left: 4px solid #5c6bc0">
              <div class="d-flex align-center gap-2 mb-1">
                <v-icon size="18" color="indigo">mdi-account-supervisor-outline</v-icon>
                <span class="text-subtitle-2 font-weight-medium">Reports to {{ entraFilterLabel }}</span>
                <v-spacer />
                <v-btn
                  variant="text"
                  size="x-small"
                  icon
                  title="Clear filter"
                  aria-label="Clear reporting hierarchy filter"
                  @click="onEntraSelect([], '', undefined)"
                >
                  <v-icon size="14">mdi-close</v-icon>
                </v-btn>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Members in hierarchy</span>
                <span class="font-weight-medium">{{ sortedUserMetrics.length }}</span>
              </div>
              <div class="d-flex align-center justify-space-between mt-2">
                <div class="text-caption text-medium-emphasis">{{ dateRangeDesc }}</div>
                <v-btn
                  v-if="getReportsToUrl()"
                  :to="getReportsToUrl()"
                  variant="outlined"
                  size="small"
                  append-icon="mdi-open-in-new"
                  :aria-label="`Navigate to full dashboard for ${entraFilterLabel}`"
                >VIEW</v-btn>
              </div>
            </v-card>
          </v-col>
        </v-row>
        <v-alert type="info" variant="tonal" density="compact" class="mt-2 text-caption">
          Charts show organisation-wide metrics. User table is filtered to the selected hierarchy.
        </v-alert>
      </v-container>

      <!-- KPI Tiles -->
      <div class="tiles-container">
        <v-card v-for="tile in singleTeamKPIs" :key="tile.label" elevation="4" color="surface" variant="elevated" class="my-2">
          <v-card-item>
            <div class="tiles-text">
              <div class="spacing-10" />
              <v-tooltip location="bottom start" open-on-hover open-delay="200" close-delay="200">
                <template #activator="{ props: tip }">
                  <div v-bind="tip" class="text-h6 mb-1">{{ tile.label }}</div>
                </template>
                <v-card class="pa-3 metric-tooltip"><span class="tooltip-text">{{ tile.tooltip }}</span></v-card>
              </v-tooltip>
              <div class="text-caption text-medium-emphasis">{{ tile.subtitle }}</div>
              <p :class="`kpi-value mt-1 text-${tile.color}`">{{ tile.value }}</p>
            </div>
          </v-card-item>
        </v-card>
      </div>

      <!-- Column toggle + Charts -->
      <v-container :fluid="chartColumns === 'full'" :class="['elevation-2 mt-1 mb-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
        <!-- AI contribution + on-demand pull requests (single team) -->
        <v-row v-if="!entraOnlyMode" class="mb-1">
          <v-col cols="12">
            <TeamAiScorecards :teams="comparisonTeams" />
          </v-col>
          <v-col cols="12">
            <TeamAiLocTrend :teams="comparisonTeams" />
          </v-col>
          <v-col cols="12">
            <TeamPrWeekly :params="singleTeamPrParams" :team-name="singleTeamName" @metrics="setTeamPrMetrics(selectedTeams[0]!, $event)" />
          </v-col>
        </v-row>
        <div class="d-flex justify-end mb-3">
          <v-btn-toggle v-model="chartColumns" density="compact" variant="outlined" mandatory>
            <v-btn value="1" size="small" title="Single column" aria-label="Single column layout" :aria-pressed="chartColumns === '1'"><v-icon size="18">mdi-view-agenda</v-icon></v-btn>
            <v-btn value="2" size="small" title="Two columns" aria-label="Two column layout" :aria-pressed="chartColumns === '2'"><v-icon size="18">mdi-view-grid</v-icon></v-btn>
            <v-btn value="full" size="small" title="Full width" aria-label="Full width layout" :aria-pressed="chartColumns === 'full'"><v-icon size="18">mdi-fullscreen</v-icon></v-btn>
          </v-btn-toggle>
        </div>

        <!-- Row 1: Acceptance Rate | Active Users time series -->
        <v-row>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Acceptance Rate (%)</v-card-title>
              <div style="height:220px">
                <LineChart :data="singleTeamAcceptanceRateData" :options="compactLineOptions" />
              </div>
            </v-card>
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Active Users</v-card-title>
              <div style="height:220px">
                <LineChart :data="singleTeamActiveUsersData" :options="compactLineOptions" />
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- Row 2: Language Distribution | Editor Usage -->
        <v-row class="mt-2">
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Language Distribution</v-card-title>
              <div v-if="(singleTeamLangDonutData.labels?.length ?? 0) > 0" style="height:260px">
                <Doughnut :data="singleTeamLangDonutData" :options="donutOptions" />
              </div>
              <div v-else class="text-center text-medium-emphasis py-8">
                <v-icon size="40" color="grey-lighten-1">mdi-code-braces</v-icon>
                <p class="mt-2 text-body-2">No language data available</p>
              </div>
            </v-card>
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Editor Usage</v-card-title>
              <div v-if="(singleTeamEditorBarData.labels?.length ?? 0) > 0" style="height:260px">
                <BarChart :data="singleTeamEditorBarData" :options="horizontalBarOptions" />
              </div>
              <div v-else class="text-center text-medium-emphasis py-8">
                <v-icon size="40" color="grey-lighten-1">mdi-code-tags</v-icon>
                <p class="mt-2 text-body-2">No editor data available</p>
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- Row 2.5: Feature Usage Over Time (full-width) -->
        <v-row v-if="singleTeamFeatureUsageData.datasets.length" class="mt-2">
          <v-col cols="12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Feature Usage Over Time</v-card-title>
              <div style="height:220px">
                <LineChart :data="singleTeamFeatureUsageData" :options="compactLineOptions" />
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- Row 3: Top Models | Language Acceptance Rate table -->
        <v-row class="mt-2">
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3 mb-2">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Top Models by Interactions</v-card-title>
              <div v-if="(singleTeamModelsData.labels?.length ?? 0) > 0" style="height:260px">
                <BarChart :data="singleTeamModelsData" :options="horizontalBarOptions" />
              </div>
              <div v-else class="text-center text-medium-emphasis py-6">
                <v-icon size="40" color="grey-lighten-1">mdi-robot</v-icon>
                <p class="mt-2 text-body-2">No model data available (requires new Copilot API)</p>
              </div>
            </v-card>
            <v-card v-if="singleTeamModelUsageOverTimeData.datasets.length" class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Model Usage Over Time</v-card-title>
              <div style="height:220px">
                <LineChart :data="singleTeamModelUsageOverTimeData" :options="compactLineOptions" />
              </div>
            </v-card>
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Language Acceptance Rates</v-card-title>
              <v-table v-if="topLanguages.length" density="compact" class="lang-rate-table">
                <thead>
                  <tr>
                    <th>Language</th>
                    <th class="text-right">Generated</th>
                    <th class="text-right">Acceptance</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in topLanguages" :key="row.language">
                    <td>{{ row.language }}</td>
                    <td class="text-right">{{ row.suggestions.toLocaleString() }}</td>
                    <td class="text-right">{{ row.rate.toFixed(1) }}%</td>
                  </tr>
                </tbody>
              </v-table>
              <div v-else class="text-center text-medium-emphasis py-8">
                <p class="text-body-2">No language data available</p>
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- User Metrics Table -->
        <v-row class="mt-2">
          <v-col cols="12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-1">User Activity</v-card-title>
              <v-card-subtitle v-if="!userMetricsError" class="pb-2 text-caption">Based on latest sync period · sorted by interactions</v-card-subtitle>
              <v-card-subtitle v-else class="pb-2 text-warning text-caption">
                <v-icon size="16" color="warning" class="mr-1">mdi-alert-circle-outline</v-icon>
                {{ userMetricsError }}
              </v-card-subtitle>
              <v-alert
                v-if="isUsageAdmin === false"
                type="info"
                variant="tonal"
                density="compact"
                class="mx-3 mb-2"
              >
                Per-user breakdowns are restricted to admins on
                <code>NUXT_USAGE_ADMINS</code>. You see only your own row.
                Team-level aggregate charts above include the whole team.
              </v-alert>
              <v-progress-linear v-if="userMetricsLoading" indeterminate color="primary" class="mb-2" />
              <v-table v-if="sortedUserMetrics.length" density="compact">
                <thead>
                  <tr>
                    <th>User</th>
                    <th class="text-right">Active Days</th>
                    <th class="text-right">Interactions</th>
                    <th class="text-right">Code Generated</th>
                    <th class="text-right">Acceptance Rate</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="user in sortedUserMetrics" :key="user.login">
                    <td>
                      <span class="font-weight-medium" :class="user.total_active_days === 0 ? 'text-medium-emphasis' : ''">{{ user.login }}</span>
                      <v-chip v-if="user.total_active_days === 0" size="x-small" variant="tonal" color="warning" class="ml-2">inactive</v-chip>
                    </td>
                    <td class="text-right">{{ user.total_active_days }}</td>
                    <td class="text-right">{{ user.user_initiated_interaction_count.toLocaleString() }}</td>
                    <td class="text-right">{{ user.code_generation_activity_count.toLocaleString() }}</td>
                    <td class="text-right">
                      {{ user.code_generation_activity_count
                        ? ((user.code_acceptance_activity_count / user.code_generation_activity_count) * 100).toFixed(1) + '%'
                        : '—' }}
                    </td>
                  </tr>
                </tbody>
              </v-table>
              <div v-else-if="!userMetricsLoading && !userMetricsError" class="text-center text-medium-emphasis py-6">
                <v-icon size="40" color="grey-lighten-1">mdi-account-outline</v-icon>
                <p class="mt-2 text-body-2">No user data available</p>
              </div>
            </v-card>
          </v-col>
        </v-row>
      </v-container>
    </div>

    <!-- ═══════════════════════════════════════════════ COMPARISON MODE (2+ teams) -->
    <div v-else-if="comparisonMode">
      <!-- Per-team summary cards -->
      <v-container fluid class="px-4 pb-0">
        <v-row dense>
          <v-col v-for="card in comparisonSummaryCards" :key="card.teamName" cols="12" sm="6" md="4" lg="3">
            <v-card elevation="3" class="pa-3" :style="`border-left: 4px solid ${card.color.border}`">
              <div class="d-flex align-center gap-2 mb-1">
                <v-icon size="18" :color="card.color.border">mdi-account-group</v-icon>
                <span class="text-subtitle-2 font-weight-medium">{{ card.teamName }}</span>
                <v-spacer />
                <v-btn
                  variant="text"
                  size="x-small"
                  icon
                  :title="`Remove ${card.teamName}`"
                  :aria-label="`Remove ${card.teamName}`"
                  @click="selectedTeams = selectedTeams.filter(s => s !== card.slug)"
                >
                  <v-icon size="14">mdi-close</v-icon>
                </v-btn>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Active Users</span>
                <span class="font-weight-medium">{{ card.activeUsers }} ({{ card.activeUsersPct }})</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Copilot Adoption</span>
                <span class="font-weight-medium">{{ card.copilotAdoptionPct }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Agent Adoption</span>
                <span class="font-weight-medium">{{ card.agentAdoptionPct }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>CLI Adoption</span>
                <span class="font-weight-medium">{{ card.cliAdoptionPct }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Agent share of Copilot-added LOC</span>
                <span class="font-weight-medium">{{ card.aiLocPct }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Acceptance Rate</span>
                <span class="font-weight-medium">{{ card.acceptanceRate }}</span>
              </div>
              <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                <span>Interactions</span>
                <span class="font-weight-medium">{{ card.totalInteractions.toLocaleString() }}</span>
              </div>
              <div class="text-caption text-disabled mt-1">{{ card.memberCount || '—' }} members</div>
            </v-card>
          </v-col>
        </v-row>
        <v-row dense>
          <v-col v-for="team in comparisonTeams" :key="team.slug" cols="12" sm="6" md="4" lg="3">
            <v-card elevation="3" class="pa-4 text-center" data-testid="team-pr-merged-card" :style="`border-top: 4px solid ${team.color}`">
              <div class="text-subtitle-2">{{ team.teamName }}</div>
              <div class="text-h6 mt-1">PRs Merged</div>
              <div class="text-caption text-medium-emphasis">{{ dateRangeDescription }}</div>
              <div class="text-h3 text-success my-2" data-testid="team-pr-merged-value">
                {{ team.prMetrics ? `${team.prMetrics.truncated ? '≥ ' : ''}${team.prMetrics.totalMerged.toLocaleString()}` : '—' }}
              </div>
              <div class="text-caption text-medium-emphasis">
                <template v-if="team.prMetrics">
                  Merged PRs authored by current members, plus Copilot PRs assigned to them.
                  {{ team.prMetrics.orgScoped ? 'Limited to organization repositories.' : 'Not restricted to organization repositories.' }}
                </template>
                <template v-else>Load PR data below to populate this metric and the leaderboard.</template>
              </div>
            </v-card>
          </v-col>
        </v-row>
      </v-container>

      <!-- Column toggle + comparison charts -->
      <v-container :fluid="chartColumns === 'full'" :class="['elevation-2 mt-1 mb-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
        <div class="d-flex justify-end mb-3">
          <v-btn-toggle v-model="chartColumns" density="compact" variant="outlined" mandatory>
            <v-btn value="1" size="small" title="Single column" aria-label="Single column layout" :aria-pressed="chartColumns === '1'"><v-icon size="18">mdi-view-agenda</v-icon></v-btn>
            <v-btn value="2" size="small" title="Two columns" aria-label="Two column layout" :aria-pressed="chartColumns === '2'"><v-icon size="18">mdi-view-grid</v-icon></v-btn>
            <v-btn value="full" size="small" title="Full width" aria-label="Full width layout" :aria-pressed="chartColumns === 'full'"><v-icon size="18">mdi-fullscreen</v-icon></v-btn>
          </v-btn-toggle>
        </div>

        <!-- Row 1: Acceptance Rate | Active Users (line charts, overlapping) -->
        <v-row>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Acceptance Rate (%) — by Team</v-card-title>
              <div style="height:240px">
                <LineChart :data="acceptanceRateCountChartData" :options="compactLineOptions" />
              </div>
            </v-card>
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Active Users (% of members) — by Team</v-card-title>
              <v-card-subtitle class="pb-1 text-caption">
                Daily active users as a share of team size. Teams whose size is unknown are dashed and use the right-hand count axis.
              </v-card-subtitle>
              <div style="height:240px">
                <LineChart :data="activeUsersChartData" :options="activeUsersOptions" />
              </div>
            </v-card>
          </v-col>
        </v-row>

        <v-row class="mt-2">
          <v-col cols="12">
            <TeamAiLocTrend :teams="comparisonTeams" />
          </v-col>
        </v-row>

        <!-- Row 2: Editor share | Model share (both normalized per team) -->
        <v-row class="mt-2">
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Editor Usage (% of interactions) — by Team</v-card-title>
              <v-card-subtitle class="pb-1 text-caption">Share of each team's own interactions per editor</v-card-subtitle>
              <div v-if="editorBarChartData.datasets.length" style="height:280px">
                <BarChart :data="editorBarChartData" :options="percentBarOptions" />
              </div>
              <div v-else class="text-center text-medium-emphasis py-8">
                <v-icon size="40" color="grey-lighten-1">mdi-chart-bar</v-icon>
                <p class="mt-2 text-body-2">No editor data available</p>
              </div>
            </v-card>
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card class="pa-3">
              <v-card-title class="text-subtitle-1 font-weight-medium pt-1 pb-2">Model Usage (% of interactions) — by Team</v-card-title>
              <v-card-subtitle class="pb-1 text-caption">Share of each team's own interactions per model</v-card-subtitle>
              <div v-if="comparisonModelsData.datasets.length" style="height:280px">
                <BarChart :data="comparisonModelsData" :options="percentBarOptions" />
              </div>
              <div v-else class="text-center text-medium-emphasis py-8">
                <v-icon size="40" color="grey-lighten-1">mdi-chart-bar</v-icon>
                <p class="mt-2 text-body-2">No model data available</p>
              </div>
            </v-card>
          </v-col>
        </v-row>

        <!-- Row 3: Leaderboard | Adoption heatmap -->
        <v-row class="mt-2">
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <TeamLeaderboard :teams="comparisonTeams" />
          </v-col>
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <TeamAdoptionHeatmap :teams="comparisonTeams" />
          </v-col>
        </v-row>

        <!-- Row 4: AI contribution scorecards -->
        <v-row class="mt-2">
          <v-col cols="12">
            <h3 class="text-subtitle-1 font-weight-medium mb-2">AI contribution scorecards</h3>
            <TeamAiScorecards :teams="comparisonTeams" />
          </v-col>
        </v-row>
        <v-row class="mt-2">
          <v-col cols="12">
            <h3 class="text-subtitle-1 font-weight-medium mb-2">Merged PRs — team comparison</h3>
            <p class="text-caption text-medium-emphasis">Load each team's PR data on demand to populate the PRs Merged cards and leaderboard, and compare weekly averages and merged PRs per person.</p>
          </v-col>
          <v-col v-for="team in comparisonTeams" :key="team.slug" cols="12" :md="chartColumns === '2' ? 6 : 12">
            <TeamPrWeekly :params="teamPrParams(team.slug)" :team-name="team.teamName" @metrics="setTeamPrMetrics(team.slug, $event)" />
          </v-col>
        </v-row>
      </v-container>
    </div>

    <!-- ═══════════════════════════════════════════════ EMPTY STATE -->
    <v-container v-else>
      <v-card class="text-center pa-8">
        <v-card-text>
          <v-icon size="64" color="grey-lighten-1">mdi-account-group-outline</v-icon>
          <h3 class="text-h5 mt-4 mb-2">No Team Selected</h3>
          <p class="text-body-1 text-medium-emphasis mb-4">
            Select <strong>one team</strong> for a full dashboard view, or <strong>multiple teams</strong> to compare their metrics side by side.
          </p>
          <div class="d-flex justify-center gap-4 flex-wrap">
            <div class="text-center">
              <v-icon color="primary" size="32">mdi-view-dashboard</v-icon>
              <p class="text-caption mt-1">1 team → Deep Dive<br><span class="text-medium-emphasis">Charts, languages, editors, models, users</span></p>
            </div>
            <div class="text-center">
              <v-icon color="secondary" size="32">mdi-compare</v-icon>
              <p class="text-caption mt-1">2+ teams → Comparison<br><span class="text-medium-emphasis">Side-by-side metrics comparison</span></p>
            </div>
          </div>
        </v-card-text>
      </v-card>
    </v-container>
  </div>
</template>

<script lang="ts">
import { defineComponent, ref, computed, watch, onMounted, type PropType } from 'vue'
import { Line as LineChart, Bar as BarChart, Doughnut } from 'vue-chartjs'
import { Options, encodeUsersParam } from '@/model/Options'
import type { ChartData, ChartDataset } from 'chart.js'
import type { MetricsApiResponse } from '@/types/metricsApiResponse';
import type { Metrics } from '@/model/Metrics';
import type { CopilotMetrics } from '@/model/Copilot_Metrics';
import type { ReportDayTotals, UserTotals } from '../../server/services/github-copilot-usage-api';
import { PALETTE } from '@/utils/chartPlugins'
import ReportsToFilter from './ReportsToFilter.vue'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
} from 'chart.js'
import { buildReportsToUrl } from '@/utils/routeUtils'
import { summarizeTeam, adoptionPct, editorSharePct, modelSharePct } from '@/utils/teamMetrics'
import TeamAiLocTrend from './TeamAiLocTrend.vue'
import TeamAiScorecards from './TeamAiScorecards.vue'
import TeamLeaderboard from './TeamLeaderboard.vue'
import TeamAdoptionHeatmap from './TeamAdoptionHeatmap.vue'
import TeamPrWeekly from './TeamPrWeekly.vue'
import type { TeamPrMetrics } from '../../server/services/team-pr-search'

const FEATURE_DISPLAY: Record<string, string> = {
  code_completion: 'Completions',
  copilot_cli: 'CLI',
  agent_edit: 'Edit',
  chat_panel_ask_mode: 'Ask',
  chat_panel_agent_mode: 'Agent',
  chat_panel_custom_mode: 'Custom',
  chat_panel_edit_mode: 'Edit',
  chat_panel_plan_mode: 'Plan',
  chat_inline: 'Inline',
  plan_mode: 'Plan',
}
function featureLabel(key: string) {
  return FEATURE_DISPLAY[key] ?? key
}

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend
)

interface DateRange { since?: string; until?: string }

interface Team {
  name: string
  slug: string
  description?: string
}

interface EnterpriseOrg {
  login: string
  name: string
}

interface PerTeamData {
  slug: string
  metrics: Metrics[]
  usage: CopilotMetrics[]
  reportData: ReportDayTotals[]
  /** Current members of the team; 0 when it could not be resolved. */
  memberCount: number
}

// Line metric keys for comparison mode
type LineMetricKey = 'acceptance_rate_by_count' | 'total_active_users'

const CHART_COLORS = [
  { bg: 'rgba(75, 192, 192, 0.2)', border: 'rgba(75, 192, 192, 1)' },
  { bg: 'rgba(153, 102, 255, 0.2)', border: 'rgba(153, 102, 255, 1)' },
  { bg: 'rgba(255, 159, 64, 0.2)', border: 'rgba(255, 159, 64, 1)' },
  { bg: 'rgba(255, 99, 132, 0.2)', border: 'rgba(255, 99, 132, 1)' },
  { bg: 'rgba(54, 162, 235, 0.2)', border: 'rgba(54, 162, 235, 1)' }
]

const DONUT_COLORS = ['#4BC0C0', '#9966FF', '#FF9F40', '#FF6384', '#36A2EB', '#FFCE56', '#4CAF50', '#E91E63', '#00BCD4', '#FF5722']

export default defineComponent({
  name: 'TeamsComponent',
  components: {
    LineChart, BarChart, Doughnut, ReportsToFilter,
    TeamAiScorecards, TeamLeaderboard, TeamAdoptionHeatmap, TeamPrWeekly, TeamAiLocTrend
  },
  props: {
    dateRange: { type: Object as PropType<DateRange>, required: false, default: () => ({}) },
    dateRangeDescription: { type: String, default: '' },
    entraEnabled: { type: Boolean, default: false },
    initialUpn: { type: String, default: '' }
  },
  setup(props) {
    const config = useRuntimeConfig()
    const route = useRoute()
    const router = useRouter()
    const isHistoricalMode = computed(() =>
      config.public?.enableHistoricalMode === true
    )
    const isMockMode = computed(() =>
      !!config.public.isDataMocked ||
      route.query.mock === 'true' || route.query.mock === '1'
    )

    const availableTeams = ref<Team[]>([])
    const selectedTeams = ref<string[]>([])
    const chartColumns = ref<'1' | '2' | 'full'>('2')

    // ── Full GHEC org support ─────────────────────────────────────────────────
    const isFullGhec = ref(false)
    const availableOrgs = ref<EnterpriseOrg[]>([])
    const selectedOrg = ref<string | null>(null)

    // Core per-team data (reactive so computed values update)
    const perTeamData = ref<PerTeamData[]>([])

    // ── Modes ─────────────────────────────────────────────────────────────────
    const singleTeamMode = computed(() => selectedTeams.value.length === 1)
    const comparisonMode = computed(() => selectedTeams.value.length >= 2)

    const singleTeamName = computed(() => {
      if (!singleTeamMode.value) return ''
      const slug = selectedTeams.value[0]!
      return availableTeams.value.find(t => t.slug === slug)?.name || slug
    })

    // ── Chart options ──────────────────────────────────────────────────────────
    const compactLineOptions = {
      responsive: true,
      maintainAspectRatio: false,
      scales: { y: { beginAtZero: true } },
      plugins: { legend: { position: 'bottom' as const, labels: { boxWidth: 10, font: { size: 11 } } } },
      layout: { padding: { left: 4, right: 4, top: 4, bottom: 4 } }
    }

    const donutOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'right' as const, labels: { boxWidth: 12, font: { size: 11 } } } }
    }

    const horizontalBarOptions = {
      indexAxis: 'y' as const,
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { beginAtZero: true, ticks: { precision: 0 } },
        y: { ticks: { font: { size: 11 } } }
      },
      plugins: { legend: { display: false } }
    }

    const groupedBarOptions = {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { beginAtZero: true, ticks: { precision: 0 } },
        x: { ticks: { maxRotation: 30, autoSkip: true, font: { size: 10 } } }
      },
      plugins: { legend: { position: 'top' as const, labels: { boxWidth: 10, font: { size: 11 } } } },
      layout: { padding: { left: 4, right: 4, top: 4, bottom: 4 } }
    }

    /** Bars whose values are already percentages of each team's own activity. */
    const percentBarOptions = {
      ...groupedBarOptions,
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { callback: (value: string | number) => `${value}%` }
        },
        x: { ticks: { maxRotation: 30, autoSkip: true, font: { size: 10 } } }
      },
      plugins: {
        ...groupedBarOptions.plugins,
        tooltip: {
          callbacks: {
            label: (ctx: { dataset: { label?: string }; parsed: { y: number | null } }) =>
              ctx.parsed.y === null ? '' : `${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%`
          }
        }
      }
    }

    /**
     * Percentage axis on the left, with a hidden count axis on the right for
     * teams whose member count could not be resolved.
     */
    const activeUsersOptions = {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          position: 'left' as const,
          ticks: { callback: (value: string | number) => `${value}%` }
        },
        yCount: {
          beginAtZero: true,
          position: 'right' as const,
          grid: { drawOnChartArea: false },
          ticks: { precision: 0 }
        }
      },
      plugins: { legend: { position: 'bottom' as const, labels: { boxWidth: 10, font: { size: 11 } } } },
      layout: { padding: { left: 4, right: 4, top: 4, bottom: 4 } }
    }

    // ── Helpers ───────────────────────────────────────────────────────────────
    const scopeType = computed(() => {
      const config = useRuntimeConfig()
      return config.public.scope === 'enterprise' ? 'enterprise' : 'organization'
    })

    const clearSelection = () => { selectedTeams.value = [] }

    const getTeamDetailUrl = (teamSlug: string) => {
      const config = useRuntimeConfig()
      // For enterprise scope with a selected org, navigate to the org-level team page
      if (scopeType.value === 'enterprise') {
        if (selectedOrg.value) {
          return `/orgs/${selectedOrg.value}/teams/${teamSlug}`
        }
        return `/enterprises/${config.public.githubEnt}/teams/${teamSlug}`
      }
      return `/orgs/${config.public.githubOrg}/teams/${teamSlug}`
    }

    // ── Language/editor aggregation helpers ───────────────────────────────────
    interface LangStats { suggestions: number; acceptances: number }
    interface EditorStats { interactions: number }

    const aggregateLangStats = (td: PerTeamData): Record<string, LangStats> => {
      const agg: Record<string, LangStats> = {}
      if (td.reportData.length) {
        td.reportData.forEach(d => {
          d.totals_by_language_feature?.forEach(lf => {
            if (!agg[lf.language]) agg[lf.language] = { suggestions: 0, acceptances: 0 }
            agg[lf.language]!.suggestions += lf.code_generation_activity_count || 0
            agg[lf.language]!.acceptances += lf.code_acceptance_activity_count || 0
          })
        })
      } else {
        td.metrics.forEach(m => {
          (m.breakdown || []).forEach(b => {
            if (!b.language) return
            if (!agg[b.language]) agg[b.language] = { suggestions: 0, acceptances: 0 }
            agg[b.language]!.suggestions += b.suggestions_count || 0
            agg[b.language]!.acceptances += b.acceptances_count || 0
          })
        })
      }
      return agg
    }

    const aggregateEditorStats = (td: PerTeamData): Record<string, EditorStats> => {
      const agg: Record<string, EditorStats> = {}
      if (td.reportData.length) {
        td.reportData.forEach(d => {
          d.totals_by_ide?.forEach(ide => {
            if (!agg[ide.ide]) agg[ide.ide] = { interactions: 0 }
            agg[ide.ide]!.interactions += ide.user_initiated_interaction_count || 0
          })
        })
      } else {
        td.metrics.forEach(m => {
          (m.breakdown || []).forEach(b => {
            if (!b.editor) return
            if (!agg[b.editor]) agg[b.editor] = { interactions: 0 }
            agg[b.editor]!.interactions += b.active_users || 0
          })
        })
      }
      return agg
    }

    // ── Single Team KPIs ──────────────────────────────────────────────────────
    const singleTeamKPIs = computed(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return []
      const td = activeViewData.value

      // Unique users active in the period — prefer user-metrics (per-user totals),
      // fall back to the max daily_active_users across the date range.
      // For non-admins the user-metrics list is row-restricted (typically
      // just the caller), so it would understate the true team active-user
      // count — prefer the aggregate signal in that case.
      const userMetricsTrustworthy = isUsageAdmin.value !== false
      let activeUsers = 0
      if (userMetricsTrustworthy && singleTeamUserMetrics.value.length > 0) {
        activeUsers = singleTeamUserMetrics.value.filter(u => u.total_active_days > 0).length
      } else if (td.reportData.length) {
        activeUsers = Math.max(...td.reportData.map(d => d.daily_active_users || 0), 0)
      } else if (td.metrics.length) {
        activeUsers = Math.max(...td.metrics.map(m => m.total_active_users || 0), 0)
      }

      let totalGen = 0, totalAcc = 0
      if (td.reportData.length) {
        td.reportData.forEach(d => {
          totalGen += d.code_generation_activity_count || 0
          totalAcc += d.code_acceptance_activity_count || 0
        })
      } else {
        td.metrics.forEach(m => {
          totalGen += m.total_suggestions_count || 0
          totalAcc += m.total_acceptances_count || 0
        })
      }
      const acceptanceRate = totalGen ? ((totalAcc / totalGen) * 100).toFixed(1) : '—'

      const totalInteractions = td.reportData.reduce((s, d) => s + (d.user_initiated_interaction_count || 0), 0)

      const langAgg = aggregateLangStats(td)
      const topLang = Object.entries(langAgg).sort((a, b) => b[1].suggestions - a[1].suggestions)[0]?.[0] || '—'

      return [
        { label: 'Active Users', value: activeUsers, color: 'primary', subtitle: props.dateRangeDescription, tooltip: 'Unique users who used Copilot at least once during the period' },
        { label: 'Acceptance Rate', value: `${acceptanceRate}%`, color: 'success', subtitle: 'Completions accepted ÷ generated', tooltip: 'Weighted code acceptance rate (acceptances ÷ generations) over the date range' },
        { label: 'Interactions', value: totalInteractions ? totalInteractions.toLocaleString() : (totalAcc + totalGen).toLocaleString(), color: 'primary', subtitle: 'User-initiated requests', tooltip: 'Total user-initiated Copilot interactions over the date range' },
        { label: 'Top Language', value: topLang, color: 'primary', subtitle: 'By code generation count', tooltip: 'Most active programming language by code generation count' },
        ...(userMetricsTrustworthy && singleTeamUserMetrics.value.length > 0 ? (() => {
          const totalMembers = singleTeamUserMetrics.value.length
          const activeMembers = singleTeamUserMetrics.value.filter(u => u.total_active_days > 0).length
          const adoptionPct = Math.round(activeMembers / totalMembers * 100)
          return [{ label: 'Copilot Adoption', value: `${adoptionPct}%`, color: 'success', subtitle: `${activeMembers} of ${totalMembers} members active`, tooltip: 'Percentage of team members with a Copilot seat who used Copilot at least once in the period' }]
        })() : []),
      ]
    })

    // ── Single Team Time Series ───────────────────────────────────────────────
    const singleTeamAcceptanceRateData = computed<ChartData<'line', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const td = activeViewData.value
      const color = CHART_COLORS[0]!

      let days: string[] = []
      let values: number[] = []

      if (td.reportData.length) {
        const sorted = [...td.reportData].sort((a, b) => a.day.localeCompare(b.day))
        days = sorted.map(d => d.day)
        values = sorted.map(d =>
          d.code_generation_activity_count
            ? (d.code_acceptance_activity_count / d.code_generation_activity_count * 100)
            : 0
        )
      } else {
        const sorted = [...td.metrics].sort((a, b) => a.day.localeCompare(b.day))
        days = sorted.map(m => m.day)
        values = sorted.map(m => m.acceptance_rate_by_count || 0)
      }

      return {
        labels: days,
        datasets: [{ label: 'Acceptance Rate (%)', data: values, backgroundColor: color.bg, borderColor: color.border, tension: 0.1, fill: false }]
      }
    })

    const singleTeamActiveUsersData = computed<ChartData<'line', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const td = activeViewData.value
      const color = CHART_COLORS[1]!

      let days: string[] = []
      let values: number[] = []

      if (td.reportData.length) {
        const sorted = [...td.reportData].sort((a, b) => a.day.localeCompare(b.day))
        days = sorted.map(d => d.day)
        values = sorted.map(d => d.daily_active_users || 0)
      } else {
        const sorted = [...td.metrics].sort((a, b) => a.day.localeCompare(b.day))
        days = sorted.map(m => m.day)
        values = sorted.map(m => m.total_active_users || 0)
      }

      return {
        labels: days,
        datasets: [{ label: 'Active Users', data: values, backgroundColor: color.bg, borderColor: color.border, tension: 0.1, fill: false }]
      }
    })

    // ── Single Team Language Donut ─────────────────────────────────────────────
    const singleTeamLangDonutData = computed<ChartData<'doughnut', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const agg = aggregateLangStats(activeViewData.value)
      const sorted = Object.entries(agg).sort((a, b) => b[1].suggestions - a[1].suggestions).slice(0, 10)
      if (!sorted.length) return { labels: [], datasets: [] }
      return {
        labels: sorted.map(([lang]) => lang),
        datasets: [{
          data: sorted.map(([, v]) => v.suggestions),
          backgroundColor: DONUT_COLORS.slice(0, sorted.length),
          borderWidth: 1
        }]
      }
    })

    const topLanguages = computed(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return []
      const agg = aggregateLangStats(activeViewData.value)
      return Object.entries(agg)
        .sort((a, b) => b[1].suggestions - a[1].suggestions)
        .slice(0, 15)
        .map(([language, vals]) => ({
          language,
          suggestions: vals.suggestions,
          rate: vals.suggestions ? (vals.acceptances / vals.suggestions * 100) : 0
        }))
    })

    // ── Single Team Editor Bar ─────────────────────────────────────────────────
    const singleTeamEditorBarData = computed<ChartData<'bar', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const agg = aggregateEditorStats(activeViewData.value)
      const sorted = Object.entries(agg).sort((a, b) => b[1].interactions - a[1].interactions)
      if (!sorted.length) return { labels: [], datasets: [] }
      return {
        labels: sorted.map(([e]) => e),
        datasets: [{
          label: 'Interactions',
          data: sorted.map(([, v]) => v.interactions),
          backgroundColor: 'rgba(54, 162, 235, 0.6)',
          borderColor: 'rgba(54, 162, 235, 1)',
          borderWidth: 1
        }]
      }
    })

    // ── Single Team Models ────────────────────────────────────────────────────
    const singleTeamModelsData = computed<ChartData<'bar', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const td = activeViewData.value
      const modelAgg: Record<string, number> = {}
      td.reportData.forEach(d => {
        d.totals_by_model_feature?.forEach(mf => {
          modelAgg[mf.model] = (modelAgg[mf.model] || 0) + (mf.user_initiated_interaction_count || 0)
        })
      })
      const sorted = Object.entries(modelAgg).sort((a, b) => b[1] - a[1]).slice(0, 8)
      if (!sorted.length) return { labels: [], datasets: [] }
      return {
        labels: sorted.map(([m]) => m),
        datasets: [{
          label: 'Interactions',
          data: sorted.map(([, v]) => v),
          backgroundColor: DONUT_COLORS.slice(0, sorted.length),
          borderWidth: 1
        }]
      }
    })

    // ── Model Usage Over Time ─────────────────────────────────────────────────
    const singleTeamModelUsageOverTimeData = computed<ChartData<'line', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const data = activeViewData.value.reportData
      const modelKeys = [...new Set(
        data.flatMap(d => (d.totals_by_model_feature ?? [])
          .filter(mf => (mf.user_initiated_interaction_count ?? 0) > 0)
          .map(mf => mf.model))
      )]
      if (!modelKeys.length) return { labels: [], datasets: [] }
      return {
        labels: data.map(d => d.day),
        datasets: modelKeys.map((mk, i) => ({
          label: mk,
          data: data.map(d => (d.totals_by_model_feature ?? []).find(mf => mf.model === mk)?.user_initiated_interaction_count ?? 0),
          borderColor: PALETTE[i % PALETTE.length]!.border,
          backgroundColor: PALETTE[i % PALETTE.length]!.bg,
          fill: false,
          tension: 0.3,
        }))
      }
    })

    // ── Feature Usage Over Time ───────────────────────────────────────────────
    const singleTeamFeatureUsageData = computed<ChartData<'line', number[], string>>(() => {
      if ((!singleTeamMode.value && !entraOnlyMode.value) || !activeViewData.value) return { labels: [], datasets: [] }
      const data = activeViewData.value.reportData
      const featureKeys = [...new Set(
        data.flatMap(d => (d.totals_by_feature ?? [])
          .filter(f => (f.user_initiated_interaction_count ?? 0) > 0)
          .map(f => f.feature ?? ''))
      )]
      if (!featureKeys.length) return { labels: [], datasets: [] }
      return {
        labels: data.map(d => d.day),
        datasets: featureKeys.map((fk, i) => ({
          label: featureLabel(fk),
          data: data.map(d => (d.totals_by_feature ?? []).find(f => f.feature === fk)?.user_initiated_interaction_count ?? 0),
          borderColor: PALETTE[i % PALETTE.length]!.border,
          backgroundColor: PALETTE[i % PALETTE.length]!.bg,
          fill: false,
          tension: 0.3,
        }))
      }
    })

    // ── Loading state ─────────────────────────────────────────────────────────
    const isLoading = ref(false)

    // ── Admin gate ────────────────────────────────────────────────────────────
    // Non-admins receive a row-restricted /api/user-metrics response (issue
    // #398 / PR #401) — typically just their own row. We probe the gate so
    // we can substitute aggregate signals for KPIs that would otherwise read
    // "1 of 1 members active" instead of the true team total.
    const isUsageAdmin = ref<boolean | null>(null)
    onMounted(async () => {
      try {
        const probe = await $fetch<{ isUsageAdmin: boolean }>('/api/auth/usage-admin')
        isUsageAdmin.value = !!probe?.isUsageAdmin
      } catch {
        isUsageAdmin.value = false
      }
    })

    // ── User Metrics ──────────────────────────────────────────────────────────
    const singleTeamUserMetrics = ref<UserTotals[]>([])
    const userMetricsError = ref<string | null>(null)
    const userMetricsLoading = ref(false)

    // ── Entra / Org-hierarchy filter ──────────────────────────────────────────
    const entraFilterLogins = ref<string[]>([])
    const entraFilterLabel = ref('')
    const entraFilterUpn = ref('')
    const entraFilterActive = computed(() => entraFilterLabel.value !== '')
    const entraOnlyMode = computed(() => entraFilterActive.value && selectedTeams.value.length === 0)

    // UPN passed to ReportsToFilter only after allUserMetrics is loaded (so matching works)
    const resolvedInitialUpn = ref('')

    const getReportsToUrl = (): string => {
      const cfg = useRuntimeConfig()
      return buildReportsToUrl(
        entraFilterUpn.value,
        entraFilterLogins.value,
        entraFilterLabel.value,
        scopeType.value,
        selectedOrg.value ?? '',
        cfg.public.githubOrg as string,
        cfg.public.githubEnt as string,
        route.query.mock as string | undefined,
        encodeUsersParam,
      )
    }

    // Org-level metrics for Entra filter charts
    const entraOrgData = ref<PerTeamData | null>(null)
    const entraOrgLoading = ref(false)

    const loadEntraOrgMetrics = async () => {
      if (entraOrgData.value) return
      entraOrgLoading.value = true
      try {
        const route = useRoute()
        const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
        const response = await $fetch<MetricsApiResponse>('/api/metrics', { params: options.toParams() })
        entraOrgData.value = {
          slug: '__entra__',
          metrics: (response.metrics as Metrics[]) || [],
          usage: (response.usage as CopilotMetrics[]) || [],
          reportData: response.reportData || [],
          memberCount: response.teamMemberCount ?? 0
        }
      } finally {
        entraOrgLoading.value = false
      }
    }

    const activeViewData = computed(() =>
      entraOnlyMode.value ? entraOrgData.value : (perTeamData.value[0] ?? null)
    )

    // All user metrics (pre-fetched so ReportsToFilter can match email→login)
    const allUserMetrics = ref<UserTotals[]>([])
    const entraUserMetricsLoading = ref(false)

    const loadAllUserMetrics = async () => {
      entraUserMetricsLoading.value = true
      try {
        const route = useRoute()
        const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
        // Strip the reports-to virtual team filter so we get all org users for
        // email→login matching. The actual scope filter is reapplied server-side
        // only after logins are resolved and encoded in ?users=.
        if (options.githubTeam?.startsWith('reports-to:')) {
          options.githubTeam = undefined
          options.reportToLogins = undefined
        }
        allUserMetrics.value = await $fetch<UserTotals[]>('/api/user-metrics', { params: options.toParams() }).catch(() => [])
      } finally {
        entraUserMetricsLoading.value = false
      }
    }

    function onEntraSelect(logins: string[], label: string, upn?: string) {
      entraFilterLogins.value = logins
      entraFilterLabel.value = label
      entraFilterUpn.value = upn ?? ''
      if (logins.length === 0) {
        entraOrgData.value = null
        // If we're on a /reportsto/ URL, navigate back to the base org/enterprise URL
        if (route.params.upn) {
          const base = route.params.org
            ? `/orgs/${route.params.org}`
            : `/enterprises/${route.params.ent}`
          const query = route.query.mock ? `?mock=${route.query.mock}` : ''
          router.replace(base + query)
        }
      }
      if (logins.length > 0) {
        loadEntraOrgMetrics()
        // If we're on a /reportsto/ URL, encode logins into the URL so the
        // entire dashboard (metrics, seats, user-metrics) gets scoped.
        if (route.params.upn && upn) {
          const encoded = encodeUsersParam(logins)
          const currentEncoded = route.query.users as string | undefined
          if (encoded !== currentEncoded) {
            const base = route.params.org
              ? `/orgs/${route.params.org}/reportsto/${upn}`
              : `/enterprises/${route.params.ent}/reportsto/${upn}`
            router.replace({
              path: base,
              query: {
                ...(route.query.mock ? { mock: route.query.mock } : {}),
                users: encoded,
                name: label,
              },
            })
          }
        }
      }
    }

    const sortedUserMetrics = computed(() => {
      let source = entraOnlyMode.value ? allUserMetrics.value : singleTeamUserMetrics.value
      if (entraFilterActive.value) {
        source = source.filter(u => entraFilterLogins.value.includes(u.login))
      }
      return [...source].sort((a, b) => b.user_initiated_interaction_count - a.user_initiated_interaction_count)
    })

    const loadUserMetricsForTeam = async (slug: string) => {
      userMetricsLoading.value = true
      userMetricsError.value = null
      singleTeamUserMetrics.value = []
      try {
        const route = useRoute()
        const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
        options.githubTeam = slug
        // Pass org override for Full GHEC org-level team membership lookup
        if (selectedOrg.value && scopeType.value === 'enterprise') {
          options.githubOrg = selectedOrg.value
        }
        const params = options.toParams()
        const result = await $fetch<UserTotals[]>('/api/user-metrics', { params })
        singleTeamUserMetrics.value = Array.isArray(result) ? result : []
      } catch (e: unknown) {
        const status = (e as { statusCode?: number; status?: number })?.statusCode
          ?? (e as { statusCode?: number; status?: number })?.status
        if (status === 503) {
          userMetricsError.value = 'Sign in with GitHub to view per-user metrics for this team.'
        } else {
          userMetricsError.value = 'User metrics unavailable for this team.'
        }
      } finally {
        userMetricsLoading.value = false
      }
    }

    // ── Comparison: per-team summary cards ────────────────────────────────────
    // Every figure here is either a percentage or a per-person value so that
    // teams of very different sizes stay comparable. Absolute counts are kept
    // only alongside their normalized twin.
    const comparisonSummaryCards = computed(() => {
      return perTeamData.value.map((td, idx) => {
        const teamName = availableTeams.value.find(t => t.slug === td.slug)?.name || td.slug
        const summary = summarizeTeam(td.reportData, td.memberCount, props.dateRange.since, props.dateRange.until)

        // Older metrics payloads are the only source when the report API is
        // unavailable, so fall back to them for the two legacy figures.
        let activeUsers = summary.activeUsers
        if (!td.reportData.length && td.metrics.length) {
          const sorted = [...td.metrics].sort((a, b) => a.day.localeCompare(b.day))
          activeUsers = sorted.at(-1)?.total_active_users || 0
        }

        let acceptanceRate = summary.acceptanceRatePct
        if (!td.reportData.length && td.metrics.length) {
          let totalGen = 0, totalAcc = 0
          td.metrics.forEach(m => { totalGen += m.total_suggestions_count || 0; totalAcc += m.total_acceptances_count || 0 })
          acceptanceRate = totalGen ? (totalAcc / totalGen) * 100 : null
        }

        const color = CHART_COLORS[idx % CHART_COLORS.length]!

        return {
          teamName,
          slug: td.slug,
          memberCount: td.memberCount,
          activeUsers,
          activeUsersPct: fmtPct(adoptionPct(activeUsers, td.memberCount)),
          acceptanceRate: fmtPct(acceptanceRate),
          copilotAdoptionPct: fmtPct(summary.copilotAdoptionPct),
          agentAdoptionPct: fmtPct(summary.agentAdoptionPct),
          cliAdoptionPct: fmtPct(summary.cliAdoptionPct),
          aiLocPct: fmtPct(summary.agentLocSharePct),
          totalInteractions: summary.totalInteractions,
          color
        }
      })
    })

    /** Unknown denominators render as an em dash instead of a misleading 0%. */
    const fmtPct = (value: number | null) => (value === null ? '—' : `${value.toFixed(1)}%`)

    /** Team shape shared by the scorecard, leaderboard and heatmap components. */
    const comparisonTeams = computed(() =>
      perTeamData.value.map((td, idx) => ({
        slug: td.slug,
        teamName: availableTeams.value.find(t => t.slug === td.slug)?.name || td.slug,
        reportData: td.reportData,
        memberCount: td.memberCount,
        since: props.dateRange.since,
        until: props.dateRange.until,
        prMetrics: getTeamPrMetrics(td.slug),
        color: CHART_COLORS[idx % CHART_COLORS.length]!.border
      }))
    )

    const teamPrParams = (slug: string): Record<string, unknown> => {
      const options = Options.fromRoute(useRoute(), props.dateRange.since, props.dateRange.until)
      options.githubTeam = slug
      if (selectedOrg.value && scopeType.value === 'enterprise') {
        options.githubOrg = selectedOrg.value
      }
      return options.toParams()
    }
    const singleTeamPrParams = computed(() => selectedTeams.value[0] ? teamPrParams(selectedTeams.value[0]) : {})
    const teamPrMetrics = ref<Record<string, { paramsKey: string; metrics: TeamPrMetrics | null }>>({})
    const getTeamPrMetrics = (slug: string) => {
      const saved = teamPrMetrics.value[slug]
      return saved?.paramsKey === JSON.stringify(teamPrParams(slug)) ? saved.metrics : null
    }
    const setTeamPrMetrics = (slug: string, metrics: TeamPrMetrics | null) => {
      teamPrMetrics.value[slug] = { paramsKey: JSON.stringify(teamPrParams(slug)), metrics }
    }


    // ── Comparison: chart data refs ────────────────────────────────────────────
    const acceptanceRateCountChartData = ref<ChartData<'line', number[], string>>({ labels: [], datasets: [] })
    const activeUsersChartData = ref<ChartData<'line', number[], string>>({ labels: [], datasets: [] })
    const editorBarChartData = ref<ChartData<'bar', number[], string>>({ labels: [], datasets: [] })

    // Model usage as a share of each team's own interactions: a large team
    // otherwise dominates every bar purely by being large.
    const comparisonModelsData = computed<ChartData<'bar', number[], string>>(() => {
      if (!comparisonMode.value) return { labels: [], datasets: [] }
      const sharesByTeam: Record<string, Record<string, number>> = {}
      const allModels = new Set<string>()
      perTeamData.value.forEach(td => {
        const shares = modelSharePct(td.reportData)
        sharesByTeam[td.slug] = shares
        Object.keys(shares).forEach(model => allModels.add(model))
      })
      const models = Array.from(allModels).sort()
      if (!models.length) return { labels: [], datasets: [] }
      return {
        labels: models,
        datasets: perTeamData.value.map((td, idx) => {
          const colorIndex = idx % CHART_COLORS.length
          const teamName = availableTeams.value.find(t => t.slug === td.slug)?.name || td.slug
          return {
            label: teamName,
            data: models.map(m => sharesByTeam[td.slug]![m] || 0),
            backgroundColor: CHART_COLORS[colorIndex]!.border,
            borderColor: CHART_COLORS[colorIndex]!.border,
            borderWidth: 1
          }
        })
      }
    })

    // ── Data loading ──────────────────────────────────────────────────────────
    const loadEnterpriseOrgs = async () => {
      const route = useRoute()
      const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
      if (scopeType.value !== 'enterprise') return
      const params = options.toParams()
      try {
        const result = await $fetch<{ isFullGhec: boolean; orgs: EnterpriseOrg[] }>('/api/enterprise-orgs', { params })
        isFullGhec.value = result.isFullGhec
        availableOrgs.value = result.orgs
      } catch {
        isFullGhec.value = false
        availableOrgs.value = []
      }
    }

    const loadTeams = async (orgOverride?: string) => {
      const route = useRoute()
      const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
      // When an org is selected in enterprise context, list that org's teams
      if (orgOverride) {
        options.githubOrg = orgOverride
      }
      const params = options.toParams()
      const teams = await $fetch<Team[]>('/api/teams', { params })
      availableTeams.value = teams
    }

    const loadMetricsForTeam = async (teamSlug: string): Promise<PerTeamData> => {
      const route = useRoute()
      const options = Options.fromRoute(route, props.dateRange.since, props.dateRange.until)
      options.githubTeam = teamSlug
      // Pass org override for Full GHEC org-level team membership lookup
      if (selectedOrg.value && scopeType.value === 'enterprise') {
        options.githubOrg = selectedOrg.value
      }
      const params = options.toParams()
      const response = await $fetch<MetricsApiResponse>('/api/metrics', { params })
      return {
        slug: teamSlug,
        metrics: (response.metrics as Metrics[]) || [],
        usage: (response.usage as CopilotMetrics[]) || [],
        reportData: response.reportData || [],
        memberCount: response.teamMemberCount ?? 0
      }
    }

    const updateChartData = async () => {
      if (selectedTeams.value.length === 0) {
        perTeamData.value = []
        acceptanceRateCountChartData.value = { labels: [], datasets: [] }
        activeUsersChartData.value = { labels: [], datasets: [] }
        editorBarChartData.value = { labels: [], datasets: [] }
        singleTeamUserMetrics.value = []
        userMetricsError.value = null
        isLoading.value = false
        return
      }

      isLoading.value = true
      try {
      const loaded = await Promise.all(selectedTeams.value.map(slug => loadMetricsForTeam(slug)))
      perTeamData.value = loaded

      // Build comparison line charts
      const daySet = new Set<string>()
      loaded.forEach(td => {
        td.metrics.forEach(m => { if (m.day) daySet.add(m.day) })
        td.usage.forEach(u => { if (u.date) daySet.add(u.date) })
      })
      const days = Array.from(daySet).sort()

      const getTeamName = (slug: string) => availableTeams.value.find(t => t.slug === slug)?.name || slug

      const makeLineDataset = (td: PerTeamData, key: LineMetricKey, label: string, idx: number): ChartDataset<'line', number[]> => {
        const color = CHART_COLORS[idx % CHART_COLORS.length]!
        return {
          label: `${getTeamName(td.slug)} — ${label}`,
          data: days.map(day => {
            const m = td.metrics.find(d => d.day === day)
            return m ? (m[key] || 0) : 0
          }),
          backgroundColor: color.bg,
          borderColor: color.border,
          tension: 0.1
        }
      }

      acceptanceRateCountChartData.value = {
        labels: days,
        datasets: loaded.map((td, i) => makeLineDataset(td, 'acceptance_rate_by_count', 'Acceptance Rate (%)', i))
      }
      // Active users as a share of team size, so a 40-person team does not
      // simply outrank a 5-person one. Teams whose size is unknown keep their
      // raw count, plotted against a second axis to avoid implying a share.
      activeUsersChartData.value = {
        labels: days,
        datasets: loaded.map((td, idx) => {
          const color = CHART_COLORS[idx % CHART_COLORS.length]!
          const knownSize = td.memberCount > 0
          return {
            label: `${getTeamName(td.slug)} — ${knownSize ? 'Active Users (% of members)' : 'Active Users (count)'}`,
            data: days.map(day => {
              const count = td.reportData.find(d => d.day === day)?.daily_active_users
                ?? td.metrics.find(m => m.day === day)?.total_active_users
                ?? 0
              return knownSize ? adoptionPct(count, td.memberCount)! : count
            }),
            backgroundColor: color.bg,
            borderColor: color.border,
            borderDash: knownSize ? undefined : [5, 4],
            yAxisID: knownSize ? 'y' : 'yCount',
            tension: 0.1
          }
        })
      }

      // Editor usage as a share of each team's own interactions.
      const editorSharesByTeam = loaded.map(td => editorSharePct(td.reportData))
      const allEditors = [...new Set(editorSharesByTeam.flatMap(shares => Object.keys(shares)))].sort()
      editorBarChartData.value = {
        labels: allEditors,
        datasets: loaded.map((td, idx) => ({
          label: getTeamName(td.slug),
          data: allEditors.map(editor => editorSharesByTeam[idx]![editor] || 0),
          backgroundColor: CHART_COLORS[idx % CHART_COLORS.length]!.border,
          borderColor: CHART_COLORS[idx % CHART_COLORS.length]!.border,
          borderWidth: 1
        }))
      }

      // For single team: load user metrics non-fatally
      if (singleTeamMode.value && selectedTeams.value[0]) {
        await loadUserMetricsForTeam(selectedTeams.value[0])
      } else {
        singleTeamUserMetrics.value = []
        userMetricsError.value = null
      }
      } finally {
        isLoading.value = false
      }
    }

    onMounted(async () => {
      // For enterprise scope, detect Full GHEC and load orgs before teams
      await loadEnterpriseOrgs()
      await loadTeams()
      // Pre-fetch all user metrics so ReportsToFilter can match Entra UPNs to logins
      if (props.entraEnabled) {
        await loadAllUserMetrics()
        // Signal ReportsToFilter to auto-activate if a UPN was provided via URL
        if (props.initialUpn) {
          resolvedInitialUpn.value = props.initialUpn
        }
      }
    })

    watch(selectedTeams, async () => { await updateChartData() })

    watch(selectedOrg, async (org) => {
      // When org selection changes, clear team selection and reload teams for that org
      selectedTeams.value = []
      try {
        await loadTeams(org || undefined)
      } catch {
        availableTeams.value = []
      }
    })

    watch(() => props.dateRange, async () => {
      entraOrgData.value = null
      if (entraFilterActive.value) loadEntraOrgMetrics()
      await updateChartData()
    }, { deep: true })

    return {
      // state
      availableTeams,
      selectedTeams,
      isLoading,
      chartColumns,
      perTeamData,
      // Full GHEC org support
      isFullGhec,
      availableOrgs,
      selectedOrg,
      // modes
      singleTeamMode,
      comparisonMode,
      singleTeamName,
      // single team computed
      singleTeamKPIs,
      singleTeamAcceptanceRateData,
      singleTeamActiveUsersData,
      singleTeamLangDonutData,
      topLanguages,
      singleTeamEditorBarData,
      singleTeamModelsData,
      singleTeamModelUsageOverTimeData,
      singleTeamFeatureUsageData,
      // user metrics
      singleTeamUserMetrics,
      sortedUserMetrics,
      userMetricsError,
      userMetricsLoading,
      isUsageAdmin,
      // Entra org filter
      entraFilterLogins,
      entraFilterLabel,
      entraFilterUpn,
      entraFilterActive,
      entraOnlyMode,
      allUserMetrics,
      entraUserMetricsLoading,
      entraOrgData,
      entraOrgLoading,
      onEntraSelect,
      resolvedInitialUpn,
      getReportsToUrl,
      // comparison
      comparisonSummaryCards,
      comparisonModelsData,
      comparisonTeams,
      singleTeamPrParams,
      teamPrParams,
      setTeamPrMetrics,
      acceptanceRateCountChartData,
      activeUsersChartData,
      editorBarChartData,
      // chart options
      compactLineOptions,
      donutOptions,
      horizontalBarOptions,
      groupedBarOptions,
      percentBarOptions,
      activeUsersOptions,
      // helpers
      scopeType,
      clearSelection,
      getTeamDetailUrl,
      isHistoricalMode,
      dateRangeDesc: props.dateRangeDescription
    }
  }
})
</script>

<style scoped>

.lang-rate-table :deep(th) {
  font-size: 0.75rem;
  font-weight: 600;
  white-space: nowrap;
}

.lang-rate-table :deep(td) {
  font-size: 0.8rem;
}

.metric-tooltip {
  max-width: 300px;
}

.tooltip-text {
  font-size: 0.85rem;
}
</style>