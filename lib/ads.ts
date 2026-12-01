// Module 10: digital ads. Campaigns run on Meta (through REI Transfer, Reed = Source Partner) and
// Google. Every ad is checked against housing-ad rules before it can run: Special Ad Category
// HOUSING on Meta, no age/gender/ZIP targeting, at least a 15-mile radius, no lookalike audiences,
// and Fair Housing language. Performance is judged on cost per QUALIFIED appointment, not per lead.
// Ad delivery numbers are simulated (no ad accounts are connected); leads from the Meta lead form
// flow into the real AI qualification agent and are attributed back to their campaign.

import { addSpend } from './ctx';
import type { Store } from './store';
import type { Lead } from './types';
import { rng, uid } from './util';

export interface Campaign {
  id: string;
  platform: 'meta' | 'google';
  name: string;
  market: string;
  specialAdCategory?: 'HOUSING' | null;
  geo: { type: 'radius'; miles: number; center: string } | { type: 'zips'; zips: string[] };
  ageMin: number;
  ageMax: number;
  genders: 'all' | 'male' | 'female';
  audiences: string[]; // e.g. "customer list: county list owners", "lookalike: past sellers"
  headline: string;
  primary: string;
  dailyBudget: number;
  status: 'active' | 'paused' | 'draft' | 'rejected';
  startedAt: string;
  sourcePartner: string;
  issues?: AdIssue[];
}

export interface AdIssue { rule: string; severity: 'block' | 'warn'; detail: string }

const FAIR_HOUSING = /\b(perfect for (a )?(young )?famil(y|ies)|no kids|no children|adults only|christian|church|singles only|no section ?8|young professionals|mature (couple|adults?)|able[- ]bodied|ethnic|integrated neighborhood|exclusive neighborhood|bachelor)\b/i;

export function checkAd(c: Pick<Campaign, 'platform' | 'specialAdCategory' | 'geo' | 'ageMin' | 'ageMax' | 'genders' | 'audiences' | 'headline' | 'primary'>): AdIssue[] {
  const out: AdIssue[] = [];
  if (c.platform === 'meta' && c.specialAdCategory !== 'HOUSING') out.push({ rule: 'Special Ad Category', severity: 'block', detail: 'Real estate ads on Meta must run in the HOUSING special ad category' });
  if (c.geo.type === 'zips') out.push({ rule: 'No ZIP targeting', severity: 'block', detail: 'Housing ads cannot target ZIP codes. Use a radius (ZIP-level farming runs through mail)' });
  if (c.geo.type === 'radius' && c.geo.miles < 15) out.push({ rule: 'Minimum radius', severity: 'block', detail: `Radius ${c.geo.miles} mi is below the 15-mile minimum for housing ads` });
  if (c.ageMin > 18 || c.ageMax < 65) out.push({ rule: 'No age targeting', severity: 'block', detail: `Age ${c.ageMin}-${c.ageMax}: housing ads must include all adults (18-65+)` });
  if (c.genders !== 'all') out.push({ rule: 'No gender targeting', severity: 'block', detail: 'Housing ads must target all genders' });
  if (c.audiences.some((a) => a.toLowerCase().startsWith('lookalike'))) out.push({ rule: 'No lookalike audiences', severity: 'block', detail: 'Lookalike audiences are not available for housing ads' });
  const copy = `${c.headline} ${c.primary}`;
  const fh = copy.match(FAIR_HOUSING);
  if (fh) out.push({ rule: 'Fair Housing language', severity: 'block', detail: `"${fh[0]}" describes who should live there: rewrite around the property and the offer` });
  if (!/brightpath/i.test(copy)) out.push({ rule: 'Honest sender', severity: 'warn', detail: 'Name BrightPath Home Buyers in the ad so the seller knows who is asking' });
  if (/\b(guarantee[d]?|highest price|top dollar)\b/i.test(copy)) out.push({ rule: 'No misleading claims', severity: 'warn', detail: 'Avoid promising a guaranteed or top price: offers depend on the property' });
  return out;
}

const HEADLINES = ['Sell your [City] house as-is', 'Get a cash offer in 24 hours', 'Behind on payments? Talk to a local buyer', 'Inherited a house you don\'t want?', 'No repairs. No showings. No fees.'];
const PRIMARY = [
  'BrightPath Home Buyers buys houses in [City] for cash, in any condition. Pick your closing date. No agent fees.',
  'Tired of repairs or a tenant headache? BrightPath Home Buyers makes a fair cash offer on your [City] house, as-is.',
  'Facing a deadline? BrightPath Home Buyers can close fast in [City]. Get a no-obligation cash offer today.',
];

export function draftCreatives(city: string, seed: string) {
  const r = rng(`creative:${city}:${seed}`);
  return Array.from({ length: 3 }, (_, i) => {
    const headline = HEADLINES[(r.int(0, 99) + i) % HEADLINES.length].replace('[City]', city);
    const primary = PRIMARY[(r.int(0, 99) + i) % PRIMARY.length].replace(/\[City\]/g, city);
    return { headline, primary, issues: checkAd({ platform: 'meta', specialAdCategory: 'HOUSING', geo: { type: 'radius', miles: 20, center: city }, ageMin: 18, ageMax: 65, genders: 'all', audiences: [], headline, primary }) };
  });
}

/** Simulated delivery for a campaign up to today (deterministic per campaign and day). */
function delivery(c: Campaign, days: number) {
  if (c.status !== 'active' && c.status !== 'paused') return { spend: 0, impressions: 0, clicks: 0, formLeads: 0, simAppts: 0 };
  const r = rng(`ads:${c.id}`);
  const cpm = c.platform === 'meta' ? 14 + r.next() * 8 : 38 + r.next() * 20;
  const ctr = c.platform === 'meta' ? 0.009 + r.next() * 0.006 : 0.045 + r.next() * 0.03;
  const cvr = c.platform === 'meta' ? 0.08 + r.next() * 0.05 : 0.06 + r.next() * 0.04;
  const apptRate = c.platform === 'meta' ? 0.11 + r.next() * 0.06 : 0.16 + r.next() * 0.08;
  const spend = Math.round(c.dailyBudget * days * (c.status === 'paused' ? 0.4 : 1) * 100) / 100;
  const impressions = Math.round((spend / cpm) * 1000);
  const clicks = Math.round(impressions * ctr);
  const formLeads = Math.round(clicks * cvr);
  return { spend, impressions, clicks, formLeads, simAppts: Math.round(formLeads * apptRate) };
}

export async function adsReport(s: Store) {
  const [campaigns, leads] = await Promise.all([s.all<Campaign>('ads'), s.all<Lead>('leads')]);
  const now = Date.now();
  const rows = campaigns.map((c) => {
    const days = Math.max(0, Math.round((now - new Date(c.startedAt).getTime()) / 86400000));
    const d = delivery(c, days);
    const own = leads.filter((l) => l.firstTouch.campaignId === c.id);
    const appts = d.simAppts + own.filter((l) => l.appointment).length;
    const formLeads = d.formLeads + own.length;
    return {
      ...c, days, ...d, formLeads, liveLeads: own.length, appts,
      cpl: formLeads ? d.spend / formLeads : null, costPerAppt: appts ? d.spend / appts : null,
      issues: checkAd(c),
    };
  });
  const totals = rows.reduce((a, r) => ({ spend: a.spend + r.spend, leads: a.leads + r.formLeads, appts: a.appts + r.appts }), { spend: 0, leads: 0, appts: 0 });
  return { rows: rows.sort((a, b) => (a.costPerAppt ?? 1e9) - (b.costPerAppt ?? 1e9)), totals, retargetAudience: leads.filter((l) => l.contact?.emails.some((e) => e.valid && !e.unsubscribed)).length };
}

export async function saveCampaign(s: Store, input: Omit<Campaign, 'id' | 'startedAt' | 'status' | 'sourcePartner' | 'issues'> & { launch?: boolean }) {
  const issues = checkAd(input);
  const blocked = issues.some((i) => i.severity === 'block');
  const c: Campaign = { ...input, id: uid('cmp'), startedAt: new Date().toISOString(), status: blocked ? 'rejected' : input.launch ? 'active' : 'draft', sourcePartner: input.platform === 'meta' ? 'Reed' : 'Chase', issues };
  delete (c as { launch?: boolean }).launch;
  await s.put('ads', c);
  if (c.status === 'active') await addSpend(s, 'm10', c.dailyBudget, `Campaign ${c.name} (day 1)`);
  return c;
}

export function seedCampaigns(): Campaign[] {
  const d = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  return [
    { id: 'cmp_meta_jax', platform: 'meta', name: 'Meta · Sell as-is · Jacksonville', market: 'Jacksonville', specialAdCategory: 'HOUSING', geo: { type: 'radius', miles: 25, center: 'Jacksonville, FL' }, ageMin: 18, ageMax: 65, genders: 'all', audiences: ['customer list: county list owners'], headline: 'Sell your Jacksonville house as-is', primary: 'BrightPath Home Buyers buys houses in Jacksonville for cash, in any condition. Pick your closing date. No agent fees.', dailyBudget: 35, status: 'active', startedAt: d(24), sourcePartner: 'Reed' },
    { id: 'cmp_meta_tpa', platform: 'meta', name: 'Meta · Behind on payments · Tampa', market: 'Tampa', specialAdCategory: 'HOUSING', geo: { type: 'radius', miles: 20, center: 'Tampa, FL' }, ageMin: 18, ageMax: 65, genders: 'all', audiences: [], headline: 'Behind on payments? Talk to a local buyer', primary: 'Facing a deadline? BrightPath Home Buyers can close fast in Tampa. Get a no-obligation cash offer today.', dailyBudget: 30, status: 'active', startedAt: d(18), sourcePartner: 'Reed' },
    { id: 'cmp_google_orl', platform: 'google', name: 'Google · "sell my house fast" · Orlando', market: 'Orlando', specialAdCategory: null, geo: { type: 'radius', miles: 20, center: 'Orlando, FL' }, ageMin: 18, ageMax: 65, genders: 'all', audiences: [], headline: 'Sell your Orlando house as-is', primary: 'BrightPath Home Buyers makes a fair cash offer on your Orlando house, as-is. No repairs, no showings.', dailyBudget: 40, status: 'active', startedAt: d(21), sourcePartner: 'Chase' },
    { id: 'cmp_meta_old', platform: 'meta', name: 'Meta · Inherited house · Jacksonville (paused)', market: 'Jacksonville', specialAdCategory: 'HOUSING', geo: { type: 'radius', miles: 15, center: 'Jacksonville, FL' }, ageMin: 18, ageMax: 65, genders: 'all', audiences: [], headline: "Inherited a house you don't want?", primary: 'BrightPath Home Buyers helps heirs sell inherited houses in Jacksonville for cash, as-is.', dailyBudget: 20, status: 'paused', startedAt: d(40), sourcePartner: 'Reed' },
  ];
}
