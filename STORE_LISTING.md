# Chrome Web Store Listing & Submission Copy

Use the copy below when filling out the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## Store Listing Tab

### Name
```text
Starlink Wi-Fi Checker for Google Flights
```

### Summary (125 / 132 chars)
```text
See Starlink in-flight Wi-Fi availability and aircraft-level probability estimates directly on Google Flights search results.
```

### Detailed Description
```text
Find flights with fast Starlink in-flight Wi-Fi right inside Google Flights — without opening dozens of tabs or guessing which aircraft are equipped.

Starlink Wi-Fi Checker for Google Flights adds clean, non-intrusive availability badges, aircraft-level probability estimates, hover/click breakdowns, and an instant Starlink filter bar directly onto Google Flights search results.

KEY FEATURES
• Instant Badges on Every Flight: Shows Confirmed (100%), High/Moderate/Low probability estimates (~XX%), Coming Soon launch windows, or No Starlink — right beside each flight without disturbing Google Flights' native layout.
• Aircraft-Level Accuracy Engine: Resolves operating carriers and regional DBA operators (e.g. SkyWest DBA United Express) and matches flights hierarchically from exact aircraft variant (e.g. Boeing 737 MAX 8, Airbus A321neo, Embraer 175) down to aircraft family or clearly labeled fleet averages.
• Multi-Leg Itinerary Weighting: Connecting flights show a duration-weighted Starlink estimate across legs, with exact per-leg breakdowns in the hover/click tooltip and expanded flight details.
• One-Click Starlink Filter Bar: Filter search results instantly by All flights, Starlink 100%, Likely (≥50%), or Any (>0%), plus a toggle to hide 0% badges.
• Near-Term Verification Links: For departures within 72 hours on supported airlines (such as United Airlines), jump straight to public tail-assignment trackers to check the exact plane assigned to your flight.
• Daily Open Fleet Data: Covers 60+ global airlines (active Starlink carriers, announced rollouts, and non-Starlink carriers) with automatic daily updates and transparent equipped/total fleet counts, Wi-Fi pricing, and loyalty login details.
• Light & Dark Mode + Mobile Friendly: Uses an isolated Shadow DOM overlay that adapts automatically to Google Flights' theme and viewport size.

PRIVACY FIRST
• 100% local processing — your flight searches, dates, and routes never leave your browser.
• Zero tracking, zero ads, zero account required.

DISCLAIMER
This is an independent, unofficial open-source extension and is not affiliated with, endorsed by, or sponsored by Google LLC or SpaceX / Starlink. Starlink fleet installation counts and probabilities are informational estimates based on public airline announcements and fleet trackers; aircraft assignments may change prior to departure.
```

### Category
- **Travel**

### Language
- **English (United States)**

### Homepage URL & Support URL
- **Homepage URL**: `https://github.com/ZeroHopLab/starlink-wifi-checker-for-google-flights`
- **Support URL**: `https://github.com/ZeroHopLab/starlink-wifi-checker-for-google-flights/issues`
- **Published Chrome Web Store Listing**: `https://chromewebstore.google.com/detail/starlink-wi-fi-checker-fo/liipldceadpaenpaghffkeheenjanlbk`

---

## Privacy Practices Tab

### Single Purpose Description
```text
Displays Starlink in-flight Wi-Fi availability and aircraft-level probability estimates directly on Google Flights search results.
```

### Permission Justifications
- **`storage`**: `Caches the static public Starlink airline fleet JSON snapshot locally and stores the user's "Hide 0% badges" UI preference.`
- **`alarms`**: `Schedules a periodic 12-hour background refresh of the public Starlink airline fleet JSON snapshot.`
- **Host permission (`https://cdn.jsdelivr.net/*`)**: `Fetches the static, read-only starlink-fleet.json airline fleet statistics file hosted on jsDelivr CDN.`
- **Content scripts (`https://www.google.*/travel/flights*`)**: `Passively reads flight itinerary metadata (airline, route, aircraft type, departure date) on Google Flights pages to display Starlink availability badges, tooltips, and filter controls in a Shadow DOM overlay. No search data leaves the user's browser.`

### Remote Code
- Select: **No, I am not using remote code**
  *(Justification if asked: The extension only fetches a static JSON fleet statistics file validated strictly via a Zod schema. No remote JavaScript or executable code is fetched or evaluated.)*

### Data Usage Disclosures
- **Are you collecting or transmitting user data?** → **No** (all checkboxes unchecked).
- **Certifications**: Check all 3 compliance certifications (no selling data, no unrelated transfer, no creditworthiness/lending use).

### Privacy Policy URL
```text
https://github.com/ZeroHopLab/starlink-wifi-checker-for-google-flights/blob/main/PRIVACY.md
```
