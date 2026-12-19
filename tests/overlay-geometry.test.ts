// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import datasetRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema } from '../shared/schema.js';
import { estimateItinerary } from '../extension/src/engine/estimator.js';
import { StarlinkOverlayManager } from '../extension/src/ui/overlay.js';
import { StarlinkTooltipController } from '../extension/src/ui/tooltip.js';

const dataset = StarlinkDatasetSchema.parse(datasetRaw);

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function mockRect(el: Element | null, left: number, top: number, width: number, height: number): void {
  if (!el) throw new Error('Expected element to mock rect');
  el.getBoundingClientRect = () => makeRect(left, top, width, height);
}

function parseTranslate3d(transform: string): { x: number; y: number } {
  const m = transform.match(/translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0(?:px)?\)/);
  if (!m) throw new Error(`Unexpected transform: "${transform}"`);
  return { x: Number(m[1]), y: Number(m[2]) };
}

function overlaps(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

describe('Zero-Mutation Shadow DOM Overlay Geometry (F9)', () => {
  let tooltip: StarlinkTooltipController;
  let overlay: StarlinkOverlayManager;

  beforeEach(() => {
    document.body.innerHTML = '';
    tooltip = new StarlinkTooltipController(document);
    overlay = new StarlinkOverlayManager(tooltip, document);
    mockRect(overlay.host, 0, 0, 0, 0);
  });

  afterEach(() => {
    overlay.destroy();
    tooltip.destroy();
  });

  it('avoids expanded header "Select flight", emissions, and price obstacles, and immediately hides per-leg badges on fold', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="exp-card">
        <div class="gQ6yfe W6QfXd">
          <div class="yR1fYc">
            <span class="S90skc">Departure · Sun, Dec 20</span>
            <div class="y0NSEe"><div class="NZRfve">212 kg CO2e</div></div>
            <button jsname="j4zbVc" type="button">Select flight</button>
            <div class="XWuBZb">$548</div>
          </div>
          <div class="vJccne"><button aria-expanded="true">▴</button></div>
          <div class="m9ravf">
            <div class="c257Jb" id="leg-1">
              <div class="MX5RWe"><span>United</span><span>Airbus A321neo</span></div>
              <div class="L5Okte">Free Wi-Fi</div>
            </div>
          </div>
        </div>
      </li>
    `;

    const card = document.getElementById('exp-card')!;
    const header = card.querySelector('.yR1fYc')!;
    const depText = card.querySelector('.S90skc')!;
    const emissions = card.querySelector('.y0NSEe')!;
    const emissionsInner = card.querySelector('.NZRfve')!;
    const selectBtn = card.querySelector('[jsname="j4zbVc"]')!;
    const price = card.querySelector('.XWuBZb')!;
    const chevBtn = card.querySelector('button[aria-expanded]')!;
    const legEl = document.getElementById('leg-1')!;
    const metaRow = legEl.querySelector('.MX5RWe')!;
    const metaSpans = metaRow.querySelectorAll('span');
    const amenities = legEl.querySelector('.L5Okte')!;

    // Narrow-ish expanded card (720px wide) where hardcoded 31% would collide with left/right obstacles
    mockRect(card, 20, 100, 720, 220);
    mockRect(header, 20, 100, 720, 64);
    mockRect(depText, 40, 120, 210, 20); // left: 40..250
    mockRect(emissions, 410, 120, 95, 20); // 410..505
    mockRect(emissionsInner, 410, 120, 95, 20);
    mockRect(selectBtn, 515, 114, 105, 34); // 515..620
    mockRect(price, 630, 120, 45, 20); // 630..675
    mockRect(chevBtn, 692, 114, 36, 36); // chevron boundary at 668
    mockRect(legEl, 20, 170, 720, 140);
    mockRect(metaRow, 40, 230, 220, 20);
    mockRect(metaSpans[0]!, 40, 230, 60, 20);
    mockRect(metaSpans[1]!, 110, 230, 110, 20);
    mockRect(amenities, 460, 180, 240, 100);

    const est = estimateItinerary(
      {
        id: 'exp-ua',
        source: 'dom',
        stops: 0,
        legs: [
          {
            carrierName: 'United',
            aircraftRaw: 'Airbus A321neo',
            origin: 'SFO',
            destination: 'ORD',
            durationMinutes: 260,
          },
        ],
      },
      dataset,
    );

    overlay.upsertCard(card, est, true, [legEl], dataset.dataAsOf, false);
    const wrappers = overlay.host.shadowRoot!.querySelectorAll<HTMLDivElement>(
      '[data-gf-starlink-overlay-item]',
    );
    const mainWrapper = wrappers[0]!;
    const legWrapper = wrappers[1]!;
    mockRect(mainWrapper, 0, 0, 110, 22);
    mockRect(legWrapper, 0, 0, 96, 20);

    overlay.repositionAll();

    const pos = parseTranslate3d(mainWrapper.style.transform);
    const badgeBox = { left: pos.x, top: pos.y, right: pos.x + 110, bottom: pos.y + 22 };
    // Must sit cleanly inside the 250..410 gap without colliding with depText, emissions, selectBtn, price, or chevron
    expect(overlaps(badgeBox, { left: 40, top: 120, right: 250, bottom: 140 })).toBe(false);
    expect(overlaps(badgeBox, { left: 410, top: 120, right: 505, bottom: 140 })).toBe(false);
    expect(overlaps(badgeBox, { left: 515, top: 114, right: 620, bottom: 148 })).toBe(false);
    expect(badgeBox.right).toBeLessThanOrEqual(668);
    expect(legWrapper.style.visibility).toBe('visible');

    // Simulate clicking fold: button flips aria-expanded="false" immediately BEFORE debounced scanAndRender!
    chevBtn.setAttribute('aria-expanded', 'false');
    overlay.repositionAll();
    expect(legWrapper.style.visibility).toBe('hidden');
  });

  it('places badges cleanly on <=840px mobile card layout avoiding .wtdjmc/.G2WY5c/.XWcVob/.c8rWCd/.BVAVmf/.gKm0ye', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="mob-card">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="OgQvJf nKlB3b" style="display:none"><div class="Ir0Voe"><div class="zxVSec"><span class="mv1WYe">8:20 AM – 11:43 AM</span></div></div></div>
            <div class="wtdjmc">8:20 AM</div>
            <div class="G2WY5c">EWR</div>
            <div class="XWcVob">11:43 AM</div>
            <div class="c8rWCd">MIA</div>
            <div class="BVAVmf">$556</div>
            <div class="gKm0ye"><span class="hF6lYb">Nonstop · 3h 23m · United</span></div>
          </div>
          <div class="vJccne"><button aria-expanded="false">▾</button></div>
        </div>
      </li>
    `;

    const card = document.getElementById('mob-card')!;
    const header = card.querySelector('.yR1fYc')!;
    mockRect(card, 8, 50, 620, 88);
    mockRect(header, 8, 50, 620, 88);
    mockRect(card.querySelector('.wtdjmc'), 24, 62, 62, 18);
    mockRect(card.querySelector('.G2WY5c'), 24, 82, 34, 16);
    mockRect(card.querySelector('.XWcVob'), 120, 62, 68, 18);
    mockRect(card.querySelector('.c8rWCd'), 120, 82, 34, 16);
    mockRect(card.querySelector('.BVAVmf'), 490, 62, 54, 20);
    mockRect(card.querySelector('.gKm0ye'), 24, 106, 200, 18);
    mockRect(card.querySelector('.hF6lYb'), 24, 106, 200, 18);
    mockRect(card.querySelector('button[aria-expanded]'), 584, 70, 32, 32);

    const est = estimateItinerary(
      {
        id: 'mob-ua',
        source: 'dom',
        stops: 0,
        legs: [{ carrierName: 'United', origin: 'EWR', destination: 'MIA', durationMinutes: 203 }],
      },
      dataset,
    );

    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item]',
    )!;
    mockRect(wrapper, 0, 0, 112, 22);

    overlay.repositionAll();
    expect(wrapper.style.visibility).toBe('visible');
    const pos = parseTranslate3d(wrapper.style.transform);
    const badgeBox = { left: pos.x, top: pos.y, right: pos.x + 112, bottom: pos.y + 22 };

    // Must not overlap any mobile obstacle or chevron (chevron left - 24 = 560)
    expect(overlaps(badgeBox, { left: 24, top: 62, right: 86, bottom: 80 })).toBe(false);
    expect(overlaps(badgeBox, { left: 120, top: 62, right: 188, bottom: 80 })).toBe(false);
    expect(overlaps(badgeBox, { left: 490, top: 62, right: 544, bottom: 82 })).toBe(false);
    expect(overlaps(badgeBox, { left: 24, top: 106, right: 224, bottom: 124 })).toBe(false);
    expect(badgeBox.right).toBeLessThanOrEqual(560);
  });

  it('ignores hidden desktop .BVAVmf/.N872Rd in live mobile DOM and avoids mobile expanded .XWcVob', () => {
    // 1. Live mobile DOM where hidden desktop .OgQvJf.nKlB3b precedes visible mobile .BVAVmf/.N872Rd
    document.body.innerHTML = `
      <li class="pIav2d" id="live-mob">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="OgQvJf nKlB3b" style="display:none">
              <div class="Ir0Voe"><div class="zxVSec"><span class="mv1WYe">8:20 AM – 11:43 AM</span></div></div>
              <div class="U3gSDe"><div class="BVAVmf">$590</div><div class="N872Rd">round trip</div></div>
            </div>
            <div class="wtdjmc">8:20 AM</div>
            <div class="G2WY5c">EWR</div>
            <div class="XWcVob">11:43 AM</div>
            <div class="c8rWCd">MIA</div>
            <div class="BVAVmf" id="vis-mob-price">$590</div>
            <div class="N872Rd" id="vis-mob-trip">round trip</div>
            <div class="gKm0ye"><span class="hF6lYb">Nonstop · 3h 23m</span><span class="TEWJFb">212 kg CO2e</span></div>
          </div>
          <div class="vJccne"><button aria-expanded="false">▾</button></div>
        </div>
      </li>
    `;
    const card = document.getElementById('live-mob')!;
    const header = card.querySelector('.yR1fYc')!;
    mockRect(card, 8, 50, 420, 96);
    mockRect(header, 8, 50, 420, 96);
    mockRect(card.querySelector('.wtdjmc'), 20, 62, 62, 18);
    mockRect(card.querySelector('.G2WY5c'), 20, 82, 34, 16);
    mockRect(card.querySelector('.XWcVob'), 100, 62, 68, 18);
    mockRect(card.querySelector('.c8rWCd'), 100, 82, 34, 16);
    mockRect(document.getElementById('vis-mob-price'), 270, 110, 90, 22);
    mockRect(document.getElementById('vis-mob-trip'), 270, 132, 70, 14);
    mockRect(card.querySelector('.gKm0ye'), 20, 110, 340, 22);
    mockRect(card.querySelector('.hF6lYb'), 20, 110, 164, 22);
    mockRect(card.querySelector('.TEWJFb'), 20, 132, 90, 14);
    mockRect(card.querySelector('button[aria-expanded]'), 390, 68, 32, 32);

    const est = estimateItinerary(
      { id: 'lmob', source: 'dom', stops: 0, legs: [{ carrierName: 'United', origin: 'EWR', destination: 'MIA', durationMinutes: 203 }] },
      dataset,
    );
    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>('[data-gf-starlink-overlay-item]')!;
    wrapper.getBoundingClientRect = () => {
      const isTight = Boolean(
        wrapper.querySelector('[data-gf-starlink-badge]')?.shadowRoot?.querySelector('.gfs-badge--tight'),
      );
      return makeRect(0, 0, isTight ? 94 : 132, isTight ? 20 : 22);
    };

    overlay.repositionAll();
    const pos = parseTranslate3d(wrapper.style.transform);
    const badgeW = wrapper.getBoundingClientRect().width;
    const badgeBox = { left: pos.x, top: pos.y, right: pos.x + badgeW, bottom: pos.y + 22 };
    // MUST NOT overlap visible mobile price at [270, 110..360, 132]!
    expect(overlaps(badgeBox, { left: 270, top: 110, right: 360, bottom: 132 })).toBe(false);

    // 2. Mobile <=840px expanded card must avoid .XWcVob
    card.querySelector('button[aria-expanded]')!.setAttribute('aria-expanded', 'true');
    mockRect(card.querySelector('.XWcVob'), 120, 62, 110, 40); // [120..230, 62..102]
    overlay.upsertCard(card, est, true, [], dataset.dataAsOf, false);
    overlay.repositionAll();
    const expPos = parseTranslate3d(wrapper.style.transform);
    const expW = wrapper.getBoundingClientRect().width;
    const expBox = { left: expPos.x, top: expPos.y, right: expPos.x + expW, bottom: expPos.y + 22 };
    expect(overlaps(expBox, { left: 120, top: 62, right: 230, bottom: 102 })).toBe(false);
  });

  it('ignores hidden .fBultf.kvnVYc .y0NSEe, uses open top/bottom bands on dense 850px desktop cards, avoids .x8klId logo & per-leg .often-delayed text', () => {
    // 1. Desktop collapsed card with hidden .fBultf.kvnVYc .y0NSEe preceding visible .OgQvJf.nKlB3b .y0NSEe
    //    AND dense 850px layout where Line 1 & Line 2 are saturated (forcing top/bottom open band usage)
    document.body.innerHTML = `
      <li class="pIav2d" id="dense-card">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="fBultf kvnVYc" style="display:none"><div class="y0NSEe"><div class="NZRfve">Hidden emissions</div></div></div>
            <div class="OgQvJf nKlB3b">
              <div class="x8klId"></div>
              <div class="Ir0Voe">
                <div class="zxVSec"><span class="mv1WYe">8:20 AM – 2:30 PM+1</span></div>
                <div class="sSHqwe tPgKwe ogfYpf"><span>SkyWest DBA United Express</span></div>
              </div>
              <div class="Ak5kof">
                <div class="gvkrdb">6 hr 10 min</div>
                <div class="PTuQse">LGA–MIA</div>
              </div>
              <div class="BbR8Ec">
                <div class="EfT7Ae"><span class="ogfYpf">1 stop</span></div>
                <div class="sSHqwe tPgKwe ogfYpf">1 hr 20 min CLT</div>
              </div>
              <div class="y0NSEe" id="vis-emiss"><div class="NZRfve" id="vis-emiss-inner">212 kg CO2e</div></div>
              <div class="U3gSDe"><div class="BVAVmf">$556</div></div>
            </div>
          </div>
          <div class="vJccne"><button aria-expanded="false">▾</button></div>
        </div>
      </li>
    `;

    const card = document.getElementById('dense-card')!;
    const header = card.querySelector('.yR1fYc')!;
    mockRect(card, 20, 100, 850, 88);
    mockRect(header, 20, 100, 850, 88);
    mockRect(card.querySelector('.x8klId'), 36, 126, 36, 36);
    mockRect(card.querySelector('.zxVSec'), 84, 122, 224, 18); // [84..308, 122..140]
    mockRect(card.querySelector('.Ir0Voe .sSHqwe'), 84, 142, 224, 18); // [84..308, 142..160]
    mockRect(card.querySelector('.Ak5kof'), 316, 122, 90, 38);
    mockRect(card.querySelector('.gvkrdb'), 316, 122, 84, 18);
    mockRect(card.querySelector('.PTuQse'), 316, 142, 74, 18);
    mockRect(card.querySelector('.EfT7Ae span.ogfYpf'), 414, 122, 78, 18);
    mockRect(card.querySelector('.BbR8Ec .sSHqwe'), 414, 142, 100, 18);
    mockRect(document.getElementById('vis-emiss'), 522, 134, 100, 22);
    mockRect(document.getElementById('vis-emiss-inner'), 522, 134, 100, 22);
    mockRect(card.querySelector('.U3gSDe'), 636, 134, 150, 22);
    mockRect(card.querySelector('button[aria-expanded]'), 824, 126, 36, 36); // maxRight = 800

    const est = estimateItinerary(
      { id: 'dense-ua', source: 'dom', stops: 1, legs: [{ carrierName: 'United', origin: 'LGA', destination: 'MIA', durationMinutes: 370 }] },
      dataset,
    );
    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>('[data-gf-starlink-overlay-item]')!;
    mockRect(wrapper, 0, 0, 112, 22);

    overlay.repositionAll();
    const pos = parseTranslate3d(wrapper.style.transform);
    const bBox = { left: pos.x, top: pos.y, right: pos.x + 112, bottom: pos.y + 22 };
    // Must use open top/bottom band (zero overlap with airline, route, emissions, logo, or chevron!)
    expect(overlaps(bBox, { left: 84, top: 142, right: 308, bottom: 160 })).toBe(false);
    expect(overlaps(bBox, { left: 316, top: 142, right: 390, bottom: 160 })).toBe(false);
    expect(overlaps(bBox, { left: 522, top: 134, right: 622, bottom: 156 })).toBe(false);
    expect(overlaps(bBox, { left: 36, top: 126, right: 72, bottom: 162 })).toBe(false);
    expect(bBox.right).toBeLessThanOrEqual(800);

    // 2. Expanded header must avoid airline logo (.x8klId) AND per-leg secondary placement must avoid .often-delayed text
    document.body.innerHTML = `
      <li class="pIav2d" id="logo-leg-card">
        <div class="gQ6yfe W6QfXd">
          <div class="yR1fYc">
            <div class="x8klId" id="airline-logo"></div>
            <span class="S90skc">Departure · Sun, Dec 20</span>
            <button jsname="j4zbVc" type="button">Select flight</button>
            <div class="XWuBZb">$548</div>
          </div>
          <div class="vJccne"><button aria-expanded="true">▴</button></div>
          <div class="m9ravf">
            <div class="c257Jb" id="leg-delayed">
              <div class="MX5RWe"><span>United</span><span>Airbus A321neo</span><span>UA 1248</span></div>
              <div class="often-delayed">Often delayed by 30+ min</div>
              <div class="L5Okte">Free Wi-Fi</div>
            </div>
          </div>
        </div>
      </li>
    `;
    const llCard = document.getElementById('logo-leg-card')!;
    const llHeader = llCard.querySelector('.yR1fYc')!;
    const logo = document.getElementById('airline-logo')!;
    const depTxt = llCard.querySelector('.S90skc')!;
    const selBtn = llCard.querySelector('[jsname="j4zbVc"]')!;
    const price = llCard.querySelector('.XWuBZb')!;
    const chev = llCard.querySelector('button[aria-expanded]')!;
    const legEl = document.getElementById('leg-delayed')!;
    const mxRow = legEl.querySelector('.MX5RWe')!;
    const mxSpans = mxRow.querySelectorAll('span');
    const delayed = legEl.querySelector('.often-delayed')!;
    const amen = legEl.querySelector('.L5Okte')!;

    mockRect(llCard, 40, 100, 620, 220);
    mockRect(llHeader, 40, 100, 620, 64);
    mockRect(logo, 56, 116, 40, 36); // [56..96, 116..152]
    mockRect(depTxt, 165, 122, 180, 20); // [165..345] -> gap between logo(96) & depTxt(165) is too narrow (69px < 94px)!
    mockRect(selBtn, 390, 114, 110, 34); // [390..500]
    mockRect(price, 510, 122, 60, 20);
    mockRect(chev, 616, 114, 36, 36); // maxRight = 592

    mockRect(legEl, 40, 170, 620, 140);
    mockRect(mxRow, 80, 220, 300, 20); // right=380; amenities left=410 -> maxLegRight=398 -> no primary room!
    mockRect(mxSpans[0]!, 80, 220, 60, 20);
    mockRect(mxSpans[1]!, 150, 220, 150, 20);
    mockRect(mxSpans[2]!, 310, 220, 70, 20);
    mockRect(delayed, 80, 244, 180, 20); // [80..260, 244..264]
    mockRect(amen, 410, 180, 230, 110);

    overlay.upsertCard(llCard, est, true, [legEl], dataset.dataAsOf, false);
    const llWrappers = overlay.host.shadowRoot!.querySelectorAll<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="logo-leg-card"]',
    );
    const hdrWrap = llWrappers[0]!;
    const legWrap = llWrappers[1]!;
    mockRect(hdrWrap, 0, 0, 94, 20);
    mockRect(legWrap, 0, 0, 98, 20);

    overlay.repositionAll();

    const hdrPos = parseTranslate3d(hdrWrap.style.transform);
    const hdrBox = { left: hdrPos.x, top: hdrPos.y, right: hdrPos.x + 94, bottom: hdrPos.y + 20 };
    expect(overlaps(hdrBox, { left: 56, top: 116, right: 96, bottom: 152 })).toBe(false);

    const legPos = parseTranslate3d(legWrap.style.transform);
    const legBox = { left: legPos.x, top: legPos.y, right: legPos.x + 98, bottom: legPos.y + 20 };
    // Must NOT overlap .often-delayed text at [80..260, 244..264]!
    expect(overlaps(legBox, { left: 80, top: 244, right: 260, bottom: 264 })).toBe(false);
  });

  it('ignores text nodes inside ancestor opacity:0 tooltip containers when measuring tight text boxes', () => {
    const origCreateRange = document.createRange.bind(document);
    document.body.innerHTML = `
      <li class="pIav2d" id="opacity-card">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="Ir0Voe">
              <div class="zxVSec"><span class="mv1WYe">8:20 AM – 11:43 AM</span></div>
              <div class="sSHqwe tPgKwe ogfYpf">
                <span id="vis-airline">United</span>
                <div class="d53ede" style="opacity: 0"><span id="hidden-tooltip-text">Huge invisible hover tooltip stretching across card</span></div>
              </div>
            </div>
            <div class="Ak5kof"><div class="gvkrdb">3 hr 23 min</div><div class="PTuQse">EWR–MIA</div></div>
            <div class="U3gSDe"><div class="BVAVmf">$556</div></div>
          </div>
          <div class="vJccne"><button aria-expanded="false">▾</button></div>
        </div>
      </li>
    `;

    const card = document.getElementById('opacity-card')!;
    const header = card.querySelector('.yR1fYc')!;
    const visAirline = document.getElementById('vis-airline')!;
    const hiddenTooltipSpan = document.getElementById('hidden-tooltip-text')!;

    mockRect(card, 20, 100, 900, 76);
    mockRect(header, 20, 100, 900, 76);
    mockRect(card.querySelector('.zxVSec'), 80, 114, 150, 20);
    mockRect(card.querySelector('.Ir0Voe .sSHqwe'), 80, 140, 280, 18);
    mockRect(card.querySelector('.Ak5kof'), 380, 114, 100, 44);
    mockRect(card.querySelector('.gvkrdb'), 380, 114, 90, 20);
    mockRect(card.querySelector('.PTuQse'), 380, 140, 60, 18);
    mockRect(card.querySelector('.U3gSDe'), 700, 126, 80, 22);
    mockRect(card.querySelector('button[aria-expanded]'), 864, 120, 36, 36);

    document.createRange = () => {
      const r = origCreateRange();
      let selectedNode: Node | null = null;
      const origSelect = r.selectNodeContents.bind(r);
      r.selectNodeContents = (n: Node) => {
        selectedNode = n;
        origSelect(n);
      };
      r.getBoundingClientRect = () => {
        if (selectedNode?.parentElement === visAirline) {
          return makeRect(80, 140, 50, 18); // tight visible "United": [80..130]
        }
        if (selectedNode?.parentElement === hiddenTooltipSpan) {
          return makeRect(80, 140, 450, 18); // huge invisible tooltip if NOT filtered by ancestor opacity:0!
        }
        return makeRect(0, 0, 0, 0);
      };
      return r;
    };

    try {
      const est = estimateItinerary(
        { id: 'op-ua', source: 'dom', stops: 0, legs: [{ carrierName: 'United', origin: 'EWR', destination: 'MIA', durationMinutes: 203 }] },
        dataset,
      );
      overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
      const wrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
        '[data-gf-starlink-overlay-item][data-for-card="opacity-card"]',
      )!;
      mockRect(wrapper, 0, 0, 112, 22);
      overlay.repositionAll();
      const pos = parseTranslate3d(wrapper.style.transform);
      // With ancestor opacity:0 ignored, airlineBox.right = 130 so Candidate 1 places badge right at 140 (inside Col 1)!
      expect(pos.x).toBe(140);
    } finally {
      document.createRange = origCreateRange;
    }
  });

  it('avoids stacked narrow/mobile .L5Okte / ul.elO9Ce amenities below .MX5RWe and skips 0x0 child selectors in queryFirstVisibleAny', () => {
    // 1. Stacked mobile per-leg amenities below .MX5RWe (amenitiesRect.left <= metaRect.left + 120)
    document.body.innerHTML = `
      <li class="pIav2d" id="mobile-leg-card">
        <div class="gQ6yfe W6QfXd">
          <div class="yR1fYc">
            <span class="S90skc">Departure · Sun, Dec 20</span>
            <div class="y0NSEe"><span class="NZRfve"></span><span class="emiss-text">212 kg CO2e</span></div>
            <div class="YMlIz"><span>$318</span></div>
            <button aria-expanded="true"></button>
          </div>
          <div class="m9ravf">
            <div class="c257Jb" id="stacked-leg">
              <div class="MX5RWe"><span>United · Embraer 175 · UA 5432</span></div>
              <div class="L5Okte">
                <ul class="elO9Ce">
                  <li class="WtSsrd">Average legroom (30 in)</li>
                  <li class="WtSsrd">Free Wi-Fi</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </li>
    `;

    const card = document.getElementById('mobile-leg-card')!;
    const header = card.querySelector('.yR1fYc')!;
    const title = card.querySelector('.S90skc')!;
    const emissWrap = card.querySelector('.y0NSEe')!;
    const emptyChild = card.querySelector('.y0NSEe .NZRfve')!;
    const emissText = card.querySelector('.emiss-text')!;
    const price = card.querySelector('.YMlIz')!;
    const chev = card.querySelector('button[aria-expanded]')!;
    const legEl = document.getElementById('stacked-leg')!;
    const metaRow = legEl.querySelector('.MX5RWe')!;
    const metaSpan = metaRow.querySelector('span')!;
    const amenities = legEl.querySelector('.L5Okte')!;
    const amenitiesList = legEl.querySelector('ul.elO9Ce')!;
    const amenityItems = legEl.querySelectorAll('li.WtSsrd');

    // Header has empty 0x0 .NZRfve child alongside visible 110x22 .y0NSEe placed DIRECTLY at preferredLeft (~243)
    mockRect(card, 16, 100, 720, 260);
    mockRect(header, 16, 100, 720, 72);
    mockRect(title, 32, 128, 170, 20);
    mockRect(emissWrap, 240, 122, 110, 22);
    mockRect(emptyChild, 240, 122, 0, 0);
    mockRect(emissText, 240, 122, 110, 22);
    mockRect(price, 560, 126, 60, 24);
    mockRect(chev, 690, 120, 32, 32);

    // Narrow stacked leg: .MX5RWe fills width, amenities stack BELOW at left=32 (not in right column)
    mockRect(legEl, 16, 184, 392, 160);
    mockRect(metaRow, 32, 200, 348, 20);
    mockRect(metaSpan, 32, 200, 340, 20);
    mockRect(amenities, 32, 224, 208, 50);
    mockRect(amenitiesList, 32, 224, 208, 50);
    mockRect(amenityItems[0]!, 32, 224, 208, 22);
    mockRect(amenityItems[1]!, 32, 250, 140, 22);

    const est = estimateItinerary(
      {
        id: 'stacked-ua',
        source: 'dom',
        stops: 0,
        legs: [{ carrierName: 'United', aircraftRaw: 'Embraer 175', origin: 'SFO', destination: 'ORD', durationMinutes: 250 }],
      },
      dataset,
    );

    overlay.upsertCard(card, est, true, [legEl], dataset.dataAsOf, false);

    const cardWrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="mobile-leg-card"]:not([data-gf-starlink-leg-overlay])',
    )!;
    const legWrapper = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-leg-overlay="true"][data-for-card="mobile-leg-card"]',
    )!;
    mockRect(cardWrapper, 0, 0, 112, 22);
    mockRect(legWrapper, 0, 0, 84, 18);

    overlay.repositionAll();

    // Header badge must NOT overlap .y0NSEe [240,122..350,144] even though .NZRfve is 0x0 and sits at preferredLeft
    const hdrPos = parseTranslate3d(cardWrapper.style.transform);
    const hdrBox = { left: hdrPos.x, top: hdrPos.y, right: hdrPos.x + 112, bottom: hdrPos.y + 22 };
    expect(overlaps(hdrBox, { left: 240, top: 122, right: 350, bottom: 144 })).toBe(false);

    // Leg badge must NOT overlap stacked amenities [32,224..240,274]
    const legPos = parseTranslate3d(legWrapper.style.transform);
    const legBox = { left: legPos.x, top: legPos.y, right: legPos.x + 84, bottom: legPos.y + 18 };
    expect(overlaps(legBox, { left: 32, top: 224, right: 240, bottom: 274 })).toBe(false);
  });

  it('skips 0x0 visible .y0NSEe .NZRfve on collapsed cards (queryFirstVisibleAny) and 0x0 .gKm0ye .hF6lYb on expanded mobile headers', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="collapsed-zero-nz">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="Ir0Voe">
              <div class="zxVSec"><span class="mv1WYe">9:00 AM – 5:00 PM</span></div>
              <div class="sSHqwe"><span>SkyWest DBA United Express</span></div>
            </div>
            <div class="Ak5kof">
              <div class="gvkrdb">5 hr 5 min</div>
              <span class="PTuQse">SFO–ORD</span>
            </div>
            <div class="BbR8Ec">
              <div class="EfT7Ae"><span class="ogfYpf">1 stop</span></div>
              <div class="sSHqwe">55 min DEN</div>
            </div>
            <div class="y0NSEe"><span class="NZRfve"></span><span class="emiss-text">212 kg CO2e</span></div>
            <div class="U3gSDe"><div class="BVAVmf">$412</div></div>
            <button aria-expanded="false"></button>
          </div>
          <div class="m9ravf"></div>
        </div>
      </li>
      <li class="pIav2d" id="expanded-mobile-zero-hf">
        <div class="gQ6yfe W6QfXd">
          <div class="yR1fYc">
            <div class="wtdjmc">7:49 AM</div>
            <div class="gKm0ye"><span class="hF6lYb"></span><span class="mob-summary">Nonstop · 3 hr 19 min · United</span></div>
            <div class="BVAVmf">$533</div>
            <button aria-expanded="true"></button>
          </div>
          <div class="m9ravf"></div>
        </div>
      </li>
    `;

    // 1. Collapsed desktop card where Col1/Col2/Col3 are full and only emissions-to-price gap is open
    const colCard = document.getElementById('collapsed-zero-nz')!;
    mockRect(colCard, 16, 100, 820, 74);
    mockRect(colCard.querySelector('.yR1fYc'), 16, 100, 820, 74);
    mockRect(colCard.querySelector('.Ir0Voe'), 72, 114, 180, 42);
    mockRect(colCard.querySelector('.zxVSec'), 72, 114, 175, 20);
    mockRect(colCard.querySelector('span.mv1WYe'), 72, 114, 175, 20);
    mockRect(colCard.querySelector('.Ir0Voe .sSHqwe'), 72, 138, 178, 18);
    mockRect(colCard.querySelector('.Ak5kof'), 260, 114, 96, 42);
    mockRect(colCard.querySelector('.gvkrdb'), 260, 114, 80, 20);
    mockRect(colCard.querySelector('.PTuQse'), 260, 138, 70, 18);
    mockRect(colCard.querySelector('.BbR8Ec'), 364, 114, 100, 42);
    mockRect(colCard.querySelector('.EfT7Ae'), 364, 114, 70, 20);
    mockRect(colCard.querySelector('.EfT7Ae .ogfYpf'), 364, 114, 70, 20);
    mockRect(colCard.querySelector('.BbR8Ec .sSHqwe'), 364, 138, 92, 18);
    mockRect(colCard.querySelector('.y0NSEe'), 480, 134, 110, 22);
    mockRect(colCard.querySelector('.y0NSEe .NZRfve'), 480, 134, 0, 0);
    mockRect(colCard.querySelector('.emiss-text'), 480, 134, 110, 22);
    mockRect(colCard.querySelector('.U3gSDe'), 728, 126, 62, 22);
    mockRect(colCard.querySelector('.BVAVmf'), 728, 126, 62, 22);
    mockRect(colCard.querySelector('button[aria-expanded]'), 800, 120, 32, 32);

    // 2. Expanded mobile header where .gKm0ye [100..280] has a 0x0 .hF6lYb child
    const mobCard = document.getElementById('expanded-mobile-zero-hf')!;
    mockRect(mobCard, 16, 220, 420, 220);
    mockRect(mobCard.querySelector('.yR1fYc'), 16, 220, 420, 88);
    mockRect(mobCard.querySelector('.wtdjmc'), 24, 228, 70, 20);
    mockRect(mobCard.querySelector('.gKm0ye'), 100, 252, 180, 20);
    mockRect(mobCard.querySelector('.hF6lYb'), 100, 252, 0, 0);
    mockRect(mobCard.querySelector('.mob-summary'), 100, 252, 180, 20);
    mockRect(mobCard.querySelector('.BVAVmf'), 320, 228, 52, 22);
    mockRect(mobCard.querySelector('button[aria-expanded]'), 394, 232, 32, 32);

    const est = estimateItinerary(
      {
        id: 'zero-child-ua',
        source: 'dom',
        stops: 0,
        legs: [{ carrierName: 'United', origin: 'SFO', destination: 'ORD', durationMinutes: 250 }],
      },
      dataset,
    );

    overlay.upsertCard(colCard, est, false, [], dataset.dataAsOf, false);
    overlay.upsertCard(mobCard, est, true, [], dataset.dataAsOf, false);

    const colWrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="collapsed-zero-nz"]',
    )!;
    const mobWrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="expanded-mobile-zero-hf"]',
    )!;
    mockRect(colWrap, 0, 0, 112, 22);
    mockRect(mobWrap, 0, 0, 112, 22);

    overlay.repositionAll();

    // Collapsed card must skip 0x0 .NZRfve and avoid .y0NSEe [480,134..590,156]
    const colPos = parseTranslate3d(colWrap.style.transform);
    const colBox = { left: colPos.x, top: colPos.y, right: colPos.x + 112, bottom: colPos.y + 22 };
    expect(overlaps(colBox, { left: 480, top: 134, right: 590, bottom: 156 })).toBe(false);

    // Expanded mobile card must skip 0x0 .hF6lYb and avoid .gKm0ye [100,252..280,272]
    const mobPos = parseTranslate3d(mobWrap.style.transform);
    const mobBox = { left: mobPos.x, top: mobPos.y, right: mobPos.x + 112, bottom: mobPos.y + 22 };
    expect(overlaps(mobBox, { left: 100, top: 252, right: 280, bottom: 272 })).toBe(false);
  });

  it('places badge with zero overlap on live 412px mobile Google Flights card (tries Row 2 IATA band and 16px top strip)', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="live-mobile-412">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="x8klId"><img alt="AA" /></div>
            <div class="wtdjmc">6:11 AM</div>
            <div class="G2WY5c">SFO</div>
            <div class="XWcVob">12:30 PM</div>
            <div class="c8rWCd">ORD</div>
            <div class="BVAVmf">$590</div>
            <div class="N872Rd">round trip</div>
            <div class="gKm0ye">
              <span class="hF6lYb">Nonstop · 4 hr 19 min</span>
              <span class="TEWJFb">-6% emissions</span>
            </div>
            <div class="vJccne"><button aria-expanded="false"></button></div>
          </div>
          <div class="m9ravf"></div>
        </div>
      </li>
    `;

    const card = document.getElementById('live-mobile-412')!;
    mockRect(card, 16, 522, 380, 88);
    mockRect(card.querySelector('.yR1fYc'), 16, 522, 380, 88);
    mockRect(card.querySelector('.x8klId'), 30, 538, 28, 28);
    mockRect(card.querySelector('.x8klId img'), 30, 538, 28, 28);
    mockRect(card.querySelector('.wtdjmc'), 81, 538, 45, 16);
    mockRect(card.querySelector('.G2WY5c'), 81, 558, 25, 14);
    mockRect(card.querySelector('.XWcVob'), 171, 538, 48, 16);
    mockRect(card.querySelector('.c8rWCd'), 171, 558, 29, 14);
    mockRect(card.querySelector('.BVAVmf'), 290, 538, 54, 16);
    mockRect(card.querySelector('.N872Rd'), 275, 558, 55, 14);
    mockRect(card.querySelector('.gKm0ye'), 81, 590, 245, 18);
    mockRect(card.querySelector('.hF6lYb'), 81, 592, 129, 14);
    mockRect(card.querySelector('.TEWJFb'), 225, 590, 101, 18);
    mockRect(card.querySelector('.vJccne button'), 360, 550, 28, 28);

    const est = estimateItinerary(
      {
        id: 'live-412-aa',
        source: 'ssr',
        stops: 0,
        legs: [{ carrierName: 'American', origin: 'SFO', destination: 'ORD', durationMinutes: 259 }],
      },
      dataset,
    );

    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="live-mobile-412"]',
    )!;
    // Simulate real tight-mode transition: normal is 110x20 (collides on 412px), tight is 92x14 (fits cleanly in 16px top strip!)
    const pill = wrap.querySelector('[data-gf-starlink-badge]')!.shadowRoot!.querySelector('.gfs-badge')!;
    wrap.getBoundingClientRect = () =>
      pill.classList.contains('gfs-badge--tight') ? makeRect(0, 0, 92, 14) : makeRect(0, 0, 110, 20);

    overlay.repositionAll();

    const pos = parseTranslate3d(wrap.style.transform);
    const bBox = { left: pos.x, top: pos.y, right: pos.x + 92, bottom: pos.y + 14 };
    expect(pill.classList.contains('gfs-badge--tight')).toBe(true);
    expect(pos.y).toBeGreaterThanOrEqual(522);
    expect(bBox.bottom).toBeLessThanOrEqual(610);
    // Must not overlap ANY visible mobile element (Row 1, Row 2, Row 3, logo, or chevron)
    const obstacles = [
      { left: 30, top: 538, right: 58, bottom: 566 },   // logo
      { left: 81, top: 538, right: 126, bottom: 554 },  // dep time
      { left: 81, top: 558, right: 106, bottom: 572 },  // SFO
      { left: 171, top: 538, right: 219, bottom: 554 }, // arr time
      { left: 171, top: 558, right: 200, bottom: 572 }, // ORD
      { left: 290, top: 538, right: 344, bottom: 554 }, // price
      { left: 275, top: 558, right: 330, bottom: 572 }, // round trip
      { left: 81, top: 592, right: 210, bottom: 606 },  // Nonstop · 4 hr 19 min
      { left: 225, top: 590, right: 326, bottom: 608 }, // -6% emissions
      { left: 360, top: 550, right: 388, bottom: 578 }, // chevron
    ];
    for (const obs of obstacles) {
      expect(overlaps(bBox, obs)).toBe(false);
    }
  });

  it('treats visually painted aria-hidden="true" .PTuQse route text as a real obstacle on collapsed cards', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="aria-hidden-route-card">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="Ir0Voe">
              <div class="zxVSec"><span class="mv1WYe">9:00 AM – 5:00 PM</span></div>
              <div class="sSHqwe"><span>SkyWest DBA United Express</span></div>
            </div>
            <div class="Ak5kof">
              <div class="gvkrdb">5 hr 5 min</div>
              <span aria-hidden="true" class="PTuQse"><span>SFO</span><span style="display:none">San Francisco</span>–<span>ORD</span></span>
            </div>
            <div class="BbR8Ec">
              <div class="EfT7Ae"><span class="ogfYpf">1 stop</span></div>
              <div class="sSHqwe">55 min DEN</div>
            </div>
            <div class="y0NSEe"><div class="NZRfve">211 kg CO2e</div></div>
            <div class="U3gSDe"><div class="BVAVmf">$412</div></div>
            <button aria-expanded="false"></button>
          </div>
          <div class="m9ravf"></div>
        </div>
      </li>
    `;

    const card = document.getElementById('aria-hidden-route-card')!;
    mockRect(card, 16, 100, 920, 76);
    mockRect(card.querySelector('.yR1fYc'), 16, 100, 920, 76);
    mockRect(card.querySelector('.Ir0Voe'), 76, 114, 240, 42);
    mockRect(card.querySelector('.zxVSec'), 76, 114, 150, 20);
    mockRect(card.querySelector('span.mv1WYe'), 76, 114, 150, 20);
    mockRect(card.querySelector('.Ir0Voe .sSHqwe'), 76, 138, 170, 18);
    mockRect(card.querySelector('.Ak5kof'), 326, 114, 100, 42);
    mockRect(card.querySelector('.gvkrdb'), 326, 114, 80, 20);
    mockRect(card.querySelector('.PTuQse'), 326, 138, 72, 18);
    mockRect(card.querySelector('.BbR8Ec'), 440, 114, 100, 42);
    mockRect(card.querySelector('.EfT7Ae'), 440, 114, 60, 20);
    mockRect(card.querySelector('.EfT7Ae .ogfYpf'), 440, 114, 60, 20);
    mockRect(card.querySelector('.BbR8Ec .sSHqwe'), 440, 138, 86, 18);
    mockRect(card.querySelector('.y0NSEe'), 560, 116, 110, 36);
    mockRect(card.querySelector('.y0NSEe .NZRfve'), 560, 116, 110, 36);
    mockRect(card.querySelector('.U3gSDe'), 790, 118, 80, 34);
    mockRect(card.querySelector('button[aria-expanded]'), 896, 120, 32, 32);

    const est = estimateItinerary(
      {
        id: 'aria-route-ua',
        source: 'payload',
        stops: 1,
        legs: [
          { carrierName: 'SkyWest DBA United Express', aircraftRaw: 'Embraer 175', origin: 'SFO', destination: 'DEN', durationMinutes: 155 },
          { carrierName: 'United', aircraftRaw: 'Boeing 787-9', origin: 'DEN', destination: 'ORD', durationMinutes: 150 },
        ],
      },
      dataset,
    );

    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="aria-hidden-route-card"]',
    )!;
    const pill = wrap.querySelector('[data-gf-starlink-badge]')!.shadowRoot!.querySelector('.gfs-badge')!;
    wrap.getBoundingClientRect = () =>
      pill.classList.contains('gfs-badge--tight') ? makeRect(0, 0, 88, 14) : makeRect(0, 0, 152, 20);

    overlay.repositionAll();

    const pos = parseTranslate3d(wrap.style.transform);
    const w = pill.classList.contains('gfs-badge--tight') ? 88 : 152;
    const h = pill.classList.contains('gfs-badge--tight') ? 14 : 20;
    const bBox = { left: pos.x, top: pos.y, right: pos.x + w, bottom: pos.y + h };
    // Must NEVER overlap aria-hidden="true" .PTuQse [326, 138..398, 156]
    expect(overlaps(bBox, { left: 326, top: 138, right: 398, bottom: 156 })).toBe(false);
  });

  it('places expanded mobile header badge with zero overlap on live 412px and 375px coordinates', () => {
    for (const cfg of [
      { id: 'live-mobile-exp-412', cardW: 380, arrL: 171, destL: 171, priceL: 290, tripL: 275, emissL: 225, chevL: 360 },
      { id: 'live-mobile-exp-375', cardW: 343, arrL: 156, destL: 156, priceL: 253, tripL: 238, emissL: 215, chevL: 323 },
    ]) {
      document.body.innerHTML = `
        <li class="pIav2d" id="${cfg.id}">
          <div class="gQ6yfe W6QfXd">
            <div class="yR1fYc">
              <div class="x8klId"><img alt="AA" /></div>
              <div class="wtdjmc">6:11 AM</div>
              <div class="G2WY5c">SFO</div>
              <div class="XWcVob">12:30 PM</div>
              <div class="c8rWCd">ORD</div>
              <div class="BVAVmf">$590</div>
              <div class="N872Rd">round trip</div>
              <div class="gKm0ye">
                <span class="hF6lYb">Nonstop · 4 hr 19 min</span>
                <span class="TEWJFb">-6% emissions</span>
              </div>
              <div class="vJccne"><button aria-expanded="true"></button></div>
            </div>
            <div class="m9ravf">
              <div class="c257Jb">
                <div class="MX5RWe"><span>American · Economy · Boeing 737-800 · AA 2614</span></div>
              </div>
            </div>
          </div>
        </li>
      `;

      const card = document.getElementById(cfg.id)!;
      mockRect(card, 16, 522, cfg.cardW, 240);
      mockRect(card.querySelector('.yR1fYc'), 16, 522, cfg.cardW, 88);
      mockRect(card.querySelector('.x8klId'), 30, 538, 28, 28);
      mockRect(card.querySelector('.x8klId img'), 30, 538, 28, 28);
      mockRect(card.querySelector('.wtdjmc'), 81, 538, 45, 16);
      mockRect(card.querySelector('.G2WY5c'), 81, 558, 25, 14);
      mockRect(card.querySelector('.XWcVob'), cfg.arrL, 538, 48, 16);
      mockRect(card.querySelector('.c8rWCd'), cfg.destL, 558, 29, 14);
      mockRect(card.querySelector('.BVAVmf'), cfg.priceL, 538, 54, 16);
      mockRect(card.querySelector('.N872Rd'), cfg.tripL, 558, 55, 14);
      mockRect(card.querySelector('.gKm0ye'), 81, 590, cfg.emissL + 101 - 81, 18);
      mockRect(card.querySelector('.hF6lYb'), 81, 592, 129, 14);
      mockRect(card.querySelector('.TEWJFb'), cfg.emissL, 590, 101, 18);
      mockRect(card.querySelector('.vJccne button'), cfg.chevL, 550, 28, 28);
      mockRect(card.querySelector('.c257Jb'), 24, 620, cfg.cardW - 16, 120);
      mockRect(card.querySelector('.MX5RWe'), 32, 650, cfg.cardW - 40, 18);

      const est = estimateItinerary(
        {
          id: cfg.id,
          source: 'ssr',
          stops: 0,
          legs: [{ carrierName: 'American', origin: 'SFO', destination: 'ORD', durationMinutes: 259 }],
        },
        dataset,
      );

      overlay.upsertCard(card, est, true, [], dataset.dataAsOf, false);
      const wrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
        `[data-gf-starlink-overlay-item][data-for-card="${cfg.id}"]:not([data-gf-starlink-leg-overlay])`,
      )!;
      const pill = wrap.querySelector('[data-gf-starlink-badge]')!.shadowRoot!.querySelector('.gfs-badge')!;
      wrap.getBoundingClientRect = () =>
        pill.classList.contains('gfs-badge--tight') ? makeRect(0, 0, 92, 14) : makeRect(0, 0, 110, 20);

      overlay.repositionAll();

      const pos = parseTranslate3d(wrap.style.transform);
      const bBox = { left: pos.x, top: pos.y, right: pos.x + 92, bottom: pos.y + 14 };
      expect(pill.classList.contains('gfs-badge--tight')).toBe(true);
      expect(bBox.top).toBeGreaterThanOrEqual(522);
      expect(bBox.bottom).toBeLessThanOrEqual(610);
      expect(bBox.right).toBeLessThanOrEqual(cfg.chevL - 12);

      const obstacles = [
        { left: 30, top: 538, right: 58, bottom: 566 },                   // logo
        { left: 81, top: 538, right: 126, bottom: 554 },                  // dep time
        { left: 81, top: 558, right: 106, bottom: 572 },                  // SFO
        { left: cfg.arrL, top: 538, right: cfg.arrL + 48, bottom: 554 },  // arr time
        { left: cfg.destL, top: 558, right: cfg.destL + 29, bottom: 572 }, // ORD (.c8rWCd)
        { left: cfg.priceL, top: 538, right: cfg.priceL + 54, bottom: 554 }, // price
        { left: cfg.tripL, top: 558, right: cfg.tripL + 55, bottom: 572 }, // round trip
        { left: 81, top: 592, right: 210, bottom: 606 },                  // Nonstop · 4 hr 19 min
        { left: cfg.emissL, top: 590, right: cfg.emissL + 101, bottom: 608 }, // -6% emissions
        { left: cfg.chevL, top: 550, right: cfg.chevL + 28, bottom: 578 }, // chevron
      ];
      for (const obs of obstacles) {
        expect(overlaps(bBox, obs)).toBe(false);
      }
      overlay.pruneCards(new Set());
    }
  });

  it('rejects visibility: collapse elements in isVisuallyRendered() so collapsed obstacles do not block placement', () => {
    document.body.innerHTML = `
      <li class="pIav2d" id="vis-collapse-card">
        <div class="gQ6yfe m7VU8c">
          <div class="yR1fYc">
            <div class="Ir0Voe">
              <div class="zxVSec"><span class="mv1WYe">9:00 AM – 1:00 PM</span></div>
              <div class="sSHqwe"><span>United</span></div>
            </div>
            <div class="Ak5kof">
              <div class="gvkrdb">4 hr 0 min</div>
              <div style="visibility: collapse;"><span aria-hidden="true" class="PTuQse">SFO–ORD</span></div>
            </div>
            <div class="U3gSDe"><div class="BVAVmf">$390</div></div>
            <button aria-expanded="false"></button>
          </div>
          <div class="m9ravf"></div>
        </div>
      </li>
    `;

    const card = document.getElementById('vis-collapse-card')!;
    mockRect(card, 16, 100, 920, 76);
    mockRect(card.querySelector('.yR1fYc'), 16, 100, 920, 76);
    mockRect(card.querySelector('.Ir0Voe'), 76, 114, 150, 42);
    mockRect(card.querySelector('.zxVSec'), 76, 114, 150, 20);
    mockRect(card.querySelector('span.mv1WYe'), 76, 114, 150, 20);
    mockRect(card.querySelector('.Ir0Voe .sSHqwe'), 76, 138, 60, 18);
    mockRect(card.querySelector('.Ak5kof'), 360, 114, 100, 42);
    mockRect(card.querySelector('.gvkrdb'), 360, 114, 80, 20);
    // Position the visibility:collapse .PTuQse directly over the preferred slot to the right of airline text
    mockRect(card.querySelector('.PTuQse'), 140, 136, 160, 20);
    mockRect(card.querySelector('.U3gSDe'), 790, 118, 80, 34);
    mockRect(card.querySelector('button[aria-expanded]'), 896, 120, 32, 32);

    const est = estimateItinerary(
      {
        id: 'vis-collapse-ua',
        source: 'payload',
        stops: 0,
        legs: [{ carrierName: 'United', aircraftRaw: 'Airbus A321neo', origin: 'SFO', destination: 'ORD', durationMinutes: 240 }],
      },
      dataset,
    );

    overlay.upsertCard(card, est, false, [], dataset.dataAsOf, false);
    const wrap = overlay.host.shadowRoot!.querySelector<HTMLDivElement>(
      '[data-gf-starlink-overlay-item][data-for-card="vis-collapse-card"]',
    )!;
    wrap.getBoundingClientRect = () => makeRect(0, 0, 110, 20);

    overlay.repositionAll();

    const pos = parseTranslate3d(wrap.style.transform);
    const bBox = { left: pos.x, top: pos.y, right: pos.x + 110, bottom: pos.y + 20 };
    // Because .PTuQse is inside visibility:collapse, it must be ignored as an obstacle and badge sits in the prime airline row right next to "United" (x ~= 144)
    expect(pos.x).toBeLessThan(180);
    expect(overlaps(bBox, { left: 140, top: 136, right: 300, bottom: 156 })).toBe(true);
  });
});
