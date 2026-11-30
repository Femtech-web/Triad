// Moves ETH and USDC between our own wallets on the network's EVM rail (Sepolia unless TRIAD_NETWORK=mainnet).
// Dry run unless --send.
//   tsx scripts/ops/transfer.ts --from <keyfile> --to <address> [--eth 0.03] [--usdc 3] [--send]
import { createPublicClient, createWalletClient, formatEther, formatUnits, http, parseAbi, parseEther, parseUnits } from 'viem';
import type { Address } from 'viem';
import { networkMode } from '@triad/core';
import { releaseRails } from '@triad/settle';
import { loadEvmAccount } from './keys.js';

const arg = (flag: string) => { const at = process.argv.indexOf(flag); return at >= 0 ? process.argv[at + 1] : undefined; };
const from = arg('--from');
const to = arg('--to') as Address | undefined;
if (!from || !to || !/^0x[0-9a-fA-F]{40}$/.test(to)) throw new Error('Usage: transfer --from <keyfile> --to <address> [--eth N] [--usdc N] [--send]');
const eth = parseEther(arg('--eth') ?? '0');
const usdc = parseUnits(arg('--usdc') ?? '0', 6);
const { chain, rpc, usdc: token } = releaseRails(networkMode(process.env.TRIAD_NETWORK)).evm;
const erc20 = parseAbi(['function transfer(address to, uint256 amount) returns (bool)', 'function balanceOf(address owner) view returns (uint256)']);

const account = await loadEvmAccount(from);
const publicClient = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
const balances = async (who: Address) => ({ eth: formatEther(await publicClient.getBalance({ address: who })), usdc: formatUnits(await publicClient.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [who] }), 6) });
console.log(JSON.stringify({ from: account.address, to, eth: formatEther(eth), usdc: formatUnits(usdc, 6), before: { from: await balances(account.address), to: await balances(to) } }, null, 1));
if (!process.argv.includes('--send')) { console.log('Dry run: add --send to transfer.'); process.exit(0); }

if (eth > 0n) {
  const hash = await wallet.sendTransaction({ to, value: eth });
  console.log(`ETH ${hash} ${(await publicClient.waitForTransactionReceipt({ hash })).status}`);
}
if (usdc > 0n) {
  const hash = await wallet.writeContract({ address: token, abi: erc20, functionName: 'transfer', args: [to, usdc] });
  console.log(`USDC ${hash} ${(await publicClient.waitForTransactionReceipt({ hash })).status}`);
}
console.log(JSON.stringify({ after: { from: await balances(account.address), to: await balances(to) } }, null, 1));
