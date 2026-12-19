import { describe, expect, it } from 'vitest';
import { normalizeAircraft } from '../extension/src/engine/aircraft-normalizer.js';

describe('normalizeAircraft', () => {
  it('distinguishes Boeing 737 MAX variants from 737 NG variants', () => {
    expect(normalizeAircraft('Boeing 737 MAX 9')).toMatchObject({
      baseFamily: 'B737',
      subfamily: 'B737-MAX',
      variant: 'B737-MAX9',
    });
    expect(normalizeAircraft('Boeing 737-8 MAX')).toMatchObject({
      baseFamily: 'B737',
      subfamily: 'B737-MAX',
      variant: 'B737-MAX8',
    });
    expect(normalizeAircraft('Boeing 737-800')).toMatchObject({
      baseFamily: 'B737',
      subfamily: 'B737-NG',
      variant: 'B737-800',
    });
    expect(normalizeAircraft('Boeing 737')).toEqual({
      raw: 'Boeing 737',
      baseFamily: 'B737',
      subfamily: undefined,
      variant: undefined,
      displayLabel: 'Boeing 737',
    });
  });

  it('distinguishes Airbus A321XLR, A321LR, A321neo, and A320neo', () => {
    expect(normalizeAircraft('Airbus A321XLR')).toMatchObject({
      baseFamily: 'A321',
      subfamily: 'A321-NEO',
      variant: 'A321XLR',
    });
    expect(normalizeAircraft('Airbus A321LR')).toMatchObject({
      baseFamily: 'A321',
      subfamily: 'A321-NEO',
      variant: 'A321LR',
    });
    expect(normalizeAircraft('Airbus A321-200neo')).toMatchObject({
      baseFamily: 'A321',
      subfamily: 'A321-NEO',
      variant: 'A321NEO',
    });
    expect(normalizeAircraft('Airbus A320neo')).toMatchObject({
      baseFamily: 'A320',
      subfamily: 'A320-NEO',
      variant: 'A320NEO',
    });
  });

  it('parses widebodies, regional jets, turboprops, and ICAO codes', () => {
    expect(normalizeAircraft('Boeing 787-8 Dreamliner')).toMatchObject({
      baseFamily: 'B787',
      variant: 'B787-8',
    });
    expect(normalizeAircraft('Airbus A350-1000')).toMatchObject({
      baseFamily: 'A350',
      variant: 'A350-1000',
    });
    expect(normalizeAircraft('Canadair RJ 550')).toMatchObject({
      baseFamily: 'CRJ550',
      variant: 'CRJ550',
    });
    expect(normalizeAircraft('Embraer 175')).toMatchObject({
      baseFamily: 'E175',
      variant: 'E175',
    });
    expect(normalizeAircraft('Embraer RJ145')).toMatchObject({
      baseFamily: 'E145',
      variant: 'E145',
    });
    expect(normalizeAircraft('De Havilland Dash 8-400')).toMatchObject({
      baseFamily: 'DH8D',
      variant: 'DH8D',
    });
    expect(normalizeAircraft('B39M')).toMatchObject({
      baseFamily: 'B737',
      variant: 'B737-MAX9',
    });
  });

  it('returns null for empty or unknown strings', () => {
    expect(normalizeAircraft('')).toBeNull();
    expect(normalizeAircraft(undefined)).toBeNull();
    expect(normalizeAircraft('Supersonic Mystery Jet')).toBeNull();
  });

  it('rejects bare 3-digit numeric codes ($789, 223 kg CO2e, UA 789) when allowBareNumericCodes is false', () => {
    const falsePositiveSamples = [
      '8:20 AM – 11:43 AM United EWR–MIA Nonstop 223 kg CO2e Avg emissions $556 round trip',
      '8:20 AM – 11:43 AM United EWR–MIA Nonstop 211 kg CO2e Avg emissions $789 round trip',
      '9:00 AM – 12:15 PM Delta JFK–MIA Nonstop 333 kg CO2e Avg emissions $351 round trip',
      '10:00 AM – 6:30 PM Qatar JFK–DOH Nonstop 777 kg CO2e $788 round trip',
      'United Economy UA 789 Average legroom',
      'American Nonstop $738 round trip',
      'United Nonstop EWR–MIA $787 9:00 AM – 12:30 PM',
      'United Nonstop EWR–MIA $787 8:00 AM – 11:30 AM',
      'United Nonstop EWR–MIA $787 10:00 AM – 1:30 PM',
      'United Nonstop EWR–MIA $747 8:00 AM – 11:30 AM',
      'United 2 stops 73h 15m EWR–SYD $1,200',
    ];

    for (const sample of falsePositiveSamples) {
      expect(normalizeAircraft(sample, { allowBareNumericCodes: false }), sample).toBeNull();
    }

    // Explicit aircraft labels still match when allowBareNumericCodes is false
    expect(
      normalizeAircraft('United Economy Boeing 787-9 UA 789', { allowBareNumericCodes: false }),
    ).toMatchObject({ baseFamily: 'B787', variant: 'B787-9' });
    expect(
      normalizeAircraft('787-9 Dreamliner', { allowBareNumericCodes: false }),
    ).toMatchObject({ baseFamily: 'B787', variant: 'B787-9' });
    expect(
      normalizeAircraft('Airbus A220-300 Passenger', { allowBareNumericCodes: false }),
    ).toMatchObject({ baseFamily: 'A220', variant: 'A220-300' });
    expect(
      normalizeAircraft('Boeing 737 MAX 9', { allowBareNumericCodes: false }),
    ).toMatchObject({ baseFamily: 'B737', subfamily: 'B737-MAX', variant: 'B737-MAX9' });

    // Default behavior (allowBareNumericCodes = true) continues to support dedicated bare codes
    expect(normalizeAircraft('789')).toMatchObject({ baseFamily: 'B787', variant: 'B787-9' });
    expect(normalizeAircraft('223')).toMatchObject({ baseFamily: 'A220', variant: 'A220-300' });
    expect(normalizeAircraft('737')).toMatchObject({ baseFamily: 'B737' });
  });

  it('rejects EU CO₂e + 175/190/195 €, $737 700/800/900 kg CO2e, $777 200 kg CO2e, and at4:30/at7:00 under strict mode while keeping valid models matching', () => {
    const strictFalsePositives = [
      'United Nonstop 223 kg CO₂e 175 €',
      'United Nonstop 223 kg CO₂e 190 €',
      'United Nonstop 223 kg CO₂e 195 €',
      'Air France Nonstop 150 kg CO₂e 175 €',
      'United Nonstop $737 700 kg CO2e',
      'United Nonstop $737 800 kg CO2e',
      'United Nonstop $737 900 kg CO2e',
      'United Nonstop $777 200 kg CO2e',
      'Leaves SFO at7:00 AM arrives ORD at4:30 PM',
    ];

    for (const sample of strictFalsePositives) {
      expect(normalizeAircraft(sample, { allowBareNumericCodes: false }), sample).toBeNull();
    }

    // Positive controls must still match under { allowBareNumericCodes: false }
    expect(normalizeAircraft('Embraer 175', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E175' });
    expect(normalizeAircraft('E175', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E175' });
    expect(normalizeAircraft('E-175', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E175' });
    expect(normalizeAircraft('Embraer 190', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E190' });
    expect(normalizeAircraft('E-190', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E190' });
    expect(normalizeAircraft('Embraer 195-E2', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E195' });
    expect(normalizeAircraft('E-195', { allowBareNumericCodes: false })).toMatchObject({ variant: 'E195' });
    expect(normalizeAircraft('Boeing 737-700', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B737-700' });
    expect(normalizeAircraft('737-700', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B737-700' });
    expect(normalizeAircraft('Boeing 737-800', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B737-800' });
    expect(normalizeAircraft('737-800', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B737-800' });
    expect(normalizeAircraft('Boeing 737-900ER', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B737-900' });
    expect(normalizeAircraft('Boeing 777-200ER', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B777-200' });
    expect(normalizeAircraft('777-200', { allowBareNumericCodes: false })).toMatchObject({ variant: 'B777-200' });
    expect(normalizeAircraft('ATR-72-600', { allowBareNumericCodes: false })).toMatchObject({ variant: 'ATR72' });
    expect(normalizeAircraft('AT76', { allowBareNumericCodes: false })).toMatchObject({ variant: 'ATR72' });
    expect(normalizeAircraft('AT45', { allowBareNumericCodes: false })).toMatchObject({ variant: 'ATR42' });
  });
});
