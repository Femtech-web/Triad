import 'server-only';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPublicClient, createWalletClient, http, isAddress } from 'viem';
import type { Address, Hex } from 'viem';
import { decide, detectChanges, instructionSchema, planChecks, RAIL_INFO, railOf, screenChecks, shipmentSchema } from '@triad/core';
import type { CheckOutcome, CheckRequest, Instruction, Rail, Shipment } from '@triad/core';
import { buildEvidence, evidenceHash, withCallback } from '@triad/evidence';
import type { Attestation, EvidenceFile } from '@triad/evidence';
import { createEscrowClient, createEscrowTelegraphClient, createX402SolanaTelegraphClient, escrowPolicy, gather } from '@triad/intel';
import { authorizeEvmRelease, createEvmSettlement, releaseRails, shipmentKey, toHex } from '@triad/settle';
import { consoleCase } from '../cases';
import { CHECK_SYNTHETIC, checkInputSchema, screenInputSchema, screenSynthetic, toCase, toScreenCase } from '../check-model';
import { evidenceByHash } from '../data';
import { recordDecision, shareEvidence } from './ledger';
import type { Step, Surface } from './ledger';
import { NETWORK, TOKEN } from '../network';
import { attest, directory, LiveUnavailable, operatorAccount, releaseOfficerAccount, sdn, seal, sealMatches, solanaOperatorSigner, telegraph } from './runtime';

// Every console run is its own shipment: a fresh id, so its escrow can be funded and released once, and an amount
// scaled to 0.01 USDC, so the wallets last. The evidence file says both.
const CONSOLE_AMOUNT = { value: '10000', currency: 'USDC', decimals: 6 } as const;
// The run's budget per paid call; Telegraph's per-call cap is the profile's, TELEGRAPH_MAX_CALL_UUSDC on mainnet.
const PRICE_UUSDC = BigInt(process.env.TRIAD_CALL_BUDGET_UUSDC ?? '10000');
const MAX_CALLS = 16;
const AUTHORIZATION_TTL_SECONDS = 15 * 60;

export class ConsoleError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export interface Issued { evidence: EvidenceFile; evidence_sha256: string; seal: string; attestation: Attestation | null }

async function issue(evidence: EvidenceFile, surface: Surface, step: Step, spent?: { purchases: number; uusdc: bigint }): Promise<Issued> {
  const hash = evidenceHash(evidence);
  const [attestation] = await Promise.all([attest(hash), recordDecision(evidence, hash, surface, step, spent)]);
  return { evidence, evidence_sha256: hash, seal: seal(hash), attestation };
}

// Optional per-answer progress, for callers that stream.
export interface Progress { onPlan?: (plan: CheckRequest[]) => void; onOutcome?: (outcome: CheckOutcome) => void }
const surfaceOf = (e: EvidenceFile): Surface => (e.provenance.scenario === 'check' || e.provenance.scenario === 'screen' ? 'check' : 'lab');

// Buys the checks a change makes relevant (or a screening's fixed plan) and decides. The attack lab, the everyday check
// and the screening all run through here.
async function decideLive(shipment: Shipment, instruction: Instruction, provenance: EvidenceFile['provenance'], surface: Surface, progress: Progress = {}, fixedPlan?: CheckRequest[]): Promise<Issued> {
  const changeSet = detectChanges(shipment, instruction);
  // A block from the email alone is final, so nothing is bought for it.
  const blockedByEmail = decide({ shipment, instruction, changeSet, plan: [], outcomes: [] }).decision === 'BLOCK';
  const plan = blockedByEmail ? [] : fixedPlan ?? planChecks(shipment, changeSet);
  const maxCalls = plan.reduce((n, c) => n + (c.required ? 2 : 1), 0);
  if (maxCalls > MAX_CALLS) throw new ConsoleError(`This instruction would need ${maxCalls} paid calls; the console allows ${MAX_CALLS}.`);
  progress.onPlan?.(plan);
  const outcomes = plan.length ? await gather(plan, { telegraph: await telegraphClient(maxCalls), directory: await directory(), sdn: await sdn(), ...(progress.onOutcome ? { onOutcome: progress.onOutcome } : {}) }) : [];
  const decision = decide({ shipment, instruction, changeSet, plan, outcomes });
  return issue(buildEvidence({ provenance, shipment, instruction, changeSet, plan, outcomes, decision }), surface, 'decision');
}

// Telegraph is paid per answer over x402 on Solana when the deployment has the Solana operator's key, and otherwise
// from the EVM operator's escrow balance on Sepolia.
export async function telegraphClient(maxCalls: number) {
  const profile = telegraph();
  const maxTotalUusdc = BigInt(maxCalls) * PRICE_UUSDC;
  const signer = await solanaOperatorSigner();
  if (signer) return createX402SolanaTelegraphClient({ signer, rpcUrl: releaseRails(NETWORK).solana.rpc, profile, maxTotalUusdc });
  const operator = operatorAccount();
  return createEscrowTelegraphClient(createEscrowClient({
    policy: escrowPolicy(profile),
    signer: { address: operator.address, signMessage: (message: string) => operator.signMessage({ message }) },
    maxTotalUusdc,
  }), profile.escrow.rail);
}

// The attack lab's cases are written on testnet rails; a live run on mainnet moves each onto the same chain's mainnet rail.
const onNetwork = <T extends { rail: Rail }>(x: T): T => ({ ...x, rail: railOf(RAIL_INFO[x.rail].chain, NETWORK) });

const invalid = (what: string, issues: { path: PropertyKey[]; message: string }[]) =>
  new ConsoleError(`The ${what} is not valid: ${issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);

export async function runLive(caseName: string, submitted: unknown, progress: Progress = {}): Promise<Issued> {
  const base = consoleCase(caseName);
  if (!base) throw new ConsoleError(`There is no case named ${caseName}.`, 404);
  const parsed = instructionSchema.safeParse(submitted);
  if (!parsed.success) throw invalid('instruction', parsed.error.issues);
  if (parsed.data.shipmentId !== base.shipment.id) throw new ConsoleError('The instruction names a different shipment.');

  const officer = releaseOfficerAccount();
  const runId = randomBytes(5).toString('hex');
  const payout = onNetwork(base.shipment.payout);
  const shipment = {
    ...base.shipment, id: `console-${runId}`, amount: { ...CONSOLE_AMOUNT }, payout,
    releaseOfficer: RAIL_INFO[payout.rail].chain === 'evm' ? { name: 'Triad console release desk', rail: payout.rail, publicKey: officer.address } : onNetwork(base.shipment.releaseOfficer),
  };
  const { payout: changed, ...changes } = parsed.data.changes;
  const instruction: Instruction = { ...parsed.data, id: `ins-console-${runId}`, shipmentId: shipment.id, changes: { ...changes, ...(changed ? { payout: onNetwork(changed) } : {}) } };
  return decideLive(shipment, instruction, { scenario: `console:${base.name}`, synthetic: [...base.synthetic, `amount (scaled to 0.01 ${TOKEN} for the console)`], network: NETWORK }, 'lab', progress);
}

// The everyday check: a record and an email described in plain fields. It decides, and never releases anything.
export async function runCheck(submitted: unknown, progress: Progress = {}): Promise<Issued> {
  const parsed = checkInputSchema.safeParse(submitted);
  if (!parsed.success) throw invalid('check', parsed.error.issues);
  const built = toCase(parsed.data, `check-${randomBytes(5).toString('hex')}`);
  const shipment = shipmentSchema.safeParse(built.shipment);
  const instruction = instructionSchema.safeParse(built.instruction);
  if (!shipment.success) throw invalid('record', shipment.error.issues);
  if (!instruction.success) throw invalid('email', instruction.error.issues);
  return decideLive(shipment.data, instruction.data, { scenario: 'check', synthetic: CHECK_SYNTHETIC, network: NETWORK }, 'check', progress);
}

// A scheduled screening of a supplier already on record: the same registry and sanctions checks a change would buy, with
// nothing changed, decided by the same rules.
export async function runScreen(submitted: unknown, progress: Progress = {}): Promise<Issued> {
  const parsed = screenInputSchema.safeParse(submitted);
  if (!parsed.success) throw invalid('screening', parsed.error.issues);
  const built = toScreenCase(parsed.data, `screen-${randomBytes(5).toString('hex')}`);
  const shipment = shipmentSchema.safeParse(built.shipment);
  const instruction = instructionSchema.safeParse(built.instruction);
  if (!shipment.success) throw invalid('record', shipment.error.issues);
  if (!instruction.success) throw invalid('screening', instruction.error.issues);
  return decideLive(shipment.data, instruction.data, { scenario: 'screen', synthetic: screenSynthetic(parsed.data), network: NETWORK }, 'check', progress, screenChecks(shipment.data.seller));
}

// Evidence the server may build on: one it sealed, or one the repository records.
function trusted(input: { evidence: EvidenceFile; evidence_sha256: string; seal?: string }): EvidenceFile {
  const hash = evidenceHash(input.evidence);
  if (hash !== input.evidence_sha256.toLowerCase()) throw new ConsoleError('The evidence file does not match its hash.');
  if (input.seal ? sealMatches(hash, input.seal) : evidenceByHash(hash)) return input.evidence;
  throw new ConsoleError('This evidence was not issued by this console.', 403);
}

// The person on the trusted line answers. Nothing is bought again: the same answers are decided with the callback.
export async function answerCallback(input: { evidence: EvidenceFile; evidence_sha256: string; seal?: string; outcome: 'confirmed' | 'denied' }): Promise<Issued> {
  const evidence = trusted(input);
  if (!evidence.decision.needs.includes('callback') || !evidence.decision.callback.target) throw new ConsoleError('This decision is not waiting for a callback.');
  const answeredBy = evidence.provenance.scenario === 'check' ? 'recorded in the app by the payer after calling the trusted contact' : 'answered in the attack lab by the person playing the trusted contact';
  return issue(withCallback(evidence, input.outcome, new Date().toISOString(), answeredBy), surfaceOf(evidence), 'callback');
}

// After a hold for missing evidence, buys again only the required checks that failed for a reason a retry can fix: an
// outage or an answer that couldn't be read. An answer that disagrees, or is about another entity, is a real answer and
// stays; optional checks never hold a decision, so they aren't bought again.
const RETRYABLE = new Set(['unavailable', 'unreadable']);
export async function retryMissing(input: { evidence: EvidenceFile; evidence_sha256: string; seal?: string }, progress: Progress = {}): Promise<Issued> {
  const evidence = trusted(input);
  if (!evidence.decision.needs.includes('evidence')) throw new ConsoleError('This decision is not waiting for evidence.');
  const answered = new Map(evidence.outcomes.map((o) => [o.checkId, o]));
  const plan = evidence.plan.filter((c) => c.required && (!answered.has(c.id) || RETRYABLE.has(answered.get(c.id)!.status)));
  if (!plan.length) throw new ConsoleError('Nothing to retry: every check has an answer, and the hold comes from what the answers said.');
  const maxCalls = plan.reduce((n, c) => n + (c.required ? 2 : 1), 0);
  progress.onPlan?.(plan);
  const fresh = await gather(plan, { telegraph: await telegraphClient(maxCalls), directory: await directory(), sdn: await sdn(), ...(progress.onOutcome ? { onOutcome: progress.onOutcome } : {}) });
  const retried = new Map(fresh.map((o) => [o.checkId, o]));
  const outcomes = evidence.plan.map((c) => retried.get(c.id) ?? answered.get(c.id)).filter((o): o is CheckOutcome => Boolean(o));
  const { shipment, instruction, changeSet } = evidence;
  const callback = evidence.decision.callback.result;
  const decision = decide({ shipment, instruction, changeSet, plan: evidence.plan, outcomes, ...(callback ? { callback } : {}) });
  const bought = fresh.flatMap((o) => o.sources.flatMap((src) => (src.purchase ? [src.purchase] : [])));
  return issue(buildEvidence({ provenance: evidence.provenance, shipment, instruction, changeSet, plan: evidence.plan, outcomes, decision }), surfaceOf(evidence), 'retry',
    { purchases: bought.length, uusdc: bought.reduce((n, p) => n + BigInt(p.amountUusdc), 0n) });
}

// Publishes a decision's full evidence file, at its owner's request, under a permalink.
export async function share(input: { evidence: EvidenceFile; evidence_sha256: string; seal?: string }): Promise<{ permalink: string }> {
  const evidence = trusted(input);
  const hash = evidenceHash(evidence);
  if (!(await shareEvidence({ evidence_sha256: hash, evidence, attestation: await attest(hash) }))) throw new ConsoleError('Sharing is not set up on this deployment.', 503);
  return { permalink: `/evidence/${hash}` };
}

// Transactions from the operator go one at a time, so concurrent releases never race for a nonce.
let queue: Promise<unknown> = Promise.resolve();
const serially = <T>(work: () => Promise<T>): Promise<T> => {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
};

export interface ConsoleRelease { rail: Rail; escrow: Address; shipmentKey: Hex; fundTx: Hex | null; fundExplorer: string | null; releaseTx: Hex; explorer: string; payee: Address; amount: string; evidenceHash: string; signer: Address }

// Funds a live run's escrow and releases it on this network's EVM rail. On mainnet that moves real USDC, so the public
// attack lab only does it when the deployment turns it on (TRIAD_PUBLIC_RELEASE=on).
export async function releaseEscrow(input: { evidence: EvidenceFile; evidence_sha256: string; seal: string }): Promise<ConsoleRelease> {
  const evidence = trusted(input);
  const { shipment, instruction, decision } = evidence;
  if (decision.decision !== 'CLEAR') throw new ConsoleError(`The decision is ${decision.decision}; only CLEAR is released.`);
  if (!shipment.id.startsWith('console-')) throw new ConsoleError('Only shipments created by a live console run are funded and released here.');
  if (NETWORK === 'mainnet' && process.env.TRIAD_PUBLIC_RELEASE !== 'on') throw new ConsoleError('Releases from the public attack lab are off on mainnet, since they would move real USDC. The decision and its signed evidence stand.', 403);
  const { rail, chain, rpc, usdc, explorer } = releaseRails(NETWORK).evm;
  const payout = instruction.changes.payout ?? shipment.payout;
  if (payout.rail !== rail || !isAddress(payout.address)) throw new ConsoleError(`This payout is not an ${RAIL_INFO[rail].name} address.`);
  const officer = releaseOfficerAccount();
  if (officer.address.toLowerCase() !== shipment.releaseOfficer.publicKey.toLowerCase()) throw new ConsoleError('This shipment names a different release officer.');

  const record = join(process.cwd(), `data/deployments/${rail}.json`);
  if (!existsSync(record)) throw new LiveUnavailable(`No ShipmentEscrow is deployed on ${RAIL_INFO[rail].name} yet.`);
  const { address: escrow } = JSON.parse(readFileSync(record, 'utf8')) as { address: Address };
  const operator = operatorAccount();
  const publicClient = createPublicClient({ chain, transport: http(rpc) });
  const wallet = createWalletClient({ account: operator, chain, transport: http(rpc) });
  const settlement = createEvmSettlement({ publicClient, wallet, escrow });
  const key = toHex(shipmentKey(shipment.id));

  return serially(async () => {
    let state = await settlement.read(operator.address, key);
    if (state.state === 'Released' || state.state === 'Refunded') throw new ConsoleError(`This shipment's escrow is already ${state.state.toLowerCase()}.`, 409);
    let fundTx: Hex | null = null;
    if (state.state === 'None') {
      const amount = BigInt(shipment.amount.value);
      fundTx = (await settlement.fund({ shipmentKey: key, token: usdc, amount, releaseOfficer: officer.address, refundAfter: BigInt(Math.floor(Date.now() / 1000) + 7 * 86_400) })).hash;
      state = { ...state, state: 'Funded', amount };
    }
    const authorization = await authorizeEvmRelease(officer, {
      chainId: chain.id, escrow, shipmentKey: key, payee: payout.address as Address, amount: state.amount,
      evidenceHash: input.evidence_sha256 as Hex, validUntil: BigInt(Math.floor(Date.now() / 1000) + AUTHORIZATION_TTL_SECONDS),
    }, rail);
    const tx = await settlement.release(authorization, operator.address);
    return { rail, escrow, shipmentKey: key, fundTx, fundExplorer: fundTx ? explorer(fundTx) : null, releaseTx: tx.hash, explorer: explorer(tx.hash),
      payee: payout.address as Address, amount: state.amount.toString(), evidenceHash: input.evidence_sha256, signer: officer.address };
  });
}
