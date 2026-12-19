import type { EstimateTier, ItineraryEstimate, LegEstimate } from '../../../shared/schema.js';
import { BADGE_SHADOW_CSS } from './styles.js';
import type { StarlinkTooltipController } from './tooltip.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(
  doc: Document,
  tag: string,
  attrs: Record<string, string>,
): SVGElement {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

function buildBadgeIcon(doc: Document, isNone: boolean): SVGElement {
  const svg = createSvgElement(doc, 'svg', {
    class: 'gfs-icon',
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2.2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  if (isNone) {
    svg.append(
      createSvgElement(doc, 'line', { x1: '2', y1: '2', x2: '22', y2: '22' }),
      createSvgElement(doc, 'path', { d: 'M8.5 16.7a5 5 0 0 1 7 0' }),
      createSvgElement(doc, 'path', { d: 'M5 12.6a10 10 0 0 1 5.17-2.39' }),
      createSvgElement(doc, 'path', { d: 'M19 12.6a10 10 0 0 0-3.25-1.92' }),
      createSvgElement(doc, 'circle', { cx: '12', cy: '20', r: '1' }),
    );
  } else {
    svg.append(
      createSvgElement(doc, 'path', { d: 'M4.9 19.1C1 15.2 1 8.8 4.9 4.9' }),
      createSvgElement(doc, 'path', { d: 'M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5' }),
      createSvgElement(doc, 'circle', { cx: '12', cy: '12', r: '2' }),
      createSvgElement(doc, 'path', { d: 'M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5' }),
      createSvgElement(doc, 'path', { d: 'M19.1 4.9C23 8.8 23 15.2 19.1 19.1' }),
    );
  }
  return svg;
}

export interface InteractiveBadgeHandle {
  host: HTMLSpanElement;
  updateItinerary: (estimate: ItineraryEstimate, theme: 'light' | 'dark') => void;
  updateLeg: (legEst: LegEstimate, dataAsOf: string, theme: 'light' | 'dark') => void;
  setTheme: (theme: 'light' | 'dark') => void;
  setTight: (tight: boolean) => void;
}

function renderPillContent(
  pill: HTMLSpanElement,
  tier: EstimateTier,
  text: string,
  subtext: string | undefined,
  compact: boolean,
  tight = false,
): void {
  const nextClass = `gfs-badge gfs-tier-${tier}${compact ? ' gfs-badge--compact' : ''}${tight ? ' gfs-badge--tight' : ''}`;
  if (pill.className !== nextClass) {
    pill.className = nextClass;
  }
  const aria = `${text}${subtext ? ` ${subtext}` : ''} — hover for details`;
  if (pill.getAttribute('aria-label') !== aria) {
    pill.setAttribute('aria-label', aria);
  }

  const isNone = tier === 'none';
  const contentKey = `${isNone ? 'none' : 'sat'}|${text}|${subtext ?? ''}`;
  if (pill.dataset.gfsKey === contentKey) {
    return;
  }
  pill.dataset.gfsKey = contentKey;

  const doc = pill.ownerDocument;
  const nodes: Node[] = [buildBadgeIcon(doc, isNone)];

  const labelSpan = doc.createElement('span');
  labelSpan.textContent = text;
  nodes.push(labelSpan);

  if (subtext) {
    const subSpan = doc.createElement('span');
    subSpan.className = 'gfs-sub';
    subSpan.textContent = subtext;
    nodes.push(subSpan);
  }

  pill.replaceChildren(...nodes);
}

export function formatLegBadgeText(legEst: LegEstimate): string {
  if (legEst.tier === 'confirmed') return 'Starlink 100%';
  if (legEst.tier === 'coming_soon') {
    return legEst.launchWindow ? `Starlink ${legEst.launchWindow}` : 'Starlink Soon';
  }
  if (legEst.tier === 'none') return 'No Starlink';
  if (legEst.probability !== null) return `Starlink ~${Math.round(legEst.probability * 100)}%`;
  return 'Starlink ?';
}

function createInteractiveBadgeShell(
  theme: 'light' | 'dark',
  doc: Document = document,
): { host: HTMLSpanElement; pill: HTMLSpanElement } {
  const host = doc.createElement('span');
  host.setAttribute('data-gf-starlink-badge', 'true');
  host.setAttribute('data-theme', theme);
  const shadow = host.attachShadow({ mode: 'open' });

  const style = doc.createElement('style');
  style.textContent = BADGE_SHADOW_CSS;

  const pill = doc.createElement('span');
  pill.tabIndex = 0;
  pill.setAttribute('role', 'button');

  shadow.append(style, pill);
  return { host, pill };
}

/**
 * Creates an itinerary badge handle that can be updated IN PLACE without ever
 * tearing down or re-mounting the DOM element.
 */
export function createItineraryBadgeHandle(
  initialEstimate: ItineraryEstimate,
  tooltip: StarlinkTooltipController,
  initialTheme: 'light' | 'dark',
  doc: Document = document,
): InteractiveBadgeHandle {
  const { host, pill } = createInteractiveBadgeShell(initialTheme, doc);
  let currentEstimate = initialEstimate;
  let currentTight = false;

  renderPillContent(
    pill,
    currentEstimate.tier,
    currentEstimate.badgeText,
    currentEstimate.badgeSubtext,
    false,
    currentTight,
  );

  host.addEventListener('mouseenter', () => tooltip.showForItinerary(host, currentEstimate));
  host.addEventListener('focusin', () => tooltip.showForItinerary(host, currentEstimate));
  host.addEventListener('mouseleave', () => tooltip.scheduleHide());
  host.addEventListener('focusout', () => tooltip.scheduleHide());
  host.addEventListener('click', (ev) => {
    ev.stopPropagation();
    tooltip.showForItinerary(host, currentEstimate);
  });

  return {
    host,
    updateItinerary: (nextEstimate, theme) => {
      currentEstimate = nextEstimate;
      host.setAttribute('data-theme', theme);
      renderPillContent(
        pill,
        nextEstimate.tier,
        nextEstimate.badgeText,
        nextEstimate.badgeSubtext,
        false,
        currentTight,
      );
    },
    updateLeg: () => {
      // No-op on itinerary handle
    },
    setTheme: (theme) => {
      host.setAttribute('data-theme', theme);
    },
    setTight: (tight) => {
      if (currentTight === tight) return;
      currentTight = tight;
      pill.classList.toggle('gfs-badge--tight', tight);
    },
  };
}

/**
 * Creates an expanded-leg badge handle that can be updated IN PLACE.
 */
export function createLegBadgeHandle(
  initialLeg: LegEstimate,
  initialDataAsOf: string,
  tooltip: StarlinkTooltipController,
  initialTheme: 'light' | 'dark',
  doc: Document = document,
): InteractiveBadgeHandle {
  const { host, pill } = createInteractiveBadgeShell(initialTheme, doc);
  let currentLeg = initialLeg;
  let currentDataAsOf = initialDataAsOf;
  let currentTight = false;

  renderPillContent(pill, currentLeg.tier, formatLegBadgeText(currentLeg), undefined, true, currentTight);

  host.addEventListener('mouseenter', () =>
    tooltip.showForLeg(host, currentLeg, currentDataAsOf),
  );
  host.addEventListener('focusin', () =>
    tooltip.showForLeg(host, currentLeg, currentDataAsOf),
  );
  host.addEventListener('mouseleave', () => tooltip.scheduleHide());
  host.addEventListener('focusout', () => tooltip.scheduleHide());
  host.addEventListener('click', (ev) => {
    ev.stopPropagation();
    tooltip.showForLeg(host, currentLeg, currentDataAsOf);
  });

  return {
    host,
    updateItinerary: () => {
      // No-op on leg handle
    },
    updateLeg: (nextLeg, dataAsOf, theme) => {
      currentLeg = nextLeg;
      currentDataAsOf = dataAsOf;
      host.setAttribute('data-theme', theme);
      renderPillContent(pill, nextLeg.tier, formatLegBadgeText(nextLeg), undefined, true, currentTight);
    },
    setTheme: (theme) => {
      host.setAttribute('data-theme', theme);
    },
    setTight: (tight) => {
      if (currentTight === tight) return;
      currentTight = tight;
      pill.classList.toggle('gfs-badge--tight', tight);
    },
  };
}

// Backwards-compatible factory wrappers for existing unit tests
export function createItineraryBadge(
  estimate: ItineraryEstimate,
  tooltip: StarlinkTooltipController,
  theme: 'light' | 'dark',
): HTMLSpanElement {
  return createItineraryBadgeHandle(estimate, tooltip, theme).host;
}

export function createLegBadge(
  legEst: LegEstimate,
  dataAsOf: string,
  tooltip: StarlinkTooltipController,
  theme: 'light' | 'dark',
): HTMLSpanElement {
  return createLegBadgeHandle(legEst, dataAsOf, tooltip, theme).host;
}
