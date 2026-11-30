// Plain words for what Triad's evidence holds, shared by the agents that write for people.
import { SELL_NETWORKS } from '@triad/core';
import type { Issued } from './client.js';

export const NETWORKS: Record<string, string> = Object.fromEntries(Object.values(SELL_NETWORKS).flat().map((n) => [n.network, n.chain === 'evm' ? `${n.name} (${n.network})` : n.name]));
export const VERDICT = { CLEAR: 'Release', HOLD: 'Hold', BLOCK: 'Stop' } as const;
export const ADVICE = { CLEAR: 'Proceed.', HOLD: 'Do not proceed yet.', BLOCK: 'Do not proceed.' } as const;
export const EFFECTS: Record<string, string> = { block: 'stops the decision', hold_callback: 'needs the trusted contact to confirm', hold_evidence: 'needs more evidence' };

const CHECKS: Record<string, string> = { registry: 'Company registry', sanctions: 'Sanctions', vat: 'Tax number', identity: 'Business identity', mail: 'Email security', document: 'Document', vessel: 'Vessel' };
const ROLES: Record<string, string> = { seller: 'the supplier', payee: 'the payee', consignee: 'the consignee', pickup_party: 'the new pickup party', sender_domain: 'the sender’s domain', vessel: 'the vessel', document: 'the document' };
const label = (checkId: string) => { const [check = '', role = ''] = checkId.split(':'); return `${CHECKS[check] ?? check} check on ${ROLES[role] ?? role}`; };

export function sources(issued: Issued) {
  return issued.evidence.outcomes.flatMap((o) => o.sources.map((s) => ({
    check: label(o.checkId), source: s.name, kind: s.kind, status: s.status, said: s.detail,
    receipt: s.purchase ? { receiptHash: s.purchase.receiptHash, signalHash: s.purchase.signalHash, amountUusdc: s.purchase.amountUusdc } : null,
  })));
}

export const usdc = (uusdc: number) => `$${(uusdc / 1e6).toFixed(2)}`;
export const bullets = (items: string[]) => items.length ? items.map((i) => `- ${i}`).join('\n') : '- None.';
export const list = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

export function evidenceLines(issued: Issued): string[] {
  return sources(issued).map((s) => `${s.check}: ${s.source} (${s.status}). ${s.said}${s.receipt ? ` Receipt ${s.receipt.receiptHash?.slice(0, 12) ?? 'unnamed'}…, ${usdc(Number(s.receipt.amountUusdc))}.` : ''}`);
}
