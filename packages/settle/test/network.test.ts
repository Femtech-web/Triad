import { test } from 'node:test';
import assert from 'node:assert/strict';
import { releaseRails } from '../src/network.js';

test('each network releases on its own chains, USDC and explorers', () => {
  const testnet = releaseRails('testnet', {});
  assert.deepEqual([testnet.evm.rail, testnet.evm.chain.id, testnet.solana.rail, testnet.solana.cluster], ['sepolia', 11155111, 'solana-devnet', 'devnet']);
  assert.match(testnet.solana.explorer('sig'), /cluster=devnet$/);
  const mainnet = releaseRails('mainnet', {});
  assert.deepEqual([mainnet.evm.rail, mainnet.evm.chain.id, mainnet.solana.rail, mainnet.solana.cluster], ['ethereum', 1, 'solana', 'mainnet-beta']);
  assert.equal(mainnet.evm.usdc, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48');
  assert.equal(mainnet.solana.usdcMint, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
  assert.equal(mainnet.evm.explorer('0xab'), 'https://etherscan.io/tx/0xab');
});

test('a testnet RPC setting never carries over to mainnet', () => {
  const env = { SEPOLIA_RPC_URL: 'https://sepolia.example', SOLANA_RPC_URL: 'https://devnet.example' };
  assert.equal(releaseRails('testnet', env).evm.rpc, 'https://sepolia.example');
  assert.equal(releaseRails('testnet', env).solana.rpc, 'https://devnet.example');
  assert.notEqual(releaseRails('mainnet', env).evm.rpc, 'https://sepolia.example');
  assert.notEqual(releaseRails('mainnet', env).solana.rpc, 'https://devnet.example');
  assert.equal(releaseRails('mainnet', { ...env, SOLANA_MAINNET_RPC_URL: 'https://mainnet.example' }).solana.rpc, 'https://mainnet.example');
});
