import { describe, expect, it } from 'vitest';
import datasetRaw from '../shared/data/starlink-fleet.json';
import { StarlinkDatasetSchema } from '../shared/schema.js';
import { resolveOperatingCarrier } from '../extension/src/engine/carrier-normalizer.js';

const dataset = StarlinkDatasetSchema.parse(datasetRaw);

describe('resolveOperatingCarrier', () => {
  it('resolves regional DBA operators to the correct airline program', () => {
    const uaRegional = resolveOperatingCarrier(
      {
        marketingCarrier: 'UA',
        operatingCarrier: 'SkyWest DBA United Express',
        flightNumber: 'UA 5432',
      },
      dataset,
    );
    expect(uaRegional.iata).toBe('UA');
    expect(uaRegional.isCodeshare).toBe(false);

    const dlRegional = resolveOperatingCarrier(
      {
        marketingCarrier: 'DL',
        carrierName: 'SkyWest DBA Delta Connection',
      },
      dataset,
    );
    expect(dlRegional.iata).toBe('DL');
    expect(dlRegional.isCodeshare).toBe(false);

    const asRegional = resolveOperatingCarrier(
      {
        marketingCarrier: 'AS',
        carrierName: 'Horizon Air DBA AlaskaHorizon',
      },
      dataset,
    );
    expect(asRegional.iata).toBe('AS');
  });

  it('resolves international codeshares to the OPERATING carrier, not marketing carrier', () => {
    const lhOperated = resolveOperatingCarrier(
      {
        marketingCarrier: 'UA',
        carrierName: 'United · Operated by Lufthansa',
        flightNumber: 'UA 9250',
      },
      dataset,
    );
    expect(lhOperated.iata).toBe('LH');
    expect(lhOperated.isCodeshare).toBe(true);

    // Virgin Australia Doha flight operated by Qatar Airways B777
    const qrOperated = resolveOperatingCarrier(
      {
        marketingCarrier: 'VA',
        operatingCarrier: 'Qatar Airways',
        flightNumber: 'VA 1',
      },
      dataset,
    );
    expect(qrOperated.iata).toBe('QR');
    expect(qrOperated.isCodeshare).toBe(true);
  });

  it('normalizes accented aliases and flight number prefixes', () => {
    const am = resolveOperatingCarrier({ carrierName: 'Aeroméxico' }, dataset);
    expect(am.iata).toBe('AM');

    const zg = resolveOperatingCarrier({ flightNumber: 'ZG 25' }, dataset);
    expect(zg.iata).toBe('ZG');
  });

  it('resolves bare contract regional operators without DBA suffix to marketingIata', () => {
    const uaSkyWest = resolveOperatingCarrier(
      {
        carrierName: 'United',
        marketingCarrier: 'UA',
        operatingCarrier: 'SkyWest',
        flightNumber: 'UA 5432',
      },
      dataset,
    );
    expect(uaSkyWest.iata).toBe('UA');
    expect(uaSkyWest.isCodeshare).toBe(false);

    const dlRepublic = resolveOperatingCarrier(
      {
        carrierName: 'Delta · Operated by Republic Airways',
        flightNumber: 'DL 4100',
      },
      dataset,
    );
    expect(dlRepublic.iata).toBe('DL');
    expect(dlRepublic.isCodeshare).toBe(false);

    // Separate European subsidiary (Air Dolomiti -> EN) stays a codeshare distinct from marketing LH
    const airDolomiti = resolveOperatingCarrier(
      {
        carrierName: 'Lufthansa',
        marketingCarrier: 'LH',
        operatingCarrier: 'Air Dolomiti',
        flightNumber: 'LH 270',
      },
      dataset,
    );
    expect(airDolomiti.iata).toBe('EN');
    expect(airDolomiti.displayName).toBe('Air Dolomiti');
    expect(airDolomiti.isCodeshare).toBe(true);

    // Untracked foreign codeshare operator (Air Nostrum) stays separate with undefined IATA
    const airNostrum = resolveOperatingCarrier(
      {
        carrierName: 'Lufthansa',
        marketingCarrier: 'LH',
        operatingCarrier: 'Air Nostrum',
        flightNumber: 'LH 999',
      },
      dataset,
    );
    expect(airNostrum.iata).toBeUndefined();
    expect(airNostrum.displayName).toBe('Air Nostrum');
    expect(airNostrum.isCodeshare).toBe(true);
  });

  it('resolves PSA Airlines, Air Wisconsin, and 3-letter brand subsidiaries (ANA Wings, TAP Express) without false cross-airline hits', () => {
    const aaPsa = resolveOperatingCarrier(
      {
        carrierName: 'American',
        marketingCarrier: 'AA',
        operatingCarrier: 'PSA Airlines',
        flightNumber: 'AA 5200',
      },
      dataset,
    );
    expect(aaPsa.iata).toBe('AA');
    expect(aaPsa.record?.iata).toBe('AA');
    expect(aaPsa.isCodeshare).toBe(false);

    const aaAirWisconsin = resolveOperatingCarrier(
      {
        carrierName: 'American · Operated by Air Wisconsin',
        flightNumber: 'AA 6100',
      },
      dataset,
    );
    expect(aaAirWisconsin.iata).toBe('AA');
    expect(aaAirWisconsin.record?.iata).toBe('AA');
    expect(aaAirWisconsin.isCodeshare).toBe(false);

    const anaWings = resolveOperatingCarrier(
      {
        carrierName: 'ANA',
        operatingCarrier: 'ANA Wings',
        flightNumber: 'NH 1821',
      },
      dataset,
    );
    expect(anaWings.iata).toBe('NH');
    expect(anaWings.record?.iata).toBe('NH');

    const tapExpress = resolveOperatingCarrier(
      {
        carrierName: 'TAP Air Portugal',
        operatingCarrier: 'TAP Express',
        flightNumber: 'TP 1042',
      },
      dataset,
    );
    expect(tapExpress.iata).toBe('TP');
    expect(tapExpress.record?.iata).toBe('TP');

    // Negative controls: partial-word substrings like "AnadoluJet" or "Batik Air" must NOT match 3-letter brand prefixes
    const anadolu = resolveOperatingCarrier({ operatingCarrier: 'AnadoluJet' }, dataset);
    expect(anadolu.iata).toBeUndefined();
    expect(anadolu.record).toBeUndefined();

    const batik = resolveOperatingCarrier({ operatingCarrier: 'Batik Air' }, dataset);
    expect(batik.iata).toBeUndefined();
    expect(batik.record).toBeUndefined();
  });
});
