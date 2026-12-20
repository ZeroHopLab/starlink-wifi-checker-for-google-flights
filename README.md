# Starlink Wi-Fi Checker for Google Flights

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20Extension-1a73e8?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/starlink-wi-fi-checker-fo/liipldceadpaenpaghffkeheenjanlbk)

A zero-config Manifest V3 Chrome Extension that displays accurate Starlink in-flight Wi-Fi availability and transparent probability estimates directly on Google Flights search results.

**[Install from the Chrome Web Store →](https://chromewebstore.google.com/detail/starlink-wi-fi-checker-fo/liipldceadpaenpaghffkeheenjanlbk)**

## Features
- **Instant badges on collapsed Google Flights cards** via a hybrid extractor: a MAIN-world `batchexecute` / SSR payload interceptor captures exact operating carriers, flight numbers, and aircraft types on first render, with a resilient DOM fallback.
- **Hierarchical accuracy engine**:
  1. Resolves codeshares and regional DBA operators (e.g., `SkyWest DBA United Express`) to the **operating** carrier.
  2. Matches aircraft hierarchically: **Exact Variant** (`B737-MAX8`, `B787-8`, `A321XLR`) → **Aircraft Series** (`B737-MAX`, `A320-NEO`) → **Aircraft Family Rollup** → **Airline Fleet Average** (explicitly labeled `"Aircraft TBD — fleet avg"`).
  3. Weights multi-leg connecting itineraries by flight duration (`~18% of flight`) while showing exact per-leg breakdowns on hover and in expanded rows.
  4. Surfaces one-click **≤72h assigned-plane verification links** (e.g., United FleetRadar) for near-term departures, with a `LiveTailProvider` interface ready for Phase 2 live tail lookup.
- **Rich Shadow DOM UI** with automatic Light/Dark mode support: inline pills, floating hover tooltips (fleet counts, Wi-Fi pricing & loyalty login info, data-updated date), and an in-page filter bar (`All`, `Starlink 100%`, `Likely ≥50%`, `Any >0%`, plus `Hide 0% badges`).
- **Automated Daily Data Pipeline**: GitHub Actions workflow refreshes `starlink-fleet.json` daily with Zod schema validation and >20% regression drop guardrails.
- **Privacy First**: 100% local in-browser processing. See [PRIVACY.md](./PRIVACY.md).

## Quick Start

```bash
npm install
npm run build:data -- --offline   # or `npm run build:data` to fetch live United FleetRadar stats
npm run verify:all                # runs tsc, vitest unit/functional tests (61 tests), and builds dist/
npm run test:e2e                  # runs 28-scenario live-faithful Chromium Manifest V3 E2E functional tests
```

### Load in Chrome
1. Run `npm run build`.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory.
4. Search for flights on `https://www.google.com/travel/flights`.
