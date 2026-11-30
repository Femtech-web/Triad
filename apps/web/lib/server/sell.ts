import 'server-only';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import type { PaymentPayload, PaymentRequirements } from '@x402/core/types';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { ExactSvmScheme } from '@x402/svm/exact/server';
import { SELL_NETWORKS } from '@triad/core';
import type { SellNetwork } from '@triad/core';
import { NETWORK, TESTNET } from '../network';

// Triad sells its decisions to agents the way it buys Telegraph's answers: per call, over x402. A check costs $0.05 in
// USDC on Solana or Monad (devnet and testnet on testnet), whichever the buyer pays with. Each network settles through
// its own public facilitator into Triad's own wallet there: the Solana operator, or the EVM operator that pays
// Telegraph. A payment is verified before the work and settled only after a decision was made. On mainnet the receiving
// wallets must be set explicitly; a network without one is not offered.

export const PRICE = process.env.TRIAD_PRICE ?? '$0.05';
// Free checks a day per address. Each one buys real intelligence on mainnet, so there they start at none.
export const FREE_PER_DAY = Number(process.env.TRIAD_FREE_PER_DAY ?? (TESTNET ? 5 : 0));
export const priceNote = (what: string) => FREE_PER_DAY ? `The free allowance (${FREE_PER_DAY} a day) is used; each further ${what} costs ${PRICE}.` : `Each ${what} costs ${PRICE}.`;
const [SOLANA, MONAD] = SELL_NETWORKS[NETWORK] as [SellNetwork, SellNetwork];
const FACILITATOR = process.env.TRIAD_X402_FACILITATOR ?? SOLANA.facilitator;
const MONAD_FACILITATOR = process.env.TRIAD_MONAD_FACILITATOR ?? MONAD.facilitator;
export const PAY_TO = process.env.TRIAD_X402_PAY_TO ?? (TESTNET ? 'ATxmzqGTLjHXJo1gCVCgNxUUNyDU1yaLLYHRPCy1BvN4' : null);
export const MONAD_PAY_TO = process.env.TRIAD_MONAD_PAY_TO ?? (TESTNET ? '0xb545a45454754d5c8687231B52704cc689D2739d' : null);
const network = (n: SellNetwork) => n.network as `${string}:${string}`;

// Monad's USDC is named "USDC", EIP-712 version 2, on both networks; pinned here so the asset never depends on a table.
function monadScheme(): ExactEvmScheme {
  const scheme = new ExactEvmScheme();
  scheme.registerMoneyParser(async (amount, n) => n === MONAD.network
    ? { amount: Math.round(Number(amount) * 1_000_000).toString(), asset: MONAD.asset, extra: { name: 'USDC', version: '2' } }
    : null);
  return scheme;
}

let server: Promise<x402ResourceServer> | null = null;
function resourceServer(): Promise<x402ResourceServer> {
  server ??= (async () => {
    const s = new x402ResourceServer([new HTTPFacilitatorClient({ url: FACILITATOR }), new HTTPFacilitatorClient({ url: MONAD_FACILITATOR })])
      .register(network(SOLANA), new ExactSvmScheme()).register(network(MONAD), monadScheme());
    await s.initialize();
    return s;
  })().catch((error: Error) => { server = null; throw error; });
  return server;
}

const OFFERS = [
  ...(PAY_TO ? [{ scheme: 'exact', payTo: PAY_TO, price: PRICE, network: network(SOLANA), maxTimeoutSeconds: 300 }] : []),
  ...(MONAD_PAY_TO ? [{ scheme: 'exact', payTo: MONAD_PAY_TO, price: PRICE, network: network(MONAD), maxTimeoutSeconds: 300 }] : []),
];
export const selling = OFFERS.length > 0;

// A network whose facilitator could not be reached drops out of the offer instead of taking the other one down.
async function requirements(): Promise<PaymentRequirements[]> {
  const s = await resourceServer();
  const built = await Promise.allSettled(OFFERS.map((offer) => s.buildPaymentRequirementsFromOptions([offer], {})));
  return built.flatMap((b) => b.status === 'fulfilled' ? b.value : []);
}

export async function paymentRequired(url: string, error?: string): Promise<Response> {
  if (!selling) return Response.json({ error: 'Paid checks are not set up on this deployment.' }, { status: 503 });
  const s = await resourceServer();
  const required = await s.createPaymentRequiredResponse(await requirements(), { url, description: 'One Triad payment check: a decision, its evidence file and its next steps', mimeType: 'application/json' }, error);
  return Response.json(required, { status: 402, headers: { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(required) } });
}

export interface VerifiedPayment { payload: PaymentPayload; requirement: PaymentRequirements; payer: string | null }

export async function verify(header: string): Promise<VerifiedPayment | { error: string }> {
  let payload: PaymentPayload;
  try { payload = decodePaymentSignatureHeader(header); } catch { return { error: 'The payment header is not a valid x402 payment.' }; }
  const s = await resourceServer();
  const requirement = s.findMatchingRequirements(await requirements(), payload);
  if (!requirement) return { error: 'The payment does not match what this endpoint accepts.' };
  const result = await s.verifyPayment(payload, requirement).catch(refusal);
  return result.isValid ? { payload, requirement, payer: result.payer ?? null } : { error: `The payment was not accepted: ${result.invalidReason ?? 'invalid'}.` };
}

// Some facilitators answer a refused payment with HTTP 400, which the client raises as an error carrying the reason.
function refusal(error: unknown): { isValid: false; success: false; invalidReason: string; errorReason: string; payer?: undefined } {
  const { invalidReason, errorReason } = error as { invalidReason?: string; errorReason?: string };
  const reason = invalidReason ?? errorReason ?? (error instanceof Error ? error.message : 'unknown');
  return { isValid: false, success: false, invalidReason: reason, errorReason: reason };
}

export async function settle(payment: VerifiedPayment): Promise<{ header: string; transaction: string | null; network: string } | { error: string }> {
  const result = await (await resourceServer()).settlePayment(payment.payload, payment.requirement).catch(refusal);
  return result.success
    ? { header: encodePaymentResponseHeader(result), transaction: result.transaction ?? null, network: payment.requirement.network }
    : { error: `Settlement failed: ${result.errorReason ?? 'unknown'}.` };
}
