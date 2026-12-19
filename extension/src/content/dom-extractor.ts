import bundledDatasetRaw from '../../../shared/data/starlink-fleet.json';
import {
  StarlinkDatasetSchema,
  type FlightItineraryInput,
  type FlightLegInput,
  type StarlinkDataset,
} from '../../../shared/schema.js';
import { normalizeAircraft } from '../engine/aircraft-normalizer.js';
import { resolveOperatingCarrier } from '../engine/carrier-normalizer.js';

const BUNDLED_CARRIER_DATASET: StarlinkDataset = StarlinkDatasetSchema.parse(bundledDatasetRaw);

export interface DomCardMatch {
  element: HTMLElement;
  itinerary: FlightItineraryInput;
  /** True when the flight card is currently expanded on screen. */
  isExpanded: boolean;
  /** Visible expanded leg detail containers inside this card when expanded. */
  expandedLegElements: HTMLElement[];
}

// Note: avoid trailing \b after AM/PM because adjacent DOM nodes may abut without spaces
const TIME_12H_RE = /(\d{1,2}):(\d{2})\s*(AM|PM)/gi;
const TIME_24H_RE = /\b([01]?\d|2[0-3]):([0-5]\d)\b/g;
const AIRPORT_CODE_RE = /\b([A-Z]{3})\b/g;
const FLIGHT_NUM_RE = /\b([A-Z0-9]{2})[\s\u00a0]+(\d{1,4})\b/;

const KNOWN_AIRLINE_WORD_RE =
  /\b(Airlines|Airways|Air\s|United|Delta|Alaska|Hawaiian|Southwest|Qatar|Emirates|Lufthansa|Air France|British|Iberia|Aer Lingus|Virgin|WestJet|SAS|Copa|airBaltic|ZIPAIR|JSX|Korean|Asiana|American|Frontier|JetBlue|KLM|SWISS|Austrian|Brussels|Singapore|easyJet|Spirit|Ryanair|ANA|JAL|Etihad|LATAM|Turkish|Cathay|Qantas|Finnair|Gulf Air|Aeromexico|Aeroméxico|TAP|LOT|Volaris|Wizz|flydubai|JetSMART|Cebu Pacific|Vietjet|EL AL|Royal Air Maroc|Air Tahiti|Air Canada|Air New Zealand|Sun Country|Breeze|Avelo|Porter|Icelandair|Vueling|Norwegian|Jetstar|SkyWest|Republic|Endeavor|Envoy|GoJet|CommuteAir|Piedmont)\b/i;

function to24Hour(hourStr: string, minStr: string, meridiem?: string): string {
  let h = Number(hourStr);
  const m = Number(minStr);
  if (meridiem) {
    const upper = meridiem.toUpperCase();
    if (upper === 'PM' && h < 12) h += 12;
    if (upper === 'AM' && h === 12) h = 0;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Checks whether an element is visibly rendered (not inside a display:none / hidden container).
 * Gracefully returns true in JSDOM where layout geometry (offsetWidth/getBoundingClientRect) is 0.
 */
export function isElementVisible(el: Element): boolean {
  let cur: Element | null = el;
  while (cur && cur !== el.ownerDocument.documentElement) {
    if (cur instanceof HTMLElement) {
      if (cur.hidden || cur.getAttribute('aria-hidden') === 'true') {
        return false;
      }
      if (cur.style.display === 'none' || cur.style.visibility === 'hidden') {
        return false;
      }
      const win = cur.ownerDocument.defaultView;
      if (win) {
        const style = win.getComputedStyle(cur);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
      }
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Joins text nodes inside an element with spaces so adjacent Google Flights spans
 * never smash together and break regex boundaries.
 */
export function getReadableText(el: Element): string {
  const parts: string[] = [];
  const doc = el.ownerDocument;
  const walker = doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
  let node = walker.nextNode();
  while (node) {
    const parentEl = node.parentElement;
    if (
      parentEl &&
      !parentEl.closest('[data-gf-starlink-slot="true"], [data-gf-starlink-leg-slot="true"]') &&
      parentEl.tagName !== 'STYLE' &&
      parentEl.tagName !== 'SCRIPT'
    ) {
      const txt = (node.nodeValue ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
      if (txt) parts.push(txt);
    }
    node = walker.nextNode();
  }
  return parts.join(' ');
}

export function extractTimesFromText(text: string): string[] {
  const normalized = text.replace(/[\u202f\u00a0]/g, ' ');
  const times: string[] = [];

  for (const m of normalized.matchAll(TIME_12H_RE)) {
    times.push(to24Hour(m[1]!, m[2]!, m[3]!));
  }
  if (times.length >= 2) return times;

  for (const m of normalized.matchAll(TIME_24H_RE)) {
    times.push(to24Hour(m[1]!, m[2]!));
  }
  return times;
}

export interface TfsLegHint {
  date?: string;
  origin?: string;
  destination?: string;
}

export interface TfsSearchParams {
  departureDate?: string;
  origin?: string;
  destination?: string;
  dates: string[];
  legs: TfsLegHint[];
}

export function parseDurationMinutes(text: string): number | undefined {
  const normalized = text.replace(/[\u202f\u00a0]/g, ' ');
  const match = normalized.match(
    /(\d+)\s*(?:hr(?:s)?|h|Std\.?|時間)(?:\s*(\d+)\s*(?:min(?:s)?|m|分))?/i,
  );
  if (match) {
    return Number(match[1]) * 60 + Number(match[2] ?? 0);
  }
  const minOnly = normalized.match(/\b(\d+)\s*(?:min(?:s)?|分)\b/i);
  if (minOnly) {
    return Number(minOnly[1]);
  }
  return undefined;
}

export function parseStopsFromText(text: string): number {
  const normalized = text.replace(/[\u202f\u00a0]/g, ' ');
  if (/(?:nonstop|direct|direkt|sans\s+escale|sin\s+escalas|直行便)/i.test(normalized)) return 0;
  const match = normalized.match(/(\d+)\s*(?:stops?|Stopps?|escales?|escalas?|経由)/i);
  if (match) return Number(match[1]);
  return 0;
}

const ISO_DATE_RE = /^20[2-3]\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const IATA_3_RE = /^[A-Z]{3}$/;

function readProtoVarint(
  bytes: Uint8Array,
  offset: number,
): { value: number; nextOffset: number } | null {
  let result = 0;
  let multiplier = 1;
  let pos = offset;
  // Proto3 signed negative varints can be up to 10 bytes
  for (let i = 0; i < 10; i++) {
    if (pos >= bytes.length) return null;
    const b = bytes[pos++]!;
    if (i < 7) {
      result += (b & 0x7f) * multiplier;
      multiplier *= 128;
    }
    if ((b & 0x80) === 0) {
      return { value: result, nextOffset: pos };
    }
  }
  return null;
}

function decodeAsciiSlice(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]!);
  }
  return out;
}

function parseProtoLocationMessage(bytes: Uint8Array): { locType?: number; code?: string } {
  let pos = 0;
  let locType: number | undefined;
  let code: string | undefined;
  while (pos < bytes.length) {
    const tag = readProtoVarint(bytes, pos);
    if (!tag) break;
    pos = tag.nextOffset;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 7;

    if (wireType === 0) {
      const val = readProtoVarint(bytes, pos);
      if (!val) break;
      pos = val.nextOffset;
      if (fieldNumber === 1) locType = val.value;
    } else if (wireType === 2) {
      const len = readProtoVarint(bytes, pos);
      if (!len || len.nextOffset + len.value > bytes.length) break;
      const start = len.nextOffset;
      const end = start + len.value;
      pos = end;
      if (fieldNumber === 2) {
        code = decodeAsciiSlice(bytes, start, end);
      }
    } else if (wireType === 1) {
      if (pos + 8 > bytes.length) break;
      pos += 8;
    } else if (wireType === 5) {
      if (pos + 4 > bytes.length) break;
      pos += 4;
    } else {
      break;
    }
  }
  return { locType, code };
}

function parseProtoLegMessage(bytes: Uint8Array): TfsLegHint | null {
  let pos = 0;
  let date: string | undefined;
  const originAirports: string[] = [];
  let originHasNonAirport = false;
  const destAirports: string[] = [];
  let destHasNonAirport = false;

  while (pos < bytes.length) {
    const tag = readProtoVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.nextOffset;
    const fieldNumber = tag.value >>> 3;
    const wireType = tag.value & 7;

    if (wireType === 0) {
      const val = readProtoVarint(bytes, pos);
      if (!val) return null;
      pos = val.nextOffset;
    } else if (wireType === 2) {
      const len = readProtoVarint(bytes, pos);
      if (!len || len.nextOffset + len.value > bytes.length) return null;
      const start = len.nextOffset;
      const end = start + len.value;
      pos = end;

      if (fieldNumber === 2 && len.value === 10) {
        const str = decodeAsciiSlice(bytes, start, end);
        if (ISO_DATE_RE.test(str)) {
          date = str;
        }
      } else if (fieldNumber === 13) {
        const loc = parseProtoLocationMessage(bytes.subarray(start, end));
        if (loc.locType === 1 && loc.code && IATA_3_RE.test(loc.code)) {
          originAirports.push(loc.code);
        } else if (loc.code || loc.locType !== undefined) {
          originHasNonAirport = true;
        }
      } else if (fieldNumber === 14) {
        const loc = parseProtoLocationMessage(bytes.subarray(start, end));
        if (loc.locType === 1 && loc.code && IATA_3_RE.test(loc.code)) {
          destAirports.push(loc.code);
        } else if (loc.code || loc.locType !== undefined) {
          destHasNonAirport = true;
        }
      }
    } else if (wireType === 1) {
      if (pos + 8 > bytes.length) return null;
      pos += 8;
    } else if (wireType === 5) {
      if (pos + 4 > bytes.length) return null;
      pos += 4;
    } else {
      return null;
    }
  }

  const origin = !originHasNonAirport && originAirports.length === 1 ? originAirports[0] : undefined;
  const destination = !destHasNonAirport && destAirports.length === 1 ? destAirports[0] : undefined;

  if (!date && !origin && !destination) return null;
  return { date, origin, destination };
}

/**
 * Decodes Google Flights' `tfs` base64url protobuf query parameter to extract all leg dates
 * and aligned origin/destination airport codes (leaving city Freebase MIDs as `undefined`
 * rather than misassigning destination to origin).
 */
export function parseTfsSearchParams(href: string): TfsSearchParams {
  const empty: TfsSearchParams = { dates: [], legs: [] };
  try {
    const url = new URL(href);
    const tfs = url.searchParams.get('tfs');
    if (!tfs) return empty;
    const b64 = tfs.replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const decoded = atob(padded);

    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) {
      bytes[i] = decoded.charCodeAt(i);
    }

    const legs: TfsLegHint[] = [];
    let pos = 0;
    let protoOk = true;
    while (pos < bytes.length) {
      const tag = readProtoVarint(bytes, pos);
      if (!tag) {
        protoOk = false;
        break;
      }
      pos = tag.nextOffset;
      const fieldNumber = tag.value >>> 3;
      const wireType = tag.value & 7;

      if (wireType === 0) {
        const val = readProtoVarint(bytes, pos);
        if (!val) {
          protoOk = false;
          break;
        }
        pos = val.nextOffset;
      } else if (wireType === 2) {
        const len = readProtoVarint(bytes, pos);
        if (!len || len.nextOffset + len.value > bytes.length) {
          protoOk = false;
          break;
        }
        const start = len.nextOffset;
        const end = start + len.value;
        pos = end;
        if (fieldNumber === 3) {
          const leg = parseProtoLegMessage(bytes.subarray(start, end));
          if (leg) legs.push(leg);
        }
      } else if (wireType === 1) {
        if (pos + 8 > bytes.length) {
          protoOk = false;
          break;
        }
        pos += 8;
      } else if (wireType === 5) {
        if (pos + 4 > bytes.length) {
          protoOk = false;
          break;
        }
        pos += 4;
      } else {
        protoOk = false;
        break;
      }
    }

    // Fallback for malformed/truncated synthetic tfs strings
    if (!protoOk || legs.length === 0) {
      const fallbackDates = Array.from(
        decoded.matchAll(/(20[2-3]\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))/g),
      ).map((m) => m[1]!);

      if (legs.length === 0) {
        // Respect field-13 (0x6a = 'j', origin) vs field-14 (0x72 = 'r', destination) markers
        const originMatch = decoded.match(/\x6a\x07\x08\x01\x12\x03([A-Z]{3})/);
        const destMatch = decoded.match(/\x72\x07\x08\x01\x12\x03([A-Z]{3})/);
        const origin = originMatch?.[1];
        const destination = destMatch?.[1];
        if (fallbackDates.length > 0 || origin || destination) {
          legs.push({
            date: fallbackDates[0],
            origin,
            destination,
          });
          for (let i = 1; i < fallbackDates.length; i++) {
            legs.push({ date: fallbackDates[i] });
          }
        }
      }
    }

    const dates = Array.from(
      new Set(legs.map((l) => l.date).filter((d): d is string => Boolean(d))),
    );
    const firstLeg = legs[0];

    return {
      departureDate: firstLeg?.date ?? dates[0],
      origin: firstLeg?.origin,
      destination: firstLeg?.destination,
      dates,
      legs,
    };
  } catch {
    return empty;
  }
}

// ASCII-folded month names across EN + DE/FR/ES/IT/NL manifest locales
const MONTH_NAME_MAP: Record<string, number> = {
  // English
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  // German / Dutch
  januar: 1,
  januari: 1,
  februar: 2,
  februari: 2,
  marz: 3,
  maerz: 3,
  mrt: 3,
  maart: 3,
  mai: 5,
  mei: 5,
  juni: 6,
  juli: 7,
  augustus: 8,
  okt: 10,
  oktober: 10,
  dez: 12,
  dezember: 12,
  // French
  janv: 1,
  janvier: 1,
  fev: 2,
  fevr: 2,
  fevrier: 2,
  mars: 3,
  avr: 4,
  avril: 4,
  juin: 6,
  juil: 7,
  juillet: 7,
  aout: 8,
  septembre: 9,
  octobre: 10,
  novembre: 11,
  decembre: 12,
  // Spanish
  ene: 1,
  enero: 1,
  febrero: 2,
  marzo: 3,
  abr: 4,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  ago: 8,
  agosto: 8,
  septiembre: 9,
  octubre: 10,
  noviembre: 11,
  dic: 12,
  diciembre: 12,
  // Italian
  gen: 1,
  gennaio: 1,
  febbraio: 2,
  aprile: 4,
  mag: 5,
  maggio: 5,
  giu: 6,
  giugno: 6,
  lug: 7,
  luglio: 7,
  set: 9,
  settembre: 9,
  ott: 10,
  ottobre: 10,
  dicembre: 12,
};

const MONTH_TOKEN_PATTERN = Object.keys(MONTH_NAME_MAP)
  .sort((a, b) => b.length - a.length)
  .join('|');
const MDY_RE = new RegExp(
  `\\b(${MONTH_TOKEN_PATTERN})\\.?\\s+(\\d{1,2})\\.?(?:st|nd|rd|th)?(?:(?:,?\\s+)(\\d{4}))?\\b`,
  'i',
);
const DMY_RE = new RegExp(
  `\\b(\\d{1,2})\\.?(?:st|nd|rd|th)?\\s+(?:de\\s+)?(${MONTH_TOKEN_PATTERN})\\.?(?:(?:,?\\s+|\\s+de\\s+)(\\d{4}))?\\b`,
  'i',
);

function formatYmd(year: number, month: number, day: number): string | undefined {
  if (year < 2024 || year > 2035 || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return undefined;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function resolveYearlessMonthDay(
  month: number,
  day: number,
  referenceNow: Date,
): string | undefined {
  const refYear = referenceNow.getFullYear();
  const refUtcDayMs = Date.UTC(refYear, referenceNow.getMonth(), referenceNow.getDate());

  // If month/day is not valid in refYear (e.g. "Tue, Feb 29" in non-leap 2027), check refYear + 1
  if (!formatYmd(refYear, month, day)) {
    return formatYmd(refYear + 1, month, day);
  }

  let year = refYear;
  const candidateUtcDayMs = Date.UTC(year, month - 1, day);
  const diffDays = (candidateUtcDayMs - refUtcDayMs) / 86_400_000;
  // Allow 1-day timezone slack; dates >= 2 days in the past roll forward to next year
  if (diffDays < -1) {
    year += 1;
  }
  return formatYmd(year, month, day);
}

/**
 * Parses Google Flights date input text into YYYY-MM-DD without UTC timezone drift,
 * supporting full-year ("Mon, Dec 14, 2026"), live yearless ("Sun, Dec 20"),
 * localized DE/FR/ES/IT/NL ("So., 20. Dez.", "dim. 20 déc."), and JP ("2026年12月20日", "12月20日") formats.
 */
export function parseDateInputValue(
  rawVal: string,
  referenceNow: Date = new Date(),
): string | undefined {
  const val = rawVal.replace(/[\u202f\u00a0]/g, ' ').trim();
  if (!val) return undefined;

  if (ISO_DATE_RE.test(val)) return val;

  // Match Japanese / CJK dates: "2026年12月20日" or yearless "12月20日(日)"
  const jpMatch = val.match(/(?:(20[2-3]\d)\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (jpMatch) {
    const jpYear = jpMatch[1] ? Number(jpMatch[1]) : undefined;
    const jpMonth = Number(jpMatch[2]);
    const jpDay = Number(jpMatch[3]);
    return jpYear !== undefined
      ? formatYmd(jpYear, jpMonth, jpDay)
      : resolveYearlessMonthDay(jpMonth, jpDay, referenceNow);
  }

  const folded = val.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // Check DMY before MDY so French/Italian Tuesday prefixes ("mar. 20 déc.", "mar 20 dic")
  // match the actual month instead of colliding with English "Mar 20" (March 20).
  const dmy = folded.match(DMY_RE);
  const mdy = !dmy ? folded.match(MDY_RE) : null;

  const monthToken = dmy ? dmy[2] : mdy ? mdy[1] : undefined;
  const dayToken = dmy ? dmy[1] : mdy ? mdy[2] : undefined;
  const yearToken = dmy ? dmy[3] : mdy ? mdy[3] : undefined;

  if (monthToken && dayToken) {
    const month = MONTH_NAME_MAP[monthToken.toLowerCase()];
    const day = Number(dayToken);
    if (month && Number.isInteger(day)) {
      if (yearToken) {
        return formatYmd(Number(yearToken), month, day);
      }
      return resolveYearlessMonthDay(month, day, referenceNow);
    }
  }

  // Fallback for explicit 4-digit year strings recognized by Date
  if (/\b20[2-3]\d\b/.test(folded)) {
    const parsed = new Date(folded);
    if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2024) {
      return formatYmd(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
    }
  }

  return undefined;
}

export function isReturningFlightsPage(doc: Document = document): boolean {
  const headings = doc.querySelectorAll<HTMLElement>('h1, h2, h3, [role="heading"]');
  for (const h of headings) {
    const txt = (h.textContent ?? '').trim();
    if (/\b(?:top\s+|other\s+|choose\s+)?returning\s+flights?\b/i.test(txt)) {
      return true;
    }
  }
  return false;
}

export function extractSearchDateFromPage(
  doc: Document = document,
  href: string = typeof window !== 'undefined' ? window.location.href : '',
  referenceNow: Date = new Date(),
): string | undefined {
  const tfs = parseTfsSearchParams(href);
  const returning = isReturningFlightsPage(doc);

  if (returning && tfs.legs.length >= 2 && tfs.legs[1]?.date) {
    return tfs.legs[1].date;
  }
  if (tfs.departureDate) return tfs.departureDate;

  const prioritySelectors = returning
    ? ['input[aria-label*="Return"]', 'input[aria-label*="Departure"]', 'input[type="text"]']
    : ['input[aria-label*="Departure"]', 'input[type="text"]'];

  for (const selector of prioritySelectors) {
    const inputs = doc.querySelectorAll<HTMLInputElement>(selector);
    for (const input of inputs) {
      const val = input.value?.trim();
      if (!val) continue;
      const parsed = parseDateInputValue(val, referenceNow);
      if (parsed) return parsed;
    }
  }
  return undefined;
}

/**
 * Returns the richest flight summary aria-label on a card, strictly prioritizing
 * Google Flights' summary link (`div.JMc5Xc[role="link"]`) over generic buttons.
 */
function getCardAriaSummary(card: Element): string {
  const prioritySelectors = [
    'div.JMc5Xc[role="link"][aria-label]',
    '[role="link"][aria-label*="flight with"]',
    '[role="link"][aria-label*="Leaves "]',
    '[aria-label*="Flight details"]',
    '[aria-label*="Leaves "]',
  ];

  for (const selector of prioritySelectors) {
    const el = card.querySelector<HTMLElement>(selector);
    const label = el?.getAttribute('aria-label');
    if (label && label.trim().length > 10) {
      return label.replace(/[\u202f\u00a0]/g, ' ');
    }
  }
  return '';
}

/**
 * Returns true if a Google Flights card is currently expanded on screen.
 * Note: Live Google Flights includes an empty `<div class="m9ravf"></div>` inside EVERY
 * collapsed `<li class="pIav2d">`, so we prioritize semantic `button[aria-expanded]`
 * (outside `.m9ravf`) and `.gQ6yfe.W6QfXd` / `.m7VU8c`, falling back to visible non-empty `.c257Jb`.
 */
export function isCardExpanded(card: HTMLElement): boolean {
  // 1. Primary semantic ARIA state on the card's expand/fold toggle button
  const toggleBtn =
    card.querySelector<HTMLElement>('.vJccne button[aria-expanded]') ??
    Array.from(card.querySelectorAll<HTMLElement>('button[aria-expanded]')).find(
      (btn) => !btn.closest('.m9ravf'),
    );
  if (toggleBtn) {
    return toggleBtn.getAttribute('aria-expanded') === 'true';
  }

  // 2. Explicit Google Flights expanded vs collapsed wrapper classes
  if (card.querySelector('.gQ6yfe.W6QfXd')) return true;
  if (card.querySelector('.gQ6yfe.m7VU8c')) return false;

  // 3. Fallback: require an actual visible, non-empty leg details block (.c257Jb)
  const legBlock = card.querySelector<HTMLElement>('.c257Jb');
  if (legBlock && isElementVisible(legBlock)) {
    const rect = legBlock.getBoundingClientRect();
    return rect.height > 20 || (rect.height === 0 && (legBlock.textContent?.trim().length ?? 0) > 20);
  }
  return false;
}

function isFlightCardElement(el: HTMLElement): boolean {
  if (el.tagName !== 'LI') return false;

  // Never match nested amenity list items (e.g. <li class="WtSsrd"> inside expanded card)
  const parentLi = el.parentElement?.closest('li');
  if (parentLi && parentLi !== el) return false;

  // Never match "View more flights" button row (<li class="ZVk93d">)
  if (el.classList.contains('ZVk93d') || el.classList.contains('WtSsrd')) return false;

  // Direct fast-path: Google Flights' canonical flight card row
  if (el.classList.contains('pIav2d')) {
    return true;
  }

  // Fallback for future class renames: summary aria-label or spaced flight structure
  const ariaSummary = getCardAriaSummary(el);
  if (ariaSummary && /flight\s+with|Leaves\s+.+\s+at\s+\d{1,2}:\d{2}/i.test(ariaSummary)) {
    return true;
  }

  const readable = getReadableText(el);
  if (readable.length < 20 || readable.length > 4000) return false;

  const times = extractTimesFromText(readable);
  if (times.length < 2) return false;

  return /nonstop|\d+\s*stops?|\d+\s*hr|\d+\s*min/i.test(readable);
}

/**
 * Finds all rendered Google Flights result card elements (collapsed and expanded).
 */
export function findFlightResultCards(doc: Document = document): HTMLElement[] {
  const candidates = Array.from(
    doc.querySelectorAll<HTMLElement>('li.pIav2d, ul.Rk10dc > li, ul[role="list"] > li'),
  );
  const seen = new Set<HTMLElement>();
  const cards: HTMLElement[] = [];

  for (const el of candidates) {
    if (seen.has(el)) continue;
    seen.add(el);

    if (el.closest('[data-gf-starlink-filterbar], [data-gf-starlink-tooltip]')) continue;
    if (!isFlightCardElement(el)) continue;

    const nestedCards = Array.from(el.querySelectorAll<HTMLElement>('li.pIav2d')).filter(
      (n) => n !== el,
    );
    if (nestedCards.length > 0) continue;

    cards.push(el);
  }

  return cards;
}

/**
 * Extracts exact 3-letter origin & destination IATA codes from a flight card,
 * reading leaf <span>s inside `.PTuQse` so embedded hidden airport-name tooltips
 * (e.g. "LGALaGuardia Airport–MIAMiami International Airport") never break extraction.
 */
export function extractRouteFromCard(
  card: HTMLElement,
  readable: string,
): { origin?: string; destination?: string } {
  const pushDedup = (arr: string[], code: string) => {
    if (arr[arr.length - 1] !== code) {
      arr.push(code);
    }
  };

  const routeEl = card.querySelector<HTMLElement>('.PTuQse');
  if (routeEl) {
    // 1. Live Google Flights puts each 3-letter IATA code in its own leaf <span> inside .PTuQse.
    // Prefer visible leaves first (falling back to all leaves only when .PTuQse itself is hidden on expanded cards),
    // deduplicate consecutive identical codes (hidden tooltip duplicates), and take first -> last for connecting routes.
    const visibleLeafCodes: string[] = [];
    const allLeafCodes: string[] = [];
    const leafCandidates = routeEl.querySelectorAll<HTMLElement>('span, div');
    for (const node of leafCandidates) {
      if (node.children.length > 0) continue;
      const txt = (node.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
      if (IATA_3_RE.test(txt)) {
        pushDedup(allLeafCodes, txt);
        if (isElementVisible(node)) {
          pushDedup(visibleLeafCodes, txt);
        }
      }
    }

    const pickValidPair = (codes: string[]): { origin: string; destination: string } | null => {
      if (codes.length < 2) return null;
      const first = codes[0]!;
      const last = codes[codes.length - 1]!;
      return first !== last ? { origin: first, destination: last } : null;
    };

    const visiblePair = pickValidPair(visibleLeafCodes);
    if (visiblePair) return visiblePair;

    const allPair = pickValidPair(allLeafCodes);
    if (allPair) return allPair;

    // 2. Direct dash-separated route text inside .PTuQse (e.g. "SFO–ORD")
    const routeText = (routeEl.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ');
    const directPair = routeText.match(/\b([A-Z]{3})\s*[–—-]\s*([A-Z]{3})\b/);
    if (directPair && directPair[1] !== directPair[2]) {
      return { origin: directPair[1], destination: directPair[2] };
    }
  }

  // 3. Mobile layout (< 841px) route codes (.G2WY5c origin, .c8rWCd destination)
  const mobileOrigin = card.querySelector<HTMLElement>('.G2WY5c')?.textContent?.trim();
  const mobileDest = card.querySelector<HTMLElement>('.c8rWCd')?.textContent?.trim();
  if (
    mobileOrigin &&
    mobileDest &&
    mobileOrigin !== mobileDest &&
    IATA_3_RE.test(mobileOrigin) &&
    IATA_3_RE.test(mobileDest)
  ) {
    return { origin: mobileOrigin, destination: mobileDest };
  }

  // 4. Fallback: dash-separated IATA pair in readable card text
  const readablePair = readable.match(/\b([A-Z]{3})\s*[–—-]\s*([A-Z]{3})\b/);
  if (readablePair && readablePair[1] !== readablePair[2]) {
    return { origin: readablePair[1], destination: readablePair[2] };
  }

  return {};
}

function extractCarrierHintFromDom(el: HTMLElement): string | undefined {
  // 1. Primary: Google Flights summary link aria-label ("Nonstop flight with American. Leaves ...")
  const ariaSummary = getCardAriaSummary(el);
  if (ariaSummary) {
    const match = ariaSummary.match(/flight\s+with\s+([^.]+?)(?:\.|Leaves|Departs|$)/i);
    if (match?.[1]) {
      // Take primary carrier name before any comma/and if multi-airline summary
      const firstCarrier = match[1].split(/,|\band\b/i)[0]?.trim();
      if (firstCarrier) return firstCarrier;
    }
  }

  // 2. Fallback: collapsed desktop airline container (.Ir0Voe .sSHqwe) or expanded leg metadata (.MX5RWe)
  const irAirline = el.querySelector<HTMLElement>('.Ir0Voe .sSHqwe.tPgKwe.ogfYpf, .Ir0Voe .sSHqwe');
  if (irAirline) {
    const txt = (irAirline.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
    if (txt.length >= 2 && txt.length <= 65 && KNOWN_AIRLINE_WORD_RE.test(txt)) {
      return txt;
    }
  }

  const mxSpan = el.querySelector<HTMLElement>('.MX5RWe > span:first-child');
  if (mxSpan) {
    const txt = (mxSpan.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
    if (txt.length >= 2 && txt.length <= 65) return txt;
  }

  // 3. Fallback: leaf text nodes inside the card matching known airline names
  const nodes = Array.from(el.querySelectorAll<HTMLElement>('span, div'));
  for (const node of nodes) {
    if (node.children.length > 0) continue;
    if (node.closest('[data-gf-starlink-slot="true"], [data-gf-starlink-leg-slot="true"]')) {
      continue;
    }
    const txt = (node.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
    if (!txt || txt.length < 2 || txt.length > 65) continue;
    if (KNOWN_AIRLINE_WORD_RE.test(txt)) {
      return txt;
    }
  }

  return undefined;
}

/**
 * Extracts an operating carrier label ("Operated by ...") from leaf or compact nested DOM nodes
 * (handling both `<span>Operated by Air Dolomiti</span>` and `<span>Operated by <strong>Air Dolomiti</strong></span>`)
 * so trailing leg amenities ("Average legroom", "Free Wi-Fi") or sibling spans never leak into the carrier name.
 */
function extractOperatedByFromElement(container: HTMLElement): string | undefined {
  const EXCLUDE_SELECTOR =
    '.L5Okte, ul.elO9Ce, li.WtSsrd, [data-gf-starlink-slot="true"], [data-gf-starlink-leg-slot="true"]';
  const searchRoots: HTMLElement[] = [];
  const metaRow = container.querySelector<HTMLElement>('.MX5RWe');
  if (metaRow) searchRoots.push(metaRow);
  searchRoots.push(container);

  for (const root of searchRoots) {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>('span, div, p')).filter(
      (n) => !n.closest(EXCLUDE_SELECTOR),
    );

    // 1. Leaf-element pass first (most specific)
    for (const leaf of candidates) {
      if (leaf.children.length > 0) continue;
      const txt = (leaf.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
      if (!txt) continue;

      // Exact split: <span>Operated by</span><span>Air Dolomiti</span>
      if (/^operated\s+by:?$/i.test(txt)) {
        const siblingTxt = (leaf.nextElementSibling?.textContent ?? '')
          .replace(/[\u202f\u00a0]/g, ' ')
          .trim();
        if (siblingTxt && siblingTxt.length <= 65) {
          return siblingTxt;
        }
        continue;
      }

      const m = txt.match(/\boperated\s+by\s+([^·•|\n]+)/i);
      if (m?.[1]) {
        const cleaned = m[1].trim();
        if (cleaned.length >= 2 && cleaned.length <= 65) {
          return cleaned;
        }
      }
    }

    // 2. Compact non-leaf element pass (<= 80 chars, e.g. <span>Operated by <strong>Air Dolomiti</strong></span>
    // or <div>Operated by <span>SkyWest DBA United Express</span></div>), preferring the shortest match
    let bestCompact: string | undefined;
    for (const el of candidates) {
      if (el.children.length === 0) continue;
      const rawTxt = getReadableText(el);
      if (!rawTxt || rawTxt.length > 80) continue;
      const m = rawTxt.match(/\boperated\s+by\s+([^·•|\n]+)/i);
      if (m?.[1]) {
        const cleaned = m[1].trim();
        if (
          cleaned.length >= 2 &&
          cleaned.length <= 65 &&
          (!bestCompact || cleaned.length < bestCompact.length)
        ) {
          bestCompact = cleaned;
        }
      }
    }
    if (bestCompact) {
      return bestCompact;
    }
  }

  // Last-resort fallback: scan only .MX5RWe text (excluding amenities)
  if (metaRow) {
    const metaText = getReadableText(metaRow);
    const m = metaText.match(/\boperated\s+by\s+([^·•|\n]+)/i);
    if (m?.[1]) return m[1].trim();
  }

  return undefined;
}

function extractAircraftFromExpandedLeg(
  container: HTMLElement,
  metaRow: HTMLElement | null,
  metaText: string,
  fullText: string,
) {
  // 1. Check dedicated leaf spans inside .MX5RWe first (excluding flight number / price / CO2 spans)
  if (metaRow) {
    const spans = Array.from(metaRow.querySelectorAll<HTMLElement>('span, div')).filter(
      (n) => n.children.length === 0,
    );
    for (const span of spans) {
      const txt = (span.textContent ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
      if (!txt) continue;
      if (
        FLIGHT_NUM_RE.test(txt) ||
        /[$€£¥₹₩]\s*\d|\d\s*[€£¥]|\bkg\s*co[2₂]/i.test(txt)
      ) {
        continue;
      }
      const normalized = normalizeAircraft(txt, { allowBareNumericCodes: true });
      if (normalized) return normalized;
    }
  }

  // 2. Fallback on joined text MUST disallow bare 3-digit numeric codes so "UA 789" / "223 kg CO2e" never false-match!
  return (
    normalizeAircraft(metaText, { allowBareNumericCodes: false }) ??
    normalizeAircraft(fullText, { allowBareNumericCodes: false })
  );
}

function extractExpandedDomLegs(
  card: HTMLElement,
  expanded: boolean,
  fallbackDate?: string,
): {
  legs: FlightLegInput[];
  elements: HTMLElement[];
} {
  // Only read expanded leg DOM when the card is actually expanded (prevents reading hidden folded .m9ravf!)
  if (!expanded) {
    return { legs: [], elements: [] };
  }

  // Prefer Google Flights' canonical leg container (.c257Jb) if present and visible
  const canonicalLegs = Array.from(card.querySelectorAll<HTMLElement>('.c257Jb')).filter((el) =>
    isElementVisible(el),
  );

  let legContainers: HTMLElement[] = canonicalLegs;

  if (legContainers.length === 0) {
    const allBlocks = Array.from(card.querySelectorAll<HTMLElement>('div, section'));
    for (const block of allBlocks) {
      if (block.closest('[data-gf-starlink-slot="true"], [data-gf-starlink-leg-slot="true"]')) {
        continue;
      }
      if (!isElementVisible(block)) continue;
      const readable = getReadableText(block);
      if (readable.length < 15 || readable.length > 1400) continue;

      if (FLIGHT_NUM_RE.test(readable) && normalizeAircraft(readable, { allowBareNumericCodes: false })) {
        const hasMatchingChild = Array.from(block.children).some((child) => {
          const cTxt = getReadableText(child);
          return (
            FLIGHT_NUM_RE.test(cTxt) &&
            Boolean(normalizeAircraft(cTxt, { allowBareNumericCodes: false }))
          );
        });
        if (!hasMatchingChild) {
          legContainers.push(block);
        }
      }
    }
  }

  if (legContainers.length === 0) {
    return { legs: [], elements: [] };
  }

  const legs: FlightLegInput[] = legContainers.map((container) => {
    const metaRow = container.querySelector<HTMLElement>('.MX5RWe');
    const metaText = metaRow ? getReadableText(metaRow) : getReadableText(container);
    const fullText = getReadableText(container);

    const fnMatch = metaText.match(FLIGHT_NUM_RE) ?? fullText.match(FLIGHT_NUM_RE);
    const flightNumber = fnMatch ? `${fnMatch[1]} ${fnMatch[2]}` : undefined;
    const aircraft = extractAircraftFromExpandedLeg(container, metaRow, metaText, fullText);
    const operatingCarrier = extractOperatedByFromElement(container);

    const parenAirports = Array.from(fullText.matchAll(/\(([A-Z]{3})\)/g)).map((m) => m[1]!);
    const allAirports =
      parenAirports.length >= 2
        ? parenAirports
        : Array.from(fullText.matchAll(AIRPORT_CODE_RE)).map((m) => m[1]!);

    const times = extractTimesFromText(fullText);
    const durationMinutes = parseDurationMinutes(fullText);

    // Carrier from MX5RWe first span or fallback
    const firstSpan = metaRow?.querySelector<HTMLElement>('span:first-child')?.textContent?.trim();
    const carrierName = firstSpan || extractCarrierHintFromDom(container) || operatingCarrier;

    return {
      flightNumber,
      marketingCarrier: fnMatch?.[1],
      operatingCarrier,
      carrierName,
      aircraftRaw: aircraft?.displayLabel,
      origin: allAirports[0],
      destination: allAirports[1],
      departureDate: fallbackDate,
      departureTime: times[0],
      arrivalTime: times[1],
      durationMinutes,
    };
  });

  // Mount target for per-leg badge: prefer the .MX5RWe metadata block's parent (.c257Jb) so badge sits cleanly underneath
  return { legs, elements: legContainers };
}

const GENERIC_CARRIER_WORDS = new Set([
  'airlines',
  'airline',
  'airways',
  'air',
  'express',
  'connection',
  'regional',
  'aviation',
  'shuttle',
  'operated',
  'skywest',
  'republic',
  'mesa',
  'gojet',
  'endeavor',
  'envoy',
  'piedmont',
  'commuteair',
  'jazz',
  'horizon',
  'lines',
  'group',
  'flights',
  // Ambiguous shared modifiers across distinct airlines (e.g. Royal Air Maroc vs KLM Royal Dutch, China Eastern vs Air China)
  'royal',
  'china',
  'pacific',
  'atlantic',
  'international',
  'national',
  'wings',
  'connect',
  'link',
  'city',
  'eastern',
  'western',
  'southern',
  'northern',
  'central',
]);

const SHORT_STOP_WORDS = new Set(['the', 'de', 'la', 'del', 'of', 'by', 'and', 'for']);

function extractCarrierTokens(raw: string): {
  full: string;
  preDba: string;
  hasDba: boolean;
  brand: string;
  allWords: string[];
  distinctiveWords: string[];
  shortBrandTokens: string[];
} {
  const full = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const dbaMatch = full.match(/^(.*?)\bdba\s+([^·•|,]+)/i);
  const hasDba = Boolean(dbaMatch);
  const preDba = dbaMatch ? dbaMatch[1]!.trim() : full;
  const brand = dbaMatch?.[2]?.trim() || full;
  const allWords = brand.split(/[^a-z0-9]+/).filter(Boolean);
  const distinctiveWords = allWords.filter((w) => w.length >= 4 && !GENERIC_CARRIER_WORDS.has(w));
  const shortBrandTokens = allWords.filter(
    (w) =>
      w.length >= 2 &&
      w.length <= 3 &&
      !GENERIC_CARRIER_WORDS.has(w) &&
      !SHORT_STOP_WORDS.has(w),
  );
  return { full, preDba, hasDba, brand, allWords, distinctiveWords, shortBrandTokens };
}

function areCarriersCompatible(cardHint: string, candidateLabel: string): boolean {
  // 1. Canonical IATA agreement via carrier-normalizer when both resolve to known dataset airlines
  //    (handles KLM <-> KLM Royal Dutch Airlines / KLM Cityhopper, SAS <-> Scandinavian Airlines / SAS Connect,
  //     ANA <-> All Nippon Airways, TAP <-> TAP Air Portugal, LOT <-> LOT Polish Airlines, JAL <-> Japan Airlines,
  //     and rejects Royal Air Maroc [AT] vs KLM Royal Dutch Airlines [KL] and SkyWest UA vs SkyWest DL!)
  const resolvedA = resolveOperatingCarrier({ carrierName: cardHint }, BUNDLED_CARRIER_DATASET);
  const resolvedB = resolveOperatingCarrier({ carrierName: candidateLabel }, BUNDLED_CARRIER_DATASET);
  if (resolvedA.record && resolvedB.record) {
    return resolvedA.record.iata === resolvedB.record.iata;
  }

  const a = extractCarrierTokens(cardHint);
  const b = extractCarrierTokens(candidateLabel);

  if (!a.brand || !b.brand) return false;
  if (a.brand === b.brand) return true;

  // 2. Bare regional operator card label ("Republic Airways") matching DBA payload ("Republic Airways DBA United Express")
  if (!a.hasDba && b.hasDba && a.full.length >= 4 && b.preDba.length >= 4) {
    if (a.full === b.preDba || b.preDba.includes(a.full) || a.full.includes(b.preDba)) {
      return true;
    }
  }

  // 3. Exact whole-word 2-3 letter brand token match (e.g. "ANA" <-> "ANA Wings", "KLM" <-> "KLM Cityhopper",
  //    "TAP" <-> "TAP Air Portugal", "LOT" <-> "LOT Polish Airlines", "SAS" <-> "SAS Connect", "JSX" <-> "JSX Air")
  if (
    a.allWords.length === 1 &&
    a.shortBrandTokens.length === 1 &&
    b.allWords.includes(a.shortBrandTokens[0]!)
  ) {
    return true;
  }
  if (
    b.allWords.length === 1 &&
    b.shortBrandTokens.length === 1 &&
    a.allWords.includes(b.shortBrandTokens[0]!)
  ) {
    return true;
  }

  // 4. Full-brand substring match (excluding single generic/ambiguous words)
  if (a.brand.length >= 4 && !GENERIC_CARRIER_WORDS.has(a.brand) && b.brand.includes(a.brand)) {
    return true;
  }
  if (b.brand.length >= 4 && !GENERIC_CARRIER_WORDS.has(b.brand) && a.brand.includes(b.brand)) {
    return true;
  }

  // 5. Exact distinctive-word intersection (excluding ambiguous modifiers like "royal", "china", "pacific", "atlantic")
  if (a.distinctiveWords.length > 0 && b.distinctiveWords.length > 0) {
    return a.distinctiveWords.some((w) => b.distinctiveWords.includes(w));
  }

  // 6. Short/non-distinctive exact fallback
  if (a.distinctiveWords.length === 0 && b.distinctiveWords.length === 0 && !a.hasDba && !b.hasDba) {
    return a.full === b.full;
  }

  return false;
}

function parseHhmmToMinutes(hhmm: string): number | null {
  const parts = hhmm.split(':');
  if (parts.length !== 2) return null;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function cyclicTimeDiffMinutes(a: string, b: string): number | null {
  const am = parseHhmmToMinutes(a);
  const bm = parseHhmmToMinutes(b);
  if (am === null || bm === null) return null;
  const diff = Math.abs(am - bm);
  return Math.min(diff, 1440 - diff);
}

function selectTfsLegHint(
  tfsHints: TfsSearchParams,
  domOrigin: string | undefined,
  domDest: string | undefined,
  ariaSummary: string,
  doc: Document,
): TfsLegHint {
  if (tfsHints.legs.length === 0) return {};
  if (tfsHints.legs.length === 1) return tfsHints.legs[0]!;

  // 1. Exact origin & destination match against one of the tfs legs (e.g., ORD->SFO matches leg[1])
  if (domOrigin && domDest) {
    const exactRouteLeg = tfsHints.legs.find(
      (leg) => leg.origin === domOrigin && leg.destination === domDest,
    );
    if (exactRouteLeg) return exactRouteLeg;
  }

  // 2. Partial route match (for city-MID origin/dest where only one endpoint is an IATA code)
  if (domOrigin || domDest) {
    const partialMatches = tfsHints.legs.filter(
      (leg) =>
        (leg.origin !== undefined || leg.destination !== undefined) &&
        (!leg.origin || !domOrigin || leg.origin === domOrigin) &&
        (!leg.destination || !domDest || leg.destination === domDest),
    );
    if (partialMatches.length === 1) return partialMatches[0]!;
  }

  // 3. Match month+day mentioned in ariaSummary (e.g. "on Sunday, December 27") against tfs leg dates
  if (ariaSummary) {
    const dateFromAria = parseDateInputValue(ariaSummary);
    if (dateFromAria) {
      const ariaMonthDay = dateFromAria.slice(5); // MM-DD
      const matchingDateLeg = tfsHints.legs.find((leg) => leg.date?.slice(5) === ariaMonthDay);
      if (matchingDateLeg) return matchingDateLeg;
    }
  }

  // 4. Returning flights page heading -> prefer leg[1]
  if (isReturningFlightsPage(doc) && tfsHints.legs[1]) {
    return tfsHints.legs[1];
  }

  return tfsHints.legs[0]!;
}

/**
 * Matches a DOM flight card against intercepted network/SSR itineraries first,
 * then expanded DOM legs (or previously discovered legs cached from an earlier expand),
 * falling back cleanly to collapsed DOM summary.
 */
export function resolveCardItinerary(
  card: HTMLElement,
  payloadStore: Map<string, FlightItineraryInput>,
  fallbackDate?: string,
  pageHref: string = typeof window !== 'undefined' ? window.location.href : '',
  cachedExpandedLegs?: FlightLegInput[],
): DomCardMatch {
  const expanded = isCardExpanded(card);
  const readable = getReadableText(card);
  const ariaSummary = getCardAriaSummary(card);
  const combined = `${ariaSummary} ${readable}`;

  const ariaTimes = extractTimesFromText(ariaSummary);
  const readableTimes = extractTimesFromText(readable);
  const hasAriaTimes = ariaTimes.length >= 2;
  const baseDepTime = hasAriaTimes ? ariaTimes[0] : readableTimes[0];
  const baseArrTime = hasAriaTimes ? ariaTimes[1] : readableTimes[1];
  const stops = parseStopsFromText(combined);
  const durationMinutes = parseDurationMinutes(combined);

  const tfsHints = parseTfsSearchParams(pageHref);
  const domRoute = extractRouteFromCard(card, readable);

  // Extract expanded DOM legs early so expanded cards without .PTuQse or ariaSummary still know exact origin/dest/arrivalTime
  const provisionalLegHint = selectTfsLegHint(
    tfsHints,
    domRoute.origin,
    domRoute.destination,
    ariaSummary,
    card.ownerDocument,
  );
  const provisionalDate = provisionalLegHint.date ?? fallbackDate ?? tfsHints.departureDate;
  const expandedDom = extractExpandedDomLegs(card, expanded, provisionalDate);

  // For expanded multi-leg cards without ariaSummary, prefer first leg's depTime and LAST leg's arrivalTime
  const depTime = hasAriaTimes
    ? baseDepTime
    : (expandedDom.legs[0]?.departureTime ?? baseDepTime);
  const arrTime = hasAriaTimes
    ? baseArrTime
    : (expandedDom.legs[expandedDom.legs.length - 1]?.arrivalTime ?? baseArrTime);

  const expandedOrigin = expandedDom.legs[0]?.origin;
  const expandedDest = expandedDom.legs[expandedDom.legs.length - 1]?.destination;
  const resolvedDomOrigin = domRoute.origin ?? expandedOrigin;
  const resolvedDomDest = domRoute.destination ?? expandedDest;

  const selectedLegHint = selectTfsLegHint(
    tfsHints,
    resolvedDomOrigin,
    resolvedDomDest,
    ariaSummary,
    card.ownerDocument,
  );

  const origin = resolvedDomOrigin ?? selectedLegHint.origin;
  const destination = resolvedDomDest ?? selectedLegHint.destination;

  // Prefer the leg-matched tfs date when multi-leg tfs matched a specific route (e.g. Returning ORD->SFO),
  // otherwise use explicit fallbackDate or tfs first-leg date.
  const effectiveDate =
    (tfsHints.legs.length > 1 && selectedLegHint.date ? selectedLegHint.date : undefined) ??
    fallbackDate ??
    selectedLegHint.date ??
    tfsHints.departureDate;

  // Ensure expanded DOM legs carry the refined effectiveDate
  if (effectiveDate) {
    for (const leg of expandedDom.legs) {
      if (!leg.departureDate || leg.departureDate !== effectiveDate) {
        leg.departureDate = effectiveDate;
      }
    }
  }

  const carrierHint = extractCarrierHintFromDom(card);
  const normalizedCarrierHint = carrierHint?.trim();

  // 1. Score candidate itineraries from intercepted payloads (with strict route/date/time/carrier guards)
  let bestCandidate: FlightItineraryInput | undefined;
  let bestScore = 0;

  for (const candidate of payloadStore.values()) {
    // Hard guard: never match a payload from a different route or departure date
    if (origin && candidate.origin && origin !== candidate.origin) continue;
    if (destination && candidate.destination && destination !== candidate.destination) continue;
    const candDate = candidate.legs[0]?.departureDate;
    if (effectiveDate && candDate && effectiveDate !== candDate) continue;

    // Hard guard: reject whenever at least one comparable time pair exists and ZERO comparable pairs match
    const hasComparableDep = Boolean(depTime && candidate.departureTime);
    const hasComparableArr = Boolean(arrTime && candidate.arrivalTime);
    const hasComparableTime = hasComparableDep || hasComparableArr;
    const depMatches = Boolean(hasComparableDep && candidate.departureTime === depTime);
    const arrMatches = Boolean(hasComparableArr && candidate.arrivalTime === arrTime);
    if (hasComparableTime && !depMatches && !arrMatches) {
      continue;
    }

    // Hard guard: reject nonstop-vs-connecting mismatches unless arrival time matches exactly
    const effectiveStops = expandedDom.legs.length > 1 ? Math.max(stops, expandedDom.legs.length - 1) : stops;
    const candStops = candidate.stops ?? Math.max(0, candidate.legs.length - 1);
    const cardIsNonstop = effectiveStops === 0;
    const candIsNonstop = candStops === 0;
    if (cardIsNonstop !== candIsNonstop && !arrMatches) {
      continue;
    }

    // Hard guard: when dep/arr are not both exact matches, reject large time or duration mismatches (>30 min),
    // including nonstop flights where one time (depTime or arrTime) is missing
    if (!depMatches || !arrMatches) {
      const shouldCheckDuration =
        (hasComparableDep && hasComparableArr) ||
        (cardIsNonstop && candIsNonstop && (!hasComparableDep || !hasComparableArr));
      if (
        shouldCheckDuration &&
        durationMinutes !== undefined &&
        candidate.totalDurationMinutes !== undefined &&
        Math.abs(durationMinutes - candidate.totalDurationMinutes) > 30
      ) {
        continue;
      }
      if (hasComparableArr && !arrMatches) {
        const arrDiff = cyclicTimeDiffMinutes(arrTime!, candidate.arrivalTime!);
        if (arrDiff !== null && arrDiff > 30) continue;
      }
      if (hasComparableDep && !depMatches) {
        const depDiff = cyclicTimeDiffMinutes(depTime!, candidate.departureTime!);
        if (depDiff !== null && depDiff > 30) continue;
      }
    }

    // Hard guard: if the card clearly states a carrier (e.g. "American" or "SkyWest DBA Delta Connection"),
    // never match an incompatible airline's payload (e.g. "United" or "SkyWest DBA United Express")
    if (normalizedCarrierHint && candidate.legs.length > 0) {
      const candidateHasNames = candidate.legs.some((l) => Boolean(l.carrierName || l.operatingCarrier));
      if (candidateHasNames) {
        const carrierMatches = candidate.legs.some((l) => {
          const names = [l.operatingCarrier, l.carrierName].filter((n): n is string => Boolean(n));
          return names.some((n) => areCarriersCompatible(normalizedCarrierHint, n));
        });
        if (!carrierMatches) continue;
      }
    }

    let score = 0;
    if (depMatches) score += 4;
    if (arrMatches) score += 4;
    if (candidate.stops === stops) score += 2;
    if (origin && candidate.origin === origin) score += 2;
    if (destination && candidate.destination === destination) score += 2;
    if (
      durationMinutes &&
      candidate.totalDurationMinutes &&
      Math.abs(durationMinutes - candidate.totalDurationMinutes) <= 10
    ) {
      score += 2;
    }
    if (
      normalizedCarrierHint &&
      candidate.legs.some((l) => {
        const names = [l.operatingCarrier, l.carrierName].filter((n): n is string => Boolean(n));
        return names.some((n) => areCarriersCompatible(normalizedCarrierHint, n));
      })
    ) {
      score += 3;
    }

    if (score >= 10 && score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  if (bestCandidate) {
    return {
      element: card,
      itinerary: bestCandidate,
      isExpanded: expanded,
      expandedLegElements: expandedDom.elements,
    };
  }

  // 2. Expanded DOM legs (highest accuracy when user expands a card)
  if (expandedDom.legs.length > 0) {
    return {
      element: card,
      itinerary: {
        id: `dom-expanded-${origin ?? ''}-${destination ?? ''}-${depTime ?? ''}-${arrTime ?? ''}-${expandedDom.legs.map((l) => l.flightNumber ?? l.aircraftRaw ?? '').join(',')}`,
        source: 'dom',
        legs: expandedDom.legs,
        totalDurationMinutes: durationMinutes,
        stops: Math.max(0, expandedDom.legs.length - 1),
        departureTime: depTime,
        arrivalTime: arrTime,
        origin,
        destination,
      },
      isExpanded: true,
      expandedLegElements: expandedDom.elements,
    };
  }

  // 3. Previously discovered exact legs from when the user expanded this card earlier
  if (cachedExpandedLegs && cachedExpandedLegs.length > 0) {
    return {
      element: card,
      itinerary: {
        id: `dom-cached-${origin ?? ''}-${destination ?? ''}-${depTime ?? ''}-${arrTime ?? ''}-${cachedExpandedLegs.map((l) => l.flightNumber ?? l.aircraftRaw ?? '').join(',')}`,
        source: 'dom',
        legs: cachedExpandedLegs,
        totalDurationMinutes: durationMinutes,
        stops: Math.max(0, cachedExpandedLegs.length - 1),
        departureTime: depTime,
        arrivalTime: arrTime,
        origin,
        destination,
      },
      isExpanded: expanded,
      expandedLegElements: [],
    };
  }

  // 4. Collapsed DOM summary fallback — MUST disallow bare 3-digit codes so $789 / 223 kg CO2e / UA 789 never false-match!
  const aircraft = normalizeAircraft(readable, { allowBareNumericCodes: false });
  return {
    element: card,
    itinerary: {
      id: `dom-collapsed-${origin ?? ''}-${destination ?? ''}-${depTime ?? ''}-${arrTime ?? ''}-${carrierHint ?? ''}`,
      source: 'dom',
      legs: [
        {
          carrierName: carrierHint,
          aircraftRaw: aircraft?.displayLabel,
          origin,
          destination,
          departureDate: effectiveDate,
          departureTime: depTime,
          arrivalTime: arrTime,
          durationMinutes,
        },
      ],
      totalDurationMinutes: durationMinutes,
      stops,
      departureTime: depTime,
      arrivalTime: arrTime,
      origin,
      destination,
    },
    isExpanded: expanded,
    expandedLegElements: [],
  };
}
