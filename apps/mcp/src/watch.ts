// Continuous supplier intelligence, powered by Tencent Hunyuan. Each cycle, Triad screens every supplier on the
// watchlist (registry and sanctions through Telegraph, each screening paid over x402) and the agent compares the result
// with what was last known. A supplier that hasn't changed costs one screening and nothing more. When one has (a new
// sanctions listing, a company no longer active), the agent holds every pending payment to it and Hunyuan writes the
// investigation for the people who approve payments. Triad's rules decide; Hunyuan explains.
//   OPENROUTER_API_KEY=... TRIAD_URL=... TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/watch.ts [watchlist.json] [--every <hours>]
//   node --import tsx src/watch.ts --memo <investigation.json> ...   (rewrite an investigation from its kept record; nothing is paid)
//   node --import tsx src/watch.ts --summary <cycle.json> ...      (rewrite a cycle's summary from its record)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { decide, networkMode } from '@triad/core';
import { createTriadClient } from './client.js';
import type { ScreenAnswer } from './client.js';
import { askHunyuan } from './hunyuan.js';
import type { HunyuanReply } from './hunyuan.js';
import { bullets, EFFECTS, evidenceLines, list, NETWORKS, sources, usdc, VERDICT } from './plain.js';

type Screening = ScreenAnswer['screening'];
interface Supplier {
  id: string; relationship: string;
  supplier: { legalName: string; country: string; domain: string; registrationId?: string };
  contact: { name: string; email: string; phone?: string };
  onboarded: { on: string; sanctions: 'clear' | 'match'; registry: 'active' | 'inactive' };
}
interface Payment { id: string; supplierId: string; amountUsd: number; due: string; for: string }
interface Watchlist { business: string; note: string; suppliers: Supplier[]; payments: Payment[] }
interface Fact<T> { value: T; on: string; source: string }
interface Known { sanctions: Fact<'clear' | 'match'> & { lists: string | null }; registry: Fact<'active' | 'inactive'> }
interface Change { what: string; before: string; after: string }
interface Billing { network?: string; transaction?: string; amountUusdc?: string }
interface Investigation { headline: string; whatChanged: string; implications: string[]; recommendations: string[]; observations: string[]; stillMissing: string[] }
interface Kept {
  business: string; supplier: Supplier; before: Known; changes: Change[]; held: Payment[]; screened: ScreenAnswer; billing: Billing;
  withoutTheWatch: string; facts: unknown; investigation: HunyuanReply<Investigation> | null;
}

const INVESTIGATION = { name: 'supplier_investigation', schema: {
  type: 'object', additionalProperties: false, required: ['headline', 'whatChanged', 'implications', 'recommendations', 'observations', 'stillMissing'],
  properties: {
    headline: { type: 'string', description: 'One sentence the reader can act on: what changed about the supplier and what to do. Not a title.' },
    whatChanged: { type: 'string', description: 'Two or three sentences: what was last known about the supplier and when, what this screening found, and which sources said so.' },
    implications: list('What this means for the business, most serious first: the payments held, with amounts and due dates, then anything else the facts show. Each one sentence.'),
    recommendations: list('Concrete actions, in order, each resting on a fact given and consistent with the verdict.'),
    observations: list('At most three things a careful reader would miss and fixed rules cannot see, in plain sentences with no prefix. For an answer set aside as being about another entity, give that name in English (translate or transliterate it) and say whether it is likely the same company; a trading name is often a contraction of the full legal name. Do not repeat a source\'s status. Empty if nothing.'),
    stillMissing: list('What is still unknown or unverified, and why it matters. Empty if nothing.'),
  },
} };
const WRITE = `You write the investigation for the people who approve supplier payments at the business below, after Triad's scheduled
screening found that a supplier has changed since it was last checked. Triad has already decided, with fixed rules over evidence bought
through Telegraph; explain that verdict, never change or soften it. The payments listed are already held.
Write for a busy reader: plain English, short sentences, and no internal terms such as rule codes or check ids.
Use only the facts given, in your own words: never mention the input itself ("as stated in the findings"). Name sources exactly as given.
Do not invent people, figures, lists, dates or sources. withoutTheWatch says what Triad's payment-time check would decide for these
payments, which change nothing about where the money goes: use it to say why only a scheduled screening catches this.
Give no legal conclusions; where a sanctions list is involved, recommend that compliance and legal review it before anything is paid.
Observations are yours and change nothing; the investigation labels them as such.`;
const JARGON = /counterfactual|\bR-[A-Z]|registry:|sanctions:|as stated in the|withoutTheWatch/i;
const usable = (m: Investigation) => m.headline.trim().length < 25 || /^(supplier )?(alert|investigation)\b/i.test(m.headline) ? 'the headline is a title, not advice'
  : m.whatChanged.trim().length < 60 ? 'what changed is missing'
  : m.observations.length > 3 ? 'more than three observations'
  : !m.recommendations.length ? 'there are no recommendations'
  : JARGON.test(JSON.stringify(m)) ? 'it uses internal terms' : null;

const base = (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, '');
const args = process.argv.slice(2);
const triad = createTriadClient({
  baseUrl: base,
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
  network: networkMode(process.env.TRIAD_NETWORK),
});
const outDir = resolve(import.meta.dirname, '../../../docs/results/watch');
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dollars = (n: number) => `$${n.toLocaleString('en-US')}`;
const SANCTIONS = { match: 'match', clear: 'clear', unknown: 'not confirmed' } as const;
const REGISTRY = { active: 'active', inactive: 'not active', other_entity: 'answer was about another entity', unknown: 'not confirmed' } as const;

// A rule's reason in the sources' own words when they disagree, since the rule's summary only names who said what.
function why(screened: ScreenAnswer, hit: ScreenAnswer['evidence']['decision']['hits'][number]): string {
  const outcome = screened.evidence.outcomes.find((o) => o.checkId === hit.checkId);
  return outcome?.status === 'conflict' ? `sources disagree: ${outcome.sources.filter((s) => s.status === 'answered').map((s) => s.detail).join(' ')}` : hit.text;
}

const onboarding = (s: Supplier): Known => ({
  sanctions: { value: s.onboarded.sanctions, lists: null, on: s.onboarded.on, source: 'onboarding screening in the vendor record' },
  registry: { value: s.onboarded.registry, on: s.onboarded.on, source: 'onboarding screening in the vendor record' },
});

// Only a confirmed answer moves what is known; a screening that couldn't confirm something leaves the last known value.
function advance(before: Known, now: Screening, at: string): { known: Known; changes: Change[] } {
  const was = (f: Fact<string>) => `${f.value} (${f.source}, ${day(f.on)})`;
  const changes: Change[] = [];
  const known: Known = { sanctions: { ...before.sanctions }, registry: { ...before.registry } };
  if (now.sanctions !== 'unknown') {
    if (now.sanctions !== before.sanctions.value) changes.push({ what: 'sanctions', before: was(before.sanctions), after: now.sanctions === 'match' ? `match${now.lists ? `: ${now.lists}` : ''}` : 'clear' });
    known.sanctions = { value: now.sanctions, lists: now.lists, on: at, source: 'Triad screening' };
  }
  if (now.registry === 'active' || now.registry === 'inactive') {
    if (now.registry !== before.registry.value) changes.push({ what: 'company registry', before: was(before.registry), after: REGISTRY[now.registry] });
    known.registry = { value: now.registry, on: at, source: 'Triad screening' };
  }
  return { known, changes };
}

// What Triad's payment-time check decides for a payment that changes nothing: the same record, no intelligence bought.
function withoutTheWatch(screened: ScreenAnswer): string {
  const { shipment, instruction, changeSet } = screened.evidence;
  const alone = decide({ shipment, instruction, changeSet, plan: [], outcomes: [] });
  return `${VERDICT[alone.decision]}: these payments change nothing about where the money goes, so Triad's payment-time check buys no intelligence for them${alone.decision === 'CLEAR' ? ' and would pay them as agreed' : ''}.`;
}

function render(k: Kept, investigation: HunyuanReply<Investigation>): string {
  const d = k.screened.evidence.decision.decision;
  const held = k.held.reduce((n, p) => n + p.amountUsd, 0);
  const now = k.screened.screening;
  const tokens = investigation.usage.promptTokens + investigation.usage.completionTokens;
  const calls = 1 + (investigation.rejected?.length ?? 0);
  return `# Supplier investigation: ${k.supplier.supplier.legalName}

**Screening: ${VERDICT[d]}.** ${k.held.length ? `Payments held: ${k.held.length}, ${dollars(held)}.` : 'No pending payments.'}

${investigation.value.headline}

## What changed
${investigation.value.whatChanged}

| | Sanctions | Company registry |
| --- | --- | --- |
| Last known | ${k.before.sanctions.value} (${k.before.sanctions.source}, ${day(k.before.sanctions.on)}) | ${k.before.registry.value} (${k.before.registry.source}, ${day(k.before.registry.on)}) |
| This screening | ${SANCTIONS[now.sanctions]}${now.lists ? `: ${now.lists}` : ''} | ${REGISTRY[now.registry]} |

## Payments held
| Payment | For | Due | Amount | Without the watch |
| --- | --- | --- | --- | --- |
${k.held.map((p) => `| ${p.id} | ${p.for} | ${day(p.due)} | ${dollars(p.amountUsd)} | ${k.withoutTheWatch.split(':')[0]} |`).join('\n') || '| None | | | | |'}

${k.withoutTheWatch}

## Implications
${bullets(investigation.value.implications)}

## Recommendations
${bullets(investigation.value.recommendations)}

## Evidence
${bullets(evidenceLines(k.screened))}

${investigation.value.observations.length ? `## Observations by Hunyuan (not used by the rules)\n${bullets(investigation.value.observations)}\n\n` : ''}## Still missing
${bullets(investigation.value.stillMissing)}

## Record
- Triad evidence file ${k.screened.evidence_sha256}${k.screened.attestation ? `, signed by ${k.screened.attestation.signer}` : ''}; rules ${k.screened.evidence.decision.policy}.
- Telegraph intelligence bought by Triad: ${k.screened.evidence.cost.purchases} answers, ${usdc(Number(k.screened.evidence.cost.telegraphUusdc))}.
- This screening was paid ${usdc(Number(k.billing.amountUusdc ?? 0))} over x402 on ${NETWORKS[k.billing.network ?? ''] ?? k.billing.network ?? 'the free allowance'}${k.billing.transaction ? `, transaction ${k.billing.transaction}` : ''}.
- Written by ${investigation.model}, served by ${investigation.provider}: ${tokens} tokens over ${calls} call${calls === 1 ? '' : 's'}, ${investigation.usage.costUsd ? `$${investigation.usage.costUsd.toFixed(4)}` : 'cost not reported'}. Testnet demonstration: Telegraph testnet, Monad testnet; the vendor master is synthetic.
`;
}

// The paid screening is kept before the investigation is asked for, so a failed write-up never costs the screening.
async function investigate(file: string, k: Kept): Promise<HunyuanReply<Investigation>> {
  const investigation = await askHunyuan<Investigation>(WRITE, JSON.stringify(k.facts, null, 2), INVESTIGATION, usable);
  await writeFile(file, JSON.stringify({ ...k, investigation }, null, 2) + '\n');
  await writeFile(file.replace(/\.json$/, '.md'), render(k, investigation));
  return investigation;
}

interface Row {
  supplier: string; legalName?: string; error?: string; decision?: keyof typeof VERDICT; screening?: Screening; known?: Known; changes?: Change[];
  reason?: string | null; investigation?: string | null; evidence_sha256?: string; evidence?: unknown;
}
interface CycleRecord {
  at: string; business: string; note: string; triad: string; suppliers: Row[];
  totals: { screened: number; changed: number; held: number; heldUsd: number; paidToTriadUusdc: number; telegraphAnswers: number; telegraphUusdc: number };
  payments: (Payment & { status: string })[];
}

function summary(c: CycleRecord): string {
  const t = c.totals;
  const cell = (now: string, confirmed: boolean, last?: Fact<string>) => confirmed || !last ? now : `${now} (last known ${last.value}, ${day(last.on)})`;
  const notes = c.suppliers.filter((r) => r.reason && r.decision === 'HOLD').map((r) => `- ${r.legalName} was not fully confirmed this cycle, so its last known state carries forward and its payment still goes through Triad's payment-time check: ${r.reason}`);
  return `# Watch cycle, ${day(c.at)} ${c.at.slice(11, 16)} UTC: ${c.business}

${t.screened} suppliers screened · ${t.changed} changed · ${t.held} payment${t.held === 1 ? '' : 's'} held (${dollars(t.heldUsd)}) · Telegraph intelligence: ${t.telegraphAnswers} answers, ${usdc(t.telegraphUusdc)} · paid to Triad: ${usdc(t.paidToTriadUusdc)}

| Supplier | Screening | Sanctions | Company registry | Since last known | Payments |
| --- | --- | --- | --- | --- | --- |
${c.suppliers.map((r) => {
    if (r.error || !r.screening || !r.decision) return `| ${r.supplier} | not screened | | | | ${r.error ?? ''} |`;
    const sc = r.screening;
    const pays = c.payments.filter((p) => p.supplierId === r.supplier).map((p) => `${p.id} ${dollars(p.amountUsd)} ${p.status}`).join(', ');
    return `| ${r.legalName} | ${VERDICT[r.decision]} | ${cell(`${SANCTIONS[sc.sanctions]}${sc.lists ? `: ${sc.lists}` : ''}`, sc.sanctions !== 'unknown', r.known?.sanctions)} | ${cell(REGISTRY[sc.registry], sc.registry === 'active' || sc.registry === 'inactive', r.known?.registry)} | ${r.changes?.length ? r.changes.map((ch) => `${ch.what}: ${ch.before} → ${ch.after}`).join('; ') : 'no change'} | ${pays || 'none'}${r.investigation ? ` · [investigation](${r.investigation})` : ''} |`;
  }).join('\n')}
${notes.length ? `\n${notes.join('\n')}\n` : ''}
${c.suppliers.every((r) => r.error || r.evidence) ? `Every screening's signed evidence file is in [\`${c.at.slice(0, 16).replace(/:/g, '')}Z.json\`](${c.at.slice(0, 16).replace(/:/g, '')}Z.json). ` : ''}${c.note}
`;
}

async function cycle(list: Watchlist): Promise<void> {
  const at = new Date().toISOString();
  const stamp = at.slice(0, 16).replace(/:/g, '');
  const statePath = resolve(outDir, 'state.json');
  const state = JSON.parse(await readFile(statePath, 'utf8').catch(() => '{}')) as Record<string, Known>;
  const rows: Record<string, unknown>[] = [];
  const queue: (Payment & { status: 'held' | 'scheduled'; reason: string; evidence_sha256: string | null })[] = [];

  for (const s of list.suppliers) {
    const before = state[s.id] ?? onboarding(s);
    const pending = list.payments.filter((p) => p.supplierId === s.id);
    let screened: ScreenAnswer;
    try {
      screened = await triad.screen({ supplier: s.supplier, contact: s.contact }, { payUpFront: true });
    } catch (error) {
      console.log(`error   ${s.id}: ${(error as Error).message}`);
      rows.push({ supplier: s.id, error: (error as Error).message });
      queue.push(...pending.map((p) => ({ ...p, status: 'scheduled' as const, reason: 'Not screened this cycle; the payment-time check still applies.', evidence_sha256: null })));
      continue;
    }
    const { known, changes } = advance(before, screened.screening, at);
    state[s.id] = known;
    const blocked = screened.decision === 'BLOCK';
    const held = blocked ? pending : [];
    const reason = blocked ? screened.findings.filter((f) => f.effect === 'block').map((f) => f.text).join('; ') : screened.decision === 'HOLD' ? 'Screening incomplete this cycle; last known state carried forward.' : 'Screening clear.';
    queue.push(...pending.map((p) => ({ ...p, status: blocked ? 'held' as const : 'scheduled' as const, reason, evidence_sha256: screened.evidence_sha256 })));

    let file: string | null = null;
    if (changes.length) {
      file = resolve(outDir, `${stamp}Z-${s.id}.json`);
      const without = withoutTheWatch(screened);
      const facts = {
        business: list.business, supplier: { legalName: s.supplier.legalName, country: s.supplier.country, relationship: s.relationship, onboardedOn: s.onboarded.on },
        lastKnown: before, thisScreening: { on: at.slice(0, 10), verdict: VERDICT[screened.decision], screening: screened.screening,
          findings: screened.evidence.decision.hits.map((h) => `${h.text} (this ${EFFECTS[h.effect] ?? h.effect})`), facts: screened.facts, unknowns: screened.unknowns },
        changes, paymentsHeld: held, totalHeldUsd: held.reduce((n, p) => n + p.amountUsd, 0), withoutTheWatch: without, sources: sources(screened),
      };
      const kept: Kept = { business: list.business, supplier: s, before, changes, held, screened, billing: screened.billing as Billing, withoutTheWatch: without, facts, investigation: null };
      await writeFile(file, JSON.stringify(kept, null, 2) + '\n');
      await investigate(file, kept);
    }
    rows.push({
      supplier: s.id, legalName: s.supplier.legalName, decision: screened.decision, screening: screened.screening, known, changes, held: held.map((p) => p.id),
      reason: screened.decision === 'CLEAR' ? null : screened.evidence.decision.hits.map((h) => why(screened, h)).join('; '),
      evidence_sha256: screened.evidence_sha256, telegraph: screened.evidence.cost, billing: screened.billing, investigation: file ? file.replace(/^.*\//, '').replace(/\.json$/, '.md') : null,
      evidence: screened.evidence, attestation: screened.attestation ?? null,
    });
    console.log(`${VERDICT[screened.decision].padEnd(7)} ${s.id}: ${changes.length ? `CHANGED (${changes.map((c) => c.what).join(', ')}), ${held.length} payment(s) held` : 'no change'}`);
  }

  const screenedRows = rows.filter((r) => !r.error) as { telegraph: { purchases: number; telegraphUusdc: string }; billing: Billing }[];
  const totals = {
    screened: screenedRows.length, changed: rows.filter((r) => (r.changes as Change[] | undefined)?.length).length,
    held: queue.filter((p) => p.status === 'held').length, heldUsd: queue.filter((p) => p.status === 'held').reduce((n, p) => n + p.amountUsd, 0),
    paidToTriadUusdc: screenedRows.reduce((n, r) => n + Number(r.billing.amountUusdc ?? 0), 0),
    telegraphAnswers: screenedRows.reduce((n, r) => n + r.telegraph.purchases, 0), telegraphUusdc: screenedRows.reduce((n, r) => n + Number(r.telegraph.telegraphUusdc), 0),
  };
  await writeFile(statePath, JSON.stringify(state, null, 2) + '\n');
  await writeFile(resolve(outDir, 'payments.json'), JSON.stringify({ at, business: list.business, payments: queue }, null, 2) + '\n');
  const record: CycleRecord = { at, business: list.business, note: list.note, triad: base, totals, suppliers: rows as unknown as Row[], payments: queue };
  await writeFile(resolve(outDir, `${stamp}Z.json`), JSON.stringify(record, null, 2) + '\n');
  await writeFile(resolve(outDir, `${stamp}Z.md`), summary(record));
  console.log(`cycle ${stamp}Z: ${totals.screened} screened, ${totals.changed} changed, ${totals.held} held; Telegraph ${usdc(totals.telegraphUusdc)}, paid to Triad ${usdc(totals.paidToTriadUusdc)}\n        ${resolve(outDir, `${stamp}Z.md`)}`);
}

await mkdir(outDir, { recursive: true });
if (args[0] === '--memo') {
  for (const file of args.slice(1)) await investigate(resolve(file), JSON.parse(await readFile(file, 'utf8')) as Kept);
} else if (args[0] === '--summary') {
  for (const file of args.slice(1)) await writeFile(resolve(file).replace(/\.json$/, '.md'), summary(JSON.parse(await readFile(file, 'utf8')) as CycleRecord));
} else {
  const every = args.includes('--every') ? Number(args[args.indexOf('--every') + 1]) : null;
  const path = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--every');
  const watchlist = JSON.parse(await readFile(path ?? resolve(import.meta.dirname, '../examples/watchlist.json'), 'utf8')) as Watchlist;
  for (;;) {
    await cycle(watchlist);
    if (!every) break;
    await sleep(every * 3_600_000);
  }
}
