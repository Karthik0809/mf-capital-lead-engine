import type { ListType, ModuleSetting, Settings, SourceRegistryRow } from './types';
import { daysAgo } from './util';

const FL_OFFICES: Record<Exclude<ListType, 'vacant'>, { office: string; reportType: string; method: SourceRegistryRow['retrievalMethod']; freq: SourceRegistryRow['frequency'] }> = {
  preforeclosure: { office: 'Clerk of Court: Official Records', reportType: 'LIS PENDENS (doc type LP)', method: 'vendor', freq: 'daily' },
  tax_delinquent: { office: 'Tax Collector', reportType: 'Unpaid tax roll / tax deed applications', method: 'bulk_download', freq: 'monthly' },
  code_violation: { office: 'City Code Enforcement', reportType: 'Open code cases', method: 'api', freq: 'daily' },
  probate: { office: 'Clerk of Court: Probate', reportType: 'Estate / probate new cases', method: 'web_search_page', freq: 'daily' },
  eviction: { office: 'Clerk of Court: Civil (landlord-tenant)', reportType: 'Eviction new cases', method: 'web_search_page', freq: 'daily' },
};

export function defaultRegistry(): SourceRegistryRow[] {
  const rows: SourceRegistryRow[] = [];
  for (const county of ['Duval', 'Hillsborough', 'Orange']) {
    for (const lt of Object.keys(FL_OFFICES) as Exclude<ListType, 'vacant'>[]) {
      const o = FL_OFFICES[lt];
      const slug = county.toLowerCase();
      rows.push({
        id: `fl-${slug}-${lt}`,
        county,
        state: 'FL',
        listType: lt,
        office: `${county} County ${o.office}`,
        sourceUrl:
          lt === 'preforeclosure'
            ? `https://vendor.example/feeds/fl/${slug}/lis-pendens`
            : lt === 'code_violation'
              ? `https://opendata.${slug}.example/code-cases.json`
              : `https://${slug}clerk.example/search?type=${lt}`,
        reportType: o.reportType,
        filters: 'filed in last 7 days; single-family land use (0100)',
        retrievalMethod: o.method,
        frequency: o.freq,
        requestOnly: false,
        termsChecked: daysAgo(20).slice(0, 10),
        lastSuccess: null,
        connector: 'fl_sim',
        status: 'green',
      });
    }
  }
  // Realistic exceptions the pipeline must respect:
  const hTax = rows.find((r) => r.id === 'fl-hillsborough-tax_delinquent')!;
  hTax.requestOnly = true;
  hTax.retrievalMethod = 'records_request';
  hTax.office = 'Hillsborough County Tax Collector (Chapter 119 request)';
  const oProb = rows.find((r) => r.id === 'fl-orange-probate')!;
  oProb.termsChecked = null; // nobody has confirmed the site's terms allow automated access
  rows.push({
    id: 'il-cook-code_violation',
    county: 'Cook',
    state: 'IL',
    listType: 'code_violation',
    office: 'City of Chicago Department of Buildings',
    sourceUrl: 'https://data.cityofchicago.org/resource/22u3-xenr.json',
    reportType: 'Building Violations (OPEN)',
    filters: "violation_status='OPEN', newest first",
    retrievalMethod: 'api',
    frequency: 'daily',
    requestOnly: false,
    termsChecked: daysAgo(5).slice(0, 10),
    lastSuccess: null,
    connector: 'chicago_socrata',
    status: 'green',
  });
  return rows;
}

export const MODULES: Omit<ModuleSetting, 'enabled'>[] = [
  { id: 'm1', name: 'Data extraction', trigger: 'Schedule 6:00 AM', monthlyCost: 0 },
  { id: 'm2', name: 'Clean, dedupe, match', trigger: 'After m1', monthlyCost: 0 },
  { id: 'm3', name: 'Property score', trigger: 'After m2', monthlyCost: 0 },
  { id: 'm4', name: 'Skip tracing', trigger: 'After m3 (score ≥ cutoff)', monthlyCost: 0 },
  { id: 'm5', name: 'Compliance gate', trigger: 'Before every touch', monthlyCost: 0 },
  { id: 'm6', name: 'Outreach & nurturing', trigger: '8:00 AM onward', monthlyCost: 0 },
  { id: 'm7', name: 'Seller qualification (Agent 3)', trigger: 'Every inbound reply', monthlyCost: 0 },
  { id: 'm8', name: 'Underwriting & offer prep', trigger: 'Lead becomes HOT', monthlyCost: 0 },
  { id: 'm9', name: 'Geo farming', trigger: 'Monthly mail drop', monthlyCost: 0 },
  { id: 'm10', name: 'Digital ads', trigger: 'Campaign launch / daily delivery', monthlyCost: 0 },
  { id: 'm11', name: 'Agent outreach (5-5-5)', trigger: 'Daily list at 8:00 AM', monthlyCost: 0 },
  { id: 'm12', name: 'Dispositions (Agent 4)', trigger: 'Offer approved', monthlyCost: 0 },
  { id: 'm13', name: 'Market Scout (Agent 1)', trigger: 'Daily check for Redfin release', monthlyCost: 0 },
  { id: 'm14', name: 'KPI tracking', trigger: 'Live', monthlyCost: 0 },
];

export function defaultSettings(): Settings {
  return {
    id: 'settings',
    buyBox: { minValue: 70000, maxValue: 400000, propertyTypes: ['SFR'], minEquityPct: 30 },
    scoreCutoffForSkipTrace: 50,
    skipTraceDailyCap: 6,
    skipTraceCostPerRecord: 0.18,
    assignmentFee: 12500,
    maoPct: 0.7,
    hotTimelineDays: 60,
    companyAddress: 'BrightPath Home Buyers, 100 Main St Suite 200, Jacksonville, FL 32202',
    unsubscribeUrl: 'https://brightpath.example/unsubscribe',
    smsVariantCursor: 0,
    emailVariantCursor: 0,
    reedPhone: '(904) 555-0142',
    modules: MODULES.map((m) => ({ ...m, enabled: true })),
    farmZipCount: 5,
    attorneySignoff: {},
  };
}
