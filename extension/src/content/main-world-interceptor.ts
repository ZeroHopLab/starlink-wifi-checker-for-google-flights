import {
  parseAfInitDataScript,
  parseBatchExecuteResponse,
} from '../extractors/payload-parser.js';
import type { FlightItineraryInput } from '../../../shared/schema.js';
import {
  PAYLOAD_MESSAGE_TYPE,
  REQUEST_BUFFER_MESSAGE_TYPE,
  URL_CHANGE_MESSAGE_TYPE,
} from './messages.js';

export const MAX_ITINERARY_BUFFER_SIZE = 300;

const itineraryBuffer = new Map<string, FlightItineraryInput>();

// Fast O(n) pre-check so huge non-flight RPCs (e.g. calendar price grids, autocomplete, logs)
// are skipped in <0.1ms without ever invoking JSON.parse on the main thread.
export const FLIGHT_PAYLOAD_FAST_HINT_RE =
  /Boeing|Airbus|Embraer|Canadair|Bombardier|CRJ|ATR[\s-]*(?:42|72)|Dash\s*8|De\s+Havilland|Q400|GetShoppingResults|GetFlightDetails/i;

function runWhenIdle(fn: () => void): void {
  const ric = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  }).requestIdleCallback;
  if (typeof ric === 'function') {
    ric(fn, { timeout: 300 });
  } else {
    window.setTimeout(fn, 0);
  }
}

export function addItinerariesToBuffer(
  buffer: Map<string, FlightItineraryInput>,
  itineraries: FlightItineraryInput[],
  maxSize: number = MAX_ITINERARY_BUFFER_SIZE,
): void {
  for (const it of itineraries) {
    if (!it || typeof it.id !== 'string') continue;
    // Refresh insertion order so recently seen itineraries stay retained
    if (buffer.has(it.id)) {
      buffer.delete(it.id);
    }
    buffer.set(it.id, it);
    while (buffer.size > maxSize) {
      const oldestKey = buffer.keys().next().value;
      if (oldestKey === undefined) break;
      buffer.delete(oldestKey);
    }
  }
}

function emitItineraries(itineraries: FlightItineraryInput[]): void {
  if (itineraries.length === 0) return;
  addItinerariesToBuffer(itineraryBuffer, itineraries, MAX_ITINERARY_BUFFER_SIZE);
  window.postMessage(
    {
      type: PAYLOAD_MESSAGE_TYPE,
      itineraries,
    },
    window.location.origin,
  );
}

export function isGoogleFlightsRpcUrl(url: string): boolean {
  // Narrow strictly to batchexecute / FlightsFrontendUi data endpoints (never match calendar/static URLs)
  if (url.includes('GetCalendarGraph') || url.includes('GetCalendarPicker')) {
    return false;
  }
  return url.includes('FlightsFrontendUi') && url.includes('batchexecute');
}

function schedulePayloadParse(rawText: string): void {
  if (!rawText || rawText.length < 100) return;
  if (!FLIGHT_PAYLOAD_FAST_HINT_RE.test(rawText)) return;

  runWhenIdle(() => {
    try {
      const parsed = parseBatchExecuteResponse(rawText);
      emitItineraries(parsed);
    } catch {
      // Ignore malformed payloads
    }
  });
}

function installFetchHook(): void {
  const originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return;

  window.fetch = async function patchedFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const response = await originalFetch.call(this, input, init);
    try {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;

      if (url && isGoogleFlightsRpcUrl(url)) {
        const cloned = response.clone();
        cloned
          .text()
          .then((text) => schedulePayloadParse(text))
          .catch(() => {
            // Silently ignore non-text or cancelled streams
          });
      }
    } catch {
      // Never interfere with Google Flights network traffic
    }
    return response;
  };
}

function installXhrHook(): void {
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  type TrackedXhr = XMLHttpRequest & {
    __gfUrl?: string;
    __gfLoadBound?: boolean;
  };

  XMLHttpRequest.prototype.open = function patchedOpen(
    _method: string,
    url: string | URL,
  ): void {
    try {
      (this as TrackedXhr).__gfUrl = typeof url === 'string' ? url : url.href;
    } catch {
      // Ignore invalid URL coercion
    }
    return originalOpen.apply(
      this,
      arguments as unknown as Parameters<typeof originalOpen>,
    );
  };

  XMLHttpRequest.prototype.send = function patchedSend(): void {
    const tracked = this as TrackedXhr;
    const reqUrl = tracked.__gfUrl ?? '';
    if (reqUrl && isGoogleFlightsRpcUrl(reqUrl) && !tracked.__gfLoadBound) {
      tracked.__gfLoadBound = true;
      this.addEventListener('load', () => {
        try {
          const currentUrl = tracked.__gfUrl ?? '';
          if (!currentUrl || !isGoogleFlightsRpcUrl(currentUrl)) return;
          if (
            (!this.responseType || this.responseType === 'text') &&
            typeof this.responseText === 'string' &&
            this.responseText.length > 0
          ) {
            schedulePayloadParse(this.responseText);
          }
        } catch {
          // Ignore malformed payloads
        }
      });
    }
    return originalSend.apply(
      this,
      arguments as unknown as Parameters<typeof originalSend>,
    );
  };
}

function installHistoryHook(): void {
  if (typeof window.history === 'undefined') return;
  const originalPushState = window.history.pushState;
  const originalReplaceState = window.history.replaceState;

  const notifyIfChanged = (prevHref: string) => {
    try {
      const nextHref = window.location.href;
      if (nextHref !== prevHref) {
        window.postMessage(
          {
            type: URL_CHANGE_MESSAGE_TYPE,
            href: nextHref,
          },
          window.location.origin,
        );
      }
    } catch {
      // Never interfere with SPA history navigation
    }
  };

  if (typeof originalPushState === 'function') {
    window.history.pushState = function patchedPushState(
      ...args: Parameters<History['pushState']>
    ): void {
      const prevHref = window.location.href;
      const result = originalPushState.apply(this, args);
      notifyIfChanged(prevHref);
      return result;
    };
  }

  if (typeof originalReplaceState === 'function') {
    window.history.replaceState = function patchedReplaceState(
      ...args: Parameters<History['replaceState']>
    ): void {
      const prevHref = window.location.href;
      const result = originalReplaceState.apply(this, args);
      notifyIfChanged(prevHref);
      return result;
    };
  }
}

/**
 * Passively scans already-loaded inline SSR scripts for AF_initDataCallback flight arrays
 * during idle time without touching window.AF_initDataCallback.
 */
function scanSsrScriptsPassively(): void {
  runWhenIdle(() => {
    try {
      const scripts = Array.from(document.scripts);
      for (const script of scripts) {
        const text = script.textContent;
        if (!text || !text.includes('AF_initDataCallback')) continue;
        if (!FLIGHT_PAYLOAD_FAST_HINT_RE.test(text)) continue;
        const found = parseAfInitDataScript(text);
        emitItineraries(found);
      }
    } catch {
      // Passive scan must never throw
    }
  });
}

function installBufferReplayListener(): void {
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as { type?: string } | undefined;
    if (data?.type !== REQUEST_BUFFER_MESSAGE_TYPE) return;
    scanSsrScriptsPassively();
    if (itineraryBuffer.size > 0) {
      window.postMessage(
        {
          type: PAYLOAD_MESSAGE_TYPE,
          itineraries: Array.from(itineraryBuffer.values()),
        },
        window.location.origin,
      );
    }
  });
}

export function installMainWorldInterceptor(): boolean {
  const sentinel = '__gfStarlinkInterceptorInstalled';
  const winRecord = window as unknown as Record<string, unknown>;
  if (winRecord[sentinel]) return false;
  winRecord[sentinel] = true;
  installFetchHook();
  installXhrHook();
  installHistoryHook();
  installBufferReplayListener();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => scanSsrScriptsPassively(), { once: true });
  } else {
    scanSsrScriptsPassively();
  }
  return true;
}

// Guard against duplicate injection and skip top-level auto-install only in Vitest unit tests
if (
  typeof window !== 'undefined' &&
  !(window as unknown as Record<string, unknown>).__GF_STARLINK_TEST_MODE__
) {
  installMainWorldInterceptor();
}
