import { readFile } from 'node:fs/promises';
import { createKeyPairSignerFromBytes } from '@solana/kit';
import { x402Client, x402HTTPClient } from '@x402/core/client';
import { toClientEvmSigner } from '@x402/evm';
import { ExactEvmScheme } from '@x402/evm/exact/client';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { recoverMessageAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { SELL_NETWORKS } from '@triad/core';
import type { CheckOutcome, CheckRequest, Claim, ClaimDecision, NetworkMode, WeatherRecord } from '@triad/core';
import { attestationMessage, contentProblems, evidenceHashWeb } from '@triad/evidence/canonical';
import type { Attestation, EvidenceFile } from '@triad/evidence/canonical';

// Triad's HTTP API for agents, with x402 payment when the free allowance runs out. Decisions are kept in memory by
// hash so the trusted contact's answer can be recorded against them later in the session.

export const ISSUER = '0xE107c20e529d13b8ac6E1Bad05224664dc912dCf';
const MAX_PAYMENT_UUSDC = 100_000n;

export interface Issued { evidence: EvidenceFile; evidence_sha256: string; seal?: string; attestation?: Attestation | null }
export interface ScreenAnswer extends Issued {
  decision: 'CLEAR' | 'HOLD' | 'BLOCK';
  screening: { sanctions: 'match' | 'clear' | 'unknown'; lists: string | null; registry: 'active' | 'inactive' | 'other_entity' | 'unknown' };
  findings: { rule: string; effect: string; text: string }[]; facts: string[]; unknowns: string[]; paidChecks: number; billing: Record<string, unknown>;
}
export interface CheckAnswer extends Issued {
  decision: 'CLEAR' | 'HOLD' | 'BLOCK'; headline: string; nextSteps: string[]; needs: string[];
  rules: { rule: string; effect: string; text: string }[]; callbackTarget: { name: string; channel: string; address: string } | null;
  paidChecks: number; billing: Record<string, unknown>;
}

export interface ClaimAnswer {
  decision: ClaimDecision['decision']; payableUsd: number; rules: ClaimDecision['hits']; facts: string[]; unknowns: string[]; paidChecks: number;
  record: { claim: Claim; plan: CheckRequest[]; outcomes: CheckOutcome[]; weather: WeatherRecord | null; decision: ClaimDecision; cost: { purchases: number; telegraphUusdc: string }; decidedAt: string; network: string };
  record_sha256: string; attestation: Attestation | null; billing: Record<string, unknown>;
}

export interface TriadClientOptions { baseUrl: string; payerKeyFile?: string; rpcUrl?: string; network?: NetworkMode }

export function createTriadClient({ baseUrl, payerKeyFile, rpcUrl, network: mode = 'testnet' }: TriadClientOptions) {
  const decisions = new Map<string, Issued>();
  let payer: Promise<{ client: x402Client; http: x402HTTPClient }> | null = null;

  // The key decides the chain: a Solana keypair (a JSON byte array) pays on Solana, an EVM key file
  // ({ "private_key": "0x..." }) pays on Monad; the network (devnet and testnet, or mainnet) is the client's.
  const loadPayer = () => {
    if (!payerKeyFile) return null;
    payer ??= (async () => {
      const key = JSON.parse(await readFile(payerKeyFile, 'utf8')) as number[] | { private_key: `0x${string}` };
      const on = SELL_NETWORKS[mode].find((n) => n.chain === (Array.isArray(key) ? 'solana' : 'evm'))!;
      const network = on.network as `${string}:${string}`;
      const asset = on.asset;
      const scheme = Array.isArray(key)
        ? new ExactSvmScheme(await createKeyPairSignerFromBytes(new Uint8Array(key)), rpcUrl ? { rpcUrl } : {})
        : new ExactEvmScheme(toClientEvmSigner(privateKeyToAccount(key.private_key)));
      const client = x402Client.fromConfig({
        schemes: [{ network, client: scheme }],
        spendControls: { allowedAssets: [{ network, asset, maxAmountPerPayment: MAX_PAYMENT_UUSDC.toString() }] },
      });
      return { client, http: new x402HTTPClient(client) };
    })();
    return payer;
  };

  async function post<T>(path: string, body: unknown, headers: Record<string, string> = {}): Promise<{ status: number; data: T; response: Response }> {
    const response = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() as T, response };
  }

  const remember = (issued: Issued) => { decisions.set(issued.evidence_sha256.toLowerCase(), issued); return issued; };
  const latest = (hash: string) => {
    const found = decisions.get(hash.toLowerCase());
    if (!found) throw new Error('No decision with that hash in this session. Run check_payment_change first.');
    return found;
  };

  // payUpFront skips the free allowance: a request carrying no valid payment is answered with the 402 terms.
  async function pay<T>(path: string, input: unknown, payUpFront: boolean): Promise<T> {
    let reply = await post<T & { error?: string }>(path, input, payUpFront ? { 'payment-signature': 'terms' } : {});
    if (reply.status === 402) {
      const pay = loadPayer();
      if (!pay) throw new Error(`The free allowance is used and no payer is configured: ${(reply.data as { error?: string }).error ?? 'payment required'}. Set TRIAD_PAYER_KEYFILE to a Solana keypair or an EVM key file holding USDC on ${SELL_NETWORKS[mode].map((n) => n.name).join(' or ')}.`);
      const { client, http } = await pay;
      const required = JSON.parse(Buffer.from(reply.response.headers.get('payment-required') ?? '', 'base64').toString('utf8')) as Parameters<typeof client.createPaymentPayload>[0];
      const payload = await client.createPaymentPayload(required);
      reply = await post<T & { error?: string }>(path, input, http.encodePaymentSignatureHeader(payload));
    }
    if (reply.status >= 400) throw new Error(reply.data.error ?? `Triad answered HTTP ${reply.status}.`);
    return reply.data;
  }
  const paid = async <T extends Issued>(path: string, input: unknown, payUpFront: boolean): Promise<T> => { const answer = await pay<T>(path, input, payUpFront); remember(answer); return answer; };

  return {
    check: (input: unknown, { payUpFront = false } = {}): Promise<CheckAnswer> => paid<CheckAnswer>('/api/v1/check', input, payUpFront),

    // A scheduled screening of a supplier on record: registry and sanctions, with nothing changed.
    screen: (input: unknown, { payUpFront = false } = {}): Promise<ScreenAnswer> => paid<ScreenAnswer>('/api/v1/screen', input, payUpFront),

    // A marine cargo claim under its policy: PAY, REFER or DENY, with the signed record.
    claim: (input: unknown, { payUpFront = false } = {}): Promise<ClaimAnswer> => pay<ClaimAnswer>('/api/v1/claim', input, payUpFront),

    // Buys again only the required checks that came back unavailable or unreadable; Triad pays for these itself.
    async retryMissing(hash: string): Promise<Issued> {
      const reply = await post<Issued & { error?: string }>('/api/retry', latest(hash));
      if (reply.status >= 400) throw new Error(reply.data.error ?? `Triad answered HTTP ${reply.status}.`);
      return remember(reply.data);
    },

    async recordCallback(hash: string, outcome: 'confirmed' | 'denied'): Promise<Issued> {
      const reply = await post<Issued & { error?: string }>('/api/callback', { ...latest(hash), outcome });
      if (reply.status >= 400) throw new Error(reply.data.error ?? `Triad answered HTTP ${reply.status}.`);
      return remember(reply.data);
    },

    async share(hash: string): Promise<string> {
      const reply = await post<{ permalink?: string; error?: string }>('/api/share', latest(hash));
      if (reply.status >= 400 || !reply.data.permalink) throw new Error(reply.data.error ?? `Triad answered HTTP ${reply.status}.`);
      return `${baseUrl}${reply.data.permalink}`;
    },
  };
}

// Checks an evidence file without trusting Triad: the canonical hash, the receipts, and who signed it.
export async function verifyEvidenceFile(file: { evidence_sha256?: string; evidence?: EvidenceFile; attestation?: Attestation | null }) {
  if (!file.evidence) throw new Error('This is not a Triad evidence file.');
  const hash = await evidenceHashWeb(file.evidence);
  const problems = contentProblems(file.evidence);
  let signedBy: string | null = null;
  if (file.attestation) {
    try { signedBy = await recoverMessageAddress({ message: attestationMessage(hash), signature: file.attestation.signature }); } catch { signedBy = null; }
  }
  return {
    hash, hashMatches: !file.evidence_sha256 || file.evidence_sha256.toLowerCase() === hash, problems,
    signedByTriad: signedBy?.toLowerCase() === ISSUER.toLowerCase(), signedBy, decision: file.evidence.decision.decision,
  };
}
