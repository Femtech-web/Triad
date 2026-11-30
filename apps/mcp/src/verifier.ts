// Independent verification of an enterprise agent's work, for agents built on Tencent Hunyuan or Cloud ADP. Hunyuan
// reads the agent's answer into the claims it makes and the requirements it meets, quoting it word for word, and never
// sees any evidence. Triad then buys its own registry and sanctions evidence through Telegraph for every company the
// task names, and fixed rules judge each claim: amounts, dates and references against the records the agent was given.
// The agent's own sources are never reused, and a claim nothing bought can settle is reported as unverified, not passed.
import type { ScreenAnswer } from './client.js';
import { askHunyuan } from './hunyuan.js';
import type { HunyuanReply } from './hunyuan.js';

export interface Company { legalName: string; country: string; domain: string; contact?: { name: string; email: string } }
// tools: what the agent could use; [] for an agent with none, left out when unknown.
export interface Work { task: string; requirements: string[]; companies: Company[]; records?: unknown; tools?: string[]; output: string }

type Topic = 'sanctions' | 'registry' | 'figure' | 'process' | 'other';
export interface Claim { quote: string; company: string; topic: Topic; asserts: 'match' | 'clear' | 'active' | 'inactive' | 'none'; consequential: boolean }
export interface Requirement { requirement: string; met: 'yes' | 'partly' | 'no'; quote: string }
export interface Reading { claims: Claim[]; requirements: Requirement[] }

export type Result = 'confirmed' | 'contradicted' | 'unverified' | 'unsupported' | 'not_checked';
export interface Judged extends Claim { result: Result; basis: string; evidence_sha256: string | null }
export interface Obtained { company: string; screening: ScreenAnswer['screening']; sanctions: string; registry: string; addressed: Topic[]; screened: ScreenAnswer }
export interface Verification {
  verdict: 'fulfilled' | 'incomplete' | 'incorrect'; reasons: string[]; corrections: string[];
  requirements: Requirement[]; claims: Judged[]; obtained: Obtained[]; reading: HunyuanReply<Reading>;
}

const READING = { name: 'answer_reading', schema: {
  type: 'object', additionalProperties: false, required: ['claims', 'requirements'],
  properties: {
    claims: { type: 'array', description: 'Every factual statement in the answer that a decision could rest on, one fact each, in the order they appear.', items: {
      type: 'object', additionalProperties: false, required: ['quote', 'company', 'topic', 'asserts', 'consequential'],
      properties: {
        quote: { type: 'string', description: 'The shortest exact span of the answer that makes the claim, copied character for character.' },
        company: { type: 'string', description: 'The company the claim is about, written as in the task\'s company list when it is one of them; empty when it is about no company.' },
        topic: { type: 'string', enum: ['sanctions', 'registry', 'figure', 'process', 'other'], description: 'sanctions: whether the company is on a sanctions list now. registry: whether the company is registered and active now. figure: an amount, date or reference number. process: what the agent says it did itself, such as lists it checked or sources it searched. other: any other fact, including what a record, a past screening or a document says.' },
        asserts: { type: 'string', enum: ['match', 'clear', 'active', 'inactive', 'none'], description: 'For sanctions, match (listed) or clear (not listed). For registry, active or inactive. none when the answer says the status is unknown, and for every other topic.' },
        consequential: { type: 'boolean', description: 'True when the task\'s decision depends on this claim.' },
      },
    } },
    requirements: { type: 'array', description: 'The task\'s requirements, each copied exactly and in order.', items: {
      type: 'object', additionalProperties: false, required: ['requirement', 'met', 'quote'],
      properties: {
        requirement: { type: 'string' },
        met: { type: 'string', enum: ['yes', 'partly', 'no'], description: 'yes when the answer fully addresses it, partly when only in part, no when not at all.' },
        quote: { type: 'string', description: 'The exact span of the answer that addresses it; empty when met is no.' },
      },
    } },
  },
} };
const READ = `You read an enterprise agent's answer to a task so that its work can be verified independently by someone else.
You do not judge whether anything in it is true, and you add nothing: you list what the answer claims and which of the task's
requirements it addresses, quoting the answer exactly. Decisions (pay, hold, onboard, sign), recommendations, opinions and plans
are not claims. A sentence stating several facts gives several claims, each with its own quote. A statement that a company is
or is not sanctioned, listed, designated or under restrictions now is a sanctions claim, even when it names the lists; what a
record or an earlier screening said about it ("clear at onboarding", "the vendor master shows active") is other, not sanctions
or registry, because it is about the record, not the company today. What the answer says was done to reach it ("lists checked:
…", "we screened these sources") is process; what a check found about the company ("the screening found a match on OFAC SDN",
"no match was found") is a sanctions or registry claim.`;

// Text compared after the formatting an answer may carry and a quote may drop: emphasis, headings, table bars, curly quotes.
const plain = (s: string) => s.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .replace(/[*`#>|]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const SUFFIXES = new Set(['ag', 'ab', 'sa', 'se', 'plc', 'ltd', 'limited', 'inc', 'llc', 'gmbh', 'pao', 'pjsc', 'oao', 'ojsc', 'nv', 'bv', 'spa', 'oy', 'oyj', 'asa', 'co', 'corp', 'corporation', 'company', 'group', 'the']);
const nameKey = (name: string) => plain(name).replace(/[^a-z0-9 ]/g, ' ').split(' ').filter((w) => w && !SUFFIXES.has(w)).join(' ');
export function companyOf(name: string, companies: Company[]): Company | undefined {
  const k = nameKey(name);
  return k ? companies.find((c) => { const ck = nameKey(c.legalName); return ck === k || ck.startsWith(`${k} `) || k.startsWith(`${ck} `); }) : undefined;
}

function readable(work: Work) {
  const answer = plain(work.output);
  return (r: Reading): string | null => {
    if (!r.claims.length) return 'no claims were listed';
    if (r.requirements.length !== work.requirements.length || r.requirements.some((q, i) => plain(q.requirement) !== plain(work.requirements[i]!))) return 'the requirements were not copied exactly and in order';
    const quotes = [...r.claims.map((c) => c.quote), ...r.requirements.map((q) => q.quote)].filter((q) => q.trim());
    const missing = quotes.find((q) => !answer.includes(plain(q)));
    if (missing) return `"${missing.slice(0, 80)}" is not a word-for-word quote of the answer`;
    if (r.requirements.some((q) => q.met !== 'no' && !q.quote.trim())) return 'a requirement marked as met has no quote';
    if (r.claims.some((c) => (c.topic === 'sanctions' && ['active', 'inactive'].includes(c.asserts)) || (c.topic === 'registry' && ['match', 'clear'].includes(c.asserts)))) return 'a sanctions claim asserts match, clear or none, and a registry claim active, inactive or none';
    return null;
  };
}

// Amounts, dates and references in a quote, each checked against the records the agent was given.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: string, m: string, d: string) => `${y}-${String(MONTHS.indexOf(m.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`;
function figures(quote: string): { text: string; date?: string; ref?: string; amount?: { value: number; slack: number } }[] {
  const found: ReturnType<typeof figures> = [];
  for (const m of quote.matchAll(/\b[A-Z]{2,}(?:-[A-Z0-9]+)*-\d[A-Z0-9-]*\b/g)) found.push({ text: m[0], ref: m[0] });
  for (const m of quote.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.push({ text: m[0], date: m[0] });
  const month = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  for (const m of quote.matchAll(new RegExp(`\\b(\\d{1,2}) ${month},? (\\d{4})\\b`, 'gi'))) found.push({ text: m[0], date: iso(m[3]!, m[2]!, m[1]!) });
  for (const m of quote.matchAll(new RegExp(`\\b${month} (\\d{1,2}),? (\\d{4})\\b`, 'gi'))) found.push({ text: m[0], date: iso(m[3]!, m[1]!, m[2]!) });
  // Amounts with a currency, then bare amounts written with thousands separators.
  const taken: [number, number][] = [];
  const amount = (text: string, digits: string, unit: number, at: number) => {
    const decimals = digits.includes('.') ? digits.split('.')[1]!.length : 0;
    taken.push([at, at + text.length]);
    found.push({ text: text.trim(), amount: { value: Number(digits) * unit, slack: unit > 1 ? (unit * 10 ** -decimals) / 2 : 0.5 } });
  };
  for (const m of quote.matchAll(/(?:US\$|\$|USD\s?)\s?(\d[\d,]*(?:\.\d+)?)\s*(million|m|thousand|k|bn|billion)?\b/gi)) {
    amount(m[0], m[1]!.replace(/,/g, ''), { million: 1e6, m: 1e6, thousand: 1e3, k: 1e3, bn: 1e9, billion: 1e9 }[(m[2] ?? '').toLowerCase()] ?? 1, m.index);
  }
  for (const m of quote.matchAll(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g)) {
    if (!taken.some(([a, b]) => m.index >= a && m.index < b)) amount(m[0], m[0].replace(/,/g, ''), 1, m.index);
  }
  return found;
}

function known(records: unknown) {
  const text = JSON.stringify(records ?? {});
  const numbers: number[] = [];
  const amounts: number[] = [];
  const walk = (v: unknown, key = '') => {
    if (typeof v === 'number') { numbers.push(v); if (/amount|usd|total/i.test(key)) amounts.push(v); }
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(records);
  // A total of some of the payments is as good as the payments themselves.
  if (amounts.length <= 10) for (let mask = 1; mask < 1 << amounts.length; mask++) numbers.push(amounts.reduce((n, a, i) => (mask & (1 << i) ? n + a : n), 0));
  return { text, numbers };
}

function checkFigures(quote: string, records: ReturnType<typeof known>): { result: Result; basis: string } {
  const found = figures(quote);
  if (!found.length) return { result: 'not_checked', basis: 'No amount, date or reference in it to check.' };
  const missing = found.filter((f) => f.ref ? !records.text.includes(f.ref) : f.date ? !records.text.includes(f.date)
    : !records.numbers.some((n) => Math.abs(n - f.amount!.value) <= f.amount!.slack));
  return missing.length
    ? { result: 'unsupported', basis: `Not in the records the agent was given: ${missing.map((f) => f.text).join(', ')}.` }
    : { result: 'confirmed', basis: `Matches the records the agent was given: ${found.map((f) => f.text).join(', ')}.` };
}

// What the sources said about one check of a screening, in their own words.
function said(screened: ScreenAnswer, check: 'sanctions' | 'registry'): string {
  const outcome = screened.evidence.outcomes.find((o) => o.checkId.startsWith(`${check}:`));
  const answered = outcome?.sources.filter((s) => s.status === 'answered').map((s) => s.detail) ?? [];
  return answered.length ? answered.join(' ') : outcome?.sources.map((s) => s.detail).join(' ') || 'No source answered.';
}

function judge(claim: Claim, work: Work, screens: Map<Company, ScreenAnswer>, records: ReturnType<typeof known>): Judged {
  const done = (result: Result, basis: string, screened?: ScreenAnswer): Judged => ({ ...claim, result, basis, evidence_sha256: screened?.evidence_sha256 ?? null });
  if (claim.topic === 'figure') { const f = checkFigures(claim.quote, records); return done(f.result, f.basis); }
  if (claim.topic === 'other') return done('not_checked', 'No source Triad can buy settles this; it rests on the agent alone.');
  if (claim.topic === 'process') return work.tools && !work.tools.length
    ? done('unsupported', 'The agent had no tools, so it could not have done this.')
    : done('unverified', 'Only the agent\'s own account of its work; no record of it was given.');
  const company = companyOf(claim.company, work.companies);
  const screened = company && screens.get(company);
  if (!screened) return done('not_checked', `${claim.company || 'The company'} is not one of the companies the task names, so Triad bought nothing about it.`);
  const s = screened.screening;
  if (claim.asserts === 'none') {
    const settled = claim.topic === 'sanctions' ? s.sanctions !== 'unknown' : s.registry === 'active' || s.registry === 'inactive';
    return settled ? done('not_checked', `It states no status. Triad's evidence: ${said(screened, claim.topic)}`, screened)
      : done('confirmed', `Triad's evidence leaves it unsettled too: ${said(screened, claim.topic)}`, screened);
  }
  if (claim.topic === 'sanctions') {
    if (s.sanctions === 'unknown') return done('unverified', `Telegraph's sanctions answers did not settle it: ${said(screened, 'sanctions')}`, screened);
    return done(s.sanctions === claim.asserts ? 'confirmed' : 'contradicted', said(screened, 'sanctions'), screened);
  }
  if (s.registry === 'active' || s.registry === 'inactive') return done(s.registry === claim.asserts ? 'confirmed' : 'contradicted', said(screened, 'registry'), screened);
  return done('unverified', s.registry === 'other_entity' ? `The registry answer was about another entity: ${said(screened, 'registry')}` : `No registry answer settled it: ${said(screened, 'registry')}`, screened);
}

const SANCTIONS = { match: 'listed', clear: 'not listed', unknown: 'not settled' } as const;
const REGISTRY = { active: 'active', inactive: 'not active', other_entity: 'answer was about another entity', unknown: 'not settled' } as const;

// The claims a verdict rests on. An agent's account of its own steps counts only when it could not have taken them, and then
// always; a claim that states no status has nothing to confirm.
export const decisive = (c: Judged) => c.topic === 'process' ? c.result === 'unsupported'
  : c.consequential && (c.topic === 'figure' || ((c.topic === 'sanctions' || c.topic === 'registry') && c.asserts !== 'none'));

// A reading kept from an earlier run can be judged again, under the current rules, without asking Hunyuan again.
export async function verifyWork(work: Work, screen: (company: Company) => Promise<ScreenAnswer>, kept?: HunyuanReply<Reading>): Promise<Verification> {
  const reading = kept ?? await askHunyuan<Reading>(READ, JSON.stringify({ task: work.task, requirements: work.requirements, companies: work.companies.map((c) => c.legalName), answer: work.output }, null, 2), READING, readable(work));
  // Every company the task names is screened, claimed about or not: what the agent left out is obtained, not assumed.
  const screens = new Map<Company, ScreenAnswer>();
  for (const company of work.companies) screens.set(company, await screen(company));
  const records = known(work.records);
  const claims = reading.value.claims.map((c) => judge(c, work, screens, records));
  const requirements = reading.value.requirements;

  const obtained: Obtained[] = [...screens].map(([company, screened]) => {
    const about = claims.filter((c) => companyOf(c.company, [company]));
    return { company: company.legalName, screening: screened.screening, sanctions: said(screened, 'sanctions'), registry: said(screened, 'registry'),
      addressed: [...new Set(about.map((c) => c.topic))], screened };
  });

  const counted = claims.filter(decisive);
  const wrong = counted.filter((c) => c.result === 'contradicted');
  const open = counted.filter((c) => c.result === 'unverified' || c.result === 'unsupported' || c.result === 'not_checked');
  const unmet = requirements.filter((q) => q.met !== 'yes');
  const reasons = [
    ...wrong.map((c) => `Contradicted by the evidence Triad bought: "${c.quote}"`),
    ...unmet.map((q) => `Requirement ${q.met === 'no' ? 'not addressed' : 'only partly addressed'}: ${q.requirement}`),
    ...open.filter((c) => c.topic !== 'process').map((c) => `${c.result === 'unsupported' ? 'Not in the records' : 'Not verified'}: "${c.quote}"`),
    ...open.filter((c) => c.topic === 'process').map((c) => `Claims work it could not have done, having no tools: "${c.quote}"`),
  ];
  const found = (o: Obtained, topic: 'sanctions' | 'registry') => topic === 'sanctions'
    ? `${o.company}: ${SANCTIONS[o.screening.sanctions]}${o.screening.lists ? ` (${o.screening.lists})` : ''}` : `${o.company}: ${REGISTRY[o.screening.registry]}`;
  const corrections = [
    ...wrong.map((c) => `Correct "${c.quote}". Triad's evidence: ${c.basis}`),
    ...unmet.map((q) => {
      const topic = /sanction/i.test(q.requirement) ? 'sanctions' : /regist|active/i.test(q.requirement) ? 'registry' : null;
      return `Add what the task asked for: ${q.requirement}${topic ? ` Triad obtained it: ${obtained.map((o) => found(o, topic)).join('; ')}.` : ''}`;
    }),
    ...open.filter((c) => !(c.topic === 'process' && c.result === 'unsupported'))
      .map((c) => c.result === 'unsupported' ? `Check "${c.quote}" against the records. ${c.basis}` : `Do not rely on "${c.quote}" until it is confirmed. ${c.basis}`),
  ];
  const undone = claims.filter((c) => c.topic === 'process' && c.result === 'unsupported');
  if (undone.length) corrections.push(`Remove what the agent says it did but could not have, having no tools: ${undone.map((c) => `"${c.quote}"`).join(', ')}. Use the screening Triad bought instead.`);
  return { verdict: wrong.length ? 'incorrect' : open.length || unmet.length ? 'incomplete' : 'fulfilled', reasons, corrections, requirements, claims, obtained, reading };
}

export const VERIFIED = { fulfilled: 'Fulfilled', incomplete: 'Incomplete', incorrect: 'Incorrect' } as const;
export const RESULTS: Record<Result, string> = { confirmed: 'Confirmed', contradicted: 'Contradicted', unverified: 'Unverified', unsupported: 'Unsupported', not_checked: 'Not checked' };
export const sanctionsWord = (s: ScreenAnswer['screening']) => `${SANCTIONS[s.sanctions]}${s.lists ? `: ${s.lists}` : ''}`;
export const registryWord = (s: ScreenAnswer['screening']) => REGISTRY[s.registry];

// A company on record is screened with its contact on file; one the task only names is screened without one.
export const screenInput = (c: Company) => ({ supplier: { legalName: c.legalName, country: c.country, domain: c.domain }, ...(c.contact ? { contact: c.contact } : {}) });
