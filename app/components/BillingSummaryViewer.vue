<template>
  <v-card variant="outlined" class="ma-4 pa-4" data-testid="billing-summary">
    <div class="d-flex flex-wrap align-center ga-4 mb-4">
      <div class="flex-grow-1">
        <div class="text-h6">AI credit billing summary</div>
        <div class="text-body-2 text-medium-emphasis">Whole-month totals across all users. Individual usage is available only to administrators.</div>
      </div>
      <v-text-field v-model="month" label="Billing month" type="month" density="compact" variant="outlined" hide-details style="max-width: 220px" />
    </div>
    <v-progress-linear v-if="pending" indeterminate color="indigo" />
    <v-alert v-else-if="error" type="error" density="compact">Billing summary unavailable. Please try again later.</v-alert>
    <template v-else-if="data">
      <v-row class="mb-2">
        <v-col cols="12" sm="4"><div class="text-caption">Total credits</div><div class="text-h5">{{ data.totals.credits.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}</div></v-col>
        <v-col cols="12" sm="4"><div class="text-caption">Gross cost (USD)</div><div class="text-h5">${{ data.totals.grossAmount.toFixed(2) }}</div></v-col>
        <v-col cols="12" sm="4"><div class="text-caption">Net cost (USD)</div><div class="text-h5">${{ data.totals.netAmount.toFixed(2) }}</div></v-col>
      </v-row>
      <v-text-field v-model="modelFilter" label="Filter models" density="compact" variant="outlined" clearable hide-details class="mb-3" />
      <v-table density="compact">
        <thead><tr><th>Model</th><th>Credits</th><th>Gross USD</th><th>Net USD</th></tr></thead>
        <tbody><tr v-for="row in filteredModels" :key="row.model"><td>{{ row.model }}</td><td>{{ row.credits.toLocaleString(undefined, { maximumFractionDigits: 2 }) }}</td><td>${{ row.grossAmount.toFixed(2) }}</td><td>${{ row.netAmount.toFixed(2) }}</td></tr></tbody>
      </v-table>
      <div v-if="!filteredModels.length" class="text-body-2 pa-3">No matching models.</div>
    </template>
  </v-card>
</template>

<script setup lang="ts">
interface Summary {
  timePeriod: { year: number; month: number };
  totals: { credits: number; grossAmount: number; netAmount: number };
  models: { model: string; credits: number; grossAmount: number; netAmount: number }[];
}
const props = defineProps<{ queryParams: Record<string, string> }>();
const now = new Date();
const month = ref(`${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`);
const modelFilter = ref('');
const query = computed(() => {
  const [year, selectedMonth] = month.value.split('-');
  return { scope: props.queryParams.scope, githubOrg: props.queryParams.githubOrg, githubEnt: props.queryParams.githubEnt, isDataMocked: props.queryParams.isDataMocked, year, month: selectedMonth };
});
const { data, pending, error } = await useFetch<Summary>('/api/billing-summary', { query, server: false, watch: [query] });
const filteredModels = computed(() => {
  const filter = (modelFilter.value || '').trim().toLowerCase();
  return (data.value?.models || []).filter(row => row.model.toLowerCase().includes(filter));
});
</script>
