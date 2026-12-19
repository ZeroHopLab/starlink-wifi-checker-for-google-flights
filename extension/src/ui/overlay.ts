import type { ItineraryEstimate } from '../../../shared/schema.js';
import { isCardExpanded, isElementVisible } from '../content/dom-extractor.js';
import {
  createItineraryBadgeHandle,
  createLegBadgeHandle,
  type InteractiveBadgeHandle,
} from './badge.js';
import type { StarlinkTooltipController } from './tooltip.js';

interface OverlayLegEntry {
  legElement: HTMLElement;
  handle: InteractiveBadgeHandle;
  wrapper: HTMLDivElement;
  isTight: boolean;
}

interface OverlayCardEntry {
  card: HTMLElement;
  handle: InteractiveBadgeHandle;
  wrapper: HTMLDivElement;
  legs: OverlayLegEntry[];
  isExpanded: boolean;
  isTight: boolean;
  hiddenBySetting: boolean;
  lastX: number;
  lastY: number;
  lastVisible: boolean;
}

const OVERLAY_CSS = `
:host {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  overflow: visible;
  z-index: 3;
  pointer-events: none;
}

.gfs-overlay-item {
  position: absolute;
  top: 0;
  left: 0;
  display: inline-flex;
  line-height: 0;
  visibility: hidden;
  pointer-events: none;
  will-change: transform;
}
`;

function createPositionWrapper(doc: Document, cardIdHint?: string): HTMLDivElement {
  const wrapper = doc.createElement('div');
  wrapper.className = 'gfs-overlay-item';
  wrapper.setAttribute('data-gf-starlink-overlay-item', 'true');
  if (cardIdHint) {
    wrapper.setAttribute('data-for-card', cardIdHint);
  }
  return wrapper;
}

/**
 * Checks whether an element is visually painted on screen (ignoring `aria-hidden="true"`,
 * which Google Flights sets on visually rendered route text `.PTuQse` and baggage/info `<svg>` icons
 * to avoid screen-reader duplication with `.JMc5Xc[aria-label]`).
 */
function isVisuallyRendered(el: Element | null): boolean {
  if (!el) return false;
  const docEl = el.ownerDocument.documentElement;
  const win = el.ownerDocument.defaultView;
  let cur: Element | null = el;
  while (cur && cur !== docEl) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden) return false;
      if (
        cur.style.display === 'none' ||
        cur.style.visibility === 'hidden' ||
        cur.style.visibility === 'collapse' ||
        cur.style.opacity === '0'
      ) {
        return false;
      }
    }
    if (win) {
      const style = win.getComputedStyle(cur);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.opacity === '0' ||
        Number.parseFloat(style.opacity) === 0
      ) {
        return false;
      }
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Returns the first visibly rendered element matching `selector` inside `root`,
 * preferring elements with non-zero layout dimensions so hidden desktop/expanded siblings
 * (e.g. hidden `.OgQvJf.nKlB3b .BVAVmf` or `.fBultf.kvnVYc .y0NSEe`) never shadow visible ones.
 */
function queryFirstVisible(root: Element, selector: string): HTMLElement | null {
  let firstVisible: HTMLElement | null = null;
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (!isVisuallyRendered(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) {
      return el;
    }
    if (!firstVisible) {
      firstVisible = el;
    }
  }
  return firstVisible;
}

/**
 * Queries selectors in strict priority order (avoiding DOM-order comma selector traps where
 * an ancestor like `.gKm0ye` or `.y0NSEe` always precedes its child `.hF6lYb` / `.NZRfve`).
 */
function queryFirstVisibleAny(root: Element, selectors: string[]): HTMLElement | null {
  let fallback: HTMLElement | null = null;
  for (const sel of selectors) {
    const found = queryFirstVisible(root, sel);
    if (!found) continue;
    const r = found.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) {
      return found;
    }
    if (!fallback) {
      fallback = found;
    }
  }
  return fallback;
}

function hasSizedVisibleChild(root: Element, selector: string): boolean {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) {
    if (!isVisuallyRendered(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      return true;
    }
  }
  return false;
}

function getChevronLeftBoundary(card: HTMLElement, cardRect: DOMRect): number {
  const btn = queryFirstVisibleAny(card, [
    '.vJccne button[aria-expanded]',
    'div[jsaction="JIbuQc:ornU0b"] button[aria-expanded]',
    '.chev-btn',
    'button[aria-expanded]',
    'div[jsaction="JIbuQc:ornU0b"] button',
  ]);
  if (btn) {
    const r = btn.getBoundingClientRect();
    if (r.width > 0) {
      return r.left - 24;
    }
  }
  return cardRect.right - 84;
}

function getRightmostTextSpanRect(container: HTMLElement): DOMRect | null {
  const spans = Array.from(container.querySelectorAll<HTMLElement>('span')).filter(
    (s) => s.children.length === 0 && (s.textContent ?? '').trim().length > 0 && isVisuallyRendered(s),
  );
  if (spans.length === 0) {
    const r = container.getBoundingClientRect();
    return r.width > 0 ? r : null;
  }
  let best: DOMRect | null = null;
  for (const s of spans) {
    const r = s.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && (!best || r.right > best.right)) {
      best = r;
    }
  }
  return best;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function rectsOverlap(a: Box, b: Box, pad = 2): boolean {
  return !(
    a.right + pad <= b.left ||
    a.left >= b.right + pad ||
    a.bottom + pad <= b.top ||
    a.top >= b.bottom + pad
  );
}

/**
 * Checks whether a text node's parent AND every ancestor up to `documentElement` is visually opaque
 * and displayed (catching CSS `opacity: 0` hover tooltip wrappers like `.d53ede` around child spans,
 * while preserving visually rendered `aria-hidden="true"` nodes like `.PTuQse` route codes).
 */
function isVisualTextParentVisible(parentEl: HTMLElement | null): boolean {
  return isVisuallyRendered(parentEl);
}

/**
 * Computes the tight ink bounding box of visible text nodes inside an element
 * (so block <div>s stretching across a 160px column report their actual text width,
 * and hidden/opacity:0 hover tooltip text nodes never inflate obstacle boxes).
 */
function getTightTextBox(el: HTMLElement | null): Box | null {
  if (!el || !isVisuallyRendered(el)) return null;
  const elRect = el.getBoundingClientRect();
  if (elRect.width <= 1 || elRect.height <= 1) return null;

  const doc = el.ownerDocument;
  let minL = Number.POSITIVE_INFINITY;
  let minT = Number.POSITIVE_INFINITY;
  let maxR = Number.NEGATIVE_INFINITY;
  let maxB = Number.NEGATIVE_INFINITY;

  try {
    const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    let node = walker.nextNode();
    const range = doc.createRange();
    while (node) {
      if (
        (node.nodeValue ?? '').trim().length > 0 &&
        isVisualTextParentVisible(node.parentElement)
      ) {
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) {
          if (r.left < minL) minL = r.left;
          if (r.top < minT) minT = r.top;
          if (r.right > maxR) maxR = r.right;
          if (r.bottom > maxB) maxB = r.bottom;
        }
      }
      node = walker.nextNode();
    }
  } catch {
    // Fallback below in environments without Range.getBoundingClientRect
  }

  if (minL < maxR && minT < maxB) {
    return { left: minL, top: minT, right: maxR, bottom: maxB };
  }
  return elRect.width > 2 && elRect.height > 2 ? elRect : null;
}

function pushValidBox(obstacles: Box[], box: Box | null | undefined): void {
  if (box && box.right - box.left > 4 && box.bottom - box.top > 4) {
    obstacles.push(box);
  }
}

/**
 * Collects visible icon/SVG/button/baggage/logo obstacle boxes inside a card header row
 * so badges never overlap airline logos (.x8klId / .logo-col), carry-on/checked bag icons,
 * emissions info icons, or warning chips.
 */
function collectHeaderIconAndControlObstacles(headerEl: HTMLElement, obstacles: Box[]): void {
  const iconControls = headerEl.querySelectorAll<HTMLElement>(
    'svg, img, button, [role="button"], [data-baggage], .baggage-icons, .U3gSDe svg, .y0NSEe svg, .x8klId, .logo-col',
  );
  for (const el of iconControls) {
    if (el.closest('.vJccne')) continue;
    if (!isVisuallyRendered(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) {
      obstacles.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    }
  }
}

/**
 * Finds the best unobstructed horizontal X coordinate inside `[minLeft, maxRight]` at a given `top`
 * for a badge of `(badgeWidth, badgeHeight)`, preferring positions closest to `preferredLeft`.
 */
function findOpenHorizontalSlot(
  minLeft: number,
  maxRight: number,
  top: number,
  badgeWidth: number,
  badgeHeight: number,
  obstacles: Box[],
  preferredLeft?: number,
  padX = 6,
  padY = 1,
): number | null {
  if (maxRight - minLeft < badgeWidth) return null;

  // Filter obstacles that vertically overlap the proposed horizontal band
  const bandObstacles = obstacles
    .filter((obs) => !(top + badgeHeight + padY <= obs.top || top >= obs.bottom + padY))
    .sort((a, b) => a.left - b.left);

  // Merge overlapping horizontal intervals
  const merged: Array<{ left: number; right: number }> = [];
  for (const obs of bandObstacles) {
    const prev = merged[merged.length - 1];
    if (prev && obs.left <= prev.right + 4) {
      prev.right = Math.max(prev.right, obs.right);
    } else {
      merged.push({ left: obs.left, right: obs.right });
    }
  }

  // Compute open horizontal gaps
  const gaps: Array<{ start: number; end: number }> = [];
  const rightGap = padX + 2;
  let cursor = minLeft;
  for (const iv of merged) {
    const gapEnd = Math.min(maxRight, iv.left - padX);
    if (gapEnd - cursor >= badgeWidth) {
      gaps.push({ start: cursor, end: gapEnd });
    }
    cursor = Math.max(cursor, iv.right + rightGap);
  }
  if (maxRight - cursor >= badgeWidth) {
    gaps.push({ start: cursor, end: maxRight });
  }

  if (gaps.length === 0) return null;

  // Choose gap closest to preferredLeft (or first gap on left if none given)
  if (preferredLeft !== undefined) {
    let bestX: number | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const gap of gaps) {
      const clampedX = Math.min(Math.max(preferredLeft, gap.start), gap.end - badgeWidth);
      const dist = Math.abs(clampedX - preferredLeft);
      if (dist < bestDist) {
        bestDist = dist;
        bestX = Math.round(clampedX);
      }
    }
    return bestX;
  }

  return Math.round(gaps[0]!.start);
}

/**
 * Finds the best non-overlapping anchor coordinate inside the card's top header row
 * without modifying a single pixel of Google Flights' DOM.
 */
function computeCardBadgePosition(
  card: HTMLElement,
  isExpanded: boolean,
  badgeWidth: number,
  badgeHeight: number,
  originRect: DOMRect,
): { x: number; y: number; visible: boolean; collided: boolean } {
  const cardRect = card.getBoundingClientRect();
  if (cardRect.width < 120 || cardRect.height < 28) {
    return { x: 0, y: 0, visible: false, collided: false };
  }

  const headerEl = queryFirstVisible(card, '.yR1fYc') ?? card;
  const headerRect = headerEl.getBoundingClientRect();
  const baseRect = headerRect.height >= 28 ? headerRect : cardRect;

  const maxRight = getChevronLeftBoundary(card, cardRect);
  const isNarrow = baseRect.width <= 480;
  const vPad = isNarrow ? 1 : 4;
  let targetLeft: number;
  let targetTop: number;
  let collided = false;

  if (isExpanded) {
    // Obstacle-aware expanded header placement covering BOTH desktop expanded headers
    // (.S90skc, .Ir0Voe, .y0NSEe, [jsname="j4zbVc"], .XWuBZb, .U3gSDe) AND mobile <=840px
    // expanded headers (.wtdjmc, .G2WY5c, .XWcVob, .c8rWCd, .hF6lYb, .TEWJFb, .BVAVmf, .N872Rd).
    const obstacles: Box[] = [];
    const expandedSelectors = [
      '.S90skc',
      '.Ir0Voe',
      '.y0NSEe .NZRfve',
      '.y0NSEe',
      '[jsname="j4zbVc"]',
      '.XWuBZb',
      '.U3gSDe',
      '.BVAVmf',
      '.N872Rd',
      '.wtdjmc',
      '.G2WY5c',
      '.XWcVob',
      '.c8rWCd',
      '.hF6lYb',
      '.TEWJFb',
    ];
    for (const sel of expandedSelectors) {
      for (const el of headerEl.querySelectorAll<HTMLElement>(sel)) {
        if (!isVisuallyRendered(el)) continue;
        // Skip wrapper .y0NSEe if it already contains a sized visible .NZRfve child so tight boxes stay tight
        if (sel === '.y0NSEe' && hasSizedVisibleChild(el, '.NZRfve')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 4 || r.height <= 4) continue;
        if (el.matches('button, [role="button"], [jsname="j4zbVc"]')) {
          pushValidBox(obstacles, { left: r.left, top: r.top, right: r.right, bottom: r.bottom });
        } else {
          pushValidBox(obstacles, getTightTextBox(el));
        }
      }
    }
    // Include .gKm0ye only if neither .hF6lYb nor .TEWJFb is a sized visible child inside it
    const mobileGroupEl = queryFirstVisible(headerEl, '.gKm0ye');
    if (
      mobileGroupEl &&
      !hasSizedVisibleChild(mobileGroupEl, '.hF6lYb') &&
      !hasSizedVisibleChild(mobileGroupEl, '.TEWJFb')
    ) {
      pushValidBox(obstacles, getTightTextBox(mobileGroupEl));
    }
    collectHeaderIconAndControlObstacles(headerEl, obstacles);

    const expVPad = vPad;
    const expPadX = isNarrow ? 3 : 6;
    const expPadY = isNarrow ? 0 : 1;
    const centeredTop = Math.round(baseRect.top + (baseRect.height - badgeHeight) / 2);
    const topBand = Math.round(baseRect.top + expVPad);
    const bottomBand = Math.max(topBand, Math.round(baseRect.bottom - badgeHeight - expVPad));
    const preferredLeft = baseRect.left + Math.min(290, Math.round(baseRect.width * 0.31));
    const minLeft = baseRect.left + 8;

    let placed: { left: number; top: number } | null = null;
    for (const bandTop of [centeredTop, bottomBand, topBand]) {
      const openX = findOpenHorizontalSlot(
        minLeft,
        maxRight,
        bandTop,
        badgeWidth,
        badgeHeight,
        obstacles,
        preferredLeft,
        expPadX,
        expPadY,
      );
      if (openX !== null) {
        placed = { left: openX, top: bandTop };
        break;
      }
    }

    if (placed) {
      targetLeft = placed.left;
      targetTop = placed.top;
    } else {
      collided = true;
      targetLeft = preferredLeft;
      targetTop = centeredTop;
    }
  } else {
    // Detect mobile/narrow layout (<= 840px where Google Flights hides .OgQvJf.nKlB3b and shows .wtdjmc/.G2WY5c/.gKm0ye)
    const desktopTimeEl = queryFirstVisibleAny(headerEl, [
      '.zxVSec',
      'span.mv1WYe',
      '.col-airline > span:first-child',
    ]);
    const desktopTimeBox = getTightTextBox(desktopTimeEl);

    const mobileDepEl = queryFirstVisible(headerEl, '.wtdjmc');
    const mobileMetaEl = queryFirstVisibleAny(headerEl, ['.hF6lYb', '.gKm0ye']);
    const isMobileLayout =
      !desktopTimeBox &&
      Boolean(
        (mobileDepEl && getTightTextBox(mobileDepEl)) ||
          (mobileMetaEl && getTightTextBox(mobileMetaEl)),
      );

    if (isMobileLayout) {
      const mobileDepBox = getTightTextBox(mobileDepEl);
      const mobileOrigBox = getTightTextBox(queryFirstVisible(headerEl, '.G2WY5c'));
      const mobileArrBox = getTightTextBox(queryFirstVisible(headerEl, '.XWcVob'));
      const mobileDestBox = getTightTextBox(queryFirstVisible(headerEl, '.c8rWCd'));
      const mobilePriceBox = getTightTextBox(queryFirstVisible(headerEl, '.BVAVmf'));
      const mobileTripBox = getTightTextBox(queryFirstVisible(headerEl, '.N872Rd'));
      const mobileMetaTextBox = getTightTextBox(mobileMetaEl);
      const mobileEmissBox = getTightTextBox(queryFirstVisible(headerEl, '.TEWJFb'));

      const obstacles: Box[] = [];
      for (const obs of [
        mobileDepBox,
        mobileOrigBox,
        mobileArrBox,
        mobileDestBox,
        mobilePriceBox,
        mobileTripBox,
        mobileMetaTextBox,
        mobileEmissBox,
      ]) {
        pushValidBox(obstacles, obs);
      }
      collectHeaderIconAndControlObstacles(headerEl, obstacles);

      const minLeft = baseRect.left + 8;
      const mobileCandidateRows: Array<{ top: number; preferredLeft?: number }> = [];
      // 1. Row 3: beside stops/duration/airline summary (.hF6lYb / .gKm0ye)
      if (mobileMetaTextBox) {
        mobileCandidateRows.push({
          top: Math.round(
            mobileMetaTextBox.top + (mobileMetaTextBox.bottom - mobileMetaTextBox.top - badgeHeight) / 2,
          ),
          preferredLeft: Math.round(mobileMetaTextBox.right + 6),
        });
      }
      // 2. Row 2: airport code row (.G2WY5c / .c8rWCd, e.g. SFO / ORD / round trip)
      if (mobileDestBox || mobileOrigBox) {
        const ref = mobileDestBox ?? mobileOrigBox!;
        mobileCandidateRows.push({
          top: Math.round(ref.top + (ref.bottom - ref.top - badgeHeight) / 2),
          preferredLeft: Math.round(ref.right + 6),
        });
      }
      // 3. Row 1: departure/arrival times row (.wtdjmc / .XWcVob)
      if (mobileArrBox || mobileDepBox) {
        const ref = mobileArrBox ?? mobileDepBox!;
        mobileCandidateRows.push({
          top: Math.round(ref.top + (ref.bottom - ref.top - badgeHeight) / 2),
          preferredLeft: Math.round(ref.right + 6),
        });
      }
      // 4. Top header margin strip (16px padding above Row 1 on live <=840px Google Flights)
      mobileCandidateRows.push({
        top: Math.round(baseRect.top + vPad),
        preferredLeft: mobileDepBox ? Math.round(mobileDepBox.left) : minLeft,
      });
      // 5. Bottom margin strip
      mobileCandidateRows.push({
        top: Math.max(Math.round(baseRect.top + vPad), Math.round(baseRect.bottom - badgeHeight - vPad)),
        preferredLeft: mobileDepBox ? Math.round(mobileDepBox.left) : minLeft,
      });

      const mobilePadX = isNarrow ? 3 : 5;
      const mobilePadY = isNarrow ? 0 : 1;
      let placed: { left: number; top: number } | null = null;
      for (const row of mobileCandidateRows) {
        const clampedTop = Math.min(
          Math.max(row.top, Math.round(baseRect.top + vPad)),
          Math.max(Math.round(baseRect.top + vPad), Math.round(baseRect.bottom - badgeHeight - vPad)),
        );
        const x = findOpenHorizontalSlot(
          minLeft,
          maxRight,
          clampedTop,
          badgeWidth,
          badgeHeight,
          obstacles,
          row.preferredLeft,
          mobilePadX,
          mobilePadY,
        );
        if (x !== null) {
          placed = { left: x, top: clampedTop };
          break;
        }
      }

      if (placed) {
        targetLeft = placed.left;
        targetTop = placed.top;
      } else {
        collided = true;
        targetLeft = Math.round(baseRect.left + Math.min(180, baseRect.width * 0.25));
        targetTop = Math.max(baseRect.top + vPad, baseRect.bottom - badgeHeight - vPad);
      }
    } else {
      // Desktop collapsed card (>= 841px): measure tight ink boxes across every visible column including
      // +1/+2 next-day superscripts (.zxVSec), airline logo, and baggage/emissions icons so we NEVER overlap text!
      const timeBox = desktopTimeBox;

      const airlineContainer = queryFirstVisibleAny(headerEl, [
        '.Ir0Voe .sSHqwe.tPgKwe.ogfYpf',
        '.Ir0Voe .sSHqwe',
        '.col > .muted',
        '.col > span:last-child',
      ]);
      const airlineBox = airlineContainer
        ? (getTightTextBox(airlineContainer) ?? getRightmostTextSpanRect(airlineContainer))
        : null;

      const ak5kofEl = queryFirstVisible(headerEl, '.Ak5kof');
      const ak5kofRect = ak5kofEl?.getBoundingClientRect();
      const durBox = getTightTextBox(
        queryFirstVisibleAny(headerEl, ['.gvkrdb', '[aria-label*="Total duration"]']),
      );
      const routeBox = getTightTextBox(queryFirstVisible(headerEl, '.PTuQse'));
      const stopsBox = getTightTextBox(
        queryFirstVisibleAny(headerEl, ['.EfT7Ae span.ogfYpf', '[aria-label="Nonstop flight."]']),
      );

      const layoverEl = queryFirstVisibleAny(headerEl, [
        '.BbR8Ec .sSHqwe.tPgKwe.ogfYpf',
        '.BbR8Ec .sSHqwe',
      ]);
      const layoverBox =
        layoverEl && (layoverEl.textContent?.trim().length ?? 0) > 0
          ? getTightTextBox(layoverEl)
          : null;
      const hasVisibleLayover = Boolean(layoverBox && layoverBox.right - layoverBox.left > 8);

      const emissionsBox = getTightTextBox(
        queryFirstVisibleAny(headerEl, ['.y0NSEe .NZRfve', '.y0NSEe']),
      );
      const priceBox = getTightTextBox(queryFirstVisible(headerEl, '.U3gSDe'));

      // Line-2 baseline strictly below the departure/arrival time (`timeBox.bottom + 2`)
      const safeBelowTimeTop =
        timeBox && timeBox.bottom - timeBox.top > 8
          ? Math.min(baseRect.bottom - badgeHeight - 4, Math.round(timeBox.bottom + 2))
          : baseRect.bottom - badgeHeight - 8;

      const obstacles: Box[] = [];
      for (const obs of [
        timeBox,
        airlineBox,
        durBox,
        routeBox,
        stopsBox,
        hasVisibleLayover ? layoverBox : null,
        emissionsBox,
        priceBox,
      ]) {
        pushValidBox(obstacles, obs);
      }
      collectHeaderIconAndControlObstacles(headerEl, obstacles);

      const col2LeftCandidates = [
        durBox?.left,
        routeBox?.left,
        ak5kofRect && ak5kofRect.width > 10 ? ak5kofRect.left : undefined,
      ].filter((v): v is number => typeof v === 'number' && v > baseRect.left + 140);
      const col1RightLimit =
        col2LeftCandidates.length > 0
          ? Math.min(maxRight, Math.min(...col2LeftCandidates) - 8)
          : maxRight;

      // Candidate non-overlapping slots ordered from cleanest to fallback:
      const candidates: Array<{ left: number; top: number; rightLimit: number }> = [];

      // Candidate 1: Directly right of airline name on Line 2 (strictly below time!)
      if (airlineBox) {
        candidates.push({
          left: Math.round(airlineBox.right + 10),
          top: Math.max(
            safeBelowTimeTop,
            Math.round(airlineBox.top + (airlineBox.bottom - airlineBox.top - badgeHeight) / 2),
          ),
          rightLimit: col1RightLimit,
        });
      }

      // Candidate 2: Directly right of time (including +1/+2) on Line 1 (great for long regional DBA names!)
      if (timeBox) {
        candidates.push({
          left: Math.round(timeBox.right + 10),
          top: Math.round(timeBox.top + (timeBox.bottom - timeBox.top - badgeHeight) / 2),
          rightLimit: col1RightLimit,
        });
      }

      // Candidate 3: Under "Nonstop" on Line 2 (when flight has no layover text below Nonstop)
      if (stopsBox && !hasVisibleLayover) {
        const stopsRightLimit =
          emissionsBox && emissionsBox.left > stopsBox.left + 60
            ? Math.min(maxRight, emissionsBox.left - 6)
            : maxRight;
        candidates.push({
          left: Math.round(stopsBox.left),
          top: Math.min(baseRect.bottom - badgeHeight - 4, Math.round(stopsBox.bottom + 2)),
          rightLimit: stopsRightLimit,
        });
      }

      // Candidate 4: Open whitespace between emissions text and price/baggage column
      if (emissionsBox && priceBox && priceBox.left - emissionsBox.right > badgeWidth + 16) {
        candidates.push({
          left: Math.round(emissionsBox.right + 10),
          top: Math.round(baseRect.top + (baseRect.height - badgeHeight) / 2),
          rightLimit: Math.min(maxRight, priceBox.left - 6),
        });
      }

      // Candidate 5: Open whitespace right of routeBox on Line 2 (useful on tight columns with layover)
      if (routeBox) {
        candidates.push({
          left: Math.round(routeBox.right + 8),
          top: Math.max(
            safeBelowTimeTop,
            Math.round(routeBox.top + (routeBox.bottom - routeBox.top - badgeHeight) / 2),
          ),
          rightLimit: maxRight,
        });
      }

      let found: { left: number; top: number } | null = null;
      for (const c of candidates) {
        if (c.left < baseRect.left + 8 || c.left + badgeWidth > c.rightLimit) continue;
        const box: Box = {
          left: c.left,
          top: c.top,
          right: c.left + badgeWidth,
          bottom: c.top + badgeHeight,
        };
        if (!obstacles.some((obs) => rectsOverlap(box, obs, 1))) {
          found = c;
          break;
        }
      }

      // Final obstacle-free gap scan on Line 2, Line 1, plus top/bottom card bands (for dense 850-900px cards)
      if (!found) {
        const line1Top = timeBox
          ? Math.round(timeBox.top + (timeBox.bottom - timeBox.top - badgeHeight) / 2)
          : baseRect.top + 6;
        const topBand = Math.round(baseRect.top + 4);
        const bottomBand = Math.max(topBand, Math.round(baseRect.bottom - badgeHeight - 4));
        for (const rowTop of [safeBelowTimeTop, line1Top, topBand, bottomBand]) {
          const openX = findOpenHorizontalSlot(
            baseRect.left + 8,
            maxRight,
            rowTop,
            badgeWidth,
            badgeHeight,
            obstacles,
          );
          if (openX !== null) {
            found = { left: openX, top: rowTop };
            break;
          }
        }
      }

      if (found) {
        targetLeft = found.left;
        targetTop = found.top;
      } else {
        collided = true;
        targetLeft = Math.round(baseRect.left + Math.min(220, baseRect.width * 0.25));
        targetTop = safeBelowTimeTop;
      }
    }
  }

  // Clamp strictly inside [baseRect.left + 8, maxRight - badgeWidth] so we NEVER touch the chevron button!
  const clampedRight = Math.max(baseRect.left + 8, maxRight - badgeWidth);
  targetLeft = Math.min(Math.max(targetLeft, baseRect.left + 8), clampedRight);
  targetTop = Math.min(
    Math.max(targetTop, baseRect.top + vPad),
    Math.max(baseRect.top + vPad, baseRect.bottom - badgeHeight - vPad),
  );

  return {
    x: Math.round(targetLeft - originRect.left),
    y: Math.round(targetTop - originRect.top),
    visible: true,
    collided,
  };
}

function collectLowerLegObstacles(
  legEl: HTMLElement,
  metaRow: HTMLElement,
  metaRect: DOMRect,
  amenitiesInRightCol: boolean,
): Box[] {
  const lowerObstacles: Box[] = [];

  for (const el of legEl.querySelectorAll<HTMLElement>('*')) {
    if (
      el === metaRow ||
      metaRow.contains(el) ||
      el.contains(metaRow) ||
      el.closest('[data-gf-starlink-slot="true"], [data-gf-starlink-leg-slot="true"]') ||
      (amenitiesInRightCol && el.closest('.L5Okte, ul.elO9Ce'))
    ) {
      continue;
    }
    if (!isVisuallyRendered(el)) continue;

    const r = el.getBoundingClientRect();
    if (r.width <= 4 || r.height <= 4) continue;
    // Only elements positioned at or below .MX5RWe can obstruct secondary placement below .MX5RWe
    if (r.bottom <= metaRect.bottom - 2) continue;

    if (el.matches('button, [role="button"], .select-btn, a')) {
      lowerObstacles.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      continue;
    }

    // Include visible non-button text blocks (e.g., ".often-delayed" warnings, layover notices)
    const hasDirectText = Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && (n.nodeValue ?? '').trim().length > 0,
    );
    if (hasDirectText || el.children.length === 0) {
      if ((el.textContent ?? '').trim().length > 0) {
        pushValidBox(lowerObstacles, getTightTextBox(el));
      }
    }
  }

  return lowerObstacles;
}

function computeLegBadgePosition(
  legEl: HTMLElement,
  cardRect: DOMRect,
  badgeWidth: number,
  badgeHeight: number,
  originRect: DOMRect,
): { x: number; y: number; visible: boolean; placedPrimary: boolean } {
  if (!isElementVisible(legEl)) {
    return { x: 0, y: 0, visible: false, placedPrimary: false };
  }
  const legRect = legEl.getBoundingClientRect();
  if (legRect.width < 80 || legRect.height < 20) {
    return { x: 0, y: 0, visible: false, placedPrimary: false };
  }
  // Clip against shrinking card bounds during CSS fold collapse animation
  if (legRect.top >= cardRect.bottom - badgeHeight || legRect.bottom <= cardRect.top + 4) {
    return { x: 0, y: 0, visible: false, placedPrimary: false };
  }

  const maxBottom = Math.min(legRect.bottom, cardRect.bottom) - badgeHeight - 2;
  const minTop = Math.max(legRect.top, cardRect.top) + 2;
  if (maxBottom < minTop) {
    return { x: 0, y: 0, visible: false, placedPrimary: false };
  }

  const metaRow = queryFirstVisible(legEl, '.MX5RWe');
  if (metaRow) {
    const metaRect = metaRow.getBoundingClientRect();
    if (metaRect.width > 10 && metaRect.height > 8) {
      const lastRect = getRightmostTextSpanRect(metaRow);
      const rightEdge = lastRect ? lastRect.right : metaRect.right;

      // Avoid colliding with the right-side amenities column (.L5Okte / ul.elO9Ce) inside .c257Jb
      const amenitiesEl = queryFirstVisibleAny(legEl, ['.L5Okte', 'ul.elO9Ce']);
      const amenitiesRect = amenitiesEl ? amenitiesEl.getBoundingClientRect() : null;
      const amenitiesInRightCol = Boolean(amenitiesRect && amenitiesRect.left > metaRect.left + 120);
      const maxLegRight =
        amenitiesInRightCol && amenitiesRect
          ? amenitiesRect.left - 12
          : legRect.right - 16;

      // Primary: directly right of .MX5RWe metadata spans
      const primaryTop = Math.round(metaRect.top + (metaRect.height - badgeHeight) / 2);
      if (rightEdge + 10 + badgeWidth <= maxLegRight && primaryTop >= minTop && primaryTop <= maxBottom) {
        return {
          x: Math.round(rightEdge + 10 - originRect.left),
          y: Math.round(primaryTop - originRect.top),
          visible: true,
          placedPrimary: true,
        };
      }

      // Secondary: below .MX5RWe, avoiding sibling buttons/links, non-button text warnings (e.g. .often-delayed),
      // and stacked narrow/mobile amenities when not in the right column
      const belowTop = Math.round(metaRect.bottom + 4);
      if (belowTop <= maxBottom) {
        const lowerObstacles = collectLowerLegObstacles(legEl, metaRow, metaRect, amenitiesInRightCol);
        const candidateTops = [belowTop];
        // Also try placing directly underneath any lower obstacle if the first row is fully spanned
        for (const obs of lowerObstacles) {
          const underObsTop = Math.round(obs.bottom + 4);
          if (underObsTop > belowTop && underObsTop <= maxBottom && !candidateTops.includes(underObsTop)) {
            candidateTops.push(underObsTop);
          }
        }

        for (const rowTop of candidateTops) {
          const openX = findOpenHorizontalSlot(
            metaRect.left,
            maxLegRight,
            rowTop,
            badgeWidth,
            badgeHeight,
            lowerObstacles,
            metaRect.left,
          );
          if (openX !== null) {
            return {
              x: Math.round(openX - originRect.left),
              y: Math.round(rowTop - originRect.top),
              visible: true,
              placedPrimary: false,
            };
          }
        }
      }
    }
  }

  const fallbackTop = Math.min(maxBottom, Math.max(minTop, Math.round(legRect.bottom - badgeHeight - 6)));
  return {
    x: Math.round(legRect.left + 12 - originRect.left),
    y: Math.round(fallbackTop - originRect.top),
    visible: true,
    placedPrimary: false,
  };
}

/**
 * Zero-Mutation Shadow DOM Overlay Layer attached to `document.body`.
 * Guarantees ZERO DOM insertions/mutations inside Google Flights' `c-wiz`, `li.pIav2d`,
 * `div.gQ6yfe`, or `div[role="tabpanel"]` — eliminating Wiz badge drops, card height jiggles,
 * and expand/fold icon overlap by construction.
 */
export class StarlinkOverlayManager {
  readonly host: HTMLDivElement;
  private shadow: ShadowRoot;
  private entries = new Map<HTMLElement, OverlayCardEntry>();
  private theme: 'light' | 'dark' = 'light';
  private rafId: number | null = null;
  private animEndTime = 0;

  constructor(
    private tooltip: StarlinkTooltipController,
    private doc: Document = document,
  ) {
    this.host = doc.createElement('div');
    this.host.setAttribute('data-gf-starlink-overlay', 'true');
    this.host.setAttribute('data-theme', this.theme);
    this.shadow = this.host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = OVERLAY_CSS;
    this.shadow.appendChild(style);

    doc.body.appendChild(this.host);
  }

  setTheme(theme: 'light' | 'dark'): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.host.setAttribute('data-theme', theme);
    for (const entry of this.entries.values()) {
      entry.handle.setTheme(theme);
      for (const leg of entry.legs) {
        leg.handle.setTheme(theme);
      }
    }
  }

  /**
   * Creates or updates a card's overlay badge IN PLACE (never removes/reattaches existing badge DOM!).
   */
  upsertCard(
    card: HTMLElement,
    estimate: ItineraryEstimate,
    isExpanded: boolean,
    expandedLegElements: HTMLElement[],
    dataAsOf: string,
    hiddenBySetting: boolean,
  ): void {
    let entry = this.entries.get(card);

    if (!entry) {
      const handle = createItineraryBadgeHandle(estimate, this.tooltip, this.theme, this.doc);
      const wrapper = createPositionWrapper(this.doc, card.id || undefined);
      wrapper.appendChild(handle.host);
      this.shadow.appendChild(wrapper);

      entry = {
        card,
        handle,
        wrapper,
        legs: [],
        isExpanded,
        isTight: false,
        hiddenBySetting,
        lastX: Number.NaN,
        lastY: Number.NaN,
        lastVisible: false,
      };
      this.entries.set(card, entry);
    } else {
      // Update existing badge in place — ZERO DOM teardown or reattachment!
      entry.handle.updateItinerary(estimate, this.theme);
      if (card.id) {
        entry.wrapper.setAttribute('data-for-card', card.id);
      }
      if (entry.isTight) {
        entry.isTight = false;
        entry.handle.setTight(false);
      }
      entry.isExpanded = isExpanded;
      entry.hiddenBySetting = hiddenBySetting;
    }

    // Reconcile expanded leg badges in place
    if (isExpanded && expandedLegElements.length > 0) {
      const nextLegs: OverlayLegEntry[] = [];
      const existingByEl = new Map(entry.legs.map((l) => [l.legElement, l]));

      expandedLegElements.forEach((legEl, idx) => {
        const legEst = estimate.legs[idx];
        if (!legEst) return;

        const existingLeg = existingByEl.get(legEl);
        if (existingLeg) {
          existingLeg.handle.updateLeg(legEst, dataAsOf, this.theme);
          if (existingLeg.isTight) {
            existingLeg.isTight = false;
            existingLeg.handle.setTight(false);
          }
          nextLegs.push(existingLeg);
          existingByEl.delete(legEl);
        } else {
          const legHandle = createLegBadgeHandle(
            legEst,
            dataAsOf,
            this.tooltip,
            this.theme,
            this.doc,
          );
          const legWrapper = createPositionWrapper(this.doc, card.id || undefined);
          legWrapper.setAttribute('data-gf-starlink-leg-overlay', 'true');
          legWrapper.appendChild(legHandle.host);
          this.shadow.appendChild(legWrapper);
          nextLegs.push({
            legElement: legEl,
            handle: legHandle,
            wrapper: legWrapper,
            isTight: false,
          });
        }
      });

      // Remove only legs that are no longer present
      for (const removed of existingByEl.values()) {
        removed.wrapper.remove();
      }
      entry.legs = nextLegs;
    } else if (entry.legs.length > 0) {
      for (const leg of entry.legs) {
        leg.wrapper.remove();
      }
      entry.legs = [];
    }
  }

  /**
   * Updates only visibility/setting flag without recalculating or touching badge content.
   */
  setCardHiddenBySetting(card: HTMLElement, hiddenBySetting: boolean): void {
    const entry = this.entries.get(card);
    if (entry) {
      entry.hiddenBySetting = hiddenBySetting;
    }
  }

  /**
   * Removes overlay badges for cards that are no longer in the document or active card set.
   */
  pruneCards(activeCards: Set<HTMLElement>): void {
    for (const [card, entry] of this.entries.entries()) {
      if (!activeCards.has(card) || !this.doc.contains(card)) {
        entry.wrapper.remove();
        for (const leg of entry.legs) {
          leg.wrapper.remove();
        }
        this.entries.delete(card);
      }
    }
  }

  /**
   * Resets tight fallback flags (e.g. after window resize) and repositions all badges cleanly.
   */
  resetTightAndReposition(): void {
    for (const entry of this.entries.values()) {
      if (entry.isTight) {
        entry.isTight = false;
        entry.handle.setTight(false);
      }
      for (const leg of entry.legs) {
        if (leg.isTight) {
          leg.isTight = false;
          leg.handle.setTight(false);
        }
      }
    }
    this.repositionAll();
  }

  /**
   * Repositions all tracked overlay badges in one batched read/write pass using GPU translate3d.
   * Immediately removes any detached cards and clips/hides folding per-leg badges so ghost badges
   * can NEVER linger on screen after a re-search or during a 300ms CSS expand/fold transition.
   */
  repositionAll(): void {
    if (this.entries.size === 0) return;

    const originRect = this.host.getBoundingClientRect();

    for (const [card, entry] of Array.from(this.entries.entries())) {
      if (!this.doc.contains(card)) {
        entry.wrapper.remove();
        for (const leg of entry.legs) {
          leg.wrapper.remove();
        }
        this.entries.delete(card);
        continue;
      }

      if (entry.hiddenBySetting || !isElementVisible(card)) {
        if (entry.lastVisible) {
          entry.wrapper.style.visibility = 'hidden';
          entry.wrapper.style.pointerEvents = 'none';
          entry.lastVisible = false;
        }
        for (const leg of entry.legs) {
          leg.wrapper.style.visibility = 'hidden';
          leg.wrapper.style.pointerEvents = 'none';
        }
        continue;
      }

      // Check live expanded state immediately so mid-animation fold transitions don't wait for debounced scan
      const liveExpanded = isCardExpanded(card);
      const effectiveExpanded = liveExpanded;

      let badgeRect = entry.wrapper.getBoundingClientRect();
      let badgeW = badgeRect.width > 10 ? badgeRect.width : 112;
      let badgeH = badgeRect.height > 10 ? badgeRect.height : 22;

      let pos = computeCardBadgePosition(
        card,
        effectiveExpanded,
        badgeW,
        badgeH,
        originRect,
      );

      // If full-width badge collided on a dense card (collapsed or narrow expanded header),
      // switch to tight pill mode and re-place cleanly with zero overlap.
      if (pos.visible && pos.collided && !entry.isTight) {
        entry.isTight = true;
        entry.handle.setTight(true);
        badgeRect = entry.wrapper.getBoundingClientRect();
        badgeW = badgeRect.width > 10 ? badgeRect.width : 94;
        badgeH = badgeRect.height > 10 ? badgeRect.height : 20;
        pos = computeCardBadgePosition(card, effectiveExpanded, badgeW, badgeH, originRect);
      }

      if (!pos.visible) {
        if (entry.lastVisible) {
          entry.wrapper.style.visibility = 'hidden';
          entry.wrapper.style.pointerEvents = 'none';
          entry.lastVisible = false;
        }
      } else {
        if (!entry.lastVisible) {
          entry.wrapper.style.visibility = 'visible';
          entry.wrapper.style.pointerEvents = 'auto';
          entry.lastVisible = true;
        }
        if (pos.x !== entry.lastX || pos.y !== entry.lastY) {
          entry.wrapper.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
          entry.lastX = pos.x;
          entry.lastY = pos.y;
        }
      }

      // Position expanded per-leg badges (immediately hiding if card is folding or leg clipped!)
      const cardRect = card.getBoundingClientRect();
      for (const leg of entry.legs) {
        if (
          !pos.visible ||
          !effectiveExpanded ||
          !this.doc.contains(leg.legElement) ||
          !isElementVisible(leg.legElement)
        ) {
          leg.wrapper.style.visibility = 'hidden';
          leg.wrapper.style.pointerEvents = 'none';
          continue;
        }
        let legBadgeRect = leg.wrapper.getBoundingClientRect();
        let lw = legBadgeRect.width > 10 ? legBadgeRect.width : 98;
        let lh = legBadgeRect.height > 10 ? legBadgeRect.height : 20;
        let lpos = computeLegBadgePosition(leg.legElement, cardRect, lw, lh, originRect);

        // Try tight pill mode on leg badges before dropping below .MX5RWe
        if (lpos.visible && !lpos.placedPrimary && !leg.isTight) {
          leg.isTight = true;
          leg.handle.setTight(true);
          legBadgeRect = leg.wrapper.getBoundingClientRect();
          lw = legBadgeRect.width > 10 ? legBadgeRect.width : 84;
          lh = legBadgeRect.height > 10 ? legBadgeRect.height : 18;
          lpos = computeLegBadgePosition(leg.legElement, cardRect, lw, lh, originRect);
        }

        if (!lpos.visible) {
          leg.wrapper.style.visibility = 'hidden';
          leg.wrapper.style.pointerEvents = 'none';
        } else {
          leg.wrapper.style.visibility = 'visible';
          leg.wrapper.style.pointerEvents = 'auto';
          leg.wrapper.style.transform = `translate3d(${lpos.x}px, ${lpos.y}px, 0)`;
        }
      }
    }
  }

  /**
   * Tracks CSS height transitions smoothly at 60fps for `durationMs` (e.g. Google's 300ms expand/fold)
   * without recalculating any flight status or mutating Google's DOM.
   */
  startSmoothSync(durationMs = 420): void {
    const now = performance.now();
    this.animEndTime = Math.max(this.animEndTime, now + durationMs);
    if (this.rafId !== null) return;

    const tick = () => {
      this.repositionAll();
      if (performance.now() < this.animEndTime) {
        this.rafId = window.requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  getBadgeElementForCard(card: HTMLElement): HTMLSpanElement | null {
    return this.entries.get(card)?.handle.host ?? null;
  }

  destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.entries.clear();
    this.host.remove();
  }
}
