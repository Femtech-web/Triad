// Independent verification of enterprise agents' work, shown on several tasks for one business. For each task a
// Hunyuan agent answers (or an answer already given is read from its record), then verifier.ts checks it: which
// requirements the answer meets, and every consequential claim against evidence Triad buys through Telegraph, each
// screening paid over x402. A company is screened once per run, whichever tasks name it.
//   OPENROUTER_API_KEY=... TRIAD_URL=... TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/verify.ts [tasks.json] [--only <id>,<id>]
//   ... src/verify.ts --resume <stamp> [--reread]   (finish a run, or judge it again; its answers and screenings are kept)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { networkMode } from '@triad/core';
import { createTriadClient } from './client.js';
import type { ScreenAnswer } from './client.js';
import { askHunyuan } from './hunyuan.js';
import type { HunyuanReply } from './hunyuan.js';
import { NETWORKS, usdc } from './plain.js';
import { companyOf, decisive, registryWord, RESULTS, sanctionsWord, screenInput, VERIFIED, verifyWork } from './verifier.js';
import type { Company, Verification } from './verifier.js';

interface Task {
  id: string; title: string; kind: string; task: string; requirements: string[]; companies: Company[]; records?: unknown;
  recorded?: { file: string; agent: string; tools: string[] };
}
interface Tasks { business: string; note: string; tasks: Task[] }
interface Agent { name: string; tools: string[]; output: string; reply: HunyuanReply<{ answer: string }> | null }
interface Billing { network?: string; transaction?: string; amountUusdc?: string }

const ANSWER = { name: 'agent_answer', schema: {
  type: 'object', additionalProperties: false, required: ['answer'],
  properties: { answer: { type: 'string', description: 'The finished answer in Markdown, at most 250 words.' } },
} };
const AGENT = (business: string) => `You are ${business}'s enterprise agent, built on Tencent Hunyuan. Complete the task for the people who will act
on your answer. Work from the records given, if any, and what you know. State facts plainly and give a clear answer.`;

const base = (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, '');
const args = process.argv.slice(2);
const triad = createTriadClient({
  baseUrl: base,
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
  network: networkMode(process.env.TRIAD_NETWORK),
});
const root = resolve(import.meta.dirname, '../../..');
const outDir = resolve(root, 'docs/results/verification');
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const quoted = (s: string) => s.trim().split('\n').map((l) => `> ${l}`).join('\n');

const screens = new Map<string, Promise<ScreenAnswer>>();
const screen = (c: Company) => {
  const key = `${c.legalName.toLowerCase()}|${c.country}`;
  if (!screens.has(key)) screens.set(key, triad.screen(screenInput(c), { payUpFront: true }));
  return screens.get(key)!;
};

// An answer another agent already gave, such as a supplier investigation from watch.ts, as the text its readers saw.
async function recorded(task: Task): Promise<Agent> {
  const kept = JSON.parse(await readFile(resolve(root, task.recorded!.file), 'utf8')) as { investigation: { value: Record<string, string | string[]> } };
  const v = kept.investigation.value;
  const section = (title: string, items: string | string[] | undefined) => (Array.isArray(items) ? items.length : items) ? `## ${title}\n${Array.isArray(items) ? items.map((i) => `- ${i}`).join('\n') : items}\n` : '';
  const output = [`${v.headline}\n`, section('What changed', v.whatChanged), section('Implications', v.implications), section('Recommendations', v.recommendations),
    section('Observations', v.observations), section('Still missing', v.stillMissing)].join('\n').trim();
  return { name: task.recorded!.agent, tools: task.recorded!.tools, output, reply: null };
}

async function answer(business: string, task: Task): Promise<Agent> {
  if (task.recorded) return recorded(task);
  const brief = { task: task.task, requirements: task.requirements, ...(task.records ? { records: task.records } : {}) };
  const reply = await askHunyuan<{ answer: string }>(AGENT(business), JSON.stringify(brief, null, 2), ANSWER, (a) => a.answer.trim().length < 150 ? 'the answer is too short' : null);
  return { name: `Hunyuan agent (${reply.model}, served by ${reply.provider}; no tools)`, tools: [], output: reply.value.answer.trim(), reply };
}

const tally = (v: Verification) => {
  const counted = v.claims.filter(decisive);
  const n = (r: string) => counted.filter((c) => c.result === r).length;
  return { met: v.requirements.filter((q) => q.met === 'yes').length, of: v.requirements.length, confirmed: n('confirmed'), contradicted: n('contradicted'),
    open: counted.length - n('confirmed') - n('contradicted'), counted: counted.length };
};

function render(business: string, task: Task, agent: Agent, v: Verification): string {
  const t = tally(v);
  const usage = (r: HunyuanReply<unknown>) => `${r.usage.promptTokens + r.usage.completionTokens} tokens over ${1 + r.rejected.length} call${r.rejected.length ? 's' : ''}, ${r.usage.costUsd ? `$${r.usage.costUsd.toFixed(4)}` : 'cost not reported'}`;
  const claims = [...v.claims].sort((a, b) => Number(decisive(b)) - Number(decisive(a)));
  return `# Verification: ${task.title}

**${VERIFIED[v.verdict]}.** ${v.verdict === 'fulfilled' ? 'Every requirement is met, and every consequential claim is confirmed by evidence Triad bought.' : v.reasons[0]}

${task.kind} for ${business} · agent: ${agent.name} · requirements met: ${t.met} of ${t.of} · consequential claims: ${t.confirmed} confirmed, ${t.contradicted} contradicted, ${t.open} not verified

## The task
${quoted(task.task)}

${task.requirements.map((r, i) => `${i + 1}. ${r}`).join('\n')}

## The agent's answer
${quoted(agent.output)}

## Requirements
| Requirement | Met | Where in the answer |
| --- | --- | --- |
${v.requirements.map((q) => `| ${cell(q.requirement)} | ${q.met} | ${q.quote ? `"${cell(q.quote)}"` : ''} |`).join('\n')}

## Claims
| Claim | About | Result | Basis |
| --- | --- | --- | --- |
${claims.map((c) => `| "${cell(c.quote)}"${decisive(c) ? '' : ' (not decisive)'} | ${c.topic === 'figure' ? 'records' : c.topic === 'process' ? 'the agent\'s own work' : c.topic === 'other' ? 'other' : `${c.topic}: ${cell(c.company)}`} | **${RESULTS[c.result]}** | ${cell(c.basis)} |`).join('\n')}

## Corrections
${v.corrections.length ? v.corrections.map((c) => `- ${c}`).join('\n') : '- None.'}

## Intelligence Triad bought
| Company | Sanctions | Company registry | The answer addressed | Evidence |
| --- | --- | --- | --- | --- |
${v.obtained.map((o) => `| ${o.company} | ${cell(sanctionsWord(o.screening))} | ${registryWord(o.screening)} | ${o.addressed.filter((a) => a === 'sanctions' || a === 'registry').join(', ') || 'neither'} | ${o.screened.evidence_sha256.slice(0, 18)}… |`).join('\n')}

${v.obtained.map((o) => `- **${o.company}.** Sanctions: ${o.sanctions} Registry: ${o.registry}`).join('\n')}

## Record
- Agent: ${agent.name}${agent.reply ? `, ${usage(agent.reply)}` : ''}.
- Reading of the answer: ${v.reading.model}, served by ${v.reading.provider}, ${usage(v.reading)}. It quotes the answer word for word and never sees the evidence; fixed rules compare.
${v.obtained.map((o) => {
    const b = o.screened.billing as Billing;
    return `- ${o.company}: evidence file ${o.screened.evidence_sha256}${o.screened.attestation ? `, signed by ${o.screened.attestation.signer}` : ''}; Telegraph answers ${o.screened.evidence.cost.purchases}, ${usdc(Number(o.screened.evidence.cost.telegraphUusdc))}; paid ${usdc(Number(b.amountUusdc ?? 0))} over x402 on ${NETWORKS[b.network ?? ''] ?? b.network ?? 'the free allowance'}${b.transaction ? `, transaction ${b.transaction}` : ''}.`;
  }).join('\n')}
- Testnet demonstration: Telegraph testnet, Monad testnet. ${business}, its records and payments are synthetic; the companies are real.
`;
}

const flag = (name: string) => args.includes(name) ? args[args.indexOf(name) + 1]! : null;
const only = flag('--only')?.split(',') ?? null;
const resume = flag('--resume');
const reread = args.includes('--reread');
const path = args.find((a, i) => !a.startsWith('--') && !['--only', '--resume'].includes(args[i - 1]!));
const file = JSON.parse(await readFile(path ?? resolve(import.meta.dirname, '../examples/verify-tasks.json'), 'utf8')) as Tasks;
await mkdir(outDir, { recursive: true });
interface Kept { at: string; task: Task; agent: Agent; verification: Verification }
// A run that stopped part way resumes under its own stamp: finished tasks are kept, and their screenings are not bought again.
const done = new Map<string, Kept>();
if (resume) {
  for (const task of file.tasks) {
    const kept = await readFile(resolve(outDir, `${resume}Z-${task.id}.json`), 'utf8').then((t) => JSON.parse(t) as Kept, () => null);
    if (!kept) continue;
    done.set(task.id, kept);
    for (const o of kept.verification.obtained) {
      const c = task.companies.find((c) => c.legalName === o.company)!;
      screens.set(`${c.legalName.toLowerCase()}|${c.country}`, Promise.resolve(o.screened));
    }
  }
}
const at = [...done.values()][0]?.at ?? new Date().toISOString();
const stamp = resume ?? at.slice(0, 16).replace(/:/g, '');
const rows: string[] = [];
for (const task of file.tasks.filter((t) => !only || only.includes(t.id) || done.has(t.id))) {
  const name = `${stamp}Z-${task.id}`;
  const kept = done.get(task.id);
  const agent = kept?.agent ?? await answer(file.business, task);
  const records = task.recorded ? (JSON.parse(await readFile(resolve(root, task.recorded.file), 'utf8')) as { facts: unknown }).facts : task.records;
  const verification = await verifyWork({ task: task.task, requirements: task.requirements, companies: task.companies, records, tools: agent.tools, output: agent.output }, screen, reread ? undefined : kept?.verification.reading);
  await writeFile(resolve(outDir, `${name}.json`), JSON.stringify({ at, business: file.business, triad: kept ? (kept as Kept & { triad: string }).triad : base, task, agent, verification }, null, 2) + '\n');
  await writeFile(resolve(outDir, `${name}.md`), render(file.business, task, agent, verification));
  console.log(`${VERIFIED[verification.verdict].padEnd(10)} ${task.id}${kept ? ' (kept)' : ''}: ${verification.reasons[0] ?? 'all confirmed'}`);
  if (!kept) for (const c of verification.claims.filter((c) => companyOf(c.company, task.companies) || c.topic === 'figure')) console.log(`           ${RESULTS[c.result].padEnd(12)} ${c.quote.slice(0, 100)}`);
  const t = tally(verification);
  rows.push(`| [${task.title}](${name}.md) | ${task.kind} | **${VERIFIED[verification.verdict]}** | ${t.met} of ${t.of} | ${t.confirmed} confirmed, ${t.contradicted} contradicted, ${t.open} not verified |`);
}

const bought = [...new Map((await Promise.all([...screens.values()])).map((s) => [s.evidence_sha256, s])).values()];
const telegraph = bought.reduce((n, s) => n + Number(s.evidence.cost.telegraphUusdc), 0);
const paid = bought.reduce((n, s) => n + Number((s.billing as Billing).amountUusdc ?? 0), 0);
await writeFile(resolve(outDir, `${stamp}Z.md`), `# Agent verification, ${at.slice(0, 10)} ${at.slice(11, 16)} UTC: ${file.business}

| Task | Kind | Verdict | Requirements met | Consequential claims |
| --- | --- | --- | --- | --- |
${rows.join('\n')}

${bought.length} companies screened once each for all tasks · Telegraph intelligence: ${bought.reduce((n, s) => n + s.evidence.cost.purchases, 0)} answers, ${usdc(telegraph)} · paid to Triad: ${usdc(paid)}

${file.note}
`);
console.log(`run ${stamp}Z: ${rows.length} tasks, ${bought.length} screenings; Telegraph ${usdc(telegraph)}, paid to Triad ${usdc(paid)}\n        ${resolve(outDir, `${stamp}Z.md`)}`);
