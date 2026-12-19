import { describe, expect, it } from 'vitest';
import {
  extractItinerariesFromTree,
  parseBatchExecuteResponse,
} from '../extension/src/extractors/payload-parser.js';

describe('Google Flights payload parser', () => {
  it('parses a realistic batchexecute response with connecting legs and regional DBA operator', () => {
    const leg1 = [
      'UA',
      null,
      'SkyWest DBA United Express',
      'SFO',
      'San Francisco International Airport',
      'DEN',
      'Denver International Airport',
      null,
      [8, 15],
      null,
      [11, 50],
      155,
      null,
      null,
      null,
      null,
      null,
      'Embraer 175',
      null,
      null,
      [2026, 12, 14],
      null,
      ['UA', '5432', null, 'United'],
    ];

    const leg2 = [
      'UA',
      null,
      null,
      'DEN',
      'Denver International Airport',
      'ORD',
      'Chicago O Hare International Airport',
      null,
      [13, 10],
      null,
      [16, 40],
      150,
      null,
      null,
      null,
      null,
      null,
      'Boeing 737 MAX 9',
      null,
      null,
      [2026, 12, 14],
      null,
      ['UA', '1288', null, 'United'],
    ];

    const innerJson = JSON.stringify([null, null, [[[leg1, leg2], ['price', 348]]]]);
    const outerEnvelope = JSON.stringify([['wrb.fr', 'GetShoppingResults', innerJson, null, null]]);
    const rawResponse = `)]}'\n\n1234\n${outerEnvelope}\n25\n[["di",42]]`;

    const itineraries = parseBatchExecuteResponse(rawResponse);
    expect(itineraries).toHaveLength(1);

    const it = itineraries[0]!;
    expect(it.stops).toBe(1);
    expect(it.origin).toBe('SFO');
    expect(it.destination).toBe('ORD');
    expect(it.departureTime).toBe('08:15');
    expect(it.arrivalTime).toBe('16:40');
    expect(it.totalDurationMinutes).toBe(305);

    expect(it.legs[0]).toMatchObject({
      origin: 'SFO',
      destination: 'DEN',
      departureDate: '2026-12-14',
      flightNumber: 'UA 5432',
      operatingCarrier: 'SkyWest DBA United Express',
      aircraftRaw: 'Embraer 175',
      durationMinutes: 155,
    });
    expect(it.legs[1]).toMatchObject({
      origin: 'DEN',
      destination: 'ORD',
      flightNumber: 'UA 1288',
      aircraftRaw: 'Boeing 737 MAX 9',
      durationMinutes: 150,
    });
  });

  it('extracts itineraries from SSR AF_initDataCallback trees', () => {
    const leg = [
      'ZG',
      null,
      null,
      'SJC',
      null,
      'NRT',
      null,
      null,
      [10, 30],
      null,
      [14, 15],
      645,
      null,
      null,
      null,
      null,
      null,
      'Boeing 787-8',
      null,
      null,
      [2027, 1, 20],
      null,
      ['ZG', '29', null, 'ZIPAIR'],
    ];

    const itineraries = extractItinerariesFromTree([[[[leg]]]], 'ssr');
    expect(itineraries).toHaveLength(1);
    expect(itineraries[0]!.source).toBe('ssr');
    expect(itineraries[0]!.legs[0]!.aircraftRaw).toBe('Boeing 787-8');
    expect(itineraries[0]!.legs[0]!.flightNumber).toBe('ZG 29');
  });

  it('parses midnight [null, mm], [null], [0], [] and on-the-hour [hh] tuples without misparsing amenity [1] as arrival time', () => {
    // Live Google Flights midnight departure leg: leg[8] = [null, 30] (12:30 AM), leg[10] = [6, 59], leg[18] = [1] (amenity flag)
    const midnightDepLeg = [
      'UA', null, null, 'SFO', 'San Francisco International Airport', 'Chicago O Hare', 'ORD', null,
      [null, 30], null, [6, 59], 269, null, null, null, null, null,
      'Boeing 737MAX 9 Passenger', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '2847', null, 'United'],
    ];

    // Live midnight arrival leg: leg[8] = [22, 15], leg[10] = [null, 26] (12:26 AM), leg[18] = [1]
    const midnightArrLeg = [
      'F9', null, null, 'SFO', 'San Francisco', 'Chicago', 'ORD', null,
      [22, 15], null, [null, 26], 251, null, null, null, null, null,
      'Airbus A321neo', [1], null, [2026, 12, 20], [2026, 12, 21], ['F9', '3174', null, 'Frontier'],
    ];

    // Exact midnight [null], [0], [] + on-the-hour [5]
    const exactMidnightNullLeg = [
      'UA', null, null, 'LAX', 'Los Angeles', 'Chicago', 'ORD', null,
      [null], null, [5], 240, null, null, null, null, null,
      'Airbus A321neo', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '101', null, 'United'],
    ];
    const exactMidnightZeroLeg = [
      'UA', null, null, 'SEA', 'Seattle', 'Chicago', 'ORD', null,
      [0], null, [6], 240, null, null, null, null, null,
      'Boeing 737-800', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '102', null, 'United'],
    ];
    const exactMidnightEmptyLeg = [
      'UA', null, null, 'DEN', 'Denver', 'Chicago', 'ORD', null,
      [], null, [4, 15], 155, null, null, null, null, null,
      'Boeing 737 MAX 8', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '103', null, 'United'],
    ];

    // Missing arrival tuple with amenity [1] at index 18 -> must NOT fabricate arrivalTime "01:00"
    const missingArrLeg = [
      'UA', null, null, 'SFO', 'San Francisco', 'Denver', 'DEN', null,
      [22, 15], null, null, 150, null, null, null, null, null,
      'Airbus A320', [1], null, [2026, 12, 20], null, ['UA', '104', null, 'United'],
    ];

    const results = extractItinerariesFromTree(
      [
        [
          [[midnightDepLeg]],
          [[midnightArrLeg]],
          [[exactMidnightNullLeg]],
          [[exactMidnightZeroLeg]],
          [[exactMidnightEmptyLeg]],
          [[missingArrLeg]],
        ],
      ],
      'ssr',
    );
    expect(results).toHaveLength(6);

    expect(results[0]).toMatchObject({ departureTime: '00:30', arrivalTime: '06:59' });
    expect(results[1]).toMatchObject({ departureTime: '22:15', arrivalTime: '00:26' });
    expect(results[2]).toMatchObject({ departureTime: '00:00', arrivalTime: '05:00' });
    expect(results[3]).toMatchObject({ departureTime: '00:00', arrivalTime: '06:00' });
    expect(results[4]).toMatchObject({ departureTime: '00:00', arrivalTime: '04:15' });
    expect(results[5]).toMatchObject({ departureTime: '22:15', arrivalTime: undefined });
  });

  it('keeps canonical slots [8]/[10] isolated from [null]/flag arrays at [7]/[9]/[12], protects 3-letter carriers in leg[2], and matches hyphenated ATR-42/ATR-72', () => {
    // 1. leg[7]=[null] must not shift leg[8]/[10]
    const nullAt7 = [
      'UA', null, null, 'SFO', 'San Francisco', 'Chicago', 'ORD', [null],
      [8, 15], null, [14, 40], 265, null, null, null, null, null,
      'Airbus A321neo', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '1248', null, 'United'],
    ];
    // 2. leg[8]=null, leg[10]=[6,59], leg[12]=[1] -> dep undefined, arr 06:59 (must NOT shift arrival into departure or read [1]!)
    const missingDepWithFlag12 = [
      'UA', null, null, 'SFO', 'San Francisco', 'Chicago', 'ORD', null,
      null, null, [6, 59], 265, [1], null, null, null, null,
      'Airbus A321neo', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '1249', null, 'United'],
    ];
    // 3. Invalid leg[8]=[24,0] + leg[10]=[6,59] -> dep undefined, arr 06:59
    const invalidDep = [
      'UA', null, null, 'LAX', 'Los Angeles', 'Chicago', 'ORD', null,
      [24, 0], null, [6, 59], 250, null, null, null, null, null,
      'Boeing 737-800', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '1250', null, 'United'],
    ];
    // 4. Missing arr + flag [0,1] at leg[12] -> dep 22:15, arr undefined
    const missingArrFlag12 = [
      'UA', null, null, 'DEN', 'Denver', 'Chicago', 'ORD', null,
      [22, 15], null, null, 150, [0, 1], null, null, null, null,
      'Airbus A320', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '1251', null, 'United'],
    ];
    // 5. Flag arrays at leg[7]=[1] and leg[9]=[0,1] must not corrupt leg[8]/[10]
    const flagsAt7And9 = [
      'UA', null, null, 'SEA', 'Seattle', 'Chicago', 'ORD', [1],
      [8, 15], [0, 1], [14, 30], 255, null, null, null, null, null,
      'Boeing 737 MAX 9', [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', '1252', null, 'United'],
    ];
    // 6. 3-letter operating carriers in leg[2] (KLM, SAS, JSX) must NOT hijack origin/destination or drop arrivalTime
    const klmLeg = [
      'KL', null, 'KLM', 'AMS', 'Amsterdam Schiphol', 'New York JFK', 'JFK', null,
      [10, 30], null, [13, 15], 495, null, null, null, null, null,
      'Boeing 787-9', [1], null, [2026, 12, 20], [2026, 12, 20], ['KL', '641', null, 'KLM'],
    ];
    const jsxAtrLeg = [
      'XE', null, 'JSX', 'BUR', 'Burbank', 'Las Vegas', 'LAS', null,
      [9, 0], null, [10, 10], 70, null, null, null, null, null,
      'ATR-72-600', [1], null, [2026, 12, 20], [2026, 12, 20], ['XE', '101', null, 'JSX'],
    ];
    const atr42Leg = [
      'SK', null, 'SAS', 'CPH', 'Copenhagen', 'Oslo', 'OSL', null,
      [12, 25], null, [13, 40], 75, null, null, null, null, null,
      'ATR-42', [1], null, [2026, 12, 20], [2026, 12, 20], ['SK', '456', null, 'SAS'],
    ];

    const results = extractItinerariesFromTree(
      [
        [
          [[nullAt7]],
          [[missingDepWithFlag12]],
          [[invalidDep]],
          [[missingArrFlag12]],
          [[flagsAt7And9]],
          [[klmLeg]],
          [[jsxAtrLeg]],
          [[atr42Leg]],
        ],
      ],
      'payload',
    );

    expect(results).toHaveLength(8);
    expect(results[0]).toMatchObject({ origin: 'SFO', destination: 'ORD', departureTime: '08:15', arrivalTime: '14:40' });
    expect(results[1]).toMatchObject({ origin: 'SFO', destination: 'ORD', departureTime: undefined, arrivalTime: '06:59' });
    expect(results[2]).toMatchObject({ origin: 'LAX', destination: 'ORD', departureTime: undefined, arrivalTime: '06:59' });
    expect(results[3]).toMatchObject({ origin: 'DEN', destination: 'ORD', departureTime: '22:15', arrivalTime: undefined });
    expect(results[4]).toMatchObject({ origin: 'SEA', destination: 'ORD', departureTime: '08:15', arrivalTime: '14:30' });
    expect(results[5]).toMatchObject({ origin: 'AMS', destination: 'JFK', departureTime: '10:30', arrivalTime: '13:15' });
    expect(results[6]).toMatchObject({ origin: 'BUR', destination: 'LAS', departureTime: '09:00', arrivalTime: '10:10' });
    expect(results[6]!.legs[0]!.aircraftRaw).toBe('ATR-72-600');
    expect(results[7]).toMatchObject({ origin: 'CPH', destination: 'OSL', departureTime: '12:25', arrivalTime: '13:40' });
    expect(results[7]!.legs[0]!.aircraftRaw).toBe('ATR-42');
  });

  it('extracts bare Airbus neo/XLR models (A321neo, A320neo, A321XLR, A330neo) and bare ERJ-145 without manufacturer prefixes', () => {
    const bareModels = ['A321neo', 'A320neo', 'A321XLR', 'A330neo', 'ERJ-145'];
    const legRows = bareModels.map((model, idx) => [
      [
        [
          'UA', null, null, 'SFO', 'San Francisco', 'Chicago', 'ORD', null,
          [8 + idx, 10], null, [14 + idx, 25], 255, null, null, null, null, null,
          model, [1], null, [2026, 12, 20], [2026, 12, 20], ['UA', String(2000 + idx), null, 'United'],
        ],
      ],
    ]);

    const results = extractItinerariesFromTree([legRows], 'payload');
    expect(results).toHaveLength(bareModels.length);
    for (let i = 0; i < bareModels.length; i += 1) {
      expect(results[i]!.legs[0]!.aircraftRaw).toBe(bareModels[i]);
    }
  });
});
