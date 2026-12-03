// Marine cargo claims, powered by Tencent Hunyuan. Hunyuan reads the claimant's letter and states the claim; Triad
// investigates it through Telegraph (sanctions, registry, weather, the survey report, a fraud screen), checks the
// claimant and the vessel against OFAC's list, reads the recorded weather, and its claim rules decide PAY, REFER or DENY;
// then Hunyuan writes the adjuster's memo. The model never sets the decision.
//   OPENROUTER_API_KEY=... TRIAD_URL=... TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/claims.ts [claims.json] [id ...]
//   node --import tsx src/claims.ts --memo <record.json> ...   (rewrite the memo from a kept record; nothing is paid)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CLAIM_CAUSES, CLAIM_RULES, networkMode } from '@triad/core';
import type { Claim } from '@triad/core';
import { createTriadClient } from './client.js';
import type { ClaimAnswer } from './client.js';
import { askHunyuan } from './hunyuan.js';
import type { HunyuanReply } from './hunyuan.js';
import { bullets, list, NETWORKS, usdc } from './plain.js';

interface Brief { id: string; note: string; policy: Claim['policy']; letter: { from: string; subject: string; body: string }; survey?: Claim['survey'] }
type Stated = Claim['claim'];
interface Memo { headline: string; reasons: string[]; whatTheInvestigationShowed: string; stillMissing: string[]; nextSteps: string[] }
interface Billing { network?: string; transaction?: string; amountUusdc?: string }

const DECISION = { PAY: 'Pay', REFER: 'Refer to an adjuster', DENY: 'Deny' } as const;
const party = { type: 'object', additionalProperties: false, required: ['legalName', 'country'], properties: {
  legalName: { type: 'string', description: 'The legal name exactly as written' }, country: { type: 'string', description: 'ISO 3166-1 alpha-2 code' } } };
const STATED = { name: 'stated_claim', schema: {
  type: 'object', additionalProperties: false, required: ['claimant', 'lossDate', 'lossPlace', 'cause', 'amountUsd', 'vessel', 'summary'],
  properties: {
    claimant: party,
    lossDate: { type: 'string', description: 'The date of the loss as YYYY-MM-DD' },
    lossPlace: { type: 'string', description: 'The port where the loss happened, or the nearest port named, then its country: "Le Havre, France"' },
    cause: { type: 'string', enum: [...CLAIM_CAUSES] },
    amountUsd: { type: 'number', description: 'The total amount claimed in US dollars' },
    vessel: { type: 'object', additionalProperties: false, required: ['name', 'imo'], properties: {
      name: { type: 'string', description: 'The vessel carrying the cargo when the loss happened' }, imo: { type: 'string', description: 'Its IMO number, seven digits' } } },
    summary: { type: 'string', description: 'Two or three sentences: what happened, to what cargo, and what is claimed.' },
  },
} };
const MEMO = { name: 'adjuster_memo', schema: {
  type: 'object', additionalProperties: false, required: ['headline', 'reasons', 'whatTheInvestigationShowed', 'stillMissing', 'nextSteps'],
  properties: {
    headline: { type: 'string', description: 'One sentence the adjuster can act on: the decision and the main reason for it. Not a title.' },
    reasons: list('The findings behind the decision, most serious first, each one sentence naming its source when it has one. Empty when the claim is paid with nothing found.'),
    whatTheInvestigationShowed: { type: 'string', description: 'Two or three sentences: what the letter alone would have led to, and which answer, list or record changed or confirmed that.' },
    stillMissing: list('What is still unknown or unverified, and why it matters. Empty if nothing.'),
    nextSteps: list('Concrete actions for the claims team, in order, consistent with the decision.'),
  },
} };

const EXTRACT = `You read one claim letter sent to a cargo insurer and state the claim it makes, nothing else.
The vessel is the one carrying the cargo when the loss happened, even if the letter says the cargo was moved to it.
cause is heavy_weather for storms or rough seas, water_ingress for water entering without heavy weather, handling for damage in loading or discharge,
and theft, fire or other otherwise. Copy names, numbers and dates exactly. Never invent anything.`;
const WRITE = `You write the memo for the claims adjuster about to act on the decision below.
Triad has already decided, with fixed rules over the evidence; your job is to explain that decision, never to change or soften it.
Plain English, short sentences, no rule codes or check ids. Use only the facts given; name sources exactly as given; do not invent people, figures or sources.
A fraud screen and a model's opinion are information, not findings: never present them as proof.`;
const usable = (m: Memo) => m.headline.trim().length < 25 ? 'the headline is a title, not advice'
  : m.whatTheInvestigationShowed.trim().length < 60 ? 'what the investigation showed is missing'
  : !m.nextSteps.length ? 'there are no next steps'
  : /\bC-[A-Z]|sanctions:|registry:/.test(JSON.stringify(m)) ? 'it uses internal terms' : null;

const base = (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, '');
const triad = createTriadClient({
  baseUrl: base,
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
  network: networkMode(process.env.TRIAD_NETWORK),
});

const CHECKS: Record<string, string> = { registry: 'Company registry', sanctions: 'Sanctions', weather: 'Weather', document: 'Survey report', fraud: 'Fraud screen' };
const ROLES: Record<string, string> = { claimant: ' on the claimant', vessel: ' on the vessel', loss: ' at the place of loss', document: '', claim: ' of the claim' };
const label = (checkId: string) => { const [check = '', role = ''] = checkId.split(':'); return `${CHECKS[check] ?? check}${ROLES[role] ?? ` (${role})`}`; };
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
const sourceLines = (answer: ClaimAnswer) => answer.record.outcomes.flatMap((o) => o.sources.map((s) =>
  `${label(o.checkId)}: ${s.name} (${s.status}). ${s.detail}${s.purchase ? ` Receipt ${s.purchase.receiptHash?.slice(0, 12) ?? 'unnamed'}…, ${usdc(Number(s.purchase.amountUusdc))}.` : ''}`));

function render(brief: Brief, stated: HunyuanReply<Stated>, answer: ClaimAnswer, memo: HunyuanReply<Memo>): string {
  const { decision, weather, cost } = answer.record;
  const billing = answer.billing as Billing;
  const tokens = [stated, memo].reduce((n, r) => n + r.usage.promptTokens + r.usage.completionTokens, 0);
  const modelCost = [stated, memo].reduce((n, r) => n + (r.usage.costUsd ?? 0), 0);
  return `# Claim ${brief.id}: ${brief.letter.subject}

**Decision: ${DECISION[decision.decision]}.**${decision.decision === 'PAY' ? ` Payable: ${usd(decision.payableUsd)} (claimed ${usd(stated.value.amountUsd)}, less the ${usd(brief.policy.deductibleUsd)} deductible).` : ''} ${memo.value.headline}

> ${brief.note}

## The claim
${stated.value.summary.trim()} Claimed by ${stated.value.claimant.legalName} under policy ${brief.policy.number} (sum insured ${usd(brief.policy.sumInsuredUsd)}).

## Why
${decision.hits.length ? bullets(decision.hits.map((h) => `${h.text} (${h.effect === 'deny' ? 'denies the claim' : 'refers it to an adjuster'}: ${CLAIM_RULES[h.rule].toLowerCase()}).`)) : '- Every rule passed: the claim is covered, the parties and the vessel are clear, and the record supports the cause.'}

## What the investigation showed
${memo.value.whatTheInvestigationShowed}

${bullets(decision.facts)}
${weather ? `\nWeather record: ${weather.source}, ${weather.place.name} (${weather.place.latitude.toFixed(2)}, ${weather.place.longitude.toFixed(2)}): ${weather.days.map((d) => `${d.date} gusts ${d.gustMaxKmh ?? '?'} km/h, rain ${d.precipitationMm ?? '?'} mm`).join('; ')}.\n` : ''}
## Evidence
${bullets(sourceLines(answer))}

## Still missing
${bullets(memo.value.stillMissing)}

## Next steps
${bullets(memo.value.nextSteps)}

## Record
- Triad claim record ${answer.record_sha256}${answer.attestation ? `, signed by ${answer.attestation.signer}` : ''}; rules ${decision.policy}.
- Telegraph intelligence bought by Triad: ${cost.purchases} answers, ${usdc(Number(cost.telegraphUusdc))}.
- This claim check was paid ${usdc(Number(billing.amountUusdc ?? 0))} over x402 on ${NETWORKS[billing.network ?? ''] ?? billing.network ?? 'the free allowance'}${billing.transaction ? `, transaction ${billing.transaction}` : ''}.
- Read and written by ${memo.model}, served by ${memo.provider}: ${tokens} tokens, ${modelCost ? `$${modelCost.toFixed(4)}` : 'cost not reported'}. Testnet demonstration: Telegraph testnet, ${NETWORKS[billing.network ?? ''] ?? 'testnet'}.
`;
}

interface Kept { brief: Brief; stated: HunyuanReply<Stated>; claim: Claim; answer: ClaimAnswer; facts: unknown; memo: HunyuanReply<Memo> | null }

async function writeMemo(file: string, kept: Kept): Promise<void> {
  const memo = await askHunyuan<Memo>(WRITE, JSON.stringify(kept.facts, null, 2), MEMO, usable);
  await writeFile(file, JSON.stringify({ ...kept, memo }, null, 2) + '\n');
  await writeFile(file.replace(/\.json$/, '.md'), render(kept.brief, kept.stated, kept.answer, memo));
  console.log(`${DECISION[kept.answer.decision].padEnd(20)} ${kept.brief.id}: ${memo.value.headline}\n                     ${file.replace(/\.json$/, '.md')}`);
}

async function handle(brief: Brief): Promise<void> {
  const stated = await askHunyuan<Stated>(EXTRACT, `From: ${brief.letter.from}\nSubject: ${brief.letter.subject}\n\n${brief.letter.body}`, STATED,
    (s) => !/^\d{4}-\d{2}-\d{2}$/.test(s.lossDate) ? 'the loss date is not YYYY-MM-DD' : !/^(IMO)?\d{7}$/i.test(s.vessel.imo) ? 'the IMO number is not seven digits'
      : !/^[A-Z]{2}$/.test(s.claimant.country) ? 'the country is not an ISO code' : !s.lossPlace.includes(',') ? 'the place has no country' : null);
  const claim: Claim = { id: brief.id, policy: brief.policy, claim: stated.value, ...(brief.survey ? { survey: brief.survey } : {}) };
  const answer = await triad.claim(claim, { payUpFront: true });
  const facts = {
    decision: DECISION[answer.decision], payableUsd: answer.payableUsd, policy: brief.policy, claim: stated.value,
    findings: answer.rules.map((h) => `${h.text} (${h.effect === 'deny' ? 'this denies the claim' : 'this refers the claim to an adjuster'})`),
    facts: answer.facts, unknowns: answer.unknowns, weatherRecord: answer.record.weather,
    sources: answer.record.outcomes.flatMap((o) => o.sources.map((s) => ({ check: label(o.checkId), source: s.name, status: s.status, said: s.detail }))),
    letterAlone: `Read alone, the letter states a ${stated.value.cause.replace('_', ' ')} loss of ${usd(stated.value.amountUsd)} on ${stated.value.vessel.name}, which the policy's perils would cover.`,
  };
  const kept: Kept = { brief, stated, claim, answer, facts, memo: null };
  const file = resolve(outDir, `${new Date().toISOString().slice(0, 16).replace(/:/g, '')}Z-${brief.id}.json`);
  await writeFile(file, JSON.stringify(kept, null, 2) + '\n');
  await writeMemo(file, kept);
}

const outDir = resolve(import.meta.dirname, '../../../docs/results/claims');
await mkdir(outDir, { recursive: true });
const args = process.argv.slice(2);
if (args[0] === '--memo') {
  for (const file of args.slice(1)) await writeMemo(resolve(file), JSON.parse(await readFile(file, 'utf8')) as Kept);
} else {
  const briefs = (JSON.parse(await readFile(args[0] ?? resolve(import.meta.dirname, '../examples/claims.json'), 'utf8')) as Brief[])
    .filter((b) => args.length < 2 || args.slice(1).includes(b.id));
  for (const brief of briefs) await handle(brief);
}
