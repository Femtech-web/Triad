// An accounts-payable agent's check before a payment run: every pending instruction goes through Triad first, paid at
// $0.05 a check over x402 (on Monad testnet with an EVM payer key), and the run records what the agent paid, what Triad
// spent on Telegraph intelligence for each check, and the margin. Scheduled before each payment run, it is the recurring
// job; one invocation is one run.
//   TRIAD_URL=https://triad-five-steel.vercel.app TRIAD_PAYER_KEYFILE=<key file> node --import tsx src/payment-run.ts [queue.json]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { networkMode, sellNetwork } from '@triad/core';
import { createTriadClient } from './client.js';

interface Pending { id: string; amountUsd: number; input: unknown }
interface Billing { settled?: boolean; network?: string; amountUusdc?: string; payer?: string | null; transaction?: string | null; error?: string }

const base = (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, '');
const queueFile = process.argv[2] ?? resolve(import.meta.dirname, '../examples/payment-run.json');
const queue = JSON.parse(await readFile(queueFile, 'utf8')) as Pending[];
const triad = createTriadClient({
  baseUrl: base,
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
  network: networkMode(process.env.TRIAD_NETWORK),
});
const explorer = (network: string, tx: string) => (sellNetwork(network)?.explorer ?? '{tx}').replace('{tx}', tx);
const usdc = (uusdc: number) => (uusdc / 1e6).toFixed(2);

const results = [];
for (const item of queue) {
  const answer = await triad.check(item.input, { payUpFront: true });
  const billing = answer.billing as Billing;
  if (!billing.settled || !billing.transaction || !billing.network) throw new Error(`${item.id}: the check was not settled: ${JSON.stringify(billing)}`);
  const row = {
    id: item.id, amountUsd: item.amountUsd, decision: answer.decision, headline: answer.headline,
    paidUusdc: Number(billing.amountUusdc), network: billing.network, payer: billing.payer ?? null,
    transaction: billing.transaction, explorer: explorer(billing.network, billing.transaction),
    telegraphUusdc: Number(answer.evidence.cost.telegraphUusdc), telegraphAnswers: answer.evidence.cost.purchases,
    evidence_sha256: answer.evidence_sha256,
  };
  results.push(row);
  console.log(`${row.decision.padEnd(5)} ${item.id}: paid ${usdc(row.paidUusdc)}, Triad bought ${row.telegraphAnswers} Telegraph answers for ${usdc(row.telegraphUusdc)} | ${row.explorer}`);
}

const paid = results.reduce((sum, r) => sum + r.paidUusdc, 0);
const intelligence = results.reduce((sum, r) => sum + r.telegraphUusdc, 0);
const at = new Date().toISOString();
const run = {
  run: 'pre-payment check of a payment run, paid per check over x402', endpoint: `${base}/api/v1/check`, at, checks: results.length,
  revenueUusdc: paid, telegraphUusdc: intelligence, marginUusdc: paid - intelligence,
  stopped: results.filter((r) => r.decision === 'BLOCK').map((r) => r.id), held: results.filter((r) => r.decision === 'HOLD').map((r) => r.id),
  released: results.filter((r) => r.decision === 'CLEAR').map((r) => r.id),
  valueNotReleasedUsd: results.filter((r) => r.decision !== 'CLEAR').reduce((sum, r) => sum + r.amountUsd, 0), results,
};
const stamp = at.slice(0, 16).replace(/:/g, '');
const root = resolve(import.meta.dirname, '../../../docs/results');
await mkdir(resolve(root, 'payment-runs'), { recursive: true });
await writeFile(resolve(root, 'payment-runs', `${stamp}Z.json`), JSON.stringify(run, null, 2) + '\n');
await mkdir(resolve(root, 'x402-sales'), { recursive: true });
for (const r of results) {
  const sale = { sale: 'one Triad payment check, sold over x402', endpoint: run.endpoint, network: r.network, amountUusdc: String(r.paidUusdc), payer: r.payer, transaction: r.transaction, explorer: r.explorer, decision: r.decision, evidence_sha256: r.evidence_sha256, at };
  await writeFile(resolve(root, 'x402-sales', `${stamp}Z-${r.id}.json`), JSON.stringify(sale, null, 2) + '\n');
}
console.log(`\n${results.length} checks: paid ${usdc(paid)}, Telegraph intelligence ${usdc(intelligence)}, margin ${usdc(paid - intelligence)}. Stopped ${run.stopped.length}, held ${run.held.length}, released ${run.released.length}.`);
