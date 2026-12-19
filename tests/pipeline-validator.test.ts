import { describe, expect, it } from 'vitest';
import curatedRaw from '../data-pipeline/curated-airlines.json';
import { mergeAndValidateDataset } from '../data-pipeline/src/merge-and-validate.js';
import { parseUnitedFleetRadarText } from '../data-pipeline/src/sources/united-fleetradar.js';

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
Last updated: 12/13/26 at 3:02am CST
`;

describe('Data pipeline scraper and guardrail validator', () => {
  it('parses United FleetRadar text accurately and merges while preserving curated ERJ-145', () => {
    const parsed = parseUnitedFleetRadarText(SAMPLE_FLEETRADAR_TEXT, '2026-12-13T10:00:00Z');
    expect(parsed).not.toBeNull();
    expect(parsed!.dataAsOf).toBe('2026-12-13');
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
    expect(dataset.dataAsOf).toBe('2026-12-13');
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
});
