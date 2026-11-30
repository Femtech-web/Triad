// Which network Triad runs on. One switch, TRIAD_NETWORK, picks it for every part: what Telegraph is paid with, where
// agents pay Triad, and where escrows are released. A value that is neither "testnet" nor "mainnet" is refused, never
// guessed.

export const NETWORK_MODES = ['testnet', 'mainnet'] as const;
export type NetworkMode = typeof NETWORK_MODES[number];

export function networkMode(value: string | undefined): NetworkMode {
  if (value === undefined || value === '' || value === 'testnet') return 'testnet';
  if (value === 'mainnet') return 'mainnet';
  throw new Error(`TRIAD_NETWORK must be "testnet" or "mainnet", not "${value}".`);
}

// Where agents pay Triad over x402 on each network: the chain, its USDC and a public facilitator that settles it there.
// Every entry was checked against the facilitator's /supported list and the token contract on 30 Nov 2026.
export interface SellNetwork { name: string; chain: 'evm' | 'solana'; network: string; asset: string; facilitator: string; explorer: string }
export const SELL_NETWORKS: Record<NetworkMode, SellNetwork[]> = {
  testnet: [
    { name: 'Solana devnet', chain: 'solana', network: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1', asset: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', facilitator: 'https://x402.org/facilitator', explorer: 'https://explorer.solana.com/tx/{tx}?cluster=devnet' },
    { name: 'Monad testnet', chain: 'evm', network: 'eip155:10143', asset: '0x534b2f3A21130d7a60830c2Df862319e593943A3', facilitator: 'https://x402-facilitator.molandak.org', explorer: 'https://testnet.monadscan.com/tx/{tx}' },
  ],
  mainnet: [
    { name: 'Solana', chain: 'solana', network: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', asset: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', facilitator: 'https://facilitator.payai.network', explorer: 'https://explorer.solana.com/tx/{tx}' },
    { name: 'Monad', chain: 'evm', network: 'eip155:143', asset: '0x754704Bc059F8C67012fEd69BC8A327a5aafb603', facilitator: 'https://x402-facilitator.molandak.org', explorer: 'https://monadscan.com/tx/{tx}' },
  ],
};

export const sellNetwork = (network: string): (SellNetwork & { mode: NetworkMode }) | null => {
  for (const mode of NETWORK_MODES) {
    const found = SELL_NETWORKS[mode].find((n) => n.network === network);
    if (found) return { ...found, mode };
  }
  return null;
};
