// Buys one answer to one Intent from Telegraph, paid per answer over x402 from the Solana operator, and prints it with
// its receipt: how an Intent is tried before it joins a plan.
//   tsx scripts/ops/ask.ts <INTENT> name=value ... [--miner <id>]
import '@triad/intel/dns';
import { resolve } from 'node:path';
import { createX402SolanaTelegraphClient, TELEGRAPH_TESTNET } from '@triad/intel';
import { releaseRails } from '@triad/settle';
import { loadSolanaSigner } from './keys.js';

const [intent, ...rest] = process.argv.slice(2);
if (!intent || !/^[A-Z0-9_]+$/.test(intent)) throw new Error('Usage: ask <INTENT> name=value ... [--miner <id>]');
const minerAt = rest.indexOf('--miner');
const minerId = minerAt >= 0 ? rest[minerAt + 1] : undefined;
const params = Object.fromEntries(rest.filter((a, i) => a.includes('=') && (minerAt < 0 || i !== minerAt + 1)).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]));

const telegraph = createX402SolanaTelegraphClient({
  signer: await loadSolanaSigner(resolve(import.meta.dirname, '../../.secrets/solana-operator.json')),
  rpcUrl: releaseRails('testnet').solana.rpc, maxTotalUusdc: TELEGRAPH_TESTNET.maxCallUusdc,
});
const result = await telegraph.ask(intent, params, { ...(minerId ? { minerId } : {}), signal: AbortSignal.timeout(90_000) });
console.log(JSON.stringify(result.status === 'delivered'
  ? { intent, params, miner: result.delivery.minerName, purchase: result.delivery.purchase, shape: result.delivery.body.result_shape, field_status: result.delivery.body.field_status, result: result.delivery.body.result }
  : { intent, params, ...result }, null, 1));
