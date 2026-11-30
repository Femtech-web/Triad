import 'server-only';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import type { PaymentPayload, PaymentRequirements } from '@x402/core/types';
import { ExactEvmScheme } from '@x402/evm/exact/server';
import { ExactSvmScheme } from '@x402/svm/exact/server';

// Triad sells its decisions to agents the way it buys Telegraph's answers: per call, over x402. A check costs $0.05 in
// test USDC on Solana devnet or Monad testnet, whichever the buyer pays with. Each network settles through its own public
// facilitator into Triad's own wallet there: the Solana operator, or the EVM operator that pays Telegraph. A payment is
// verified before the work and settled only after a decision was made.

const SOLANA = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1' as const;
const MONAD = 'eip155:10143' as const;
// Monad testnet USDC is not in @x402/evm's asset table; its EIP-712 domain is "USDC", version 2.
const MONAD_USDC = '0x534b2f3A21130d7a60830c2Df862319e593943A3';
export const PRICE = '$0.05';
const FACILITATOR = process.env.TRIAD_X402_FACILITATOR ?? 'https://x402.org/facilitator';
const MONAD_FACILITATOR = process.env.TRIAD_MONAD_FACILITATOR ?? 'https://x402-facilitator.molandak.org';
export const PAY_TO = process.env.TRIAD_X402_PAY_TO ?? 'ATxmzqGTLjHXJo1gCVCgNxUUNyDU1yaLLYHRPCy1BvN4';
export const MONAD_PAY_TO = process.env.TRIAD_MONAD_PAY_TO ?? '0xb545a45454754d5c8687231B52704cc689D2739d';

function monadScheme(): ExactEvmScheme {
  const scheme = new ExactEvmScheme();
  scheme.registerMoneyParser(async (amount, network) => network === MONAD
    ? { amount: Math.round(Number(amount) * 1_000_000).toString(), asset: MONAD_USDC, extra: { name: 'USDC', version: '2' } }
    : null);
  return scheme;
}

let server: Promise<x402ResourceServer> | null = null;
function resourceServer(): Promise<x402ResourceServer> {
  server ??= (async () => {
    const s = new x402ResourceServer([new HTTPFacilitatorClient({ url: FACILITATOR }), new HTTPFacilitatorClient({ url: MONAD_FACILITATOR })])
      .register(SOLANA, new ExactSvmScheme()).register(MONAD, monadScheme());
    await s.initialize();
    return s;
  })().catch((error: Error) => { server = null; throw error; });
  return server;
}

const OFFERS = [
  { scheme: 'exact', payTo: PAY_TO, price: PRICE, network: SOLANA, maxTimeoutSeconds: 300 },
  { scheme: 'exact', payTo: MONAD_PAY_TO, price: PRICE, network: MONAD, maxTimeoutSeconds: 300 },
];

// A network whose facilitator could not be reached drops out of the offer instead of taking the other one down.
async function requirements(): Promise<PaymentRequirements[]> {
  const s = await resourceServer();
  const built = await Promise.allSettled(OFFERS.map((offer) => s.buildPaymentRequirementsFromOptions([offer], {})));
  return built.flatMap((b) => b.status === 'fulfilled' ? b.value : []);
}

export async function paymentRequired(url: string, error?: string): Promise<Response> {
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
