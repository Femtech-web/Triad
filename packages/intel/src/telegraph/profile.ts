import type { NetworkMode, Purchase } from '@triad/core';
import type { EscrowPolicy } from './escrow.js';

// What Triad pays Telegraph with, pinned per network. Testnet is Telegraph's live node. Mainnet's node and Diamond are
// announced at launch, so they come from the environment and nothing is bought until both are set. Every offer a node
// makes is checked against these pins before anything is signed, so a misconfigured node is refused, not paid.

type Caip2 = `${string}:${string}`;

export interface TelegraphProfile {
  network: NetworkMode;
  node: string;
  escrow: { rail: Purchase['rail']; network: Caip2; diamond: string; usdc: string };
  solana: { rail: Purchase['rail']; network: Caip2; usdcMint: string };
  maxCallUusdc: bigint;
}

export class TelegraphNotConfigured extends Error {}

export const TELEGRAPH_TESTNET: TelegraphProfile = {
  network: 'testnet',
  node: 'https://devnode.telegraphprotocol.com',
  escrow: { rail: 'sepolia-escrow', network: 'eip155:11155111', diamond: '0x72a70e949362670Bf8bceAd24eFC5b8f950aa08b', usdc: '0xcc194e1a843B658526D0D5C431f670028582Ae17' },
  solana: { rail: 'solana-x402', network: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1', usdcMint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU' },
  maxCallUusdc: 50_000n,
};

// Telegraph's canonical mainnet is Ethereum, where the Diamond takes Circle's USDC; Solana pays in Circle's USDC mint.
export const TELEGRAPH_MAINNET_DEFAULTS = {
  escrow: { rail: 'ethereum-escrow', network: 'eip155:1', usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
  solana: { rail: 'solana-mainnet-x402', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', usdcMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
} as const;
const TESTNET_CHAINS = new Set(['eip155:11155111', 'eip155:84532', 'eip155:10143']);

type Env = Record<string, string | undefined>;

export function telegraphProfile(network: NetworkMode, env: Env = process.env): TelegraphProfile {
  const cap = env.TELEGRAPH_MAX_CALL_UUSDC;
  if (cap !== undefined && !/^[1-9]\d{0,9}$/.test(cap)) throw new TelegraphNotConfigured('TELEGRAPH_MAX_CALL_UUSDC must be a whole number of micro-USDC.');
  const maxCallUusdc = cap ? BigInt(cap) : TELEGRAPH_TESTNET.maxCallUusdc;
  if (network === 'testnet') return { ...TELEGRAPH_TESTNET, maxCallUusdc };

  const { TELEGRAPH_NODE: node, TELEGRAPH_DIAMOND: diamond } = env;
  if (!node || !diamond) throw new TelegraphNotConfigured('Telegraph mainnet is not configured: set TELEGRAPH_NODE and TELEGRAPH_DIAMOND to the addresses Telegraph publishes at launch.');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(node) || node.includes('devnode')) throw new TelegraphNotConfigured('TELEGRAPH_NODE must be the https origin of Telegraph\'s mainnet node.');
  if (!/^0x[0-9a-fA-F]{40}$/.test(diamond)) throw new TelegraphNotConfigured('TELEGRAPH_DIAMOND must be an EVM address.');
  const escrowNetwork = env.TELEGRAPH_ESCROW_NETWORK ?? TELEGRAPH_MAINNET_DEFAULTS.escrow.network;
  if (!/^eip155:\d+$/.test(escrowNetwork) || TESTNET_CHAINS.has(escrowNetwork)) throw new TelegraphNotConfigured('TELEGRAPH_ESCROW_NETWORK must be a mainnet eip155 chain.');
  const usdc = env.TELEGRAPH_USDC ?? TELEGRAPH_MAINNET_DEFAULTS.escrow.usdc;
  if (!/^0x[0-9a-fA-F]{40}$/.test(usdc)) throw new TelegraphNotConfigured('TELEGRAPH_USDC must be an EVM address.');
  return {
    network: 'mainnet', node,
    escrow: { rail: TELEGRAPH_MAINNET_DEFAULTS.escrow.rail, network: escrowNetwork as Caip2, diamond, usdc },
    solana: { ...TELEGRAPH_MAINNET_DEFAULTS.solana },
    maxCallUusdc,
  };
}

export const escrowPolicy = (profile: TelegraphProfile): EscrowPolicy =>
  ({ node: profile.node, network: profile.escrow.network, diamond: profile.escrow.diamond, maxCallUusdc: profile.maxCallUusdc });
