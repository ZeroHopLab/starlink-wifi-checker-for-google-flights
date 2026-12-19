export interface NormalizedAircraft {
  raw: string;
  baseFamily: string;
  subfamily?: string;
  variant?: string;
  displayLabel: string;
}

export interface NormalizeAircraftOptions {
  /**
   * When true (default), bare 3-digit numeric IATA equipment codes (e.g. "789", "223", "737")
   * are accepted for dedicated aircraft strings like leg[17] or expanded aircraft spans.
   * Pass false when scanning free-form card text so prices ($789), CO2 (223 kg CO2e), and
   * flight numbers (UA 789) never false-match aircraft models.
   */
  allowBareNumericCodes?: boolean;
}

interface AircraftRule {
  pattern: RegExp;
  strictPattern?: RegExp;
  baseFamily: string;
  subfamily?: string;
  variant?: string;
  displayLabel: string;
}

/**
 * Ordered from most specific (exact variants & ICAO codes) to broad families.
 */
const AIRCRAFT_RULES: AircraftRule[] = [
  // Boeing 737 MAX variants
  { pattern: /\b(?:b?737[\s-]*max[\s-]*7|737[\s-]*7\s*max|b37m|7m7)\b/i, baseFamily: 'B737', subfamily: 'B737-MAX', variant: 'B737-MAX7', displayLabel: 'Boeing 737 MAX 7' },
  { pattern: /\b(?:b?737[\s-]*max[\s-]*8|737[\s-]*8\s*max|737[\s-]*8200|b38m|7m8)\b/i, baseFamily: 'B737', subfamily: 'B737-MAX', variant: 'B737-MAX8', displayLabel: 'Boeing 737 MAX 8' },
  { pattern: /\b(?:b?737[\s-]*max[\s-]*9|737[\s-]*9\s*max|b39m|7m9)\b/i, baseFamily: 'B737', subfamily: 'B737-MAX', variant: 'B737-MAX9', displayLabel: 'Boeing 737 MAX 9' },
  { pattern: /\b(?:b?737[\s-]*max[\s-]*10|737[\s-]*10\s*max|b3xm|7mj)\b/i, baseFamily: 'B737', subfamily: 'B737-MAX', variant: 'B737-MAX10', displayLabel: 'Boeing 737 MAX 10' },
  { pattern: /\b(?:b?737[\s-]*max)\b/i, baseFamily: 'B737', subfamily: 'B737-MAX', displayLabel: 'Boeing 737 MAX' },

  // Boeing 737 NG variants
  { pattern: /\b(?:b?737[\s-]*700|b737\s*700|b73g|73g|73w)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)737[\s-]*700|737-700|b73g)\b/i, baseFamily: 'B737', subfamily: 'B737-NG', variant: 'B737-700', displayLabel: 'Boeing 737-700' },
  { pattern: /\b(?:b?737[\s-]*800|b738|73h|738)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)737[\s-]*800|737-800|b738)\b/i, baseFamily: 'B737', subfamily: 'B737-NG', variant: 'B737-800', displayLabel: 'Boeing 737-800' },
  { pattern: /\b(?:b?737[\s-]*900(?:er)?|b739|73j|739)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)737[\s-]*900(?:er)?|737-900(?:er)?|b739|73j)\b/i, baseFamily: 'B737', subfamily: 'B737-NG', variant: 'B737-900', displayLabel: 'Boeing 737-900' },
  { pattern: /\b(?:boeing\s*737|b737|737)\b/i, strictPattern: /\b(?:boeing\s*737|b737)\b/i, baseFamily: 'B737', displayLabel: 'Boeing 737' },

  // Airbus A321 variants (XLR / LR / neo / ceo)
  { pattern: /\b(?:a321[\s-]*xlr|321xlr|a21x)\b/i, baseFamily: 'A321', subfamily: 'A321-NEO', variant: 'A321XLR', displayLabel: 'Airbus A321XLR' },
  { pattern: /\b(?:a321[\s-]*lr|321lr|a321neo[\s-]*lr)\b/i, baseFamily: 'A321', subfamily: 'A321-NEO', variant: 'A321LR', displayLabel: 'Airbus A321LR' },
  { pattern: /\b(?:a321[\s-]*(?:200)?neo|a321[\s-]*neo|a21n|32q)\b/i, baseFamily: 'A321', subfamily: 'A321-NEO', variant: 'A321NEO', displayLabel: 'Airbus A321neo' },
  { pattern: /\b(?:a321[\s-]*(?:100|200|ceo)|airbus\s*a321|a321)\b/i, baseFamily: 'A321', displayLabel: 'Airbus A321' },

  // Airbus A320 variants (neo / ceo)
  { pattern: /\b(?:a320[\s-]*neo|a20n|32n)\b/i, baseFamily: 'A320', subfamily: 'A320-NEO', variant: 'A320NEO', displayLabel: 'Airbus A320neo' },
  { pattern: /\b(?:a320[\s-]*ceo|a320[\s-]*(?:100|200)|airbus\s*a320|a320)\b/i, baseFamily: 'A320', subfamily: 'A320-CEO', variant: 'A320CEO', displayLabel: 'Airbus A320' },

  // Airbus A319 / A318
  { pattern: /\b(?:a319[\s-]*neo|a19n)\b/i, baseFamily: 'A319', subfamily: 'A319-NEO', variant: 'A319NEO', displayLabel: 'Airbus A319neo' },
  { pattern: /\b(?:airbus\s*a319|a319)\b/i, baseFamily: 'A319', displayLabel: 'Airbus A319' },

  // Airbus A220
  { pattern: /\b(?:a220[\s-]*300|bcs3|223|cs300)\b/i, strictPattern: /\b(?:a220[\s-]*300|bcs3|cs300)\b/i, baseFamily: 'A220', variant: 'A220-300', displayLabel: 'Airbus A220-300' },
  { pattern: /\b(?:a220[\s-]*100|bcs1|221|cs100)\b/i, strictPattern: /\b(?:a220[\s-]*100|bcs1|cs100)\b/i, baseFamily: 'A220', variant: 'A220-100', displayLabel: 'Airbus A220-100' },
  { pattern: /\b(?:airbus\s*a220|a220)\b/i, baseFamily: 'A220', displayLabel: 'Airbus A220' },

  // Airbus A330
  { pattern: /\b(?:a330[\s-]*(?:800|900)?neo|a330[\s-]*900|a339|339)\b/i, strictPattern: /\b(?:a330[\s-]*(?:800|900)?neo|a330[\s-]*900|a339)\b/i, baseFamily: 'A330', subfamily: 'A330-NEO', variant: 'A330NEO', displayLabel: 'Airbus A330neo' },
  { pattern: /\b(?:a330[\s-]*200|a332|332)\b/i, strictPattern: /\b(?:a330[\s-]*200|a332)\b/i, baseFamily: 'A330', variant: 'A330-200', displayLabel: 'Airbus A330-200' },
  { pattern: /\b(?:a330[\s-]*300|a333|333)\b/i, strictPattern: /\b(?:a330[\s-]*300|a333)\b/i, baseFamily: 'A330', variant: 'A330-300', displayLabel: 'Airbus A330-300' },
  { pattern: /\b(?:airbus\s*a330|a330)\b/i, baseFamily: 'A330', displayLabel: 'Airbus A330' },

  // Airbus A350
  { pattern: /\b(?:a350[\s-]*1000|a35k|351)\b/i, strictPattern: /\b(?:a350[\s-]*1000|a35k)\b/i, baseFamily: 'A350', variant: 'A350-1000', displayLabel: 'Airbus A350-1000' },
  { pattern: /\b(?:a350[\s-]*900(?:ulr)?|a359|359)\b/i, strictPattern: /\b(?:a350[\s-]*900(?:ulr)?|a359)\b/i, baseFamily: 'A350', variant: 'A350-900', displayLabel: 'Airbus A350-900' },
  { pattern: /\b(?:airbus\s*a350|a350)\b/i, baseFamily: 'A350', displayLabel: 'Airbus A350' },

  // Airbus A380
  { pattern: /\b(?:airbus\s*a380|a380(?:[\s-]*800)?|a388|388)\b/i, strictPattern: /\b(?:airbus\s*a380|a380(?:[\s-]*800)?|a388)\b/i, baseFamily: 'A380', variant: 'A380-800', displayLabel: 'Airbus A380' },

  // Boeing 787 Dreamliner
  { pattern: /\b(?:b?787[\s-]*8|b788|788)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)787[\s-]*8|787-8|b788)\b/i, baseFamily: 'B787', variant: 'B787-8', displayLabel: 'Boeing 787-8' },
  { pattern: /\b(?:b?787[\s-]*9|b789|789)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)787[\s-]*9|787-9|b789)\b/i, baseFamily: 'B787', variant: 'B787-9', displayLabel: 'Boeing 787-9' },
  { pattern: /\b(?:b?787[\s-]*10|b78x|781|78j)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)787[\s-]*10|787-10|b78x|78j)\b/i, baseFamily: 'B787', variant: 'B787-10', displayLabel: 'Boeing 787-10' },
  { pattern: /\b(?:boeing\s*787|b787|787(?:\s*dreamliner)?)\b/i, strictPattern: /\b(?:boeing\s*787|b787|787\s+dreamliner)\b/i, baseFamily: 'B787', displayLabel: 'Boeing 787' },

  // Boeing 777
  { pattern: /\b(?:b?777[\s-]*300er|b77w|77w)\b/i, baseFamily: 'B777', variant: 'B777-300ER', displayLabel: 'Boeing 777-300ER' },
  { pattern: /\b(?:b?777[\s-]*200(?:er|lr)?|b772|b77l|772|77l)\b/i, strictPattern: /\b(?:(?:boeing\s*|b)777[\s-]*200(?:er|lr)?|777-200(?:er|lr)?|b772|b77l|77l)\b/i, baseFamily: 'B777', variant: 'B777-200', displayLabel: 'Boeing 777-200' },
  { pattern: /\b(?:boeing\s*777|b777|777)\b/i, strictPattern: /\b(?:boeing\s*777|b777)\b/i, baseFamily: 'B777', displayLabel: 'Boeing 777' },

  // Boeing 767 / 757 / 717 / 747
  { pattern: /\b(?:boeing\s*767|b767|767(?:[\s-]*(?:300|400)(?:er)?)?|b763|b764)\b/i, strictPattern: /\b(?:boeing\s*767|b767|767-(?:300|400)(?:er)?|b763|b764)\b/i, baseFamily: 'B767', displayLabel: 'Boeing 767' },
  { pattern: /\b(?:boeing\s*757|b757|757(?:[\s-]*(?:200|300))?|b752|b753)\b/i, strictPattern: /\b(?:boeing\s*757|b757|757-(?:200|300)|b752|b753)\b/i, baseFamily: 'B757', displayLabel: 'Boeing 757' },
  { pattern: /\b(?:boeing\s*717|b717|717(?:[\s-]*200)?|b712)\b/i, strictPattern: /\b(?:boeing\s*717|b717|717-200|b712)\b/i, baseFamily: 'B717', variant: 'B717-200', displayLabel: 'Boeing 717-200' },
  { pattern: /\b(?:boeing\s*747|b747|747(?:[\s-]*(?:400|8i?))?|b748|b744)\b/i, strictPattern: /\b(?:boeing\s*747|b747|747-(?:400|8i?)|b748|b744)\b/i, baseFamily: 'B747', displayLabel: 'Boeing 747' },

  // Regional Jets & Turboprops
  { pattern: /\b(?:crj[\s-]*550|canadair\s*rj[\s-]*550|bombardier\s*crj[\s-]*550|crj5)\b/i, baseFamily: 'CRJ550', variant: 'CRJ550', displayLabel: 'CRJ-550' },
  { pattern: /\b(?:crj[\s-]*900|canadair\s*rj[\s-]*900|crj9)\b/i, baseFamily: 'CRJ900', variant: 'CRJ900', displayLabel: 'CRJ-900' },
  { pattern: /\b(?:crj[\s-]*700|canadair\s*rj[\s-]*700|crj7)\b/i, baseFamily: 'CRJ700', variant: 'CRJ700', displayLabel: 'CRJ-700' },
  { pattern: /\b(?:crj[\s-]*200|canadair\s*rj[\s-]*200|crj2)\b/i, baseFamily: 'CRJ200', variant: 'CRJ200', displayLabel: 'CRJ-200' },
  { pattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?175|e[\s-]*175|e75[ls]?|erj[\s-]*175)\b/i, strictPattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?175|e-?175|e75[ls]?|erj[\s-]*175)\b/i, baseFamily: 'E175', variant: 'E175', displayLabel: 'Embraer 175' },
  { pattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?195(?:-?e2)?|e[\s-]*195|e295)\b/i, strictPattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?195(?:-?e2)?|e-?195|e295)\b/i, baseFamily: 'E195', variant: 'E195', displayLabel: 'Embraer 195' },
  { pattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?190(?:-?e2)?|e[\s-]*190|e190)\b/i, strictPattern: /\b(?:embraer[\s-]*(?:e[\s-]*)?190(?:-?e2)?|e-?190)\b/i, baseFamily: 'E190', variant: 'E190', displayLabel: 'Embraer 190' },
  { pattern: /\b(?:embraer[\s-]*(?:erj|rj)?[\s-]*(?:135|140|145)|erj[\s-]*(?:135|145)|e145|e135)\b/i, baseFamily: 'E145', variant: 'E145', displayLabel: 'Embraer ERJ-145' },
  { pattern: /\b(?:atr[\s-]*42(?:[\s-]*600)?|at4[356]?)\b/i, strictPattern: /\b(?:atr[\s-]*42(?:[\s-]*600)?|at4[356])\b/i, baseFamily: 'ATR42', variant: 'ATR42', displayLabel: 'ATR 42-600' },
  { pattern: /\b(?:atr[\s-]*72(?:[\s-]*600)?|at7[256]?)\b/i, strictPattern: /\b(?:atr[\s-]*72(?:[\s-]*600)?|at7[256])\b/i, baseFamily: 'ATR72', variant: 'ATR72', displayLabel: 'ATR 72' },
  { pattern: /\b(?:dash\s*8[\s-]*400|de\s*havilland.*400|q400|dh8d)\b/i, baseFamily: 'DH8D', variant: 'DH8D', displayLabel: 'Dash 8-400' },
];

/**
 * Normalizes a raw Google Flights aircraft description into canonical family/subfamily/variant keys.
 */
export function normalizeAircraft(
  raw?: string | null,
  options?: NormalizeAircraftOptions,
): NormalizedAircraft | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const allowBareNumericCodes = options?.allowBareNumericCodes ?? true;

  for (const rule of AIRCRAFT_RULES) {
    const regex = !allowBareNumericCodes && rule.strictPattern ? rule.strictPattern : rule.pattern;
    if (regex.test(cleaned)) {
      return {
        raw: cleaned,
        baseFamily: rule.baseFamily,
        subfamily: rule.subfamily,
        variant: rule.variant,
        displayLabel: rule.displayLabel,
      };
    }
  }

  return null;
}
