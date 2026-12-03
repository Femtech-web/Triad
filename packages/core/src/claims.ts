import { z } from 'zod';
import { checkRequest, countryName, partyChecks } from './checks.js';
import type { CheckRequest } from './checks.js';
import { compareNames } from './names.js';
import type { CheckOutcome } from './policy.js';

// A marine cargo claim under a cargo policy. Triad buys the checks the claim makes relevant and fixed rules decide PAY,
// REFER (an adjuster must look) or DENY. A model can read the claim letter and explain the decision, never make it.

export const CLAIM_POLICY_VERSION = 'triad-claims-v1';
export const CLAIM_CAUSES = ['heavy_weather', 'theft', 'fire', 'water_ingress', 'handling', 'other'] as const;
export type ClaimCause = typeof CLAIM_CAUSES[number];

// Heavy weather is supported by a gust of gale force or more within a day of the loss, contradicted below a strong breeze.
export const GALE_GUST_KMH = 75;
export const CALM_GUST_KMH = 50;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date as YYYY-MM-DD');
const party = z.object({ legalName: z.string().min(2).max(120), country: z.string().regex(/^[A-Z]{2}$/, 'an ISO 3166-1 alpha-2 code') });
const vessel = z.object({ name: z.string().min(2).max(80), imo: z.string().regex(/^(IMO)?\d{7}$/i, 'an IMO number') });

export const claimSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,60}$/),
  policy: z.object({
    number: z.string().min(1).max(60),
    insured: party,
    cargo: z.string().min(2).max(200),
    sumInsuredUsd: z.number().positive(),
    deductibleUsd: z.number().nonnegative(),
    period: z.object({ from: day, to: day }),
    vessel,
    perils: z.array(z.enum(CLAIM_CAUSES)).min(1),
  }),
  claim: z.object({
    claimant: party,
    lossDate: day,
    // A port or the nearest port to the loss at sea, with its country: "Le Havre, France".
    lossPlace: z.string().min(2).max(120),
    cause: z.enum(CLAIM_CAUSES),
    amountUsd: z.number().positive(),
    vessel,
    summary: z.string().min(20).max(1500),
  }),
  survey: z.object({ reference: z.string().min(1).max(60), text: z.string().min(20).max(4000) }).optional(),
});
export type Claim = z.infer<typeof claimSchema>;

// The recorded weather where and when the loss is claimed: a public reanalysis archive, the day before to the day after.
export interface WeatherRecord {
  source: string;
  url: string;
  place: { name: string; country: string; latitude: number; longitude: number };
  days: { date: string; gustMaxKmh: number | null; windMaxKmh: number | null; precipitationMm: number | null }[];
  retrievedAt: string;
}

export const CLAIM_RULES = {
  'C-SANCTIONED': 'The claimant or the carrying vessel matches a sanctions list, which the policy excludes',
  'C-OUTSIDE-PERIOD': 'The loss date is outside the policy period',
  'C-PERIL-NOT-COVERED': 'The claimed cause is not an insured peril',
  'C-CLAIMANT-NOT-INSURED': 'The claimant is not the insured',
  'C-VESSEL-NOT-INSURED': 'The claim names a different vessel from the one the policy covers',
  'C-OVER-INSURED-VALUE': 'The amount claimed is more than the sum insured',
  'C-WEATHER-CONTRADICTS': 'Heavy weather is claimed, but the weather record shows no strong wind',
  'C-WEATHER-UNCONFIRMED': 'Heavy weather is claimed, but the weather record neither confirms nor rules it out',
  'C-CLAIMANT-INACTIVE': 'The claimant is not an active registered company',
  'C-DOCUMENT-DOUBTFUL': 'The survey report is judged forged or likely forged',
  'C-EVIDENCE-MISSING': 'A required check could not be completed',
} as const;
export type ClaimRuleId = keyof typeof CLAIM_RULES;
export interface ClaimHit { rule: ClaimRuleId; effect: 'deny' | 'refer'; text: string; checkId?: string }

export interface ClaimDecision {
  policy: typeof CLAIM_POLICY_VERSION;
  decision: 'PAY' | 'REFER' | 'DENY';
  payableUsd: number;
  hits: ClaimHit[];
  facts: string[];
  unknowns: string[];
}

const imo = (v: { imo: string }) => `IMO${v.imo.replace(/^IMO/i, '')}`;

export function planClaimChecks(c: Claim): CheckRequest[] {
  const { claimant, vessel: carrier, cause, lossPlace, lossDate } = c.claim;
  const why = `Claim ${c.id}`;
  return [
    ...partyChecks('claimant', claimant, why),
    checkRequest('sanctions', 'vessel', { kind: 'vessel', name: carrier.name, imo: imo(carrier) }, { name: carrier.name }, true, `Is the carrying vessel ${carrier.name} (${imo(carrier)}) sanctioned?`),
    ...(cause === 'heavy_weather' ? [checkRequest('weather', 'loss', { kind: 'place', name: lossPlace, date: lossDate }, { location: lossPlace, date: lossDate }, false, `What weather was recorded at ${lossPlace} on ${lossDate}?`)] : []),
    ...(c.survey ? [checkRequest('document', 'document', { kind: 'claim', reference: c.survey.reference }, { document: c.survey.text }, false, `Is survey report ${c.survey.reference} authentic?`)] : []),
    checkRequest('fraud', 'claim', { kind: 'claim', reference: c.id }, { subject: `Marine cargo claim: ${claimant.legalName} (${countryName(claimant.country)}) claims $${c.claim.amountUsd} for ${c.policy.cargo} on ${carrier.name}, ${cause.replace('_', ' ')} at ${lossPlace} on ${lossDate}. ${c.claim.summary}`.slice(0, 1500) }, false, `Does claim ${c.id} show fraud signals?`),
  ];
}

const worstGust = (w: WeatherRecord) => w.days.reduce<number | null>((m, d) => (d.gustMaxKmh === null ? m : Math.max(m ?? 0, d.gustMaxKmh)), null);

export function decideClaim(c: Claim, plan: CheckRequest[], outcomes: CheckOutcome[], weather: WeatherRecord | null): ClaimDecision {
  const hits: ClaimHit[] = [];
  const facts: string[] = [];
  const unknowns: string[] = [];
  const { policy, claim } = c;

  if (claim.lossDate < policy.period.from || claim.lossDate > policy.period.to) hits.push({ rule: 'C-OUTSIDE-PERIOD', effect: 'deny', text: `The loss on ${claim.lossDate} is outside the policy period ${policy.period.from} to ${policy.period.to}` });
  if (!policy.perils.includes(claim.cause)) hits.push({ rule: 'C-PERIL-NOT-COVERED', effect: 'deny', text: `${claim.cause.replace('_', ' ')} is not an insured peril under policy ${policy.number}` });
  if (compareNames(claim.claimant.legalName, policy.insured.legalName) === 'different') hits.push({ rule: 'C-CLAIMANT-NOT-INSURED', effect: 'refer', text: `The claim is made by ${claim.claimant.legalName}; the insured is ${policy.insured.legalName}` });
  if (imo(claim.vessel) !== imo(policy.vessel)) hits.push({ rule: 'C-VESSEL-NOT-INSURED', effect: 'refer', text: `The claim says the cargo was on ${claim.vessel.name} (${imo(claim.vessel)}); the policy covers carriage on ${policy.vessel.name} (${imo(policy.vessel)})` });
  if (claim.amountUsd > policy.sumInsuredUsd) hits.push({ rule: 'C-OVER-INSURED-VALUE', effect: 'refer', text: `$${claim.amountUsd.toLocaleString('en-US')} is claimed against a sum insured of $${policy.sumInsuredUsd.toLocaleString('en-US')}` });

  for (const check of plan) {
    const o = outcomes.find((x) => x.checkId === check.id);
    const who = check.subject.kind === 'vessel' ? `${check.subject.name} (${check.subject.imo})` : check.subject.kind === 'entity' || check.subject.kind === 'place' ? check.subject.name : check.subject.kind === 'domain' ? check.subject.domain : check.subject.reference;
    if (!o || o.status !== 'answered') {
      const why = o ? o.detail : 'No answer was bought.';
      unknowns.push(`${check.purpose} ${why}`);
      if (check.required) hits.push({ rule: 'C-EVIDENCE-MISSING', effect: 'refer', text: `${check.purpose} ${why}`, checkId: check.id });
      continue;
    }
    const f = o.fields;
    if (check.check === 'sanctions') {
      if (f.matched === true) hits.push({ rule: 'C-SANCTIONED', effect: 'deny', text: `${who} matches a sanctions list entry${typeof f.matches === 'string' ? `: ${f.matches}` : typeof f.lists === 'string' ? ` (${f.lists})` : ''}`, checkId: check.id });
      else facts.push(`No sanctions match for ${who}.`);
    }
    if (check.check === 'registry') {
      if (f.active === false) hits.push({ rule: 'C-CLAIMANT-INACTIVE', effect: 'refer', text: `${who} is not active in the registry`, checkId: check.id });
      else facts.push(`${who} is an active registered company${typeof f.registration_id === 'string' ? ` (${f.registration_id})` : ''}.`);
    }
    if (check.check === 'document') {
      if (f.verdict === 'Forged' || f.verdict === 'Likely forged' || f.authentic === false) hits.push({ rule: 'C-DOCUMENT-DOUBTFUL', effect: 'refer', text: `Survey report ${who} is judged ${String(f.verdict ?? 'not authentic').toLowerCase()}`, checkId: check.id });
      else facts.push(`Survey report ${who}: the document check says "${String(f.verdict)}".`);
    }
    if (check.check === 'weather') facts.push(o.detail);
    if (check.check === 'fraud') facts.push(`Fraud screen, for the adjuster's information: ${o.detail}`);
  }

  if (claim.cause === 'heavy_weather') {
    const gust = weather ? worstGust(weather) : null;
    const where = weather ? `${weather.place.name}, ${weather.place.country}` : claim.lossPlace;
    const window = weather ? `${weather.days[0]!.date} to ${weather.days.at(-1)!.date}` : claim.lossDate;
    if (gust === null) hits.push({ rule: 'C-WEATHER-UNCONFIRMED', effect: 'refer', text: `No weather record was found for ${claim.lossPlace} around ${claim.lossDate}` });
    else if (gust < CALM_GUST_KMH) hits.push({ rule: 'C-WEATHER-CONTRADICTS', effect: 'refer', text: `The strongest gust recorded at ${where} from ${window} was ${gust} km/h, below a strong breeze (${CALM_GUST_KMH} km/h)` });
    else if (gust < GALE_GUST_KMH) hits.push({ rule: 'C-WEATHER-UNCONFIRMED', effect: 'refer', text: `The strongest gust recorded at ${where} from ${window} was ${gust} km/h, short of a gale (${GALE_GUST_KMH} km/h)` });
    else facts.push(`Gusts of up to ${gust} km/h were recorded at ${where} from ${window}, gale force or more.`);
  }

  const decision = hits.some((h) => h.effect === 'deny') ? 'DENY' : hits.length ? 'REFER' : 'PAY';
  const payableUsd = decision === 'PAY' ? Math.max(0, Math.min(claim.amountUsd, policy.sumInsuredUsd) - policy.deductibleUsd) : 0;
  return { policy: CLAIM_POLICY_VERSION, decision, payableUsd, hits, facts, unknowns };
}
