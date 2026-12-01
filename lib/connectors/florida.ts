// Simulated Florida pilot feeds (Duval, Hillsborough, Orange).
// Two layers, mirroring the real data landscape:
//  1. A statewide tax roll (FL DOR NAL-style): parcel, owner, mailing address, values, last sale.
//  2. Daily distress filings from clerk/tax-collector/code offices, rendered the messy way
//     county systems actually publish them (inconsistent casing, spelled-out suffixes,
//     "LAST, FIRST" owners, missing parcel IDs, occasional typos).
// Everything is generated from a seeded PRNG so it is reproducible.

import { PILOT_COUNTIES } from '../geo';
import type { ListType, RawRecord, SourceRegistryRow } from '../types';
import { rng } from '../util';

const FIRST = ['JAMES', 'MARY', 'ROBERT', 'PATRICIA', 'JOHN', 'JENNIFER', 'MICHAEL', 'LINDA', 'DAVID', 'ELIZABETH', 'WILLIAM', 'BARBARA', 'RICHARD', 'SUSAN', 'JOSEPH', 'JESSICA', 'THOMAS', 'KAREN', 'CHARLES', 'NANCY', 'CARLOS', 'MARIA', 'LUIS', 'ROSA', 'ANTHONY', 'DOROTHY', 'KEVIN', 'SANDRA', 'BRIAN', 'DONNA', 'GEORGE', 'CAROL', 'EDWARD', 'RUTH', 'RONALD', 'SHARON', 'DENISE', 'TERRENCE', 'GLORIA', 'HAROLD'];
const LAST = ['SMITH', 'JOHNSON', 'WILLIAMS', 'BROWN', 'JONES', 'GARCIA', 'MILLER', 'DAVIS', 'RODRIGUEZ', 'MARTINEZ', 'HERNANDEZ', 'LOPEZ', 'WILSON', 'ANDERSON', 'THOMAS', 'TAYLOR', 'MOORE', 'JACKSON', 'MARTIN', 'LEE', 'PEREZ', 'THOMPSON', 'WHITE', 'HARRIS', 'SANCHEZ', 'CLARK', 'RAMIREZ', 'LEWIS', 'ROBINSON', 'WALKER', 'YOUNG', 'ALLEN', 'KING', 'WRIGHT', 'SCOTT', 'TORRES', 'NGUYEN', 'HILL', 'FLORES', 'GREEN'];
const STREETS = ['OAK', 'MAGNOLIA', 'PINE', 'CYPRESS', 'PALMETTO', 'HICKORY', 'LAKEVIEW', 'RIVERSIDE', 'SUNSET', 'ORANGE BLOSSOM', 'CEDAR', 'WILLOW', 'MAPLE', 'BAYSHORE', 'HIBISCUS', 'CORAL', 'HERON', 'PELICAN', 'TIMBERLANE', 'MOSS CREEK', 'EDGEWOOD', 'COLONIAL', 'FAIRFAX', 'KINGSLEY', 'LIVE OAK'];
const SUFFIXES: [string, string][] = [['ST', 'STREET'], ['AVE', 'AVENUE'], ['DR', 'DRIVE'], ['RD', 'ROAD'], ['LN', 'LANE'], ['CT', 'COURT'], ['BLVD', 'BOULEVARD'], ['CIR', 'CIRCLE'], ['TER', 'TERRACE'], ['WAY', 'WAY']];
const DIRS: [string, string][] = [['', ''], ['', ''], ['', ''], ['N', 'NORTH'], ['S', 'SOUTH'], ['E', 'EAST'], ['W', 'WEST']];
const LENDERS = ['WELLS FARGO BANK NA', 'U.S. BANK NATIONAL ASSOCIATION', 'NATIONSTAR MORTGAGE LLC', 'LAKEVIEW LOAN SERVICING LLC', 'FREEDOM MORTGAGE CORP', 'PENNYMAC LOAN SERVICES LLC', 'MIDFIRST BANK'];
const VIOLATIONS = ['UNSAFE STRUCTURE', 'OVERGROWN LOT / HIGH GRASS', 'UNPERMITTED WORK', 'JUNK / INOPERABLE VEHICLES', 'ROOF IN DISREPAIR', 'BOARDED / VACANT STRUCTURE'];
const OOS = [
  { city: 'ATLANTA', st: 'GA', zip: '30318', ac: '404' },
  { city: 'SEATTLE', st: 'WA', zip: '98103', ac: '206' },
  { city: 'TACOMA', st: 'WA', zip: '98405', ac: '253' },
  { city: 'BROOKLYN', st: 'NY', zip: '11221', ac: '718' },
  { city: 'CHARLOTTE', st: 'NC', zip: '28205', ac: '704' },
  { city: 'CHICAGO', st: 'IL', zip: '60619', ac: '773' },
  { city: 'DALLAS', st: 'TX', zip: '75216', ac: '214' },
];

export interface Parcel {
  parcelId: string;
  county: string;
  state: 'FL';
  market: string;
  number: string;
  preDir: [string, string];
  street: string;
  suffix: [string, string];
  unit?: string;
  city: string;
  zip: string;
  propertyType: 'SFR' | 'CONDO' | 'LAND' | 'COMMERCIAL' | 'MULTI';
  beds: number;
  baths: number;
  sqft: number;
  yearBuilt: number;
  justValue: number;
  loanBalance: number;
  ownerFirst: string;
  ownerLast: string;
  ownerMiddle: string;
  coOwner?: string;
  mailing: { line: string; city: string; st: string; zip: string; ac: string };
  absentee: boolean;
  homestead: boolean;
  protectedRecord: boolean;
  lastSalePrice: number;
  lastSaleDate: string;
  renovatedSale: boolean;
  distressProne: boolean;
  lat: number;
  lng: number;
}

// Approximate ZIP centroids for the pilot ZIPs (parcels are scattered around them).
export const ZIP_CENTROIDS: Record<string, [number, number]> = {
  '32205': [30.3166, -81.7211], '32207': [30.2905, -81.6396], '32208': [30.3925, -81.6829], '32210': [30.2669, -81.7473], '32244': [30.2215, -81.7533],
  '33603': [27.9853, -82.4625], '33604': [28.0131, -82.4552], '33610': [27.9953, -82.3812], '33612': [28.0503, -82.4501], '33619': [27.9384, -82.3757],
  '32805': [28.5303, -81.4053], '32808': [28.5785, -81.4398], '32811': [28.5132, -81.4529], '32822': [28.4920, -81.2898], '32839': [28.4887, -81.4022],
};

const g = globalThis as unknown as { __roll?: Parcel[] };

/** Statewide tax-roll extract for the pilot counties (stand-in for the FL DOR NAL + SDF files). */
export function taxRoll(): Parcel[] {
  if (g.__roll) return g.__roll;
  const out: Parcel[] = [];
  const today = Date.now();
  for (const c of PILOT_COUNTIES) {
    const r = rng(`roll:${c.county}`);
    for (let i = 0; i < 240; i++) {
      const pt = r.next();
      const propertyType = pt < 0.8 ? 'SFR' : pt < 0.89 ? 'CONDO' : pt < 0.94 ? 'LAND' : pt < 0.97 ? 'COMMERCIAL' : 'MULTI';
      const zip = r.pick(c.zips);
      const sqft = propertyType === 'LAND' ? 0 : r.int(850, 2900);
      const beds = propertyType === 'LAND' ? 0 : Math.max(2, Math.min(5, Math.round(sqft / 550)));
      const baths = propertyType === 'LAND' ? 0 : Math.max(1, Math.min(3.5, Math.round((sqft / 900) * 2) / 2));
      const zipFactor = 0.75 + (c.zips.indexOf(zip as never) / c.zips.length) * 0.6;
      const ppsf = r.int(105, 190) * zipFactor;
      const justValue = propertyType === 'LAND' ? r.int(18, 60) * 1000 : Math.round((sqft * ppsf) / 1000) * 1000;
      const absentee = r.chance(0.27);
      const oos = absentee && r.chance(0.45) ? r.pick(OOS) : null;
      const ownerFirst = r.pick(FIRST);
      const ownerLast = r.pick(LAST);
      const number = String(r.int(100, 9899));
      const street = r.pick(STREETS);
      const suffix = r.pick(SUFFIXES);
      const preDir = r.pick(DIRS);
      const loanRatio = r.chance(0.22) ? 0 : r.next() * 0.95;
      const renovatedSale = r.chance(0.12);
      const saleDaysAgo = renovatedSale ? r.int(10, 175) : r.int(400, 6000);
      const mailing = oos
        ? { line: `${r.int(100, 9999)} ${r.pick(STREETS)} ${r.pick(SUFFIXES)[0]}`, city: oos.city, st: oos.st, zip: oos.zip, ac: oos.ac }
        : absentee
          ? { line: `${r.int(100, 9999)} ${r.pick(STREETS)} ${r.pick(SUFFIXES)[0]}`, city: c.city, st: 'FL', zip: r.pick(c.zips), ac: c.areaCodes[0] }
          : { line: '', city: c.city, st: 'FL', zip, ac: r.pick(c.areaCodes) };
      const p: Parcel = {
        parcelId: `${c.county.slice(0, 2).toUpperCase()}-${String(100000 + i * 37 + r.int(0, 30)).padStart(7, '0')}-${r.int(1000, 9999)}`,
        county: c.county,
        state: 'FL',
        market: c.market,
        number,
        preDir,
        street,
        suffix,
        unit: propertyType === 'CONDO' ? String(r.int(101, 412)) : undefined,
        city: c.city,
        zip,
        propertyType,
        beds,
        baths,
        sqft,
        yearBuilt: r.int(1948, 2012),
        justValue,
        loanBalance: Math.round((justValue * loanRatio) / 1000) * 1000,
        ownerFirst,
        ownerLast,
        ownerMiddle: String.fromCharCode(65 + r.int(0, 25)),
        coOwner: r.chance(0.3) ? `${r.pick(FIRST)} ${ownerLast}` : undefined,
        mailing,
        absentee,
        homestead: !absentee && r.chance(0.85),
        protectedRecord: r.chance(0.012),
        lastSalePrice: renovatedSale ? Math.round((justValue * (1.12 + r.next() * 0.2)) / 500) * 500 : Math.round((justValue * (0.35 + r.next() * 0.4)) / 500) * 500,
        lastSaleDate: new Date(today - saleDaysAgo * 86400000).toISOString().slice(0, 10),
        renovatedSale,
        distressProne: r.chance(0.3),
        lat: ZIP_CENTROIDS[zip][0] + (r.next() - 0.5) * 0.045,
        lng: ZIP_CENTROIDS[zip][1] + (r.next() - 0.5) * 0.05,
      };
      if (!p.mailing.line) p.mailing.line = addressLine(p);
      out.push(p);
    }
  }
  g.__roll = out;
  return out;
}

export function addressLine(p: Parcel): string {
  return [p.number, p.preDir[0], p.street, p.suffix[0], p.unit ? `APT ${p.unit}` : ''].filter(Boolean).join(' ');
}

/** Render an address the inconsistent way county systems do. */
function messyAddress(p: Parcel, r: ReturnType<typeof rng>): string {
  const longSuffix = r.chance(0.45);
  const longDir = r.chance(0.5);
  let street = p.street;
  if (r.chance(0.08) && street.length > 5) {
    const k = r.int(1, street.length - 2);
    street = street.slice(0, k) + street.slice(k + 1); // dropped-letter typo
  }
  const unit = p.unit ? r.pick([`APT ${p.unit}`, `#${p.unit}`, `UNIT ${p.unit}`]) : '';
  const parts = [p.number, longDir ? p.preDir[1] : p.preDir[0], street, longSuffix ? p.suffix[1] : p.suffix[0], unit].filter(Boolean);
  let s = parts.join(' ');
  if (r.chance(0.6)) s += `, ${p.city}, FL`;
  if (r.chance(0.7)) s += ` ${p.zip}`;
  if (r.chance(0.35)) s = s.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
  return s;
}

function messyOwner(p: Parcel, r: ReturnType<typeof rng>, listType: ListType): string {
  const fmt = r.int(0, 2);
  const base =
    fmt === 0 ? `${p.ownerLast}, ${p.ownerFirst} ${p.ownerMiddle}` : fmt === 1 ? `${p.ownerFirst} ${p.ownerMiddle} ${p.ownerLast}` : `${p.ownerFirst} ${p.ownerLast}`;
  if (listType === 'probate') return `ESTATE OF ${p.ownerFirst} ${p.ownerLast}`;
  if (p.coOwner && r.chance(0.5)) return `${base} ET AL`;
  return base;
}

const LIST_VOLUME: Record<ListType, number> = { preforeclosure: 4, tax_delinquent: 5, code_violation: 3, probate: 2, eviction: 2, vacant: 0 };

/** Pull one source's records for one calendar day. Same inputs => same records (idempotent). */
export function pullFloridaSource(src: SourceRegistryRow, day: string): RawRecord[] {
  const roll = taxRoll().filter((p) => p.county === src.county);
  const r = rng(`${src.id}|${day}`);
  const n = r.int(Math.max(1, LIST_VOLUME[src.listType] - 2), LIST_VOLUME[src.listType] + 1);
  const pool = roll.filter((p) => p.distressProne);
  const dayMs = new Date(day + 'T12:00:00Z').getTime();
  const out: RawRecord[] = [];
  for (let i = 0; i < n; i++) {
    let p = r.chance(0.75) ? r.pick(pool) : r.pick(roll);
    // A lender can only foreclose where there is a loan.
    if (src.listType === 'preforeclosure' && !p.loanBalance) p = r.pick(pool.filter((x) => x.loanBalance > 0));
    const caseNo = `${src.county.slice(0, 2).toUpperCase()}-${day.slice(0, 4)}-${src.listType.slice(0, 2).toUpperCase()}-${r.int(10000, 99999)}`;
    const back = src.listType === 'probate' ? r.int(2, 55) : src.listType === 'tax_delinquent' ? r.int(0, 20) : r.int(0, 3);
    const filingDate = new Date(dayMs - back * 86400000).toISOString().slice(0, 10);
    const rec: RawRecord = {
      id: `${src.id}:${caseNo}`,
      sourceId: src.id,
      county: src.county,
      state: 'FL',
      listType: src.listType,
      pulledAt: new Date(dayMs).toISOString(),
      caseNumber: caseNo,
      filingDate,
      rawAddress: messyAddress(p, r),
      rawOwner: messyOwner(p, r, src.listType),
      parcelId: r.chance(src.listType === 'code_violation' ? 0.45 : 0.78) ? p.parcelId : undefined,
    };
    if (src.listType === 'preforeclosure') {
      rec.plaintiff = r.pick(LENDERS);
      rec.amount = Math.round((p.loanBalance || p.justValue * 0.6) / 100) * 100;
      if (r.chance(0.35)) rec.saleDate = new Date(dayMs + r.int(18, 75) * 86400000).toISOString().slice(0, 10);
      rec.status = 'OPEN';
    } else if (src.listType === 'tax_delinquent') {
      rec.taxYearsOwed = r.int(1, 4);
      rec.amount = Math.round(p.justValue * 0.018 * rec.taxYearsOwed);
      rec.status = r.chance(0.15) ? 'CERTIFICATE SOLD' : 'UNPAID';
      if (r.chance(0.25)) rec.saleDate = new Date(dayMs + r.int(30, 120) * 86400000).toISOString().slice(0, 10);
    } else if (src.listType === 'code_violation') {
      rec.violationType = r.pick(VIOLATIONS);
      rec.amount = r.int(2, 60) * 50;
      rec.status = 'OPEN';
    } else if (src.listType === 'probate') {
      const prFirst = r.pick(FIRST);
      const far = r.chance(0.5) ? r.pick(OOS) : null;
      rec.personalRepresentative = {
        name: `${prFirst} ${p.ownerLast}`,
        mailingAddress: far ? `${r.int(100, 9999)} ${r.pick(STREETS)} ST, ${far.city}, ${far.st} ${far.zip}` : `${r.int(100, 9999)} ${r.pick(STREETS)} AVE, ${p.city}, FL ${p.zip}`,
      };
      rec.status = 'OPEN';
    } else if (src.listType === 'eviction') {
      rec.plaintiff = `${p.ownerFirst} ${p.ownerLast}`;
      rec.status = 'OPEN';
    }
    out.push(rec);
  }
  return out;
}

export function rollByParcel(): Map<string, Parcel> {
  const m = new Map<string, Parcel>();
  for (const p of taxRoll()) m.set(p.parcelId, p);
  return m;
}
