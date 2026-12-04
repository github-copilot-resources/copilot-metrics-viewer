import * as urlLib from 'url';
import { vi } from 'vitest';

// Font polling belongs to browser tests; its timers outlive Nuxt's unit-test windows.
vi.mock('webfontloader', () => ({ load: vi.fn() }));

// Nuxt 4.7 imports $fetch explicitly instead of reading the global, so route the import through
// globalThis.$fetch to keep per-test stubs working.
vi.mock('#build/fetch', async (importOriginal) => {
    const real = await importOriginal<{ $fetch: typeof globalThis.$fetch }>();
    const target = real.$fetch as unknown as Record<string | symbol, unknown>;
    const override = (): Record<string | symbol, unknown> | undefined => {
        const g = (globalThis as { $fetch?: unknown }).$fetch as Record<string | symbol, unknown> | undefined;
        return g && g !== (proxy as unknown) ? g : undefined;
    };
    const proxy: typeof globalThis.$fetch = new Proxy(real.$fetch, {
        apply: (t, thisArg, args) => Reflect.apply((override() ?? target) as unknown as (...a: unknown[]) => unknown, thisArg, args),
        get: (t, prop) => (override() ?? target)[prop],
    });
    return { ...real, $fetch: proxy };
});

// Vuetify 3.13 overlays read window.visualViewport, which the test DOM lacks.
if (typeof window !== 'undefined' && !window.visualViewport) {
    Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: { width: 1024, height: 768, offsetLeft: 0, offsetTop: 0, scale: 1, addEventListener() {}, removeEventListener() {} },
    });
}

// Global test setup
// Force mock mode so server-side handlers use local mock data instead of hitting GitHub APIs.
process.env.NUXT_PUBLIC_IS_DATA_MOCKED = 'true';

function isGitHub(url: string): boolean {
    const host = urlLib.parse(url).host;
    return host === 'api.github.com' || host === 'api.github.com:443';
}

// Block accidental real GitHub API calls if mock mode logic fails.
const originalFetch: typeof globalThis.fetch | undefined = globalThis.fetch;
if (originalFetch) {
    globalThis.fetch = (async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const url = String(args[0]);
        if (isGitHub(url)) {
            throw new Error(`Blocked external GitHub API call during tests: ${url}`);
        }
        return originalFetch(...args);
    }) as typeof fetch;
}

// Stub $fetch (ofetch) similarly if present at runtime.
if (typeof globalThis.$fetch === 'function') {
    const original$fetch = globalThis.$fetch;
    const wrapped: typeof globalThis.$fetch = ((url: unknown, opts: unknown) => {
        const str = String(url);
        if (isGitHub(str)) {
            return Promise.reject(new Error(`Blocked external GitHub API call during tests via $fetch: ${str}`));
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        return (original$fetch as any)(url, opts);
    }) as typeof globalThis.$fetch;
    // Preserve special properties if present
    (wrapped as unknown as { raw?: unknown }).raw = (original$fetch as unknown as { raw?: () => unknown }).raw?.bind(original$fetch);
    (wrapped as unknown as { create?: unknown }).create = (original$fetch as unknown as { create?: () => unknown }).create?.bind(original$fetch);
    globalThis.$fetch = wrapped;
}
