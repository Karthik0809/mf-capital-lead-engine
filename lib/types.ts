// Shared domain model. One Lead = one property + its owner, from first discovery to closing.

export type ListType =
  | 'preforeclosure'
  | 'tax_delinquent'
  | 'code_violation'
  | 'probate'
  | 'eviction'
  | 'vacant'; // driving for dollars: run-down / vacant-looking houses spotted in person

export type RetrievalMethod = 'api' | 'bulk_download' | 'vendor' | 'records_request' | 'web_search_page';

export interface SourceRegistryRow {
  id: string;
  county: string;
  state: string;
  listType: ListType;
  office: string;
  sourceUrl: string;
  reportType: string;
  filters: string;
  retrievalMethod: RetrievalMethod;
  frequency: 'daily' | 'weekly' | 'monthly' | 'on_release';
  requestOnly: boolean;
  termsChecked: string | null; // ISO date someone confirmed automated access is allowed
  lastSuccess: string | null;
  connector: 'fl_sim' | 'chicago_socrata';
  status: 'green' | 'yellow' | 'red';
  statusNote?: string;
}

export interface RawRecord {
  id: string; // sourceId + case/instrument number => idempotent
  sourceId: string;
  county: string;
  state: string;
  listType: ListType;
  pulledAt: string;
  caseNumber: string;
  filingDate: string;
  rawAddress: string;
  rawOwner: string;
  parcelId?: string;
  saleDate?: string;
  amount?: number;
  plaintiff?: string;
  personalRepresentative?: { name: string; mailingAddress: string };
  violationType?: string;
  taxYearsOwed?: number;
  photo?: string; // driving-for-dollars photo (compressed JPEG data URL)
  observations?: string[];
  status?: string;
  payload?: Record<string, unknown>;
  matchedLeadId?: string;
  matchMethod?: string;
}

export interface Signal {
  listType: ListType;
  sourceId: string;
  rawId: string;
  caseNumber: string;
  filingDate: string;
  saleDate?: string;
  amount?: number;
  detail?: string;
  closedReason?: string; // e.g. foreclosure dismissed on the weekly re-check
  checkedAt?: string;
}

export type PhoneType = 'mobile' | 'landline' | 'voip';

export interface Phone {
  number: string; // E.164-ish: +1XXXXXXXXXX
  type: PhoneType;
  valid: boolean;
  dnc: { national: boolean; state: boolean; internal: boolean };
  consentSms?: { source: string; wording: string; at: string };
  consentAiVoice?: { source: string; at: string };
}

export interface Contact {
  name: string;
  role: 'owner' | 'personal_representative';
  phones: Phone[];
  emails: { address: string; valid: boolean; unsubscribed?: boolean }[];
  mailingAddress: string;
  timezone: string;
}

export type LeadStatus =
  | 'new'
  | 'needs_review'
  | 'scored'
  | 'skip_traced'
  | 'gated'
  | 'in_outreach'
  | 'conversing'
  | 'hot'
  | 'warm'
  | 'cold'
  | 'do_not_contact'
  | 'escalated'
  | 'under_contract'
  | 'assigned'
  | 'closed';

export interface ScoreBreakdown {
  total: number;
  parts: { factor: string; points: number; note?: string }[];
  flags: string[];
}

export interface QualAnswers {
  isOwner?: 'yes' | 'no' | 'partial';
  reason?: string;
  motivationGroup?: 'condition_burden' | 'financial_pressure' | 'life_change' | 'sale_circumstances' | 'unclear';
  timelineDays?: number;
  timelineText?: string;
  condition?: { items: string[]; level: 'none' | 'light' | 'moderate' | 'heavy'; text: string };
  occupancy?: 'owner' | 'tenant' | 'vacant';
  askingPrice?: number | null; // null = declined to say
  mortgage?: { hasMortgage: boolean; behind?: boolean; balance?: number; text: string };
  callbackTime?: string;
}

export interface Qualification {
  answers: QualAnswers;
  step: number; // index into the question flow
  score: number;
  parts: { factor: string; points: number; max: number; note: string }[];
  classification: 'HOT' | 'WARM' | 'COLD' | 'DO_NOT_CONTACT' | 'PENDING';
  overrides: string[];
  extractor: 'claude' | 'gemini' | 'rules';
  summary?: string;
}

export interface Lead {
  id: string;
  parcelId: string;
  addressKey: string;
  address: string; // USPS-normalized
  city: string;
  county: string;
  state: string;
  zip: string;
  market: string;
  propertyType: 'SFR' | 'CONDO' | 'LAND' | 'COMMERCIAL' | 'MULTI' | 'UNKNOWN';
  beds?: number;
  baths?: number;
  sqft?: number;
  yearBuilt?: number;
  estValue?: number;
  loanBalance?: number;
  equityPct?: number;
  ownerName: string;
  mailingAddress: string;
  absentee: boolean;
  homestead?: boolean;
  protectedRecord?: boolean;
  enriched: boolean;
  signals: Signal[];
  firstTouch: { sourceId: string; listType: ListType; at: string; channel: string; sourcePartner: string; campaignId?: string };
  score?: ScoreBreakdown;
  status: LeadStatus;
  contact?: Contact;
  skipTrace?: { at: string; hit: boolean; cost: number };
  outreachEligibleAfter?: string; // timing-by-list rule (e.g. probate 30 days after filing)
  qualification?: Qualification;
  appointment?: { at: string; with: string; note: string };
  underwritingId?: string;
  dealId?: string;
  reviewReasons?: string[];
  lat?: number;
  lng?: number;
  reworkedAt?: string; // last time the lead re-entered the cadence (every 90 days)
  reworkCount?: number;
  stopReason?: string; // e.g. foreclosure case dismissed
  createdAt: string;
  updatedAt: string;
}

export type Channel = 'sms' | 'call' | 'ai_voice' | 'email' | 'mail';

export interface ComplianceCheck {
  rule: string;
  pass: boolean;
  detail: string;
}

export interface ComplianceDecision {
  id: string;
  leadId: string;
  channel: Channel;
  target: string;
  allowed: boolean;
  checks: ComplianceCheck[];
  at: string;
}

export interface Message {
  id: string;
  leadId: string;
  direction: 'outbound' | 'inbound';
  channel: Channel;
  body: string;
  at: string;
  variant?: string;
  status: 'sent' | 'blocked' | 'received' | 'queued' | 'scheduled';
  author: 'ai_agent' | 'sequence' | 'seller' | 'va' | 'reed' | 'system';
  meta?: Record<string, unknown>;
}

export interface Task {
  id: string;
  leadId: string;
  type: 'va_call' | 'human_call_5min' | 'review_match' | 'review_qualification' | 'records_request' | 'approve_offer' | 'manual_equity_check';
  title: string;
  due: string;
  done: boolean;
  priority: number;
  createdAt: string;
}

export interface Alert {
  id: string;
  level: 'hot' | 'warning' | 'error' | 'info';
  title: string;
  body: string;
  leadId?: string;
  at: string;
  read: boolean;
}

export interface RunLog {
  id: string;
  module: string;
  trigger: string;
  startedAt: string;
  finishedAt: string;
  inCount: number;
  outCount: number;
  failures: number;
  cost: number;
  notes: string[];
  ok: boolean;
}

export interface Underwriting {
  id: string;
  leadId: string;
  at: string;
  comps: { address: string; soldPrice: number; soldDate: string; sqft: number; beds: number; ppsf: number; weight: number }[];
  arv: number;
  arvConfidence: 'high' | 'medium' | 'low';
  repairs: { item: string; cost: number }[];
  repairTotal: number;
  fee: number;
  mao: number;
  openingOffer: number;
  novation: { listPrice: number; sellerNet: number; ourFee: number; days: number };
  sellerAsk?: number | null;
  spread?: number | null;
  recommendation: string;
  status: 'pending_reed' | 'approved' | 'rejected';
}

export interface Buyer {
  id: string;
  name: string;
  company: string;
  email: string;
  counties: string[];
  state: string;
  minPrice: number;
  maxPrice: number;
  maxRehab: number;
  propertyTypes: string[];
  strategy: 'flip' | 'rental' | 'both';
  optedIn: boolean;
  lastActive: string;
  dealsClosed: number;
}

export interface Deal {
  id: string;
  leadId: string;
  address: string;
  county: string;
  state: string;
  contractPrice: number;
  assignmentPrice: number;
  fee: number;
  status: 'under_contract' | 'marketing' | 'assigned' | 'closed' | 'cancelled';
  buyerId?: string;
  deposit?: number;
  channel: string;
  sourcePartner: string;
  contractedAt: string;
  closedAt?: string;
  marketingCost: number;
  dealSheet?: string;
}

export interface ModuleSetting {
  id: string; // m1..m14
  name: string;
  enabled: boolean;
  trigger: string;
  monthlyCost: number;
}

export interface Settings {
  id: 'settings';
  buyBox: { minValue: number; maxValue: number; propertyTypes: string[]; minEquityPct: number };
  scoreCutoffForSkipTrace: number;
  skipTraceDailyCap: number;
  skipTraceCostPerRecord: number;
  assignmentFee: number;
  maoPct: number;
  hotTimelineDays: number;
  companyAddress: string;
  unsubscribeUrl: string;
  smsVariantCursor: number;
  emailVariantCursor: number;
  reedPhone: string;
  modules: ModuleSetting[];
  farmZipCount?: number;
  splitTiers?: { upTo: number; reedPct: number; chasePct: number }[];
  attorneySignoff?: Record<string, boolean>;
}
