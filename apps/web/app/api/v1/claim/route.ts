import { ConsoleError } from '@/lib/server/console';
import { runClaim } from '@/lib/server/claims';
import { allow, clientOf, LiveUnavailable } from '@/lib/server/runtime';
import { FREE_PER_DAY, paymentRequired, PRICE, priceNote, settle, verify } from '@/lib/server/sell';

export const runtime = 'nodejs';
export const maxDuration = 180;

// Marine cargo claims for insurers' and brokers' agents: a claim under its policy in, PAY, REFER or DENY out, with the
// rules that decided it and the signed record. Priced and allowed like a check.
export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: 'The request is not valid JSON.' }, { status: 400 }); }
  const header = request.headers.get('payment-signature');
  const payment = header ? await verify(header) : null;
  if (payment && 'error' in payment) return paymentRequired(request.url, payment.error);
  if (!payment && !allow('agent-free', clientOf(request), FREE_PER_DAY, 86_400_000)) return paymentRequired(request.url, priceNote('claim'));
  if (!allow('agent', clientOf(request), 30)) return Response.json({ error: 'At most 30 requests an hour from one address.' }, { status: 429 });

  try {
    const issued = await runClaim(body);
    const { decision } = issued.record;
    const answer = {
      decision: decision.decision, payableUsd: decision.payableUsd, rules: decision.hits, facts: decision.facts, unknowns: decision.unknowns,
      paidChecks: issued.record.cost.purchases, ...issued,
    };
    if (!payment) return Response.json({ ...answer, billing: { free: true, price: PRICE } });
    const settled = await settle(payment);
    if ('error' in settled) return Response.json({ ...answer, billing: { free: false, settled: false, error: settled.error } }, { status: 502 });
    return Response.json({ ...answer, billing: { free: false, settled: true, network: settled.network, amountUusdc: payment.requirement.amount, payer: payment.payer, transaction: settled.transaction } }, { headers: { 'PAYMENT-RESPONSE': settled.header } });
  } catch (error) {
    const status = error instanceof ConsoleError ? error.status : error instanceof LiveUnavailable ? 503 : 502;
    return Response.json({ error: error instanceof Error ? error.message.split('\n')[0] : 'The claim failed.', charged: false }, { status });
  }
}
