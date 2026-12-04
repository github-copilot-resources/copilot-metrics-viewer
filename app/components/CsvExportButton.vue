<template>
  <v-btn
    size="small" variant="text" prepend-icon="mdi-download"
    :disabled="!items.length" title="Export all matching permitted rows loaded for this table, across local pages" @click="exportCSV"
  >Export CSV</v-btn>
</template>

<script setup lang="ts">
import { convertTableToCSV, downloadCSV, type CSVColumn, type CSVSort } from '@/utils/csvExport';

const props = withDefaults(defineProps<{
  headers: readonly CSVColumn[];
  items: readonly unknown[];
  filename: string;
  search?: string;
  sortBy?: readonly CSVSort[];
  formatRow?: (row: unknown) => unknown;
}>(), { search: '', sortBy: () => [], formatRow: (row: unknown) => row });

function exportCSV(): void {
  const csv = convertTableToCSV(props.headers, props.items, props.search, props.sortBy, props.formatRow);
  if (csv) downloadCSV(csv, props.filename);
}
</script>
