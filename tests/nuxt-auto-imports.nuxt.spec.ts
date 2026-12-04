// @vitest-environment nuxt
import { useLayout as nuxtUseLayout } from '#app/composables/layout';
import { useLayout, useVLayout } from '#imports';
import { describe, expect, it } from 'vitest';
import { useLayout as vuetifyUseLayout } from 'vuetify';

describe('layout auto-imports', () => {
  it('keeps Nuxt and Vuetify layout composables distinct', () => {
    expect(useLayout).toBe(nuxtUseLayout);
    expect(useVLayout).toBe(vuetifyUseLayout);
  });
});
