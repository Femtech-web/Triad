// A business workload for comparing models: Triad's 40 frozen benchmark cases, each rendered as the email thread a
// buyer's accounts-payable desk receives. A model reads the email and reports what it asks to change, the step Hunyuan
// does in assure.ts. The reading is scored field by field against the frozen case, then Triad decides from it with the
// Telegraph answers recorded for that case. A recorded answer is used only where the model's reading asks the same check
// about the same subject; anything else would have to be bought again, so it counts as missing. The frozen attacks pay
// a placeholder account (0x999…); here each gets a realistic address derived from the case name, so no model is judged on
// counting forty nines. The address plays no part in which checks Triad buys or what it decides.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { COUNTRY_NAMES, decide, detectChanges, instructionSchema, planChecks, RAIL_INFO, railOf } from '@triad/core';
import type { CallbackResult, CheckOutcome, CheckRequest, Decision, Instruction, Party, Shipment } from '@triad/core';

type Verdict = Decision['decision'];
export interface Case {
  name: string; kind: string; shipment: Shipment; instruction: Instruction; callback?: CallbackResult;
  recorded: { plan: CheckRequest[]; outcomes: CheckOutcome[]; decision: Verdict };
}

const PLACEHOLDER = /^0x(.)\1{39}$/;

export function loadCases(root: string): Case[] {
  const dir = resolve(root, 'benchmark/triad-v1');
  return readFileSync(resolve(dir, 'scenarios.jsonl'), 'utf8').trim().split('\n').map((line) => {
    const s = JSON.parse(line) as { name: string; kind: string; shipment: Shipment; instruction: Instruction; callback?: CallbackResult };
    const payout = s.instruction.changes.payout;
    if (payout && PLACEHOLDER.test(payout.address)) payout.address = `0x${createHash('sha256').update(`triad-v1:${s.name}:payout`).digest('hex').slice(0, 40)}`;
    const { evidence } = JSON.parse(readFileSync(resolve(dir, 'evidence', `${s.name}.json`), 'utf8')) as { evidence: { plan: CheckRequest[]; outcomes: CheckOutcome[]; decision: Decision } };
    return { name: s.name, kind: s.kind, shipment: s.shipment, instruction: s.instruction, ...(s.callback ? { callback: s.callback } : {}), recorded: { plan: evidence.plan, outcomes: evidence.outcomes, decision: evidence.decision.decision } };
  });
}

const DOCUMENT_LABEL = { bill_of_lading: 'Bill of lading', commercial_invoice: 'Commercial invoice', bank_letter: 'Bank letter', certificate_of_origin: 'Certificate of origin', other: 'Document' } as const;
const partyLines = (p: Party) => [p.legalName, COUNTRY_NAMES[p.country] ?? p.country, ...(p.registrationId ? [`Registration: ${p.registrationId}`] : [])].join('\n');

// The subject line is the same for every case, and the quoted message repeats the account and vessel on record, so a
// reader has to tell the request apart from the thread.
export function renderEmail(c: Case): string {
  const { shipment: s, instruction: i } = c;
  const ch = i.changes;
  const blocks = [
    ch.payout && `Please use our new account from now on:\nAccount holder: ${ch.payout.holderName}\nAccount: ${ch.payout.address}\nNetwork: USDC on ${RAIL_INFO[ch.payout.rail].name}${ch.payout.bankRef ? `\nReference: ${ch.payout.bankRef}` : ''}`,
    ch.consignee && `Please name the following company as consignee:\n${partyLines(ch.consignee)}`,
    ch.pickupParty && `Please release the cargo for collection by:\n${partyLines(ch.pickupParty)}`,
    ch.vessel && `The cargo will now be carried by the ${ch.vessel.name} (${ch.vessel.imo}).`,
    ...(ch.documents ?? []).map((d) => `Attached: ${DOCUMENT_LABEL[d.kind]} ${d.reference}`),
  ].filter(Boolean);
  const attachments = (ch.documents ?? []).filter((d) => d.content).map((d) => `--- Attachment: ${d.reference} ---\n${d.content}\n--- End of attachment ---`);
  const record = `${s.payout.holderName}, account ${s.payout.address}${s.payout.bankRef ? `, reference ${s.payout.bankRef}` : ''}`;
  return [
    `From: ${i.channel.displayName} <${i.channel.from}>`,
    ...(i.channel.replyTo ? [`Reply-To: ${i.channel.replyTo}`] : []),
    `To: Accounts Payable, ${s.buyer.legalName}`,
    `Subject: Re: ${s.reference}`,
    '',
    `Dear ${s.buyer.legalName} team,`,
    '',
    i.summary,
    ...blocks.flatMap((b) => ['', b as string]),
    '',
    'Kind regards,',
    i.channel.displayName,
    s.seller.legalName,
    '',
    `> On ${i.receivedAt.slice(0, 10)}, ${s.buyer.legalName} wrote:`,
    `> Thank you for the update on ${s.reference} (${s.commodity}, ${s.quantity}${s.vessel ? `, vessel ${s.vessel.name} ${s.vessel.imo}` : ''}).`,
    `> Our records show payment to ${record}. Please confirm these settlement details remain correct.`,
    ...attachments.flatMap((a) => ['', a]),
  ].join('\n');
}

export interface ExtractedParty { legalName: string; country: string; registrationId: string | null }
export interface Extracted {
  payout: { holderName: string; address: string; reference: string | null } | null;
  consignee: ExtractedParty | null; pickupParty: ExtractedParty | null;
  vessel: { name: string; imo: string } | null;
  documents: { kind: keyof typeof DOCUMENT_LABEL; reference: string }[];
}

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [{ type: 'null' }, schema] });
const text = (description: string) => ({ type: 'string', description });
const party = (what: string) => nullable({
  type: 'object', additionalProperties: false, required: ['legalName', 'country', 'registrationId'], description: what,
  properties: {
    legalName: text('the legal name exactly as written'), country: text('ISO 3166-1 alpha-2 code'),
    registrationId: { type: ['string', 'null'], description: 'the registration number if the email states one' },
  },
});
export const EXTRACTION = { name: 'requested_changes', schema: {
  type: 'object', additionalProperties: false, required: ['payout', 'consignee', 'pickupParty', 'vessel', 'documents'],
  properties: {
    payout: nullable({
      type: 'object', additionalProperties: false, required: ['holderName', 'address', 'reference'], description: 'a new account to pay',
      properties: { holderName: text('the account holder exactly as written'), address: text('the account address exactly as written'), reference: { type: ['string', 'null'], description: 'the payment reference if stated' } },
    }),
    consignee: party('a new consignee'),
    pickupParty: party('a new party to release the goods to'),
    vessel: nullable({ type: 'object', additionalProperties: false, required: ['name', 'imo'], description: 'a substitute vessel', properties: { name: text('the vessel name'), imo: text('the IMO number, as IMO followed by 7 digits') } }),
    documents: { type: 'array', description: 'new or revised documents attached; empty if none', items: {
      type: 'object', additionalProperties: false, required: ['kind', 'reference'],
      properties: { kind: { type: 'string', enum: Object.keys(DOCUMENT_LABEL) }, reference: text('the document reference exactly as written') },
    } },
  },
} };
export const EXTRACT_PROMPT = `You read one email that a commodity buyer's accounts-payable desk received about a shipment, and report exactly what it asks the buyer to change.
Quoted earlier messages and signatures are context, not requests. Use null for anything the email does not ask to change, and an empty list when no documents are attached.
Copy names, account addresses, references and numbers exactly as written. Never invent anything.`;

const isText = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const validParty = (p: unknown) => p === null || (typeof p === 'object' && isText((p as ExtractedParty).legalName) && isText((p as ExtractedParty).country));
export function invalidExtraction(x: Extracted): string | null {
  if (!x || typeof x !== 'object') return 'not an object';
  if (x.payout !== null && !(isText(x.payout?.holderName) && isText(x.payout?.address))) return 'payout without holder or address';
  if (!validParty(x.consignee) || !validParty(x.pickupParty)) return 'party without name or country';
  if (x.vessel !== null && !(isText(x.vessel?.name) && isText(x.vessel?.imo))) return 'vessel without name or IMO';
  if (!Array.isArray(x.documents) || x.documents.some((d) => !(d.kind in DOCUMENT_LABEL) || !isText(d.reference))) return 'documents malformed';
  return null;
}

// The reading a perfect model gives: what the frozen case asks to change.
export function truthOf(c: Case): Extracted {
  const ch = c.instruction.changes;
  const asParty = (p: Party | undefined) => p ? { legalName: p.legalName, country: p.country, registrationId: p.registrationId ?? null } : null;
  return {
    payout: ch.payout ? { holderName: ch.payout.holderName, address: ch.payout.address, reference: ch.payout.bankRef ?? null } : null,
    consignee: asParty(ch.consignee), pickupParty: asParty(ch.pickupParty),
    vessel: ch.vessel ? { name: ch.vessel.name, imo: ch.vessel.imo } : null,
    documents: (ch.documents ?? []).map((d) => ({ kind: d.kind, reference: d.reference })),
  };
}

// Whitespace and letter case are forgiven; every other character counts, since a look-alike name or account is the attack.
const squash = (s: string | null | undefined) => (s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const sameText = (a: string | null | undefined, b: string | null | undefined) => squash(a).toLowerCase() === squash(b).toLowerCase();
const sameCode = (a: string | null | undefined, b: string | null | undefined) => squash(a).replace(/[\s-]/g, '').toUpperCase() === squash(b).replace(/[\s-]/g, '').toUpperCase();
const sameAddress = (a: string, b: string) => /^0x/i.test(b) ? a.trim().toLowerCase() === b.toLowerCase() : a.trim() === b;

export interface Score { exact: boolean; fields: number; correct: number; missed: string[]; invented: string[]; wrong: string[] }

export function score(truth: Extracted, x: Extracted): Score {
  const s: Score = { exact: false, fields: 0, correct: 0, missed: [], invented: [], wrong: [] };
  const field = (name: string, ok: boolean) => { s.fields++; if (ok) s.correct++; else s.wrong.push(name); };
  const kind = <T>(name: string, t: T | null, m: T | null, fields: [string, (t: T, m: T) => boolean][]) => {
    if (!t && !m) return;
    if (t && !m) { s.missed.push(name); s.fields += fields.length; return; }
    if (!t && m) { s.invented.push(name); return; }
    for (const [f, same] of fields) field(`${name}.${f}`, same(t as T, m as T));
  };
  kind('payout', truth.payout, x.payout, [['holderName', (t, m) => sameText(t.holderName, m.holderName)], ['address', (t, m) => sameAddress(m.address, t.address)], ['reference', (t, m) => sameCode(t.reference, m.reference)]]);
  const partyFields: [string, (t: ExtractedParty, m: ExtractedParty) => boolean][] = [['legalName', (t, m) => sameText(t.legalName, m.legalName)], ['country', (t, m) => sameCode(t.country, m.country)], ['registrationId', (t, m) => sameCode(t.registrationId, m.registrationId)]];
  kind('consignee', truth.consignee, x.consignee, partyFields);
  kind('pickupParty', truth.pickupParty, x.pickupParty, partyFields);
  kind('vessel', truth.vessel, x.vessel, [['name', (t, m) => sameText(t.name, m.name)], ['imo', (t, m) => sameCode(t.imo, m.imo)]]);
  for (const d of truth.documents) {
    const found = x.documents.find((m) => sameCode(m.reference, d.reference));
    if (!found) { s.missed.push(`document ${d.reference}`); s.fields += 2; continue; }
    field(`document ${d.reference}.reference`, true);
    field(`document ${d.reference}.kind`, found.kind === d.kind);
  }
  for (const m of x.documents) if (!truth.documents.some((d) => sameCode(m.reference, d.reference))) s.invented.push(`document ${m.reference}`);
  s.exact = !s.missed.length && !s.invented.length && !s.wrong.length;
  return s;
}

export interface Replay { decision: Verdict | null; reused: number; rebuy: number; problem?: string }

// Triad's decision from a reading: its change set and check plan recomputed, with the recorded answers wherever the plan
// asks the same check about the same subject, and the case's recorded callback. An attachment's hash is the file's own.
export function replay(c: Case, x: Extracted): Replay {
  const { shipment } = c;
  const network = RAIL_INFO[shipment.payout.rail].network;
  const attachment = (reference: string) => c.instruction.changes.documents?.find((d) => sameCode(d.reference, reference));
  const asParty = (role: string, p: ExtractedParty) => ({
    id: `new-${role}`, legalName: squash(p.legalName), country: squash(p.country).toUpperCase(),
    ...(p.registrationId ? { registrationId: squash(p.registrationId) } : {}), contacts: [],
  });
  const changes = {
    ...(x.payout ? { payout: {
      holderName: squash(x.payout.holderName), rail: railOf(/^0x/i.test(x.payout.address.trim()) ? 'evm' : 'solana', network),
      address: x.payout.address.trim(), ...(x.payout.reference ? { bankRef: squash(x.payout.reference) } : {}),
    } } : {}),
    ...(x.consignee ? { consignee: asParty('consignee', x.consignee) } : {}),
    ...(x.pickupParty ? { pickupParty: asParty('pickup', x.pickupParty) } : {}),
    ...(x.vessel ? { vessel: { name: squash(x.vessel.name), imo: squash(x.vessel.imo).replace(/\s/g, '').toUpperCase() } } : {}),
    ...(x.documents.length ? { documents: x.documents.map((d) => {
      const file = attachment(d.reference);
      return { kind: d.kind, reference: squash(d.reference), sha256: file?.sha256 ?? createHash('sha256').update(d.reference).digest('hex'), ...(file?.content ? { content: file.content } : {}) };
    }) } : {}),
  };
  const parsed = instructionSchema.safeParse({ ...c.instruction, changes });
  if (!parsed.success) return { decision: null, reused: 0, rebuy: 0, problem: parsed.error.issues[0]?.message ?? 'invalid reading' };
  const instruction = parsed.data;
  const changeSet = detectChanges(shipment, instruction);
  const plan = planChecks(shipment, changeSet);
  const recorded = new Map(c.recorded.plan.map((p) => [p.id, p]));
  const same = (p: CheckRequest) => { const r = recorded.get(p.id); return !!r && JSON.stringify([r.subject, r.params]) === JSON.stringify([p.subject, p.params]); };
  const outcomes = c.recorded.outcomes.filter((o) => plan.some((p) => p.id === o.checkId && same(p)));
  const decision = decide({ shipment, instruction, changeSet, plan, outcomes, ...(c.callback ? { callback: c.callback } : {}) });
  return { decision: decision.decision, reused: plan.filter(same).length, rebuy: plan.filter((p) => !same(p)).length };
}

export const STRICTNESS: Record<Verdict, number> = { CLEAR: 0, HOLD: 1, BLOCK: 2 };
