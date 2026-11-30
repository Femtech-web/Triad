import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NETWORK_MODES, networkMode, RAIL_INFO, railOf, RAILS, SELL_NETWORKS, sellNetwork } from '../src/index.js';

test('the network switch defaults to testnet and refuses anything it does not know', () => {
  assert.equal(networkMode(undefined), 'testnet');
  assert.equal(networkMode(''), 'testnet');
  assert.equal(networkMode('mainnet'), 'mainnet');
  assert.throws(() => networkMode('main'), /must be "testnet" or "mainnet"/);
  assert.throws(() => networkMode('Mainnet'));
});

test('each chain has exactly one rail per network', () => {
  for (const mode of NETWORK_MODES) {
    assert.equal(RAIL_INFO[railOf('evm', mode)].network, mode);
    assert.equal(RAIL_INFO[railOf('solana', mode)].network, mode);
  }
  assert.deepEqual([railOf('evm', 'testnet'), railOf('solana', 'testnet'), railOf('evm', 'mainnet'), railOf('solana', 'mainnet')], ['sepolia', 'solana-devnet', 'ethereum', 'solana']);
  assert.equal(new Set(RAILS.map((r) => `${RAIL_INFO[r].chain}:${RAIL_INFO[r].network}`)).size, RAILS.length);
});

test('mainnet sells on mainnet chains only, and every network is known by its id', () => {
  const testnetIds = new Set(SELL_NETWORKS.testnet.map((n) => n.network));
  for (const n of SELL_NETWORKS.mainnet) {
    assert.ok(!testnetIds.has(n.network), n.network);
    assert.ok(!/devnet|testnet|sepolia/i.test(n.facilitator + n.explorer), n.name);
    assert.equal(sellNetwork(n.network)?.mode, 'mainnet');
  }
  assert.deepEqual(SELL_NETWORKS.mainnet.map((n) => n.network), ['solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', 'eip155:143']);
  assert.equal(sellNetwork('eip155:10143')?.mode, 'testnet');
  assert.equal(sellNetwork('eip155:1'), null);
});
