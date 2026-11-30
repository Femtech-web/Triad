// Checks that a network is ready to run on, against the live endpoints rather than this repository's own word: Telegraph's
// node and Diamond, each x402 facilitator and USDC Triad sells with, Triad's escrow deployments, and the keys. Buys and
// signs nothing. PENDING is a step still to take (Telegraph's launch, a deployment, a key); FAIL is a misconfiguration.
//   pnpm network:check                         the network TRIAD_NETWORK names (testnet by default)
//   TRIAD_NETWORK=mainnet pnpm network:check
import '@triad/intel/dns';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPublicClient, http, parseAbi } from 'viem';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { networkMode, RAIL_INFO, SELL_NETWORKS } from '@triad/core';
import { escrowPolicy, selectEscrowOffer, TelegraphNotConfigured, telegraphProfile } from '@triad/intel';
import type { TelegraphProfile } from '@triad/intel';
import { releaseRails } from '@triad/settle';

const ROOT = resolve(import.meta.dirname, '../..');
const network = networkMode(process.env.TRIAD_NETWORK);
const rails = releaseRails(network);
const MONAD_RPC = network === 'testnet' ? process.env.MONAD_TESTNET_RPC_URL ?? 'https://testnet-rpc.monad.xyz' : process.env.MONAD_RPC_URL ?? 'https://rpc.monad.xyz';
const erc20 = parseAbi(['function name() view returns (string)', 'function version() view returns (string)', 'function decimals() view returns (uint8)']);

type Status = 'PASS' | 'PENDING' | 'FAIL';
const results: Status[] = [];
const report = (status: Status, area: string, detail: string) => { results.push(status); console.log(`${status.padEnd(8)}${area.padEnd(11)}${detail}`); };
const attempt = async (area: string, work: () => Promise<void>) => { try { await work(); } catch (error) { report('FAIL', area, (error as Error).message.split('\n')[0]!.slice(0, 200)); } };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const getJson = async (url: string, init?: RequestInit) => (await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })).json() as Promise<unknown>;
const solanaRpc = async (rpc: string, method: string, params: unknown[] = []) => {
  const body = await getJson(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }) as { result?: unknown; error?: { message: string } };
  if (body.error) throw new Error(body.error.message);
  return body.result;
};
const evmClient = (rpc: string) => createPublicClient({ transport: http(rpc, { timeout: 20_000 }) });

// As the app loads them: from the environment, or on testnet from the repository's .secrets.
function envOrSecret(env: string, file: string): Address | null {
  const fromEnv = process.env[env];
  if (fromEnv && /^0x[0-9a-fA-F]{64}$/.test(fromEnv)) return privateKeyToAccount(fromEnv as `0x${string}`).address;
  const path = resolve(ROOT, '.secrets', file);
  if (network === 'mainnet' || !existsSync(path)) return null;
  const key = (JSON.parse(readFileSync(path, 'utf8')) as { private_key?: string }).private_key;
  return key && /^0x[0-9a-fA-F]{64}$/.test(key) ? privateKeyToAccount(key as `0x${string}`).address : null;
}

console.log(`Triad on ${network}\n`);

// What Triad buys with: Telegraph's node must offer exactly the pinned escrow, and the Diamond must take the pinned USDC.
let profile: TelegraphProfile | null = null;
try { profile = telegraphProfile(network); } catch (error) {
  if (!(error instanceof TelegraphNotConfigured)) throw error;
  const unset = !process.env.TELEGRAPH_NODE || !process.env.TELEGRAPH_DIAMOND;
  report(network === 'mainnet' && unset ? 'PENDING' : 'FAIL', 'telegraph', error.message);
}
const operator = envOrSecret('TRIAD_EVM_OPERATOR_KEY', 'evm-operator.json');
if (profile) {
  const p = profile;
  await attempt('telegraph', async () => {
    const response = await fetch(`${p.node}/engine/v1/ask`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: 'SANCTIONS_SCREENING', params: { name: 'Triad network check' } }), signal: AbortSignal.timeout(20_000) });
    if (response.status !== 402) throw new Error(`${p.node} answered HTTP ${response.status} to an unpaid ask, not a 402 challenge.`);
    const header = response.headers.get('payment-required');
    const challenge = (header ? JSON.parse(Buffer.from(header, 'base64').toString('utf8')) : await response.json()) as { accepts?: { network?: string; asset?: string }[] };
    const offer = selectEscrowOffer(challenge, escrowPolicy(p), '/v1/ask');
    report('PASS', 'telegraph', `${p.node} offers escrow on ${p.escrow.network} to Diamond ${short(p.escrow.diamond)}, ${Number(offer.amountUusdc) / 1e6} USDC a call (cap ${Number(p.maxCallUusdc) / 1e6})`);
    const solana = challenge.accepts?.some((a) => a.network === p.solana.network && a.asset === p.solana.usdcMint);
    report(solana ? 'PASS' : 'PENDING', 'telegraph', solana ? `also offers x402 on ${p.solana.network} in USDC ${short(p.solana.usdcMint)}` : `no x402 offer on ${p.solana.network} yet (escrow is enough)`);
  });
  await attempt('telegraph', async () => {
    if (p.escrow.network !== `eip155:${rails.evm.chain.id}`) throw new Error(`The escrow is on ${p.escrow.network}; no RPC is configured for it here.`);
    const client = evmClient(rails.evm.rpc);
    if (!(await client.getCode({ address: p.escrow.diamond as Address }))) throw new Error(`No contract at Diamond ${p.escrow.diamond} on ${p.escrow.network}.`);
    const usdc = await client.readContract({ address: p.escrow.diamond as Address, abi: parseAbi(['function usdcToken() view returns (address)']), functionName: 'usdcToken' });
    if (usdc.toLowerCase() !== p.escrow.usdc.toLowerCase()) throw new Error(`The Diamond takes ${usdc}, not the pinned USDC ${p.escrow.usdc}.`);
    report('PASS', 'telegraph', `Diamond is deployed and takes USDC ${short(usdc)}, as pinned`);
  });
  if (operator) await attempt('telegraph', async () => {
    const account = await getJson(`${p.node}/v1/ledger/account/${operator.toLowerCase()}`) as { available?: string };
    const available = Number(account.available ?? 0) / 1e6;
    report(available > 0 ? 'PASS' : 'PENDING', 'telegraph', `operator ${short(operator)} has ${available.toFixed(2)} USDC available in escrow${available > 0 ? '' : ': fund it with pnpm telegraph:deposit'}`);
  });
}

// Where agents pay Triad: each facilitator must settle its network, and each USDC must be the token the offer names.
for (const sell of SELL_NETWORKS[network]) {
  await attempt('selling', async () => {
    const supported = await getJson(`${sell.facilitator}/supported`) as { kinds?: { network: string; scheme: string; x402Version: number }[] };
    if (!supported.kinds?.some((k) => k.network === sell.network && k.scheme === 'exact' && k.x402Version === 2)) throw new Error(`${sell.facilitator} does not settle exact x402 v2 on ${sell.network}.`);
    if (sell.chain === 'evm') {
      const client = evmClient(MONAD_RPC);
      if (`eip155:${await client.getChainId()}` !== sell.network) throw new Error(`The ${sell.name} RPC answers for another chain.`);
      const [name, version, decimals] = await Promise.all((['name', 'version', 'decimals'] as const).map((functionName) => client.readContract({ address: sell.asset as Address, abi: erc20, functionName })));
      if (name !== 'USDC' || version !== '2' || decimals !== 6) throw new Error(`${sell.asset} on ${sell.name} is ${String(name)} v${String(version)} with ${String(decimals)} decimals, not USDC v2 with 6.`);
    } else {
      if (sell.network !== `solana:${rails.solana.genesis}`) throw new Error(`No RPC for ${sell.network}.`);
      if (!String(await solanaRpc(rails.solana.rpc, 'getGenesisHash')).startsWith(rails.solana.genesis)) throw new Error(`The ${sell.name} RPC answers for another cluster.`);
      if (!(await solanaRpc(rails.solana.rpc, 'getAccountInfo', [sell.asset, { encoding: 'base64' }]) as { value: unknown }).value) throw new Error(`USDC mint ${sell.asset} does not exist on ${sell.name}.`);
    }
    report('PASS', 'selling', `${sell.name}: ${new URL(sell.facilitator).host} settles it; USDC ${short(sell.asset)} checked on chain`);
  });
}
const payTo = { solana: process.env.TRIAD_X402_PAY_TO, evm: process.env.TRIAD_MONAD_PAY_TO };
for (const sell of SELL_NETWORKS[network]) {
  const to = payTo[sell.chain];
  if (to) report('PASS', 'selling', `${sell.name} payments go to ${short(to)}`);
  else if (network === 'testnet') report('PASS', 'selling', `${sell.name} payments go to the testnet operator`);
  else report('PENDING', 'selling', `${sell.name} is not offered until ${sell.chain === 'evm' ? 'TRIAD_MONAD_PAY_TO' : 'TRIAD_X402_PAY_TO'} names Triad's wallet there`);
}

// Triad's own escrows: each RPC must be the right chain, and a recorded deployment must have code behind it.
await attempt('release', async () => {
  const { rail, chain, rpc } = rails.evm;
  const client = evmClient(rpc);
  if (await client.getChainId() !== chain.id) throw new Error(`The ${RAIL_INFO[rail].name} RPC answers for another chain.`);
  const record = resolve(ROOT, `deployments/${rail}.json`);
  if (!existsSync(record)) return report('PENDING', 'release', `ShipmentEscrow is not deployed on ${RAIL_INFO[rail].name}: TRIAD_NETWORK=${network} node --import tsx scripts/deploy/evm.ts`);
  const { address } = JSON.parse(readFileSync(record, 'utf8')) as { address: Address };
  if (!(await client.getCode({ address }))) throw new Error(`deployments/${rail}.json names ${address}, which has no code on ${RAIL_INFO[rail].name}.`);
  report('PASS', 'release', `ShipmentEscrow ${short(address)} is live on ${RAIL_INFO[rail].name}`);
});
await attempt('release', async () => {
  const { rail, rpc, genesis } = rails.solana;
  if (!String(await solanaRpc(rpc, 'getGenesisHash')).startsWith(genesis)) throw new Error(`The ${RAIL_INFO[rail].name} RPC answers for another cluster.`);
  const record = resolve(ROOT, `deployments/${rail}.json`);
  if (!existsSync(record)) return report('PENDING', 'release', `triad_escrow is not deployed on ${RAIL_INFO[rail].name}: anchor deploy to mainnet, then record deployments/${rail}.json`);
  const { programId } = JSON.parse(readFileSync(record, 'utf8')) as { programId: string };
  const account = await solanaRpc(rpc, 'getAccountInfo', [programId, { encoding: 'base64' }]) as { value: { executable: boolean } | null };
  if (!account.value?.executable) throw new Error(`deployments/${rail}.json names ${programId}, which is not a program on ${RAIL_INFO[rail].name}.`);
  report('PASS', 'release', `triad_escrow ${short(programId)} is live on ${RAIL_INFO[rail].name}`);
});

// Keys, by address only.
for (const [role, env, file] of [['operator', 'TRIAD_EVM_OPERATOR_KEY', 'evm-operator.json'], ['release officer', 'TRIAD_EVM_RELEASE_OFFICER_KEY', 'evm-release-officer.json'], ['issuer', 'TRIAD_EVM_ISSUER_KEY', 'evm-issuer.json']] as const) {
  const address = envOrSecret(env, file);
  report(address ? 'PASS' : 'PENDING', 'keys', address ? `${role} ${short(address)}` : `no ${role} key: set ${env}${network === 'mainnet' ? ' (mainnet never uses the testnet keys in .secrets)' : ''}`);
}

const count = (s: Status) => results.filter((r) => r === s).length;
console.log(`\n${count('PASS')} pass, ${count('PENDING')} pending, ${count('FAIL')} fail`);
process.exitCode = count('FAIL') ? 1 : 0;
