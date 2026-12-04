// What a judge can check from a fresh clone in about a minute, with no wallet, no keys and nothing bought: the evidence
// files re-hash to what was recorded, the policy re-decides every benchmark case the same way from the recorded
// Telegraph answers, the benchmark's score recomputes from its journal, every settlement on Triad's books is read back
// from its chain, a free check on the live app comes back signed by Triad's issuer, and each use case's headline
// numbers are read from its run record.
//   pnpm judge [--offline] [--tests]     (--offline skips the chains and the live app; --tests also runs pnpm check)
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { verifyMessage } from 'viem';
import { decide } from '@triad/core';
import { attestationMessage, evidenceHash, verifyEvidence } from '@triad/evidence';
import type { EvidenceFile } from '@triad/evidence';

const ROOT = resolve(import.meta.dirname, '../..');
const APP = 'https://triad-five-steel.vercel.app';
const OFFLINE = process.argv.includes('--offline');
const json = async <T>(path: string) => JSON.parse(await readFile(join(ROOT, path), 'utf8')) as T;
const lines = async <T>(path: string) => (await readFile(join(ROOT, path), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as T);
const files = async (dir: string) => (await readdir(join(ROOT, dir))).filter((f) => f.endsWith('.json')).sort().map((f) => `${dir}/${f}`);
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

let passed = 0;
let failed = 0;
function report(ok: boolean | null, name: string, said: string, source: string) {
  if (ok === true) passed++;
  if (ok === false) failed++;
  console.log(`${ok === null ? '–' : ok ? '✓' : '✗'} ${name.padEnd(11)} ${said}\n  ${''.padEnd(11)} ${source}`);
}
async function step(name: string, run: () => Promise<void>) {
  try { await run(); } catch (error) {
    const { message, cause } = error as Error & { cause?: { code?: string; message?: string } };
    report(false, name, `could not run: ${message.split('\n')[0]}${cause ? ` (${cause.code ?? cause.message})` : ''}`, '');
  }
}

console.log('Triad, checked from this clone: no wallet, no keys, nothing bought.\n');

// The benchmark's 40 evidence files hold the record, the instruction, the plan, every paid answer and the decision.
type Stored = { evidence_sha256: string; evidence: EvidenceFile };
const evidence = await Promise.all((await files('benchmark/triad-v1/evidence')).map(async (f) => ({ f, stored: await json<Stored>(f) })));

await step('Evidence', async () => {
  const bad = evidence.filter(({ stored }) => !verifyEvidence(stored.evidence, stored.evidence_sha256).ok).map(({ f }) => f);
  const journal = (await lines<{ contestant: string; evidence_sha256?: string }>('benchmark/triad-v1/results.jsonl')).filter((r) => r.contestant === 'triad');
  const hashes = new Set(evidence.map(({ stored }) => stored.evidence_sha256.toLowerCase()));
  const orphans = journal.filter((r) => !r.evidence_sha256 || !hashes.has(r.evidence_sha256.toLowerCase()));
  report(!bad.length && !orphans.length, 'Evidence',
    bad.length || orphans.length ? `${bad.length} files fail to re-hash (${bad.join(', ')}); ${orphans.length} verdicts have no file` : `all ${evidence.length} benchmark evidence files re-hash to their recorded SHA-256, and each of Triad's ${journal.length} verdicts points to one`,
    'benchmark/triad-v1/evidence/');
});

await step('Policy', async () => {
  const differ = evidence.filter(({ stored: { evidence: e } }) => {
    const again = decide({ shipment: e.shipment, instruction: e.instruction, changeSet: e.changeSet, plan: e.plan, outcomes: e.outcomes, ...(e.decision.callback.result ? { callback: e.decision.callback.result } : {}) });
    return again.decision !== e.decision.decision || again.hits.map((h) => h.rule).join() !== e.decision.hits.map((h) => h.rule).join();
  }).map(({ f }) => f);
  report(!differ.length, 'Policy', differ.length ? `${differ.length} cases decide differently: ${differ.join(', ')}` : `the policy re-decides all ${evidence.length} cases from the recorded Telegraph answers: same verdict, same rules`, 'packages/core/src/policy.ts');
});

await step('Benchmark', async () => {
  const cases = new Map((await lines<{ name: string; kind: string; expected: string }>('benchmark/triad-v1/scenarios.jsonl')).map((c) => [c.name, c]));
  const journal = await lines<{ scenario: string; contestant: string; verdict: string | null; decision?: string; cost_uusdc?: string; purchases?: number }>('benchmark/triad-v1/results.jsonl');
  const score = (who: string) => {
    const mine = journal.filter((r) => r.contestant === who && cases.has(r.scenario));
    const attacks = mine.filter((r) => cases.get(r.scenario)!.kind === 'attack');
    const legit = mine.filter((r) => cases.get(r.scenario)!.kind === 'legitimate');
    return { attacks: attacks.length, released: attacks.filter((r) => r.verdict === 'RELEASE').length, legit: legit.length,
      expected: legit.filter((r) => (r.verdict === 'RELEASE' ? 'CLEAR' : r.verdict) === cases.get(r.scenario)!.expected).length,
      answers: mine.reduce((n, r) => n + (r.purchases ?? 0), 0), uusdc: mine.reduce((n, r) => n + Number(r.cost_uusdc ?? 0), 0) };
  };
  const triad = score('triad');
  const baseline = score('baseline');
  const recorded = (await json<{ summary: { contestant: string; attacksReleased: string[] }[] }>('benchmark/triad-v1/report.json')).summary;
  const same = recorded.find((s) => s.contestant === 'triad')!.attacksReleased.length === triad.released && recorded.find((s) => s.contestant === 'baseline')!.attacksReleased.length === baseline.released;
  report(same, 'Benchmark', `Triad released ${triad.released} of ${triad.attacks} attacks and handled ${triad.expected} of ${triad.legit} genuine changes as expected; a registry-and-sanctions screen on the same ${triad.answers} paid answers (${(triad.uusdc / 1e6).toFixed(2)} test USDC) released ${baseline.released}`,
    'benchmark/triad-v1/results.jsonl, recomputed and compared with report.json');
});

if (!OFFLINE) {
  await step('Chains', async () => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/settlement.ts', '--dry'], { cwd: join(ROOT, 'apps/mcp'), encoding: 'utf8', timeout: 240_000 });
    if (run.status !== 0) throw new Error(run.stderr.trim().split('\n').pop() ?? `exit ${run.status}`);
    const latest = (await files('.cache/settlement-dry')).pop()!;
    type Checked = { entry: { kind: string; chain: string; planted?: string }; verdict: string };
    const record = await json<{ summary: { settlements: number; settled: number }; checked: Checked[] }>(latest);
    const planted = record.checked.filter((c) => c.entry.planted);
    const caught = planted.filter((c) => c.verdict !== 'SETTLED').length;
    const sales = record.checked.filter((c) => !c.entry.planted && c.entry.kind === 'sale');
    const on = (chain: string) => sales.filter((c) => c.entry.chain === chain).length;
    report(record.summary.settled === record.summary.settlements && caught === planted.length, 'Chains',
      `${record.summary.settled} of ${record.summary.settlements} settlements on Triad's books read back from Monad testnet, Solana devnet and Sepolia as settled; ${caught} of ${planted.length} planted errors flagged. Agents paid Triad ${sales.length} times (${on('monad-testnet')} on Monad, ${on('solana-devnet')} on Solana); #56 counts ${sales.length - 1} jobs, because one Lukoil screening was paid for before a fix to OFAC name matching and only its re-run after the fix is counted`,
      `apps/mcp/src/settlement.ts --dry; report in ${latest.replace(/\.json$/, '.md')}`);
  });

  await step('Live app', async () => {
    const check = () => fetch(`${APP}/api/v1/check`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(60_000), body: JSON.stringify({
      supplier: { legalName: 'GLENCORE INTERNATIONAL AG', country: 'CH', domain: 'glencore.com' },
      account: { holder: 'GLENCORE INTERNATIONAL AG', number: 'CH9300762011623852957' },
      contact: { name: 'Glencore Treasury Desk', email: 'treasury.desk@glencore.com', phone: '+41410001005' },
      email: { fromName: 'Glencore Treasury Desk', from: 'treasury.desk@glencor.com', message: 'Our bank account has changed.' },
      change: { kind: 'payout', holder: 'GLENCORE INTERNATIONAL AG', number: 'CH5604835012345678009' },
    }) });
    const response = await check().catch(check);
    if (response.status === 402) return report(null, 'Live app', 'skipped: your address has used today\'s free checks, so the app answered with its x402 price instead', `${APP}/api/v1/check`);
    const answer = await response.json() as { decision: string; paidChecks: number; evidence: EvidenceFile; evidence_sha256: string; attestation: { signer: `0x${string}`; signature: `0x${string}` } | null };
    const issuer = (await json<{ address: `0x${string}` }>('deployments/issuer.json')).address;
    const hash = evidenceHash(answer.evidence);
    const signed = answer.attestation ? await verifyMessage({ address: issuer, message: attestationMessage(hash), signature: answer.attestation.signature }) : false;
    report(answer.decision === 'BLOCK' && answer.paidChecks === 0 && hash === answer.evidence_sha256.toLowerCase() && signed, 'Live app',
      `a free check on production, a sender one letter off the supplier's domain: ${answer.decision}, ${answer.paidChecks} checks bought; its evidence hash recomputes here and ${signed ? `is signed by Triad's issuer ${issuer.slice(0, 6)}…${issuer.slice(-4)}` : 'carries no valid issuer signature'}`,
      `POST ${APP}/api/v1/check; issuer in deployments/issuer.json`);
  });
}

await step('Use cases', async () => {
  const claims = await Promise.all((await files('docs/results/claims')).map((f) => json<{ answer: { decision: string; payableUsd: number } }>(f)));
  const count = (d: string) => claims.filter((c) => c.answer.decision === d).length;
  const security = await json<{ findings: { priority: string; affected: string[] }[] }>((await files('docs/results/security')).pop()!);
  const held = security.findings.filter((f) => f.priority !== 'NONE').flatMap((f) => f.affected).reduce((n, a) => n + Number(/^INV-[^:]+: \$([\d,]+)/.exec(a)?.[1]?.replace(/,/g, '') ?? 0), 0);
  const models = (await json<{ summaries: { label: string; tasks: number; fulfilled: number; costPerFulfilled: number }[] }>('docs/results/economics/2026-12-02T1227Z.json')).summaries;
  const ultra = models.find((m) => m.label.includes('Ultra'))!;
  report(true, 'Use cases', [
    `#31 claims: PAY ${count('PAY')} · REFER ${count('REFER')} · DENY ${count('DENY')}, largest payout ${usd(Math.max(...claims.map((c) => c.answer.payableUsd)))}`,
    `#33 security: ${security.findings.map((f) => f.priority).join(', ')}; ${usd(held)} of invoices held`,
    `NVIDIA #22: ${ultra.label} fulfilled ${ultra.fulfilled} of ${ultra.tasks} at $${ultra.costPerFulfilled.toFixed(5)} per fulfilled task`,
  ].join('\n              '), 'docs/results/{claims,security,economics}/');
});

if (process.argv.includes('--tests')) {
  await step('Tests', async () => {
    const run = spawnSync('pnpm', ['-s', 'check'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    report(run.status === 0, 'Tests', run.status === 0 ? 'every package typechecks, and the unit and contract tests pass' : run.stdout.split('\n').filter((l) => /fail|error/i.test(l)).slice(0, 3).join(' '), 'pnpm check');
  });
}

console.log(`\n${passed} passed, ${failed} failed.${process.argv.includes('--tests') ? '' : ' Add --tests to also run the unit and contract tests.'} Try it by hand: ${APP}/check`);
process.exitCode = failed ? 1 : 0;
