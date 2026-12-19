// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  PAYLOAD_MESSAGE_TYPE,
  REQUEST_BUFFER_MESSAGE_TYPE,
  URL_CHANGE_MESSAGE_TYPE,
} from '../extension/src/content/messages.js';
import type { FlightItineraryInput } from '../shared/schema.js';

describe('MAIN-world interceptor (F1 & F8)', () => {
  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__GF_STARLINK_TEST_MODE__ = true;
    delete (window as unknown as Record<string, unknown>).__gfStarlinkInterceptorInstalled;
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__gfStarlinkInterceptorInstalled;
  });

  it('filters Google Flights RPC URLs strictly and matches ATR 72 in fast hint regex', async () => {
    const mod = await import('../extension/src/content/main-world-interceptor.js');

    expect(
      mod.isGoogleFlightsRpcUrl(
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      ),
    ).toBe(true);
    expect(
      mod.isGoogleFlightsRpcUrl(
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGraph',
      ),
    ).toBe(false);
    expect(
      mod.isGoogleFlightsRpcUrl(
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarPicker',
      ),
    ).toBe(false);
    expect(mod.isGoogleFlightsRpcUrl('https://www.google.com/gen_204')).toBe(false);

    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('ATR 72-600')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('ATR-72')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('ATR-42')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('ATR42')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('De Havilland DHC-8-400')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('Q400')).toBe(true);
    expect(mod.FLIGHT_PAYLOAD_FAST_HINT_RE.test('random telemetry payload')).toBe(false);
  });

  it('caps itineraryBuffer size with FIFO eviction and refreshes order on duplicate IDs', async () => {
    const { addItinerariesToBuffer } = await import(
      '../extension/src/content/main-world-interceptor.js'
    );
    const buffer = new Map<string, FlightItineraryInput>();
    const makeIt = (id: string): FlightItineraryInput => ({
      id,
      source: 'payload',
      stops: 0,
      legs: [],
    });

    addItinerariesToBuffer(buffer, [makeIt('a'), makeIt('b'), makeIt('c')], 3);
    expect(Array.from(buffer.keys())).toEqual(['a', 'b', 'c']);

    // Re-inserting 'a' moves it to newest, so adding 'd' evicts 'b' instead of 'a'
    addItinerariesToBuffer(buffer, [makeIt('a'), makeIt('d')], 3);
    expect(Array.from(buffer.keys())).toEqual(['c', 'a', 'd']);
  });

  it('intercepts XHR batchexecute payloads without duplicate emission on reused XHR, guards responseType, replays buffer, and emits URL change on pushState', async () => {
    const { installMainWorldInterceptor } = await import(
      '../extension/src/content/main-world-interceptor.js'
    );

    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;
    const origPushState = window.history.pushState;
    const origReplaceState = window.history.replaceState;

    const postedMessages: unknown[] = [];
    const onMsg = (ev: MessageEvent) => {
      if (ev.source === window || ev.source === null) {
        postedMessages.push(ev.data);
      }
    };
    window.addEventListener('message', onMsg);

    try {
      // Override prototype open/send with a mock transport BEFORE installing the interceptor hook
      XMLHttpRequest.prototype.open = function mockOpen() {
        return undefined;
      } as typeof XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.send = function mockSend() {
        if (!this.responseType || this.responseType === 'text') {
          const leg = [
            'UA',
            null,
            null,
            'SFO',
            'San Francisco',
            'ORD',
            'Chicago',
            null,
            [9, 0],
            null,
            [15, 10],
            250,
            null,
            null,
            null,
            null,
            null,
            'ATR-72-600',
            null,
            null,
            [2026, 12, 20],
            null,
            ['UA', '771', null, 'United'],
          ];
          const inner = JSON.stringify([null, null, [[[leg], ['price', 320]]]]);
          const outer = JSON.stringify([['wrb.fr', 'GetShoppingResults', inner, null, null]]);
          Object.defineProperty(this, 'responseText', {
            value: `)]}'\n\n999\n${outer}\n`,
            configurable: true,
          });
        }
        this.dispatchEvent(new Event('load'));
      };

      expect(installMainWorldInterceptor()).toBe(true);
      // Duplicate install guard must return false
      expect(installMainWorldInterceptor()).toBe(false);

      // 1. Trigger a calendar RPC -> must NOT emit itineraries
      const calXhr = new XMLHttpRequest();
      calXhr.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGraph',
      );
      calXhr.send();

      // 2. Trigger a real shopping XHR -> MUST parse and emit itineraries
      const xhr = new XMLHttpRequest();
      xhr.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      );
      xhr.send();

      await new Promise((r) => setTimeout(r, 40));

      const payloadMsgs = postedMessages.filter(
        (m) => (m as { type?: string })?.type === PAYLOAD_MESSAGE_TYPE,
      ) as Array<{ type: string; itineraries: FlightItineraryInput[] }>;
      expect(payloadMsgs.length).toBe(1);
      expect(payloadMsgs[0]!.itineraries[0]!.legs[0]!.aircraftRaw).toBe('ATR-72-600');

      // 2b. Reusing the SAME XHR instance for a second open()+send() MUST emit only 1 additional message (not 2!)
      xhr.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      );
      xhr.send();
      await new Promise((r) => setTimeout(r, 40));
      const payloadMsgsAfterReuse = postedMessages.filter(
        (m) => (m as { type?: string })?.type === PAYLOAD_MESSAGE_TYPE,
      );
      expect(payloadMsgsAfterReuse.length).toBe(2);

      // 2b-ii. Aborted/errored 1st send() (no 'load' event) followed by 2nd successful send() on SAME XHR
      // MUST emit only ONCE (single load listener per XHR instance), and calendar reuse emits 0 times.
      const abortedThenReused = new XMLHttpRequest();
      const origDispatch = abortedThenReused.dispatchEvent.bind(abortedThenReused);
      let suppressLoad = true;
      abortedThenReused.dispatchEvent = ((ev: Event) => {
        if (suppressLoad && ev.type === 'load') return true;
        return origDispatch(ev);
      }) as typeof abortedThenReused.dispatchEvent;

      abortedThenReused.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      );
      abortedThenReused.send(); // 1st send aborted (no 'load' fired)
      suppressLoad = false;
      abortedThenReused.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      );
      abortedThenReused.send(); // 2nd send succeeds
      await new Promise((r) => setTimeout(r, 40));
      const payloadMsgsAfterAbortedReuse = postedMessages.filter(
        (m) => (m as { type?: string })?.type === PAYLOAD_MESSAGE_TYPE,
      );
      expect(payloadMsgsAfterAbortedReuse.length).toBe(3);

      // Reusing the already-bound XHR for a calendar RPC must emit 0 additional messages
      abortedThenReused.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGraph',
      );
      abortedThenReused.send();
      await new Promise((r) => setTimeout(r, 40));
      const payloadMsgsAfterCalendarReuse = postedMessages.filter(
        (m) => (m as { type?: string })?.type === PAYLOAD_MESSAGE_TYPE,
      );
      expect(payloadMsgsAfterCalendarReuse.length).toBe(3);

      // 2c. Binary/blob XHR must NOT access responseText or throw
      const blobXhr = new XMLHttpRequest();
      Object.defineProperty(blobXhr, 'responseType', { value: 'blob', configurable: true });
      Object.defineProperty(blobXhr, 'responseText', {
        get() {
          throw new Error('Should not access responseText for blob responseType');
        },
        configurable: true,
      });
      blobXhr.open(
        'POST',
        'https://www.google.com/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults',
      );
      expect(() => blobXhr.send()).not.toThrow();

      // 3. Request buffer replay (with source: window matching Chrome runtime) -> re-emits buffered itineraries
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: { type: REQUEST_BUFFER_MESSAGE_TYPE },
        }),
      );
      await new Promise((r) => setTimeout(r, 40));

      const replayed = postedMessages.filter(
        (m) => (m as { type?: string })?.type === PAYLOAD_MESSAGE_TYPE,
      );
      expect(replayed.length).toBeGreaterThanOrEqual(3);

      // 4. SPA history.pushState -> emits URL_CHANGE_MESSAGE_TYPE
      window.history.pushState({}, '', '/travel/flights/booking');
      await new Promise((r) => setTimeout(r, 40));
      const urlMsgs = postedMessages.filter(
        (m) => (m as { type?: string })?.type === URL_CHANGE_MESSAGE_TYPE,
      ) as Array<{ type: string; href: string }>;
      expect(urlMsgs.length).toBeGreaterThanOrEqual(1);
      expect(urlMsgs[0]!.href).toContain('/travel/flights/booking');
    } finally {
      window.removeEventListener('message', onMsg);
      XMLHttpRequest.prototype.open = origOpen;
      XMLHttpRequest.prototype.send = origSend;
      window.history.pushState = origPushState;
      window.history.replaceState = origReplaceState;
      window.history.replaceState({}, '', '/');
    }
  });
});
