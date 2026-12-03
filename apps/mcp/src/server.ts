#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { networkMode } from '@triad/core';
import { createTriadClient, verifyEvidenceFile } from './client.js';
import { screenInput, verifyWork } from './verifier.js';

// Triad for agents over MCP (stdio). An agent about to pay a supplier, or release cargo, on a changed instruction asks
// check_payment_change first; if Triad holds for a callback, a person makes the call and the agent records the answer.
//   TRIAD_URL           the Triad app (default: the live testnet deployment)
//   TRIAD_NETWORK       testnet (default) or mainnet: where the payer pays, matching the Triad app it calls
//   TRIAD_PAYER_KEYFILE optional payer for $0.05 a check once the free allowance is used: a Solana keypair, or an EVM
//                       key file ({ "private_key": "0x..." }) for Monad, holding USDC on TRIAD_NETWORK
//   OPENROUTER_API_KEY  for verify_agent_work, which reads an agent's answer with Tencent Hunyuan

const client = createTriadClient({
  baseUrl: (process.env.TRIAD_URL ?? 'https://triad-five-steel.vercel.app').replace(/\/$/, ''),
  ...(process.env.TRIAD_PAYER_KEYFILE ? { payerKeyFile: process.env.TRIAD_PAYER_KEYFILE } : {}),
  ...(process.env.SOLANA_RPC_URL ? { rpcUrl: process.env.SOLANA_RPC_URL } : {}),
  network: networkMode(process.env.TRIAD_NETWORK),
});
const server = new McpServer({ name: 'triad', version: '0.1.0' });
const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });

const iso = z.string().length(2).describe('ISO 3166-1 alpha-2 country code, such as CH');
server.registerTool('check_payment_change', {
  title: 'Check a payment or cargo change before acting on it',
  description: 'Give Triad who you pay (as you had it before the email) and the email asking for a change. It checks the sender, buys independent checks through Telegraph, and returns CLEAR, HOLD or BLOCK with plain next steps and a signed evidence file. Never pay or release on HOLD or BLOCK.',
  inputSchema: {
    supplier: z.object({ legalName: z.string(), country: iso, domain: z.string().describe('the supplier\'s real website domain'), registrationId: z.string().optional() }),
    account: z.object({ holder: z.string(), number: z.string().describe('the account you pay today: number or IBAN') }),
    contact: z.object({ name: z.string(), email: z.string(), phone: z.string().optional().describe('international format; Triad will tell you to call it') }),
    email: z.object({ fromName: z.string(), from: z.string(), replyTo: z.string().optional(), message: z.string() }),
    change: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('none') }),
      z.object({ kind: z.literal('payout'), holder: z.string(), number: z.string() }),
      z.object({ kind: z.literal('pickup'), legalName: z.string(), country: iso }),
    ]),
  },
}, async (input) => {
  const a = await client.check(input);
  return json({ decision: a.decision, headline: a.headline, nextSteps: a.nextSteps, needs: a.needs, callbackTarget: a.callbackTarget,
    rules: a.rules, paidChecks: a.paidChecks, evidence_sha256: a.evidence_sha256, signedBy: a.attestation?.signer ?? null, billing: a.billing });
});

server.registerTool('record_callback_answer', {
  title: 'Record what the trusted contact said',
  description: 'After a HOLD that needs a callback, a person calls the contact on record (never a number from the email) and asks whether they sent the change. Record their answer; Triad decides again on the same evidence, buying nothing.',
  inputSchema: { evidence_sha256: z.string(), outcome: z.enum(['confirmed', 'denied']) },
}, async ({ evidence_sha256, outcome }) => {
  const issued = await client.recordCallback(evidence_sha256, outcome);
  return json({ decision: issued.evidence.decision.decision, needs: issued.evidence.decision.needs, evidence_sha256: issued.evidence_sha256 });
});

server.registerTool('share_decision', {
  title: 'Publish a decision\'s evidence file',
  description: 'Publishes the full evidence file of a decision made in this session under a permalink. Only do this when the person you act for agrees: it contains the supplier and account details.',
  inputSchema: { evidence_sha256: z.string() },
}, async ({ evidence_sha256 }) => json({ permalink: await client.share(evidence_sha256) }));

server.registerTool('verify_evidence', {
  title: 'Verify a Triad evidence file',
  description: 'Recomputes the file\'s SHA-256 from its canonical bytes, checks every paid answer has a receipt, and recovers who signed it. Trusts nothing from Triad.',
  inputSchema: { file: z.string().describe('the evidence file as JSON text: { evidence_sha256, evidence, attestation }') },
}, async ({ file }) => json(await verifyEvidenceFile(JSON.parse(file))));

server.registerTool('verify_agent_work', {
  title: 'Verify an agent\'s work independently',
  description: 'For an enterprise agent built on Tencent Hunyuan or Cloud ADP: give the task it was set, what a complete answer must contain, the companies the task is about, and its answer. Hunyuan lists the answer\'s claims, quoting it, and which requirements it meets; Triad buys its own registry and sanctions evidence for each company through Telegraph and judges every claim with fixed rules. Returns fulfilled, incomplete or incorrect, with reasons, corrections and evidence hashes. Each company screened is priced like a check.',
  inputSchema: {
    task: z.string(), requirements: z.array(z.string()).min(1).max(10),
    companies: z.array(z.object({ legalName: z.string(), country: iso, domain: z.string().describe('the company\'s website domain') })).min(1).max(5),
    answer: z.string().describe('the agent\'s answer, as the people acting on it see it'),
    records: z.string().optional().describe('the records the agent was given, as JSON text; amounts, dates and references in the answer are checked against them'),
    tools: z.array(z.string()).optional().describe('what the agent could use; [] when it had none, so claims of checks it could not have run are caught'),
  },
}, async ({ task, requirements, companies, answer, records, tools }) => {
  const v = await verifyWork({ task, requirements, companies, ...(records ? { records: JSON.parse(records) } : {}), ...(tools ? { tools } : {}), output: answer }, (c) => client.screen(screenInput(c)));
  return json({
    verdict: v.verdict, reasons: v.reasons, corrections: v.corrections, requirements: v.requirements,
    claims: v.claims.map(({ quote, company, topic, result, basis, evidence_sha256 }) => ({ quote, company, topic, result, basis, evidence_sha256 })),
    obtained: v.obtained.map((o) => ({ company: o.company, screening: o.screening, evidence_sha256: o.screened.evidence_sha256, billing: o.screened.billing })),
  });
});

server.registerTool('assess_cargo_claim', {
  title: 'Decide a marine cargo claim on evidence',
  description: 'Give the cargo policy and the claim as stated: claimant, date and port of the loss, cause, amount and the vessel carrying the cargo. Triad screens the claimant and the vessel through Telegraph and OFAC\'s list, reads the weather recorded there for a heavy-weather claim, checks the survey report, and returns PAY, REFER or DENY with the rules that decided it and a signed record. Priced like a check.',
  inputSchema: { claim: z.string().describe('the claim as JSON text: { id, policy: { number, insured, cargo, sumInsuredUsd, deductibleUsd, period, vessel, perils }, claim: { claimant, lossDate, lossPlace, cause, amountUsd, vessel, summary }, survey? }; see apps/mcp/examples/claims.json') },
}, async ({ claim }) => {
  const a = await client.claim(JSON.parse(claim));
  return json({ decision: a.decision, payableUsd: a.payableUsd, rules: a.rules, facts: a.facts, unknowns: a.unknowns, paidChecks: a.paidChecks,
    record_sha256: a.record_sha256, signedBy: a.attestation?.signer ?? null, billing: a.billing });
});

await server.connect(new StdioServerTransport());
