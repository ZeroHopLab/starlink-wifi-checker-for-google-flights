# Privacy Policy — Starlink Wi-Fi Checker for Google Flights

**Effective Date:** December 19, 2026

**Starlink Wi-Fi Checker for Google Flights** is designed with privacy first. We do **not** collect, store, transmit, sell, or share any personal data, browsing history, flight searches, or user identifiers.

## Data Processing (100% Local in Your Browser)
- **On-page flight metadata**: When you visit Google Flights (`google.*/travel/flights*`), the extension passively inspects flight result data (airline, route, flight number, aircraft type, and departure date) **strictly inside your browser tab** to compute Starlink Wi-Fi availability badges and filter controls. None of your search queries, itineraries, or page contents are ever sent to any external server.
- **Public fleet dataset sync**: Every 12 hours, the background service worker fetches a single static, read-only JSON file (`starlink-fleet.json`) hosted on jsDelivr CDN containing publicly aggregated airline Starlink fleet statistics. No cookies, authentication tokens, or user-specific query parameters are sent with this request.
- **Local browser storage**: The extension uses `chrome.storage.local` to cache the public `starlink-fleet.json` dataset and `chrome.storage.sync` to save your `"Hide 0% badges"` display preference.

## Permissions Used
- `storage`: Caches the public fleet JSON dataset and saves your badge display preference.
- `alarms`: Schedules periodic 12-hour refreshes of the public fleet dataset.
- `https://cdn.jsdelivr.net/*`: Fetches the static, read-only `starlink-fleet.json` file.
- `https://www.google.*/travel/flights*`: Renders Starlink availability badges, tooltips, and filter controls on Google Flights pages only.

## Third-Party Links
For departures within 72 hours on supported airlines (such as United Airlines), the tooltip may provide an optional external link to a public airline fleet tracker so you can verify your assigned aircraft tail number directly. Clicking that link opens the third-party site in a new tab under that site's own privacy policy.

## Disclaimer
This extension is an independent, unofficial open-source project and is not affiliated with, endorsed by, or sponsored by Google LLC or SpaceX / Starlink.

## Contact
If you have questions about this privacy policy, please open an issue at [github.com/ZeroHopLab/starlink-wifi-checker-for-google-flights/issues](https://github.com/ZeroHopLab/starlink-wifi-checker-for-google-flights/issues).
