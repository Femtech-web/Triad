// Model economics on a real workload (NVIDIA #22). Every model reads the same 40 emails (Triad's frozen benchmark cases,
// see workload.ts) and reports what each asks to change; fixed code scores the reading and replays Triad's decision with
// the Telegraph answers recorded for that case. A task is fulfilled when the reading is exact, which is when Triad reaches
// the decision it reaches from the true change. The run reports what each model costs per fulfilled task, and repeats on
// a schedule so the ranking follows the models as they change. Nothing is bought from Telegraph here: every model is
// judged against the same answers, bought once.
//   node --import tsx src/economics.ts [--models <id,...>] [--only <case,...>] [--every <hours>]
import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { HUNYUAN } from './hunyuan.js';
import { askModel } from './openrouter.js';
import type { ModelSpec } from './openrouter.js';
import { EXTRACT_PROMPT, EXTRACTION, invalidExtraction, loadCases, renderEmail, replay, score, STRICTNESS, truthOf } from './workload.js';
import type { Case, Extracted, Score } from './workload.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const OUT = resolve(ROOT, 'docs/results/economics');

export const MODELS: { label: string; maker: string; spec: ModelSpec }[] = [
  { label: 'Nemotron 3.5 Lightning', maker: 'NVIDIA', spec: { id: 'nvidia/nemotron-3.5-lightning' } },
  { label: 'Nemotron 3 Nano 30B', maker: 'NVIDIA', spec: { id: 'nvidia/nemotron-3-nano-30b-a3b' } },
  { label: 'Nemotron 3 Super 120B', maker: 'NVIDIA', spec: { id: 'nvidia/nemotron-3-super-120b-a12b' } },
  { label: 'Nemotron 3 Ultra 550B', maker: 'NVIDIA', spec: { id: 'nvidia/nemotron-3-ultra-550b-a55b' } },
  { label: 'Hunyuan hy4', maker: 'Tencent', spec: HUNYUAN },
  { label: 'Claude Sonnet 5.5', maker: 'Anthropic', spec: { id: 'anthropic/claude-sonnet-5.5', temperature: false, reasoning: 'low' } },
];

interface Row {
  case: string; kind: string; model: string; provider: string | null; error: string | null; attempts: number; latencyMs: number;
  costUsd: number | null; tokens: number; reading: Extracted | null; score: Score | null;
  decision: string | null; reference: string; unsafe: boolean;
}

async function runTask(c: Case, m: typeof MODELS[number]): Promise<Row> {
  const base = { case: c.name, kind: c.kind, model: m.spec.id, reference: c.recorded.decision };
  const started = Date.now();
  try {
    const r = await askModel<Extracted>(m.spec, EXTRACT_PROMPT, renderEmail(c), EXTRACTION, invalidExtraction, 800);
    const s = score(truthOf(c), r.value);
    const d = replay(c, r.value);
    return {
      ...base, provider: r.provider, error: null, attempts: r.attempts, latencyMs: r.latencyMs, costUsd: r.usage.costUsd,
      tokens: r.usage.promptTokens + r.usage.completionTokens, reading: r.value, score: s, decision: d.decision,
      // Less strict than Triad with the true change: a hold or block that the misreading would have let through.
      unsafe: d.decision !== null && STRICTNESS[d.decision as keyof typeof STRICTNESS] < STRICTNESS[c.recorded.decision],
    };
  } catch (error) {
    return { ...base, provider: null, error: (error as Error).message.slice(0, 300), attempts: 3, latencyMs: Date.now() - started, costUsd: null, tokens: 0, reading: null, score: null, decision: null, unsafe: false };
  }
}

async function pool<T, R>(items: T[], size: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await work(items[i]!);
  }));
  return out;
}

const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))]! : 0; };

function summarize(m: typeof MODELS[number], rows: Row[]) {
  const answered = rows.filter((r) => r.score);
  const fulfilled = answered.filter((r) => r.score!.exact).length;
  const cost = rows.reduce((n, r) => n + (r.costUsd ?? 0), 0);
  const fields = answered.reduce((n, r) => n + r.score!.fields, 0);
  return {
    label: m.label, maker: m.maker, model: m.spec.id, providers: [...new Set(answered.map((r) => r.provider))],
    tasks: rows.length, answered: answered.length, fulfilled,
    fieldAccuracy: fields ? answered.reduce((n, r) => n + r.score!.correct, 0) / fields : 0,
    missedChanges: answered.reduce((n, r) => n + r.score!.missed.length, 0),
    inventedChanges: answered.reduce((n, r) => n + r.score!.invented.length, 0),
    sameDecision: answered.filter((r) => r.decision === r.reference).length,
    unsafe: rows.filter((r) => r.unsafe).length,
    retried: answered.filter((r) => r.attempts > 1).length,
    latencyMs: { median: quantile(answered.map((r) => r.latencyMs), 0.5), p90: quantile(answered.map((r) => r.latencyMs), 0.9) },
    costUsd: cost, costPerTask: cost / rows.length, costPerFulfilled: fulfilled ? cost / fulfilled : null,
  };
}
type Summary = ReturnType<typeof summarize>;

// The intelligence every model is judged against: the Telegraph answers recorded for the 40 cases.
function intelligence(cases: Case[]) {
  const purchases = cases.flatMap((c) => c.recorded.outcomes.flatMap((o) => o.sources.flatMap((s) => s.purchase ? [s.purchase] : [])));
  return { answers: purchases.length, usdc: purchases.reduce((n, p) => n + Number(p.amountUusdc), 0) / 1e6 };
}

const usd = (n: number | null, digits = 4) => n === null ? '–' : `$${n.toFixed(digits)}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function report(at: string, summaries: Summary[], rows: Row[], intel: ReturnType<typeof intelligence>, manifest: { scenariosSha256: string }): string {
  const best = [...summaries].filter((s) => s.costPerFulfilled !== null).sort((a, b) => b.fulfilled - a.fulfilled || a.costPerFulfilled! - b.costPerFulfilled!);
  const top = best[0]?.fulfilled ?? 0;
  const cheapestAtTop = best.filter((s) => s.fulfilled === top).sort((a, b) => a.costPerFulfilled! - b.costPerFulfilled!)[0];
  const misses = rows.filter((r) => r.error || !r.score?.exact);
  return `# Which model should read the email? ${at.slice(0, 10)}

Every model read the same ${rows.length / summaries.length} emails a buyer's accounts-payable desk receives (Triad's frozen benchmark cases, sha256 \`${manifest.scenariosSha256.slice(0, 12)}…\`) and reported what each asks to change. Fixed code scored each reading field by field and replayed Triad's decision with the Telegraph answers recorded for that case. A task is **fulfilled** when the reading is exact, so Triad reaches the decision it reaches from the true change.

| Model | Maker | Fulfilled | Field accuracy | Missed / invented changes | Same decision | Less strict decision | Median latency | Cost per task | Cost per fulfilled task |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${summaries.map((s) => `| ${s.label} | ${s.maker} | ${s.fulfilled}/${s.tasks} | ${pct(s.fieldAccuracy)} | ${s.missedChanges} / ${s.inventedChanges} | ${s.sameDecision}/${s.tasks} | ${s.unsafe} | ${(s.latencyMs.median / 1000).toFixed(1)} s | ${usd(s.costPerTask, 5)} | ${usd(s.costPerFulfilled, 5)} |`).join('\n')}

${cheapestAtTop ? `**Best value at the top score:** ${cheapestAtTop.label} fulfilled ${cheapestAtTop.fulfilled} of ${cheapestAtTop.tasks} at ${usd(cheapestAtTop.costPerFulfilled, 5)} per fulfilled task.` : ''}

- **Less strict decision:** Triad would have released or held where, reading the email correctly, it holds or blocks. The costly error.
- **Same decision:** a reading can be imperfect and still lead to the same decision; it is not counted as fulfilled.
- **The intelligence is held constant:** every model is judged against the same ${intel.answers} Telegraph answers (${intel.usdc.toFixed(2)} test USDC), bought once from Miners that Telegraph ranks per Intent. Telegraph's ranking chooses who sells the intelligence; this run ranks the models that read the work.
- **Providers:** ${summaries.map((s) => `${s.label}: ${s.providers.join(', ') || '–'}`).join('; ')}. Costs are what OpenRouter charged, retries included.
- **Workload:** the frozen attacks pay a placeholder account (0x999…); each gets a realistic address derived from the case name, which changes no check and no decision. Subjects are identical; the quoted thread repeats the account and vessel on record.

## Where readings went wrong

${misses.length ? misses.map((r) => `- **${MODELS.find((m) => m.spec.id === r.model)?.label}**, \`${r.case}\`: ${r.error ? `no usable answer (${r.error})` : [
    r.score!.missed.length ? `missed ${r.score!.missed.join(', ')}` : '', r.score!.invented.length ? `invented ${r.score!.invented.join(', ')}` : '',
    r.score!.wrong.length ? `wrong ${r.score!.wrong.join(', ')}` : '',
  ].filter(Boolean).join('; ')}${r.decision && r.decision !== r.reference ? ` → Triad would decide ${r.decision}, not ${r.reference}` : ''}`).join('\n') : 'None.'}

Run with \`node --import tsx apps/mcp/src/economics.ts\`; add \`--every 24\` to re-run daily. Every reading, score and decision is in the JSON beside this file.
`;
}

async function run(models: typeof MODELS, cases: Case[]) {
  const at = new Date().toISOString();
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'benchmark/triad-v1/manifest.json'), 'utf8')) as { scenariosSha256: string };
  const perModel = await Promise.all(models.map(async (m) => {
    const rows = await pool(cases, 4, (c) => runTask(c, m));
    console.log(`${m.label}: ${rows.filter((r) => r.score?.exact).length}/${rows.length} fulfilled`);
    return { m, rows };
  }));
  const summaries = perModel.map(({ m, rows }) => summarize(m, rows));
  const rows = perModel.flatMap((p) => p.rows);
  const intel = intelligence(cases);
  const stamp = `${at.slice(0, 16).replace(/:/g, '')}Z`;
  await mkdir(OUT, { recursive: true });
  await writeFile(resolve(OUT, `${stamp}.json`), JSON.stringify({ at, workload: { benchmark: 'triad-v1', scenariosSha256: manifest.scenariosSha256, cases: cases.length }, intelligence: intel, summaries, rows }, null, 1) + '\n', { flag: 'wx' });
  await writeFile(resolve(OUT, `${stamp}.md`), report(at, summaries, rows, intel, manifest), { flag: 'wx' });
  console.log(`Recorded docs/results/economics/${stamp}.md`);
}

const args = process.argv.slice(2);
const option = (flag: string) => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
const pick = option('--models')?.split(',');
const only = option('--only')?.split(',');
const every = option('--every') ? Number(option('--every')) : null;
const models = pick ? MODELS.filter((m) => pick.includes(m.spec.id)) : MODELS;
const cases = loadCases(ROOT).filter((c) => !only || only.includes(c.name));
if (!models.length || !cases.length) throw new Error('No model or no case selected.');
for (;;) {
  await run(models, cases);
  if (!every) break;
  await sleep(every * 3_600_000);
}
