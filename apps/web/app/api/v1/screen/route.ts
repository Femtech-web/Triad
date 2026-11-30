import { screening } from '@triad/core';
import { ConsoleError, runScreen } from '@/lib/server/console';
import { allow, clientOf, LiveUnavailable } from '@/lib/server/runtime';
import { paymentRequired, PRICE, settle, verify } from '@/lib/server/sell';

export const runtime = 'nodejs';
export const maxDuration = 180;

const FREE_PER_DAY = 5;

// Screens a supplier already on record: registry and sanctions bought through Telegraph, decided by Triad's rules, with
// the signed evidence. Priced and paid like a check: a free allowance, then $0.05 over x402 on Solana devnet or Monad
// testnet, settled only when a decision was made.
export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return Response.json({ error: 'The request is not valid JSON.' }, { status: 400 }); }
  const header = request.headers.get('payment-signature');
  const payment = header ? await verify(header) : null;
  if (payment && 'error' in payment) return paymentRequired(request.url, payment.error);
  if (!payment && !allow('agent-free', clientOf(request), FREE_PER_DAY, 86_400_000)) return paymentRequired(request.url, `The free allowance (${FREE_PER_DAY} a day) is used; each further screening costs ${PRICE}.`);
  if (!allow('agent', clientOf(request), 30)) return Response.json({ error: 'At most 30 checks an hour from one address.' }, { status: 429 });

  try {
    const issued = await runScreen(body);
    const d = issued.evidence.decision;
    const answer = {
      decision: d.decision, screening: screening(issued.evidence.outcomes), findings: d.hits.map((h) => ({ rule: h.rule, effect: h.effect, text: h.text })),
      facts: d.facts, unknowns: d.unknowns, paidChecks: issued.evidence.cost.purchases, ...issued,
    };
    if (!payment) return Response.json({ ...answer, billing: { free: true, price: PRICE } });
    const settled = await settle(payment);
    if ('error' in settled) return Response.json({ ...answer, billing: { free: false, settled: false, error: settled.error } }, { status: 502 });
    return Response.json({ ...answer, billing: { free: false, settled: true, network: settled.network, amountUusdc: payment.requirement.amount, payer: payment.payer, transaction: settled.transaction } }, { headers: { 'PAYMENT-RESPONSE': settled.header } });
  } catch (error) {
    const status = error instanceof ConsoleError ? error.status : error instanceof LiveUnavailable ? 503 : 502;
    return Response.json({ error: error instanceof Error ? error.message.split('\n')[0] : 'The screening failed.', charged: false }, { status });
  }
}
