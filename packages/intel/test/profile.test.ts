import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EscrowPolicyError, selectEscrowOffer } from '../src/telegraph/escrow.js';
import { escrowPolicy, TELEGRAPH_TESTNET, TelegraphNotConfigured, telegraphProfile } from '../src/telegraph/profile.js';

const DIAMOND = '0x1111111111111111111111111111111111111111';
const mainnet = { TELEGRAPH_NODE: 'https://node.telegraph.example', TELEGRAPH_DIAMOND: DIAMOND };

test('testnet is exactly the pinned live node, whatever mainnet variables are set', () => {
  assert.deepEqual(telegraphProfile('testnet', {}), TELEGRAPH_TESTNET);
  assert.deepEqual(telegraphProfile('testnet', mainnet), TELEGRAPH_TESTNET);
  assert.equal(telegraphProfile('testnet', { TELEGRAPH_MAX_CALL_UUSDC: '20000' }).maxCallUusdc, 20_000n);
});

test('mainnet buys nothing until Telegraph\'s node and Diamond are configured', () => {
  assert.throws(() => telegraphProfile('mainnet', {}), TelegraphNotConfigured);
  assert.throws(() => telegraphProfile('mainnet', { TELEGRAPH_NODE: mainnet.TELEGRAPH_NODE }), TelegraphNotConfigured);
  assert.throws(() => telegraphProfile('mainnet', { ...mainnet, TELEGRAPH_NODE: 'https://devnode.telegraphprotocol.com' }), /mainnet node/);
  assert.throws(() => telegraphProfile('mainnet', { ...mainnet, TELEGRAPH_NODE: 'http://node.telegraph.example' }), /https origin/);
  assert.throws(() => telegraphProfile('mainnet', { ...mainnet, TELEGRAPH_ESCROW_NETWORK: 'eip155:11155111' }), /mainnet eip155/);
  assert.throws(() => telegraphProfile('mainnet', { ...mainnet, TELEGRAPH_MAX_CALL_UUSDC: '0.05' }), /micro-USDC/);
});

test('mainnet defaults to Ethereum with Circle USDC, and Solana mainnet for x402', () => {
  const profile = telegraphProfile('mainnet', mainnet);
  assert.equal(profile.network, 'mainnet');
  assert.deepEqual(profile.escrow, { rail: 'ethereum-escrow', network: 'eip155:1', diamond: DIAMOND, usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' });
  assert.deepEqual(profile.solana, { rail: 'solana-mainnet-x402', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', usdcMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' });
  assert.equal(telegraphProfile('mainnet', { ...mainnet, TELEGRAPH_ESCROW_NETWORK: 'eip155:8453' }).escrow.network, 'eip155:8453');
});

test('under mainnet pins, a node offering its testnet escrow is refused before anything is signed', () => {
  const resource = '/v1/ask';
  const testnetOffer = {
    scheme: 'escrow', network: 'eip155:11155111', payTo: TELEGRAPH_TESTNET.escrow.diamond.toLowerCase(),
    extra: { resource, message: `Telegraph Escrow Payment\n\nWallet: {from}\nPay To: ${TELEGRAPH_TESTNET.escrow.diamond.toLowerCase()}\nNetwork: eip155:11155111\nAmount: 10000 uUSDC\nResource: ${resource}\nNonce: {nonce}\nValid After: {validAfter}\nValid Before: {validBefore}` },
  };
  assert.equal(selectEscrowOffer({ accepts: [testnetOffer] }, escrowPolicy(TELEGRAPH_TESTNET), resource).amountUusdc, 10_000n);
  assert.throws(() => selectEscrowOffer({ accepts: [testnetOffer] }, escrowPolicy(telegraphProfile('mainnet', mainnet)), resource), EscrowPolicyError);
});
