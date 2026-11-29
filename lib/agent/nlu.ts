// Deterministic extractor for seller replies. Always runs (even when Claude is configured)
// for the safety intents: opt-out and escalation must never depend on a model call.

import type { QualAnswers } from '../types';

export type Intent = 'opt_out' | 'escalate' | 'human' | 'how_got_number' | 'who_is_this' | 'answer';

export function detectIntent(text: string): Intent {
  const t = text.toLowerCase();
  if (/\b(lawyer|attorney|sue|suing|lawsuit|harass(ing|ment)?|report you|police|cease and desist)\b|\bf+u+c+k|\bsh[i1]t\b|\bscam(mer)?s?\b/.test(t)) return 'escalate';
  if (/^\s*(stop|stop all|unsubscribe|end|quit|cancel|remove)\s*[.!]*\s*$/.test(t)) return 'opt_out';
  if (/\b(stop (texting|contacting|calling|messaging)|unsubscribe|remove me|take me off|don'?t (contact|text|call|message) me|leave me alone|not interested|no thanks,? not interested|wrong (number|person)|lose my number|do not contact)\b/.test(t)) return 'opt_out';
  if (/\b(real person|a human|talk to (reed|someone|a person)|speak (to|with) (reed|someone|a person)|call me (now|asap))\b/.test(t)) return 'human';
  if (/how did you get (my|this) (number|info|information|email)|where did you get my/.test(t)) return 'how_got_number';
  if (/^\s*(who is this|who'?s this|what is this( about)?)\??\s*$/.test(t)) return 'who_is_this';
  return 'answer';
}

const GROUPS: { group: NonNullable<QualAnswers['motivationGroup']>; re: RegExp; strong?: RegExp }[] = [
  { group: 'financial_pressure', re: /\b(behind|foreclos\w*|back taxes|property taxes|taxes|liens?|can'?t afford|afford|bills|bankrupt\w*|debt|lost (my|his|her) job|laid off|payments?|owe the bank|medical bills)\b/, strong: /\b(behind|foreclos\w*|bankrupt\w*|auction|sheriff)\b/ },
  { group: 'life_change', re: /\b(divorc\w*|separat\w*|passed away|passed|died|death|estate|inherit\w*|moving|relocat\w*|transfer(red)?|new job|health|sick|retir\w*|downsiz\w*|nursing home|assisted living|baby|military|deploy\w*)\b/ },
  { group: 'condition_burden', re: /\b(repairs?|fix(ing)?|too much work|falling apart|needs (a lot|work)|vacant|empty|bad tenants?|problem tenants?|tenants? (trashed|won'?t pay|not paying)|tired landlord|mold|roof|run ?down|code (violation|enforcement)|fines?)\b/ },
  { group: 'sale_circumstances', re: /\b(listed|listing|realtor|agent|didn'?t sell|wouldn'?t sell|won'?t sell|no offers|need (the )?cash|quick sale|sell fast|fast sale|no showings|as[- ]is|cash offer)\b/ },
];

export function classifyReason(text: string): { group: QualAnswers['motivationGroup']; strong: boolean } {
  const t = text.toLowerCase();
  // Inheritance is a burden of ownership in the plan's grouping; prefer it when both match.
  if (/\binherit\w*\b/.test(t) && !/\b(divorc\w*|passed away|died)\b/.test(t)) return { group: 'condition_burden', strong: true };
  let best: { group: QualAnswers['motivationGroup']; hits: number; strong: boolean } = { group: 'unclear', hits: 0, strong: false };
  for (const g of GROUPS) {
    const hits = t.match(new RegExp(g.re.source, 'g'))?.length ?? 0;
    if (hits > best.hits) best = { group: g.group, hits, strong: !!g.strong?.test(t) };
  }
  return { group: best.group, strong: best.strong };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WORDNUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, couple: 2, few: 3, several: 4 };

export function parseTimeline(text: string, now = new Date()): { days?: number; text?: string } {
  const t = text.toLowerCase();
  if (/\b(asap|a\.s\.a\.p|immediately|right away|right now|yesterday|this week|as soon as possible|today|tomorrow)\b/.test(t)) return { days: 7, text };
  if (/\bnext week\b/.test(t)) return { days: 14, text };
  if (/\b(no rush|no hurry|whenever|not sure|someday|eventually|down the road|just curious|thinking about it)\b/.test(t)) return { days: 365, text };
  const unit = (u: string) => (u.startsWith('day') ? 1 : u.startsWith('week') || u.startsWith('wk') ? 7 : u.startsWith('month') || u.startsWith('mo') ? 30 : 365);
  const range = t.match(/(\d+)\s*(?:-|to|or)\s*(\d+)\s*(days?|weeks?|wks?|months?|mos?|years?)/);
  if (range) return { days: Number(range[2]) * unit(range[3]), text };
  const num = t.match(/(\d+)\s*(days?|weeks?|wks?|months?|mos?|years?)/);
  if (num) return { days: Number(num[1]) * unit(num[2]), text };
  const word = t.match(/\b(a|an|one|two|three|four|five|six|couple|few|several)\s*(?:of\s*)?(days?|weeks?|months?|years?)\b/);
  if (word) {
    let n = WORDNUM[word[1]];
    if (/month or two|week or two/.test(t)) n = 2;
    return { days: n * unit(word[2]), text };
  }
  const endYear = /\b(end of (the )?year|by christmas|holidays)\b/.test(t);
  if (endYear) return { days: Math.max(7, Math.round((new Date(now.getFullYear(), 11, 31).getTime() - now.getTime()) / 86400000)), text };
  if (/\bnext year\b/.test(t)) return { days: 365, text };
  for (let i = 0; i < 12; i++) {
    if (new RegExp(`\\b(by|in|around|before|end of)?\\s*${MONTHS[i]}\\b`).test(t)) {
      let target = new Date(now.getFullYear(), i, 15);
      if (target < now) target = new Date(now.getFullYear() + 1, i, 15);
      return { days: Math.round((target.getTime() - now.getTime()) / 86400000), text };
    }
  }
  const season: Record<string, number> = { spring: 3, summer: 6, fall: 9, autumn: 9, winter: 0 };
  for (const [k, m] of Object.entries(season)) {
    if (new RegExp(`\\b${k}\\b`).test(t)) {
      let target = new Date(now.getFullYear(), m, 15);
      if (target < now) target = new Date(now.getFullYear() + 1, m, 15);
      return { days: Math.round((target.getTime() - now.getTime()) / 86400000), text };
    }
  }
  if (/\b(soon|quick(ly)?|fast)\b/.test(t)) return { days: 30, text };
  return {};
}

const ITEMS: [string, RegExp][] = [
  ['roof', /\broof\w*\b/],
  ['hvac', /\b(a\/?c|ac unit|hvac|air ?condition\w*|heater|furnace)\b/],
  ['foundation', /\b(foundation|slab|settling|structural)\b/],
  ['plumbing', /\b(plumbing|pipes?|sewer|septic)\b/],
  ['electrical', /\b(electrical|wiring|panel)\b/],
  ['water_damage', /\b(water damage|leak\w*|flood\w*)\b/],
  ['mold', /\bmold\w*\b/],
  ['kitchen', /\bkitchen\b/],
  ['bathroom', /\b(bath(room)?s?)\b/],
  ['windows', /\bwindows?\b/],
  ['flooring', /\b(floors?|flooring|carpet)\b/],
  ['termites', /\btermites?\b/],
  ['fire_damage', /\bfire\b/],
  ['paint', /\b(paint\w*|cosmetic)\b/],
];

export function parseCondition(text: string): QualAnswers['condition'] | undefined {
  const t = text.toLowerCase();
  let items = ITEMS.filter(([, re]) => re.test(t)).map(([k]) => k);
  // "roof leaks" is one roof problem, not a separate water-damage item.
  if (items.includes('roof') && /\broof\w*\s+(is\s+)?leak/.test(t) && !/water damage|flood/.test(t)) items = items.filter((i) => i !== 'water_damage');
  const noneRe = /\b(good shape|great shape|good condition|great condition|updated|renovated|remodeled|move[- ]in ready|no (major )?(issues|problems|repairs)|nothing major|it'?s fine|it'?s good|well maintained)\b/;
  const heavyRe = /\b(needs everything|gut|tear (it )?down|falling apart|rough shape|bad shape|major work|uninhabitable|condemned|a lot of work)\b/;
  if (!items.length && noneRe.test(t)) return { items: [], level: 'none', text };
  if (!items.length && !heavyRe.test(t) && !/\b(some work|needs work|tlc|dated|old|original)\b/.test(t)) return undefined;
  const severe = items.some((i) => ['foundation', 'fire_damage', 'mold'].includes(i));
  const majors = items.filter((i) => ['roof', 'hvac', 'foundation', 'plumbing', 'electrical', 'water_damage'].includes(i)).length;
  const level = heavyRe.test(t) || severe || items.length >= 3 ? 'heavy' : majors >= 1 || items.length === 2 ? 'moderate' : 'light';
  return { items, level, text };
}

export function parseOccupancy(text: string, atStep: boolean): QualAnswers['occupancy'] | undefined {
  const t = text.toLowerCase();
  if (/\b(tenant|tenants|rent(ed|ing)? (it )?out|renters?|leased|lease)\b/.test(t)) return 'tenant';
  if (/\b(vacant|empty|nobody|no one|no-one|not living|unoccupied|sitting there)\b/.test(t)) return 'vacant';
  if (/\b(live|living|moved) (out of state|elsewhere|in another|far|away|out)\b|\bmoved (in with|out)\b/.test(t)) return atStep ? 'vacant' : undefined;
  if (atStep && /\b(i live|we live|i'?m living|we'?re living|i stay|my family lives|living there|live there|we do|i do)\b/.test(t)) return 'owner';
  // Family or an ex still living there = occupied by the owner's household (not a tenant).
  if (/\b(my|our) (ex|wife|husband|son|daughter|mom|mother|dad|father|brother|sister|family|kids)( still)? (lives?|is living|stays?) (there|in it)\b|\b(still )?lives? there\b/.test(t)) return 'owner';
  if (atStep && /^\s*(yes|yeah|yep|yup)\b/.test(t)) return 'owner';
  if (atStep && /^\s*(no|nope|nah)\b/.test(t)) return 'vacant';
  return undefined;
}

export function parseMoney(text: string, atStep: boolean): number | undefined {
  const t = text.toLowerCase().replace(/(\d),(\d{3})/g, '$1$2');
  const re = /\$?\s?(\d+(?:\.\d+)?)\s*(k|grand|thousand|m|mil|million)?\b/g;
  let m: RegExpExecArray | null;
  const out: number[] = [];
  while ((m = re.exec(t))) {
    const raw = m[0];
    let v = Number(m[1]);
    const unitWord = m[2];
    // skip numbers that are clearly time/rooms
    const after = t.slice(m.index + raw.length, m.index + raw.length + 8);
    if (/^\s*(days?|weeks?|months?|years?|yrs?|beds?|baths?|bedrooms?|am|pm|:)/.test(after)) continue;
    if (unitWord && /^(k|grand|thousand)$/.test(unitWord)) v *= 1000;
    else if (unitWord && /^(m|mil|million)$/.test(unitWord)) v *= 1_000_000;
    else if (v < 1000) {
      if (atStep && v >= 40 && v < 1000) v *= 1000; // "around 180" in a price answer
      else continue;
    }
    if (v >= 10000 && v <= 5_000_000) out.push(v);
  }
  return out.length ? out[0] : undefined;
}

export function parsePrice(text: string, atStep: boolean): number | null | undefined {
  const t = text.toLowerCase();
  // Money the seller OWES is a mortgage answer, never the asking price.
  if (/\b(owe|owed|owing|mortgage|loan|balance|payoff|lien)\b/.test(t) && !/\b(asking|want|take|looking for)\b/.test(t)) return undefined;
  const v = parseMoney(text, atStep);
  if (v != null && (atStep || /\$|\d\s*k\b|thousand|grand|asking|want|take|looking for|get/.test(t))) return v;
  if (atStep && /\b(not sure|no idea|make me an offer|you tell me|depends|open to offers|whatever is fair|fair price|what would you)\b/.test(t)) return null;
  return undefined;
}

export function parseMortgage(text: string, atStep: boolean): QualAnswers['mortgage'] | undefined {
  const t = text.toLowerCase();
  if (/\b(no mortgage|paid off|free and clear|own it outright|no loan|nothing owed|don'?t owe)\b/.test(t)) return { hasMortgage: false, text };
  const behind = /\b(behind|late|missed|foreclos\w*|default)\b/.test(t);
  if (/\b(mortgage|loan|owe|lien|heloc|second)\b/.test(t) || (atStep && /^\s*(yes|yeah|yep)\b/.test(t))) {
    const bal = parseMoney(text, false);
    return { hasMortgage: true, behind: behind || undefined, balance: bal, text };
  }
  if (atStep && /^\s*(no|nope|nah)\b/.test(t)) return { hasMortgage: false, text };
  return undefined;
}

export function parseOwner(text: string): QualAnswers['isOwner'] | undefined {
  const t = text.toLowerCase();
  if (/\b(my (mom|mother|dad|father|husband|wife|brother|sister|son|daughter|ex)('?s)?|co-?own\w*|we both|me and my|my wife and i|my husband and i|along with|jointly|power of attorney|executor|personal representative)\b/.test(t)) return 'partial';
  if (/\b(not the owner|i rent|i'?m (a|the) tenant|i don'?t own|wrong person|i'?m not)\b/.test(t)) return 'no';
  if (/^\s*(yes|yeah|yep|yup|yes sir|yes ma'?am|i am|that'?s me|correct|i do|we do|sure|i own it|it'?s mine|that is me)\b/.test(t) || /\bi'?m the owner\b/.test(t)) return 'yes';
  if (/^\s*(no|nope|nah)\b/.test(t)) return 'no';
  return undefined;
}

export function parseCallback(text: string): string | undefined {
  const t = text.toLowerCase();
  const m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/);
  if (m && (m[3] || /\b(at|around|after|before)\b/.test(t))) {
    let h = Number(m[1]);
    const ap = m[3]?.[0];
    if (ap === 'p' && h < 12) h += 12;
    if (!ap && h >= 1 && h <= 7) h += 12; // "at 5" means 5 PM in a business context
    if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}${/tomorrow/.test(t) ? ' tomorrow' : ''}`;
  }
  if (/\bmorning\b/.test(t)) return `10:00${/tomorrow/.test(t) ? ' tomorrow' : ''}`;
  if (/\b(lunch|noon|midday)\b/.test(t)) return '12:00';
  if (/\bafternoon\b/.test(t)) return `14:00${/tomorrow/.test(t) ? ' tomorrow' : ''}`;
  if (/\b(evening|after work|tonight)\b/.test(t)) return '18:00';
  if (/\b(now|anytime|any time|whenever)\b/.test(t)) return 'next';
  return undefined;
}

export const STEP_KEYS = ['isOwner', 'reason', 'timeline', 'condition', 'occupancy', 'askingPrice', 'mortgage', 'callbackTime'] as const;
export type StepKey = (typeof STEP_KEYS)[number];

/** Extract everything we can from one message; the current step gets lenient parsing. */
export function extractRules(text: string, step: StepKey, now = new Date()): Partial<QualAnswers> {
  const out: Partial<QualAnswers> = {};
  const owner = parseOwner(text);
  if (owner && (step === 'isOwner' || /\b(owner|own it|it'?s mine|my (mom|dad|wife|husband))/i.test(text))) out.isOwner = owner;
  const reason = classifyReason(text);
  if (step === 'reason' || reason.group !== 'unclear') {
    if (step === 'reason' || reason.strong) {
      out.reason = text.trim();
      out.motivationGroup = reason.group;
    } else if (reason.group !== 'unclear') {
      out.reason = text.trim();
      out.motivationGroup = reason.group;
    }
  }
  const tl = parseTimeline(text, now);
  const timingIntent =
    /\b(close|closing|sell|sold|move|moving out|within|asap|as soon as|by (the )?(end|next)|out by)\b/i.test(text) &&
    !/\b(behind|ago|late|since|for the (last|past))\b/i.test(text);
  if (tl.days != null && (step === 'timeline' || timingIntent)) {
    out.timelineDays = tl.days;
    out.timelineText = text.trim();
  }
  const cond = parseCondition(text);
  if (cond && (step === 'condition' || cond.items.length)) out.condition = cond;
  const occ = parseOccupancy(text, step === 'occupancy');
  if (occ) out.occupancy = occ;
  const price = parsePrice(text, step === 'askingPrice');
  if (price !== undefined && !(step === 'mortgage')) out.askingPrice = price;
  const mort = parseMortgage(text, step === 'mortgage');
  if (mort && (step === 'mortgage' || mort.hasMortgage === false || mort.balance != null)) out.mortgage = mort;
  if (step === 'callbackTime') {
    const cb = parseCallback(text);
    if (cb) out.callbackTime = cb;
  }
  return out;
}
