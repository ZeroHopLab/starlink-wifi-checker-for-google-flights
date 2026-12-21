import bundledDatasetRaw from '../../../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema, type StarlinkDataset } from '../../../shared/schema.js';

const STORAGE_KEY_DATASET = 'starlink_dataset_v1';
const STORAGE_KEY_LAST_SYNC = 'starlink_dataset_last_sync_ms';
const STORAGE_KEY_LAST_FAILURE = 'starlink_dataset_last_failure_ms';
const ALARM_NAME = 'refresh-starlink-dataset';
export const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12 hours
export const FAILURE_BACKOFF_MS = 60 * 60 * 1000; // 1 hour backoff on offline/404 failure

/**
 * Static JSON endpoint updated daily by GitHub Actions (GitHub Pages / jsDelivr CDN).
 * Override via chrome.storage.local key `starlink_dataset_remote_url` if self-hosting.
 */
const DEFAULT_REMOTE_DATASET_URL =
  'https://cdn.jsdelivr.net/gh/ZeroHopLab/starlink-wifi-checker-for-google-flights@main/shared/data/starlink-fleet.json';

const BUNDLED_DATASET: StarlinkDataset = StarlinkDatasetSchema.parse(bundledDatasetRaw);

async function getRemoteUrl(): Promise<string> {
  const stored = await chrome.storage.local.get('starlink_dataset_remote_url');
  const custom = stored['starlink_dataset_remote_url'];
  return typeof custom === 'string' && custom.startsWith('https://')
    ? custom
    : DEFAULT_REMOTE_DATASET_URL;
}

async function readActiveDatasetState(): Promise<{
  activeDataset: StarlinkDataset;
  lastSync: number;
  lastFailure: number;
}> {
  const stored = await chrome.storage.local.get([
    STORAGE_KEY_DATASET,
    STORAGE_KEY_LAST_SYNC,
    STORAGE_KEY_LAST_FAILURE,
  ]);
  const cached = StarlinkDatasetSchema.safeParse(stored[STORAGE_KEY_DATASET]);
  const lastSync =
    typeof stored[STORAGE_KEY_LAST_SYNC] === 'number' ? stored[STORAGE_KEY_LAST_SYNC] : 0;
  const lastFailure =
    typeof stored[STORAGE_KEY_LAST_FAILURE] === 'number' ? stored[STORAGE_KEY_LAST_FAILURE] : 0;

  // Prefer whichever snapshot is newer (e.g., after an extension upgrade ships newer bundled data)
  const activeDataset =
    cached.success && cached.data.dataAsOf >= BUNDLED_DATASET.dataAsOf
      ? cached.data
      : BUNDLED_DATASET;

  return { activeDataset, lastSync, lastFailure };
}

const FETCH_TIMEOUT_MS = 10_000;
let inFlightRefresh: Promise<StarlinkDataset> | null = null;

async function fetchWithTimeout(url: string): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(url, { cache: 'no-cache' });
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { cache: 'no-cache', signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

export function refreshRemoteDataset(now: number = Date.now()): Promise<StarlinkDataset> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  const run = (async (): Promise<StarlinkDataset> => {
    try {
      const url = await getRemoteUrl();
      const res = await fetchWithTimeout(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as unknown;
      const parsed = StarlinkDatasetSchema.safeParse(json);
      if (!parsed.success) {
        throw new Error(`Schema validation failed: ${parsed.error.message}`);
      }

      const { activeDataset: currentActive } = await readActiveDatasetState();
      if (
        parsed.data.dataAsOf >= BUNDLED_DATASET.dataAsOf &&
        parsed.data.dataAsOf >= currentActive.dataAsOf
      ) {
        await chrome.storage.local.set({
          [STORAGE_KEY_DATASET]: parsed.data,
          [STORAGE_KEY_LAST_SYNC]: now,
          [STORAGE_KEY_LAST_FAILURE]: 0,
        });
        return parsed.data;
      }

      // Remote snapshot is older than bundled/active dataset: mark sync healthy without downgrading storage or callers.
      await chrome.storage.local.set({
        [STORAGE_KEY_LAST_SYNC]: now,
        [STORAGE_KEY_LAST_FAILURE]: 0,
      });
      return currentActive.dataAsOf >= BUNDLED_DATASET.dataAsOf ? currentActive : BUNDLED_DATASET;
    } catch {
      try {
        await chrome.storage.local.set({
          [STORAGE_KEY_LAST_FAILURE]: now,
        });
      } catch {
        // Ignore storage write errors
      }
      try {
        const { activeDataset } = await readActiveDatasetState();
        return activeDataset;
      } catch {
        return BUNDLED_DATASET;
      }
    }
  })();

  inFlightRefresh = run.finally(() => {
    inFlightRefresh = null;
  });
  return inFlightRefresh;
}

export async function getCurrentDataset(now: number = Date.now()): Promise<StarlinkDataset> {
  const { activeDataset, lastSync, lastFailure } = await readActiveDatasetState();

  // Trigger non-blocking background refresh if stale AND not within failure backoff window
  // (guard now >= lastFailure so backward clock skew never permanently locks out refreshes)
  const isStale = now < lastSync || now - lastSync > REFRESH_INTERVAL_MS;
  const inBackoff = lastFailure > 0 && now >= lastFailure && now - lastFailure < FAILURE_BACKOFF_MS;
  if (isStale && !inBackoff) {
    void refreshRemoteDataset(now);
  }

  return activeDataset;
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onInstalled) {
  chrome.runtime.onInstalled.addListener(() => {
    chrome.alarms?.create(ALARM_NAME, { periodInMinutes: 720 });
    void refreshRemoteDataset();
  });
}

if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM_NAME) {
      void refreshRemoteDataset();
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_STARLINK_DATASET') {
      getCurrentDataset()
        .then((dataset) => sendResponse({ ok: true, dataset }))
        .catch(() => sendResponse({ ok: true, dataset: BUNDLED_DATASET }));
      return true;
    }

    if (message?.type === 'FORCE_REFRESH_DATASET') {
      refreshRemoteDataset()
        .then((dataset) => sendResponse({ ok: true, dataset }))
        .catch(() => sendResponse({ ok: true, dataset: BUNDLED_DATASET }));
      return true;
    }

    return false;
  });
}
