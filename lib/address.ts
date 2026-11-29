// USPS Publication 28-style address standardization + owner-name matching.
// County feeds spell the same house many ways ("1203 north Oak Street, Apt 2" vs
// "1203 N OAK ST #2"); the parcel ID is the master key, and when a feed lacks one
// the normalized address key is the fallback join.

const SUFFIX: Record<string, string> = {
  STREET: 'ST', STR: 'ST', ST: 'ST', AVENUE: 'AVE', AV: 'AVE', AVE: 'AVE', AVEN: 'AVE',
  ROAD: 'RD', RD: 'RD', DRIVE: 'DR', DRV: 'DR', DR: 'DR', LANE: 'LN', LN: 'LN',
  COURT: 'CT', CRT: 'CT', CT: 'CT', BOULEVARD: 'BLVD', BLVD: 'BLVD', BOUL: 'BLVD',
  CIRCLE: 'CIR', CIRC: 'CIR', CIR: 'CIR', PLACE: 'PL', PL: 'PL', TERRACE: 'TER', TERR: 'TER', TER: 'TER',
  PARKWAY: 'PKWY', PKY: 'PKWY', PKWY: 'PKWY', HIGHWAY: 'HWY', HWY: 'HWY', WAY: 'WAY', WY: 'WAY',
  TRAIL: 'TRL', TRL: 'TRL', LOOP: 'LOOP', PATH: 'PATH', POINT: 'PT', PT: 'PT', SQUARE: 'SQ', SQ: 'SQ',
  COVE: 'CV', CV: 'CV', RUN: 'RUN', PASS: 'PASS', ALLEY: 'ALY', ALY: 'ALY', CROSSING: 'XING', XING: 'XING',
};
const DIR: Record<string, string> = {
  NORTH: 'N', N: 'N', SOUTH: 'S', S: 'S', EAST: 'E', E: 'E', WEST: 'W', W: 'W',
  NORTHEAST: 'NE', NE: 'NE', NORTHWEST: 'NW', NW: 'NW', SOUTHEAST: 'SE', SE: 'SE', SOUTHWEST: 'SW', SW: 'SW',
};
const UNIT = new Set(['APT', 'APARTMENT', 'UNIT', 'STE', 'SUITE', '#', 'LOT', 'BLDG', 'FL', 'RM']);
const ORDINAL_WORDS: Record<string, string> = {
  FIRST: '1ST', SECOND: '2ND', THIRD: '3RD', FOURTH: '4TH', FIFTH: '5TH', SIXTH: '6TH',
  SEVENTH: '7TH', EIGHTH: '8TH', NINTH: '9TH', TENTH: '10TH',
};

export interface ParsedAddress {
  number: string;
  preDir: string;
  name: string;
  suffix: string;
  postDir: string;
  unit: string;
  city: string;
  state: string;
  zip: string;
  line1: string; // standardized delivery line
  key: string; // match key (no unit, no city)
}

export function normalizeAddress(input: string): ParsedAddress {
  let s = (input || '').toUpperCase().replace(/[.,]/g, ' ').replace(/#\s*/g, ' # ').replace(/\s+/g, ' ').trim();
  // Pull ZIP / state / city off the end when present: "... TAMPA FL 33602"
  let zip = '';
  let state = '';
  let city = '';
  const zm = s.match(/\b(\d{5})(?:-\d{4})?$/);
  if (zm) {
    zip = zm[1];
    s = s.slice(0, zm.index).trim();
  }
  const sm = s.match(/\b([A-Z]{2})$/);
  if (sm && !SUFFIX[sm[1]] && !DIR[sm[1]]) {
    state = sm[1];
    s = s.slice(0, sm.index).trim();
  }
  const tokens = s.split(' ').filter(Boolean);
  let i = 0;
  let number = '';
  if (tokens[i] && /^\d+[A-Z]?(-\d+)?$/.test(tokens[i])) number = tokens[i++];
  let preDir = '';
  if (tokens[i] && DIR[tokens[i]] && tokens.length - i > 2) preDir = DIR[tokens[i++]];
  // find unit start
  let unitIdx = tokens.findIndex((t, j) => j >= i && UNIT.has(t));
  const unitTokens = unitIdx >= 0 ? tokens.slice(unitIdx) : [];
  const body = unitIdx >= 0 ? tokens.slice(i, unitIdx) : tokens.slice(i);
  // If city wasn't comma-separated we can't reliably split it; detect the last suffix token.
  let suffixPos = -1;
  for (let j = body.length - 1; j >= 1; j--) {
    if (SUFFIX[body[j]]) {
      suffixPos = j;
      break;
    }
  }
  let nameTokens: string[];
  let suffix = '';
  let postDir = '';
  let rest: string[] = [];
  if (suffixPos >= 0) {
    nameTokens = body.slice(0, suffixPos);
    suffix = SUFFIX[body[suffixPos]];
    rest = body.slice(suffixPos + 1);
    if (rest[0] && DIR[rest[0]]) postDir = DIR[rest.shift() as string];
  } else {
    nameTokens = body;
  }
  if (rest.length && !city) city = rest.join(' ');
  nameTokens = nameTokens.map((t) => ORDINAL_WORDS[t] ?? t);
  const name = nameTokens.join(' ');
  let unit = '';
  if (unitTokens.length) {
    const u = unitTokens.filter((t) => !UNIT.has(t)).join(' ');
    // A unit may be followed by a city when the input had no commas — keep only the first token.
    const [uval, ...cityParts] = u.split(' ');
    unit = uval ? `APT ${uval}` : '';
    if (cityParts.length && !city) city = cityParts.join(' ');
  }
  const line1 = [number, preDir, name, suffix, postDir, unit].filter(Boolean).join(' ');
  const key = [number, preDir, name, suffix, postDir].filter(Boolean).join(' ') + (zip ? `|${zip}` : '');
  return { number, preDir, name, suffix, postDir, unit, city, state, zip, line1, key };
}

/** Normalize an owner name into a comparable token set. Handles "LAST, FIRST M", trusts, estates, et al. */
export function ownerTokens(name: string): string[] {
  let s = (name || '').toUpperCase();
  let reversed = false;
  if (s.includes(',')) {
    const [last, first] = s.split(',', 2);
    s = `${first} ${last}`;
    reversed = true;
  }
  void reversed;
  s = s
    .replace(/\b(ESTATE OF|EST OF|THE|ET AL|ETAL|ET UX|ETUX|JR|SR|II|III|IV|TRUSTEE|TR|REVOCABLE|LIVING|TRUST|LLC|INC|H\/W|&|AND)\b/g, ' ')
    .replace(/[^A-Z ]/g, ' ');
  return s
    .split(/\s+/)
    .filter((t) => t.length > 1) // drop middle initials
    .sort();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** 0..1 similarity between two owner names using best token alignment. */
export function ownerSimilarity(a: string, b: string): number {
  const ta = ownerTokens(a);
  const tb = ownerTokens(b);
  if (!ta.length || !tb.length) return 0;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  let total = 0;
  for (const t of short) {
    let best = 0;
    for (const u of long) {
      const sim = 1 - levenshtein(t, u) / Math.max(t.length, u.length);
      if (sim > best) best = sim;
    }
    total += best;
  }
  return total / short.length;
}

/** Same street number + ZIP, near-identical street name (handles typos like "MAGNOLA" vs "MAGNOLIA"). */
export function fuzzyAddressMatch(a: ParsedAddress, b: ParsedAddress): number {
  if (!a.number || a.number !== b.number) return 0;
  if (a.zip && b.zip && a.zip !== b.zip) return 0;
  const na = `${a.preDir} ${a.name} ${a.suffix}`.trim();
  const nb = `${b.preDir} ${b.name} ${b.suffix}`.trim();
  return 1 - levenshtein(na, nb) / Math.max(na.length, nb.length, 1);
}
