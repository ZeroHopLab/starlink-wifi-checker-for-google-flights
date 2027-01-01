import { describe, expect, it } from 'vitest';
import datasetRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema } from '../shared/schema.js';
import { estimateItinerary, estimateLeg } from '../extension/src/engine/estimator.js';
import { matchesFilterMode, shouldHideBadge } from '../extension/src/content/filter-controller.js';

const dataset = StarlinkDatasetSchema.parse(datasetRaw);
const FIXED_NOW = new Date('2026-12-12T18:00:00Z');

describe('Starlink hierarchical probability estimator', () => {
  it('matches exact aircraft variants with accurate fleet ratios', () => {
    const asMax8Row = dataset.airlines['AS']!.fleet.find((f) => f.variant === 'B737-MAX8')!;
    const asMax8 = estimateLeg(
      { operatingCarrier: 'AS', aircraftRaw: 'Boeing 737 MAX 8', departureDate: '2027-02-10' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(asMax8.basis).toBe('exact_variant');
    expect(asMax8.probability).toBeCloseTo(asMax8Row.equipped / asMax8Row.total, 4);

    // Alaska B737-800 -> matches exact variant from live tracker
    const as800Row = dataset.airlines['AS']!.fleet.find((f) => f.variant === 'B737-800')!;
    const as800 = estimateLeg(
      { operatingCarrier: 'AS', aircraftRaw: 'Boeing 737-800', departureDate: '2027-02-10' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(as800.probability).toBeCloseTo(as800Row.equipped / as800Row.total, 4);
    if (as800Row.equipped === 0) {
      expect(as800.tier).toBe('coming_soon');
    }

    // Hawaiian A330-200 -> 100%, Hawaiian B717 -> 0% not planned
    const ha330 = estimateLeg(
      { operatingCarrier: 'HA', aircraftRaw: 'Airbus A330-200' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(ha330.probability).toBe(1);
    expect(ha330.tier).toBe('confirmed');

    const ha717 = estimateLeg(
      { operatingCarrier: 'HA', aircraftRaw: 'Boeing 717-200' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(ha717.probability).toBe(0);
    expect(ha717.tier).toBe('none');

    // British Airways A350-1000 -> 18/18 (100% confirmed, completed Oct 21, 2026)
    const baA350 = estimateLeg(
      { operatingCarrier: 'BA', aircraftRaw: 'Airbus A350-1000', departureDate: '2027-02-10' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(baA350.basis).toBe('exact_variant');
    expect(baA350.probability).toBe(1);
    expect(baA350.tier).toBe('confirmed');

    // British Airways generic A350 also resolves to 100% confirmed
    const baA350Generic = estimateLeg(
      { operatingCarrier: 'BA', aircraftRaw: 'Airbus A350', departureDate: '2027-02-10' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(baA350Generic.probability).toBe(1);
    expect(baA350Generic.tier).toBe('confirmed');

    // British Airways B787-8 -> 12/12 (100%), B777-300ER -> >=15/16, B787-9 -> matches live fleet
    const ba788 = estimateLeg({ operatingCarrier: 'BA', aircraftRaw: 'Boeing 787-8' }, dataset);
    expect(ba788.probability).toBe(1);
    expect(ba788.tier).toBe('confirmed');

    const ba77wRow = dataset.airlines['BA']!.fleet.find((f) => f.variant === 'B777-300ER')!;
    const ba77w = estimateLeg({ operatingCarrier: 'BA', aircraftRaw: 'Boeing 777-300ER' }, dataset);
    expect(ba77w.probability).toBeCloseTo(ba77wRow.equipped / ba77wRow.total, 4);
    expect(ba77w.probability).toBeGreaterThanOrEqual(15 / 16 - 0.001);

    const ba789Row = dataset.airlines['BA']!.fleet.find((f) => f.variant === 'B787-9')!;
    const ba789 = estimateLeg({ operatingCarrier: 'BA', aircraftRaw: 'Boeing 787-9' }, dataset);
    expect(ba789.probability).toBeCloseTo(ba789Row.equipped / ba789Row.total, 4);
  });

  it('uses subfamily match for United 737 MAX vs 737 NG and rolls up generic 737', () => {
    const uaFleet = dataset.airlines['UA']!.fleet;
    const uaMax = uaFleet.find((f) => f.subfamily === 'B737-MAX')!;
    const uaNg = uaFleet.find((f) => f.subfamily === 'B737-NG')!;

    const uaMax9 = estimateLeg(
      { operatingCarrier: 'UA', aircraftRaw: 'Boeing 737 MAX 9' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(uaMax9.basis).toBe('aircraft_subfamily');
    expect(uaMax9.probability).toBeCloseTo(uaMax.equipped / uaMax.total, 4);

    const ua800 = estimateLeg(
      { operatingCarrier: 'UA', aircraftRaw: 'Boeing 737-800' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(ua800.basis).toBe('aircraft_subfamily');
    expect(ua800.probability).toBeCloseTo(uaNg.equipped / uaNg.total, 4);

    // Generic "Boeing 737" rolls up NG + MAX
    const uaGeneric737 = estimateLeg(
      { operatingCarrier: 'UA', aircraftRaw: 'Boeing 737' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(uaGeneric737.basis).toBe('aircraft_family');
    expect(uaGeneric737.probability).toBeCloseTo(
      (uaNg.equipped + uaMax.equipped) / (uaNg.total + uaMax.total),
      4,
    );
  });

  it('falls back to airline fleet average when aircraft is TBD/missing', () => {
    const uaTotals = dataset.airlines['UA']!.fleetTotals!;
    const uaTbd = estimateLeg(
      { operatingCarrier: 'UA', departureDate: '2027-05-01' },
      dataset,
      { now: FIXED_NOW },
    );
    expect(uaTbd.basis).toBe('fleet_average');
    expect(uaTbd.basisLabel).toContain('Aircraft TBD');
    expect(uaTbd.probability).toBeCloseTo(uaTotals.equipped / uaTotals.total, 4);
  });

  it('distinguishes Coming Soon vs Confirmed Non-Starlink airlines', () => {
    const aa = estimateLeg({ operatingCarrier: 'AA', aircraftRaw: 'Airbus A321neo' }, dataset);
    expect(aa.tier).toBe('coming_soon');
    expect(aa.launchWindow).toBe('Q1 2027');

    const dl = estimateLeg({ operatingCarrier: 'DL', aircraftRaw: 'Airbus A321neo' }, dataset);
    expect(dl.tier).toBe('none');
    expect(dl.alternativeWifi).toContain('Amazon Leo');
  });

  it('weights multi-leg itineraries by flight duration and flags mixed legs', () => {
    // 60 min E-175 (100%) + 600 min B787 (live ratio) -> duration-weighted average
    const ua787 = dataset.airlines['UA']!.fleet.find((f) => f.baseFamily === 'B787')!;
    const expectedWeighted = (60 * 1 + 600 * (ua787.equipped / ua787.total)) / 660;
    const expectedPct = Math.round(expectedWeighted * 100);

    const est = estimateItinerary(
      {
        id: 'mixed-ua',
        source: 'payload',
        stops: 1,
        legs: [
          {
            operatingCarrier: 'SkyWest DBA United Express',
            marketingCarrier: 'UA',
            aircraftRaw: 'Embraer 175',
            durationMinutes: 60,
          },
          {
            operatingCarrier: 'UA',
            aircraftRaw: 'Boeing 787-9',
            durationMinutes: 600,
          },
        ],
      },
      dataset,
      { now: FIXED_NOW },
    );

    expect(est.isMixedLegs).toBe(true);
    expect(est.weightedProbability).toBeCloseTo(expectedWeighted, 4);
    expect(est.badgeText).toBe(`Starlink ~${expectedPct}%`);
    expect(est.badgeSubtext).toBe('of flight');
  });

  it('includes <=72h deep-link for near-term flights and supports Phase 2 live verification', () => {
    const nearTerm = estimateLeg(
      {
        operatingCarrier: 'UA',
        flightNumber: 'UA 450',
        aircraftRaw: 'Boeing 737 MAX 9',
        departureDate: '2026-12-14',
      },
      dataset,
      { now: FIXED_NOW },
    );
    expect(nearTerm.isNearTerm).toBe(true);
    expect(nearTerm.liveCheckUrl).toContain('fleetradar.united.com/program/starlink');
    expect(nearTerm.liveCheckUrl).toContain('UA450');

    const farOut = estimateLeg(
      {
        operatingCarrier: 'UA',
        flightNumber: 'UA 450',
        aircraftRaw: 'Boeing 737 MAX 9',
        departureDate: '2027-03-01',
      },
      dataset,
      { now: FIXED_NOW },
    );
    expect(farOut.isNearTerm).toBe(false);
    expect(farOut.liveCheckUrl).toBeUndefined();

    // Phase 2 hook verification override
    const verified = estimateLeg(
      {
        operatingCarrier: 'UA',
        flightNumber: 'UA 450',
        aircraftRaw: 'Boeing 737 MAX 9',
        departureDate: '2026-12-14',
      },
      dataset,
      {
        now: FIXED_NOW,
        liveVerifications: {
          UA450: {
            flightNumber: 'UA450',
            date: '2026-12-14',
            tailNumber: 'N37542',
            hasStarlink: true,
            verifiedAt: '2026-12-12T17:00:00Z',
            source: 'United FleetRadar',
          },
        },
      },
    );
    expect(verified.basis).toBe('live_tail_verified');
    expect(verified.probability).toBe(1);
    expect(verified.tier).toBe('confirmed');
  });

  it('filters itineraries accurately across filter modes and hideZeroPercentBadges', () => {
    const guaranteed = estimateItinerary(
      { id: '1', source: 'payload', stops: 0, legs: [{ operatingCarrier: 'ZG', aircraftRaw: 'Boeing 787-8' }] },
      dataset,
    );
    const likely = estimateItinerary(
      { id: '2', source: 'payload', stops: 0, legs: [{ operatingCarrier: 'UA', aircraftRaw: 'Boeing 737-800' }] },
      dataset,
    );
    const low = estimateItinerary(
      { id: '3', source: 'payload', stops: 0, legs: [{ operatingCarrier: 'UA', aircraftRaw: 'Boeing 787-9' }] },
      dataset,
    );
    const none = estimateItinerary(
      { id: '4', source: 'payload', stops: 0, legs: [{ operatingCarrier: 'DL', aircraftRaw: 'Airbus A321neo' }] },
      dataset,
    );

    expect(matchesFilterMode(guaranteed, 'guaranteed')).toBe(true);
    expect(matchesFilterMode(likely, 'guaranteed')).toBe(false);
    expect(matchesFilterMode(likely, 'likely')).toBe(true);
    expect(matchesFilterMode(low, 'likely')).toBe(false);
    expect(matchesFilterMode(low, 'any')).toBe(true);
    expect(matchesFilterMode(none, 'any')).toBe(false);

    expect(shouldHideBadge(none, true)).toBe(true);
    expect(shouldHideBadge(none, false)).toBe(false);
    expect(shouldHideBadge(low, true)).toBe(false);
  });
});
