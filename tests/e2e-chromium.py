"""
High-Fidelity End-to-End Chromium Manifest V3 UI Verification Suite (v2.0.3, F12).
Loads the ACTUAL compiled Chrome Extension (`dist/`) into real Chromium via Playwright
against a live-faithful Google Flights DOM & CSS replica (including empty `.m9ravf`,
live `.PTuQse` hidden airport-name tooltip spans, baggage icons + emissions pill + info SVG,
narrower real-width `.Ir0Voe`, expanded `.fBultf.kvnVYc.Q7Ypyb` header controls, multi-leg
`.c257Jb` + `.often-delayed` + `.L5Okte`, `@media (max-width: 840px)` mobile markup switching,
and strict `require-trusted-types-for 'script'` CSP verification).

Covers all F1-F12 behaviors & closes all 12 E2E gaps:
  UC0:  MV3 background service worker health (`GET_STARLINK_DATASET` -> 61 airlines)
  UC1-3: Initial load + SSR `AF_initDataCallback` (incl. midnight `[null, 30]` UA 2847 -> ~94%
        & ZIPAIR 100%) + fetch `batchexecute` (2-leg DBA 52%) + collapsed text traps ($789,
        223 kg CO2e, 175 € -> 0 false aircraft matches) + 0 foreign nodes + 0 overlap
  UC4-6: Single-leg & MULTI-LEG expanded header + per-leg overlap checks (avoiding logo,
        `Select flight`, emissions, price, `.MX5RWe`, `.often-delayed`, `.L5Okte`),
        0 badge drops/reattaches, 0px sibling jiggle, chevron clickability
  UC7-8: View more flights (including under active `Likely` filter) + Best <-> Cheapest tabs
  UC9-10: All 4 filter modes on collapsed cards with empty `.m9ravf` + expanded 3% card stays visible
  UC11-12: REAL `.select-btn` -> Returning flights (selected outbound summary exempt from hiding &
        excluded from counts, recycled `<li>` isolated, 0-match `Reset` ACTUALLY CLICKED & restores)
        -> Booking page safe -> Browser Back (`popstate`)
  UC13: Hide 0% badges toggle + `chrome.storage.sync` persistence across `page.reload()`
        (while `filterMode` resets to `'all'`)
  UC14: Class-toggled calendar `.ZGEB9c.iWO5td` dialog (`z-index: 7 < 30`) genuinely hides
        filter bar (`display === 'none'`), `Done` clickable, restores after >250ms close animation
        with focus retained in date `<input>`
  UC15-16: Click-to-open tooltip (0 leak to `.JMc5Xc`) + fleet ratio/MileagePlus/<=72h FleetRadar link + outside dismiss
  UC17-18: Date stepper `>` & typing date + Enter with focus retained in `<input>` + city-MID `tfs`
        (`/m/02_286` NYC -> MIA) + live `.PTuQse` tooltip spans + async `XMLHttpRequest` `batchexecute`
        arriving AFTER DOM render (upgrades `~51%*` -> `~94%` dynamically)
  UC19-20: Native Google Flights filters (Stops, Airlines, AND Price, testing `hidden` + native inline
        `display: none`): counts exclude natively hidden cards & Starlink Reset NEVER clears native `display: none`
  UC21-23: Native Sort (Price / Departure), Trip Type & Cabin, Price Graph 180px shift
  UC24: Wiz in-place `<li>` recycling via `aria-label` / `characterData` mutations without `childList` replacement
  UC25: Dense `850px` desktop + narrow/mobile `<=840px` (`760px` & `412px`) collapsed + expanded
        (stacked `.L5Okte`) zero-overlap + responsive filter dock zero-clipping of `Reset` & `Hide 0% badges`
  UC26: Vertical scrolling (`scrollY > 0`) alignment + Dark mode (`#202124`) auto-theme (`data-theme="dark"`)
  UC27: Strict `require-trusted-types-for 'script'` CSP route (0 CSP / Trusted Types errors)
  Strict 0 `console.error` and 0 `pageerror` across the entire run.
"""

import base64
import datetime
import json
import os
import tempfile
from playwright.sync_api import sync_playwright

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT_PATH = os.path.join(REPO_ROOT, "dist")
SCREENSHOT_DIR = os.environ.get(
    "E2E_SCREENSHOT_DIR",
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/278bfe99-9766-42cd-910b-e56dcfa0d8e5",
)

_TOMORROW = datetime.date.today() + datetime.timedelta(days=1)
_RETURN_DAY = _TOMORROW + datetime.timedelta(days=7)
_NYC_DAY = _TOMORROW + datetime.timedelta(days=3)

def _js_round(val: float) -> int:
    return int(val + 0.5)

with open(os.path.join(REPO_ROOT, "shared", "data", "starlink-fleet.json"), "r", encoding="utf-8") as _f:
    _LIVE_DATASET = json.load(_f)

_UA_DATA = _LIVE_DATASET["airlines"]["UA"]
_UA_A321NEO = next(f for f in _UA_DATA["fleet"] if f.get("variant") == "A321NEO")
_UA_B787 = next(f for f in _UA_DATA["fleet"] if f.get("baseFamily") == "B787")
_UA_A321NEO_PROB = _UA_A321NEO["equipped"] / _UA_A321NEO["total"]
_UA_B787_PROB = _UA_B787["equipped"] / _UA_B787["total"]
_UA_FLEET_PROB = _UA_DATA["fleetTotals"]["equipped"] / _UA_DATA["fleetTotals"]["total"]

UA_A321NEO_RATIO = f"{_UA_A321NEO['equipped']} / {_UA_A321NEO['total']}"
UA_A321NEO_BADGE = "Starlink 100%" if _UA_A321NEO_PROB >= 0.995 else f"Starlink ~{_js_round(_UA_A321NEO_PROB * 100)}%"
UA_B787_BADGE = "Starlink 100%" if _UA_B787_PROB >= 0.995 else f"Starlink ~{_js_round(_UA_B787_PROB * 100)}%"
UA_FLEET_AVG_BADGE = f"Starlink ~{_js_round(_UA_FLEET_PROB * 100)}%*"
UA_MIXED_PCT = f"{_js_round(((155 * 1.0 + 150 * _UA_B787_PROB) / 305) * 100)}%"

# Round-trip SFO -> ORD / ORD -> SFO tfs
_TFS_RAW = (
    f"\x08\x1c\x10\x01"
    f"\x1a\x1e\x12\x0a{_TOMORROW.isoformat()}j\x07\x08\x01\x12\x03SFOr\x07\x08\x01\x12\x03ORD"
    f"\x1a\x1e\x12\x0a{_RETURN_DAY.isoformat()}j\x07\x08\x01\x12\x03ORDr\x07\x08\x01\x12\x03SFO"
).encode("latin1")
_TFS_B64 = base64.urlsafe_b64encode(_TFS_RAW).decode("ascii").rstrip("=")
MOCK_URL = f"https://www.google.com/travel/flights/search?tfs={_TFS_B64}&hl=en&curr=USD"

# City-MID NYC (/m/02_286) -> MIA tfs (field 13 has locType=2 code="/m/02_286", field 14 has locType=1 code="MIA")
_NYC_LEG = f"\x12\x0a{_NYC_DAY.isoformat()}j\x0c\x08\x02\x12\x08/m/02_286r\x07\x08\x01\x12\x03MIA".encode("latin1")
_NYC_TFS_RAW = b"\x08\x1c\x10\x02\x1a" + bytes([len(_NYC_LEG)]) + _NYC_LEG
_NYC_TFS_B64 = base64.urlsafe_b64encode(_NYC_TFS_RAW).decode("ascii").rstrip("=")

# Reversed MIA -> NYC city-MID tfs
_MIA_LEG = f"\x12\x0a{_NYC_DAY.isoformat()}j\x07\x08\x01\x12\x03MIAr\x0c\x08\x02\x12\x08/m/02_286".encode("latin1")
_MIA_TFS_RAW = b"\x08\x1c\x10\x02\x1a" + bytes([len(_MIA_LEG)]) + _MIA_LEG
_MIA_TFS_B64 = base64.urlsafe_b64encode(_MIA_TFS_RAW).decode("ascii").rstrip("=")

AIRPORT_NAMES = {
    "SFO": "San Francisco International Airport",
    "ORD": "Chicago O'Hare International Airport",
    "DEN": "Denver International Airport",
    "LGA": "LaGuardia Airport",
    "EWR": "Newark Liberty International Airport",
    "JFK": "John F. Kennedy International Airport",
    "MIA": "Miami International Airport",
}

# SSR itineraries for SFO -> ORD:
# 1) ZIPAIR B787-8 (Starlink 100%)
LEG_ZG = [
    "ZG", None, None, "SFO", "San Francisco", "ORD", "Chicago", None,
    [11, 0], None, [17, 20], 260, None, None, None, None, None,
    "Boeing 787-8", None, None, [_TOMORROW.year, _TOMORROW.month, _TOMORROW.day], None, ["ZG", "29", None, "ZIPAIR"],
]
# 2) Live Google Flights midnight [null, 30] tuple leg: UA 2847 12:30 AM -> 6:59 AM A321neo (~94%) with amenity flag [1] at index 18
LEG_UA_MIDNIGHT = [
    "UA", None, None, "SFO", "San Francisco", "ORD", "Chicago", None,
    [None, 30], None, [6, 59], 269, None, None, None, None, None,
    "Airbus A321neo", [1], None, [_TOMORROW.year, _TOMORROW.month, _TOMORROW.day], None, ["UA", "2847", None, "United"],
]

# Initial fetch batchexecute: 2-leg SkyWest DBA United Express E175 (100%) + UA B787-9 (3%) -> ~52%
LEG_UA_E175 = [
    "UA", None, "SkyWest DBA United Express", "SFO", "San Francisco", "DEN", "Denver", None,
    [9, 0], None, [12, 35], 155, None, None, None, None, None,
    "Embraer 175", None, None, [_TOMORROW.year, _TOMORROW.month, _TOMORROW.day], None, ["UA", "5432", None, "United"],
]
LEG_UA_787 = [
    "UA", None, None, "DEN", "Denver", "ORD", "Chicago", None,
    [13, 30], None, [17, 0], 150, None, None, None, None, None,
    "Boeing 787-9", None, None, [_TOMORROW.year, _TOMORROW.month, _TOMORROW.day], None, ["UA", "240", None, "United"],
]

# Async post-date-change XHR batchexecute for NYC city-MID (/m/02_286) -> MIA:
LEG_NYC_AA = [
    "AA", None, None, "LGA", "New York", "MIA", "Miami", None,
    [7, 49], None, [11, 8], 199, None, None, None, None, None,
    "Boeing 737-800", None, None, [_NYC_DAY.year, _NYC_DAY.month, _NYC_DAY.day], None, ["AA", "1520", None, "American"],
]
LEG_NYC_UA_A321NEO = [
    "UA", None, None, "EWR", "Newark", "MIA", "Miami", None,
    [8, 20], None, [11, 43], 203, None, None, None, None, None,
    "Airbus A321neo", None, None, [_NYC_DAY.year, _NYC_DAY.month, _NYC_DAY.day], None, ["UA", "1944", None, "United"],
]
LEG_NYC_B6 = [
    "B6", None, None, "JFK", "New York", "MCO", "Orlando", None,
    [10, 15], None, [12, 35], 140, None, None, None, None, None,
    "Airbus A320", None, None, [_NYC_DAY.year, _NYC_DAY.month, _NYC_DAY.day], None, ["B6", "411", None, "JetBlue"],
]
LEG_NYC_B6_2 = [
    "B6", None, None, "MCO", "Orlando", "MIA", "Miami", None,
    [13, 45], None, [14, 45], 60, None, None, None, None, None,
    "Airbus A320", None, None, [_NYC_DAY.year, _NYC_DAY.month, _NYC_DAY.day], None, ["B6", "412", None, "JetBlue"],
]

SSR_DATA_JSON = json.dumps([[[[LEG_ZG], [LEG_UA_MIDNIGHT]]]])

BATCH_INITIAL_INNER = json.dumps([None, None, [[[[LEG_UA_E175, LEG_UA_787], ["price", 412]]]]])
BATCH_INITIAL_OUTER = json.dumps([["wrb.fr", "GetShoppingResults", BATCH_INITIAL_INNER, None, None]])
BATCH_INITIAL_BODY = f")]}}'\n\n999\n{BATCH_INITIAL_OUTER}\n"

BATCH_NYC_INNER = json.dumps([
    None,
    None,
    [[
        [[LEG_NYC_AA], ["price", 533]],
        [[LEG_NYC_UA_A321NEO], ["price", 556]],
        [[LEG_NYC_B6, LEG_NYC_B6_2], ["price", 418]],
    ]],
])
BATCH_NYC_OUTER = json.dumps([["wrb.fr", "GetShoppingResults", BATCH_NYC_INNER, None, None]])
BATCH_NYC_BODY = f")]}}'\n\n999\n{BATCH_NYC_OUTER}\n"

BAG_SVG = '<svg class="bag-svg" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="3" width="8" height="8" rx="1" fill="#5f6368"/></svg>'
INFO_SVG = '<svg class="info-svg" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="#5f6368"/></svg>'


def make_live_card(
    cid,
    airline,
    dep,
    arr,
    dur,
    stops,
    price,
    aircraft="",
    fn="",
    layover="",
    long_dba=False,
    route="SFO–ORD",
    trip_label="round trip",
    emissions_kg="211 kg CO2e",
    emissions_pct="-7% emissions",
    price_display=None,
    multileg=False,
    selected_summary=False,
):
    layover_html = (
        f'<div class="sSHqwe tPgKwe ogfYpf">{layover}</div>'
        if layover
        else '<div class="sSHqwe tPgKwe ogfYpf"></div>'
    )
    stop_aria = 'aria-label="Nonstop flight."' if stops == "Nonstop" else ""
    display_airline = "SkyWest DBA United Express" if long_dba else airline
    orig, dest = route.split("–")
    orig_full = AIRPORT_NAMES.get(orig, f"{orig} Airport")
    dest_full = AIRPORT_NAMES.get(dest, f"{dest} Airport")
    price_text = price_display or f"${price}"
    selected_attr = ' data-selected-flight="true"' if selected_summary else ""
    change_btn = '<button type="button" class="change-flight-btn">Change flight</button>' if selected_summary else ""
    multileg_attr = ' data-multileg="true"' if multileg else ""
    return f"""
      <li class="pIav2d" id="{cid}" data-airline="{airline}" data-aircraft="{aircraft}" data-fn="{fn}" data-price="{price}" data-stops="{stops}" data-dep="{dep}" data-dur="{dur}" data-route="{route}"{multileg_attr}{selected_attr}>
        <div class="gQ6yfe m7VU8c">
          <div class="JMc5Xc" role="link" tabindex="0" onclick="window.__linkClickedCount++" aria-label="From {price} US dollars {trip_label} total. {stops} flight with {display_airline}. Leaves {orig_full} at {dep} and arrives at {dest_full} at {arr}. Total duration {dur}. Select flight"></div>
          <div class="yR1fYc">
            <div class="OgQvJf nKlB3b">
              <div class="x8klId logo-col"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' rx='4' fill='%231a73e8'/%3E%3C/svg%3E" width="28" height="28" alt="{airline}" /></div>
              <div class="Ir0Voe">
                <div class="zxVSec YMlIz tPgKwe ogfYpf"><span class="mv1WYe">{dep}\u00a0–\u00a0{arr}</span></div>
                <div class="sSHqwe tPgKwe ogfYpf"><span>{display_airline}</span></div>
              </div>
              <div class="Ak5kof">
                <div class="gvkrdb AdWm1c tPgKwe ogfYpf" aria-label="Total duration {dur}.">{dur}</div>
                <span aria-hidden="true" class="PTuQse sSHqwe tPgKwe ogfYpf"><span>{orig}</span><span style="display:none">{orig_full}</span>–<span>{dest}</span><span style="display:none">{dest_full}</span></span>
              </div>
              <div class="BbR8Ec">
                <div class="EfT7Ae AdWm1c tPgKwe"><span class="ogfYpf" {stop_aria}>{stops}</span></div>
                {layover_html}
              </div>
              <div class="y0NSEe V1iAHe tPgKwe ogfYpf"><div class="NZRfve"><div>{emissions_kg}</div><div class="emiss-pill-row"><span class="emiss-pill">{emissions_pct}</span>{INFO_SVG}</div></div></div>
              <div class="U3gSDe"><div class="price-top-row"><span class="baggage-icons" data-baggage="true">1{BAG_SVG}0{BAG_SVG}</span><div class="BVAVmf"><span class="price">{price_text}</span></div></div><div class="N872Rd muted">{trip_label}</div>{change_btn}</div>
            </div>
            <div class="mobile-card-body">
              <div class="x8klId mob-logo"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='26' height='26'%3E%3Crect width='26' height='26' rx='4' fill='%231a73e8'/%3E%3C/svg%3E" width="26" height="26" alt="{airline}" /></div>
              <div class="mob-cols">
                <div class="mob-row1">
                  <span class="wtdjmc">{dep}</span>
                  <span class="mob-arrow">→</span>
                  <span class="XWcVob">{arr}</span>
                  <span class="baggage-icons" data-baggage="true">1{BAG_SVG}0{BAG_SVG}</span>
                  <span class="BVAVmf"><span class="price">{price_text}</span></span>
                </div>
                <div class="mob-row2">
                  <span class="G2WY5c">{orig}</span>
                  <span class="c8rWCd">{dest}</span>
                  <span class="N872Rd muted">{trip_label}</span>
                </div>
                <div class="gKm0ye">
                  <span class="hF6lYb">{stops} · {dur}</span>
                  <span class="TEWJFb"><span class="emiss-pill">{emissions_pct}</span>{INFO_SVG}</span>
                </div>
              </div>
            </div>
          </div>
          <div class="vJccne trZjtf"><button class="chev-btn" aria-expanded="false" onclick="toggleCard('{cid}')">▾</button></div>
          <div class="m9ravf" jsname="XxAJue"></div>
        </div>
      </li>
    """


NYC_MIA_CARDS_HTML = (
    make_live_card("card-nyc-aa", "American", "7:49\u202fAM", "11:08\u202fAM", "3 hr 19 min", "Nonstop", "533", "Boeing 737-800", "AA\u00a01520", route="LGA–MIA", emissions_kg="223 kg CO\u2082e")
    + make_live_card("card-nyc-dl", "Delta", "2:50\u202fPM", "6:17\u202fPM", "3 hr 27 min", "Nonstop", "533", "Airbus A321neo", "DL\u00a0882", route="LGA–MIA")
    + make_live_card("card-nyc-ua", "United", "8:20\u202fAM", "11:43\u202fAM", "3 hr 23 min", "Nonstop", "556", "Airbus A321neo", "UA\u00a01944", route="EWR–MIA")
    + make_live_card("card-nyc-b6", "JetBlue", "10:15\u202fAM", "2:45\u202fPM", "3 hr 20 min", "1 stop", "418", "Airbus A320", "B6\u00a0411", layover="1 hr 10 min MCO", route="JFK–MIA")
)

MIA_NYC_CARDS_HTML = (
    make_live_card("card-mia-ua", "United", "1:10\u202fPM", "4:25\u202fPM", "3 hr 15 min", "Nonstop", "492", "Airbus A319", "UA\u00a02101", route="MIA–EWR")
    + make_live_card("card-mia-aa", "American", "3:05\u202fPM", "6:15\u202fPM", "3 hr 10 min", "Nonstop", "480", "Boeing 737 MAX 8", "AA\u00a0912", route="MIA–LGA")
)

SELECTED_OUTBOUND_HTML = make_live_card(
    "card-selected-outbound",
    "United",
    "12:30\u202fAM",
    "6:59\u202fAM",
    "4 hr 29 min",
    "Nonstop",
    "548",
    "Airbus A321neo",
    "UA\u00a02847",
    route="SFO–ORD",
    selected_summary=True,
)


MOCK_HTML = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Google Flights High-Fidelity E2E Suite (v2.0.3 F12)</title>
  <style>
    body {{ font-family: Roboto, Arial, sans-serif; font-size: 14px; line-height: 20px; background: #fff; color: #202124; margin: 20px auto 120px; max-width: 1024px; padding: 0 12px; }}
    .trip-controls {{ display: flex; gap: 10px; margin-bottom: 10px; font-size: 13px; }}
    .trip-controls select {{ padding: 6px 10px; border: 1px solid #dadce0; border-radius: 6px; background: #fff; }}
    .search-bar {{ display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }}
    .search-bar input {{ padding: 8px 12px; border: 1px solid #dadce0; border-radius: 8px; font-size: 14px; }}
    .date-box {{ display: inline-flex; align-items: center; border: 1px solid #dadce0; border-radius: 8px; padding: 2px 4px; }}
    .date-box input {{ border: none; outline: none; width: 130px; }}
    .date-box button {{ border: none; background: transparent; cursor: pointer; padding: 4px 6px; font-size: 14px; }}
    .native-filters {{ display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px; }}
    .native-filters select, .native-filters button {{ padding: 6px 12px; border: 1px solid #dadce0; border-radius: 8px; background: #fff; cursor: pointer; font-size: 13px; }}
    #active-chips-row {{ display: none; padding: 8px 12px; margin-bottom: 10px; background: #e8f0fe; border-radius: 8px; font-size: 13px; color: #1967d2; }}
    #price-graph-panel {{ display: none; height: 180px; margin-bottom: 14px; border: 1px solid #dadce0; border-radius: 8px; background: #f8f9fa; align-items: center; justify-content: center; color: #5f6368; font-size: 14px; }}
    #assist-banner {{ display: none; font-size: 12px; color: #5f6368; margin: 6px 0 10px; line-height: 1.6; }}
    #price-insight-banner {{ display: none; margin-top: 14px; padding: 14px 18px; border: 1px solid #e8eaed; border-radius: 8px; background: #f8f9fa; font-size: 13px; }}
    /* Mirror live Google Flights .ZGEB9c dialog: z-index: 7 (< filter bar z-index: 30!) opened via .iWO5td/.open class! */
    #date-dialog.ZGEB9c {{ position: fixed; bottom: 12px; left: 50%; transform: translateX(-50%); width: 520px; height: 260px; background: #fff; border: 1px solid #dadce0; border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,0.22); z-index: 7; padding: 16px; display: none; flex-direction: column; justify-content: space-between; }}
    #date-dialog.ZGEB9c.iWO5td {{ display: flex; }}
    .tabs {{ display: flex; gap: 8px; margin-bottom: 14px; }}
    .tabs button {{ padding: 8px 16px; border-radius: 8px; border: 1px solid #dadce0; background: #fff; cursor: pointer; font-weight: 600; }}
    .tabs button.active {{ background: #e8f0fe; border-color: #1a73e8; color: #1967d2; }}
    .section-header {{ display: flex; justify-content: space-between; align-items: center; }}
    h3 {{ font-size: 18px; margin: 14px 0 8px; }}
    ul.Rk10dc {{ list-style: none; padding: 0; margin: 0 0 16px; }}
    li.pIav2d .gQ6yfe {{ position: relative; border: 1px solid #dadce0; background: #fff; }}
    li.pIav2d:not(:last-child) .m7VU8c {{ margin-bottom: -1px; }}
    li.pIav2d:first-child .m7VU8c {{ border-radius: 8px 8px 0 0; }}
    li.pIav2d:last-child .m7VU8c {{ border-radius: 0 0 8px 8px; }}
    li.pIav2d .W6QfXd {{ border-radius: 8px; margin: 8px 0; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }}
    .JMc5Xc {{ position: absolute; inset: 0; z-index: 1; cursor: pointer; }}
    .yR1fYc {{ position: relative; z-index: 2; padding: 16px 72px 16px 20px; min-height: 44px; pointer-events: none; font-size: 14px; }}
    .OgQvJf.nKlB3b {{ display: flex; align-items: center; width: 100%; }}
    .mobile-card-body {{ display: none; }}
    .x8klId {{ width: 44px; flex-shrink: 0; display: flex; align-items: center; }}
    /* Realistic narrower live Google Flights column widths */
    .Ir0Voe {{ flex: 0 0 33%; min-width: 215px; max-width: 270px; display: flex; flex-direction: column; gap: 3px; }}
    .zxVSec {{ height: 20px; line-height: 20px; font-weight: 500; }}
    .Ir0Voe .sSHqwe {{ height: 16px; line-height: 16px; font-size: 12px; color: #5f6368; }}
    .Ak5kof {{ flex: 1 1 92px; min-width: 88px; display: flex; flex-direction: column; gap: 3px; }}
    .gvkrdb {{ height: 20px; line-height: 20px; }}
    .PTuQse {{ font-size: 12px; color: #5f6368; }}
    .BbR8Ec {{ flex: 1 1 92px; min-width: 86px; display: flex; flex-direction: column; gap: 3px; }}
    .EfT7Ae {{ height: 20px; line-height: 20px; }}
    .BbR8Ec .sSHqwe {{ font-size: 12px; color: #5f6368; }}
    .y0NSEe {{ flex: 1 1 130px; min-width: 118px; font-size: 12.5px; }}
    .emiss-pill-row {{ display: inline-flex; align-items: center; gap: 4px; margin-top: 2px; }}
    .emiss-pill {{ background: #e6f4ea; color: #137333; padding: 1px 5px; border-radius: 4px; font-size: 11px; }}
    .U3gSDe {{ flex: 0 0 132px; text-align: right; display: flex; flex-direction: column; align-items: flex-end; }}
    .price-top-row {{ display: inline-flex; align-items: center; gap: 6px; }}
    .baggage-icons {{ display: inline-flex; align-items: center; gap: 2px; font-size: 11px; color: #5f6368; }}
    .muted {{ color: #5f6368; font-size: 12px; }}
    .price {{ font-weight: 700; color: #137333; font-size: 15px; }}
    .vJccne {{ position: absolute; top: 17px; right: 16px; z-index: 5; width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; }}
    .chev-btn {{ border: 1px solid #dadce0; border-radius: 999px; background: #fff; width: 36px; height: 36px; cursor: pointer; }}
    .fBultf.kvnVYc.Q7Ypyb {{ display: flex; align-items: center; gap: 12px; width: 100%; }}
    .S90skc {{ font-weight: 600; font-size: 15px; white-space: nowrap; }}
    .rarCGf {{ display: flex; align-items: center; gap: 14px; margin-left: auto; }}
    .XWuBZb {{ text-align: right; min-width: 72px; }}
    .m9ravf {{ position: relative; z-index: 2; height: fit-content; }}
    .m9ravf:not(:empty) {{ border-top: 1px solid #eceff1; padding: 14px 20px; background: #fafbfc; }}
    .c257Jb {{ display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px dashed #e8eaed; }}
    .c257Jb:last-child {{ border-bottom: none; }}
    .leg-main {{ flex: 1; }}
    .L5Okte {{ width: 240px; flex-shrink: 0; }}
    .MX5RWe {{ display: flex; flex-wrap: wrap; gap: 8px; font-size: 13px; color: #5f6368; margin-top: 6px; }}
    .often-delayed {{ font-size: 12px; color: #b06000; margin-top: 4px; }}
    .layover-row {{ padding: 6px 10px; margin: 4px 0; background: #f1f3f4; border-radius: 6px; font-size: 12px; color: #3c4043; }}
    .select-btn {{ padding: 6px 14px; border-radius: 999px; border: 1px solid #1a73e8; background: #fff; color: #1a73e8; cursor: pointer; font-weight: 600; pointer-events: auto; }}
    .change-flight-btn {{ margin-top: 4px; padding: 2px 8px; border-radius: 6px; border: 1px solid #dadce0; background: #fff; font-size: 11px; pointer-events: auto; }}
    ul.elO9Ce {{ list-style: none; padding: 0; margin: 0; font-size: 12px; color: #5f6368; }}
    li.ZVk93d {{ border: 1px solid #dadce0; border-radius: 0 0 8px 8px; padding: 12px; text-align: center; background: #fff; }}
    #selected-outbound-wrap {{ display: none; margin-bottom: 12px; }}

    /* Live Google Flights @media (max-width: 840px) mobile markup switch */
    @media (max-width: 840px) {{
      body {{ margin: 12px auto 120px; padding: 0 8px; }}
      .yR1fYc {{ padding: 16px 48px 14px 14px; min-height: 58px; }}
      .OgQvJf.nKlB3b {{ display: none; }}
      .mobile-card-body {{ display: flex; align-items: flex-start; gap: 10px; width: 100%; }}
      .mob-logo {{ width: 32px; padding-top: 2px; }}
      .mob-cols {{ flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }}
      .mob-row1 {{ display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500; line-height: 16px; }}
      .mob-row1 .BVAVmf {{ margin-left: auto; }}
      .mob-row2 {{ display: flex; align-items: center; gap: 40px; font-size: 11.5px; color: #5f6368; line-height: 15px; }}
      .mob-row2 .N872Rd {{ margin-left: auto; }}
      .gKm0ye {{ display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: #5f6368; line-height: 15px; margin-top: 4px; }}
      .vJccne {{ right: 8px; width: 32px; height: 32px; }}
      .chev-btn {{ width: 30px; height: 30px; }}
      .c257Jb {{ flex-direction: column; gap: 8px; }}
      .L5Okte {{ width: 100%; }}
    }}
  </style>
</head>
<body>
  <div class="trip-controls">
    <select id="trip-type-select" aria-label="Trip type" onchange="changeTripType(this.value)">
      <option value="round trip" selected>Round trip</option>
      <option value="one way">One way</option>
    </select>
    <select id="cabin-select" aria-label="Cabin class" onchange="changeCabin(this.value)">
      <option value="Economy" selected>Economy</option>
      <option value="Business">Business</option>
    </select>
  </div>

  <div class="search-bar">
    <input id="origin-input" type="text" value="San Francisco SFO" aria-label="Where from?" />
    <button id="swap-btn" type="button" aria-label="Swap origin and destination" onclick="swapAirports()">⇄</button>
    <input id="dest-input" type="text" value="Chicago ORD" aria-label="Where to?" />
    <div class="date-box">
      <input id="departure-date-input" type="text" value="Sun, Dec 20" aria-label="Departure" onclick="openDateDialog()" onkeydown="onDateKeyDown(event)" />
      <button id="dep-prev-btn" type="button" aria-label="Previous day" onclick="stepDepartureDate(-1)">&lt;</button>
      <button id="dep-next-btn" type="button" aria-label="Next day" onclick="stepDepartureDate(1)">&gt;</button>
    </div>
    <input id="return-date-input" type="text" value="Sun, Dec 27" aria-label="Return" />
  </div>

  <div class="native-filters">
    <select id="native-stops-filter" aria-label="Stops" onchange="applyNativeFilters()">
      <option value="any">Stops: Any</option>
      <option value="nonstop">Nonstop only</option>
    </select>
    <select id="native-airline-filter" aria-label="Airlines" onchange="applyNativeFilters()">
      <option value="any">Airlines: All</option>
      <option value="United">United only</option>
      <option value="American">American only</option>
    </select>
    <select id="native-price-filter" aria-label="Price" onchange="applyNativeFilters()">
      <option value="any">Price: Any</option>
      <option value="540">Under $540</option>
    </select>
    <button id="price-graph-btn" type="button" onclick="togglePriceGraph()">Price graph</button>
    <select id="native-sort-select" aria-label="Sort by" onchange="applyNativeSort(this.value)">
      <option value="top">Sorted by top flights</option>
      <option value="price">Price</option>
      <option value="dep">Departure time</option>
    </select>
  </div>
  <div id="active-chips-row">Active Google Flights filter applied · <button type="button" id="clear-native-filters" onclick="clearNativeFilters()">Clear</button></div>
  <div id="price-graph-panel">Interactive Price Graph (180px shift above flight list)</div>

  <div id="date-dialog" class="ZGEB9c" role="dialog" aria-modal="true" aria-label="Select dates">
    <div id="calendar-grid">
      <button type="button" class="cal-day" onclick="pickDate('Sun, Dec 20')">Dec 20</button>
      <button type="button" class="cal-day" onclick="pickDate('Mon, Dec 21')">Dec 21</button>
    </div>
    <div style="display:flex; justify-content:center;">
      <button type="button" id="date-done-btn" onclick="closeDateDialog()" style="padding:8px 24px; border-radius:999px; background:#1a73e8; color:#fff; border:none; cursor:pointer;">Done</button>
    </div>
  </div>

  <div class="tabs">
    <button id="tab-best" class="active" onclick="switchTab('best')">Best</button>
    <button id="tab-cheapest" onclick="switchTab('cheapest')">Cheapest</button>
  </div>

  <div role="main">
    <div id="selected-outbound-wrap">
      <h4>Selected departing flight</h4>
      <ul class="Rk10dc" id="selected-outbound-list"></ul>
    </div>

    <div role="tabpanel" id="panel-best" jsname="rjZo3">
      <div jsname="IWWDBc">
        <div class="section-header"><h3 id="top-heading">Top departing flights</h3></div>
        <div id="assist-banner">Ranked based on price and convenience · Prices include required taxes + fees for 1 adult. Optional charges and bag fees may apply.<br/>Passenger assistance info.</div>
        <ul class="Rk10dc" role="list" id="top-list">
          {make_live_card("card-top-ua-midnight", "United", "12:30\u202fAM", "6:59\u202fAM", "4 hr 29 min", "Nonstop", "638", "Airbus A321neo", "UA\u00a02847")}
          {make_live_card("card-top-ua", "United", "5:00\u202fAM", "11:28\u202fAM", "4 hr 28 min", "Nonstop", "789", "Airbus A321neo", "UA\u00a01248", price_display="$789")}
          {make_live_card("card-top-ua-787", "United", "7:00\u202fAM", "1:25\u202fPM", "4 hr 25 min", "Nonstop", "590", "Boeing 787-9", "UA\u00a0240")}
          {make_live_card("card-top-aa", "American", "6:11\u202fAM", "12:30\u202fPM", "4 hr 19 min", "Nonstop", "547", "Boeing 737-800", "AA\u00a02614", emissions_kg="223 kg CO\u2082e")}
          {make_live_card("card-top-zg", "ZIPAIR", "11:00\u202fAM", "5:20\u202fPM", "4 hr 20 min", "Nonstop", "610", "Boeing 787-8", "ZG\u00a029")}
        </ul>
        <div id="price-insight-banner">Prices are currently <strong>typical</strong> for your trip</div>
      </div>

      <div jsname="YdtKid" id="other-section">
        <h3>Other departing flights</h3>
        <ul class="Rk10dc" role="list" id="other-list">
          {make_live_card("card-other-ua-mixed", "United", "9:00\u202fAM", "5:00\u202fPM", "5 hr 5 min", "1 stop", "412", "Embraer 175", "UA\u00a05432", "55 min DEN", long_dba=True, multileg=True)}
          {make_live_card("card-other-dl", "Delta", "10:00\u202fAM", "4:25\u202fPM", "4 hr 25 min", "Nonstop", "499", "Airbus A321neo", "DL\u00a0882")}
          {make_live_card("card-other-wn", "Southwest", "12:00\u202fPM", "6:20\u202fPM", "4 hr 20 min", "1 stop", "175", "Boeing 737-800", "WN\u00a0411", "1 hr 40 min PHX", price_display="175 €")}
          <li class="ZVk93d" id="view-more-li">
            <button id="view-more-btn" onclick="loadMoreFlights()">View more flights</button>
          </li>
        </ul>
      </div>
    </div>

    <div role="tabpanel" id="panel-cheapest" style="display: none;">
      <div jsname="IWWDBc">
        <h3>Top departing flights (Cheapest)</h3>
        <ul class="Rk10dc" role="list" id="cheapest-list">
          {make_live_card("card-cheap-f9", "Frontier", "6:15\u202fAM", "11:30\u202fPM", "15 hr 15 min", "1 stop", "290", "Airbus A320neo", "F9\u00a0912", "5 hr 52 min DEN")}
          {make_live_card("card-cheap-as", "Alaska", "7:00\u202fAM", "1:15\u202fPM", "4 hr 15 min", "Nonstop", "340", "Boeing 737 MAX 9", "AS\u00a0118")}
        </ul>
      </div>
    </div>
  </div>

  <script>
    window.__linkClickedCount = 0;
    const NYC_MIA_HTML = {json.dumps(NYC_MIA_CARDS_HTML)};
    const MIA_NYC_HTML = {json.dumps(MIA_NYC_CARDS_HTML)};
    const SELECTED_OUTBOUND_HTML = {json.dumps(SELECTED_OUTBOUND_HTML)};
    const NYC_TFS_B64 = {json.dumps(_NYC_TFS_B64)};
    const MIA_TFS_B64 = {json.dumps(_MIA_TFS_B64)};

    function AF_initDataCallback(cfg) {{ window.__ssrLoaded = true; }}
    AF_initDataCallback({{key: 'ds:1', hash: '2', data:{SSR_DATA_JSON}, sideChannel: {{tags: ['a', 'b']}}}});

    function toggleCard(id) {{
      const card = document.getElementById(id);
      const inner = card.querySelector('.gQ6yfe');
      const btn = card.querySelector('.chev-btn');
      const isExpanded = btn.getAttribute('aria-expanded') === 'true';

      if (!isExpanded) {{
        inner.classList.remove('m7VU8c');
        inner.classList.add('W6QfXd');
        btn.setAttribute('aria-expanded', 'true');
        btn.textContent = '▴';
        const header = inner.querySelector('.yR1fYc');
        if (header) header.dataset.origHtml = header.dataset.origHtml || header.innerHTML;
        if (header) {{
          header.innerHTML = `
            <div class="fBultf kvnVYc Q7Ypyb">
              <div class="x8klId logo-col"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' rx='4' fill='%231a73e8'/%3E%3C/svg%3E" width="28" height="28" alt="${{card.dataset.airline}}" /></div>
              <div class="S90skc">Departure · Sun, Dec 20</div>
              <div class="rarCGf">
                <div class="y0NSEe axwZ3c"><div class="NZRfve"><div>212 kg CO2e</div><div class="emiss-pill-row"><span class="emiss-pill">-26% emissions</span></div></div></div>
                <div jsname="j4zbVc"><button type="button" class="select-btn" onclick="selectDepartingFlight()">Select flight</button></div>
                <div class="XWuBZb"><div class="BVAVmf"><span class="price">$${{card.dataset.price}}</span></div><div class="muted">round trip</div></div>
              </div>
            </div>`;
        }}

        const details = inner.querySelector('.m9ravf');
        if (details && details.children.length === 0) {{
          if (card.dataset.multileg === 'true') {{
            details.innerHTML = `
              <div class="c257Jb">
                <div class="leg-main">
                  <div>9:00\u202fAM · San Francisco International Airport\u00a0(SFO)</div>
                  <div class="muted">Travel time: 2 hr 35 min</div>
                  <div>12:35\u202fPM · Denver International Airport\u00a0(DEN)</div>
                  <div class="MX5RWe"><span>United</span><span>Economy</span><span>Embraer 175</span><span>UA\u00a05432</span><span>Operated by SkyWest DBA United Express</span></div>
                  <div class="often-delayed">Often delayed by 30+ min</div>
                </div>
                <div class="L5Okte">
                  <ul role="list" class="elO9Ce">
                    <li class="WtSsrd">Average legroom (30 in)</li>
                    <li class="WtSsrd">Free ultra fast Wi-Fi</li>
                    <li class="WtSsrd">In-seat power & USB outlets</li>
                  </ul>
                </div>
              </div>
              <div class="layover-row">55 min layover · Denver (DEN)</div>
              <div class="c257Jb">
                <div class="leg-main">
                  <div>1:30\u202fPM · Denver International Airport\u00a0(DEN)</div>
                  <div class="muted">Travel time: 2 hr 30 min</div>
                  <div>5:00\u202fPM · Chicago O'Hare International Airport\u00a0(ORD)</div>
                  <div class="MX5RWe"><span>United</span><span>Economy</span><span>Boeing 787-9</span><span>UA\u00a0240</span></div>
                </div>
                <div class="L5Okte">
                  <ul role="list" class="elO9Ce">
                    <li class="WtSsrd">Average legroom (31 in)</li>
                    <li class="WtSsrd">Wi-Fi for a fee</li>
                    <li class="WtSsrd">On-demand video</li>
                  </ul>
                </div>
              </div>
            `;
          }} else {{
            details.innerHTML = `
              <div class="c257Jb">
                <div class="leg-main">
                  <div>${{card.dataset.dep}} · San Francisco International Airport\u00a0(SFO)</div>
                  <div class="muted">Travel time: ${{card.dataset.dur}}</div>
                  <div>11:28\u202fAM · Chicago O'Hare International Airport\u00a0(ORD)</div>
                  <div class="MX5RWe"><span>${{card.dataset.airline}}</span><span>Economy</span><span>${{card.dataset.aircraft}}</span><span>${{card.dataset.fn}}</span></div>
                </div>
                <div class="L5Okte">
                  <ul role="list" class="elO9Ce">
                    <li class="WtSsrd">Average legroom (30 in)</li>
                    <li class="WtSsrd">Free ultra fast Wi-Fi</li>
                    <li class="WtSsrd">In-seat power & USB outlets</li>
                  </ul>
                </div>
              </div>
            `;
          }}
        }}
        if (details) details.style.display = '';
      }} else {{
        inner.classList.remove('W6QfXd');
        inner.classList.add('m7VU8c');
        btn.setAttribute('aria-expanded', 'false');
        btn.textContent = '▾';
        const header = inner.querySelector('.yR1fYc');
        if (header && header.dataset.origHtml) header.innerHTML = header.dataset.origHtml;
        const details = inner.querySelector('.m9ravf');
        if (details) details.style.display = 'none';
      }}
    }}

    function sendAsyncXhrBatch(queryTag) {{
      setTimeout(() => {{
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults&tag=' + queryTag, true);
        xhr.send('f.req=' + queryTag);
      }}, 350);
    }}

    function stepDepartureDate(delta) {{
      const inp = document.getElementById('departure-date-input');
      inp.value = delta > 0 ? 'Wed, Dec 23' : 'Sat, Dec 19';
      inp.focus();
      document.getElementById('origin-input').value = 'New York';
      document.getElementById('dest-input').value = 'Miami MIA';
      document.getElementById('assist-banner').style.display = 'block';
      document.getElementById('price-insight-banner').style.display = 'block';
      document.getElementById('other-section').style.display = 'none';
      document.getElementById('selected-outbound-wrap').style.display = 'none';
      document.getElementById('top-heading').textContent = 'Top departing flights';
      document.getElementById('top-list').innerHTML = NYC_MIA_HTML;
      history.replaceState({{}}, '', '/travel/flights/search?tfs=' + NYC_TFS_B64 + '&hl=en&curr=USD');
      // Fire async XHR batchexecute AFTER DOM renders so extension upgrades ~51%* -> ~94%!
      sendAsyncXhrBatch('nyc_mia');
    }}

    function onDateKeyDown(ev) {{
      if (ev.key === 'Enter') {{
        const inp = document.getElementById('departure-date-input');
        inp.focus();
        document.getElementById('top-list').innerHTML = NYC_MIA_HTML;
        history.replaceState({{}}, '', '/travel/flights/search?tfs=' + NYC_TFS_B64 + '&hl=en&curr=USD');
      }}
    }}

    function swapAirports() {{
      const o = document.getElementById('origin-input');
      const d = document.getElementById('dest-input');
      const tmp = o.value;
      o.value = d.value;
      d.value = tmp;
      o.focus();
      document.getElementById('top-list').innerHTML = MIA_NYC_HTML;
      history.replaceState({{}}, '', '/travel/flights/search?tfs=' + MIA_TFS_B64 + '&hl=en&curr=USD');
    }}

    function applyNativeFilters() {{
      const stops = document.getElementById('native-stops-filter').value;
      const airline = document.getElementById('native-airline-filter').value;
      const maxPrice = document.getElementById('native-price-filter').value;
      const anyActive = stops !== 'any' || airline !== 'any' || maxPrice !== 'any';
      document.getElementById('active-chips-row').style.display = anyActive ? 'block' : 'none';
      const cards = Array.from(document.querySelectorAll('#top-list > li.pIav2d'));
      for (const c of cards) {{
        let show = true;
        if (stops === 'nonstop' && c.dataset.stops !== 'Nonstop') show = false;
        if (airline !== 'any' && c.dataset.airline !== airline) show = false;
        if (maxPrice !== 'any' && Number(c.dataset.price) > Number(maxPrice)) show = false;
        // Mix native `hidden` attribute and native inline `style.display = 'none'` (Price filter)
        if (maxPrice !== 'any' && Number(c.dataset.price) > Number(maxPrice)) {{
          c.hidden = false;
          c.style.display = 'none';
        }} else {{
          c.style.display = '';
          c.hidden = !show;
        }}
      }}
    }}

    function clearNativeFilters() {{
      document.getElementById('native-stops-filter').value = 'any';
      document.getElementById('native-airline-filter').value = 'any';
      document.getElementById('native-price-filter').value = 'any';
      applyNativeFilters();
    }}

    function applyNativeSort(mode) {{
      const list = document.getElementById('top-list');
      const cards = Array.from(list.querySelectorAll(':scope > li.pIav2d'));
      if (mode === 'price') {{
        cards.sort((a, b) => Number(a.dataset.price) - Number(b.dataset.price));
      }} else if (mode === 'dep') {{
        cards.sort((a, b) => (a.dataset.dep || '').localeCompare(b.dataset.dep || ''));
      }} else {{
        cards.reverse();
      }}
      for (const c of cards) list.appendChild(c);
    }}

    function togglePriceGraph() {{
      const panel = document.getElementById('price-graph-panel');
      panel.style.display = panel.style.display === 'flex' ? 'none' : 'flex';
    }}

    function changeTripType(val) {{
      for (const el of document.querySelectorAll('#top-list .N872Rd')) {{
        el.textContent = val;
      }}
      document.getElementById('return-date-input').style.display = val === 'one way' ? 'none' : '';
    }}

    function changeCabin(val) {{
      document.getElementById('top-heading').textContent = val === 'Business' ? 'Top departing flights (Business)' : 'Top departing flights';
    }}

    function selectDepartingFlight() {{
      document.getElementById('top-heading').textContent = 'Returning flights';
      document.getElementById('other-section').style.display = 'none';
      const selWrap = document.getElementById('selected-outbound-wrap');
      selWrap.style.display = 'block';
      document.getElementById('selected-outbound-list').innerHTML = SELECTED_OUTBOUND_HTML;

      // Recycle existing card-top-ua IN PLACE into a Delta returning flight (ORD -> SFO)
      const c1 = document.getElementById('card-top-ua');
      const inner = c1.querySelector('.gQ6yfe');
      inner.classList.remove('W6QfXd');
      inner.classList.add('m7VU8c');
      c1.querySelector('.chev-btn').setAttribute('aria-expanded', 'false');
      c1.querySelector('.chev-btn').textContent = '▾';
      const det = inner.querySelector('.m9ravf');
      if (det) {{ det.innerHTML = ''; det.style.display = 'none'; }}
      c1.dataset.airline = 'Delta';
      c1.dataset.aircraft = 'Airbus A321neo';
      c1.dataset.price = '548';
      c1.querySelector('.JMc5Xc').setAttribute('aria-label', 'From 548 US dollars round trip total. Nonstop flight with Delta. Leaves Chicago O Hare at 3:00\u202fPM on Sunday, December 27 and arrives at San Francisco at 5:45\u202fPM on Sunday, December 27. Total duration 4 hr 45 min.');
      c1.querySelector('.yR1fYc').innerHTML = `
        <div class="OgQvJf nKlB3b">
          <div class="x8klId logo-col"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' rx='4' fill='%23d93025'/%3E%3C/svg%3E" width="28" height="28" alt="Delta" /></div>
          <div class="Ir0Voe"><div class="zxVSec"><span class="mv1WYe">3:00\u202fPM\u00a0–\u00a05:45\u202fPM</span></div><div class="sSHqwe tPgKwe ogfYpf"><span>Delta</span></div></div>
          <div class="Ak5kof"><div class="gvkrdb">4 hr 45 min</div><span aria-hidden="true" class="PTuQse sSHqwe tPgKwe ogfYpf"><span>ORD</span><span style="display:none">Chicago O'Hare</span>–<span>SFO</span><span style="display:none">San Francisco</span></span></div>
          <div class="BbR8Ec"><div class="EfT7Ae"><span class="ogfYpf" aria-label="Nonstop flight.">Nonstop</span></div></div>
          <div class="y0NSEe"><div class="NZRfve"><div>215 kg CO2e</div></div></div>
          <div class="U3gSDe"><div class="BVAVmf"><span class="price">$548</span></div><div class="N872Rd muted">round trip</div></div>
        </div>`;

      // Remove non-returning siblings except card-top-ua-787 (repurpose as United Returning ORD->SFO)
      document.getElementById('card-top-ua-midnight')?.remove();
      document.getElementById('card-top-aa')?.remove();
      document.getElementById('card-top-zg')?.remove();
      const c2 = document.getElementById('card-top-ua-787');
      if (c2) {{
        const c2Inner = c2.querySelector('.gQ6yfe');
        c2Inner.classList.remove('W6QfXd');
        c2Inner.classList.add('m7VU8c');
        c2.querySelector('.chev-btn').setAttribute('aria-expanded', 'false');
        const c2Det = c2Inner.querySelector('.m9ravf');
        if (c2Det) {{ c2Det.innerHTML = ''; c2Det.style.display = 'none'; }}
        c2.querySelector('.JMc5Xc').setAttribute('aria-label', 'From 548 US dollars round trip total. Nonstop flight with United. Leaves Chicago O Hare at 6:00\u202fPM on Sunday, December 27 and arrives at San Francisco at 8:45\u202fPM on Sunday, December 27. Total duration 4 hr 45 min.');
        c2.querySelector('.yR1fYc').innerHTML = `
          <div class="OgQvJf nKlB3b">
            <div class="x8klId logo-col"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28'%3E%3Crect width='28' height='28' rx='4' fill='%231a73e8'/%3E%3C/svg%3E" width="28" height="28" alt="United" /></div>
            <div class="Ir0Voe"><div class="zxVSec"><span class="mv1WYe">6:00\u202fPM\u00a0–\u00a08:45\u202fPM</span></div><div class="sSHqwe tPgKwe ogfYpf"><span>United</span></div></div>
            <div class="Ak5kof"><div class="gvkrdb">4 hr 45 min</div><span aria-hidden="true" class="PTuQse sSHqwe tPgKwe ogfYpf"><span>ORD</span><span style="display:none">Chicago O'Hare</span>–<span>SFO</span><span style="display:none">San Francisco</span></span></div>
            <div class="BbR8Ec"><div class="EfT7Ae"><span class="ogfYpf" aria-label="Nonstop flight.">Nonstop</span></div></div>
            <div class="y0NSEe"><div class="NZRfve"><div>210 kg CO2e</div></div></div>
            <div class="U3gSDe"><div class="BVAVmf"><span class="price">$548</span></div><div class="N872Rd muted">round trip</div></div>
          </div>`;
      }}
    }}

    function goToBookingPage() {{
      history.pushState({{}}, '', '/travel/flights/booking?tfs={_TFS_B64}');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }}

    function loadMoreFlights() {{
      const ul = document.getElementById('other-list');
      const vm = document.getElementById('view-more-li');
      const temp = document.createElement('div');
      temp.innerHTML = `{make_live_card("card-more-ha", "Hawaiian", "2:00\u202fPM", "8:20\u202fPM", "4 hr 20 min", "Nonstop", "465", "Airbus A330-200", "HA\u00a012")}`;
      ul.insertBefore(temp.firstElementChild, vm);
    }}

    function switchTab(which) {{
      document.getElementById('panel-best').style.display = which === 'best' ? '' : 'none';
      document.getElementById('panel-cheapest').style.display = which === 'cheapest' ? '' : 'none';
      document.getElementById('tab-best').classList.toggle('active', which === 'best');
      document.getElementById('tab-cheapest').classList.toggle('active', which === 'cheapest');
    }}

    function openDateDialog() {{
      document.getElementById('date-dialog').classList.add('iWO5td');
      fetch('/_/FlightsFrontendUi/data/batchexecute?rpcids=GetCalendarGraph', {{ method: 'POST', body: 'cal' }});
    }}
    function pickDate(val) {{ document.getElementById('departure-date-input').value = val; }}
    function closeDateDialog() {{
      // Simulate real >250ms Google Flights dialog close animation while focus stays in date input!
      document.getElementById('departure-date-input').focus();
      setTimeout(() => {{
        document.getElementById('date-dialog').classList.remove('iWO5td');
      }}, 260);
    }}

    setTimeout(() => {{
      fetch('/_/FlightsFrontendUi/data/batchexecute?rpcids=GetShoppingResults&tag=initial', {{ method: 'POST', body: 'q' }});
    }}, 150);
  </script>
</body>
</html>
"""

# Dedicated Trusted-Types-strict page (zero inline scripts so require-trusted-types-for 'script' is strictly enforced!)
TRUSTED_TYPES_HTML = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Google Flights Trusted Types CSP Verification</title>
  <style>
    body {{ font-family: Roboto, Arial, sans-serif; font-size: 14px; line-height: 20px; background: #fff; color: #202124; margin: 20px auto; max-width: 1024px; }}
    ul.Rk10dc {{ list-style: none; padding: 0; margin: 0; }}
    li.pIav2d .gQ6yfe {{ position: relative; border: 1px solid #dadce0; background: #fff; }}
    .yR1fYc {{ position: relative; padding: 16px 72px 16px 20px; min-height: 44px; }}
    .OgQvJf.nKlB3b {{ display: flex; align-items: center; width: 100%; }}
    .mobile-card-body {{ display: none; }}
    .x8klId {{ width: 44px; flex-shrink: 0; }}
    .Ir0Voe {{ flex: 0 0 34%; min-width: 220px; }}
    .Ak5kof, .BbR8Ec, .y0NSEe {{ flex: 1; }}
    .U3gSDe {{ width: 132px; text-align: right; }}
    .vJccne {{ position: absolute; top: 17px; right: 16px; width: 40px; height: 40px; }}
  </style>
</head>
<body>
  <div role="main">
    <div role="tabpanel" jsname="rjZo3">
      <ul class="Rk10dc" role="list">
        {make_live_card("tt-ua", "United", "8:00\u202fAM", "2:25\u202fPM", "4 hr 25 min", "Nonstop", "510", "Airbus A321neo", "UA\u00a0811")}
        {make_live_card("tt-dl", "Delta", "9:15\u202fAM", "3:40\u202fPM", "4 hr 25 min", "Nonstop", "495", "Airbus A321neo", "DL\u00a0401")}
      </ul>
    </div>
  </div>
</body>
</html>
"""


def get_overlay_state(page, card_ids):
    return page.evaluate(
        """(ids) => {
            const root = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
            const out = {};
            for (const id of ids) {
                const card = document.getElementById(id);
                const wrapper = root?.querySelector(`[data-gf-starlink-overlay-item][data-for-card="${id}"]:not([data-gf-starlink-leg-overlay])`);
                const badge = wrapper?.querySelector('[data-gf-starlink-badge]');
                const cRect = card ? card.getBoundingClientRect() : null;
                const bRect = badge ? badge.getBoundingClientRect() : null;
                const legWrappers = root ? Array.from(root.querySelectorAll(`[data-gf-starlink-leg-overlay][data-for-card="${id}"]`)) : [];
                const visibleLegs = legWrappers
                    .filter(w => getComputedStyle(w).visibility !== 'hidden')
                    .map(w => w.querySelector('[data-gf-starlink-badge]')?.shadowRoot?.querySelector('.gfs-badge')?.textContent?.trim());
                out[id] = {
                    cardExists: Boolean(card),
                    cardVisible: Boolean(card && !card.hidden && getComputedStyle(card).display !== 'none' && cRect && cRect.height > 20),
                    cardHeight: cRect ? Math.round(cRect.height) : 0,
                    badgeVisible: Boolean(wrapper && badge && getComputedStyle(wrapper).visibility !== 'hidden' && bRect && bRect.width > 10),
                    badgeText: badge?.shadowRoot?.querySelector('.gfs-badge')?.textContent?.trim() || null,
                    badgeInsideCard: Boolean(cRect && bRect && bRect.top >= cRect.top - 2 && bRect.bottom <= cRect.bottom + 2 && bRect.left >= cRect.left - 2 && bRect.right <= cRect.right + 2),
                    instanceId: badge?.__testInstanceId || null,
                    legBadges: visibleLegs,
                    foreignNodesInsideCard: card ? card.querySelectorAll('[data-gf-starlink-badge], [data-gf-starlink-slot]').length : 0,
                };
            }
            return out;
        }""",
        card_ids,
    )


def assert_zero_text_overlap(page, card_id, is_mobile=False):
    res = page.evaluate(
        """(args) => {
            const { id, isMobile } = args;
            const card = document.getElementById(id);
            const root = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
            const wrapper = root?.querySelector(`[data-gf-starlink-overlay-item][data-for-card="${id}"]:not([data-gf-starlink-leg-overlay])`);
            if (!wrapper) {
                return { wrapperExists: false, wrapperVisible: false, badgeSizeOk: false, badgeInsideCard: false, chevronCenterHit: false };
            }
            const wSt = getComputedStyle(wrapper);
            const wrapperVisible = wSt.visibility !== 'hidden' && wSt.display !== 'none' && parseFloat(wSt.opacity) > 0;
            const b = wrapper.getBoundingClientRect();
            const cRect = card.getBoundingClientRect();
            const badgeSizeOk = b.width > 10 && b.height > 10;
            const badgeInsideCard =
                b.left >= cRect.left - 2 &&
                b.right <= cRect.right + 2 &&
                b.top >= cRect.top - 2 &&
                b.bottom <= cRect.bottom + 2;
            const isVis = (el) => {
                if (!el) return false;
                let cur = el;
                while (cur && cur !== document.documentElement) {
                    const st = getComputedStyle(cur);
                    if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse' || parseFloat(st.opacity) === 0) return false;
                    cur = cur.parentElement;
                }
                return true;
            };
            const overlap = (el) => {
                if (!isVis(el)) return false;
                const r = el.getBoundingClientRect();
                if (r.width < 2 || r.height < 2) return false;
                return !(b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom);
            };
            const tightOverlap = (el) => {
                if (!isVis(el)) return false;
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                const range = document.createRange();
                let node = walker.nextNode();
                let foundText = false;
                while (node) {
                    if ((node.nodeValue || '').trim().length > 0 && isVis(node.parentElement)) {
                        foundText = true;
                        range.selectNodeContents(node);
                        const r = range.getBoundingClientRect();
                        if (r.width > 1 && r.height > 1 && !(b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom)) {
                            return true;
                        }
                    }
                    node = walker.nextNode();
                }
                return foundText ? false : overlap(el);
            };
            const chevEl = card.querySelector('.chev-btn');
            const chevRect = chevEl.getBoundingClientRect();
            const hit = (chevRect.top >= 0 && chevRect.bottom <= window.innerHeight)
                ? document.elementFromPoint(chevRect.left + chevRect.width / 2, chevRect.top + chevRect.height / 2)
                : chevEl;
            const logoEl = Array.from(card.querySelectorAll('.x8klId')).find(isVis);
            const bagEl = Array.from(card.querySelectorAll('.baggage-icons')).find(isVis);
            const common = {
                wrapperExists: true,
                wrapperVisible,
                badgeSizeOk,
                badgeInsideCard,
                badgeBox: { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) },
            };
            if (isMobile) {
                return {
                    ...common,
                    overlapsLogo: overlap(logoEl),
                    overlapsDep: tightOverlap(card.querySelector('.wtdjmc')),
                    overlapsOrig: tightOverlap(card.querySelector('.G2WY5c')),
                    overlapsArr: tightOverlap(card.querySelector('.XWcVob')),
                    overlapsDest: tightOverlap(card.querySelector('.c8rWCd')),
                    overlapsMeta: tightOverlap(card.querySelector('.hF6lYb')),
                    overlapsEmissions: tightOverlap(card.querySelector('.TEWJFb')),
                    overlapsBaggage: overlap(bagEl),
                    overlapsPrice: tightOverlap(card.querySelector('.mobile-card-body .BVAVmf')),
                    overlapsTrip: tightOverlap(card.querySelector('.mobile-card-body .N872Rd')),
                    overlapsChevron: overlap(chevEl),
                    chevronCenterHit: hit === chevEl || chevEl.contains(hit),
                };
            }
            const layoverEl = card.querySelector('.BbR8Ec .sSHqwe');
            return {
                ...common,
                overlapsLogo: overlap(logoEl),
                overlapsTime: tightOverlap(card.querySelector('span.mv1WYe')),
                overlapsAirline: tightOverlap(card.querySelector('.Ir0Voe .sSHqwe > span')),
                overlapsDuration: tightOverlap(card.querySelector('.gvkrdb')),
                overlapsRoute: tightOverlap(card.querySelector('.PTuQse')),
                overlapsStops: tightOverlap(card.querySelector('.EfT7Ae span.ogfYpf')),
                overlapsLayover: Boolean(layoverEl?.textContent?.trim()) && tightOverlap(layoverEl),
                overlapsEmissions: tightOverlap(card.querySelector('.y0NSEe .NZRfve')),
                overlapsBaggage: overlap(bagEl),
                overlapsPrice: tightOverlap(card.querySelector('.U3gSDe')),
                overlapsChevron: overlap(chevEl),
                chevronCenterHit: hit === chevEl || chevEl.contains(hit),
            };
        }""",
        {"id": card_id, "isMobile": is_mobile},
    )
    assert res["wrapperExists"], f"BADGE WRAPPER MISSING (mobile={is_mobile}) on {card_id}: {res}"
    assert res["wrapperVisible"], f"BADGE WRAPPER HIDDEN (mobile={is_mobile}) on {card_id}: {res}"
    assert res["badgeSizeOk"], f"BADGE SIZE TOO SMALL (mobile={is_mobile}) on {card_id}: {res}"
    assert res["badgeInsideCard"], f"BADGE OUTSIDE CARD BOUNDS (mobile={is_mobile}) on {card_id}: {res}"
    for key, val in res.items():
        if key.startswith("overlaps"):
            assert not val, f"GEOMETRY FAIL ({key}, mobile={is_mobile}) on {card_id}: {res}"
    assert res["chevronCenterHit"], f"Chevron center blocked on {card_id}: {res}"


def assert_expanded_zero_overlap(page, card_id):
    res = page.evaluate(
        """(id) => {
            const card = document.getElementById(id);
            const root = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
            const hdrWrap = root?.querySelector(`[data-gf-starlink-overlay-item][data-for-card="${id}"]:not([data-gf-starlink-leg-overlay])`);
            if (!hdrWrap) {
                return { wrapperExists: false, wrapperVisible: false, badgeSizeOk: false, badgeInsideCard: false, legCount: 0, hdrHits: [], legHits: [], badLegWraps: [] };
            }
            const hSt = getComputedStyle(hdrWrap);
            const wrapperVisible = hSt.visibility !== 'hidden' && hSt.display !== 'none' && parseFloat(hSt.opacity) > 0;
            const hdrBox = hdrWrap.getBoundingClientRect();
            const cRect = card.getBoundingClientRect();
            const badgeSizeOk = hdrBox.width > 10 && hdrBox.height > 10;
            const badgeInsideCard =
                hdrBox.left >= cRect.left - 2 &&
                hdrBox.right <= cRect.right + 2 &&
                hdrBox.top >= cRect.top - 2 &&
                hdrBox.bottom <= cRect.bottom + 2;
            const legWraps = Array.from(root?.querySelectorAll(`[data-gf-starlink-leg-overlay][data-for-card="${id}"]`) || [])
                .filter(w => getComputedStyle(w).visibility !== 'hidden');
            const rectsHit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
            const isVis = (el) => {
                if (!el) return false;
                let cur = el;
                while (cur && cur !== document.documentElement) {
                    const st = getComputedStyle(cur);
                    if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse' || parseFloat(st.opacity) === 0) return false;
                    cur = cur.parentElement;
                }
                return true;
            };
            const tightHit = (box, el) => {
                if (!isVis(el)) return null;
                const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                const range = document.createRange();
                let n = walker.nextNode();
                let foundText = false;
                while (n) {
                    if ((n.nodeValue || '').trim().length > 0 && isVis(n.parentElement)) {
                        foundText = true;
                        range.selectNodeContents(n);
                        const r = range.getBoundingClientRect();
                        if (r.width > 1 && r.height > 1 && rectsHit(box, r)) {
                            return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
                        }
                    }
                    n = walker.nextNode();
                }
                if (!foundText) {
                    const r = el.getBoundingClientRect();
                    if (r.width > 2 && r.height > 2 && rectsHit(box, r)) {
                        return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
                    }
                }
                return null;
            };
            const hdrHits = [];
            for (const sel of ['.x8klId', '[jsname="j4zbVc"]', '.chev-btn']) {
                const el = card.querySelector(sel);
                if (!el || !isVis(el)) continue;
                const r = el.getBoundingClientRect();
                if (r.width > 2 && r.height > 2 && rectsHit(hdrBox, r)) {
                    hdrHits.push({ sel, r: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
                }
            }
            for (const sel of ['.S90skc', '.y0NSEe .NZRfve', '.XWuBZb', '.wtdjmc', '.G2WY5c', '.XWcVob', '.c8rWCd', '.hF6lYb', '.TEWJFb']) {
                const el = card.querySelector(sel);
                const hit = tightHit(hdrBox, el);
                if (hit) hdrHits.push({ sel, r: hit });
            }
            const legs = Array.from(card.querySelectorAll('.c257Jb'));
            const legHits = [];
            const badLegWraps = [];
            for (let i = 0; i < legWraps.length; i++) {
                const lb = legWraps[i].getBoundingClientRect();
                const legEl = legs[i];
                if (!legEl) continue;
                if (!(lb.width > 10 && lb.height > 10 && lb.left >= cRect.left - 2 && lb.right <= cRect.right + 2 && lb.top >= cRect.top - 2 && lb.bottom <= cRect.bottom + 2)) {
                    badLegWraps.push({ leg: i, lb: [Math.round(lb.left), Math.round(lb.top), Math.round(lb.right), Math.round(lb.bottom)] });
                }
                for (const sel of ['.MX5RWe', '.often-delayed']) {
                    const el = legEl.querySelector(sel);
                    const hit = tightHit(lb, el);
                    if (hit) {
                        legHits.push({ leg: i, sel, lb: [Math.round(lb.left), Math.round(lb.top), Math.round(lb.right), Math.round(lb.bottom)], r: hit });
                    }
                }
                const amen = legEl.querySelector('.L5Okte');
                if (amen && isVis(amen)) {
                    const r = amen.getBoundingClientRect();
                    if (r.width > 2 && r.height > 2 && rectsHit(lb, r)) {
                        legHits.push({ leg: i, sel: '.L5Okte', lb: [Math.round(lb.left), Math.round(lb.top), Math.round(lb.right), Math.round(lb.bottom)], r: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
                    }
                }
            }
            return {
                wrapperExists: true,
                wrapperVisible,
                badgeSizeOk,
                badgeInsideCard,
                hdrBox: [Math.round(hdrBox.left), Math.round(hdrBox.top), Math.round(hdrBox.right), Math.round(hdrBox.bottom)],
                legCount: legWraps.length,
                hdrHits,
                legHits,
                badLegWraps,
            };
        }""",
        card_id,
    )
    assert res["wrapperExists"], f"EXPANDED HEADER WRAPPER MISSING on {card_id}: {res}"
    assert res["wrapperVisible"], f"EXPANDED HEADER WRAPPER HIDDEN on {card_id}: {res}"
    assert res["badgeSizeOk"], f"EXPANDED HEADER SIZE TOO SMALL on {card_id}: {res}"
    assert res["badgeInsideCard"], f"EXPANDED HEADER OUTSIDE CARD BOUNDS on {card_id}: {res}"
    assert res["badLegWraps"] == [], f"EXPANDED LEG BADGE SIZE/BOUNDS FAIL on {card_id}: {res}"
    assert res["hdrHits"] == [], f"EXPANDED HEADER OVERLAP on {card_id}: {res}"
    assert res["legHits"] == [], f"EXPANDED PER-LEG OVERLAP on {card_id}: {res}"
    return res


def click_filter(page, label_substr):
    page.evaluate(
        """(substr) => {
            const btns = Array.from(document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.querySelectorAll('button'));
            const btn = btns.find(b => b.textContent.includes(substr));
            if (!btn) throw new Error('Filter button not found: ' + substr);
            btn.click();
        }""",
        label_substr,
    )
    page.wait_for_timeout(250)


def run_suite():
    best_ids = [
        "card-top-ua-midnight",
        "card-top-ua",
        "card-top-ua-787",
        "card-top-aa",
        "card-top-zg",
        "card-other-ua-mixed",
        "card-other-dl",
        "card-other-wn",
    ]
    with tempfile.TemporaryDirectory() as user_data_dir:
        with sync_playwright() as p:
            ctx = p.chromium.launch_persistent_context(
                user_data_dir,
                channel="chromium",
                headless=True,
                args=[
                    f"--disable-extensions-except={EXT_PATH}",
                    f"--load-extension={EXT_PATH}",
                    "--no-sandbox",
                ],
                viewport={"width": 1280, "height": 940},
            )
            page = ctx.new_page()
            page_errors = []
            console_errors = []
            page.on("pageerror", lambda e: page_errors.append(str(e)))
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)

            # --- UC0: MV3 Background Service Worker Health Check (61 airlines) ---
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=10000)
            sw_health = sw.evaluate(
                """async () => {
                    const extId = chrome.runtime.id;
                    const manifest = chrome.runtime.getManifest();
                    return { extId, version: manifest.version, manifestVersion: manifest.manifest_version };
                }"""
            )
            with open(os.path.join(EXT_PATH, "manifest.json"), "r", encoding="utf-8") as mf:
                expected_version = json.load(mf)["version"]
            assert sw_health["version"] == expected_version and sw_health["manifestVersion"] == 3, f"UC0 SW health failed: {sw_health} (expected {expected_version})"

            def handle_search(route):
                url = route.request.url
                if "csp=tt" in url:
                    route.fulfill(
                        status=200,
                        headers={
                            "content-type": "text/html; charset=utf-8",
                            "content-security-policy": "require-trusted-types-for 'script'; object-src 'none'; base-uri 'self'",
                        },
                        body=TRUSTED_TYPES_HTML,
                    )
                else:
                    route.fulfill(
                        status=200,
                        headers={
                            "content-type": "text/html; charset=utf-8",
                            "content-security-policy": "script-src 'unsafe-inline' 'self'; object-src 'none'; base-uri 'self'",
                        },
                        body=MOCK_HTML,
                    )

            def handle_batch(route):
                url = route.request.url
                if "GetCalendarGraph" in url:
                    route.fulfill(status=200, content_type="text/plain", body=")]}'\n\n5\n[[1]]\n")
                elif "tag=nyc_mia" in url:
                    route.fulfill(status=200, content_type="text/plain", body=BATCH_NYC_BODY)
                else:
                    route.fulfill(status=200, content_type="text/plain", body=BATCH_INITIAL_BODY)

            page.route("https://www.google.com/travel/flights/search*", handle_search)
            page.route("https://www.google.com/_/FlightsFrontendUi/data/batchexecute*", handle_batch)

            page.goto(MOCK_URL, wait_until="load")
            page.wait_for_timeout(1200)

            # Verify SW dataset message round-trip from extension context (61 airlines)
            ext_page = ctx.new_page()
            ext_page.goto(f"chrome-extension://{sw_health['extId']}/manifest.json")
            sw_dataset = ext_page.evaluate(
                """() => new Promise((resolve) => {
                    chrome.runtime.sendMessage({ type: 'GET_STARLINK_DATASET' }, (resp) => resolve(resp));
                })"""
            )
            ext_page.close()
            assert sw_dataset and sw_dataset.get("ok"), f"UC0 GET_STARLINK_DATASET failed: {sw_dataset}"
            airline_count = len(sw_dataset["dataset"]["airlines"])
            expected_airlines = len(_LIVE_DATASET["airlines"])
            assert airline_count == expected_airlines, f"UC0 expected {expected_airlines} airlines, got {airline_count}"
            print(f"[PASS] UC0: MV3 Service Worker active (v{sw_health['version']}, GET_STARLINK_DATASET={airline_count} airlines)")

            page.evaluate("""() => {
                const root = document.querySelector('[data-gf-starlink-overlay]').shadowRoot;
                let seq = 0;
                for (const b of root.querySelectorAll('[data-gf-starlink-badge]')) {
                    b.__testInstanceId = ++seq;
                }
                window.__overlayBadgeRemovals = 0;
                const obs = new MutationObserver((muts) => {
                    for (const m of muts) {
                        for (const n of m.removedNodes) {
                            if (n instanceof Element && !n.hasAttribute('data-gf-starlink-leg-overlay')) {
                                window.__overlayBadgeRemovals += 1;
                            }
                        }
                    }
                });
                obs.observe(root, { childList: true });
            }""")

            # --- UC1-UC3: Initial load, midnight [null, 30] SSR, collapsed text traps ($789 / 223 kg CO2e / 175 €), 0 foreign nodes, 0 overlap ---
            s1 = get_overlay_state(page, best_ids + ["card-cheap-f9", "card-cheap-as"])
            for cid in best_ids:
                assert s1[cid]["badgeVisible"] and s1[cid]["badgeInsideCard"], f"UC1 failed on {cid}: {s1[cid]}"
                assert s1[cid]["foreignNodesInsideCard"] == 0, f"UC2 foreign DOM node inside {cid}"
                assert_zero_text_overlap(page, cid)
            assert not s1["card-cheap-f9"]["badgeVisible"] and not s1["card-cheap-as"]["badgeVisible"]
            # Midnight [null, 30] SSR match (UA 2847 A321neo -> exact model match, NOT fleet avg!)
            assert s1["card-top-ua-midnight"]["badgeText"] == UA_A321NEO_BADGE, f"UC1 midnight SSR mismatch: {s1['card-top-ua-midnight']}"
            _zg_row = _LIVE_DATASET["airlines"]["ZG"]["fleet"][0]
            _zg_prob = _zg_row["equipped"] / _zg_row["total"]
            _zg_badge = "Starlink 100%" if _zg_prob >= 0.995 else f"Starlink ~{_js_round(_zg_prob * 100)}%"
            assert s1["card-top-zg"]["badgeText"] == _zg_badge, f"UC1 ZG mismatch: {s1['card-top-zg']}"
            assert UA_MIXED_PCT in (s1["card-other-ua-mixed"]["badgeText"] or ""), f"UC1 mixed pct mismatch: {s1['card-other-ua-mixed']}"
            # Collapsed card text traps: $789 must NOT match B787-9, 223 kg CO2e must NOT match A220-300, 175 € must NOT match E175 100%!
            assert s1["card-top-ua"]["badgeText"] == UA_FLEET_AVG_BADGE, f"UC1 $789 trap failed: {s1['card-top-ua']}"
            assert s1["card-top-aa"]["badgeText"] == "Starlink Q1 2027", f"UC1 223 kg CO2e trap failed: {s1['card-top-aa']}"
            assert s1["card-other-wn"]["badgeText"] != "Starlink 100%", f"UC1 175 € E175 trap failed: {s1['card-other-wn']}"
            print(f"[PASS] UC1-UC3: Initial load (midnight [null,30] SSR {UA_A321NEO_BADGE}, $789/223kg/175€ traps safe, live .PTuQse spans, baggage/emissions, 0 foreign nodes, 0 overlap)")

            # --- UC9: All 4 filter modes on collapsed cards with empty .m9ravf ---
            click_filter(page, "Likely")
            sf_likely = get_overlay_state(page, best_ids)
            for keep_id in ["card-top-ua-midnight", "card-top-ua", "card-top-ua-787", "card-top-zg", "card-other-ua-mixed"]:
                assert sf_likely[keep_id]["cardVisible"] and sf_likely[keep_id]["badgeVisible"], f"UC9 Likely hid {keep_id}"
            for hide_id in ["card-top-aa", "card-other-dl", "card-other-wn"]:
                assert not sf_likely[hide_id]["cardVisible"] and not sf_likely[hide_id]["badgeVisible"], f"UC9 Likely failed to hide {hide_id}"
            bar_likely = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "Showing 5 of 8" in bar_likely, f"UC9 Likely count wrong: {bar_likely}"

            click_filter(page, "100%")
            sf_100 = get_overlay_state(page, best_ids)
            assert (sf_100["card-top-ua-midnight"]["cardVisible"] or sf_100["card-top-zg"]["cardVisible"]) and not sf_100["card-top-ua"]["cardVisible"]

            click_filter(page, "Any")
            sf_any = get_overlay_state(page, best_ids)
            assert sf_any["card-other-wn"]["cardVisible"] and not sf_any["card-top-aa"]["cardVisible"] and not sf_any["card-other-dl"]["cardVisible"]

            click_filter(page, "All")
            sf_all = get_overlay_state(page, best_ids)
            for cid in best_ids:
                assert sf_all[cid]["cardVisible"] and sf_all[cid]["badgeVisible"]
            print("[PASS] UC9: All 4 filter modes (Likely >=50%, 100%, Any >0%, All) filter collapsed cards & counts accurately")

            # --- UC4 & UC5: Single-leg AND Multi-leg Expand/Fold + Expanded Header & Per-Leg Overlap Checks ---
            page.locator("#card-top-ua .chev-btn").click()
            page.wait_for_timeout(450)
            s4 = get_overlay_state(page, best_ids)
            assert page.evaluate("() => window.__overlayBadgeRemovals") == 0, "UC4 badge dropped on expand!"
            for cid in best_ids:
                assert s4[cid]["instanceId"] == s1[cid]["instanceId"]
                assert s4[cid]["badgeVisible"] and s4[cid]["badgeInsideCard"]
                if cid != "card-top-ua":
                    assert s4[cid]["cardHeight"] == s1[cid]["cardHeight"]
            assert s4["card-top-ua"]["badgeText"] == UA_A321NEO_BADGE
            assert s4["card-top-ua"]["legBadges"] == [UA_A321NEO_BADGE]
            assert_expanded_zero_overlap(page, "card-top-ua")

            # Multi-leg expand (2 legs: SkyWest E175 100% + .often-delayed + UA B787-9)
            page.locator("#card-other-ua-mixed .chev-btn").click()
            page.wait_for_timeout(450)
            s4_multi = get_overlay_state(page, ["card-other-ua-mixed"])
            assert s4_multi["card-other-ua-mixed"]["legBadges"] == ["Starlink 100%", UA_B787_BADGE], f"UC4 multi-leg badges wrong: {s4_multi}"
            multi_geom = assert_expanded_zero_overlap(page, "card-other-ua-mixed")
            assert multi_geom["legCount"] == 2
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "e2e_v203_expanded.png"))

            # Fold both back -> cached aircraft retained, 0 drops, 0 overlap
            page.locator("#card-other-ua-mixed .chev-btn").click()
            page.locator("#card-top-ua .chev-btn").click()
            page.wait_for_timeout(450)
            s5 = get_overlay_state(page, best_ids)
            assert page.evaluate("() => window.__overlayBadgeRemovals") == 0
            for cid in best_ids:
                assert s5[cid]["instanceId"] == s1[cid]["instanceId"]
                assert_zero_text_overlap(page, cid)
            assert s5["card-top-ua"]["badgeText"] == UA_A321NEO_BADGE
            assert s5["card-top-ua"]["legBadges"] == []
            print("[PASS] UC4 & UC5: Single & multi-leg expand/fold -> 0 drops, 0px jiggle, 0 expanded header & per-leg overlap")

            # --- UC6: Multi-card expand & reverse fold ---
            page.locator("#card-top-ua .chev-btn").click()
            page.locator("#card-top-aa .chev-btn").click()
            page.wait_for_timeout(400)
            page.locator("#card-top-aa .chev-btn").click()
            page.locator("#card-top-ua .chev-btn").click()
            page.wait_for_timeout(400)
            assert page.evaluate("() => window.__overlayBadgeRemovals") == 0
            print("[PASS] UC6: Multi-card expand & reverse fold -> 0 drops")

            # --- UC7 & UC8: View more flights (while Likely filter is active!) + Tab switching Best <-> Cheapest ---
            click_filter(page, "Likely")
            page.locator("#view-more-btn").click()
            page.wait_for_timeout(450)
            s7_ha = get_overlay_state(page, ["card-more-ha"])["card-more-ha"]
            assert s7_ha["cardVisible"] and s7_ha["badgeVisible"], f"UC7 View more under Likely failed: {s7_ha}"
            assert_zero_text_overlap(page, "card-more-ha")
            click_filter(page, "All")

            page.locator("#tab-cheapest").click()
            page.wait_for_timeout(450)
            s8 = get_overlay_state(page, ["card-cheap-f9", "card-cheap-as", "card-top-ua"])
            assert s8["card-cheap-f9"]["badgeVisible"] and s8["card-cheap-as"]["badgeVisible"]
            assert not s8["card-top-ua"]["badgeVisible"]
            assert_zero_text_overlap(page, "card-cheap-f9")
            page.locator("#tab-best").click()
            page.wait_for_timeout(450)
            print("[PASS] UC7 & UC8: View more flights (under active filter) & Best <-> Cheapest tab switching clean")

            # --- UC10: Apply Likely (>=50%) and expand low-probability B787 card -> stays readable! ---
            click_filter(page, "Likely")
            page.locator("#card-top-ua-787 .chev-btn").click()
            page.wait_for_timeout(450)
            s10 = get_overlay_state(page, ["card-top-ua-787"])
            assert s10["card-top-ua-787"]["cardVisible"] and s10["card-top-ua-787"]["badgeText"] == UA_B787_BADGE
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "e2e_v203_filtered_expanded.png"))
            page.locator("#card-top-ua-787 .chev-btn").click()
            click_filter(page, "All")
            print(f"[PASS] UC10: Likely (>=50%) filter keeps expanded {UA_B787_BADGE} card readable while inspecting")

            # --- UC14, UC15 & UC16: Calendar dialog genuinely hides filter bar (z-index 7 < 30) & restores after >250ms close + Tooltip ---
            page.locator("#departure-date-input").click()
            page.wait_for_timeout(300)
            bar_hidden_open = page.evaluate("() => getComputedStyle(document.querySelector('[data-gf-starlink-filterbar]')).display === 'none'")
            assert bar_hidden_open, "UC14 FAIL: filter bar was NOT hidden while class-toggled .ZGEB9c.iWO5td dialog was open!"
            done_hit = page.evaluate("""() => {
                const doneBtn = document.getElementById('date-done-btn');
                const r = doneBtn.getBoundingClientRect();
                return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === doneBtn;
            }""")
            assert done_hit, "UC14 calendar Done button blocked!"
            page.locator(".cal-day").first.click()
            page.locator("#date-done-btn").click()
            page.wait_for_timeout(750)  # >260ms animation + late re-check
            assert page.locator("#departure-date-input").input_value() == "Sun, Dec 20"
            assert page.evaluate("() => document.activeElement?.id") == "departure-date-input"
            bar_restored = page.evaluate("() => getComputedStyle(document.querySelector('[data-gf-starlink-filterbar]')).display !== 'none'")
            assert bar_restored, "UC14 FAIL: filter bar did NOT restore after >260ms dialog close animation!"

            # Click directly on United badge -> opens tooltip with 0 leak to .JMc5Xc
            clicks_before = page.evaluate("() => window.__linkClickedCount")
            ua_box = page.evaluate("""() => {
                const root = document.querySelector('[data-gf-starlink-overlay]').shadowRoot;
                const b = root.querySelector('[data-gf-starlink-overlay-item][data-for-card="card-top-ua"] [data-gf-starlink-badge]');
                const r = b.getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            }""")
            page.mouse.click(ua_box["x"], ua_box["y"])
            page.wait_for_timeout(250)
            assert page.evaluate("() => window.__linkClickedCount") == clicks_before, "UC15 badge click leaked to .JMc5Xc!"
            tt = page.evaluate("""() => {
                const p = document.querySelector('[data-gf-starlink-tooltip]')?.shadowRoot?.querySelector('.gfs-tooltip');
                return { visible: p?.classList.contains('is-visible') || false, text: p?.textContent || '' };
            }""")
            assert tt["visible"] and UA_A321NEO_RATIO in tt["text"] and "MileagePlus" in tt["text"] and "United FleetRadar" in tt["text"], f"UC16 tooltip wrong: {tt}"
            page.mouse.click(20, 20)
            page.wait_for_timeout(150)
            assert not page.evaluate("() => document.querySelector('[data-gf-starlink-tooltip]')?.shadowRoot?.querySelector('.gfs-tooltip')?.classList.contains('is-visible') || false")
            print("[PASS] UC14-UC16: Calendar dialog genuinely hides/restores dock (>260ms close), click-to-open tooltip (0 leak), outside dismiss")

            # --- UC25: Dense 850px desktop + Mobile <=840px (760px & 412px) collapsed + expanded + filter dock zero clipping ---
            page.set_viewport_size({"width": 850, "height": 900})
            page.wait_for_timeout(450)
            for cid in ["card-top-ua-midnight", "card-other-ua-mixed", "card-top-aa"]:
                assert_zero_text_overlap(page, cid, is_mobile=False)

            for mob_w in [760, 412]:
                page.set_viewport_size({"width": mob_w, "height": 900})
                page.wait_for_timeout(500)
                for cid in ["card-top-ua-midnight", "card-top-aa", "card-other-ua-mixed"]:
                    assert_zero_text_overlap(page, cid, is_mobile=True)
                # Expand multi-leg card on mobile 412px -> verify expanded header & stacked .L5Okte per-leg 0 overlap
                if mob_w == 412:
                    page.locator("#card-other-ua-mixed .chev-btn").click()
                    page.wait_for_timeout(450)
                    mob_exp = assert_expanded_zero_overlap(page, "card-other-ua-mixed")
                    assert mob_exp["legCount"] == 2, f"UC25 412px expected 2 leg badges: {mob_exp}"
                    page.locator("#card-other-ua-mixed .chev-btn").click()
                    page.wait_for_timeout(350)
                    # Trigger genuine 0-match state at 412px (temporarily hide all 100% cards) so Reset button is genuinely visible & measure dock zero-clipping
                    page.evaluate("""() => {
                        for (const id of ['card-top-zg', 'card-more-ha', 'card-top-ua-midnight', 'card-top-ua']) {
                            const el = document.getElementById(id);
                            if (el) el.hidden = true;
                        }
                    }""")
                    page.wait_for_timeout(250)
                    click_filter(page, "100%")
                    page.wait_for_timeout(250)
                    dock_clip = page.evaluate("""() => {
                        const barRoot = document.querySelector('[data-gf-starlink-filterbar]').shadowRoot;
                        const bar = barRoot.querySelector('.gfs-bar').getBoundingClientRect();
                        const toggle = barRoot.querySelector('.gfs-toggle').getBoundingClientRect();
                        const resetBtn = Array.from(barRoot.querySelectorAll('button')).find(b => b.textContent.trim() === 'Reset');
                        const resetVisible = Boolean(resetBtn) && getComputedStyle(resetBtn).display !== 'none';
                        const resetRect = resetBtn ? resetBtn.getBoundingClientRect() : { left: -1, right: -1, width: 0, height: 0 };
                        const countText = barRoot.querySelector('.gfs-bar-right > span')?.textContent?.trim() || '';
                        const vw = window.innerWidth;
                        return {
                            vw,
                            countText,
                            barClipped: bar.left < 0 || bar.right > vw + 1,
                            toggleClipped: toggle.left < 0 || toggle.right > vw + 1,
                            resetVisible,
                            resetWidth: Math.round(resetRect.width),
                            resetLeft: Math.round(resetRect.left),
                            resetRight: Math.round(resetRect.right),
                        };
                    }""")
                    assert dock_clip["countText"].startswith("Showing 0 of "), f"UC25 412px did not reach genuine 0-match state: {dock_clip}"
                    assert dock_clip["resetVisible"], f"UC25 412px Reset button not visible on 0-match: {dock_clip}"
                    assert dock_clip["resetWidth"] > 10 and dock_clip["resetLeft"] >= 0 and dock_clip["resetRight"] <= dock_clip["vw"] + 1, f"UC25 412px Reset button clipped: {dock_clip}"
                    assert not dock_clip["barClipped"] and not dock_clip["toggleClipped"], f"UC25 412px dock clipped: {dock_clip}"
                    click_filter(page, "Reset")
                    page.evaluate("""() => {
                        for (const id of ['card-top-zg', 'card-more-ha', 'card-top-ua-midnight', 'card-top-ua']) {
                            const el = document.getElementById(id);
                            if (el) el.hidden = false;
                        }
                    }""")
                    page.wait_for_timeout(300)
                    page.screenshot(path=os.path.join(SCREENSHOT_DIR, "e2e_v203_mobile_412.png"))

            page.set_viewport_size({"width": 1280, "height": 940})
            page.wait_for_timeout(400)
            print("[PASS] UC25: Dense 850px desktop + 760px & 412px mobile (collapsed + expanded stacked amenities + 0-match Reset dock zero-clip)")

            # --- UC26: Vertical Scrolling alignment + Dark Mode (#202124) auto-theme ---
            page.evaluate("() => window.scrollTo(0, 320)")
            page.wait_for_timeout(300)
            scroll_check = page.evaluate("""() => {
                const barRect = document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.querySelector('.gfs-bar').getBoundingClientRect();
                const card = document.getElementById('card-other-ua-mixed');
                const cR = card.getBoundingClientRect();
                const wrap = document.querySelector('[data-gf-starlink-overlay]').shadowRoot.querySelector('[data-gf-starlink-overlay-item][data-for-card="card-other-ua-mixed"]:not([data-gf-starlink-leg-overlay])');
                const bR = wrap.getBoundingClientRect();
                return {
                    scrollY: window.scrollY,
                    barInViewport: barRect.bottom <= window.innerHeight + 2 && barRect.top >= 0,
                    badgeInsideCard: bR.top >= cR.top - 2 && bR.bottom <= cR.bottom + 2 && bR.left >= cR.left - 2,
                };
            }""")
            assert scroll_check["scrollY"] >= 200 and scroll_check["barInViewport"] and scroll_check["badgeInsideCard"], f"UC26 scroll check failed: {scroll_check}"
            assert_zero_text_overlap(page, "card-other-ua-mixed")
            page.evaluate("() => window.scrollTo(0, 0)")

            # Dark mode auto-theme (#202124) & restoration back to light (#fff) via bodyObserver alone (no manual resize)
            page.evaluate("""() => {
                document.body.style.background = '#202124';
                document.body.style.color = '#e8eaed';
            }""")
            page.wait_for_timeout(400)
            themes = page.evaluate("""() => ({
                overlay: document.querySelector('[data-gf-starlink-overlay]')?.getAttribute('data-theme'),
                tooltip: document.querySelector('[data-gf-starlink-tooltip]')?.getAttribute('data-theme'),
                filterBar: document.querySelector('[data-gf-starlink-filterbar]')?.getAttribute('data-theme'),
            })""")
            assert themes == {"overlay": "dark", "tooltip": "dark", "filterBar": "dark"}, f"UC26 dark theme failed: {themes}"
            page.evaluate("() => { document.body.style.background = '#fff'; document.body.style.color = '#202124'; }")
            page.wait_for_timeout(400)
            themes_light = page.evaluate("""() => ({
                overlay: document.querySelector('[data-gf-starlink-overlay]')?.getAttribute('data-theme'),
                tooltip: document.querySelector('[data-gf-starlink-tooltip]')?.getAttribute('data-theme'),
                filterBar: document.querySelector('[data-gf-starlink-filterbar]')?.getAttribute('data-theme'),
            })""")
            assert themes_light == {"overlay": "light", "tooltip": "light", "filterBar": "light"}, f"UC26 light theme restore failed: {themes_light}"
            print("[PASS] UC26: Vertical scroll alignment + Dark mode (#202124) & Light (#fff) auto-theme restoration verified")

            # --- UC11 & UC12: ACTUALLY CLICK .select-btn -> Returning Flights + Selected Outbound Summary + Recycled <li> + REAL Reset click ---
            page.locator("#card-top-ua .chev-btn").click()
            page.wait_for_timeout(350)
            page.locator("#card-top-ua .select-btn").click()
            page.wait_for_timeout(500)
            s11 = get_overlay_state(page, ["card-selected-outbound", "card-top-ua", "card-top-ua-787"])
            assert s11["card-top-ua"]["badgeText"] == "No Starlink", f"UC11 recycled <li> leaked UA badge/cache: {s11['card-top-ua']}"
            assert s11["card-selected-outbound"]["cardVisible"] and s11["card-selected-outbound"]["badgeVisible"]
            # Activate Starlink 100% -> 0 Returning matches -> selected outbound summary MUST stay visible & excluded from count!
            click_filter(page, "100%")
            s11_100 = get_overlay_state(page, ["card-selected-outbound", "card-top-ua", "card-top-ua-787"])
            assert s11_100["card-selected-outbound"]["cardVisible"], "UC11 selected outbound summary card was hidden by filter!"
            assert not s11_100["card-top-ua"]["cardVisible"] and not s11_100["card-top-ua-787"]["cardVisible"]
            ret_bar = page.evaluate("""() => {
                const sr = document.querySelector('[data-gf-starlink-filterbar]').shadowRoot;
                const rb = Array.from(sr.querySelectorAll('button')).find(b => b.textContent === 'Reset');
                return { text: sr.textContent, resetVisible: Boolean(rb && getComputedStyle(rb).display !== 'none') };
            }""")
            assert "Showing 0 of 2" in ret_bar["text"] and ret_bar["resetVisible"], f"UC11/12 0-match Returning bar wrong: {ret_bar}"
            # ACTUALLY CLICK Reset button -> restores all Returning cards and count!
            click_filter(page, "Reset")
            s12_reset = get_overlay_state(page, ["card-selected-outbound", "card-top-ua", "card-top-ua-787"])
            assert s12_reset["card-top-ua"]["cardVisible"] and s12_reset["card-top-ua-787"]["cardVisible"], f"UC12 Reset click did not restore cards: {s12_reset}"
            bar_after_reset = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "2 flights checked" in bar_after_reset, f"UC12 count after Reset wrong: {bar_after_reset}"

            # Navigate to Booking page under active 100% filter -> selected flights NEVER hidden -> Browser Back restores cleanly
            click_filter(page, "100%")
            page.evaluate("() => goToBookingPage()")
            page.wait_for_timeout(350)
            s_booking = get_overlay_state(page, ["card-selected-outbound", "card-top-ua", "card-top-ua-787"])
            assert s_booking["card-top-ua"]["cardVisible"] and s_booking["card-top-ua-787"]["cardVisible"], "UC11 Booking page hid flights!"
            page.go_back()
            page.wait_for_timeout(400)
            click_filter(page, "All")
            print("[PASS] UC11 & UC12: Real .select-btn Returning flow (selected summary exempt, recycled <li> isolated, REAL Reset click) + Booking + Back")

            def assert_no_ghost_badges(ctx_label):
                ghosts = page.evaluate("""() => {
                    const root = document.querySelector('[data-gf-starlink-overlay]').shadowRoot;
                    const bad = [];
                    for (const w of root.querySelectorAll('[data-gf-starlink-overlay-item]')) {
                        if (getComputedStyle(w).visibility === 'hidden') continue;
                        const id = w.getAttribute('data-for-card');
                        const card = id ? document.getElementById(id) : null;
                        if (!card || !document.contains(card) || card.hidden || getComputedStyle(card).display === 'none') {
                            bad.push({ id, reason: !card ? 'detached' : 'hidden' });
                            continue;
                        }
                        const cR = card.getBoundingClientRect();
                        const bR = w.getBoundingClientRect();
                        if (bR.top < cR.top - 2 || bR.bottom > cR.bottom + 2 || bR.left < cR.left - 2 || bR.right > cR.right + 2) {
                            bad.push({ id, reason: 'outside-card', cardTop: Math.round(cR.top), cardBot: Math.round(cR.bottom), badgeTop: Math.round(bR.top), badgeBot: Math.round(bR.bottom) });
                        }
                    }
                    return bad;
                }""")
                assert len(ghosts) == 0, f"{ctx_label}: ghost/drifted badges detected: {ghosts}"

            # --- UC17 & UC18: Date stepper '>' (focused input) + city-MID tfs (NYC /m/02_286 -> MIA) + live .PTuQse + async XHR batchexecute upgrade ---
            nyc_ids = ["card-nyc-aa", "card-nyc-dl", "card-nyc-ua", "card-nyc-b6"]
            page.locator("#dep-next-btn").click()
            page.wait_for_timeout(200)  # BEFORE async 350ms XHR arrives -> DOM fallback fleet average
            s17_before_xhr = get_overlay_state(page, ["card-nyc-ua"])
            assert s17_before_xhr["card-nyc-ua"]["badgeText"] == UA_FLEET_AVG_BADGE, f"UC17 pre-XHR fallback wrong: {s17_before_xhr}"
            page.wait_for_timeout(650)  # AFTER async XHR batchexecute arrives -> dynamically upgrades to exact A321neo!
            assert page.evaluate("() => document.activeElement?.id") == "departure-date-input"
            assert_no_ghost_badges("UC17-xhr")
            s17 = get_overlay_state(page, nyc_ids)
            assert s17["card-nyc-aa"]["badgeText"] == "Starlink Q1 2027", f"UC17 AA wrong: {s17['card-nyc-aa']}"
            assert s17["card-nyc-dl"]["badgeText"] == "No Starlink", f"UC17 DL wrong: {s17['card-nyc-dl']}"
            assert s17["card-nyc-ua"]["badgeText"] == UA_A321NEO_BADGE, f"UC17 async XHR city-MID upgrade failed: {s17['card-nyc-ua']}"
            assert s17["card-nyc-b6"]["badgeText"] == "No Starlink", f"UC17 B6 wrong: {s17['card-nyc-b6']}"
            for cid in nyc_ids:
                assert s17[cid]["badgeVisible"] and s17[cid]["badgeInsideCard"]
                assert_zero_text_overlap(page, cid)
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "e2e_v203_date_change_nyc_mia.png"))

            # Typing date + Enter with focus retained
            page.locator("#departure-date-input").focus()
            page.locator("#departure-date-input").fill("Thu, Dec 24")
            page.locator("#departure-date-input").press("Enter")
            page.wait_for_timeout(450)
            assert page.evaluate("() => document.activeElement?.id") == "departure-date-input"
            assert_no_ghost_badges("UC18")
            print(f"[PASS] UC17 & UC18: Date stepper + city-MID tfs (/m/02_286->MIA) + async XHR batchexecute upgrade ({UA_FLEET_AVG_BADGE}->{UA_A321NEO_BADGE}) + typing+Enter")

            # --- UC20: Native Google Flights filters (Stops, Airlines, AND Price w/ native inline display:none) + count exclusion + Starlink Reset preserves native display:none ---
            page.locator("#native-stops-filter").select_option("nonstop")
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC20-stops")
            bar_stops = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "3 flights checked" in bar_stops, f"UC20 Stops count included hidden card: {bar_stops}"

            page.locator("#native-price-filter").select_option("540")  # Hides UA ($556) via native inline style="display: none"!
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC20-price")
            bar_price = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "2 flights checked" in bar_price, f"UC20 Price count included natively hidden card: {bar_price}"
            # Apply Starlink Likely (0 of the 2 remaining cards match -> Reset appears) then click Reset -> MUST NOT clear Google's native display:none on card-nyc-ua!
            click_filter(page, "Likely")
            bar_price_0 = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "Showing 0 of 2" in bar_price_0, f"UC20 Likely under Price filter count wrong: {bar_price_0}"
            click_filter(page, "Reset")
            ua_native_display = page.evaluate("() => document.getElementById('card-nyc-ua').style.display")
            assert ua_native_display == "none", f"UC20 FAIL: Starlink Reset cleared Google's native display:none ({ua_native_display!r})!"

            page.locator("#native-airline-filter").select_option("American")
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC20-airline")
            bar_aa = page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.textContent")
            assert "1 flights checked" in bar_aa, f"UC20 Airline count wrong: {bar_aa}"

            page.locator("#clear-native-filters").click()
            page.wait_for_timeout(400)
            assert_no_ghost_badges("UC20-clear")
            print("[PASS] UC20: Native Stops/Price/Airlines filters exclude hidden cards from counts & Starlink Reset preserves native display:none")

            # --- UC21, UC22, UC23: Native Sort + Trip Type/Cabin + Price Graph 180px shift ---
            page.locator("#native-sort-select").select_option("price")
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC21-price")
            page.locator("#native-sort-select").select_option("dep")
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC21-dep")

            page.locator("#trip-type-select").select_option("one way")
            page.locator("#cabin-select").select_option("Business")
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC22")

            page.locator("#price-graph-btn").click()
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC23-open")
            page.locator("#price-graph-btn").click()
            page.wait_for_timeout(350)
            assert_no_ghost_badges("UC23-close")
            print("[PASS] UC21-UC23: Native Sort, Trip Type/Cabin, and Price Graph 180px vertical shift verified")

            # --- UC24: Wiz in-place <li> recycling via aria-label / characterData mutations WITHOUT childList replacement ---
            page.evaluate("""() => {
                const c = document.getElementById('card-nyc-ua');
                c.querySelector('.JMc5Xc').setAttribute(
                    'aria-label',
                    'From 420 US dollars one way total. Nonstop flight with Delta. Leaves Newark Liberty International Airport at 9:15\u202fAM and arrives at Miami International Airport at 12:30\u202fPM. Total duration 3 hr 15 min.'
                );
                const airlineSpan = c.querySelector('.Ir0Voe .sSHqwe > span');
                airlineSpan.firstChild.nodeValue = 'Delta';
                const timeSpan = c.querySelector('span.mv1WYe');
                timeSpan.firstChild.nodeValue = '9:15\u202fAM\u00a0–\u00a012:30\u202fPM';
            }""")
            page.wait_for_timeout(500)
            s24_wiz = get_overlay_state(page, ["card-nyc-ua"])["card-nyc-ua"]
            assert s24_wiz["badgeText"] == "No Starlink", f"UC24 Wiz in-place aria-label/characterData recycle failed: {s24_wiz}"
            print("[PASS] UC24: Wiz in-place <li> recycling via aria-label/characterData without childList replacement updated badge cleanly")

            # --- UC19: Swap airports under active Likely filter ---
            click_filter(page, "Likely")
            page.locator("#swap-btn").click()
            page.wait_for_timeout(450)
            assert page.evaluate("() => document.activeElement?.id") == "origin-input"
            assert_no_ghost_badges("UC19-swap")
            s19 = get_overlay_state(page, ["card-mia-ua", "card-mia-aa"])
            assert s19["card-mia-ua"]["cardVisible"] and not s19["card-mia-aa"]["cardVisible"]
            click_filter(page, "All")
            print("[PASS] UC19: Swap airports under active Likely filter verified")

            # --- UC13: Hide 0% badges toggle + chrome.storage.sync reload persistence (filterMode resets to 'all') ---
            click_filter(page, "Likely")
            page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.querySelector('input[type=\"checkbox\"]').click()")
            page.wait_for_timeout(300)
            page.reload(wait_until="load")
            page.wait_for_timeout(1100)
            reload_state = page.evaluate("""() => {
                const sr = document.querySelector('[data-gf-starlink-filterbar]').shadowRoot;
                const cb = sr.querySelector('input[type="checkbox"]');
                const activeBtn = sr.querySelector('button.is-active')?.textContent?.trim();
                return { hideZeroChecked: Boolean(cb?.checked), activeBtn };
            }""")
            assert reload_state["hideZeroChecked"] is True, f"UC13 Hide 0% badges did NOT persist across reload: {reload_state}"
            assert reload_state["activeBtn"] == "All flights", f"UC13 filterMode did NOT reset to 'All flights' on reload: {reload_state}"
            s13_reload = get_overlay_state(page, ["card-other-dl", "card-top-ua-midnight"])
            assert s13_reload["card-other-dl"]["cardVisible"] and not s13_reload["card-other-dl"]["badgeVisible"]
            assert s13_reload["card-top-ua-midnight"]["badgeVisible"]
            # Restore checkbox off so clean state
            page.evaluate("() => document.querySelector('[data-gf-starlink-filterbar]').shadowRoot.querySelector('input[type=\"checkbox\"]').click()")
            page.wait_for_timeout(200)
            print("[PASS] UC13: Hide 0% badges persists across reload via chrome.storage.sync while filterMode resets to All flights")

            # --- UC27: Strict Trusted Types CSP (`require-trusted-types-for 'script'`) verification ---
            page.goto(MOCK_URL + "&csp=tt", wait_until="load")
            page.wait_for_timeout(800)
            tt_state = page.evaluate("""() => {
                const hasStyle = Boolean(document.querySelector('style[data-gf-starlink-filter-style="true"]'));
                const root = document.querySelector('[data-gf-starlink-overlay]')?.shadowRoot;
                const badges = root ? Array.from(root.querySelectorAll('[data-gf-starlink-badge]')) : [];
                return { hasStyle, badgeCount: badges.length };
            }""")
            assert tt_state["hasStyle"] and tt_state["badgeCount"] == 2, f"UC27 Trusted Types CSP failed: {tt_state}"
            # Click badge to verify tooltip rendering under Trusted Types CSP
            tt_pos = page.evaluate("""() => {
                const root = document.querySelector('[data-gf-starlink-overlay]').shadowRoot;
                const r = root.querySelector('[data-gf-starlink-badge]').getBoundingClientRect();
                return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
            }""")
            page.mouse.click(tt_pos["x"], tt_pos["y"])
            page.wait_for_timeout(250)
            assert page.evaluate("() => document.querySelector('[data-gf-starlink-tooltip]')?.shadowRoot?.querySelector('.gfs-tooltip')?.classList.contains('is-visible') || false")
            print("[PASS] UC27: Strict `require-trusted-types-for 'script'` CSP verified with 0 violations")

            assert len(page_errors) == 0, f"Unexpected page errors: {page_errors}"
            assert len(console_errors) == 0, f"Unexpected console.error messages: {console_errors}"
            ctx.close()
            print("\nALL 28 HIGH-FIDELITY F12 GOOGLE FLIGHTS CHROMIUM MV3 E2E TESTS PASSED (0 console.error, 0 pageerror)!")


if __name__ == "__main__":
    run_suite()
