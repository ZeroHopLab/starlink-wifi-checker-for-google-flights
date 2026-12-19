import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bundledRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema } from '../shared/schema.js';
import {
  FAILURE_BACKOFF_MS,
  REFRESH_INTERVAL_MS,
  getCurrentDataset,
  refreshRemoteDataset,
} from '../extension/src/background/service-worker.js';

const bundled = StarlinkDatasetSchema.parse(bundledRaw);

function createMockStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  return {
    store,
    local: {
      get: vi.fn(async (keys: string | string[]) => {
        const list = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, unknown> = {};
        for (const k of list) {
          if (k in store) out[k] = store[k];
        }
        return out;
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        Object.assign(store, items);
      }),
    },
  };
}

describe('Background service worker dataset refresh & failure backoff (F11)', () => {
  const originalChrome = (globalThis as Record<string, unknown>).chrome;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).chrome = originalChrome;
    globalThis.fetch = originalFetch;
  });

  it('applies failure backoff on HTTP 404/offline CDN fetches and avoids infinite retry loops', async () => {
    const mockStorage = createMockStorage();
    (globalThis as Record<string, unknown>).chrome = { storage: { local: mockStorage.local } };

    const fetchMock = vi.fn(async () => new Response('Not Found', { status: 404 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const t0 = 1_765_000_000_000;

    // 1. First call when stale triggers 1 remote fetch, which fails (404) and records failure timestamp
    const ds1 = await getCurrentDataset(t0);
    expect(ds1.dataAsOf).toBe(bundled.dataAsOf);
    // Allow non-blocking background refresh to settle
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockStorage.store['starlink_dataset_last_failure_ms']).toBe(t0);

    // 2. Subsequent call 10 minutes later (within 1h backoff) MUST NOT hit CDN again
    const ds2 = await getCurrentDataset(t0 + 10 * 60 * 1000);
    expect(ds2.dataAsOf).toBe(bundled.dataAsOf);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3. Call after backoff window expires (1h + 1s) retries CDN cleanly
    await getCurrentDataset(t0 + FAILURE_BACKOFF_MS + 1000);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('validates remote JSON with Zod, caches valid newer snapshots, and prefers newer bundled over stale cache', async () => {
    const mockStorage = createMockStorage({
      starlink_dataset_v1: { ...bundled, dataAsOf: '2025-01-01' },
      starlink_dataset_last_sync_ms: 1_765_000_000_000,
    });
    (globalThis as Record<string, unknown>).chrome = { storage: { local: mockStorage.local } };

    // Stale cached snapshot (2025-01-01) is ignored in favor of newer bundled dataset
    const freshCheck = await getCurrentDataset(1_765_000_000_000 + 1000);
    expect(freshCheck.dataAsOf).toBe(bundled.dataAsOf);

    // Invalid remote JSON (fails Zod validation) falls back gracefully & sets failure timestamp
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ invalid: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    const tFail = 1_765_000_000_000 + REFRESH_INTERVAL_MS + 5000;
    const afterInvalid = await refreshRemoteDataset(tFail);
    expect(afterInvalid.dataAsOf).toBe(bundled.dataAsOf);
    expect(mockStorage.store['starlink_dataset_last_failure_ms']).toBe(tFail);

    // Valid newer remote JSON updates cache and clears failure backoff
    const newerDataset = { ...bundled, dataAsOf: '2027-06-01' };
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify(newerDataset), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch;

    const tSuccess = tFail + FAILURE_BACKOFF_MS + 5000;
    const updated = await refreshRemoteDataset(tSuccess);
    expect(updated.dataAsOf).toBe('2027-06-01');
    expect(mockStorage.store['starlink_dataset_last_sync_ms']).toBe(tSuccess);
    expect(mockStorage.store['starlink_dataset_last_failure_ms']).toBe(0);

    // Subsequent getCurrentDataset returns the newer cached snapshot
    const cached = await getCurrentDataset(tSuccess + 5000);
    expect(cached.dataAsOf).toBe('2027-06-01');
  });

  it('deduplicates concurrent refreshes, resists backward clock skew, and refuses to downgrade on stale remote snapshots', async () => {
    const mockStorage = createMockStorage();
    (globalThis as Record<string, unknown>).chrome = { storage: { local: mockStorage.local } };

    let resolveFetch!: (res: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const t0 = 1_766_000_000_000;
    // 1. 3 concurrent getCurrentDataset calls when stale MUST trigger only ONE fetch()
    const [d1, d2, d3] = await Promise.all([
      getCurrentDataset(t0),
      getCurrentDataset(t0),
      getCurrentDataset(t0),
    ]);
    expect(d1.dataAsOf).toBe(bundled.dataAsOf);
    expect(d2.dataAsOf).toBe(bundled.dataAsOf);
    expect(d3.dataAsOf).toBe(bundled.dataAsOf);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Resolve with a STALE remote snapshot (2025-01-01 < bundled) -> must NOT overwrite storage or downgrade callers
    resolveFetch(
      new Response(JSON.stringify({ ...bundled, dataAsOf: '2025-01-01' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(mockStorage.store['starlink_dataset_v1']).toBeUndefined();
    expect(mockStorage.store['starlink_dataset_last_sync_ms']).toBe(t0);
    expect(mockStorage.store['starlink_dataset_last_failure_ms']).toBe(0);

    // Direct refreshRemoteDataset() with stale remote snapshot returns bundled (never downgrades!)
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ...bundled, dataAsOf: '2025-01-01' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch;
    const forced = await refreshRemoteDataset(t0 + 1000);
    expect(forced.dataAsOf).toBe(bundled.dataAsOf);
    expect(mockStorage.store['starlink_dataset_v1']).toBeUndefined();

    // Backward clock skew (now < lastFailure) must NOT permanently lock out background refresh
    mockStorage.store['starlink_dataset_last_failure_ms'] = t0 + 999_999_999;
    mockStorage.store['starlink_dataset_last_sync_ms'] = 0;
    const skewFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ...bundled, dataAsOf: '2027-07-01' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    globalThis.fetch = skewFetch as unknown as typeof fetch;
    await getCurrentDataset(t0 + 2000);
    await new Promise((r) => setTimeout(r, 20));
    expect(skewFetch).toHaveBeenCalledTimes(1);
    expect((mockStorage.store['starlink_dataset_v1'] as { dataAsOf?: string })?.dataAsOf).toBe(
      '2027-07-01',
    );
  });

  it('falls back cleanly to BUNDLED_DATASET without rejecting when chrome.storage.local.get throws inside refreshRemoteDataset catch block', async () => {
    (globalThis as unknown as { chrome: unknown }).chrome = {
      storage: {
        local: {
          get: async () => {
            throw new Error('storage corrupted');
          },
          set: async () => {
            throw new Error('storage write failed');
          },
        },
      },
    };
    globalThis.fetch = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const { refreshRemoteDataset } = await import('../extension/src/background/service-worker.js');
    const result = await refreshRemoteDataset(1_760_000_000_000);
    expect(result.dataAsOf).toBe(bundled.dataAsOf);
    expect(Object.keys(result.airlines).length).toBe(Object.keys(bundled.airlines).length);
  });
});
