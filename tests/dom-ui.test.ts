// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import datasetRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema, type FlightItineraryInput } from '../shared/schema.js';
import {
  extractRouteFromCard,
  extractSearchDateFromPage,
  findFlightResultCards,
  parseDateInputValue,
  parseTfsSearchParams,
  resolveCardItinerary,
} from '../extension/src/content/dom-extractor.js';
import { estimateItinerary } from '../extension/src/engine/estimator.js';
import { createItineraryBadge } from '../extension/src/ui/badge.js';
import { StarlinkFilterBar } from '../extension/src/ui/filter-bar.js';
import { StarlinkTooltipController } from '../extension/src/ui/tooltip.js';

const dataset = StarlinkDatasetSchema.parse(datasetRaw);
const uaA321Neo = dataset.airlines['UA']!.fleet.find((f) => f.variant === 'A321NEO')!;
const uaA321NeoRatio = `${uaA321Neo.equipped} / ${uaA321Neo.total}`;
const uaA321NeoBadge =
  uaA321Neo.equipped / uaA321Neo.total >= 0.995
    ? 'Starlink 100%'
    : `Starlink ~${Math.round((uaA321Neo.equipped / uaA321Neo.total) * 100)}%`;
const uaFleetTotals = dataset.airlines['UA']!.fleetTotals!;
const uaFleetAvgBadge = `Starlink ~${Math.round((uaFleetTotals.equipped / uaFleetTotals.total) * 100)}%*`;

describe('DOM extraction and Shadow DOM UI components', () => {
  it('parses real live Google Flights collapsed and expanded <li class="pIav2d"> markup (no spaces between spans + 6 nested amenity <li>s)', () => {
    const realUrl =
      'https://www.google.com/travel/flights/search?tfs=CBwQAhoeEgoyMDI2LTEyLTIwagcIARIDU0ZPcgcIARIDT1JEGh4SCjIwMjYtMTItMjdqBwgBEgNPUkRyBwgBEgNTRk9AAUgBcAGCAQsI____________AZgBAQ';

    const tfs = parseTfsSearchParams(realUrl);
    expect(tfs.departureDate).toBe('2026-12-20');
    expect(tfs.origin).toBe('SFO');
    expect(tfs.destination).toBe('ORD');

    // Exact concatenated textContent structure observed on live google.com/travel/flights
    document.body.innerHTML = `
      <div role="tabpanel" jsname="rjZo3">
        <div jsname="IWWDBc">
          <h3>Top departing flights</h3>
          <ul class="Rk10dc" role="list">
            <li class="pIav2d">
              <div class="JMc5Xc" role="link" tabindex="0" aria-label="From 547 US dollars round trip total. Nonstop flight with American. Leaves San Francisco International Airport at 6:11\u202fAM on Sunday, December 20 and arrives at Chicago O'Hare International Airport at 12:30\u202fPM on Sunday, December 20. Total duration 4 hr 19 min."></div>
              <div><span>6:11\u202fAM\u00a0–\u00a012:30\u202fPM</span><span>American</span><span>4 hr 19 min</span><span>Nonstop</span><span>1 </span><span>0 </span><span>$547</span><span>round trip</span></div>
            </li>
            <li class="pIav2d">
              <button aria-expanded="true" aria-label="Flight details. Leaves San Francisco International Airport at 5:00\u202fAM on Sunday, December 20 and arrives at Chicago O'Hare International Airport at 11:28\u202fAM on Sunday, December 20."></button>
              <div class="c257Jb">
                <div>5:00\u202fAM San Francisco International Airport\u00a0(SFO)</div>
                <div>Travel time: 4 hr 28 min</div>
                <div>11:28\u202fAM Chicago O'Hare International Airport\u00a0(ORD)</div>
                <div class="MX5RWe"><span>United</span><span>Economy</span><span>Airbus A321neo</span><span>UA\u00a01248</span></div>
                <ul role="list" class="elO9Ce">
                  <li class="WtSsrd">Average legroom (30 in)</li>
                  <li class="WtSsrd">Free ultra fast Wi-Fi</li>
                  <li class="WtSsrd">In-seat power & USB outlets</li>
                  <li class="WtSsrd">On-demand video</li>
                  <li class="WtSsrd">Emissions estimate: 212 kg CO2e</li>
                  <li class="WtSsrd">Contrail warming potential: Low</li>
                </ul>
              </div>
            </li>
          </ul>
        </div>
      </div>
    `;

    const cards = findFlightResultCards(document);
    // Must find BOTH the collapsed American card AND the expanded United card, and NOT any of the 6 amenity <li>s
    expect(cards).toHaveLength(2);

    const emptyStore = new Map<string, FlightItineraryInput>();
    const aaMatch = resolveCardItinerary(cards[0]!, emptyStore, undefined, realUrl);
    expect(aaMatch.itinerary.departureTime).toBe('06:11');
    expect(aaMatch.itinerary.arrivalTime).toBe('12:30');
    expect(aaMatch.itinerary.origin).toBe('SFO');
    expect(aaMatch.itinerary.destination).toBe('ORD');
    expect(aaMatch.itinerary.legs[0]!.carrierName).toBe('American');
    expect(aaMatch.itinerary.legs[0]!.departureDate).toBe('2026-12-20');

    const aaEst = estimateItinerary(aaMatch.itinerary, dataset);
    expect(aaEst.badgeText).toBe('Starlink Q1 2027');

    // Expanded United card extracts exact Airbus A321neo + UA 1248 directly from DOM even without payload!
    const uaMatch = resolveCardItinerary(cards[1]!, emptyStore, undefined, realUrl);
    expect(uaMatch.expandedLegElements).toHaveLength(1);
    expect(uaMatch.itinerary.legs[0]!.flightNumber).toBe('UA 1248');
    expect(uaMatch.itinerary.legs[0]!.aircraftRaw).toBe('Airbus A321neo');
    expect(uaMatch.itinerary.legs[0]!.origin).toBe('SFO');
    expect(uaMatch.itinerary.legs[0]!.destination).toBe('ORD');

    const uaEst = estimateItinerary(uaMatch.itinerary, dataset);
    expect(uaEst.badgeText).toBe(uaA321NeoBadge);
  });

  it('matches intercepted payloads on collapsed cards and renders Shadow DOM badge, tooltip & filter bar', () => {
    document.body.innerHTML = `
      <ul>
        <li class="pIav2d" id="card-ua">
          <div role="link" aria-label="Nonstop flight with United. Leaves SFO at 8:15\u202fAM and arrives at DEN at 11:50\u202fAM.">
            <span>8:15\u202fAM – 11:50\u202fAM</span><span>United</span><span>2 hr 35 min</span><span>SFO–DEN</span><span>Nonstop</span><span>$189</span>
          </div>
        </li>
        <li class="pIav2d" id="card-dl">
          <div role="link" aria-label="Nonstop flight with Delta. Leaves SFO at 9:00\u202fAM and arrives at DEN at 12:40\u202fPM.">
            <span>9:00\u202fAM – 12:40\u202fPM</span><span>Delta</span><span>2 hr 40 min</span><span>SFO–DEN</span><span>Nonstop</span><span>$210</span>
          </div>
        </li>
      </ul>
    `;

    const cards = findFlightResultCards(document);
    expect(cards).toHaveLength(2);

    const payloadStore = new Map<string, FlightItineraryInput>();
    payloadStore.set('ua-1', {
      id: 'ua-1',
      source: 'payload',
      stops: 0,
      origin: 'SFO',
      destination: 'DEN',
      departureTime: '08:15',
      arrivalTime: '11:50',
      totalDurationMinutes: 155,
      legs: [
        {
          origin: 'SFO',
          destination: 'DEN',
          departureDate: '2026-12-14',
          departureTime: '08:15',
          arrivalTime: '11:50',
          durationMinutes: 155,
          marketingCarrier: 'UA',
          operatingCarrier: 'UA',
          carrierName: 'United',
          flightNumber: 'UA 2241',
          aircraftRaw: 'Airbus A321neo',
        },
      ],
    });

    const uaMatch = resolveCardItinerary(cards[0]!, payloadStore);
    expect(uaMatch.itinerary.source).toBe('payload');
    expect(uaMatch.itinerary.legs[0]!.aircraftRaw).toBe('Airbus A321neo');

    const dlMatch = resolveCardItinerary(cards[1]!, payloadStore);
    expect(dlMatch.itinerary.source).toBe('dom');

    const uaEst = estimateItinerary(uaMatch.itinerary, dataset, {
      now: new Date('2026-12-12T18:00:00Z'),
    });
    expect(uaEst.badgeText).toBe(uaA321NeoBadge);

    const tooltip = new StarlinkTooltipController(document);
    const badge = createItineraryBadge(uaEst, tooltip, 'light');
    expect(badge.shadowRoot?.textContent).toContain(uaA321NeoBadge);

    tooltip.showForItinerary(badge, uaEst);
    const tooltipText =
      document.querySelector('[data-gf-starlink-tooltip]')?.shadowRoot?.textContent ?? '';
    expect(tooltipText).toContain(uaA321NeoRatio);
    expect(tooltipText).toContain('MileagePlus');
    expect(tooltipText).toContain('United FleetRadar');

    let latestMode = 'all';
    const filterBar = new StarlinkFilterBar(
      { filterMode: 'all', hideZeroPercentBadges: false },
      (next) => {
        latestMode = next.filterMode;
      },
      document,
    );
    const likelyBtn = Array.from(filterBar.host.shadowRoot!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Likely'),
    );
    likelyBtn?.click();
    expect(latestMode).toBe('likely');

    tooltip.destroy();
  });

  it('extracts leaf .PTuQse IATA codes with hidden tooltip text and decodes city-MID & round-trip tfs accurately (F3)', () => {
    // Live NYC (/m/02_286) -> MIA city-MID tfs from Google Flights
    const cityMidUrl =
      'https://www.google.com/travel/flights/search?tfs=CBwQAhokEgoyMDI2LTEyLTIwagwIAhIIL20vMDJfMjg2cgcIARIDTUlBQAFIAXABggELCP___________wGYAQI';
    const cityTfs = parseTfsSearchParams(cityMidUrl);
    expect(cityTfs.departureDate).toBe('2026-12-20');
    expect(cityTfs.origin).toBeUndefined(); // MUST NOT misassign MIA as origin!
    expect(cityTfs.destination).toBe('MIA');
    expect(cityTfs.dates).toEqual(['2026-12-20']);
    expect(cityTfs.legs).toEqual([
      { date: '2026-12-20', origin: undefined, destination: 'MIA' },
    ]);

    // Round-trip SFO -> ORD (2026-12-20) & ORD -> SFO (2026-12-27)
    const rtUrl =
      'https://www.google.com/travel/flights/search?tfs=CBwQAhoeEgoyMDI2LTEyLTIwagcIARIDU0ZPcgcIARIDT1JEGh4SCjIwMjYtMTItMjdqBwgBEgNPUkRyBwgBEgNTRk9AAUgBcAGCAQsI____________AZgBAQ';
    const rtTfs = parseTfsSearchParams(rtUrl);
    expect(rtTfs.dates).toEqual(['2026-12-20', '2026-12-27']);
    expect(rtTfs.legs).toEqual([
      { date: '2026-12-20', origin: 'SFO', destination: 'ORD' },
      { date: '2026-12-27', origin: 'ORD', destination: 'SFO' },
    ]);

    // Live .PTuQse DOM with embedded hidden airport-name tooltip spans
    document.body.innerHTML = `
      <ul>
        <li class="pIav2d" id="nyc-live-card">
          <div class="JMc5Xc" role="link" aria-label="Nonstop flight with United. Leaves LaGuardia Airport at 8:20\u202fAM on Sunday, December 20 and arrives at Miami International Airport at 11:43\u202fAM. Total duration 3 hr 23 min."></div>
          <div class="yR1fYc">
            <span class="mv1WYe">8:20\u202fAM – 11:43\u202fAM</span>
            <span class="PTuQse"><span>LGA</span><span style="display:none">LaGuardia Airport</span>–<span>MIA</span><span style="display:none">Miami International Airport</span></span>
            <span>United</span><span>3 hr 23 min</span><span>Nonstop</span><span>$556</span>
          </div>
        </li>
      </ul>
    `;

    const card = document.getElementById('nyc-live-card')!;
    expect(extractRouteFromCard(card, card.textContent ?? '')).toEqual({
      origin: 'LGA',
      destination: 'MIA',
    });

    const store = new Map<string, FlightItineraryInput>();
    store.set('ssr-lga-mia', {
      id: 'ssr-lga-mia',
      source: 'ssr',
      origin: 'LGA',
      destination: 'MIA',
      departureTime: '08:20',
      arrivalTime: '11:43',
      stops: 0,
      totalDurationMinutes: 203,
      legs: [
        {
          origin: 'LGA',
          destination: 'MIA',
          departureDate: '2026-12-20',
          departureTime: '08:20',
          arrivalTime: '11:43',
          durationMinutes: 203,
          carrierName: 'United',
          flightNumber: 'UA 1944',
          aircraftRaw: 'Airbus A321neo',
        },
      ],
    });

    const match = resolveCardItinerary(card, store, undefined, cityMidUrl);
    expect(match.itinerary.source).toBe('ssr');
    expect(match.itinerary.origin).toBe('LGA');
    expect(match.itinerary.destination).toBe('MIA');
    expect(match.itinerary.legs[0]!.aircraftRaw).toBe('Airbus A321neo');
  });

  it('prevents $789/223 kg CO2e aircraft false positives, rejects time-mismatched & SkyWest-mismatched payloads, parses yearless dates + <=72h link, and cleanly extracts Operated-by leaf nodes (F4 & F5)', () => {
    // 1. Collapsed United card priced at $789 with 223 kg CO2e must stay fleet average (~51%*), NOT B787-9 or A220-300
    document.body.innerHTML = `
      <input aria-label="Departure" type="text" value="Sun, Dec 20" />
      <ul>
        <li class="pIav2d" id="price-789">
          <div class="JMc5Xc" role="link" aria-label="From 789 US dollars round trip total. Nonstop flight with United. Leaves EWR at 8:20\u202fAM and arrives at MIA at 11:43\u202fAM. Total duration 3 hr 23 min."></div>
          <div class="yR1fYc"><span>8:20\u202fAM – 11:43\u202fAM</span><span>United</span><span>3 hr 23 min</span><span class="PTuQse">EWR–MIA</span><span>Nonstop</span><span>223 kg CO2e</span><span>$789</span></div>
        </li>
        <li class="pIav2d" id="skywest-dl">
          <div class="JMc5Xc" role="link" aria-label="Nonstop flight with SkyWest DBA Delta Connection. Leaves SFO at 9:00\u202fAM and arrives at DEN at 12:35\u202fPM. Total duration 2 hr 35 min."></div>
          <div class="yR1fYc"><span>9:00\u202fAM – 12:35\u202fPM</span><span>SkyWest DBA Delta Connection</span><span>2 hr 35 min</span><span class="PTuQse">SFO–DEN</span><span>Nonstop</span><span>$290</span></div>
        </li>
        <li class="pIav2d" id="exp-operated">
          <button aria-expanded="true"></button>
          <div class="c257Jb">
            <div>9:00\u202fAM Frankfurt Airport (FRA)</div>
            <div>Travel time: 1 hr 20 min</div>
            <div>10:20\u202fAM Milan Linate (LIN)</div>
            <div class="MX5RWe"><span>Lufthansa</span><span>Economy</span><span>Embraer 195</span><span>LH\u00a0270</span><span>Operated by Air Dolomiti</span></div>
            <ul class="elO9Ce"><li class="WtSsrd">Average legroom</li><li class="WtSsrd">Free Wi-Fi</li></ul>
          </div>
        </li>
      </ul>
    `;

    // Yearless date input parsing + rollover + <=72h FleetRadar link
    const refDec = new Date(2026, 11, 18, 12, 0, 0); // Dec 18, 2026 (2 days before Dec 20)
    const extractedDate = extractSearchDateFromPage(
      document,
      'https://www.google.com/travel/flights?q=NYC+to+MIA',
      refDec,
    );
    expect(extractedDate).toBe('2026-12-20');
    expect(parseDateInputValue('Thu, Jan 15', refDec)).toBe('2027-01-15');

    // Payload with same airline/route/stops/duration but BOTH dep & arr times disagree -> MUST be rejected!
    const store = new Map<string, FlightItineraryInput>();
    store.set('wrong-time-ua', {
      id: 'wrong-time-ua',
      source: 'payload',
      origin: 'EWR',
      destination: 'MIA',
      departureTime: '14:00',
      arrivalTime: '17:23',
      stops: 0,
      totalDurationMinutes: 203,
      legs: [
        {
          origin: 'EWR',
          destination: 'MIA',
          departureDate: '2026-12-20',
          departureTime: '14:00',
          arrivalTime: '17:23',
          durationMinutes: 203,
          carrierName: 'United',
          flightNumber: 'UA 789',
          aircraftRaw: 'Boeing 787-9',
        },
      ],
    });
    // SkyWest DBA United Express payload at same time/route as SkyWest DBA Delta Connection card -> MUST be rejected!
    store.set('skywest-ua', {
      id: 'skywest-ua',
      source: 'payload',
      origin: 'SFO',
      destination: 'DEN',
      departureTime: '09:00',
      arrivalTime: '12:35',
      stops: 0,
      totalDurationMinutes: 155,
      legs: [
        {
          origin: 'SFO',
          destination: 'DEN',
          departureDate: '2026-12-20',
          departureTime: '09:00',
          arrivalTime: '12:35',
          durationMinutes: 155,
          operatingCarrier: 'SkyWest DBA United Express',
          carrierName: 'United',
          flightNumber: 'UA 5432',
          aircraftRaw: 'Embraer 175',
        },
      ],
    });

    const uaCardMatch = resolveCardItinerary(
      document.getElementById('price-789')!,
      store,
      extractedDate,
      'https://www.google.com/travel/flights?q=NYC+to+MIA',
    );
    expect(uaCardMatch.itinerary.source).toBe('dom');
    expect(uaCardMatch.itinerary.legs[0]!.aircraftRaw).toBeUndefined();
    const uaEst = estimateItinerary(uaCardMatch.itinerary, dataset, { now: refDec });
    expect(uaEst.badgeText).toBe(uaFleetAvgBadge);
    // Near-term <=72h FleetRadar link works using the parsed yearless date!
    expect(uaEst.legs[0]!.isNearTerm).toBe(true);
    expect(uaEst.legs[0]!.liveCheckUrl).toContain('fleetradar.united.com');
    expect(uaEst.legs[0]!.liveCheckUrl).toContain('date=2026-12-20');

    const dlSkyWestMatch = resolveCardItinerary(
      document.getElementById('skywest-dl')!,
      store,
      extractedDate,
      'https://www.google.com/travel/flights?q=SFO+to+DEN',
    );
    expect(dlSkyWestMatch.itinerary.source).toBe('dom');
    expect(estimateItinerary(dlSkyWestMatch.itinerary, dataset).badgeText).toBe('No Starlink');

    // Expanded card Operated-by leaf extraction MUST NOT leak "Average legroom Free Wi-Fi"
    const opMatch = resolveCardItinerary(
      document.getElementById('exp-operated')!,
      new Map(),
      extractedDate,
      'https://www.google.com/travel/flights',
    );
    expect(opMatch.itinerary.legs[0]!.operatingCarrier).toBe('Air Dolomiti');
  });

  it('syncs StarlinkFilterBar internal state in syncState() and renders badges/tooltips with zero innerHTML writes (F10)', () => {
    // 1. Verify syncState() updates internal closure
    const events: Array<{ filterMode: string; hideZeroPercentBadges: boolean }> = [];
    const bar = new StarlinkFilterBar(
      { filterMode: 'all', hideZeroPercentBadges: false },
      (next) => events.push(next),
      document,
    );
    document.body.appendChild(bar.host);

    bar.syncState({ filterMode: 'likely', hideZeroPercentBadges: true });
    // Now click the checkbox to toggle hideZeroPercentBadges -> filterMode MUST remain 'likely' (not stale 'all'!)
    const checkbox = bar.host.shadowRoot!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(true);
    checkbox.click();
    bar.host.remove();
    expect(events[events.length - 1]).toEqual({
      filterMode: 'likely',
      hideZeroPercentBadges: false,
    });

    // 2. Verify Trusted-Types-safe DOM creation (ZERO Element.prototype.innerHTML setter calls in badge.ts & tooltip.ts!)
    const innerHtmlDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
    const innerHtmlSpy = vi.fn();
    Object.defineProperty(Element.prototype, 'innerHTML', {
      configurable: true,
      get: innerHtmlDescriptor.get,
      set(val: string) {
        innerHtmlSpy(val);
        innerHtmlDescriptor.set!.call(this, val);
      },
    });

    try {
      const tooltip = new StarlinkTooltipController(document);
      const est = estimateItinerary(
        {
          id: 'xss-check',
          source: 'dom',
          stops: 0,
          legs: [
            {
              carrierName: 'United',
              aircraftRaw: 'Airbus A321neo',
              flightNumber: 'UA 1248',
              origin: 'SFO',
              destination: 'ORD',
              departureDate: '2026-12-14',
              durationMinutes: 260,
            },
          ],
        },
        dataset,
        { now: new Date('2026-12-12T18:00:00Z') },
      );

      const badge = createItineraryBadge(est, tooltip, 'dark');
      tooltip.showForItinerary(badge, est);
      tooltip.showForLeg(badge, est.legs[0]!, est.dataAsOf);

      expect(innerHtmlSpy).not.toHaveBeenCalled();
      expect(badge.shadowRoot?.querySelector('svg.gfs-icon')).not.toBeNull();
      expect(badge.shadowRoot?.textContent).toContain(uaA321NeoBadge);
      expect(
        document.querySelector('[data-gf-starlink-tooltip]')?.shadowRoot?.textContent,
      ).toContain(uaA321NeoRatio);
      tooltip.destroy();
    } finally {
      Object.defineProperty(Element.prototype, 'innerHTML', innerHtmlDescriptor);
    }
  });

  it('enforces partial-time & arrival mismatch guards, 3-letter/DBA/ambiguous carrier rules, safe protobuf bounds, yearless/leap/localized dates, .PTuQse edge cases, nested Operated-by, Unicode CO2/EUR, and expanded 1-stop arrivalTime', () => {
    // 1. Hard partial-time & large arrival/duration mismatch guards
    document.body.innerHTML = `
      <ul>
        <li class="pIav2d" id="ua-nonstop">
          <div class="JMc5Xc" role="link" aria-label="Nonstop flight with United. Leaves EWR at 8:20\u202fAM and arrives at MIA at 11:43\u202fAM. Total duration 3 hr 23 min."></div>
          <div class="yR1fYc"><span>8:20\u202fAM – 11:43\u202fAM</span><span>United</span><span>3 hr 23 min</span><span class="PTuQse">EWR–MIA</span><span>Nonstop</span></div>
        </li>
        <li class="pIav2d" id="ua-1stop">
          <div class="JMc5Xc" role="link" aria-label="1 stop flight with United. Leaves SFO at 8:00\u202fAM and arrives at ORD at 3:00\u202fPM. Total duration 5 hr 0 min."></div>
          <div class="yR1fYc"><span>8:00\u202fAM – 3:00\u202fPM</span><span>United</span><span>5 hr 0 min</span><span class="PTuQse">SFO–ORD</span><span>1 stop</span></div>
        </li>
      </ul>
    `;
    const mismatchStore = new Map<string, FlightItineraryInput>();
    mismatchStore.set('wrong-dep-no-arr', {
      id: 'wrong-dep-no-arr',
      source: 'payload',
      origin: 'EWR',
      destination: 'MIA',
      departureTime: '22:15',
      arrivalTime: undefined,
      stops: 0,
      totalDurationMinutes: 203,
      legs: [{ origin: 'EWR', destination: 'MIA', departureTime: '22:15', carrierName: 'United', aircraftRaw: 'Boeing 787-9' }],
    });
    mismatchStore.set('same-dep-arr-4h-off', {
      id: 'same-dep-arr-4h-off',
      source: 'payload',
      origin: 'SFO',
      destination: 'ORD',
      departureTime: '08:00',
      arrivalTime: '19:00',
      stops: 1,
      totalDurationMinutes: 540,
      legs: [{ origin: 'SFO', destination: 'ORD', departureTime: '08:00', arrivalTime: '19:00', carrierName: 'United', aircraftRaw: 'Boeing 787-9' }],
    });

    expect(resolveCardItinerary(document.getElementById('ua-nonstop')!, mismatchStore).itinerary.source).toBe('dom');
    expect(resolveCardItinerary(document.getElementById('ua-1stop')!, mismatchStore).itinerary.source).toBe('dom');

    // 2. Carrier compatibility: 3-letter brands, bare Republic Airways, and ambiguous Royal/China rejections
    const carrierCases: Array<{
      cardCarrier: string;
      candCarrier: string;
      candOp?: string;
      expectMatch: boolean;
    }> = [
      { cardCarrier: 'KLM', candCarrier: 'KLM Royal Dutch Airlines', expectMatch: true },
      { cardCarrier: 'KLM', candCarrier: 'KLM Cityhopper', expectMatch: true },
      { cardCarrier: 'TAP', candCarrier: 'TAP Air Portugal', expectMatch: true },
      { cardCarrier: 'LOT', candCarrier: 'LOT Polish Airlines', expectMatch: true },
      { cardCarrier: 'SAS', candCarrier: 'SAS Connect', expectMatch: true },
      { cardCarrier: 'SAS', candCarrier: 'Scandinavian Airlines', expectMatch: true },
      { cardCarrier: 'ANA', candCarrier: 'ANA Wings', expectMatch: true },
      { cardCarrier: 'ANA', candCarrier: 'All Nippon Airways', expectMatch: true },
      { cardCarrier: 'JAL', candCarrier: 'Japan Airlines', expectMatch: true },
      { cardCarrier: 'JSX', candCarrier: 'JSX Air', expectMatch: true },
      { cardCarrier: 'Republic Airways', candCarrier: 'United', candOp: 'Republic Airways DBA United Express', expectMatch: true },
      { cardCarrier: 'Royal Air Maroc', candCarrier: 'KLM Royal Dutch Airlines', expectMatch: false },
      { cardCarrier: 'China Eastern', candCarrier: 'Air China', expectMatch: false },
    ];
    for (const tc of carrierCases) {
      document.body.innerHTML = `
        <li class="pIav2d" id="carrier-test">
          <div class="JMc5Xc" role="link" aria-label="Nonstop flight with ${tc.cardCarrier}. Leaves AMS at 10:00\u202fAM and arrives at JFK at 12:30\u202fPM. Total duration 8 hr 30 min."></div>
          <div class="yR1fYc"><span>10:00\u202fAM – 12:30\u202fPM</span><span>${tc.cardCarrier}</span><span>8 hr 30 min</span><span class="PTuQse">AMS–JFK</span><span>Nonstop</span></div>
        </li>
      `;
      const store = new Map<string, FlightItineraryInput>();
      store.set('cand', {
        id: 'cand',
        source: 'payload',
        origin: 'AMS',
        destination: 'JFK',
        departureTime: '10:00',
        arrivalTime: '12:30',
        stops: 0,
        totalDurationMinutes: 510,
        legs: [
          {
            origin: 'AMS',
            destination: 'JFK',
            departureTime: '10:00',
            arrivalTime: '12:30',
            carrierName: tc.candCarrier,
            operatingCarrier: tc.candOp,
            aircraftRaw: 'Boeing 787-9',
          },
        ],
      });
      const res = resolveCardItinerary(document.getElementById('carrier-test')!, store);
      expect(
        res.itinerary.source,
        `${tc.cardCarrier} vs ${tc.candOp ?? tc.candCarrier}`,
      ).toBe(tc.expectMatch ? 'payload' : 'dom');
    }

    // 3. Truncated protobuf location submessage [0x12, 0x03, 0x4a, 0x46] must not read OOB NUL byte or drop valid LGA origin
    const truncLoc = [0x12, 0x03, 0x4a, 0x46]; // field 2, len=3, only 2 bytes "JF"
    const validOrig = [0x08, 0x01, 0x12, 0x03, 0x4c, 0x47, 0x41]; // locType=1, "LGA"
    const validDest = [0x08, 0x01, 0x12, 0x03, 0x4d, 0x49, 0x41]; // locType=1, "MIA"
    const legBytes = [
      0x12, 0x0a, ...Array.from('2026-12-20', (c) => c.charCodeAt(0)),
      0x6a, truncLoc.length, ...truncLoc,
      0x6a, validOrig.length, ...validOrig,
      0x72, validDest.length, ...validDest,
    ];
    const tfsBytes = Uint8Array.from([0x1a, legBytes.length, ...legBytes]);
    const tfsB64 = btoa(String.fromCharCode(...tfsBytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const parsedTrunc = parseTfsSearchParams(`https://www.google.com/travel/flights/search?tfs=${tfsB64}`);
    expect(parsedTrunc.origin).toBe('LGA');
    expect(parsedTrunc.destination).toBe('MIA');

    // 4. Yearless date rollover (-1d slack), Feb 29 leap-day rollover, and localized DE/FR/JP dates
    expect(parseDateInputValue('Mon, Dec 20', new Date(2026, 11, 31))).toBe('2027-12-20');
    expect(parseDateInputValue('Fri, Dec 10', new Date(2026, 11, 25))).toBe('2027-12-10');
    expect(parseDateInputValue('Tue, Feb 29', new Date(2027, 2, 10))).toBe('2028-02-29');
    expect(parseDateInputValue('Tue, Feb 29, 2027', new Date(2027, 2, 10))).toBeUndefined();
    expect(parseDateInputValue('So., 20. Dez.', new Date(2026, 11, 18))).toBe('2026-12-20');
    expect(parseDateInputValue('dim. 20 déc.', new Date(2026, 11, 18))).toBe('2026-12-20');
    expect(parseDateInputValue('2026年12月20日', new Date(2026, 11, 18))).toBe('2026-12-20');
    expect(parseDateInputValue('12月20日(日)', new Date(2026, 11, 18))).toBe('2026-12-20');

    // 5. .PTuQse duplicate hidden IATA tooltip & 3-code connecting route
    document.body.innerHTML = `
      <li class="pIav2d" id="dup-iata">
        <span class="PTuQse"><span><span>LGA</span><span style="display:none">LGA</span><span style="display:none">LaGuardia Airport</span></span>–<span><span>MIA</span><span style="display:none">MIA</span></span></span>
      </li>
      <li class="pIav2d" id="three-iata">
        <span class="PTuQse"><span>SFO</span>–<span>DEN</span>–<span>MIA</span></span>
      </li>
    `;
    expect(extractRouteFromCard(document.getElementById('dup-iata')!, '')).toEqual({
      origin: 'LGA',
      destination: 'MIA',
    });
    expect(extractRouteFromCard(document.getElementById('three-iata')!, '')).toEqual({
      origin: 'SFO',
      destination: 'MIA',
    });

    // 6. Nested Operated-by markup, Unicode CO₂e / €789 in .MX5RWe, and expanded 1-stop arrivalTime without ariaSummary
    document.body.innerHTML = `
      <li class="pIav2d" id="nested-op-card">
        <button aria-expanded="true"></button>
        <div class="c257Jb">
          <div>8:00\u202fAM Frankfurt Airport (FRA)</div>
          <div>Travel time: 2 hr 30 min</div>
          <div>10:30\u202fAM Munich Airport (MUC)</div>
          <div class="MX5RWe"><span>Lufthansa</span><span>Operated by <strong>Air Dolomiti</strong></span><span>223 kg CO₂e</span><span>€789</span><span>LH\u00a0270</span></div>
        </div>
        <div class="c257Jb">
          <div>12:00\u202fPM Munich Airport (MUC)</div>
          <div>Travel time: 3 hr 0 min</div>
          <div>3:00\u202fPM Rome Fiumicino (FCO)</div>
          <div>Operated by <span>SkyWest DBA United Express</span></div>
          <div class="MX5RWe"><span>United</span><span>Embraer 175</span><span>UA\u00a05402</span></div>
        </div>
      </li>
    `;
    const expMatch = resolveCardItinerary(document.getElementById('nested-op-card')!, new Map());
    expect(expMatch.itinerary.legs).toHaveLength(2);
    expect(expMatch.itinerary.legs[0]!.operatingCarrier).toBe('Air Dolomiti');
    expect(expMatch.itinerary.legs[0]!.aircraftRaw).toBeUndefined(); // MUST NOT match 223 kg CO₂e or €789!
    expect(expMatch.itinerary.legs[1]!.operatingCarrier).toBe('SkyWest DBA United Express');
    expect(expMatch.itinerary.departureTime).toBe('08:00');
    expect(expMatch.itinerary.arrivalTime).toBe('15:00'); // Last leg arrival, NOT Leg 1's 10:30!
  });

  it('parses FR/IT Tuesday DMY dates, Spanish "de", French "fév.", DST fall-back, rejects partial-time duration & nonstop-vs-1stop mismatches, and prevents EU CO₂e 175 € false E175 match', () => {
    const refDec16 = new Date(2026, 11, 16);
    // 1. FR/IT Tuesday dates MUST parse as DMY (not March 20 / March 15)
    expect(parseDateInputValue('mar. 20 déc.', refDec16)).toBe('2026-12-20');
    expect(parseDateInputValue('mar 20 dic', refDec16)).toBe('2026-12-20');
    expect(parseDateInputValue('mar. 15 janv.', refDec16)).toBe('2027-01-15');
    // Spanish "de" preposition & French "fév."
    expect(parseDateInputValue('dom, 20 de dic', refDec16)).toBe('2026-12-20');
    expect(parseDateInputValue('20 de dic de 2026', refDec16)).toBe('2026-12-20');
    expect(parseDateInputValue('dim. 20 fév.', refDec16)).toBe('2027-02-20');
    // English MDY Tuesday March date still works
    expect(parseDateInputValue('Tue, Mar 20', refDec16)).toBe('2027-03-20');
    // DST fall-back day (2026-11-02 -> 1-day slack for "Sun, Nov 1" must NOT jump to 2027)
    expect(parseDateInputValue('Sun, Nov 1', new Date(2026, 10, 2))).toBe('2026-11-01');
    expect(parseDateInputValue('Sat, Oct 31', new Date(2026, 10, 2))).toBe('2027-10-31');

    // 2. Partial-time nonstop candidate with matching depTime, missing arrTime, and >30m duration diff MUST be rejected
    document.body.innerHTML = `
      <li class="pIav2d" id="partial-dur-card">
        <div role="link" aria-label="Nonstop flight with United. Leaves SFO at 8:00 AM and arrives ORD at 2:15 PM. Total duration 4 hr 15 min."></div>
        <span>8:00 AM – 2:15 PM</span>
        <span>United</span>
        <span>4 hr 15 min</span>
        <span class="PTuQse"><span>SFO</span><span>ORD</span></span>
        <span>Nonstop</span>
      </li>
    `;
    const partialDurStore = new Map<string, FlightItineraryInput>([
      [
        'wrong-dur-nonstop',
        {
          id: 'wrong-dur-nonstop',
          source: 'payload',
          origin: 'SFO',
          destination: 'ORD',
          departureTime: '08:00',
          arrivalTime: undefined,
          totalDurationMinutes: 540, // 4h45m off from card's 255m
          stops: 0,
          legs: [
            {
              carrierName: 'United',
              origin: 'SFO',
              destination: 'ORD',
              departureDate: '2026-12-20',
              departureTime: '08:00',
              aircraftRaw: 'Boeing 787-9',
              durationMinutes: 540,
            },
          ],
        },
      ],
    ]);
    const partialRes = resolveCardItinerary(
      document.getElementById('partial-dur-card')!,
      partialDurStore,
      '2026-12-20',
    );
    expect(partialRes.itinerary.source).toBe('dom');
    expect(partialRes.itinerary.legs[0]?.aircraftRaw).toBeUndefined();

    // 3. Nonstop card MUST NOT match a 1-stop candidate whose arrival time disagrees
    const stopsMismatchStore = new Map<string, FlightItineraryInput>([
      [
        'one-stop-candidate',
        {
          id: 'one-stop-candidate',
          source: 'payload',
          origin: 'SFO',
          destination: 'ORD',
          departureTime: '08:00',
          arrivalTime: '14:35', // 20m off from 14:15
          totalDurationMinutes: 275,
          stops: 1,
          legs: [
            {
              carrierName: 'United',
              origin: 'SFO',
              destination: 'DEN',
              departureDate: '2026-12-20',
              departureTime: '08:00',
              aircraftRaw: 'Embraer 175',
              durationMinutes: 140,
            },
            {
              carrierName: 'United',
              origin: 'DEN',
              destination: 'ORD',
              departureDate: '2026-12-20',
              arrivalTime: '14:35',
              aircraftRaw: 'Embraer 175',
              durationMinutes: 135,
            },
          ],
        },
      ],
    ]);
    const stopsRes = resolveCardItinerary(
      document.getElementById('partial-dur-card')!,
      stopsMismatchStore,
      '2026-12-20',
    );
    expect(stopsRes.itinerary.source).toBe('dom');

    // 4. Collapsed EU card ("223 kg CO₂e" + "175 €") without payload MUST NOT match Embraer 175
    document.body.innerHTML = `
      <li class="pIav2d" id="eu-price-card">
        <span>8:00 AM – 11:30 AM</span>
        <span>United</span>
        <span>Nonstop</span>
        <span>223 kg CO₂e</span>
        <span>175 €</span>
      </li>
    `;
    const euMatch = resolveCardItinerary(document.getElementById('eu-price-card')!, new Map());
    expect(euMatch.itinerary.legs[0]?.aircraftRaw).toBeUndefined();
    const euEstimate = estimateItinerary(euMatch.itinerary, dataset);
    expect(euEstimate.tier).not.toBe('confirmed');
    expect(euEstimate.weightedProbability ?? 0).toBeLessThan(1);
  });
});
