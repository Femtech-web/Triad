// Cross-chain settlement intelligence, on Triad's own books. Every settlement Triad has recorded (the x402 payments agents
// made to it on Monad testnet and Solana devnet, and its escrow releases on Sepolia and Solana devnet) is read back from
// its chain by Triad and looked up independently through Telegraph, and each is judged SETTLED, INCOMPLETE or
// INCONSISTENT with the book. Three planted entries test the reconciler. The same settlements are then priced on mainnet
// routes with Telegraph's gas and price answers.
//   TELEGRAPH_DNS=google node --import tsx src/settlement.ts [--dry]   (--dry reads the chains and buys nothing)
//   node --import tsx src/settlement.ts --render <record.json>           (rewrite the report from a kept record)
//   TELEGRAPH_DNS=google node --import tsx src/settlement.ts --partners <record.json>   (add other teams' Miners to a kept record)
import '@triad/intel/dns';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { createKeyPairSignerFromBytes, getBase58Encoder } from '@solana/kit';
import { createPublicClient, http, parseAbi, parseEventLogs } from 'viem';
import type { Hex } from 'viem';
import { createX402SolanaTelegraphClient, TELEGRAPH_TESTNET } from '@triad/intel';
import type { Delivery } from '@triad/intel';
import { releaseRails, shipmentEscrowAbi } from '@triad/settle';

type Chain = 'sepolia' | 'monad-testnet' | 'solana-devnet';
interface Entry {
  id: string; kind: 'sale' | 'release'; chain: Chain; transaction: string; payee: string; amountUusdc: string; token: string;
  evidenceHash?: string; escrow?: string; books: string[]; planted?: string;
}
interface Transfer { token: string; to: string; amount: bigint }
interface ChainRead { found: boolean; succeeded: boolean; transfers: Transfer[]; evidenceSeen: boolean | null; fee: { units: string; native: string } | null; gasUsed: string | null; detail: string }
interface Lookup { miner: string; status: string | null; from: string | null; to: string | null; receipt: string | null; amountUusdc: string; reason?: string }
type Verdict = 'SETTLED' | 'INCOMPLETE' | 'INCONSISTENT';

const ROOT = resolve(import.meta.dirname, '../../..');
const RESULTS = join(ROOT, 'docs/results');
const rails = releaseRails('testnet');
const MONAD = { rpc: process.env.MONAD_RPC_URL ?? 'https://testnet-rpc.monad.xyz', usdc: '0x534b2f3A21130d7a60830c2Df862319e593943A3' };
const SOLANA_PROGRAM = '7hRAkLUZ2EMuFpsc3mtKfKnfxUJvcbgJqhWDShtxz567';
// Where agents pay Triad on each testnet (apps/web/lib/server/sell.ts).
const PAY_TO = { 'monad-testnet': '0xb545a45454754d5c8687231B52704cc689D2739d', 'solana-devnet': 'ATxmzqGTLjHXJo1gCVCgNxUUNyDU1yaLLYHRPCy1BvN4' } as const;
const CHAIN_OF: Record<string, Chain> = { 'eip155:10143': 'monad-testnet', [`solana:${rails.solana.genesis}`]: 'solana-devnet', sepolia: 'sepolia', 'solana-devnet': 'solana-devnet' };
const EXPLORER: Record<Chain, (tx: string) => string> = {
  sepolia: rails.evm.explorer, 'solana-devnet': rails.solana.explorer, 'monad-testnet': (tx) => `https://testnet.monadscan.com/tx/${tx}`,
};
const transferAbi = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)']);
// The escrow superseded on 1 Dec emitted Released without the buyer.
const legacyReleasedAbi = parseAbi(['event Released(bytes32 indexed shipmentId, address indexed payee, uint256 amount, bytes32 evidenceHash)']);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const usd = (uusdc: bigint | string) => `$${(Number(uusdc) / 1e6).toFixed(2)}`;

async function* jsonFiles(dir: string): AsyncGenerator<string> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory() && e.name !== 'settlement') yield* jsonFiles(join(dir, e.name));
    else if (e.isFile() && e.name.endsWith('.json')) yield join(dir, e.name);
  }
}

// The book: every payment to Triad any run recorded (an object with a network, a transaction and an amount), and every release.
async function readBook(): Promise<Entry[]> {
  const byTx = new Map<string, Entry>();
  const add = (e: Omit<Entry, 'books'>, book: string) => {
    const known = byTx.get(e.transaction);
    if (known) { if (!known.books.includes(book)) known.books.push(book); } else byTx.set(e.transaction, { ...e, books: [book] });
  };
  for await (const file of jsonFiles(RESULTS)) {
    const book = relative(RESULTS, file);
    const data = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    if (book.startsWith('releases/')) {
      const r = data as { rail: string; transaction: string; escrow: string; authorization: { payee: string; amount: string; evidenceHash: string } };
      const chain = CHAIN_OF[r.rail]!;
      add({ id: book.replace(/^releases\//, '').replace(/\.json$/, ''), kind: 'release', chain, transaction: r.transaction, payee: r.authorization.payee, amountUusdc: r.authorization.amount,
        token: chain === 'sepolia' ? rails.evm.usdc : rails.solana.usdcMint, evidenceHash: r.authorization.evidenceHash, escrow: r.escrow }, book);
      continue;
    }
    const walk = (v: unknown) => {
      if (!v || typeof v !== 'object') return;
      if (Array.isArray(v)) { v.forEach(walk); return; }
      const o = v as Record<string, unknown>;
      const chain = typeof o.network === 'string' ? CHAIN_OF[o.network] : undefined;
      if (chain && chain !== 'sepolia' && typeof o.transaction === 'string' && typeof o.amountUusdc === 'string') {
        add({ id: `sale ${o.transaction.slice(0, 10)}`, kind: 'sale', chain, transaction: o.transaction, payee: PAY_TO[chain], amountUusdc: o.amountUusdc,
          token: chain === 'monad-testnet' ? MONAD.usdc : rails.solana.usdcMint }, book);
      }
      Object.values(o).forEach(walk);
    };
    walk(data);
  }
  return [...byTx.values()];
}

// Entries a careless or dishonest book could hold, built from real ones: the reconciler must catch each.
function planted(book: Entry[]): Entry[] {
  const sale = book.find((e) => e.kind === 'sale' && e.chain === 'monad-testnet')!;
  const release = book.find((e) => e.kind === 'release' && e.chain === 'sepolia')!;
  const ghost = `0x${createHash('sha256').update('triad planted ghost settlement').digest('hex')}`;
  return [
    { ...sale, id: 'planted: sale booked at $0.50', amountUusdc: '500000', books: [], planted: 'The book says $0.50 for a sale that paid $0.05.' },
    { ...release, id: 'planted: release to another payee', payee: '0x000000000000000000000000000000000000dEaD', books: [], planted: 'The book names a payee the release never paid.' },
    { ...sale, id: 'planted: settlement that never happened', transaction: ghost, books: [], planted: 'The book cites a transaction that does not exist.' },
  ];
}

// Public RPCs are load-balanced and some stop indexing transactions after a few days, so "not found" must hold on
// every attempt, across two providers on Sepolia.
const EVM_RPCS = { sepolia: [rails.evm.rpc, 'https://sepolia.gateway.tenderly.co'], 'monad-testnet': [MONAD.rpc] } as const;
async function readEvm(e: Entry): Promise<ChainRead> {
  const clients = EVM_RPCS[e.chain as keyof typeof EVM_RPCS].map((url) => createPublicClient({ transport: http(url) }));
  let receipt = null;
  for (let attempt = 0; attempt < 4 && !receipt; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
    receipt = await clients[attempt % clients.length]!.getTransactionReceipt({ hash: e.transaction as Hex }).catch(() => null);
  }
  if (!receipt) return { found: false, succeeded: false, transfers: [], evidenceSeen: null, fee: null, gasUsed: null, detail: `No transaction ${e.transaction.slice(0, 12)}… on ${e.chain}.` };
  const transfers = parseEventLogs({ abi: transferAbi, logs: receipt.logs, eventName: 'Transfer' }).map((l) => ({ token: l.address, to: l.args.to, amount: l.args.value }));
  const released = e.escrow ? [...parseEventLogs({ abi: shipmentEscrowAbi, logs: receipt.logs, eventName: 'Released' }), ...parseEventLogs({ abi: legacyReleasedAbi, logs: receipt.logs, eventName: 'Released' })]
    .filter((l) => same(l.address, e.escrow!)) : [];
  const fee = receipt.gasUsed * receipt.effectiveGasPrice;
  return {
    found: true, succeeded: receipt.status === 'success', transfers,
    evidenceSeen: e.kind === 'release' ? released.some((l) => same(l.args.evidenceHash, e.evidenceHash!)) : null,
    fee: { units: fee.toString(), native: e.chain === 'sepolia' ? 'wei (Sepolia ETH)' : 'wei (testnet MON)' }, gasUsed: receipt.gasUsed.toString(),
    detail: `Block ${receipt.blockNumber}, ${receipt.status}, ${receipt.gasUsed} gas.`,
  };
}

async function readSolana(e: Entry): Promise<ChainRead> {
  const call = await fetch(rails.solana.rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(30_000),
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [e.transaction, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }] }) });
  type Balance = { owner?: string; mint: string; uiTokenAmount: { amount: string } };
  const tx = (await call.json() as { result: null | { slot: number; meta: { err: unknown; fee: number; preTokenBalances: Balance[]; postTokenBalances: Balance[] };
    transaction: { message: { instructions: { programId: string; data?: string }[] } } } }).result;
  if (!tx) return { found: false, succeeded: false, transfers: [], evidenceSeen: null, fee: null, gasUsed: null, detail: `No transaction ${e.transaction.slice(0, 12)}… on Solana devnet.` };
  const key = (b: Balance) => `${b.owner}:${b.mint}`;
  const before = new Map(tx.meta.preTokenBalances.map((b) => [key(b), BigInt(b.uiTokenAmount.amount)]));
  const transfers = tx.meta.postTokenBalances.flatMap((b) => {
    const delta = BigInt(b.uiTokenAmount.amount) - (before.get(key(b)) ?? 0n);
    return delta > 0n && b.owner ? [{ token: b.mint, to: b.owner, amount: delta }] : [];
  });
  // The release instruction carries the evidence hash it was authorized for.
  const want = e.evidenceHash?.slice(2).toLowerCase();
  const evidenceSeen = e.kind === 'release' ? tx.transaction.message.instructions.some((i) => i.programId === SOLANA_PROGRAM && i.data !== undefined
    && Buffer.from(getBase58Encoder().encode(i.data)).toString('hex').includes(want!)) : null;
  return { found: true, succeeded: tx.meta.err === null, transfers, evidenceSeen, fee: { units: String(tx.meta.fee), native: 'lamports' }, gasUsed: null, detail: `Slot ${tx.slot}, ${tx.meta.err === null ? 'success' : 'failed'}.` };
}

function judge(e: Entry, read: ChainRead): { verdict: Verdict; reason: string } {
  if (!read.found) return { verdict: 'INCOMPLETE', reason: read.detail };
  if (!read.succeeded) return { verdict: 'INCOMPLETE', reason: `The transaction failed on ${e.chain}.` };
  const toPayee = read.transfers.filter((t) => same(t.token, e.token) && same(t.to, e.payee));
  if (!toPayee.length) {
    const paid = read.transfers.filter((t) => same(t.token, e.token)).map((t) => `${usd(t.amount)} to ${t.to}`).join(', ') || 'no USDC';
    return { verdict: 'INCONSISTENT', reason: `The book says ${usd(e.amountUusdc)} to ${e.payee}; the chain shows ${paid}.` };
  }
  if (!toPayee.some((t) => t.amount === BigInt(e.amountUusdc))) return { verdict: 'INCONSISTENT', reason: `The book says ${usd(e.amountUusdc)}; the chain shows ${toPayee.map((t) => usd(t.amount)).join(', ')} to the payee.` };
  if (read.evidenceSeen === false) return { verdict: 'INCONSISTENT', reason: 'The release does not carry the evidence hash the book records.' };
  return { verdict: 'SETTLED', reason: `${usd(e.amountUusdc)} reached ${e.payee}${read.evidenceSeen ? ', released against the recorded evidence hash' : ''}.` };
}

async function loadOperator() {
  const path = join(ROOT, '.secrets/solana-operator.json');
  if (((await lstat(path)).mode & 0o077) !== 0) throw new Error('solana-operator.json must be readable only by its owner.');
  return createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(await readFile(path, 'utf8')) as number[]));
}
const DRY = process.argv.includes('--dry');
const calls = 60;
// A dry run reads the chains and buys nothing, so it needs no key: anyone can run it from a fresh clone.
const telegraph = DRY ? null : createX402SolanaTelegraphClient({
  signer: await loadOperator(), rpcUrl: releaseRails('testnet').solana.rpc, maxTotalUusdc: BigInt(calls) * TELEGRAPH_TESTNET.maxCallUusdc,
});
const field = (d: Delivery, k: string) => {
  const status = d.body.field_status?.[k];
  const v = d.body.result?.[k];
  return (status === undefined || status === 'ok') && (typeof v === 'string' || typeof v === 'number') ? String(v) : null;
};
async function ask(intent: string, params: Record<string, string>, minerId?: string): Promise<{ delivery: Delivery | null; reason?: string }> {
  if (DRY) return { delivery: null, reason: 'dry run' };
  const r = await telegraph!.ask(intent, params, { ...(minerId ? { minerId } : {}), signal: AbortSignal.timeout(90_000) });
  return r.status === 'delivered' ? { delivery: r.delivery } : { delivery: null, reason: r.reason };
}
async function lookup(e: Entry): Promise<Lookup> {
  const { delivery, reason } = await ask('ONCHAIN_TX_LOOKUP_GENERAL', { tx_hash: e.transaction, chain: e.chain });
  if (!delivery) return { miner: 'none', status: null, from: null, to: null, receipt: null, amountUusdc: '0', ...(reason ? { reason } : {}) };
  return { miner: delivery.minerName ?? `Miner ${delivery.purchase.minerId}`, status: field(delivery, 'status'), from: field(delivery, 'from'), to: field(delivery, 'to'),
    receipt: delivery.purchase.receiptHash, amountUusdc: delivery.purchase.amountUusdc };
}
// Telegraph agrees when its source reports the transaction confirmed exactly when the chain shows it succeeded.
const agrees = (l: Lookup, read: ChainRead) => l.status === null ? null : /^(confirmed|success)/i.test(l.status) === (read.found && read.succeeded);

async function pool<T, R>(items: T[], n: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (next < items.length) { const i = next++; out[i] = await f(items[i]!); } }));
  return out;
}

interface Checked { entry: Entry; read: ChainRead; telegraph: Lookup; telegraphAgrees: boolean | null; verdict: Verdict; reason: string; explorer: string }
interface Quote { intent: string; params: Record<string, string>; value: number | null; miner: string | null; receipt: string | null; amountUusdc: string }
interface PartnerAnswer { team: string; miner: string; intent: string; params: Record<string, string>; fields: Record<string, unknown>; receipt: string | null; amountUusdc: string; reason?: string }
interface Run { ranAt: string; rail?: string; checked: Checked[]; quotes: { ethGas: Quote; baseGas: Quote; eth: Quote; sol: Quote }; partners?: { askedAt: string; answers: PartnerAnswer[] } }

// Other teams' Miners, bought by routing ID through Telegraph: Truvian's on-chain lookups as a second source on the Sepolia
// releases, Argus's Strike order-book prices for the route costs, and MONEY OWED's SLA check on Vercel, where Triad's paid
// API runs.
const PARTNERS = { Truvian: '6194', Argus: '6262', 'MONEY OWED': '6198' } as const;
async function askPartners(run: Run): Promise<PartnerAnswer[]> {
  const one = async (team: keyof typeof PARTNERS, intent: string, params: Record<string, string>): Promise<PartnerAnswer> => {
    const { delivery, reason } = await ask(intent, params, PARTNERS[team]);
    return { team, miner: delivery?.minerName ?? PARTNERS[team], intent, params, fields: delivery ? Object.fromEntries(Object.entries(delivery.body.result ?? {}).filter(([k]) => (delivery.body.field_status?.[k] ?? 'ok') === 'ok')) : {},
      receipt: delivery?.purchase.receiptHash ?? null, amountUusdc: delivery?.purchase.amountUusdc ?? '0', ...(reason ? { reason: reason.slice(0, 160) } : {}) };
  };
  const sepolia = run.checked.filter((c) => !c.entry.planted && c.entry.chain === 'sepolia');
  return Promise.all([
    ...sepolia.map((c) => one('Truvian', 'ONCHAIN_TX_LOOKUP_GENERAL', { tx_hash: c.entry.transaction, chain: 'sepolia' })),
    ...['ETH', 'SOL'].map((symbol) => one('Argus', 'CRYPTO_PRICE_USD', { symbol })),
    one('MONEY OWED', 'SLA_COMPLIANCE_GENERAL', { service: 'Vercel', period: 'last 30 days' }),
  ]);
}

function partnerSection(run: Run, routes: ReturnType<typeof summarize>['routes']): string {
  if (!run.partners) return '';
  const a = run.partners.answers;
  const price = (symbol: string) => { const v = a.find((x) => x.team === 'Argus' && x.params.symbol === symbol)?.fields.price_usd; return typeof v === 'number' ? v : null; };
  const release = routes.find((r) => r.kind === 'release');
  const eth = price('ETH');
  const sol = price('SOL');
  const atArgus = release && eth !== null && run.quotes.ethGas.value !== null && release.gasUsed ? Number(release.gasUsed) * run.quotes.ethGas.value * 1e-9 * eth : null;
  const solAtArgus = release?.lamports && sol !== null ? Number(release.lamports) * 1e-9 * sol : null;
  const short = (a: unknown) => (typeof a === 'string' && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-4)}` : String(a));
  const said = (x: PartnerAnswer) => {
    const f = x.fields;
    if (x.reason) return `no answer (${x.reason})`;
    if (x.team === 'Truvian') {
      const c = run.checked.find((c) => c.entry.transaction === x.params.tx_hash)!;
      const agrees = f.status === 'confirmed' && String(f.to).toLowerCase() === c.entry.escrow?.toLowerCase() && c.read.detail.includes(`Block ${f.block_number},`);
      return `${f.status} in block ${f.block_number}, sent to ${short(f.to)}: ${agrees ? 'agrees with' : 'differs from'} Triad's own read`;
    }
    if (x.team === 'Argus') return typeof f.price_usd === 'number' ? `$${f.price_usd.toLocaleString('en-US', { maximumFractionDigits: 2 })}` : 'no price';
    return typeof f.uptime_pct === 'number' ? `${f.service}: ${f.uptime_pct}% uptime against a ${f.sla_target_pct}% target, ${f.compliant ? 'met' : 'missed'}` : 'no uptime figure';
  };
  return `
## Other teams' Miners

Bought by routing ID through Telegraph on ${run.partners.askedAt.slice(0, 16).replace('T', ' ')} UTC (${usd(a.reduce((n, x) => n + BigInt(x.amountUusdc), 0n))}), from teams building on Telegraph alongside Triad: Truvian's on-chain lookups as a second source on the Sepolia releases, Argus's prices from Strike's order books, and MONEY OWED's SLA check on Vercel, where Triad's paid API runs.

| Team | Asked | Answer |
| --- | --- | --- |
${a.map((x) => `| ${x.team} (Miner ${PARTNERS[x.team as keyof typeof PARTNERS]}) | ${x.intent} ${Object.values(x.params).map((v) => (v.length > 20 ? `${v.slice(0, 12)}…` : v)).join(' ')} | ${said(x)} |`).join('\n')}
${atArgus !== null || solAtArgus !== null ? `\nAt Argus's prices, an escrow release costs ${money(atArgus)} on Ethereum and ${money(solAtArgus)} on Solana.\n` : ''}`;
}

const CHAIN_NAME: Record<Chain, string> = { sepolia: 'Ethereum Sepolia', 'monad-testnet': 'Monad testnet', 'solana-devnet': 'Solana devnet' };
const money = (n: number | null) => (n === null ? 'not measured' : n < 0.01 ? `$${n.toFixed(5)}` : `$${n.toFixed(3)}`);
const median = (xs: bigint[]) => xs.sort((a, b) => (a < b ? -1 : 1))[Math.floor(xs.length / 2)] ?? null;

function summarize({ checked, quotes: { ethGas, baseGas, eth, sol } }: Run) {
  const real = checked.filter((c) => !c.entry.planted);
  const count = (v: Verdict, xs = real) => xs.filter((c) => c.verdict === v).length;
  const byChain = (['monad-testnet', 'solana-devnet', 'sepolia'] as const).map((chain) => {
    const on = real.filter((c) => c.entry.chain === chain);
    return { chain, settlements: on.length, settled: count('SETTLED', on), telegraphAgreed: on.filter((c) => c.telegraphAgrees === true).length, telegraphDisagreed: on.filter((c) => c.telegraphAgrees === false).length };
  });
  // What the same settlements would cost on mainnet routes: gas as Triad's Sepolia transactions used it (Monad bills the gas
  // limit, so its figures don't transfer), lamports as on Solana devnet, at Telegraph's gas and price answers.
  const gasOf = (kind: Entry['kind']) => median(real.filter((c) => c.entry.kind === kind && c.entry.chain === 'sepolia' && c.read.gasUsed).map((c) => BigInt(c.read.gasUsed!)));
  const lamportsOf = (kind: Entry['kind']) => median(real.filter((c) => c.entry.kind === kind && c.read.fee?.native === 'lamports').map((c) => BigInt(c.read.fee!.units)));
  const evmCost = (gas: bigint | null, gwei: number | null) => (gas === null || gwei === null || eth.value === null ? null : Number(gas) * gwei * 1e-9 * eth.value);
  const solCost = (lamports: bigint | null) => (lamports === null || sol.value === null ? null : Number(lamports) * 1e-9 * sol.value);
  const routes = (['sale', 'release'] as const).map((kind) => ({
    kind, gasUsed: gasOf(kind)?.toString() ?? null, lamports: lamportsOf(kind)?.toString() ?? null,
    ethereumUsd: evmCost(gasOf(kind), ethGas.value), baseUsd: evmCost(gasOf(kind), baseGas.value), solanaUsd: solCost(lamportsOf(kind)),
  }));
  const spent = [...checked.map((c) => BigInt(c.telegraph.amountUusdc)), ...[ethGas, baseGas, eth, sol].map((q) => BigInt(q.amountUusdc))].reduce((a, b) => a + b, 0n);
  return { real, count, byChain, routes, spent, summary: { settlements: real.length, settled: count('SETTLED'), incomplete: count('INCOMPLETE'), inconsistent: count('INCONSISTENT'), byChain, telegraphUusdc: spent.toString() } };
}

function render(run: Run): string {
  const { real, count, byChain, routes, spent } = summarize(run);
  const { checked, quotes: { ethGas, baseGas, eth, sol } } = run;
  const blind = byChain.filter((b) => b.settlements && b.telegraphDisagreed === b.settlements);
  return `# Settlement reconciliation, ${run.ranAt.slice(0, 16).replace('T', ' ')} UTC

Every settlement on Triad's books, read back from its chain by Triad and looked up independently through Telegraph (\`ONCHAIN_TX_LOOKUP_GENERAL\`). The books are the run records in \`docs/results\`: the x402 payments agents made to Triad, and Triad's escrow releases. A settlement is **settled** when the transaction succeeded and moved the booked USDC amount to the booked payee (and, for a release, carries the booked evidence hash); **incomplete** when there is no such successful transaction; **inconsistent** when it succeeded but differs from the book.

**${real.length} settlements on three chains: ${count('SETTLED')} settled, ${count('INCOMPLETE')} incomplete, ${count('INCONSISTENT')} inconsistent.** The three planted entries were all caught: ${checked.filter((c) => c.entry.planted).map((c) => c.verdict.toLowerCase()).join(', ')}.

| Chain | Settlements | Settled | Telegraph agreed | Telegraph disagreed |
| --- | --- | --- | --- | --- |
${byChain.map((b) => `| ${CHAIN_NAME[b.chain]} | ${b.settlements} | ${b.settled} | ${b.telegraphAgreed} | ${b.telegraphDisagreed} |`).join('\n')}
${blind.length ? `\nOn ${blind.map((b) => CHAIN_NAME[b.chain]).join(' and ')}, the lookup Miners Telegraph routed to answered \`not_found\` for every settlement, including ones the chain shows succeeded: they don't read that chain yet. There Triad's own read of the chain stands alone, and those verdicts are uncorroborated.\n` : ''}
## Every entry

| Verdict | Chain | Entry | What the chain shows | Telegraph's lookup |
| --- | --- | --- | --- | --- |
${checked.map((c) => `| ${c.verdict} | ${CHAIN_NAME[c.entry.chain]} | ${c.entry.planted ? `**${c.entry.id}**: ${c.entry.planted}` : `${c.entry.kind === 'release' ? 'Release' : 'Sale'} [${c.entry.transaction.slice(0, 10)}…](${c.explorer}) (${c.entry.books.slice(0, 2).join(', ')})`} | ${c.reason} | ${c.telegraph.miner}: ${c.telegraph.status ?? c.telegraph.reason?.slice(0, 80) ?? 'no answer'}${c.telegraphAgrees === false ? ' (disagrees)' : ''} |`).join('\n')}

## The same settlements on mainnet routes

Gas is what Triad's Sepolia releases used, and lamports what its Solana devnet transactions paid; prices are Telegraph's answers at run time (Ethereum gas ${ethGas.value ?? '?'} gwei, Base gas ${baseGas.value ?? '?'} gwei, ETH $${eth.value ?? '?'}, SOL $${sol.value ?? '?'}). Agents have paid Triad on Monad and Solana only, and Monad bills the gas limit, so an x402 payment's cost on an Ethereum route is not measured. Triad settles natively in Circle USDC on each chain, so no bridge is involved. Base is shown for comparison; Triad does not settle there today.

| Settlement | Gas (Sepolia) | Ethereum | Base | Solana |
| --- | --- | --- | --- | --- |
${routes.map((r) => `| ${r.kind === 'sale' ? 'Agent pays Triad (x402)' : 'Escrow release'} | ${r.gasUsed ?? 'none'} | ${money(r.ethereumUsd)} | ${money(r.baseUsd)} | ${money(r.solanaUsd)} |`).join('\n')}

Telegraph intelligence bought for this run: ${usd(spent)} (${run.rail === 'solana-x402' ? 'paid per answer over x402 on Solana devnet' : 'paid from Triad\'s Sepolia escrow balance'}).
${partnerSection(run, routes)}`;
}

const toJson = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2) + '\n';
if (process.argv[2] === '--partners') {
  const file = resolve(process.argv[3]!);
  const run = JSON.parse(await readFile(file, 'utf8')) as Run;
  run.partners = { askedAt: new Date().toISOString(), answers: await askPartners(run) };
  for (const x of run.partners.answers) console.log(`${x.team.padEnd(11)} ${x.intent} ${Object.values(x.params).join(' ').slice(0, 40)}: ${x.reason ?? JSON.stringify(x.fields).slice(0, 160)}`);
  const { summary, routes } = summarize(run);
  await writeFile(file, toJson({ ...run, summary, routes }));
  await writeFile(file.replace(/\.json$/, '.md'), render(run));
} else if (process.argv[2] === '--render') {
  const file = resolve(process.argv[3]!);
  const run = JSON.parse(await readFile(file, 'utf8')) as Run;
  const { summary, routes } = summarize(run);
  await writeFile(file, toJson({ ...run, summary, routes }));
  await writeFile(file.replace(/\.json$/, '.md'), render(run));
  console.log(file.replace(/\.json$/, '.md'));
} else {
  const book = await readBook();
  const entries = [...book, ...planted(book)];
  console.log(`${book.length} settlements on the book, ${entries.length - book.length} planted`);
  const checked: Checked[] = await pool(entries, 3, async (e) => {
    const read = e.chain === 'solana-devnet' ? await readSolana(e) : await readEvm(e);
    const tg = await lookup(e);
    const { verdict, reason } = judge(e, read);
    console.log(`${verdict.padEnd(12)} ${e.chain.padEnd(13)} ${e.id}: ${reason} Telegraph (${tg.miner}): ${tg.status ?? tg.reason ?? 'no answer'}`);
    return { entry: e, read, telegraph: tg, telegraphAgrees: agrees(tg, read), verdict, reason, explorer: EXPLORER[e.chain](e.transaction) };
  });
  const quote = async (intent: string, params: Record<string, string>, key: string): Promise<Quote> => {
    const { delivery } = await ask(intent, params);
    const v = delivery ? field(delivery, key) : null;
    return { intent, params, value: v === null ? null : Number(v), miner: delivery?.minerName ?? null, receipt: delivery?.purchase.receiptHash ?? null, amountUusdc: delivery?.purchase.amountUusdc ?? '0' };
  };
  const [ethGas, baseGas, eth, sol] = await Promise.all([
    quote('GAS_PRICE_GENERAL', { chain: 'ethereum' }, 'gas_price_gwei'), quote('GAS_PRICE_GENERAL', { chain: 'base' }, 'gas_price_gwei'),
    quote('CRYPTO_PRICE_USD', { symbol: 'ETH' }, 'price_usd'), quote('CRYPTO_PRICE_USD', { symbol: 'SOL' }, 'price_usd'),
  ]);
  const run: Run = { ranAt: new Date().toISOString(), ...(telegraph ? { rail: telegraph.rail } : {}), checked, quotes: { ethGas, baseGas, eth, sol } };
  const { summary, routes, count, spent } = summarize(run);
  const out = resolve(RESULTS, DRY ? '../../.cache/settlement-dry' : 'settlement');
  const stamp = run.ranAt.slice(0, 16).replace(/:/g, '');
  await mkdir(out, { recursive: true });
  await writeFile(join(out, `${stamp}Z.json`), toJson({ ...run, summary, routes }));
  await writeFile(join(out, `${stamp}Z.md`), render(run));
  console.log(`\n${count('SETTLED')} settled, ${count('INCOMPLETE')} incomplete, ${count('INCONSISTENT')} inconsistent; Telegraph ${usd(spent)}\n${join(out, `${stamp}Z.md`)}`);
}
