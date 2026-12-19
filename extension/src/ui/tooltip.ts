import type { ItineraryEstimate, LegEstimate, WifiPricing } from '../../../shared/schema.js';
import { TOOLTIP_SHADOW_CSS } from './styles.js';

function formatWifiPricing(pricing?: WifiPricing, loyaltyProgram?: string): { text: string; isPaid: boolean } | null {
  switch (pricing) {
    case 'free_no_login':
      return { text: 'Wi-Fi: Free in all cabins (no login required)', isPaid: false };
    case 'free_loyalty_login':
      return {
        text: loyaltyProgram
          ? `Wi-Fi: Free with ${loyaltyProgram} login (free to join)`
          : 'Wi-Fi: Free with loyalty account login',
        isPaid: false,
      };
    case 'paid':
      return {
        text: loyaltyProgram
          ? `Wi-Fi: Paid for most economy (${loyaltyProgram})`
          : 'Wi-Fi: Paid onboard',
        isPaid: true,
      };
    case 'varies':
      return { text: 'Wi-Fi: Pricing TBD / varies by cabin', isPaid: true };
    default:
      return null;
  }
}

function isSafeHttpUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://');
}

function buildLegElement(doc: Document, legEst: LegEstimate): HTMLDivElement {
  const route =
    legEst.leg.origin && legEst.leg.destination
      ? `${legEst.leg.origin} → ${legEst.leg.destination}`
      : '';
  const flightTag = legEst.leg.flightNumber ? ` · ${legEst.leg.flightNumber}` : '';
  const pctText =
    legEst.probability !== null ? `${Math.round(legEst.probability * 100)}%` : 'Unknown';

  const legDiv = doc.createElement('div');
  legDiv.className = 'gfs-leg';

  // Top row: carrier + optional codeshare chip + percentage
  const topDiv = doc.createElement('div');
  topDiv.className = 'gfs-leg-top';

  const carrierWrap = doc.createElement('div');
  carrierWrap.className = 'gfs-leg-carrier';

  const carrierSpan = doc.createElement('span');
  carrierSpan.textContent = `${legEst.resolvedCarrierName}${flightTag}`;
  carrierWrap.appendChild(carrierSpan);

  if (legEst.isCodeshare) {
    const chip = doc.createElement('span');
    chip.className = 'gfs-chip';
    chip.textContent = `Operated by ${legEst.resolvedCarrierName}`;
    carrierWrap.appendChild(chip);
  }

  const pctSpan = doc.createElement('span');
  pctSpan.textContent = pctText;

  topDiv.append(carrierWrap, pctSpan);
  legDiv.appendChild(topDiv);

  // Meta rows
  const metaDiv = doc.createElement('div');
  metaDiv.className = 'gfs-leg-meta';

  if (route) {
    const routeRow = doc.createElement('div');
    const durSuffix = legEst.leg.durationMinutes
      ? ` · ${Math.floor(legEst.leg.durationMinutes / 60)}h ${legEst.leg.durationMinutes % 60}m`
      : '';
    routeRow.textContent = `${route}${durSuffix}`;
    metaDiv.appendChild(routeRow);
  }

  const fleetRow = doc.createElement('div');
  if (legEst.equippedCount !== undefined && legEst.totalCount !== undefined) {
    const prefix = doc.createTextNode(`${legEst.matchedAircraftLabel ?? 'Fleet'}: `);
    const strong = doc.createElement('strong');
    strong.textContent = `${legEst.equippedCount} / ${legEst.totalCount}`;
    const suffix = doc.createTextNode(` equipped (${pctText})`);
    fleetRow.append(prefix, strong, suffix);
  } else {
    fleetRow.textContent = legEst.basisLabel;
  }
  metaDiv.appendChild(fleetRow);

  const basisDetail =
    legEst.equippedCount !== undefined
      ? `Estimate basis: ${legEst.basisLabel}`
      : legEst.matchedAircraftLabel
        ? `Aircraft: ${legEst.matchedAircraftLabel}`
        : '';
  if (basisDetail) {
    const basisRow = doc.createElement('div');
    basisRow.textContent = basisDetail;
    metaDiv.appendChild(basisRow);
  }

  if (legEst.notes) {
    const notesRow = doc.createElement('div');
    notesRow.textContent = legEst.notes;
    metaDiv.appendChild(notesRow);
  }

  legDiv.appendChild(metaDiv);

  const pricing =
    legEst.tier !== 'none' && legEst.tier !== 'unknown'
      ? formatWifiPricing(legEst.wifiPricing, legEst.loyaltyProgram)
      : null;
  if (pricing) {
    const pricingDiv = doc.createElement('div');
    pricingDiv.className = pricing.isPaid
      ? 'gfs-leg-pricing gfs-leg-pricing--paid'
      : 'gfs-leg-pricing';
    pricingDiv.textContent = pricing.text;
    legDiv.appendChild(pricingDiv);
  }

  if (legEst.liveCheckUrl && legEst.liveCheckLabel && isSafeHttpUrl(legEst.liveCheckUrl)) {
    const link = doc.createElement('a');
    link.className = 'gfs-live-link';
    link.setAttribute('href', legEst.liveCheckUrl);
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
    link.textContent = `${legEst.liveCheckLabel} ↗`;
    legDiv.appendChild(link);
  }

  return legDiv;
}

function buildTooltipHeader(doc: Document, title: string, pctLabel: string): HTMLDivElement {
  const header = doc.createElement('div');
  header.className = 'gfs-tt-header';

  const titleEl = doc.createElement('div');
  titleEl.className = 'gfs-tt-title';
  titleEl.textContent = title;

  const pctEl = doc.createElement('div');
  pctEl.className = 'gfs-tt-pct';
  pctEl.textContent = pctLabel;

  header.append(titleEl, pctEl);
  return header;
}

function buildTooltipFooter(doc: Document, dataAsOf: string): HTMLDivElement {
  const footer = doc.createElement('div');
  footer.className = 'gfs-tt-footer';

  const updated = doc.createElement('span');
  updated.textContent = `Data updated ${dataAsOf}`;

  const note = doc.createElement('span');
  note.textContent = 'Subject to aircraft swaps';

  footer.append(updated, note);
  return footer;
}

export class StarlinkTooltipController {
  private doc: Document;
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private panel: HTMLDivElement;
  private hideTimer: number | null = null;
  private isHoveringPanel = false;

  constructor(doc: Document = document) {
    this.doc = doc;
    this.host = doc.createElement('div');
    this.host.setAttribute('data-gf-starlink-tooltip', 'true');
    this.shadow = this.host.attachShadow({ mode: 'open' });

    const style = doc.createElement('style');
    style.textContent = TOOLTIP_SHADOW_CSS;

    this.panel = doc.createElement('div');
    this.panel.className = 'gfs-tooltip';
    this.panel.setAttribute('role', 'tooltip');

    this.panel.addEventListener('mouseenter', () => {
      this.isHoveringPanel = true;
      this.clearHideTimer();
    });
    this.panel.addEventListener('mouseleave', () => {
      this.isHoveringPanel = false;
      this.scheduleHide();
    });

    this.shadow.append(style, this.panel);
    doc.body.appendChild(this.host);
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.host.setAttribute('data-theme', theme);
  }

  showForItinerary(anchor: HTMLElement, estimate: ItineraryEstimate): void {
    this.clearHideTimer();

    const pctLabel =
      estimate.weightedProbability !== null
        ? `${Math.round(estimate.weightedProbability * 100)}%${estimate.isMixedLegs ? ' of flight' : ''}`
        : 'Unknown';

    const legList = this.doc.createElement('div');
    legList.className = 'gfs-leg-list';
    for (const leg of estimate.legs) {
      legList.appendChild(buildLegElement(this.doc, leg));
    }

    this.panel.replaceChildren(
      buildTooltipHeader(this.doc, 'Starlink Wi-Fi Estimate', pctLabel),
      legList,
      buildTooltipFooter(this.doc, estimate.dataAsOf),
    );

    this.positionNear(anchor);
    this.panel.classList.add('is-visible');
  }

  showForLeg(anchor: HTMLElement, legEstimate: LegEstimate, dataAsOf: string): void {
    this.clearHideTimer();

    const pctLabel =
      legEstimate.probability !== null ? `${Math.round(legEstimate.probability * 100)}%` : 'Unknown';

    const legList = this.doc.createElement('div');
    legList.className = 'gfs-leg-list';
    legList.appendChild(buildLegElement(this.doc, legEstimate));

    this.panel.replaceChildren(
      buildTooltipHeader(this.doc, 'Segment Starlink Details', pctLabel),
      legList,
      buildTooltipFooter(this.doc, dataAsOf),
    );

    this.positionNear(anchor);
    this.panel.classList.add('is-visible');
  }

  hideNow(): void {
    this.clearHideTimer();
    this.isHoveringPanel = false;
    this.panel.classList.remove('is-visible');
  }

  scheduleHide(): void {
    this.clearHideTimer();
    this.hideTimer = window.setTimeout(() => {
      if (!this.isHoveringPanel) {
        this.panel.classList.remove('is-visible');
      }
    }, 180);
  }

  destroy(): void {
    this.clearHideTimer();
    this.host.remove();
  }

  private clearHideTimer(): void {
    if (this.hideTimer !== null) {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private positionNear(anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    const panelWidth = 340;
    const panelHeight = Math.min(this.panel.scrollHeight || 220, 420);
    const gap = 8;

    let left = rect.left;
    if (left + panelWidth > window.innerWidth - 16) {
      left = Math.max(16, window.innerWidth - panelWidth - 16);
    }
    if (left < 16) left = 16;

    let top = rect.bottom + gap;
    if (top + panelHeight > window.innerHeight - 12 && rect.top - panelHeight - gap > 12) {
      top = rect.top - panelHeight - gap;
    }
    top = Math.max(12, Math.min(top, Math.max(12, window.innerHeight - panelHeight - 12)));

    this.panel.style.left = `${Math.round(left)}px`;
    this.panel.style.top = `${Math.round(top)}px`;
  }
}
