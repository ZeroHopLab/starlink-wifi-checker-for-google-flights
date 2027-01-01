// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import datasetRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema } from '../shared/schema.js';
import { parseAfInitDataScript } from '../extension/src/extractors/payload-parser.js';
import { bootstrapGoogleFlightsStarlink } from '../extension/src/content/index.js';

const liveDataset = StarlinkDatasetSchema.parse(datasetRaw);
const uaA321Neo = liveDataset.airlines['UA']!.fleet.find((f) => f.variant === 'A321NEO')!;
const uaA321NeoBadge =
  uaA321Neo.equipped / uaA321Neo.total >= 0.995
    ? 'Starlink 100%'
    : `Starlink ~${Math.round((uaA321Neo.equipped / uaA321Neo.total) * 100)}%`;
const uaFleetTotals = liveDataset.airlines['UA']!.fleetTotals!;
const uaFleetAvgBadge = `Starlink ~${Math.round((uaFleetTotals.equipped / uaFleetTotals.total) * 100)}%*`;
const wnFleetTotals = liveDataset.airlines['WN']!.fleetTotals!;
const wnFleetAvgBadge = `Starlink ~${Math.round((wnFleetTotals.equipped / wnFleetTotals.total) * 100)}%*`;

function createFlightCardHtml(opts: {
  id: string;
  airline: string;
  dep: string;
  arr: string;
  dur: string;
  stops: string;
  price: string;
  origin?: string;
  dest?: string;
}): string {
  const origin = opts.origin ?? 'SFO';
  const dest = opts.dest ?? 'ORD';
  return `
    <li class="pIav2d" id="${opts.id}">
      <div class="gQ6yfe m7VU8c" jscontroller="yGdjUc">
        <div class="JMc5Xc" role="link" tabindex="0" aria-label="From ${opts.price} US dollars round trip total. ${opts.stops} flight with ${opts.airline}. Leaves San Francisco International Airport at ${opts.dep} on Sunday, December 20 and arrives at Chicago O'Hare International Airport at ${opts.arr} on Sunday, December 20. Total duration ${opts.dur}. Select flight"></div>
        <div class="yR1fYc" jsname="BXUrOb">
          <span>${opts.dep}\u00a0–\u00a0${opts.arr}</span><span>${opts.airline}</span><span>${opts.dur}</span><span>${origin}–${dest}</span><span>${opts.stops}</span><span>$${opts.price}</span>
        </div>
        <div jsaction="JIbuQc:ornU0b">
          <button aria-expanded="false" aria-label="Flight details. Leaves San Francisco International Airport at ${opts.dep} on Sunday, December 20 and arrives at Chicago O'Hare International Airport at ${opts.arr} on Sunday, December 20."></button>
        </div>
        <div class="m9ravf" jsname="XxAJue"></div>
      </div>
    </li>
  `;
}

function expandCardInDom(card: HTMLElement, airline: string, aircraft: string, flightNum: string): void {
  const inner = card.querySelector<HTMLElement>('.gQ6yfe')!;
  inner.classList.remove('m7VU8c');
  inner.classList.add('W6QfXd');
  const btn = card.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  btn.setAttribute('aria-expanded', 'true');

  let details = inner.querySelector<HTMLElement>('.m9ravf');
  if (!details) {
    details = document.createElement('div');
    details.className = 'm9ravf';
    inner.appendChild(details);
  }
  if (!details.querySelector('.c257Jb')) {
    details.innerHTML = `
      <div class="c257Jb">
        <div>5:00\u202fAM San Francisco International Airport\u00a0(SFO)</div>
        <div>Travel time: 4 hr 28 min</div>
        <div>11:28\u202fAM Chicago O'Hare International Airport\u00a0(ORD)</div>
        <div class="MX5RWe"><span>${airline}</span><span>Economy</span><span>${aircraft}</span><span>${flightNum}</span></div>
        <ul role="list" class="elO9Ce">
          <li class="WtSsrd">Average legroom (30 in)</li>
          <li class="WtSsrd">Free ultra fast Wi-Fi</li>
          <li class="WtSsrd">In-seat power & USB outlets</li>
          <li class="WtSsrd">On-demand video</li>
          <li class="WtSsrd">Emissions estimate: 212 kg CO2e</li>
          <li class="WtSsrd">Contrail warming potential: Low</li>
        </ul>
      </div>
    `;
  }
  details.style.display = '';
}

function foldCardInDom(card: HTMLElement): void {
  const inner = card.querySelector<HTMLElement>('.gQ6yfe')!;
  inner.classList.remove('W6QfXd');
  inner.classList.add('m7VU8c');
  const btn = card.querySelector<HTMLButtonElement>('button[aria-expanded]')!;
  btn.setAttribute('aria-expanded', 'false');

  const details = inner.querySelector<HTMLElement>('.m9ravf');
  if (details) {
    details.style.display = 'none';
  }
}

function getOverlayBadgeForCard(cardId: string): HTMLElement | null {
  const overlayRoot = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
  return (
    overlayRoot?.querySelector<HTMLElement>(
      `[data-gf-starlink-overlay-item][data-for-card="${cardId}"]:not([data-gf-starlink-leg-overlay]) [data-gf-starlink-badge]`,
    ) ?? null
  );
}

function getOverlayLegBadgesForCard(cardId: string): HTMLElement[] {
  const overlayRoot = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
  if (!overlayRoot) return [];
  return Array.from(
    overlayRoot.querySelectorAll<HTMLElement>(
      `[data-gf-starlink-leg-overlay][data-for-card="${cardId}"] [data-gf-starlink-badge]`,
    ),
  );
}

describe('Zero-Mutation Overlay lifecycle tests (zero drop/reattach on expand, fold, recycle, View more)', () => {
  let controller: { scanNow: () => void; destroy: () => void } | null = null;

  beforeEach(() => {
    (window as unknown as Record<string, unknown>).__GF_STARLINK_TEST_MODE__ = true;
    document.body.innerHTML = '';
  });

  afterEach(() => {
    controller?.destroy();
    controller = null;
  });

  it('parses Google Flights AF_initDataCallback SSR script even with trailing sideChannel object', () => {
    const leg = [
      'UA', null, null, 'SFO', 'San Francisco', 'ORD', 'Chicago', null,
      [8, 15], null, [14, 40], 265, null, null, null, null, null,
      'Airbus A321neo', null, null, [2026, 12, 20], null, ['UA', '1248', null, 'United'],
    ];
    const scriptText = `AF_initDataCallback({key: 'ds:1', hash: '2', data:${JSON.stringify([[[[leg]]]])}, sideChannel: {a: [1, 2, 3]}});`;

    const itineraries = parseAfInitDataScript(scriptText);
    expect(itineraries).toHaveLength(1);
    expect(itineraries[0]!.legs[0]!.aircraftRaw).toBe('Airbus A321neo');
    expect(itineraries[0]!.legs[0]!.flightNumber).toBe('UA 1248');
  });

  it('never inserts nodes inside Google Flights cards and updates badges IN PLACE without dropping or reattaching on expand/fold', async () => {
    document.body.innerHTML = `
      <div role="tabpanel" id="panel-best">
        <div jsname="IWWDBc">
          <h3>Top departing flights</h3>
          <ul class="Rk10dc" role="list" id="top-list">
            ${createFlightCardHtml({ id: 'top-ua', airline: 'United', dep: '5:00\u202fAM', arr: '11:28\u202fAM', dur: '4 hr 28 min', stops: 'Nonstop', price: '548' })}
            ${createFlightCardHtml({ id: 'top-aa', airline: 'American', dep: '6:11\u202fAM', arr: '12:30\u202fPM', dur: '4 hr 19 min', stops: 'Nonstop', price: '547' })}
            ${createFlightCardHtml({ id: 'top-dl', airline: 'Delta', dep: '7:30\u202fAM', arr: '1:50\u202fPM', dur: '4 hr 20 min', stops: 'Nonstop', price: '560' })}
          </ul>
        </div>
        <div jsname="YdtKid">
          <h3>Other departing flights</h3>
          <ul class="Rk10dc" role="list" id="other-list">
            ${createFlightCardHtml({ id: 'other-f9', airline: 'Frontier', dep: '6:15\u202fAM', arr: '12:26\u202fAM', dur: '16 hr 11 min', stops: '1 stop', price: '490' })}
            ${createFlightCardHtml({ id: 'other-as', airline: 'Alaska', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '520' })}
            <li class="ZVk93d" id="view-more-row"><button>View more flights</button></li>
          </ul>
        </div>
      </div>
      <div role="tabpanel" id="panel-cheapest" style="display: none;">
        <div jsname="IWWDBc">
          <ul class="Rk10dc" role="list">
            ${createFlightCardHtml({ id: 'hidden-ua', airline: 'United', dep: '9:00\u202fAM', arr: '3:20\u202fPM', dur: '4 hr 20 min', stops: 'Nonstop', price: '410' })}
          </ul>
        </div>
      </div>
    `;

    controller = await bootstrapGoogleFlightsStarlink();

    const visibleCardIds = ['top-ua', 'top-aa', 'top-dl', 'other-f9', 'other-as'];

    // 1. ZERO foreign DOM elements inserted inside ANY Google Flights card, AND empty .m9ravf never marks collapsed cards as expanded!
    for (const id of visibleCardIds) {
      expect(document.getElementById(id)!.querySelector('[data-gf-starlink-badge]')).toBeNull();
      expect(getOverlayBadgeForCard(id), `Expected overlay badge for ${id}`).not.toBeNull();
    }
    expect(getOverlayBadgeForCard('view-more-row')).toBeNull();

    // Verify Likely (>=50%) filter actually hides 0% cards (American, Delta, Frontier, Alaska) via <style> rule even with empty .m9ravf in DOM!
    const filterButtons = Array.from(
      document.querySelector('[data-gf-starlink-filterbar]')!.shadowRoot!.querySelectorAll('button'),
    );
    filterButtons.find((b) => b.textContent?.includes('Likely'))!.click();
    expect(getComputedStyle(document.getElementById('top-ua')!).display).not.toBe('none');
    expect(getComputedStyle(document.getElementById('top-aa')!).display).toBe('none');
    expect(getComputedStyle(document.getElementById('top-dl')!).display).toBe('none');
    expect(getComputedStyle(document.getElementById('other-f9')!).display).toBe('none');
    expect(getComputedStyle(document.getElementById('other-as')!).display).toBe('none');
    expect(document.getElementById('top-aa')!.dataset.gfStarlinkHidden).toBe('true');
    // Inline style is never clobbered by Starlink filtering
    expect(document.getElementById('top-aa')!.style.display).toBe('');
    filterButtons.find((b) => b.textContent?.includes('All'))!.click();
    for (const id of visibleCardIds) {
      expect(getComputedStyle(document.getElementById(id)!).display).not.toBe('none');
      expect(document.getElementById(id)!.dataset.gfStarlinkHidden).toBeUndefined();
    }

    // Capture exact DOM node references before expand to prove ZERO drop/reattach!
    const initialNodes = new Map(
      visibleCardIds.map((id) => [id, getOverlayBadgeForCard(id)!]),
    );
    expect(initialNodes.get('top-ua')!.shadowRoot?.textContent).toContain(uaFleetAvgBadge);

    // 2. EXPAND top-ua -> exact same badge DOM node updates IN PLACE to ~94%, and ALL sibling badge nodes stay untouched!
    const topUa = document.getElementById('top-ua')!;
    expandCardInDom(topUa, 'United', 'Airbus A321neo', 'UA\u00a01248');
    controller.scanNow();

    for (const id of visibleCardIds) {
      expect(getOverlayBadgeForCard(id)).toBe(initialNodes.get(id));
    }
    expect(initialNodes.get('top-ua')!.shadowRoot?.textContent).toContain(uaA321NeoBadge);
    expect(getOverlayLegBadgesForCard('top-ua')).toHaveLength(1);

    // 3. FOLD top-ua back -> exact same badge DOM node stays mounted with cached ~94%, leg overlay cleaned up!
    foldCardInDom(topUa);
    controller.scanNow();

    for (const id of visibleCardIds) {
      expect(getOverlayBadgeForCard(id)).toBe(initialNodes.get(id));
    }
    expect(initialNodes.get('top-ua')!.shadowRoot?.textContent).toContain(uaA321NeoBadge);
    expect(getOverlayLegBadgesForCard('top-ua')).toHaveLength(0);

    // 4. Simulate Wiz recycling `top-ua` <li> for a completely different Returning flight (Delta) ->
    // cached United A321neo must NOT leak onto the recycled Delta card!
    topUa.querySelector('.JMc5Xc')!.setAttribute(
      'aria-label',
      'From 420 US dollars round trip total. Nonstop flight with Delta. Leaves Chicago O Hare at 3:00 PM on Sunday, December 27 and arrives at San Francisco at 5:45 PM. Total duration 4 hr 45 min.',
    );
    topUa.querySelector('.yR1fYc')!.innerHTML =
      '<span>3:00\u202fPM\u00a0–\u00a05:45\u202fPM</span><span>Delta</span><span>4 hr 45 min</span><span>ORD–SFO</span><span>Nonstop</span><span>$420</span>';
    controller.scanNow();
    expect(getOverlayBadgeForCard('top-ua')!.shadowRoot?.textContent).toContain('No Starlink');

    // 5. Simulate clicking "View more flights"
    const otherList = document.getElementById('other-list')!;
    const viewMore = document.getElementById('view-more-row')!;
    const temp = document.createElement('div');
    temp.innerHTML = createFlightCardHtml({
      id: 'other-wn',
      airline: 'Southwest',
      dep: '10:30\u202fAM',
      arr: '4:45\u202fPM',
      dur: '4 hr 15 min',
      stops: 'Nonstop',
      price: '480',
    });
    otherList.insertBefore(temp.firstElementChild!, viewMore);
    controller.scanNow();

    expect(getOverlayBadgeForCard('other-wn')!.shadowRoot?.textContent).toContain(wnFleetAvgBadge);
  });

  it('re-scans immediately when date/route changes while focus stays in the date <input> and isolates stale payloads/filters', async () => {
    document.body.innerHTML = `
      <div class="search-bar">
        <input id="departure-date-input" type="text" value="Mon, Dec 14, 2026" aria-label="Departure" />
      </div>
      <div role="tabpanel" id="panel-best">
        <div jsname="IWWDBc">
          <ul class="Rk10dc" role="list" id="top-list">
            ${createFlightCardHtml({ id: 'old-ua-1', airline: 'United', dep: '7:49\u202fAM', arr: '11:08\u202fAM', dur: '3 hr 19 min', stops: 'Nonstop', price: '510', origin: 'SFO', dest: 'ORD' })}
            ${createFlightCardHtml({ id: 'old-aa-2', airline: 'American', dep: '2:50\u202fPM', arr: '6:17\u202fPM', dur: '3 hr 27 min', stops: 'Nonstop', price: '530', origin: 'SFO', dest: 'ORD' })}
          </ul>
        </div>
      </div>
    `;

    controller = await bootstrapGoogleFlightsStarlink();

    // Activate Likely (>=50%) so old-aa-2 gets hidden via data-gf-starlink-hidden="true"
    const filterButtons = Array.from(
      document.querySelector('[data-gf-starlink-filterbar]')!.shadowRoot!.querySelectorAll('button'),
    );
    filterButtons.find((b) => b.textContent?.includes('Likely'))!.click();
    const recycledLi = document.getElementById('old-aa-2')!;
    expect(getComputedStyle(recycledLi).display).toBe('none');
    expect(recycledLi.dataset.gfStarlinkHidden).toBe('true');

    // Feed a United payload at 07:49 -> 11:08 Nonstop into payloadStore (same time as new American LGA->MIA flight!)
    window.dispatchEvent(
      new MessageEvent('message', {
        source: window,
        data: {
          type: 'GF_STARLINK_ITINERARIES_V1',
          itineraries: [
            {
              id: 'ua-dec14-0749',
              source: 'batchexecute',
              origin: 'SFO',
              destination: 'ORD',
              departureTime: '07:49',
              arrivalTime: '11:08',
              stops: 0,
              totalDurationMinutes: 199,
              legs: [
                {
                  carrierName: 'United',
                  flightNumber: 'UA 500',
                  aircraftRaw: 'Airbus A321neo',
                  origin: 'SFO',
                  destination: 'ORD',
                  departureDate: '2026-12-14',
                  departureTime: '07:49',
                  arrivalTime: '11:08',
                  durationMinutes: 199,
                },
              ],
            },
          ],
        },
      }),
    );

    // Focus the date input (just like Google Flights keeps focus inside Thu, Dec 17 after changing date!)
    const dateInput = document.getElementById('departure-date-input') as HTMLInputElement;
    dateInput.focus();
    dateInput.value = 'Thu, Dec 17, 2026';
    expect(document.activeElement).toBe(dateInput);

    // Replace search results with New York -> Miami (American, Delta, United) while input remains focused
    const topList = document.getElementById('top-list')!;
    topList.innerHTML = `
      ${createFlightCardHtml({ id: 'nyc-aa', airline: 'American', dep: '7:49\u202fAM', arr: '11:08\u202fAM', dur: '3 hr 19 min', stops: 'Nonstop', price: '533', origin: 'LGA', dest: 'MIA' })}
      ${createFlightCardHtml({ id: 'nyc-dl', airline: 'Delta', dep: '2:50\u202fPM', arr: '6:17\u202fPM', dur: '3 hr 27 min', stops: 'Nonstop', price: '533', origin: 'LGA', dest: 'MIA' })}
      ${createFlightCardHtml({ id: 'nyc-ua', airline: 'United', dep: '8:20\u202fAM', arr: '11:43\u202fAM', dur: '3 hr 23 min', stops: 'Nonstop', price: '556', origin: 'EWR', dest: 'MIA' })}
    `;

    // Wait for debounced MutationObserver scan (NOT calling scanNow manually!) — MUST NOT freeze due to focused input!
    await new Promise((r) => setTimeout(r, 260));

    // Old badges must be completely pruned (0 ghosts!) and previously hidden detached card must have hidden attr cleared
    expect(getOverlayBadgeForCard('old-ua-1')).toBeNull();
    expect(getOverlayBadgeForCard('old-aa-2')).toBeNull();
    expect(recycledLi.dataset.gfStarlinkHidden).toBeUndefined();

    // Reset filter to All so all 3 new NYC->MIA cards are visible and inspect their exact badges
    filterButtons.find((b) => b.textContent?.includes('All'))!.click();
    expect(getOverlayBadgeForCard('nyc-aa')!.shadowRoot?.textContent).toContain('Starlink Q1 2027');
    expect(getOverlayBadgeForCard('nyc-dl')!.shadowRoot?.textContent).toContain('No Starlink');
    expect(getOverlayBadgeForCard('nyc-ua')!.shadowRoot?.textContent).toContain(uaFleetAvgBadge);
  });

  it('excludes natively hidden cards & selected outbound summary cards from counts, shows Reset on 0 visible matches, and preserves native display:none & CSS hiding (F7)', async () => {
    document.body.innerHTML = `
      <style>
        .native-css-hidden { display: none !important; }
      </style>
      <div role="tabpanel" id="panel-best">
        <ul class="Rk10dc" role="list">
          ${createFlightCardHtml({ id: 'sel-outbound', airline: 'Delta', dep: '6:00\u202fAM', arr: '12:00\u202fPM', dur: '4 hr 0 min', stops: 'Nonstop', price: '400' })}
          ${createFlightCardHtml({ id: 'ret-ua', airline: 'United', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '450' })}
          ${createFlightCardHtml({ id: 'ret-dl', airline: 'Delta', dep: '9:00\u202fAM', arr: '3:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '460' })}
          ${createFlightCardHtml({ id: 'ret-aa-inline', airline: 'American', dep: '10:00\u202fAM', arr: '4:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '470' })}
        </ul>
      </div>
    `;

    // Mark sel-outbound as an already-selected departing flight summary bar ("Change flight")
    const selBtn = document.createElement('button');
    selBtn.textContent = 'Change flight';
    document.getElementById('sel-outbound')!.appendChild(selBtn);

    // Google Flights native filter hides United via card.hidden = true and American via inline display:none
    const uaCard = document.getElementById('ret-ua')!;
    uaCard.hidden = true;
    const aaCard = document.getElementById('ret-aa-inline')!;
    aaCard.style.display = 'none';
    const dlCard = document.getElementById('ret-dl')!;

    controller = await bootstrapGoogleFlightsStarlink();

    const filterRoot = document.querySelector('[data-gf-starlink-filterbar]')!.shadowRoot!;
    // Only ret-dl is a natively visible selectable card (sel-outbound is kept visible & badged, excluded from selectable counts!)
    expect(filterRoot.textContent).toContain('1 flights checked');

    // Activate Likely (>=50%) -> sel-outbound stays visible (exempted!), ret-dl gets hidden by Starlink,
    // AND filter bar STILL shows "Showing 0 of 1" + Reset button WITHOUT needing to remove sel-outbound!
    const buttons = Array.from(filterRoot.querySelectorAll('button'));
    buttons.find((b) => b.textContent?.includes('Likely'))!.click();
    expect(getComputedStyle(document.getElementById('sel-outbound')!).display).not.toBe('none');
    expect(getComputedStyle(dlCard).display).toBe('none');
    expect(dlCard.dataset.gfStarlinkHidden).toBe('true');
    expect(aaCard.style.display).toBe('none');
    expect(aaCard.dataset.gfStarlinkHidden).toBeUndefined();
    expect(filterRoot.textContent).toContain('Showing 0 of 1');
    const resetBtn = buttons.find((b) => b.textContent === 'Reset')!;
    expect(resetBtn.style.display).not.toBe('none');

    // Adversarial: Google applies native inline display:none to ret-dl WHILE ret-dl is hidden by Starlink ->
    // clicking Reset MUST preserve Google's inline display:none!
    dlCard.style.display = 'none';
    resetBtn.click();
    expect(dlCard.style.display).toBe('none');
    expect(dlCard.dataset.gfStarlinkHidden).toBeUndefined();
    expect(aaCard.style.display).toBe('none');
    expect(uaCard.hidden).toBe(true);

    // Adversarial: Live native aria-hidden="true", inline style="display: none", and CSS class toggles observed asynchronously by bodyObserver
    dlCard.style.display = '';
    uaCard.hidden = false;
    await new Promise((r) => setTimeout(r, 240));
    expect(filterRoot.textContent).toContain('2 flights checked');

    // Toggle Starlink Likely (>=50%) so dlCard is hidden by Starlink, then Google adds native CSS hiding class to dlCard
    buttons.find((b) => b.textContent?.includes('Likely'))!.click();
    expect(filterRoot.textContent).toContain('Showing 1 of 2');
    dlCard.classList.add('native-css-hidden');
    await new Promise((r) => setTimeout(r, 240));
    // dlCard is now natively hidden via CSS class -> total selectable drops to 1 (uaCard), so visible === total === 1 ("1 flights checked")
    expect(filterRoot.textContent).toContain('1 flights checked');

    // Native aria-hidden="true" on uaCard observed by bodyObserver
    uaCard.setAttribute('aria-hidden', 'true');
    await new Promise((r) => setTimeout(r, 240));
    expect(document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!.style.display).toBe('none');

    // Clear native aria-hidden -> filter bar and count restore
    uaCard.removeAttribute('aria-hidden');
    await new Promise((r) => setTimeout(r, 240));
    expect(document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!.style.display).toBe('block');
    expect(filterRoot.textContent).toContain('1 flights checked');
  });

  it('hides filter bar on class-toggled modal dialog open, restores on close, and handles Wiz in-place aria-label/text recycling (F8)', async () => {
    document.body.innerHTML = `
      <style>
        #date-dialog { display: none; }
        #date-dialog.open { display: flex; }
      </style>
      <input id="departure-date-input" type="text" value="Sun, Dec 20" aria-label="Departure" />
      <div id="date-dialog" role="dialog" aria-modal="true" aria-label="Select dates">
        <button id="date-done-btn" type="button">Done</button>
      </div>
      <div role="tabpanel">
        <ul class="Rk10dc" role="list">
          ${createFlightCardHtml({ id: 'wiz-card', airline: 'United', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '450' })}
        </ul>
      </div>
    `;

    controller = await bootstrapGoogleFlightsStarlink();
    const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
    expect(filterHost.style.display).toBe('block');

    // Open modal dialog purely via CSS class toggle (no DOM insertion!)
    const dialog = document.getElementById('date-dialog')!;
    dialog.classList.add('open');
    await new Promise((r) => setTimeout(r, 120));
    expect(filterHost.style.display).toBe('none');

    // Close modal dialog purely via CSS class removal -> filter bar restores cleanly
    dialog.classList.remove('open');
    await new Promise((r) => setTimeout(r, 160));
    expect(filterHost.style.display).toBe('block');

    // Wiz in-place recycling: mutate ONLY aria-label and textNode.nodeValue (NO innerHTML replacement!)
    expect(getOverlayBadgeForCard('wiz-card')!.shadowRoot?.textContent).toContain(uaFleetAvgBadge);
    const card = document.getElementById('wiz-card')!;
    card.querySelector('.JMc5Xc')!.setAttribute(
      'aria-label',
      'From 390 US dollars round trip total. Nonstop flight with Delta. Leaves SFO at 1:00 PM and arrives at ORD at 7:15 PM. Total duration 4 hr 15 min.',
    );
    const spans = card.querySelectorAll('.yR1fYc span');
    spans[1]!.firstChild!.nodeValue = 'Delta';

    // Wait for debounced MutationObserver scan triggered by aria-label + characterData
    await new Promise((r) => setTimeout(r, 260));
    expect(getOverlayBadgeForCard('wiz-card')!.shadowRoot?.textContent).toContain('No Starlink');
  });

  it('retains expanded 1-stop DBA aircraft on fold via canonical carrier + lastLeg.destination key and preserves Returning payloads across multi-leg round-trip (F3 & F6)', async () => {
    const rtPath =
      '/travel/flights/search?tfs=CBwQAhoeEgoyMDI2LTEyLTIwagcIARIDU0ZPcgcIARIDT1JEGh4SCjIwMjYtMTItMjdqBwgBEgNPUkRyBwgBEgNTRk9AAUgBcAGCAQsI____________AZgBAQ';
    window.history.replaceState({}, '', rtPath);

    document.body.innerHTML = `
      <div role="tabpanel">
        <h3 id="step-heading">Top departing flights</h3>
        <ul class="Rk10dc" role="list" id="flight-list">
          ${createFlightCardHtml({ id: 'dba-1stop', airline: 'SkyWest DBA United Express', dep: '8:00\u202fAM', arr: '2:30\u202fPM', dur: '6 hr 30 min', stops: '1 stop', price: '412', origin: 'LGA', dest: 'MIA' })}
        </ul>
      </div>
    `;

    try {
      controller = await bootstrapGoogleFlightsStarlink();

      // Expand 1-stop DBA card where .MX5RWe says "United" + bare "Operated by SkyWest" (first leg LGA->CLT E175, second leg CLT->MIA E175)
      const card = document.getElementById('dba-1stop')!;
      const inner = card.querySelector<HTMLElement>('.gQ6yfe')!;
      inner.classList.remove('m7VU8c');
      inner.classList.add('W6QfXd');
      card.querySelector('button[aria-expanded]')!.setAttribute('aria-expanded', 'true');
      const details = card.querySelector<HTMLElement>('.m9ravf')!;
      details.innerHTML = `
        <div class="c257Jb">
          <div>8:00\u202fAM LaGuardia Airport (LGA)</div>
          <div>Travel time: 2 hr 0 min</div>
          <div>10:00\u202fAM Charlotte Douglas (CLT)</div>
          <div class="MX5RWe"><span>United</span><span>Economy</span><span>Embraer 175</span><span>UA\u00a05401</span><span>Operated by SkyWest</span></div>
        </div>
        <div class="c257Jb">
          <div>12:30\u202fPM Charlotte Douglas (CLT)</div>
          <div>Travel time: 2 hr 0 min</div>
          <div>2:30\u202fPM Miami International Airport (MIA)</div>
          <div class="MX5RWe"><span>United</span><span>Economy</span><span>Embraer 175</span><span>UA\u00a05402</span><span>Operated by SkyWest</span></div>
        </div>
      `;
      // Simulate Google hiding .PTuQse while expanded
      const header = card.querySelector('.yR1fYc')!;
      const origHeader = header.innerHTML;
      header.innerHTML = '<span>Departure · Sun, Dec 20</span><span>$412</span>';

      controller.scanNow();
      expect(getOverlayBadgeForCard('dba-1stop')!.shadowRoot?.textContent).toContain('Starlink 100%');
      expect(getOverlayLegBadgesForCard('dba-1stop')).toHaveLength(2);

      // Fold back -> cache key MUST match using canonical UA carrier + lastLeg.destination (MIA), retaining 100%!
      header.innerHTML = origHeader;
      foldCardInDom(card);
      controller.scanNow();
      expect(getOverlayBadgeForCard('dba-1stop')!.shadowRoot?.textContent).toContain('Starlink 100%');

      // Feed Returning flight (2026-12-27 ORD->SFO) payload, then transition to Returning flights step
      window.dispatchEvent(
        new MessageEvent('message', {
          source: window,
          data: {
            type: 'GF_STARLINK_ITINERARIES_V1',
            itineraries: [
              {
                id: 'ret-ua-a321neo',
                source: 'payload',
                origin: 'ORD',
                destination: 'SFO',
                departureTime: '14:00',
                arrivalTime: '16:45',
                stops: 0,
                totalDurationMinutes: 285,
                legs: [
                  {
                    origin: 'ORD',
                    destination: 'SFO',
                    departureDate: '2026-12-27',
                    departureTime: '14:00',
                    arrivalTime: '16:45',
                    durationMinutes: 285,
                    carrierName: 'United',
                    flightNumber: 'UA 777',
                    aircraftRaw: 'Airbus A321neo',
                  },
                ],
              },
            ],
          },
        }),
      );

      document.getElementById('step-heading')!.textContent = 'Top returning flights';
      document.getElementById('flight-list')!.innerHTML = createFlightCardHtml({
        id: 'ret-card-ua',
        airline: 'United',
        dep: '2:00\u202fPM',
        arr: '4:45\u202fPM',
        dur: '4 hr 45 min',
        stops: 'Nonstop',
        price: '480',
        origin: 'ORD',
        dest: 'SFO',
      });

      await new Promise((r) => setTimeout(r, 220));
      // Returning payload MUST NOT have been pruned and MUST match exact Airbus A321neo (~94%)!
      expect(getOverlayBadgeForCard('ret-card-ua')!.shadowRoot?.textContent).toContain(
        uaA321NeoBadge,
      );
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('gates 0x0 dialog detection on zero-layout env and observes ancestor-toggled modals closing after >460ms (F8)', async () => {
    // 1. Real-layout Chromium simulation: document.body has 1280x900 rect, empty 0x0 [aria-modal="true"] shell exists
    const origBodyRect = document.body.getBoundingClientRect;
    document.body.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 1280, bottom: 900, width: 1280, height: 900, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    try {
      document.body.innerHTML = `
        <div id="empty-modal-shell" role="dialog" aria-modal="true"></div>
        <div role="tabpanel">
          <ul class="Rk10dc" role="list" id="real-layout-list">
            ${createFlightCardHtml({ id: 'rl-ua', airline: 'United', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '450' })}
          </ul>
        </div>
      `;

      controller = await bootstrapGoogleFlightsStarlink();
      const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
      // Empty 0x0 [aria-modal="true"] shell in real-layout viewport MUST NOT hide filter bar or freeze scans!
      expect(filterHost.style.display).toBe('block');

      const temp = document.createElement('div');
      temp.innerHTML = createFlightCardHtml({
        id: 'rl-jsx',
        airline: 'JSX',
        dep: '10:00\u202fAM',
        arr: '11:30\u202fAM',
        dur: '1 hr 30 min',
        stops: 'Nonstop',
        price: '299',
      });
      document.getElementById('real-layout-list')!.appendChild(temp.firstElementChild!);
      await new Promise((r) => setTimeout(r, 240));
      expect(getOverlayBadgeForCard('rl-jsx')!.shadowRoot?.textContent).toContain('Starlink 100%');

      controller.destroy();
      controller = null;
    } finally {
      document.body.getBoundingClientRect = origBodyRect;
    }

    // 2. Ancestor-toggled modal backdrop closing after 520ms restores filter bar cleanly via parentElement observation
    document.body.innerHTML = `
      <style>
        .modal-backdrop { display: none; }
        .modal-backdrop.open { display: flex; }
      </style>
      <div class="modal-backdrop" id="backdrop">
        <div id="nested-modal" role="dialog" aria-modal="true">
          <button id="nested-done" type="button">Done</button>
        </div>
      </div>
      <div role="tabpanel">
        <ul class="Rk10dc" role="list">
          ${createFlightCardHtml({ id: 'anc-ua', airline: 'United', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '450' })}
        </ul>
      </div>
    `;
    controller = await bootstrapGoogleFlightsStarlink();
    const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
    expect(filterHost.style.display).toBe('block');

    const backdrop = document.getElementById('backdrop')!;
    backdrop.classList.add('open');
    await new Promise((r) => setTimeout(r, 120));
    expect(filterHost.style.display).toBe('none');

    // Close wrapper ancestor 520ms later
    await new Promise((r) => setTimeout(r, 520));
    backdrop.classList.remove('open');
    await new Promise((r) => setTimeout(r, 140));
    expect(filterHost.style.display).toBe('block');
  });

  it('persists hideZeroPercentBadges in chrome.storage.sync while resetting filterMode to all on reload (F10)', async () => {
    const syncStore: Record<string, unknown> = {};
    const origChrome = (globalThis as Record<string, unknown>).chrome;
    (globalThis as Record<string, unknown>).chrome = {
      storage: {
        sync: {
          get: async (key: string) => ({ [key]: syncStore[key] }),
          set: async (items: Record<string, unknown>) => {
            Object.assign(syncStore, items);
          },
        },
      },
    };

    try {
      document.body.innerHTML = `
        <div role="tabpanel">
          <ul class="Rk10dc" role="list">
            ${createFlightCardHtml({ id: 's-ua', airline: 'United', dep: '8:00\u202fAM', arr: '2:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '450' })}
            ${createFlightCardHtml({ id: 's-dl', airline: 'Delta', dep: '9:00\u202fAM', arr: '3:15\u202fPM', dur: '4 hr 15 min', stops: 'Nonstop', price: '460' })}
          </ul>
        </div>
      `;

      controller = await bootstrapGoogleFlightsStarlink();
      const root1 = document.querySelector('[data-gf-starlink-filterbar]')!.shadowRoot!;
      const likelyBtn = Array.from(root1.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Likely'),
      )!;
      likelyBtn.click();
      root1.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
      await new Promise((r) => setTimeout(r, 20));

      controller.destroy();
      controller = null;

      // Simulate fresh page load: hideZeroPercentBadges stays true, filterMode resets to 'all'
      controller = await bootstrapGoogleFlightsStarlink();
      const root2 = document.querySelector('[data-gf-starlink-filterbar]')!.shadowRoot!;
      expect(root2.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true);
      const activeBtn = root2.querySelector('button.is-active');
      expect(activeBtn?.textContent).toBe('All flights');
      expect(getComputedStyle(document.getElementById('s-dl')!).display).not.toBe('none');
      expect(document.getElementById('s-dl')!.dataset.gfStarlinkHidden).toBeUndefined();
    } finally {
      (globalThis as Record<string, unknown>).chrome = origChrome;
    }
  });

  it('restores filter bar when clicking a backdrop scrim outside a 2-level nested modal wrapper', async () => {
    document.body.innerHTML = `
      <style>
        .scrim { display: none; }
        .scrim.open { display: block; }
      </style>
      <ul>
        ${createFlightCardHtml({ id: 'bd-ua', airline: 'United', dep: '8:00 AM', arr: '11:30 AM', dur: '3 hr 30 min', stops: 'Nonstop', price: '310' })}
      </ul>
      <div class="scrim open" id="modal-scrim">
        <div class="surface">
          <div role="dialog" aria-modal="true" id="nested-modal">Calendar picker</div>
        </div>
      </div>
    `;

    controller = await bootstrapGoogleFlightsStarlink();
    await new Promise((r) => setTimeout(r, 80));

    const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
    expect(filterHost.style.display).toBe('none');

    // Dismiss 2-level modal via clicking the backdrop scrim outside [role="dialog"]
    const scrim = document.getElementById('modal-scrim')!;
    scrim.addEventListener('click', () => {
      window.setTimeout(() => scrim.classList.remove('open'), 50);
    });
    scrim.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // Wait past the 50ms close + 180ms immediate scan
    await new Promise((r) => setTimeout(r, 320));
    expect(filterHost.style.display).toBe('block');
  });

  it('propagates dark-mode auto-theme to overlay, tooltip, and filter bar when document.body background switches to #202124', async () => {
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    document.body.innerHTML = `
      <ul>
        ${createFlightCardHtml({ id: 'theme-ua', airline: 'United', dep: '8:00 AM', arr: '11:30 AM', dur: '3 hr 30 min', stops: 'Nonstop', price: '310' })}
      </ul>
    `;

    controller = await bootstrapGoogleFlightsStarlink();
    await new Promise((r) => setTimeout(r, 80));

    const overlayHost = document.querySelector<HTMLElement>('[data-gf-starlink-overlay]')!;
    const tooltipHost = document.querySelector<HTMLElement>('[data-gf-starlink-tooltip]')!;
    const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
    expect(overlayHost.getAttribute('data-theme')).toBe('light');
    expect(tooltipHost.getAttribute('data-theme')).toBe('light');
    expect(filterHost.getAttribute('data-theme')).toBe('light');

    // Toggle Google Flights dark appearance on document.body
    document.body.style.backgroundColor = 'rgb(32, 33, 36)';
    await new Promise((r) => setTimeout(r, 260));

    expect(overlayHost.getAttribute('data-theme')).toBe('dark');
    expect(tooltipHost.getAttribute('data-theme')).toBe('dark');
    expect(filterHost.getAttribute('data-theme')).toBe('dark');
    document.body.style.backgroundColor = '';
  });

  it('ignores transparent rgba(0, 0, 0, 0) body background and falls back to documentElement then prefers-color-scheme', async () => {
    const origMatchMedia = window.matchMedia;
    try {
      window.matchMedia = ((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      })) as typeof window.matchMedia;

      document.documentElement.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';
      document.body.innerHTML = `
        <ul>
          ${createFlightCardHtml({ id: 'theme-transparent-ua', airline: 'United', dep: '8:00 AM', arr: '11:30 AM', dur: '3 hr 30 min', stops: 'Nonstop', price: '310' })}
        </ul>
      `;

      controller = await bootstrapGoogleFlightsStarlink();
      await new Promise((r) => setTimeout(r, 80));

      const overlayHost = document.querySelector<HTMLElement>('[data-gf-starlink-overlay]')!;
      const tooltipHost = document.querySelector<HTMLElement>('[data-gf-starlink-tooltip]')!;
      const filterHost = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
      expect(overlayHost.getAttribute('data-theme')).toBe('light');
      expect(tooltipHost.getAttribute('data-theme')).toBe('light');
      expect(filterHost.getAttribute('data-theme')).toBe('light');

      // Opaque dark background on <html> with transparent <body> must resolve to 'dark'
      controller.destroy();
      controller = null;
      document.documentElement.style.backgroundColor = 'rgb(32, 33, 36)';
      document.body.style.backgroundColor = 'rgba(0, 0, 0, 0)';

      controller = await bootstrapGoogleFlightsStarlink();
      await new Promise((r) => setTimeout(r, 80));

      const overlayDark = document.querySelector<HTMLElement>('[data-gf-starlink-overlay]')!;
      const tooltipDark = document.querySelector<HTMLElement>('[data-gf-starlink-tooltip]')!;
      const filterDark = document.querySelector<HTMLElement>('[data-gf-starlink-filterbar]')!;
      expect(overlayDark.getAttribute('data-theme')).toBe('dark');
      expect(tooltipDark.getAttribute('data-theme')).toBe('dark');
      expect(filterDark.getAttribute('data-theme')).toBe('dark');
    } finally {
      window.matchMedia = origMatchMedia;
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
    }
  });
});
