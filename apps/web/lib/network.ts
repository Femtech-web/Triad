import { networkMode } from '@triad/core';

// The network this deployment runs on, fixed when it is built: TRIAD_NETWORK, handed to the browser by next.config so the
// server and the pages always agree.
export const NETWORK = networkMode(process.env.NEXT_PUBLIC_TRIAD_NETWORK);
export const TESTNET = NETWORK === 'testnet';
export const TOKEN = TESTNET ? 'test USDC' : 'USDC';
