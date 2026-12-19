import bundledDatasetRaw from '../../../shared/data/starlink-fleet.json';
import {
  DEFAULT_EXTENSION_SETTINGS,
  StarlinkDatasetSchema,
  type ExtensionSettings,
  type FlightItineraryInput,
  type FlightLegInput,
  type ItineraryEstimate,
  type StarlinkDataset,
} from '../../../shared/schema.js';
import { resolveOperatingCarrier } from '../engine/carrier-normalizer.js';
import { estimateItinerary } from '../engine/estimator.js';
import {
  extractSearchDateFromPage,
  findFlightResultCards,
  isElementVisible,
  parseTfsSearchParams,
  resolveCardItinerary,
} from './dom-extractor.js';
import { matchesFilterMode, shouldHideBadge } from './filter-controller.js';
import {
  PAYLOAD_MESSAGE_TYPE,
  REQUEST_BUFFER_MESSAGE_TYPE,
  URL_CHANGE_MESSAGE_TYPE,
} from './messages.js';
import { StarlinkFilterBar } from '../ui/filter-bar.js';
import { StarlinkOverlayManager } from '../ui/overlay.js';
import { StarlinkTooltipController } from '../ui/tooltip.js';

const SETTINGS_STORAGE_KEY = 'gf_starlink_settings_v1';

interface TrackedCardState {
  element: HTMLElement;
  estimate: ItineraryEstimate;
  isExpanded: boolean;
  signature: string;
  hiddenByFilter: boolean;
}

function parseOpaqueLuminance(bg: string): number | null {
  const nums = bg.match(/[\d.]+/g)?.map(Number);
  if (!nums || nums.length < 3 || nums.some((n) => Number.isNaN(n))) {
    return null;
  }
  if (nums.length >= 4 && nums[3]! === 0) {
    return null;
  }
  return (0.299 * nums[0]! + 0.587 * nums[1]! + 0.114 * nums[2]!) / 255;
}

function detectTheme(): 'light' | 'dark' {
  for (const target of [document.body, document.documentElement]) {
    if (!target) continue;
    const bg = window.getComputedStyle(target).backgroundColor;
    const luminance = parseOpaqueLuminance(bg);
    if (luminance !== null) {
      if (luminance < 0.45) return 'dark';
      if (luminance > 0.55) return 'light';
    }
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function isBookingPage(): boolean {
  return window.location.pathname.includes('/travel/flights/booking');
}

function isSelectedSummaryCard(card: HTMLElement): boolean {
  if (
    card.getAttribute('data-selected-flight') === 'true' ||
    Boolean(card.closest('[data-selected-flight="true"]'))
  ) {
    return true;
  }
  const buttons = card.querySelectorAll<HTMLElement>('button, [role="button"], a');
  for (const btn of buttons) {
    const text = (btn.textContent ?? '').trim();
    const aria = (btn.getAttribute('aria-label') ?? '').trim();
    if (/^change\s+flight$/i.test(text) || /\bchange\s+flight\b/i.test(aria)) {
      return true;
    }
  }
  return false;
}

function getOpenGoogleFlightsDialogState(): { anyOpen: boolean; modalOpen: boolean } {
  const dialogs = document.querySelectorAll<HTMLElement>(
    '[role="dialog"], [aria-modal="true"]',
  );
  const bodyRect = document.body.getBoundingClientRect();
  const isZeroLayoutEnv = bodyRect.width === 0 && bodyRect.height === 0;
  let anyOpen = false;
  let modalOpen = false;

  for (const dialog of dialogs) {
    if (!isElementVisible(dialog)) continue;
    const rect = dialog.getBoundingClientRect();
    const isLarge = rect.width > 120 && rect.height > 120;
    // Strictly gate 0x0 dialog detection on genuine zero-layout test environments (JSDOM)
    // so an empty 0x0 [aria-modal="true"] wrapper in real Chromium can never freeze scans.
    const isJsdomZeroLayout =
      isZeroLayoutEnv &&
      rect.width === 0 &&
      rect.height === 0 &&
      (dialog.getAttribute('aria-modal') === 'true' || dialog.classList.contains('open'));

    if (isLarge || isJsdomZeroLayout) {
      anyOpen = true;
      if (dialog.getAttribute('aria-modal') === 'true') {
        modalOpen = true;
      }
    }
  }
  return { anyOpen, modalOpen };
}

const MAX_PAYLOAD_STORE_SIZE = 400;
const MAX_DISCOVERED_LEGS_CACHE_SIZE = 200;

function setWithFifoCap<V>(map: Map<string, V>, key: string, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

/**
 * Computes a stable flight-identity cache key so Wiz recycling a `<li class="pIav2d">`
 * between Departing and Returning flights never applies stale cached aircraft legs,
 * while 1-stop city-MID searches and DBA regional folds cleanly retain discovered aircraft.
 */
function buildFlightCacheKey(
  itinerary: FlightItineraryInput,
  dataset: StarlinkDataset,
  searchDate?: string,
): string {
  const firstLeg = itinerary.legs[0];
  const lastLeg = itinerary.legs[itinerary.legs.length - 1];
  const canonicalCarrier = firstLeg
    ? (() => {
        const resolved = resolveOperatingCarrier(firstLeg, dataset);
        return resolved.iata ?? resolved.displayName.toLowerCase();
      })()
    : '';

  return [
    firstLeg?.departureDate ?? searchDate ?? '',
    itinerary.origin ?? firstLeg?.origin ?? '',
    itinerary.destination ?? lastLeg?.destination ?? '',
    itinerary.departureTime ?? firstLeg?.departureTime ?? '',
    itinerary.arrivalTime ?? lastLeg?.arrivalTime ?? '',
    String(itinerary.stops),
    canonicalCarrier,
  ].join('|');
}

async function loadDataset(): Promise<StarlinkDataset> {
  const fallback = StarlinkDatasetSchema.parse(bundledDatasetRaw);
  try {
    const response = (await chrome.runtime.sendMessage({
      type: 'GET_STARLINK_DATASET',
    })) as { ok?: boolean; dataset?: unknown } | undefined;
    if (response?.ok && response.dataset) {
      const parsed = StarlinkDatasetSchema.safeParse(response.dataset);
      if (parsed.success) return parsed.data;
    }
  } catch {
    // Running outside extension runtime or service worker waking up -> use bundled snapshot
  }
  return fallback;
}

async function loadSettings(): Promise<ExtensionSettings> {
  try {
    const stored = await chrome.storage.sync.get(SETTINGS_STORAGE_KEY);
    const saved = stored[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
    if (saved) {
      return {
        filterMode: 'all',
        hideZeroPercentBadges:
          saved.hideZeroPercentBadges ?? DEFAULT_EXTENSION_SETTINGS.hideZeroPercentBadges,
      };
    }
  } catch {
    // Fallback to defaults
  }
  return { ...DEFAULT_EXTENSION_SETTINGS };
}

async function saveSettings(settings: ExtensionSettings): Promise<void> {
  try {
    await chrome.storage.sync.set({
      [SETTINGS_STORAGE_KEY]: {
        hideZeroPercentBadges: settings.hideZeroPercentBadges,
      },
    });
  } catch {
    // Ignore storage quota / context errors
  }
}

export async function bootstrapGoogleFlightsStarlink(): Promise<{
  scanNow: () => void;
  destroy: () => void;
}> {
  const dataset = await loadDataset();
  let settings = await loadSettings();
  let theme = detectTheme();
  let wasDialogOpen = false;
  let lastSearchContext = '';

  const payloadStore = new Map<string, FlightItineraryInput>();
  const trackedCards = new Map<HTMLElement, TrackedCardState>();
  // Keyed by date+flight identity so recycled <li> elements or new-date searches never leak stale data
  const discoveredLegsByFlightKey = new Map<string, FlightLegInput[]>();

  // Hide Starlink-filtered cards via an attribute stylesheet rule so we NEVER touch or clobber
  // Google Flights' own inline `card.style.display` or trigger style MutationObserver self-loops.
  const filterStyleEl = document.createElement('style');
  filterStyleEl.setAttribute('data-gf-starlink-filter-style', 'true');
  filterStyleEl.textContent = 'li[data-gf-starlink-hidden="true"] { display: none !important; }';
  (document.head ?? document.documentElement).appendChild(filterStyleEl);

  const tooltip = new StarlinkTooltipController(document);
  tooltip.setTheme(theme);

  const overlay = new StarlinkOverlayManager(tooltip, document);
  overlay.setTheme(theme);

  const filterBar = new StarlinkFilterBar(settings, (next) => {
    settings = next;
    void saveSettings(settings);
    applyFiltersAndVisibility();
    overlay.repositionAll();
  });
  filterBar.setTheme(theme);
  filterBar.host.style.display = 'none';
  document.body.appendChild(filterBar.host);

  let bodyObserver: MutationObserver | null = null;
  let tabpanelObserver: MutationObserver | null = null;
  let dialogObserver: MutationObserver | null = null;
  let layoutResizeObserver: ResizeObserver | null = null;
  const observedTabpanels = new WeakSet<Element>();
  const observedDialogs = new WeakSet<Element>();
  const observedLayoutTargets = new WeakSet<Element>();

  function clearExtensionHidden(card: HTMLElement): void {
    if (card.dataset.gfStarlinkHidden === 'true') {
      delete card.dataset.gfStarlinkHidden;
    }
  }

  function syncAuxiliaryObservers(): void {
    if (tabpanelObserver) {
      for (const panel of document.querySelectorAll('[role="tabpanel"]')) {
        if (!observedTabpanels.has(panel)) {
          observedTabpanels.add(panel);
          tabpanelObserver.observe(panel, {
            attributes: true,
            attributeFilter: ['style', 'hidden', 'aria-hidden'],
          });
        }
      }
    }
    if (dialogObserver) {
      for (const dialog of document.querySelectorAll('[role="dialog"], [aria-modal="true"]')) {
        if (!observedDialogs.has(dialog)) {
          observedDialogs.add(dialog);
          dialogObserver.observe(dialog, {
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
          });
        }
        const parent = dialog.parentElement;
        if (
          parent &&
          parent !== document.body &&
          parent !== document.documentElement &&
          !observedDialogs.has(parent)
        ) {
          observedDialogs.add(parent);
          dialogObserver.observe(parent, {
            attributes: true,
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
          });
        }
      }
    }
    if (layoutResizeObserver) {
      const targets: Element[] = [
        document.body,
        ...Array.from(document.querySelectorAll('[role="main"], ul.Rk10dc, ul[role="list"]')),
      ];
      for (const target of targets) {
        if (target && !observedLayoutTargets.has(target)) {
          observedLayoutTargets.add(target);
          layoutResizeObserver.observe(target);
        }
      }
    }
  }

  function isCardNativelyHidden(card: HTMLElement, hiddenByUs: boolean): boolean {
    const parentVisible = card.parentElement ? isElementVisible(card.parentElement) : true;
    if (
      !parentVisible ||
      card.hidden ||
      card.getAttribute('aria-hidden') === 'true' ||
      card.style.display === 'none' ||
      card.style.visibility === 'hidden'
    ) {
      return true;
    }
    if (hiddenByUs) {
      // Temporarily lift our data attribute synchronously (not observed by bodyObserver) to check
      // whether Google Flights natively hid the card via CSS class while Starlink-filtered.
      delete card.dataset.gfStarlinkHidden;
      const nativeCssHidden = !isElementVisible(card);
      if (!nativeCssHidden) {
        card.dataset.gfStarlinkHidden = 'true';
      }
      return nativeCssHidden;
    }
    return !isElementVisible(card);
  }

  function applyFiltersAndVisibility(): void {
    const onBooking = isBookingPage();
    let visibleMatchingCount = 0;
    let totalVisibleCards = 0;

    for (const [card, tracked] of trackedCards.entries()) {
      if (!document.contains(card)) {
        clearExtensionHidden(card);
        trackedCards.delete(card);
        continue;
      }

      // Detect natively hidden cards BEFORE applying or clearing Starlink display hiding!
      // Never count natively hidden cards and never touch Google's own inline `display: none`.
      const hiddenByUs = card.dataset.gfStarlinkHidden === 'true';
      if (isCardNativelyHidden(card, hiddenByUs)) {
        clearExtensionHidden(card);
        tracked.hiddenByFilter = false;
        overlay.setCardHiddenBySetting(card, true);
        continue;
      }

      // Keep selected outbound summary cards visible & badged, but exclude them from selectable filter counts
      // so Returning flights with 0 matches still display "Showing 0 of N" and the Reset button.
      if (isSelectedSummaryCard(card)) {
        clearExtensionHidden(card);
        tracked.hiddenByFilter = false;
        const hideBadge = shouldHideBadge(tracked.estimate, settings.hideZeroPercentBadges);
        overlay.setCardHiddenBySetting(card, hideBadge);
        continue;
      }

      // Never hide a card on Booking Options or while actively expanded!
      const rawMatches = matchesFilterMode(tracked.estimate, settings.filterMode);
      const shouldKeepVisible = onBooking || tracked.isExpanded || rawMatches;

      if (!shouldKeepVisible) {
        if (!tracked.hiddenByFilter || card.dataset.gfStarlinkHidden !== 'true') {
          card.dataset.gfStarlinkHidden = 'true';
          tracked.hiddenByFilter = true;
        }
      } else if (tracked.hiddenByFilter || card.dataset.gfStarlinkHidden === 'true') {
        clearExtensionHidden(card);
        tracked.hiddenByFilter = false;
      }

      totalVisibleCards += 1;
      if (shouldKeepVisible) visibleMatchingCount += 1;

      const hideBadge =
        !shouldKeepVisible ||
        shouldHideBadge(tracked.estimate, settings.hideZeroPercentBadges);
      overlay.setCardHiddenBySetting(card, hideBadge);
    }

    const { anyOpen: dialogOpen } = getOpenGoogleFlightsDialogState();
    const shouldShowBar = totalVisibleCards > 0 && !dialogOpen && !onBooking;
    filterBar.host.style.display = shouldShowBar ? 'block' : 'none';
    filterBar.updateCounts(visibleMatchingCount, totalVisibleCards);
  }

  function scanAndRender(force = false): void {
    syncAuxiliaryObservers();

    const { anyOpen: dialogOpen, modalOpen } = getOpenGoogleFlightsDialogState();
    if (dialogOpen) {
      wasDialogOpen = true;
      filterBar.host.style.display = 'none';
      tooltip.scheduleHide();
      if (modalOpen && !force) {
        // Still prune detached ghost badges immediately while modal dialog is open
        overlay.repositionAll();
        return;
      }
    } else if (wasDialogOpen) {
      wasDialogOpen = false;
      overlay.startSmoothSync(450);
    }

    const nextTheme = detectTheme();
    if (nextTheme !== theme) {
      theme = nextTheme;
      tooltip.setTheme(theme);
      overlay.setTheme(theme);
      filterBar.setTheme(theme);
    }

    const searchDate = extractSearchDateFromPage(document, window.location.href);
    const tfsParams = parseTfsSearchParams(window.location.href);
    const searchContext = `${window.location.pathname}|${window.location.search}|${searchDate ?? ''}`;
    if (lastSearchContext && lastSearchContext !== searchContext) {
      // Search route or date changed: prune ONLY payloads whose date matches NONE of the active tfs/page dates
      // (so round-trip Returning flight dates are never wiped when transitioning Departing -> Returning!)
      const validDates = new Set<string>(tfsParams.dates);
      if (searchDate) validDates.add(searchDate);
      if (validDates.size > 0) {
        for (const [id, it] of payloadStore.entries()) {
          const itDate = it.legs[0]?.departureDate;
          if (itDate && !validDates.has(itDate)) {
            payloadStore.delete(id);
          }
        }
      }
      overlay.startSmoothSync(450);
    }
    lastSearchContext = searchContext;

    const cards = findFlightResultCards(document);
    const activeCardSet = new Set(cards);

    // Prune any stale cards (e.g. after date change, airport change, native filter, or Departing -> Returning)
    for (const [oldCard, oldState] of Array.from(trackedCards.entries())) {
      if (!activeCardSet.has(oldCard)) {
        if (oldState.hiddenByFilter || oldCard.dataset.gfStarlinkHidden === 'true') {
          clearExtensionHidden(oldCard);
        }
        trackedCards.delete(oldCard);
      }
    }
    overlay.pruneCards(activeCardSet);

    for (const card of cards) {
      try {
        // Resolve without cache first to compute the flight's date+identity key cleanly
        const baseMatch = resolveCardItinerary(
          card,
          payloadStore,
          searchDate,
          window.location.href,
        );
        const flightKey = buildFlightCacheKey(baseMatch.itinerary, dataset, searchDate);

        // If expanded with concrete legs, store them under this flight's date+identity key
        if (
          baseMatch.isExpanded &&
          baseMatch.expandedLegElements.length > 0 &&
          baseMatch.itinerary.legs.length > 0
        ) {
          setWithFifoCap(
            discoveredLegsByFlightKey,
            flightKey,
            baseMatch.itinerary.legs,
            MAX_DISCOVERED_LEGS_CACHE_SIZE,
          );
        }

        const cachedLegs =
          !baseMatch.isExpanded && baseMatch.itinerary.source === 'dom'
            ? discoveredLegsByFlightKey.get(flightKey)
            : undefined;

        const match = cachedLegs
          ? resolveCardItinerary(
              card,
              payloadStore,
              searchDate,
              window.location.href,
              cachedLegs,
            )
          : baseMatch;

        const signature = `${match.itinerary.id}|${searchDate ?? ''}|${match.itinerary.source}|${match.isExpanded ? 'exp' : 'col'}|${match.expandedLegElements.length}|${theme}`;

        const prev = trackedCards.get(card);
        // Fast path: card's itinerary & expand state haven't changed -> skip recalculation completely!
        if (prev && prev.signature === signature) {
          continue;
        }

        const estimate = estimateItinerary(match.itinerary, dataset);
        const hideBadge = shouldHideBadge(estimate, settings.hideZeroPercentBadges);

        // Updates existing badge IN PLACE inside our external Shadow DOM overlay (zero drop/reattach!)
        overlay.upsertCard(
          card,
          estimate,
          match.isExpanded,
          match.expandedLegElements,
          dataset.dataAsOf,
          hideBadge,
        );

        trackedCards.set(card, {
          element: card,
          estimate,
          isExpanded: match.isExpanded,
          signature,
          hiddenByFilter: prev?.hiddenByFilter ?? card.dataset.gfStarlinkHidden === 'true',
        });
      } catch {
        // Never allow one malformed/transitional card to affect remaining cards
      }
    }

    applyFiltersAndVisibility();
    overlay.repositionAll();
  }

  let scanTimer: number | null = null;
  let followUpTimer: number | null = null;
  let lateDialogTimer: number | null = null;
  function scheduleScan(delayMs = 150): void {
    if (typeof window === 'undefined') return;
    if (scanTimer !== null) {
      window.clearTimeout(scanTimer);
    }
    scanTimer = window.setTimeout(() => {
      scanTimer = null;
      scanAndRender(false);
    }, delayMs);
  }

  function scheduleFollowUpScan(delayMs = 460): void {
    if (typeof window === 'undefined') return;
    if (followUpTimer !== null) {
      window.clearTimeout(followUpTimer);
    }
    followUpTimer = window.setTimeout(() => {
      followUpTimer = null;
      scanAndRender(false);
    }, delayMs);
  }

  function scheduleLateDialogRecheck(delayMs = 850): void {
    if (typeof window === 'undefined') return;
    if (lateDialogTimer !== null) {
      window.clearTimeout(lateDialogTimer);
    }
    lateDialogTimer = window.setTimeout(() => {
      lateDialogTimer = null;
      if (wasDialogOpen || getOpenGoogleFlightsDialogState().anyOpen) {
        scanAndRender(false);
      }
    }, delayMs);
  }

  const onMessage = (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as
      | { type?: string; itineraries?: FlightItineraryInput[]; href?: string }
      | undefined;

    if (data?.type === URL_CHANGE_MESSAGE_TYPE) {
      overlay.startSmoothSync(450);
      scheduleScan(80);
      return;
    }

    if (data?.type !== PAYLOAD_MESSAGE_TYPE || !Array.isArray(data.itineraries)) return;

    let added = false;
    for (const itinerary of data.itineraries) {
      if (itinerary && typeof itinerary.id === 'string') {
        setWithFifoCap(payloadStore, itinerary.id, itinerary, MAX_PAYLOAD_STORE_SIZE);
        added = true;
      }
    }
    if (added) {
      scheduleScan(80);
    }
  };
  window.addEventListener('message', onMessage);

  // Smoothly track expand/fold, filter, sort, date stepper, <input> dialog open, and dialog-close clicks
  const onDocumentClick = (ev: MouseEvent) => {
    const target = ev.target instanceof Element ? ev.target : null;
    if (!target) return;

    if (!target.closest('[data-gf-starlink-overlay], [data-gf-starlink-tooltip]')) {
      tooltip.hideNow();
    }

    // If a dialog is open (including backdrop scrim clicks outside >=2-level modal wrappers) or clicking
    // inside a dialog (e.g., calendar Done button), schedule immediate, post-animation (>220ms),
    // and bounded late (~850ms) re-checks for slow/ancestor-toggled dialog closures
    if (wasDialogOpen || target.closest('[role="dialog"], [aria-modal="true"]')) {
      scheduleScan(180);
      scheduleFollowUpScan(460);
      scheduleLateDialogRecheck(850);
      return;
    }

    // Clicking an <input> (e.g., Departure/Return/Where from) may open a class-toggled calendar/autocomplete dialog
    if (target.closest('input')) {
      scheduleScan(50);
      scheduleFollowUpScan(300);
      return;
    }

    if (target.closest('li.pIav2d, button, [role="tab"], [role="button"], [role="option"], [role="menuitem"]')) {
      overlay.startSmoothSync(450);
      scheduleScan(120);
    }
  };
  const onScroll = () => tooltip.scheduleHide();
  const onResize = () => overlay.resetTightAndReposition();
  const onTransitionOrAnimEnd = () => overlay.repositionAll();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      tooltip.hideNow();
      scheduleScan(180);
      scheduleFollowUpScan(460);
      scheduleLateDialogRecheck(850);
    } else if (e.key === 'Enter') {
      overlay.startSmoothSync(450);
      scheduleScan(180);
    }
  };
  const onInputChange = () => {
    overlay.startSmoothSync(450);
    scheduleScan(160);
  };
  const onFocusOut = () => scheduleScan(160);
  const onPopState = () => {
    overlay.startSmoothSync(450);
    scheduleScan(120);
  };

  // Hook history.pushState / replaceState in current realm as well (complements MAIN-world URL_CHANGE_MESSAGE_TYPE)
  const originalPushState =
    typeof window.history?.pushState === 'function' ? window.history.pushState : null;
  const originalReplaceState =
    typeof window.history?.replaceState === 'function' ? window.history.replaceState : null;

  if (originalPushState) {
    window.history.pushState = function patchedIsolatedPushState(
      ...args: Parameters<History['pushState']>
    ): void {
      const prevHref = window.location.href;
      const result = originalPushState.apply(this, args);
      if (window.location.href !== prevHref) {
        overlay.startSmoothSync(450);
        scheduleScan(80);
      }
      return result;
    };
  }
  if (originalReplaceState) {
    window.history.replaceState = function patchedIsolatedReplaceState(
      ...args: Parameters<History['replaceState']>
    ): void {
      const prevHref = window.location.href;
      const result = originalReplaceState.apply(this, args);
      if (window.location.href !== prevHref) {
        overlay.startSmoothSync(450);
        scheduleScan(80);
      }
      return result;
    };
  }

  document.addEventListener('click', onDocumentClick, { passive: true, capture: true });
  document.addEventListener('change', onInputChange, { passive: true, capture: true });
  document.addEventListener('transitionend', onTransitionOrAnimEnd, { passive: true, capture: true });
  document.addEventListener('animationend', onTransitionOrAnimEnd, { passive: true, capture: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('keydown', onKeyDown, { passive: true });
  window.addEventListener('popstate', onPopState, { passive: true });
  document.addEventListener('focusout', onFocusOut, { passive: true });

  window.postMessage({ type: REQUEST_BUFFER_MESSAGE_TYPE }, window.location.origin);

  // Observe structural childList + card visibility/recycling attributes + characterData.
  // Because our badges live in an external Shadow DOM overlay and Starlink filtering uses
  // `data-gf-starlink-hidden` via `<style>` (never inline `style`), zero self-loops can occur!
  bodyObserver = new MutationObserver((mutations) => {
    if (typeof Element === 'undefined') return;
    const hasRelevantExternal = mutations.some((m) => {
      const el = m.target instanceof Element ? m.target : m.target.parentElement;
      if (
        !el ||
        el.closest(
          '[data-gf-starlink-overlay], [data-gf-starlink-filterbar], [data-gf-starlink-tooltip], [data-gf-starlink-filter-style]',
        )
      ) {
        return false;
      }
      if (m.type === 'characterData') {
        return Boolean(el.closest('li.pIav2d, ul.Rk10dc, ul[role="list"]'));
      }
      if (m.type === 'attributes') {
        if (m.attributeName === 'aria-label') {
          return Boolean(el.closest('li.pIav2d, ul.Rk10dc, .JMc5Xc'));
        }
        if (m.attributeName === 'style') {
          return Boolean(
            el === document.body ||
              el.matches('li.pIav2d, ul.Rk10dc, ul[role="list"], .m9ravf, [role="tabpanel"]'),
          );
        }
        if (m.attributeName === 'class') {
          return el === document.body || el.matches('li.pIav2d');
        }
        if (m.attributeName === 'aria-hidden') {
          return Boolean(
            el.matches('li.pIav2d, ul.Rk10dc, ul[role="list"], [role="tabpanel"]') ||
              el.closest('li.pIav2d'),
          );
        }
      }
      return true;
    });
    if (!hasRelevantExternal) return;
    // Immediately purge any detached ghost cards and align shifted cards before debounced full scan
    overlay.repositionAll();
    scheduleScan(140);
  });
  bodyObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-expanded', 'hidden', 'aria-hidden', 'aria-label', 'style', 'class'],
  });

  tabpanelObserver = new MutationObserver(() => {
    overlay.repositionAll();
    scheduleScan(80);
  });

  dialogObserver = new MutationObserver(() => {
    const { anyOpen } = getOpenGoogleFlightsDialogState();
    if (anyOpen) {
      wasDialogOpen = true;
      filterBar.host.style.display = 'none';
      tooltip.scheduleHide();
    }
    scheduleScan(60);
    scheduleFollowUpScan(420);
  });

  if (typeof ResizeObserver !== 'undefined') {
    layoutResizeObserver = new ResizeObserver(() => {
      overlay.repositionAll();
    });
  }

  scanAndRender(true);

  return {
    scanNow: () => scanAndRender(true),
    destroy: () => {
      if (scanTimer !== null) window.clearTimeout(scanTimer);
      if (followUpTimer !== null) window.clearTimeout(followUpTimer);
      if (lateDialogTimer !== null) window.clearTimeout(lateDialogTimer);
      bodyObserver?.disconnect();
      tabpanelObserver?.disconnect();
      dialogObserver?.disconnect();
      layoutResizeObserver?.disconnect();
      if (originalPushState) {
        window.history.pushState = originalPushState;
      }
      if (originalReplaceState) {
        window.history.replaceState = originalReplaceState;
      }
      for (const card of trackedCards.keys()) {
        clearExtensionHidden(card);
      }
      filterStyleEl.remove();
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onDocumentClick, { capture: true });
      document.removeEventListener('change', onInputChange, { capture: true });
      document.removeEventListener('transitionend', onTransitionOrAnimEnd, { capture: true });
      document.removeEventListener('animationend', onTransitionOrAnimEnd, { capture: true });
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('focusout', onFocusOut);
      overlay.destroy();
      tooltip.destroy();
      filterBar.host.remove();
    },
  };
}

if (
  typeof document !== 'undefined' &&
  document.body &&
  !(window as unknown as Record<string, unknown>).__GF_STARLINK_TEST_MODE__
) {
  void bootstrapGoogleFlightsStarlink();
}
