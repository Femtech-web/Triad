// Deploys ShipmentEscrow from the Foundry artifact to the network's EVM rail (Sepolia, or Ethereum with
// TRIAD_NETWORK=mainnet) and records it in deployments/<rail>.json. Refuses to overwrite an existing deployment record.
// Dry run unless --send; on mainnet --send also needs --mainnet, since it spends real ETH.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPublicClient, createWalletClient, formatEther, http } from 'viem';
import type { Hex } from 'viem';
import { networkMode, RAIL_INFO } from '@triad/core';
import { releaseRails } from '@triad/settle';
import { loadEvmAccount, secretsDir } from '../ops/keys.js';

const ROOT = resolve(import.meta.dirname, '../..');
const { network, evm: { rail, chain, rpc } } = releaseRails(networkMode(process.env.TRIAD_NETWORK));
const out = resolve(ROOT, `deployments/${rail}.json`);
if (existsSync(out)) throw new Error(`deployments/${rail}.json already records a deployment; refusing to replace it.`);
const artifact = JSON.parse(await readFile(resolve(ROOT, 'contracts/evm/out/ShipmentEscrow.sol/ShipmentEscrow.json'), 'utf8')) as { bytecode: { object: Hex }; metadata: { compiler: { version: string } } };
const bytecode = artifact.bytecode.object;
const account = await loadEvmAccount(process.env.TRIAD_DEPLOYER_KEYFILE ?? resolve(secretsDir(ROOT), 'evm-operator.json'));
const publicClient = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });
if (await publicClient.getChainId() !== chain.id) throw new Error(`The RPC for ${RAIL_INFO[rail].name} answers for another chain.`);
const gas = await publicClient.estimateGas({ account: account.address, data: bytecode });
const price = await publicClient.getGasPrice();
console.log(JSON.stringify({ network: RAIL_INFO[rail].name, chainId: chain.id, deployer: account.address, balance: formatEther(await publicClient.getBalance({ address: account.address })), gas: gas.toString(), estimatedCost: formatEther(gas * price), compiler: artifact.metadata.compiler.version }, null, 1));
if (!process.argv.includes('--send')) { console.log('Dry run: add --send to deploy.'); process.exit(0); }
if (network === 'mainnet' && !process.argv.includes('--mainnet')) throw new Error('This deploys to Ethereum mainnet with real ETH: add --mainnet as well.');

const hash = await wallet.deployContract({ abi: [], bytecode });
const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 300_000 });
if (receipt.status !== 'success' || !receipt.contractAddress) throw new Error(`Deployment ${hash} failed.`);
const record = {
  network: rail, chainId: chain.id, contract: 'ShipmentEscrow', address: receipt.contractAddress, transaction: hash, blockNumber: receipt.blockNumber.toString(),
  deployer: account.address, compiler: artifact.metadata.compiler.version, bytecodeSha256: createHash('sha256').update(bytecode).digest('hex'), deployedAt: new Date().toISOString(),
};
await writeFile(out, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(record, null, 1));
