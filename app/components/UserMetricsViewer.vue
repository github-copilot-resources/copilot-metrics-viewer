<template>
  <div>
    <!-- Info panel — same style as Organization tab -->
    <v-card variant="outlined" class="mx-4 mt-3 mb-2 pa-3" density="compact">
      <div class="d-flex flex-wrap align-start gap-2 text-body-2">
        <div class="mr-3" style="flex: 1; min-width: 250px;">
          <div class="d-flex align-center gap-2">
            <div class="font-weight-bold text-body-1 mb-1">👤 User Metrics</div>
          </div>
          <div class="text-medium-emphasis">
            Per-user Copilot activity breakdown for the reporting period. Shows interactions, code
            completions, acceptance rates, and AI-generated lines of code per developer.
            KPI tiles are scope-wide; tables and detail charts include only permitted user details.
          </div>
        </div>
        <v-divider vertical class="mx-2 hidden-sm-and-down" />
        <div class="d-flex flex-column gap-1">
          <div class="text-caption text-medium-emphasis font-weight-medium mb-1">LEARN MORE</div>
          <a
            href="https://docs.github.com/en/copilot/reference/interpret-copilot-metrics" target="_blank" rel="noopener"
             class="text-decoration-none d-flex align-center gap-1 text-body-2" style="color: inherit;">
            <v-icon size="x-small" color="primary">mdi-open-in-new</v-icon>
            <span class="text-primary">Interpreting Copilot metrics</span>
          </a>
          <a
            href="https://docs.github.com/en/copilot/tutorials/roll-out-at-scale" target="_blank" rel="noopener"
             class="text-decoration-none d-flex align-center gap-1 text-body-2" style="color: inherit;">
            <v-icon size="x-small" color="primary">mdi-open-in-new</v-icon>
            <span class="text-primary">Rolling out at scale</span>
          </a>
        </div>
      </div>
    </v-card>

    <!-- Understanding metrics — collapsible, at the top -->
    <v-expansion-panels variant="accordion" class="mx-4 mb-3">
      <v-expansion-panel>
        <v-expansion-panel-title>
          <v-icon size="small" class="mr-2">mdi-information-outline</v-icon>
          Understanding your metrics
        </v-expansion-panel-title>
        <v-expansion-panel-text>
          <div class="text-body-2">
            <h4 class="mb-2">📊 What the numbers mean</h4>
            <ul class="ml-4 mb-3">
              <li><strong>Copilot LOC</strong> — total lines of code added via all Copilot features (completions, Chat apply/insert, Agent edits). Not limited to code completions.</li>
              <li><strong>Acceptance Rate</strong> — measures <em>inline code completions only</em> (ghost-text). Does not include Chat, Agent, CLI, or GitHub.com interactions.</li>
              <li><strong>Interactions</strong> — all user-initiated events across features (completions, chat messages, agent requests).</li>
              <li><strong>Chat</strong> — activity across Copilot Chat modes (ask, agent, edit, inline).</li>
              <li><strong>Agent</strong> — activity specifically in agent mode and agent edit. Low acceptance rates are expected for agent-heavy users.</li>
              <li><strong>Agent LOC</strong> — lines added specifically by agent features. Compare with Copilot LOC to see agent share of a user's output.</li>
            </ul>
            <h4 class="mb-2">🔍 What's not captured per user</h4>
            <ul class="ml-4 mb-3">
              <li><strong>Copilot CLI</strong> — tracked only as an org-level aggregate; no per-user breakdown.</li>
              <li><strong>GitHub.com Copilot</strong> (PR summaries, issue chat) — partially appears under Chat features but detailed stats are aggregate-only.</li>
            </ul>
            <h4 class="mb-2">🎯 AI adoption phases</h4>
            <ul class="ml-4 mb-3">
              <li>GitHub assigns each user an <strong>AI adoption phase</strong> each day, returned on every user row as <code>ai_adoption_phase</code> with a <code>phase</code> label, a <code>phase_number</code>, and a classifier <code>version</code>.</li>
              <li>The documented label values are <strong>No Cohort</strong> (the default, <code>phase_number: 0</code>), <strong>Phase 1</strong>, <strong>Phase 2</strong>, and <strong>Phase 3</strong>. Higher phase numbers correspond to deeper Copilot adoption.</li>
              <li>GitHub does <em>not</em> publish the specific activity thresholds it uses to place a user into each phase — only the labels themselves. New phases may appear as the classifier evolves.</li>
              <li>See the
                <a
                  href="https://docs.github.com/en/copilot/reference/copilot-usage-metrics/copilot-usage-metrics"
                  target="_blank"
                  rel="noopener noreferrer"
                >Copilot usage metrics reference</a> for the authoritative field definitions.</li>
            </ul>
            <h4 class="mb-2">💡 Tips</h4>
            <ul class="ml-4 mb-2">
              <li>A low acceptance rate doesn't mean low value — Chat/Agent users get significant value without inline completions.</li>
              <li>Look at <strong>Active Days</strong> and <strong>Interactions</strong> for a fuller picture of engagement.</li>
              <li>If Copilot LOC ≈ Agent LOC, the user is primarily agent-driven.</li>
            </ul>
          </div>
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>

    <!-- Summary tiles -->
    <div class="tiles-container">
      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <v-tooltip location="bottom" open-on-hover open-delay="200" close-delay="200">
            <template #activator="{ props }">
              <div v-bind="props" class="tiles-text">
                <div class="text-h6 mb-1">Total Users</div>
                <div class="text-caption text-medium-emphasis">Scope-wide users in reporting period</div>
                <p class="kpi-value text-primary mt-1">{{ totalUsers ?? 'Unavailable' }}</p>
              </div>
            </template>
            <v-card class="pa-3 metric-tooltip">
              <span class="tooltip-text">Users in the authorized reporting data for this period. Team views also include inactive team members with no reported usage.</span>
            </v-card>
          </v-tooltip>
        </v-card-item>
      </v-card>

      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <v-tooltip location="bottom" open-on-hover open-delay="200" close-delay="200">
            <template #activator="{ props }">
              <div v-bind="props" class="tiles-text">
                <div class="text-h6 mb-1">Active Users</div>
                <div class="text-caption text-medium-emphasis">Active ≥ 7 days</div>
                <p class="kpi-value text-success mt-1">{{ activeUsers ?? 'Unavailable' }}</p>
                <v-progress-linear v-if="totalUsers !== null && activeUsers !== null" :model-value="totalUsers > 0 ? (activeUsers / totalUsers) * 100 : 0" color="success" bg-color="#C8E6C9" rounded height="6" class="mt-2 mx-2" />
              </div>
            </template>
            <v-card class="pa-3 metric-tooltip">
              <span class="tooltip-text">Users with at least 7 active days during the reporting window.</span>
            </v-card>
          </v-tooltip>
        </v-card-item>
      </v-card>

      <v-card elevation="4" color="surface" variant="elevated" class="my-2">
        <v-card-item>
          <v-tooltip location="bottom" open-on-hover open-delay="200" close-delay="200">
            <template #activator="{ props }">
              <div v-bind="props" class="tiles-text">
                <div class="text-h6 mb-1">Avg Acceptance Rate</div>
                <div class="text-caption text-medium-emphasis">Inline completions only</div>
                <p class="kpi-value text-info mt-1">{{ avgAcceptanceRate === null ? 'Unavailable' : `${avgAcceptanceRate}%` }}</p>
              </div>
            </template>
            <v-card class="pa-3 metric-tooltip">
              <span class="tooltip-text">Total accepted divided by total generated inline code completions across the scope. Does not include Chat, Agent, or CLI interactions.</span>
            </v-card>
          </v-tooltip>
        </v-card-item>
      </v-card>
    </div>

    <v-alert v-if="!summary" type="info" variant="tonal" class="mx-4 my-2">
      Scope-wide user summary unavailable. Permitted detail rows are not scope-wide totals.
    </v-alert>
    <div class="text-subtitle-1 font-weight-medium mx-4 mt-4">Permitted user details — tables and detail charts</div>
    <!-- Charts -->
    <v-container v-if="userMetrics.length > 0" :fluid="chartColumns === 'full'" :class="['elevation-2 mt-2 mb-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
      <div class="d-flex justify-end mb-2">
        <v-btn-toggle v-model="chartColumns" density="compact" variant="outlined" mandatory>
          <v-btn value="1" size="small" title="Single column" aria-label="Single column layout" :aria-pressed="chartColumns === '1'"><v-icon size="18">mdi-view-agenda</v-icon></v-btn>
          <v-btn value="2" size="small" title="Two columns" aria-label="Two column layout" :aria-pressed="chartColumns === '2'"><v-icon size="18">mdi-view-grid</v-icon></v-btn>
          <v-btn value="full" size="small" title="Full width" aria-label="Full width layout" :aria-pressed="chartColumns === 'full'"><v-icon size="18">mdi-fullscreen</v-icon></v-btn>
        </v-btn-toggle>
      </div>
      <v-row class="mt-0 mb-2">
        <!-- Top users by interactions -->
        <v-col cols="12" :md="chartColumns === '2' ? 7 : 12">
          <v-card variant="outlined" class="pa-4">
            <div class="text-subtitle-1 font-weight-medium mb-1">Top Users by Interactions</div>
            <div class="text-caption text-medium-emphasis mb-3">Total Copilot interactions per developer (chat + completions + agent)</div>
            <div style="height:280px">
              <Bar :data="topUsersChartData" :options="topUsersOptions" />
            </div>
          </v-card>
        </v-col>

        <!-- User engagement distribution -->
        <v-col cols="12" :md="chartColumns === '2' ? 5 : 12">
          <v-card variant="outlined" class="pa-4">
            <div class="text-subtitle-1 font-weight-medium mb-1">Engagement Distribution</div>
            <div class="text-caption text-medium-emphasis mb-3">
              High ≥ 14 active days · Medium 7–13 · Low 1–6 · Inactive 0
            </div>
            <div style="height:280px">
              <Doughnut :data="distributionChartData" :options="distributionOptions" />
            </div>
          </v-card>
        </v-col>

        <!-- AI adoption-phase mix — only rendered when at least one user has
             an ai_adoption_phase value (older deployments / unsupported scopes
             return nothing). -->
        <v-col v-if="hasAdoptionPhaseData" cols="12" :md="chartColumns === '2' ? 7 : 12">
          <v-card variant="outlined" class="pa-4">
            <div class="text-subtitle-1 font-weight-medium mb-1">AI Adoption Phase Mix</div>
            <div class="text-caption text-medium-emphasis mb-3">
              Most recent <code>ai_adoption_phase</code> per user. GitHub groups
              users into phases (<code>No Cohort</code>, <code>Phase 1</code>,
              <code>Phase 2</code>, <code>Phase 3</code>); higher numbers mean
              deeper adoption. GitHub does not publish the activity thresholds
              for each phase.
            </div>
            <div style="height:280px">
              <Doughnut :data="adoptionPhaseChartData" :options="distributionOptions" />
            </div>
          </v-card>
        </v-col>

        <!-- Top users by active days — most consistent Copilot users. Fills the
             slot next to AI Adoption Phase Mix. -->
        <v-col v-if="hasActiveUsers" cols="12" :md="chartColumns === '2' ? 5 : 12">
          <v-card variant="outlined" class="pa-4">
            <div class="text-subtitle-1 font-weight-medium mb-1">Top Users by Active Days</div>
            <div class="text-caption text-medium-emphasis mb-3">Who's using Copilot most consistently in this period</div>
            <div style="height:280px">
              <Bar :data="topActiveUsersChartData" :options="topActiveUsersOptions" />
            </div>
          </v-card>
        </v-col>
      </v-row>
    </v-container>

    <!-- Search and filter controls -->
    <v-main class="p-1" style="min-height: 300px;">
      <v-container :fluid="chartColumns === 'full'" :class="['elevation-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
        <br>
        <h2>Per-User Copilot Usage Metrics</h2>
        <div class="text-caption mb-4">{{ dateRangeDescription }}</div>

        <!-- Issue #398: non-admin callers see only their own row server-side.
             Explain this so the page doesn't look broken. -->
        <v-alert
          v-if="showRestrictionBanner"
          type="info"
          variant="tonal"
          density="compact"
          class="mb-4"
        >
          <div class="text-body-2">
            <strong>Showing only your own data.</strong> Per-user breakdowns for
            other organization members are restricted to administrators.
          </div>
        </v-alert>

        <!-- Understanding your metrics moved to top of page -->
        <v-row class="mb-4" align="center">
          <v-col cols="12" md="4">
            <v-text-field
              v-model="search"
              prepend-inner-icon="mdi-magnify"
              label="Search users…"
              placeholder="Search users…"
              single-line
              hide-details
              density="compact"
              variant="outlined"
              clearable
            />
          </v-col>
          <v-col cols="12" md="3">
            <v-select
              v-model="activityFilter"
              :items="activityFilterOptions"
              :menu-props="{ zIndex: 2400 }"
              label="Activity filter"
              density="compact"
              variant="outlined"
              hide-details
            />
          </v-col>
        </v-row>

        <v-data-table
          :headers="tableHeaders"
          :items="filteredUsers"
          :items-per-page="25"
          :items-per-page-options="[10, 25, 50, 100]"
          :search="search"
          class="elevation-1"
          density="comfortable"
        >
          <template #top="{ sortBy }">
            <CsvExportButton
              data-testid="user-metrics-export" :headers="exportHeaders" :items="filteredUsers" :format-row="formatExportUser"
              :search="search" :sort-by="sortBy" filename="user-metrics.csv" />
          </template>
          <template #item="{ item }">
            <tr>
              <td>
                <v-chip
                  tag="button"
                  type="button"
                  :aria-pressed="selectedUserLogin === item.login"
                  :color="selectedUserLogin === item.login ? 'indigo' : getActivityColor(item.total_active_days)"
                  :variant="selectedUserLogin === item.login ? 'elevated' : 'flat'"
                  size="small"
                  style="cursor: pointer;"
                  :title="`Activity: ${getActivityLabel(item.total_active_days)} — ${item.total_active_days} active days. ${selectedUserLogin === item.login ? 'Click to clear filter' : 'Click to filter charts'}`"
                  :aria-label="`Activity: ${getActivityLabel(item.total_active_days)} for ${item.login}, ${item.total_active_days} active days. ${selectedUserLogin === item.login ? 'Click to clear filter' : 'Click to filter charts'}`"
                  @click="toggleUserSelection(item.login)"
                >
                  {{ item.login }}
                  <span class="activity-band-label ml-1 text-caption">({{ getActivityLabel(item.total_active_days) }})</span>
                </v-chip>
              </td>
              <td class="text-center">{{ item.total_active_days }}</td>
              <td class="text-center">{{ item.user_initiated_interaction_count.toLocaleString() }}</td>
              <td class="text-center">{{ item.code_generation_activity_count.toLocaleString() }}</td>
              <td class="text-center">{{ item.code_acceptance_activity_count.toLocaleString() }}</td>
              <td class="text-center">{{ getAcceptanceRate(item) }}%</td>
              <td class="text-center">
                <v-tooltip v-if="item.loc_added_sum > 0" location="top" :z-index="2147483647">
                  <template #activator="{ props: tip }">
                    <span v-bind="tip" class="font-weight-medium" style="cursor: help;">{{ item.loc_added_sum.toLocaleString() }}</span>
                  </template>
                  <v-card class="pa-3 metric-tooltip">
                    <span class="tooltip-text" style="white-space: pre-line">{{ getLocBreakdown(item) }}</span>
                  </v-card>
                </v-tooltip>
                <span v-else class="text-disabled">0</span>
              </td>
              <td class="text-center">{{ getTopIde(item) }}</td>
              <td class="text-center">{{ getTopLanguage(item) }}</td>
              <td class="text-center">
                <v-tooltip v-if="getChatInteractions(item) > 0" location="top" :z-index="2147483647">
                  <template #activator="{ props: tip }">
                    <span v-bind="tip" class="text-indigo font-weight-medium" style="cursor: help;">{{ getChatInteractions(item).toLocaleString() }}</span>
                  </template>
                  <v-card class="pa-3 metric-tooltip">
                    <span class="tooltip-text" style="white-space: pre-line">{{ getFeatureTooltip(item, CHAT_FEATURES) }}</span>
                  </v-card>
                </v-tooltip>
                <span v-else class="text-disabled">0</span>
              </td>
              <td class="text-center">
                <v-tooltip v-if="getAgentActivity(item) > 0" location="top" :z-index="2147483647">
                  <template #activator="{ props: tip }">
                    <span v-bind="tip" class="text-deep-purple font-weight-medium" style="cursor: help;">{{ getAgentActivity(item).toLocaleString() }}</span>
                  </template>
                  <v-card class="pa-3 metric-tooltip">
                    <span class="tooltip-text" style="white-space: pre-line">{{ getFeatureTooltip(item, AGENT_FEATURES) }}</span>
                  </v-card>
                </v-tooltip>
                <span v-else class="text-disabled">0</span>
              </td>
              <td class="text-center">
                <span v-if="getAgentLoc(item) > 0" class="font-weight-medium">{{ getAgentLoc(item).toLocaleString() }}</span>
                <span v-else class="text-disabled">0</span>
              </td>
              <td class="text-center">
                <span v-if="typeof item.ai_credits_used === 'number'" class="font-weight-medium text-cyan-darken-2">
                  {{ item.ai_credits_used.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}
                </span>
                <span v-else class="text-disabled" title="ai_credits_used is not yet reported by GitHub for this period">—</span>
              </td>
              <td class="text-center">
                <v-chip
v-if="item.ai_adoption_phase"
                  size="x-small"
                  variant="outlined"
                  :color="adoptionPhaseColor(item.ai_adoption_phase.phase_number)"
                  :title="`${item.ai_adoption_phase.phase} (${item.ai_adoption_phase.version})`">
                  {{ item.ai_adoption_phase.phase_number }}
                </v-chip>
                <span v-else class="text-disabled" title="GitHub did not report an AI adoption phase for this user">—</span>
              </td>
              <td class="text-center">
                <v-btn
                  v-if="showTrendButtons"
                  icon
                  size="x-small"
                  variant="text"
                  :title="`View trend for ${item.login}`"
                  :aria-label="`View trend for ${item.login}`"
                  @click="openUserTrend(item.login)"
                >
                  <v-icon>mdi-chart-line</v-icon>
                </v-btn>
              </td>
            </tr>
          </template>
        </v-data-table>
      </v-container>
    </v-main>

    <!-- User Drill-Down Charts -->
    <v-main class="p-1">
      <v-container :fluid="chartColumns === 'full'" :class="['elevation-2 mt-2 mb-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
        <!-- Header row -->
        <div class="d-flex align-center justify-space-between flex-wrap gap-2 mb-3 pt-2">
          <div>
            <div class="text-subtitle-1 font-weight-medium">
              <v-icon size="small" class="mr-1">mdi-chart-bar</v-icon>
              {{ selectedUser ? selectedUser.login + ' — User Insights' : 'User Insights' }}
            </div>
            <div class="text-caption text-medium-emphasis">
              {{ selectedUser
                ? 'Filtered to selected user. Click the badge again to clear.'
                : 'Click a user badge in the table to drill down into their usage.' }}
            </div>
          </div>
          <div class="d-flex align-center gap-2">
            <v-chip
              v-if="isUserHiddenByFilter"
              color="warning"
              size="small"
              closable
              @click:close="selectedUserLogin = null"
            >
              {{ selectedUserLogin }} (hidden by filter)
            </v-chip>
            <v-chip
              v-if="selectedUser"
              color="indigo"
              size="small"
              closable
              @click:close="selectedUserLogin = null"
            >
              {{ selectedUser.login }}
            </v-chip>
          </div>
        </div>

        <v-row>
          <!-- Empty state when no user selected -->
          <v-col v-if="!selectedUser" cols="12">
            <v-alert
              type="info"
              variant="tonal"
              density="compact"
              icon="mdi-cursor-pointer"
              class="mb-2"
            >
              <strong>Select a user</strong> from the table above to see their individual usage details, language breakdown, model preferences, and activity history.
            </v-alert>
          </v-col>

          <!-- 1. Language Distribution -->
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card variant="outlined" class="pa-4">
              <div class="text-subtitle-2 font-weight-medium mb-1">Language Distribution</div>
              <div class="text-caption text-medium-emphasis mb-3">Code completions by language (top 10)</div>
              <div style="height: 240px;">
                <Doughnut v-if="langDistChartData.labels.length" :data="langDistChartData" :options="langDistOptions" />
                <div v-else class="d-flex align-center justify-center fill-height text-disabled text-caption">No language data available</div>
              </div>
            </v-card>
          </v-col>

          <!-- 2. Feature Usage by Category -->
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card variant="outlined" class="pa-4">
              <div class="text-subtitle-2 font-weight-medium mb-1">Feature Usage</div>
              <div class="text-caption text-medium-emphasis mb-3">Interactions by feature category</div>
              <div style="height: 240px;">
                <Bar :data="featureUsageChartData" :options="featureUsageOptions" />
              </div>
            </v-card>
          </v-col>

          <!-- 3. Top Models by Interactions -->
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card variant="outlined" class="pa-4">
              <div class="text-subtitle-2 font-weight-medium mb-1">Top Models by Interactions</div>
              <div class="text-caption text-medium-emphasis mb-3">Most used AI models</div>
              <div style="height: 240px;">
                <Bar v-if="topModelsChartData.labels.length" :data="topModelsChartData" :options="topModelsOptions" />
                <div v-else class="d-flex align-center justify-center fill-height text-disabled text-caption">No model data available</div>
              </div>
            </v-card>
          </v-col>

          <!-- 4. Activity Over Time -->
          <v-col cols="12" :md="chartColumns === '2' ? 6 : 12">
            <v-card variant="outlined" class="pa-4">
              <div class="text-subtitle-2 font-weight-medium mb-1">Activity Over Time</div>
              <div class="text-caption text-medium-emphasis mb-3">
                {{ selectedUser ? selectedUser.login + '\'s stored snapshots' : 'Select a user to see their history' }}
              </div>
              <div style="height: 240px;" class="d-flex align-center justify-center">
                <v-progress-circular v-if="chartTrendLoading" indeterminate color="indigo" size="36" />
                <div v-else-if="!selectedUser" class="text-center text-disabled text-caption">
                  <v-icon size="40" class="mb-2 d-block" style="opacity:0.3;">mdi-cursor-pointer</v-icon>
                  Click a user badge to view their activity history
                </div>
                <div v-else-if="chartTrendData.length === 0" class="text-disabled text-caption">
                  No historical snapshots for {{ selectedUser.login }}
                </div>
                <LineChart v-else style="width:100%;height:100%;" :data="chartTrendChartData" :options="chartTrendOptions" />
              </div>
            </v-card>
          </v-col>
        </v-row>
      </v-container>
    </v-main>

    <!-- Per-user trend dialog -->
    <v-dialog v-model="trendDialog" max-width="760">
      <v-card>
        <v-card-title class="d-flex justify-space-between align-center">
          <span>Activity Trend — {{ trendLogin }}</span>
          <v-btn icon variant="text" aria-label="Close activity trend dialog" @click="trendDialog = false"><v-icon>mdi-close</v-icon></v-btn>
        </v-card-title>
        <v-card-text>
          <div v-if="trendLoading" class="d-flex justify-center py-8">
            <v-progress-circular indeterminate color="indigo" />
          </div>
          <v-alert v-else-if="trendError" type="error" density="compact" class="my-4">{{ trendError }}</v-alert>
          <div v-else-if="trendData.length === 0" class="text-center py-8 text-disabled">
            No historical data available for this user yet.
          </div>
          <div v-else>
            <div class="text-caption mb-4">28-day rolling window snapshots stored by the sync job</div>
            <LineChart :data="trendChartData" :options="trendChartOptions" />
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- User metrics history chart (historical / DB mode only) -->
    <div v-if="userMetricsHistory.length > 0">
      <v-main class="p-1">
        <v-container :fluid="chartColumns === 'full'" :class="['elevation-2', chartColumns === 'full' ? 'px-0' : 'px-4']">
          <br>
          <h2>User Metrics History</h2>
          <div class="text-caption mb-4">Trends across stored 28-day snapshots</div>
          <div style="height: 320px; position: relative;">
            <LineChart :data="historyChartData" :options="historyChartOptions" />
          </div>
          <br>
          <v-data-table
            :headers="historyHeaders"
            :items="userMetricsHistory"
            :items-per-page="10"
            class="elevation-1 mt-4"
            density="comfortable"
          >
            <template #top="{ sortBy }"><CsvExportButton :headers="historyHeaders" :items="userMetricsHistory" :sort-by="sortBy" filename="userMetricsHistory.csv" /></template>
            <template #item="{ item }">
              <tr>
                <td>{{ item.report_end_day }}</td>
                <td class="text-center">{{ item.total_users }}</td>
                <td class="text-center">{{ item.active_users }}</td>
                <td class="text-center">{{ item.avg_acceptance_rate }}%</td>
              </tr>
            </template>
          </v-data-table>
        </v-container>
      </v-main>
    </div>
  </div>
</template>

<script lang="ts">
import CsvExportButton from './CsvExportButton.vue';
import { defineComponent, ref, computed, watch, onMounted, type PropType } from 'vue';
import type { UserTotals } from '../../server/services/github-copilot-usage-api';
import type { UserSummary } from '#shared/utils/anonymous-kpis';
import type { UserMetricsHistoryEntry, UserTimeSeriesEntry } from '../../server/storage/user-metrics-storage';
import { CHAT_FEATURES, AGENT_FEATURES, COMPLETION_FEATURES, FEATURE_LABELS } from '../../shared/utils/feature-classification';
import { Line as LineChart, Bar, Doughnut } from 'vue-chartjs';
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
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, Title, Tooltip, Legend);

export default defineComponent({
  name: 'UserMetricsViewer',
  components: { LineChart, Bar, Doughnut, CsvExportButton },
  props: {
    summary: {
      type: Object as PropType<UserSummary | null>,
      default: null
    },
    userMetrics: {
      type: Array as PropType<UserTotals[]>,
      default: () => []
    },
    dateRangeDescription: {
      type: String,
      default: 'Over the last 28 days'
    },
    /** Time-series snapshots from DB (historical mode). Empty array hides the chart. */
    userMetricsHistory: {
      type: Array as PropType<UserMetricsHistoryEntry[]>,
      default: () => []
    },
    /** Query params forwarded to /api/user-metrics-history?login= (scope, org/ent). */
    queryParams: {
      type: Object as PropType<Record<string, string>>,
      default: () => ({})
    },
    /** Email of the logged-in user (unused here; kept for compat). */
    sessionEmail: {
      type: String,
      default: ''
    }
  },
  setup(props) {
    const search = ref('');
    const activityFilter = ref('all');

    // ── Issue #398: usage-admin probe for restriction banner ───────────────
    // Non-admins receive only their own row from /api/user-metrics. Probe the
    // session's admin status so we can render an explanatory banner instead
    // of leaving the page looking like the data is missing/broken.
    const isUsageAdmin = ref<boolean | null>(null);
    onMounted(async () => {
      try {
        const probe = await $fetch<{ isUsageAdmin: boolean }>('/api/auth/usage-admin');
        isUsageAdmin.value = !!probe?.isUsageAdmin;
      } catch {
        isUsageAdmin.value = false;
      }
    });
    const showRestrictionBanner = computed(() =>
      isUsageAdmin.value === false && props.userMetrics.length <= 1
    );

    // ── User selection for drill-down charts ───────────────────────────────
    const selectedUserLogin = ref<string | null>(null);

    const selectedUser = computed(() =>
      props.userMetrics.find(u => u.login === selectedUserLogin.value) ?? null
    );

    function toggleUserSelection(login: string) {
      selectedUserLogin.value = selectedUserLogin.value === login ? null : login;
    }

    // ── Per-user trend dialog ──────────────────────────────────────────────
    const trendDialog  = ref(false);
    const trendLogin   = ref('');
    const trendLoading = ref(false);
    const trendError   = ref('');
    const trendData    = ref<UserTimeSeriesEntry[]>([]);

    const showTrendButtons = computed(() => props.userMetricsHistory.length > 0);

    async function openUserTrend(login: string) {
      trendLogin.value   = login;
      trendData.value    = [];
      trendError.value   = '';
      trendLoading.value = true;
      trendDialog.value  = true;

      try {
        const params = new URLSearchParams({ ...props.queryParams, login });
        const data = await $fetch<UserTimeSeriesEntry[]>(`/api/user-metrics-history?${params}`);
        trendData.value = data;
      } catch (err) {
        console.error('Failed to load user trend:', err);
        trendError.value = 'Could not load trend data. Please try again later.';
      } finally {
        trendLoading.value = false;
      }
    }

    const trendChartData = computed(() => {
      const datasets = [
        {
          label: 'Active Days',
          data: trendData.value.map(e => e.total_active_days),
          borderColor: 'rgba(63, 81, 181, 1)',
          backgroundColor: 'rgba(63, 81, 181, 0.15)',
          fill: true,
          tension: 0.3,
          yAxisID: 'yDays',
        },
        {
          label: 'Acceptance Rate %',
          data: trendData.value.map(e => e.acceptance_rate),
          borderColor: 'rgba(76, 175, 80, 1)',
          backgroundColor: 'rgba(76, 175, 80, 0.1)',
          fill: false,
          tension: 0.3,
          yAxisID: 'yRate',
        },
        {
          label: 'Completions',
          data: trendData.value.map(e => e.code_generation_activity_count),
          borderColor: 'rgba(255, 152, 0, 0.9)',
          backgroundColor: 'rgba(255, 152, 0, 0.1)',
          fill: false,
          tension: 0.3,
          yAxisID: 'yCount',
        },
      ];
      return { labels: trendData.value.map(e => e.report_end_day), datasets };
    });

    const trendChartOptions = {
      responsive: true,
      maintainAspectRatio: true,
      layout: { padding: { top: 10, bottom: 20 } },
      scales: {
        yDays: { type: 'linear' as const, position: 'left'  as const, beginAtZero: true, title: { display: true, text: 'Days / Count' } },
        yRate: { type: 'linear' as const, position: 'right' as const, beginAtZero: true, max: 120, title: { display: true, text: 'Rate %' }, grid: { drawOnChartArea: false } },
        yCount: { display: false },
      },
    };

    const activityFilterOptions = [
      { title: 'All users', value: 'all' },
      { title: 'Active (≥ 7 days)', value: 'active' },
      { title: 'Occasional (1–6 days)', value: 'occasional' },
      { title: 'Inactive (0 days)', value: 'inactive' }
    ];

    const totalUsers = computed(() => props.summary?.total_users ?? null);
    const activeUsers = computed(() => props.summary?.active_users ?? null);

    const avgAcceptanceRate = computed(() => {
      if (!props.summary) return null;
      const { generated: totalGenerated, accepted: totalAccepted } = props.summary;
      if (totalGenerated === 0) return '0.0';
      return ((totalAccepted / totalGenerated) * 100).toFixed(1);
    });

    const orgFilteredUsers = computed(() => props.userMetrics);

    const filteredUsers = computed(() => {
      let result = [...orgFilteredUsers.value];

      if (activityFilter.value === 'active') {
        result = result.filter(u => u.total_active_days >= 7);
      } else if (activityFilter.value === 'occasional') {
        result = result.filter(u => u.total_active_days >= 1 && u.total_active_days < 7);
      } else if (activityFilter.value === 'inactive') {
        result = result.filter(u => u.total_active_days === 0);
      }

      return result;
    });

    // Source for drill-down charts: selected user or all filtered users
    const chartSource = computed(() =>
      selectedUser.value ? [selectedUser.value] : filteredUsers.value
    );

    const isUserHiddenByFilter = computed(() =>
      selectedUserLogin.value !== null &&
      !filteredUsers.value.some(u => u.login === selectedUserLogin.value)
    );

    // ── Drill-down Chart: Language Distribution ────────────────────────────
    const CHART_PALETTE = [
      '#4C8BF5', '#34A853', '#FBBC04', '#EA4335', '#AB47BC',
      '#00ACC1', '#FF7043', '#43A047', '#7E57C2', '#EC407A',
    ];

    const langDistChartData = computed(() => {
      const langMap = new Map<string, number>();
      for (const user of chartSource.value) {
        for (const entry of user.totals_by_language_feature || []) {
          langMap.set(entry.language, (langMap.get(entry.language) ?? 0) + entry.code_generation_activity_count);
        }
      }
      const sorted = [...langMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
      return {
        labels: sorted.map(([lang]) => lang),
        datasets: [{ data: sorted.map(([, v]) => v), backgroundColor: CHART_PALETTE, borderWidth: 1 }],
      };
    });

    const langDistOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'right' as const, labels: { boxWidth: 12, padding: 8, font: { size: 11 } } } },
    };

    // ── Drill-down Chart: Feature Usage ────────────────────────────────────
    const featureUsageChartData = computed(() => {
      const featureMap = new Map<string, number>();
      for (const user of chartSource.value) {
        for (const entry of user.totals_by_feature || []) {
          featureMap.set(entry.feature, (featureMap.get(entry.feature) ?? 0) +
            entry.user_initiated_interaction_count + entry.code_generation_activity_count);
        }
      }
      const chatOnly = CHAT_FEATURES.filter(f => !AGENT_FEATURES.includes(f));
      const categories = [
        { label: 'Completions', features: COMPLETION_FEATURES, color: 'rgba(54, 162, 235, 0.8)' },
        { label: 'Chat',        features: chatOnly,            color: 'rgba(63,  81, 181, 0.8)' },
        { label: 'Agent',       features: AGENT_FEATURES,      color: 'rgba(156, 39, 176, 0.8)' },
      ];
      const values = categories.map(cat => cat.features.reduce((sum, f) => sum + (featureMap.get(f) ?? 0), 0));
      return {
        labels: categories.map(c => c.label),
        datasets: [{ label: 'Interactions', data: values, backgroundColor: categories.map(c => c.color), borderRadius: 4 }],
      };
    });

    const featureUsageOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      scales: { x: { beginAtZero: true }, y: { ticks: { font: { size: 12 } } } },
      plugins: { legend: { display: false } },
    };

    // ── Drill-down Chart: Top Models ───────────────────────────────────────
    const topModelsChartData = computed(() => {
      const modelMap = new Map<string, number>();
      for (const user of chartSource.value) {
        for (const entry of user.totals_by_model_feature || []) {
          modelMap.set(entry.model, (modelMap.get(entry.model) ?? 0) + entry.user_initiated_interaction_count);
        }
      }
      const sorted = [...modelMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
      // Shorten long model names for readability
      const shortName = (m: string) => m.length > 30 ? m.slice(0, 28) + '…' : m;
      return {
        labels: sorted.map(([m]) => shortName(m)),
        datasets: [{ label: 'Interactions', data: sorted.map(([, v]) => v), backgroundColor: 'rgba(255, 152, 0, 0.8)', borderRadius: 4 }],
      };
    });

    const topModelsOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      scales: { x: { beginAtZero: true }, y: { ticks: { font: { size: 11 } } } },
      plugins: { legend: { display: false } },
    };

    // ── Drill-down Chart: Activity Over Time (selected user, historical) ───
    const chartTrendData = ref<UserTimeSeriesEntry[]>([]);
    const chartTrendLoading = ref(false);
    let chartTrendVersion = 0;

    watch(selectedUser, async (user) => {
      if (!user || !showTrendButtons.value) {
        chartTrendData.value = [];
        return;
      }
      const version = ++chartTrendVersion;
      chartTrendLoading.value = true;
      try {
        const params = new URLSearchParams({ ...props.queryParams, login: user.login });
        const data = await $fetch<UserTimeSeriesEntry[]>(`/api/user-metrics-history?${params}`);
        if (version === chartTrendVersion) chartTrendData.value = data;
      } catch {
        if (version === chartTrendVersion) chartTrendData.value = [];
      } finally {
        if (version === chartTrendVersion) chartTrendLoading.value = false;
      }
    });

    const chartTrendChartData = computed(() => ({
      labels: chartTrendData.value.map(e => e.report_end_day),
      datasets: [
        {
          label: 'Interactions',
          data: chartTrendData.value.map(e => e.user_initiated_interaction_count),
          borderColor: 'rgba(63, 81, 181, 1)',
          backgroundColor: 'rgba(63, 81, 181, 0.1)',
          fill: true, tension: 0.3, yAxisID: 'yCount',
        },
        {
          label: 'Acceptance Rate %',
          data: chartTrendData.value.map(e => e.acceptance_rate),
          borderColor: 'rgba(76, 175, 80, 1)',
          backgroundColor: 'rgba(76, 175, 80, 0.05)',
          fill: false, tension: 0.3, yAxisID: 'yRate',
        },
      ],
    }));

    const chartTrendOptions = {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        yCount: { type: 'linear' as const, position: 'left'  as const, beginAtZero: true, title: { display: true, text: 'Interactions' } },
        yRate:  { type: 'linear' as const, position: 'right' as const, beginAtZero: true, max: 120, title: { display: true, text: 'Rate %' }, grid: { drawOnChartArea: false } },
      },
      plugins: { legend: { position: 'bottom' as const } },
    };

    function getAcceptanceRate(user: UserTotals): string {
      if (user.code_generation_activity_count === 0) return '0.0';
      return ((user.code_acceptance_activity_count / user.code_generation_activity_count) * 100).toFixed(1);
    }

    function getActivityColor(activeDays: number): string {
      if (activeDays >= 14) return 'success';
      if (activeDays >= 7) return 'info';
      if (activeDays >= 1) return 'warning';
      return 'error';
    }

    function getActivityLabel(activeDays: number): string {
      if (activeDays >= 14) return 'High';
      if (activeDays >= 7) return 'Medium';
      if (activeDays >= 1) return 'Low';
      return 'Inactive';
    }

    function adoptionPhaseColor(phaseNumber: number): string {
      // Map GitHub's phase_number to a grey → green → blue → purple progression
      // so the chip color carries ordering at a glance. GitHub documents
      // phase_number 0 as "No Cohort" (default) and Phase 1..3 as increasing
      // adoption; we extend the palette for any future phases the API returns.
      switch (phaseNumber) {
        case 0: return 'grey';        // No Cohort
        case 1: return 'teal';        // Phase 1
        case 2: return 'blue';        // Phase 2
        case 3: return 'indigo';      // Phase 3
        case 4: return 'deep-purple'; // Phase 4 (future-proof)
        default: return 'grey';
      }
    }

    function getTopIde(user: UserTotals): string {
      if (!user.totals_by_ide || user.totals_by_ide.length === 0) return '—';
      const top = user.totals_by_ide.reduce((a, b) =>
        (a.user_initiated_interaction_count + a.code_generation_activity_count) >=
        (b.user_initiated_interaction_count + b.code_generation_activity_count) ? a : b
      );
      return top.ide;
    }

    function getTopLanguage(user: UserTotals): string {
      if (!user.totals_by_language_feature || user.totals_by_language_feature.length === 0) return '—';
      const langMap = new Map<string, number>();
      for (const entry of user.totals_by_language_feature) {
        langMap.set(entry.language, (langMap.get(entry.language) ?? 0) + entry.code_generation_activity_count);
      }
      let topLang = '—';
      let topCount = 0;
      for (const [lang, count] of langMap) {
        if (count > topCount) {
          topCount = count;
          topLang = lang;
        }
      }
      return topLang;
    }

    function hasFeatureActivity(user: UserTotals, features: string[]): boolean {
      if (!user.totals_by_feature) return false;
      return user.totals_by_feature.some(
        f => features.includes(f.feature) &&
          (f.user_initiated_interaction_count > 0 || f.code_generation_activity_count > 0),
      );
    }

    function getFeatureActivityCount(user: UserTotals, features: string[]): number {
      if (!user.totals_by_feature) return 0;
      return user.totals_by_feature
        .filter(f => features.includes(f.feature))
        .reduce((sum, f) => sum + f.user_initiated_interaction_count + f.code_generation_activity_count, 0);
    }

    function getChatInteractions(user: UserTotals): number {
      return getFeatureActivityCount(user, CHAT_FEATURES);
    }

    function getAgentActivity(user: UserTotals): number {
      return getFeatureActivityCount(user, AGENT_FEATURES);
    }

    function getFeatureLoc(user: UserTotals, features: string[]): number {
      if (!user.totals_by_feature) return 0;
      return user.totals_by_feature
        .filter(f => features.includes(f.feature))
        .reduce((sum, f) => sum + (f.loc_added_sum || 0), 0);
    }

    function getAgentLoc(user: UserTotals): number {
      return getFeatureLoc(user, AGENT_FEATURES);
    }

    function getLocBreakdown(user: UserTotals): string {
      const total = user.loc_added_sum || 0;
      const completionLoc = getFeatureLoc(user, COMPLETION_FEATURES);
      const chatLoc = getFeatureLoc(user, CHAT_FEATURES.filter(f => !AGENT_FEATURES.includes(f)));
      const agentLoc = getFeatureLoc(user, AGENT_FEATURES);
      const lines: string[] = [`Total Copilot LOC: ${total.toLocaleString()}`];
      if (completionLoc > 0) lines.push(`  Inline completions: ${completionLoc.toLocaleString()}`);
      if (chatLoc > 0) lines.push(`  Chat (ask/edit/inline): ${chatLoc.toLocaleString()}`);
      if (agentLoc > 0) lines.push(`  Agent: ${agentLoc.toLocaleString()}`);
      if (agentLoc > 0 && total > 0) {
        const pct = Math.round((agentLoc / total) * 100);
        lines.push(`${pct}% of LOC from agents`);
      }
      return lines.join('\n');
    }

    function usesChat(user: UserTotals): boolean {
      return hasFeatureActivity(user, CHAT_FEATURES);
    }

    function usesAgent(user: UserTotals): boolean {
      return hasFeatureActivity(user, AGENT_FEATURES);
    }

    function getFeatureTooltip(user: UserTotals, features: string[]): string {
      if (!user.totals_by_feature) return 'No feature data';
      const active = user.totals_by_feature.filter(
        f => features.includes(f.feature) &&
          (f.user_initiated_interaction_count > 0 || f.code_generation_activity_count > 0),
      );
      if (active.length === 0) return 'No activity';
      return active.map(f => {
        const label = FEATURE_LABELS[f.feature] || f.feature;
        const parts: string[] = [];
        if (f.user_initiated_interaction_count > 0)
          parts.push(`${f.user_initiated_interaction_count} interactions`);
        if (f.code_generation_activity_count > 0)
          parts.push(`${f.code_generation_activity_count} code gen`);
        if (f.loc_added_sum > 0)
          parts.push(`${f.loc_added_sum} LOC`);
        return `${label}: ${parts.join(', ')}`;
      }).join('\n');
    }

    const tableHeaders = computed(() => {
      // Derived columns have no matching field on the row, so Vuetify needs a value accessor to sort them.
      type Col = { title: string; key: string; sortable?: boolean; value?: (item: UserTotals) => unknown };
      const cols: Col[] = [
        { title: 'User',           key: 'login',                            sortable: true  },
        { title: 'Active Days',    key: 'total_active_days',                sortable: true  },
        { title: 'Interactions',   key: 'user_initiated_interaction_count', sortable: true  },
        { title: 'Completions',    key: 'code_generation_activity_count',   sortable: true  },
        { title: 'Accepted',       key: 'code_acceptance_activity_count',   sortable: true  },
        { title: 'Accept Rate',    key: 'acceptance_rate',                  sortable: true, value: u => Number(getAcceptanceRate(u)) },
        { title: 'Copilot LOC',  key: 'loc_added_sum',                    sortable: true  },
      ];
      cols.push(
        { title: 'Top IDE',        key: 'top_ide',                          sortable: true, value: u => getTopIde(u) },
        { title: 'Top Language',   key: 'top_language',                     sortable: true, value: u => getTopLanguage(u) },
        { title: 'Chat',           key: 'uses_chat',                        sortable: true, value: u => getChatInteractions(u) },
        { title: 'Agent',          key: 'uses_agent',                       sortable: true, value: u => getAgentActivity(u) },
        { title: 'Agent LOC',      key: 'agent_loc',                        sortable: true, value: u => getAgentLoc(u) },
        { title: 'AI Credits',     key: 'ai_credits_used',                  sortable: true, value: u => u.ai_credits_used ?? -1 },
        { title: 'Phase',          key: 'ai_adoption_phase',                sortable: true, value: u => u.ai_adoption_phase?.phase_number ?? -1 },
      );
      if (showTrendButtons.value) {
        cols.push({ title: 'Trend', key: 'trend', sortable: false });
      }
      return cols;
    });

    const exportHeaders = computed(() => tableHeaders.value.filter(header => header.key !== 'trend'));
    function formatExportUser(row: unknown) {
      const user = row as UserTotals;
      return {
        ...user,
        acceptance_rate: getAcceptanceRate(user),
        top_ide: getTopIde(user),
        top_language: getTopLanguage(user),
        uses_chat: getChatInteractions(user),
        uses_agent: getAgentActivity(user),
        agent_loc: getAgentLoc(user),
        ai_adoption_phase: user.ai_adoption_phase?.phase_number ?? null,
      };
    }

    // ── Analytics charts ────────────────────────────────────────────────────
    const DIST_COLORS = ['#4CAF50', '#2196F3', '#FF9800', '#F44336'];

    const topUsersChartData = computed(() => {
      const top10 = [...props.userMetrics]
        .sort((a, b) => b.user_initiated_interaction_count - a.user_initiated_interaction_count)
        .slice(0, 10);
      return {
        labels: top10.map(u => u.login),
        datasets: [
          {
            label: 'Interactions',
            data: top10.map(u => u.user_initiated_interaction_count),
            backgroundColor: 'rgba(54, 162, 235, 0.75)',
            borderColor: 'rgb(54, 162, 235)',
            borderRadius: 4,
          },
          {
            label: 'Copilot LOC',
            data: top10.map(u => u.loc_added_sum || 0),
            backgroundColor: 'rgba(75, 192, 192, 0.75)',
            borderColor: 'rgb(75, 192, 192)',
            borderRadius: 4,
          },
        ],
      };
    });

    const topUsersOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      scales: {
        x: { beginAtZero: true },
        y: { ticks: { font: { size: 11 } } },
      },
      plugins: { legend: { position: 'bottom' as const } },
    };

    const distributionChartData = computed(() => {
      const high     = props.userMetrics.filter(u => u.total_active_days >= 14).length;
      const medium   = props.userMetrics.filter(u => u.total_active_days >= 7 && u.total_active_days < 14).length;
      const low      = props.userMetrics.filter(u => u.total_active_days >= 1 && u.total_active_days < 7).length;
      const inactive = props.userMetrics.filter(u => u.total_active_days === 0).length;
      return {
        labels: [
          `High (≥14 days) — ${high}`,
          `Medium (7–13) — ${medium}`,
          `Low (1–6) — ${low}`,
          `Inactive (0) — ${inactive}`,
        ],
        datasets: [{ data: [high, medium, low, inactive], backgroundColor: DIST_COLORS, borderWidth: 1 }],
      };
    });

    // Adoption-phase mix doughnut — counts users per phase_number, with an
    // 'Unknown' bucket for users whose latest day had no ai_adoption_phase
    // (e.g. inactive users, or days predating the field rollout).
    const adoptionPhaseChartData = computed(() => {
      // Bucket users by ai_adoption_phase. We trust whatever `phase` string
      // GitHub returns (No Cohort, Phase 1..N) rather than hard-coding our own
      // labels — the docs only commit to "No Cohort" (phase_number 0) and
      // Phase 1..3 today, but new phases may be added as the classifier evolves.
      const buckets = new Map<number, { phase: string; count: number }>();
      let unknown = 0;
      for (const u of props.userMetrics) {
        const p = u.ai_adoption_phase;
        const n = p?.phase_number;
        const label = p?.phase;
        if (typeof n === 'number' && label) {
          const existing = buckets.get(n);
          if (existing) existing.count += 1;
          else buckets.set(n, { phase: label, count: 1 });
        } else {
          unknown += 1;
        }
      }
      const ordered = [...buckets.entries()].sort(([a], [b]) => a - b);
      // Palette ordered to match adoptionPhaseColor() ordering for visual
      // consistency between the chip color and the doughnut slice color.
      const PHASE_HEX: Record<number, string> = {
        0: '#9E9E9E', // grey — No Cohort
        1: '#009688', // teal — Phase 1
        2: '#2196F3', // blue — Phase 2
        3: '#3F51B5', // indigo — Phase 3
        4: '#673AB7', // deep-purple — Phase 4 (future-proof)
      };
      const labels = ordered.map(([, v]) => `${v.phase} — ${v.count}`);
      const data = ordered.map(([, v]) => v.count);
      const backgroundColor = ordered.map(([n]) => PHASE_HEX[n] ?? '#90A4AE');
      if (unknown > 0) {
        labels.push(`Unknown — ${unknown}`);
        data.push(unknown);
        backgroundColor.push('#CFD8DC');
      }
      return {
        labels,
        datasets: [{ data, backgroundColor, borderWidth: 1 }],
      };
    });

    const hasAdoptionPhaseData = computed(() =>
      props.userMetrics.some(u => !!u.ai_adoption_phase)
    );

    // Top users by active days — how often is each developer actually showing
    // up to Copilot. Fills the slot next to AI Adoption Phase Mix.
    const topActiveUsersChartData = computed(() => {
      const top10 = [...props.userMetrics]
        .filter(u => (u.total_active_days || 0) > 0)
        .sort((a, b) => (b.total_active_days || 0) - (a.total_active_days || 0))
        .slice(0, 10);
      return {
        labels: top10.map(u => u.login),
        datasets: [
          {
            label: 'Active days',
            data: top10.map(u => u.total_active_days || 0),
            backgroundColor: 'rgba(76, 175, 80, 0.75)',
            borderColor: 'rgb(76, 175, 80)',
            borderRadius: 4,
          },
        ],
      };
    });

    const topActiveUsersOptions = {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y' as const,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx: { parsed: { x: number | null } }) =>
              ctx.parsed.x === null ? '' : `${ctx.parsed.x} active day${ctx.parsed.x === 1 ? '' : 's'}`,
          },
        },
      },
      scales: {
        x: { beginAtZero: true, title: { display: true, text: 'Active days' } },
        y: { ticks: { font: { size: 11 } } },
      },
    };

    const hasActiveUsers = computed(() =>
      props.userMetrics.some(u => (u.total_active_days || 0) > 0)
    );

    const distributionOptions = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' as const, labels: { padding: 12 } },
        tooltip: {
          callbacks: {
            label: (ctx: import('chart.js').TooltipItem<'doughnut'>) => {
              const total = ctx.dataset.data.reduce((a: number, b: number) => a + b, 0);
              const pct = total > 0 ? ((ctx.parsed / total) * 100).toFixed(0) : '0';
              return ` ${ctx.label} (${pct}%)`;
            },
          },
        },
      },
    };

    // ── History chart ───────────────────────────────────────────────────────
    const historyChartData = computed(() => {
      const datasets = [
        {
          label: 'Total Users',
          data: props.userMetricsHistory.map(e => e.total_users),
          borderColor: 'rgba(63, 81, 181, 1)',
          backgroundColor: 'rgba(63, 81, 181, 0.08)',
          fill: true,
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6,
          yAxisID: 'yUsers',
        },
        {
          label: 'Active Users',
          data: props.userMetricsHistory.map(e => e.active_users),
          borderColor: 'rgba(76, 175, 80, 1)',
          backgroundColor: 'rgba(76, 175, 80, 0)',
          fill: false,
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6,
          borderDash: [5, 3],
          yAxisID: 'yUsers',
        },
        {
          label: 'Avg Acceptance Rate %',
          data: props.userMetricsHistory.map(e => e.avg_acceptance_rate),
          borderColor: 'rgba(255, 167, 38, 1)',
          backgroundColor: 'rgba(255, 167, 38, 0)',
          fill: false,
          tension: 0.3,
          pointRadius: 4,
          pointHoverRadius: 6,
          yAxisID: 'yRate',
        },
      ];
      return { labels: props.userMetricsHistory.map(e => e.report_end_day), datasets };
    });

    const historyChartOptions = computed(() => {
      const allUsers = props.userMetricsHistory.flatMap(e => [e.total_users, e.active_users]).filter(v => v > 0);
      const minUsers = allUsers.length ? Math.max(0, Math.floor(Math.min(...allUsers) * 0.85)) : 0;
      return {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top' as const },
          tooltip: { mode: 'index' as const, intersect: false },
        },
        scales: {
          yUsers: {
            type: 'linear' as const,
            position: 'left' as const,
            min: minUsers,
            title: { display: true, text: 'Users' },
            grid: { color: 'rgba(128,128,128,0.15)' },
          },
          yRate: {
            type: 'linear' as const,
            position: 'right' as const,
            min: 0,
            max: 110,
            title: { display: true, text: 'Acceptance %' },
            grid: { drawOnChartArea: false },
          },
        },
      };
    });

    const historyHeaders = computed(() => {
      const cols = [
        { title: 'Snapshot (end day)', key: 'report_end_day' },
        { title: 'Total Users',        key: 'total_users' },
        { title: 'Active Users',       key: 'active_users' },
        { title: 'Avg Acceptance',     key: 'avg_acceptance_rate' },
      ];
      return cols;
    });

    return {
      search,
      activityFilter,
      activityFilterOptions,
      totalUsers,
      activeUsers,
      avgAcceptanceRate,
      filteredUsers,
      tableHeaders, exportHeaders, formatExportUser,
      getAcceptanceRate,
      getActivityColor,
      getActivityLabel,
      getTopIde,
      getTopLanguage,
      adoptionPhaseColor,
      usesChat,
      usesAgent,
      getChatInteractions,
      getAgentActivity,
      getAgentLoc,
      getLocBreakdown,
      getFeatureTooltip,
      CHAT_FEATURES,
      AGENT_FEATURES,
      historyChartData,
      historyChartOptions,
      historyHeaders,
      topUsersChartData,
      topUsersOptions,
      distributionChartData,
      adoptionPhaseChartData,
      hasAdoptionPhaseData,
      topActiveUsersChartData,
      topActiveUsersOptions,
      hasActiveUsers,
      distributionOptions,
      // restriction banner (issue #398)
      showRestrictionBanner,
      // trend dialog
      showTrendButtons,
      trendDialog,
      trendLogin,
      trendLoading,
      trendError,
      trendData,
      trendChartData,
      trendChartOptions,
      openUserTrend,
      // user drill-down selection
      selectedUserLogin,
      selectedUser,
      toggleUserSelection,
      isUserHiddenByFilter,
      // drill-down charts
      langDistChartData,
      langDistOptions,
      featureUsageChartData,
      featureUsageOptions,
      topModelsChartData,
      topModelsOptions,
      chartTrendData,
      chartTrendLoading,
      chartTrendChartData,
      chartTrendOptions,
      // org filter
      orgFilteredUsers,
    };
  },
  data() {
    return { chartColumns: '2' };
  },
});
</script>
