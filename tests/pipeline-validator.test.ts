import { describe, expect, it } from 'vitest';
import curatedRaw from '../data-pipeline/curated-airlines.json';
import { mergeAndValidateDataset } from '../data-pipeline/src/merge-and-validate.js';
import { parseUnitedFleetRadarText } from '../data-pipeline/src/sources/united-fleetradar.js';
import { parseAlaskaTrackerHtml } from '../data-pipeline/src/sources/alaska-tracker.js';
import {
  parseDoesMyFlightAirlineHtml,
  parseDoesMyFlightIndexSlugs,
  toMonotonicPatch,
} from '../data-pipeline/src/sources/doesmyflight-tracker.js';

const SAMPLE_FLEETRADAR_TEXT = `
Starlink availability by aircraft type
CRJ-550
100%
103 of 103 installed
E-175
100%
252 of 252 installed
A319
Coming soon
72 aircraft
A320
Coming soon
62 aircraft
B737
70%
230 of 329 installed
B737 MAX
38%
120 of 316 installed
A321
95%
77 of 81 installed
B757
Coming soon
61 aircraft
B767
2%
1 of 53 installed
B777
10%
9 of 94 installed
B787
4%
4 of 100 installed
Last updated: 01/05/27 at 3:02am CST
`;

const SAMPLE_ALASKA_HTML = `
<html><body>
<p>Starlink progress table updated on Jan. 15, 2027.</p>
<table>
  <tr><th>Aircraft type</th><th>Connected</th><th>Pending update</th></tr>
  <tr><td>Airbus A321-200neo</td><td>18</td><td>Update complete</td></tr>
  <tr><td>Airbus A330</td><td>24</td><td>Update complete</td></tr>
  <tr><td>Embraer 175</td><td>93</td><td>Update complete</td></tr>
  <tr><td>Boeing 737-800</td><td>5</td><td>54</td></tr>
  <tr><td>Boeing 737-8 MAX</td><td>15</td><td>5</td></tr>
  <tr><td>Boeing 737-900 ER</td><td>0</td><td>79</td></tr>
  <tr><td>Boeing 737-9 MAX</td><td>35</td><td>45</td></tr>
  <tr><td>Boeing 787 Dreamliner</td><td>0</td><td>6</td></tr>
</table>
</body></html>
`;

const SAMPLE_DMF_INDEX_HTML = `
<a href="/airlines/united-airlines">United</a>
<a href="/airlines/british-airways">BA</a>
<a href="/airlines/united-airlines">United dup</a>
`;

const SAMPLE_DMF_IB_HTML = `
<html><body>
<h1>Iberia</h1>
<div>IB / IBE · Active · Updated 02 Jan 2027</div>
<div>20 / 104</div>
<table>
  <thead><tr><th>Aircraft type</th><th>Equipped tails</th></tr></thead>
  <tbody>
    <tr><td>A321XLR</td><td>8</td></tr>
    <tr><td>A330-300</td><td>6 Confirmed (4 named and 2 more)</td></tr>
    <tr><td>A350-900</td><td>4</td></tr>
    <tr><td>A320</td><td>2</td></tr>
  </tbody>
</table>
</body></html>
`;

describe('Data pipeline scraper and guardrail validator', () => {
  it('parses United FleetRadar text accurately and merges while preserving curated ERJ-145', () => {
    const parsed = parseUnitedFleetRadarText(SAMPLE_FLEETRADAR_TEXT, '2027-01-05T10:00:00Z');
    expect(parsed).not.toBeNull();
    expect(parsed!.dataAsOf).toBe('2027-01-05');
    expect(parsed!.fleet).toHaveLength(11);
    expect(parsed!.fleetTotals.equipped).toBe(796);

    const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, [
      {
        iata: 'UA',
        dataAsOf: parsed!.dataAsOf,
        fleet: parsed!.fleet,
        fleetTotals: parsed!.fleetTotals,
      },
    ]);

    expect(warnings).toHaveLength(0);
    expect(dataset.dataAsOf).toBe('2027-01-05');
    expect(dataset.airlines['UA']!.fleetTotals!.equipped).toBe(796);
    // Preserves curated E145 exclusion not listed on FleetRadar
    expect(dataset.airlines['UA']!.fleet.some((f) => f.baseFamily === 'E145')).toBe(true);
  });

  it('rejects sudden >20% equipped count drops via regression guardrail', () => {
    const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, [
      {
        iata: 'UA',
        dataAsOf: '2026-12-14',
        fleet: [
          {
            baseFamily: 'CRJ550',
            variant: 'CRJ550',
            label: 'CRJ-550',
            equipped: 50,
            total: 103,
            status: 'installing',
          },
        ],
        fleetTotals: { equipped: 50, total: 1500 },
      },
    ]);

    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toContain('Guardrail rejected');
    // Keeps safe baseline count (774) instead of dropping to 50
    expect(dataset.airlines['UA']!.fleetTotals!.equipped).toBe(774);
  });

  it('parses Alaska/Hawaiian official tracker HTML and merges without duplicating HA A330 while preserving HA B717 & AS B737-700', () => {
    const patches = parseAlaskaTrackerHtml(SAMPLE_ALASKA_HTML, '2027-01-16T00:00:00Z');
    expect(patches).toHaveLength(2);

    const asPatch = patches.find((p) => p.iata === 'AS')!;
    const haPatch = patches.find((p) => p.iata === 'HA')!;
    expect(asPatch.dataAsOf).toBe('2027-01-15');
    expect(asPatch.fleetTotals).toEqual({ equipped: 148, total: 337 });
    expect(haPatch.fleetTotals).toEqual({ equipped: 42, total: 42 });

    const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, patches);
    expect(warnings).toHaveLength(0);
    // AS preserves curated B737-700 (0/11)
    expect(dataset.airlines['AS']!.fleetTotals).toEqual({ equipped: 148, total: 348 });
    expect(dataset.airlines['AS']!.fleet.some((f) => f.variant === 'B737-700')).toBe(true);
    // HA supersedes curated A330-200 with official A330 (no double-counting!) and preserves curated B717 (0/19) + B787 (0/4)
    expect(dataset.airlines['HA']!.fleetTotals).toEqual({ equipped: 42, total: 65 });
    expect(dataset.airlines['HA']!.fleet.filter((f) => f.baseFamily === 'A330')).toHaveLength(1);
    expect(dataset.airlines['HA']!.fleet.some((f) => f.baseFamily === 'B717')).toBe(true);
  });

  it('parses DoesMyFlightHaveStarlink index/detail HTML and applies monotonic forward-only merge safely', () => {
    expect(parseDoesMyFlightIndexSlugs(SAMPLE_DMF_INDEX_HTML)).toEqual([
      '/airlines/british-airways',
      '/airlines/united-airlines',
    ]);

    const parsedIb = parseDoesMyFlightAirlineHtml(SAMPLE_DMF_IB_HTML, '/airlines/iberia');
    expect(parsedIb).not.toBeNull();
    expect(parsedIb!.iata).toBe('IB');
    expect(parsedIb!.dataAsOf).toBe('2027-01-02');
    expect(parsedIb!.equippedTotal).toBe(20);
    expect(parsedIb!.fleetTotal).toBe(104);
    expect(parsedIb!.byAircraft.find((a) => a.rawLabel === 'A330-300')?.equipped).toBe(6);

    // Monotonic merge tests:
    // 1. IB advances A330 5 -> 6, A320 1 -> 2, fleetTotals 18/104 -> 20/104
    // 2. AF lower scraped total (145) does NOT regress curated 165 or B777 46
    // 3. SN A320ceo (5) MUST NOT leak into SN A320neo (3/5)
    // 4. VY (coming_soon, fleet: []) promotes to active with fleetTotals 10/125 and does NOT fabricate fake 100% fleet rows
    const { dataset, warnings } = mergeAndValidateDataset(curatedRaw, [
      toMonotonicPatch(parsedIb!),
      {
        iata: 'AF',
        dataAsOf: '2026-12-27',
        mode: 'monotonic',
        fleet: [
          {
            baseFamily: 'B777',
            variant: 'B777-300ER',
            label: 'Boeing 777-300ER',
            equipped: 37,
            total: 37,
            status: 'installing',
          },
        ],
        fleetTotals: { equipped: 145, total: 260 },
      },
      {
        iata: 'SN',
        dataAsOf: '2027-01-02',
        mode: 'monotonic',
        fleet: [
          {
            baseFamily: 'A320',
            subfamily: 'A320-CEO',
            variant: 'A320CEO',
            label: 'Airbus A320',
            equipped: 5,
            total: 5,
            status: 'installing',
          },
          {
            baseFamily: 'A320',
            subfamily: 'A320-NEO',
            variant: 'A320NEO',
            label: 'Airbus A320neo',
            equipped: 3,
            total: 3,
            status: 'installing',
          },
        ],
        fleetTotals: { equipped: 9, total: 46 },
      },
      {
        iata: 'VY',
        dataAsOf: '2027-02-01',
        mode: 'monotonic',
        fleet: [
          {
            baseFamily: 'A320',
            subfamily: 'A320-NEO',
            variant: 'A320NEO',
            label: 'Airbus A320neo',
            equipped: 10,
            total: 10,
            status: 'installing',
          },
        ],
        fleetTotals: { equipped: 10, total: 125 },
      },
    ]);

    expect(warnings).toHaveLength(0);
    expect(dataset.airlines['IB']!.fleetTotals).toEqual({ equipped: 20, total: 104 });
    expect(dataset.airlines['IB']!.fleet.find((f) => f.baseFamily === 'A330')!.equipped).toBe(6);
    expect(dataset.airlines['IB']!.fleet.find((f) => f.baseFamily === 'A320')!.equipped).toBe(2);

    // AF does NOT regress below curated 165 or B777 46
    expect(dataset.airlines['AF']!.fleetTotals!.equipped).toBe(165);
    expect(dataset.airlines['AF']!.fleet.find((f) => f.baseFamily === 'B777')!.equipped).toBe(46);

    // SN A320neo advances only to 3/5 and A320ceo to 5/16 (zero cross-subfamily leakage!)
    const snNeo = dataset.airlines['SN']!.fleet.find((f) => f.variant === 'A320NEO')!;
    const snCeo = dataset.airlines['SN']!.fleet.find((f) => f.variant === 'A320CEO')!;
    expect(snNeo.equipped).toBe(3);
    expect(snNeo.total).toBe(5);
    expect(snCeo.equipped).toBe(5);
    expect(snCeo.total).toBe(16);
    expect(dataset.airlines['SN']!.fleetTotals).toEqual({ equipped: 9, total: 46 });

    // VY promotes coming_soon -> active with honest 10/125 fleet average and no fabricated 10/10 row
    expect(dataset.airlines['VY']!.status).toBe('active');
    expect(dataset.airlines['VY']!.launchWindow).toBeUndefined();
    expect(dataset.airlines['VY']!.fleetTotals).toEqual({ equipped: 10, total: 125 });
    expect(dataset.airlines['VY']!.fleet).toHaveLength(0);

    // Approximate "45 / 300+" total MUST NOT overwrite curated BA real active total (287)
    const baHtml = `<html><body><div>BA / BAW · Active · Updated 30 Dec 2026</div><div>45 / 300+</div></body></html>`;
    const parsedBa = parseDoesMyFlightAirlineHtml(baHtml, '/airlines/british-airways');
    expect(parsedBa!.fleetTotalIsApproximate).toBe(true);
    const { dataset: baMerged } = mergeAndValidateDataset(curatedRaw, [toMonotonicPatch(parsedBa!)]);
    expect(baMerged.airlines['BA']!.fleetTotals).toEqual({ equipped: 45, total: 287 });
  });
});
