import type { Address, Chain } from 'viem';
import { mainnet, sepolia } from 'viem/chains';
import type { NetworkMode, Rail } from '@triad/core';

// Where Triad's own escrows live on each network: the EVM ShipmentEscrow and the Solana triad_escrow program, the USDC
// they lock, and where to read them. A rail's deployment is recorded in deployments/<rail>.json. Each network has its
// own RPC variable, so a testnet endpoint is never used for mainnet by accident.

export interface EvmRail { rail: Rail; chain: Chain; rpc: string; usdc: Address; explorer: (tx: string) => string }
export interface SolanaRail { rail: Rail; cluster: 'devnet' | 'mainnet-beta'; genesis: string; rpc: string; usdcMint: string; explorer: (signature: string) => string }
export interface ReleaseRails { network: NetworkMode; evm: EvmRail; solana: SolanaRail }

type Env = Record<string, string | undefined>;

export function releaseRails(network: NetworkMode, env: Env = process.env): ReleaseRails {
  if (network === 'testnet') return {
    network,
    evm: { rail: 'sepolia', chain: sepolia, rpc: env.SEPOLIA_RPC_URL ?? 'https://ethereum-sepolia-rpc.publicnode.com', usdc: '0xcc194e1a843B658526D0D5C431f670028582Ae17', explorer: (tx) => `https://sepolia.etherscan.io/tx/${tx}` },
    solana: { rail: 'solana-devnet', cluster: 'devnet', genesis: 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1', rpc: env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', usdcMint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', explorer: (s) => `https://explorer.solana.com/tx/${s}?cluster=devnet` },
  };
  return {
    network,
    evm: { rail: 'ethereum', chain: mainnet, rpc: env.ETHEREUM_RPC_URL ?? 'https://ethereum-rpc.publicnode.com', usdc: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', explorer: (tx) => `https://etherscan.io/tx/${tx}` },
    solana: { rail: 'solana', cluster: 'mainnet-beta', genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', rpc: env.SOLANA_MAINNET_RPC_URL ?? 'https://api.mainnet-beta.solana.com', usdcMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', explorer: (s) => `https://explorer.solana.com/tx/${s}` },
  };
}
