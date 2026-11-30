// Decision assurance before a consequential payment or cargo release, powered by Tencent Hunyuan. Hunyuan reads the
// email the business received and says what it asks to change; Triad investigates through Telegraph (each check paid
// over x402, on Monad testnet with an EVM payer key) and its fixed rules make the decision; a required check that came
// back unavailable or unreadable is bought again; then Hunyuan writes the case for the person who decides. The model
// never sets the verdict: the memo's verdict is Triad's, and the counterfactuals are computed by the same rules.
//   OPENROUTER_API_KEY=... TRIAD_URL=... TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/assure.ts [briefs.json] [id ...]
//   node --import tsx src/assure.ts --memo <record.json> ...   (rewrite the memo from a kept record; nothing is paid)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { decide } from '@triad/core';
import type { CallbackResult, Decision } from '@triad/core';
import { createTriadClient } from './client.js';
import type { Issued } from './client.js';
import { askHunyuan } from './hunyuan.js';
import type { HunyuanReply } from './hunyuan.js';

interface Brief {
  id: string; decision: string; amountUsd: number;
  vendor: { supplier: Record<string, string>; account: { holder: string; number: string }; contact: Record<string, string> };
  email: { fromName: string; from: string; replyTo?: string; subject: string; body: string };
}
interface Requested { summary: string; kind: 'none' | 'payout' | 'pickup'; holder: string | null; number: string | null; legalName: string | null; country: string | null }
interface Billing { network?: string; transaction?: string; amountUusdc?: string }
interface Memo { headline: string; materialRisks: string[]; whatTheIntelligenceChanged: string; observations: string[]; stillMissing: string[]; nextSteps: string[] }

const nullable = (description: string) => ({ type: ['string', 'null'], description });
const REQUESTED = { name: 'requested_change', schema: {
  type: 'object', additionalProperties: false, required: ['summary', 'kind', 'holder', 'number', 'legalName', 'country'],
  properties: {
    summary: { type: 'string', description: 'One sentence: who asks the business to do what, naming the new account or party.' },
    kind: { type: 'string', enum: ['none', 'payout', 'pickup'] },
    holder: nullable('payout only: the new account holder, exactly as written'),
    number: nullable('payout only: the new account number or IBAN, exactly as written'),
    legalName: nullable('pickup only: the legal name of the party the goods should go to, exactly as written'),
    country: nullable('pickup only: that party\'s country as an ISO 3166-1 alpha-2 code'),
  },
} };
const list = (description: string) => ({ type: 'array', items: { type: 'string' }, description });
const MEMO = { name: 'decision_memo', schema: {
  type: 'object', additionalProperties: false, required: ['headline', 'materialRisks', 'whatTheIntelligenceChanged', 'observations', 'stillMissing', 'nextSteps'],
  properties: {
    headline: { type: 'string', description: 'One sentence the reader can act on: the advice and the main reason for it. Not a title.' },
    materialRisks: list('The findings behind the verdict, most serious first (anything that stops the decision comes first), each one sentence naming its source when it has one (a finding from Triad\'s own rules has none). The amount or a country alone is not a risk.'),
    whatTheIntelligenceChanged: { type: 'string', description: 'Two or three sentences: what the email and the vendor record alone would have led to, including after a phone confirmation, and which answer or list changed that.' },
    observations: list('At most three things a careful reader would miss and fixed rules cannot see, in plain sentences with no prefix. For an answer set aside as being about another entity, give that name in English (translate or transliterate it) and say whether it is likely the same company. Do not repeat a source\'s status. Empty if nothing.'),
    stillMissing: list('What is still unknown or unverified, and why it matters. Empty if nothing.'),
    nextSteps: list('Concrete actions for the business, in order, consistent with the verdict.'),
  },
} };

const EXTRACT = `You read one email a business received from a supplier and say what it asks the business to change, nothing else.
kind is "payout" if it asks the business to pay a different bank account (give the account holder and the account number exactly as written),
"pickup" if it asks the business to release goods to a different party (give that party's legal name exactly as written and its country as an ISO 3166-1 alpha-2 code),
and "none" if it asks for nothing to change. Copy names and numbers exactly. Never invent anything; use null for whatever the email does not state.`;
const WRITE = `You write the decision memo for the finance or operations lead who is about to make the decision below.
Triad has already decided, with fixed rules over the evidence; your job is to explain that verdict, never to change or soften it.
Write for a busy reader: plain English, short sentences, and no internal terms such as "counterfactual", rule codes or check ids.
Use only the facts given, in your own words: never mention the input itself ("as stated in the findings"). Name sources exactly as given. Do not invent people, figures, lists or sources.
counterfactuals tells you what the same rules decide from the email and vendor record alone, and after the trusted contact confirms by phone;
use it to say what the investigation changed. Observations are yours and change nothing; the memo labels them as such.`;
const JARGON = /counterfactual|\bR-[A-Z]|registry:|sanctions:|as stated in the/i;
const usable = (m: Memo) => m.headline.trim().length < 25 || /^decision memo/i.test(m.headline) ? 'the headline is a title, not advice'
  : m.whatTheIntelligenceChanged.trim().length < 60 ? 'what the intelligence changed is missing'
  : m.observations.length > 3 ? 'more than three observations'
  : !m.nextSteps.length ? 'there are no next steps'
  : JARGON.test(JSON.stringify(m)) ? 'it uses internal terms' : null;

const NETWORKS: Record<string, string> = { 'eip155:10143': 'Monad testnet (eip155:10143)', 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1': 'Solana devnet' };
const VERDICT = { CLEAR: 'Release', HOLD: 'Hold', BLOCK: 'Stop' } as const;
const ADVICE = { CLEAR: 'Proceed.', HOLD: 'Do not proceed yet.', BLOCK: 'Do not proceed.' } as const;

const base = (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, '');
const args = process.argv.slice(2);
const triad = createTriadClient({
  baseUrl: base,
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
});

function changeOf(r: Requested) {
  if (r.kind === 'payout' && r.holder && r.number) return { kind: 'payout' as const, holder: r.holder, number: r.number };
  if (r.kind === 'pickup' && r.legalName && r.country) return { kind: 'pickup' as const, legalName: r.legalName, country: r.country };
  if (r.kind === 'none') return { kind: 'none' as const };
  throw new Error(`The email asks for a ${r.kind} change but does not state its details.`);
}

// What the same rules decide from the email and the record alone, and once the trusted contact confirms on the line.
type Counterfactuals = ReturnType<typeof counterfactuals>;
function counterfactuals(issued: Issued) {
  const { shipment, instruction, changeSet, plan, outcomes, decision } = issued.evidence;
  const target = decision.callback.target;
  const confirmed: CallbackResult | undefined = target ? { contactId: target.contactId, channel: target.channel, outcome: 'confirmed', respondedAt: new Date().toISOString() } : undefined;
  const alone = (callback?: CallbackResult) => decide({ shipment, instruction, changeSet, plan: [], outcomes: [], ...(callback ? { callback } : {}) });
  const withIntel = (callback?: CallbackResult) => decide({ shipment, instruction, changeSet, plan, outcomes, ...(callback ? { callback } : {}) });
  const row = (d: Decision) => ({ verdict: VERDICT[d.decision], needs: d.needs });
  return {
    callbackTarget: target ? `${target.name}, ${target.channel} ${target.address} (from the vendor record, not the email)` : null,
    emailAndRecordAlone: row(alone()), aloneAfterConfirmedCallback: confirmed ? row(alone(confirmed)) : null,
    withTelegraph: row(decision), withTelegraphAfterConfirmedCallback: confirmed ? row(withIntel(confirmed)) : null,
  };
}

const CHECKS: Record<string, string> = { registry: 'Company registry', sanctions: 'Sanctions', vat: 'Tax number', identity: 'Business identity', mail: 'Email security', document: 'Document', vessel: 'Vessel' };
const ROLES: Record<string, string> = { seller: 'the supplier', payee: 'the payee', consignee: 'the consignee', pickup_party: 'the new pickup party', sender_domain: 'the sender’s domain', vessel: 'the vessel', document: 'the document' };
const label = (checkId: string) => { const [check = '', role = ''] = checkId.split(':'); return `${CHECKS[check] ?? check} check on ${ROLES[role] ?? role}`; };
const EFFECTS: Record<string, string> = { block: 'stops the decision', hold_callback: 'needs the trusted contact to confirm', hold_evidence: 'needs more evidence' };

function sources(issued: Issued) {
  return issued.evidence.outcomes.flatMap((o) => o.sources.map((s) => ({
    check: label(o.checkId), source: s.name, kind: s.kind, status: s.status, said: s.detail,
    receipt: s.purchase ? { receiptHash: s.purchase.receiptHash, signalHash: s.purchase.signalHash, amountUusdc: s.purchase.amountUusdc } : null,
  })));
}

const usdc = (uusdc: number) => `$${(uusdc / 1e6).toFixed(2)}`;
const bullets = (items: string[]) => items.length ? items.map((i) => `- ${i}`).join('\n') : '- None.';

function render(brief: Brief, requested: HunyuanReply<Requested>, billing: Billing, final: Issued, retried: boolean, memo: HunyuanReply<Memo>, cf: Counterfactuals): string {
  const d = final.evidence.decision.decision;
  const hunyuanCost = [requested, memo].reduce((n, r) => n + (r.usage.costUsd ?? 0), 0);
  const tokens = [requested, memo].reduce((n, r) => n + r.usage.promptTokens + r.usage.completionTokens, 0);
  const row = (label: string, r: { verdict: string; needs: string[] } | null) => r ? `| ${label} | ${r.verdict}${r.needs.length ? ` (waiting for ${r.needs.join(' and ')})` : ''} |` : '';
  return `# Decision memo: ${brief.decision}

**Verdict: ${VERDICT[d]}. ${ADVICE[d]}** Amount at stake: $${brief.amountUsd.toLocaleString('en-US')}.

${memo.value.headline}

## What the email asks
From ${brief.email.fromName} <${brief.email.from}>, "${brief.email.subject}". ${requested.value.summary.trim()}

## Material risks
${bullets(memo.value.materialRisks)}

## What the intelligence changed
${memo.value.whatTheIntelligenceChanged}

| Decided by Triad's rules | Verdict |
| --- | --- |
${[row('Email and vendor record alone', cf.emailAndRecordAlone), row('Same, after the trusted contact confirms', cf.aloneAfterConfirmedCallback), row('After Triad\'s investigation (Telegraph answers and official lists)', cf.withTelegraph), row('After the investigation, once the trusted contact confirms', cf.withTelegraphAfterConfirmedCallback)].filter(Boolean).join('\n')}

## Evidence
${!sources(final).length ? '- Triad bought no answers: the email and the vendor record were enough for its rules to decide.' : bullets(sources(final).map((s) => `${s.check}: ${s.source} (${s.status}). ${s.said}${s.receipt ? ` Receipt ${s.receipt.receiptHash?.slice(0, 12) ?? 'unnamed'}…, ${usdc(Number(s.receipt.amountUusdc))}.` : ''}`))}${retried ? '\n\nA required check came back without a usable answer, so the agent had Triad buy it again before writing this memo.' : ''}

${memo.value.observations.length ? `## Observations by Hunyuan (not used by the rules)\n${bullets(memo.value.observations)}\n\n` : ''}## Still missing
${bullets(memo.value.stillMissing)}

## Next steps
${bullets(memo.value.nextSteps)}

## Record
- Triad evidence file ${final.evidence_sha256}${final.attestation ? `, signed by ${final.attestation.signer}` : ''}; rules ${final.evidence.decision.policy}.
- Telegraph intelligence bought by Triad: ${final.evidence.cost.purchases} answers, ${usdc(Number(final.evidence.cost.telegraphUusdc))}.
- This check was paid ${usdc(Number(billing.amountUusdc ?? 0))} over x402 on ${NETWORKS[billing.network ?? ''] ?? billing.network ?? 'the free allowance'}${billing.transaction ? `, transaction ${billing.transaction}` : ''}.
- Written by ${memo.model}, served by ${memo.provider}: ${tokens} tokens over ${2 + (requested.rejected?.length ?? 0) + (memo.rejected?.length ?? 0)} calls, ${hunyuanCost ? `$${hunyuanCost.toFixed(4)}` : 'cost not reported'}. Testnet demonstration: Telegraph testnet, Monad testnet.
`;
}

interface Kept {
  brief: Brief; requested: HunyuanReply<Requested>; input: unknown; billing: Billing; retried: boolean; issued: Issued;
  decision: string; counterfactuals: Counterfactuals; cost: Issued['evidence']['cost']; facts: unknown; memo: HunyuanReply<Memo> | null;
}

// The paid result is kept before the memo is asked for, so a failed memo never costs the check: `--memo <record.json>`
// writes the memo again from a kept record.
async function writeMemo(file: string, record: Kept): Promise<void> {
  const memo = await askHunyuan<Memo>(WRITE, JSON.stringify(record.facts, null, 2), MEMO, usable);
  await writeFile(file, JSON.stringify({ ...record, memo }, null, 2) + '\n');
  await writeFile(file.replace(/\.json$/, '.md'), render(record.brief, record.requested, record.billing, record.issued, record.retried, memo, record.counterfactuals));
  console.log(`${VERDICT[record.issued.evidence.decision.decision].padEnd(7)} ${record.brief.id}: ${memo.value.headline}\n        ${file.replace(/\.json$/, '.md')}`);
}

async function assure(brief: Brief): Promise<void> {
  const requested = await askHunyuan<Requested>(EXTRACT, `Subject: ${brief.email.subject}\nFrom: ${brief.email.fromName} <${brief.email.from}>\n\n${brief.email.body}`, REQUESTED,
    (r) => r.summary.trim().length < 20 ? 'the summary is too short'
      : (r.kind === 'payout' && !(r.holder && r.number)) || (r.kind === 'pickup' && !(r.legalName && r.country)) ? `the ${r.kind} details are missing` : null);
  const input = {
    supplier: brief.vendor.supplier, account: brief.vendor.account, contact: brief.vendor.contact,
    email: { fromName: brief.email.fromName, from: brief.email.from, ...(brief.email.replyTo ? { replyTo: brief.email.replyTo } : {}), message: brief.email.body.slice(0, 2000) },
    change: changeOf(requested.value),
  };
  const answer = await triad.check(input, { payUpFront: true });
  const retried = answer.evidence.decision.needs.includes('evidence');
  const final = retried ? await triad.retryMissing(answer.evidence_sha256) : answer;
  const cf = counterfactuals(final);
  const facts = {
    decisionBeingMade: brief.decision, amountUsd: brief.amountUsd, emailAsks: requested.value,
    verdict: VERDICT[final.evidence.decision.decision], advice: ADVICE[final.evidence.decision.decision],
    findings: final.evidence.decision.hits.map((h) => `${h.text} (this ${EFFECTS[h.effect] ?? h.effect})`),
    facts: final.evidence.decision.facts, warnings: final.evidence.decision.warnings, unknowns: final.evidence.decision.unknowns,
    sources: sources(final), counterfactuals: cf,
  };
  const record: Kept = {
    brief, requested, input, billing: answer.billing as Billing, retried, issued: final, decision: final.evidence.decision.decision,
    counterfactuals: cf, cost: final.evidence.cost, facts, memo: null,
  };
  const file = resolve(outDir, `${new Date().toISOString().slice(0, 16).replace(/:/g, '')}Z-${brief.id}.json`);
  await writeFile(file, JSON.stringify(record, null, 2) + '\n');
  await writeMemo(file, record);
}

const outDir = resolve(import.meta.dirname, '../../../docs/results/assurance');
await mkdir(outDir, { recursive: true });
if (args[0] === '--memo') {
  for (const file of args.slice(1)) await writeMemo(resolve(file), JSON.parse(await readFile(file, 'utf8')) as Kept);
} else {
  const briefs = (JSON.parse(await readFile(args[0] ?? resolve(import.meta.dirname, '../examples/briefs.json'), 'utf8')) as Brief[])
    .filter((b) => args.length < 2 || args.slice(1).includes(b.id));
  for (const brief of briefs) await assure(brief);
}
