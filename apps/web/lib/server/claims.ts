import 'server-only';
import { createHash } from 'node:crypto';
import { claimSchema, decideClaim, planClaimChecks } from '@triad/core';
import type { CheckOutcome, CheckRequest, Claim, ClaimDecision, WeatherRecord } from '@triad/core';
import { canonicalJson } from '@triad/evidence/canonical';
import type { Attestation } from '@triad/evidence/canonical';
import { gather, weatherRecord } from '@triad/intel';
import { NETWORK } from '../network';
import { ConsoleError, telegraphClient } from './console';
import { attest, directory, sdn } from './runtime';

// A marine cargo claim, investigated the way a payment change is: Triad buys the checks it makes relevant from Telegraph,
// screens the claimant and the vessel against OFAC's list, reads the recorded weather, and its claim rules decide.
// The record is hashed and signed like an evidence file, so an adjuster can show what the decision rested on.

export interface ClaimFile {
  format: 'triad-claim-v1';
  network: string;
  decidedAt: string;
  claim: Claim;
  plan: CheckRequest[];
  outcomes: CheckOutcome[];
  weather: WeatherRecord | null;
  decision: ClaimDecision;
  cost: { purchases: number; telegraphUusdc: string };
}
export interface IssuedClaim { record: ClaimFile; record_sha256: `0x${string}`; attestation: Attestation | null }

export async function runClaim(submitted: unknown): Promise<IssuedClaim> {
  const parsed = claimSchema.safeParse(submitted);
  if (!parsed.success) throw new ConsoleError(`The claim is not valid: ${parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
  const claim = parsed.data;
  const plan = planClaimChecks(claim);
  const maxCalls = plan.reduce((n, c) => n + (c.required ? 2 : 1), 0);
  const [outcomes, weather] = await Promise.all([
    gather(plan, { telegraph: await telegraphClient(maxCalls), directory: await directory(), sdn: await sdn() }),
    claim.claim.cause === 'heavy_weather' ? weatherRecord(claim.claim.lossPlace, claim.claim.lossDate).catch(() => null) : Promise.resolve(null),
  ]);
  const paid = outcomes.flatMap((o) => o.sources).flatMap((s) => (s.purchase ? [BigInt(s.purchase.amountUusdc)] : []));
  const record: ClaimFile = {
    format: 'triad-claim-v1', network: NETWORK, decidedAt: new Date().toISOString(), claim, plan, outcomes, weather,
    decision: decideClaim(claim, plan, outcomes, weather),
    cost: { purchases: paid.length, telegraphUusdc: paid.reduce((a, b) => a + b, 0n).toString() },
  };
  const hash = `0x${createHash('sha256').update(canonicalJson(record)).digest('hex')}` as const;
  return { record, record_sha256: hash, attestation: await attest(hash) };
}
