// Tops up a wallet's Telegraph escrow balance, which paid checks draw from per call: on Sepolia, or on Telegraph's
// mainnet Diamond with TRIAD_NETWORK=mainnet. The prepaid balance is the most a deployment can ever spend on
// intelligence. Dry run unless --send.
//   tsx scripts/ops/telegraph-deposit.ts --from <keyfile> --usdc 1.5 [--send]
import { createPublicClient, createWalletClient, formatUnits, http, parseAbi, parseUnits } from 'viem';
import { networkMode } from '@triad/core';
import { telegraphProfile } from '@triad/intel';
import { releaseRails } from '@triad/settle';
import { loadEvmAccount } from './keys.js';

const arg = (flag: string) => { const at = process.argv.indexOf(flag); return at >= 0 ? process.argv[at + 1] : undefined; };
const from = arg('--from');
const amount = parseUnits(arg('--usdc') ?? '0', 6);
if (!from || amount <= 0n) throw new Error('Usage: telegraph-deposit --from <keyfile> --usdc <amount> [--send]');
const network = networkMode(process.env.TRIAD_NETWORK);
const { escrow } = telegraphProfile(network);
const { chain, rpc, explorer } = releaseRails(network).evm;
if (escrow.network !== `eip155:${chain.id}`) throw new Error(`Telegraph's escrow is on ${escrow.network}; this script deposits on eip155:${chain.id}.`);
const diamond = escrow.diamond as `0x${string}`;
const usdc = escrow.usdc as `0x${string}`;
const erc20 = parseAbi(['function approve(address spender, uint256 amount) returns (bool)', 'function allowance(address owner, address spender) view returns (uint256)', 'function balanceOf(address owner) view returns (uint256)']);
const ledger = parseAbi(['function depositUSDC(uint256 amount)']);

const account = await loadEvmAccount(from);
const publicClient = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
const held = await publicClient.readContract({ address: usdc, abi: erc20, functionName: 'balanceOf', args: [account.address] });
console.log(JSON.stringify({ network, wallet: account.address, diamond, deposit: formatUnits(amount, 6), walletUsdc: formatUnits(held, 6) }, null, 1));
if (held < amount) throw new Error('The wallet holds less USDC than the deposit.');
if (!process.argv.includes('--send')) { console.log('Dry run: add --send to deposit.'); process.exit(0); }

const confirm = async (hash: `0x${string}`) => { const r = await publicClient.waitForTransactionReceipt({ hash }); if (r.status !== 'success') throw new Error(`${hash} reverted`); return hash; };
if (await publicClient.readContract({ address: usdc, abi: erc20, functionName: 'allowance', args: [account.address, diamond] }) < amount) {
  console.log(`approve ${await confirm(await wallet.writeContract({ address: usdc, abi: erc20, functionName: 'approve', args: [diamond, amount] }))}`);
}
console.log(`deposit ${explorer(await confirm(await wallet.writeContract({ address: diamond, abi: ledger, functionName: 'depositUSDC', args: [amount] })))}`);
