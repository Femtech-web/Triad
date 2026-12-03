// Security operations for a trade-payments team, powered by Tencent Hunyuan. Each alert is investigated through Telegraph,
// paid per answer over x402 on Solana devnet: a suspicious domain's mail records, URL verdict and certificate; a CVE's
// severity from two sources. Triad adds what it knows: which supplier a domain imitates and which payments to it are
// pending; which systems run an affected version (OSV) and whether the flaw is exploited (CISA KEV). Fixed rules set each
// alert's priority and response; Hunyuan writes the incident report and never changes a priority.
//   OPENROUTER_API_KEY=... TELEGRAPH_DNS=google node --import tsx src/security.ts [alerts.json]
import '@triad/intel/dns';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { createKeyPairSignerFromBytes } from '@solana/kit';
import { compareDomains } from '@triad/core';
import type { DomainRelation } from '@triad/core';
import { createX402SolanaTelegraphClient } from '@triad/intel';
import type { Delivery } from '@triad/intel';
import { releaseRails } from '@triad/settle';
import { askHunyuan } from './hunyuan.js';
import { bullets, list, usdc } from './plain.js';

interface Supplier { legalName: string; domain: string; phone: string }
interface Pending { supplier: string; reference: string; amountUsd: number; due: string }
interface System { name: string; installed?: string[]; packages?: Record<string, string> }
type Alert = { id: string; seen: string } & ({ kind: 'domain'; domain: string } | { kind: 'cve'; cve: string });
interface Desk { note: string; suppliers: Supplier[]; pending: Pending[]; systems: System[]; alerts: Alert[] }
interface Answer { intent: string; params: Record<string, string>; miner: string | null; fields: Record<string, unknown>; receipt: string | null; amountUusdc: string; reason?: string }
type Priority = 'CRITICAL' | 'HIGH' | 'LOW' | 'NONE';
interface Finding { alert: Alert; priority: Priority; why: string[]; affected: string[]; response: string[]; answers: Answer[]; official: Record<string, unknown> }

const ROOT = resolve(import.meta.dirname, '../../..');
const KEV = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const OSV = 'https://api.osv.dev/v1/query';

const keyFile = join(ROOT, '.secrets/solana-operator.json');
if (((await lstat(keyFile)).mode & 0o077) !== 0) throw new Error('solana-operator.json must be readable only by its owner.');
const telegraph = createX402SolanaTelegraphClient({
  signer: await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(await readFile(keyFile, 'utf8')) as number[])),
  rpcUrl: releaseRails('testnet').solana.rpc, maxTotalUusdc: 300_000n,
});
const read = (d: Delivery) => Object.fromEntries(Object.entries(d.body.result ?? {}).filter(([k]) => (d.body.field_status?.[k] ?? 'ok') === 'ok'));
async function ask(intent: string, params: Record<string, string>): Promise<Answer> {
  const r = await telegraph.ask(intent, params, { signal: AbortSignal.timeout(90_000) });
  if (r.status !== 'delivered') return { intent, params, miner: null, fields: {}, receipt: null, amountUusdc: '0', reason: r.reason.slice(0, 160) };
  const p = r.delivery.purchase;
  return { intent, params, miner: r.delivery.minerName?.split(' — ')[0] ?? `Miner ${p.minerId}`, fields: read(r.delivery), receipt: p.settlementTx ?? p.receiptHash, amountUusdc: p.amountUusdc };
}

// Semantic versions compared numerically, prerelease tags ignored.
const cmp = (a: string, b: string) => { const x = a.split(/[.-]/).map(Number), y = b.split(/[.-]/).map(Number); for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0); return 0; };
interface OsvVuln { id: string; aliases?: string[]; related?: string[]; details?: string; affected?: { package?: { name: string }; ranges?: { type: string; events: Record<string, string>[] }[] }[] }
async function osv(name: string, version: string): Promise<OsvVuln[]> {
  const r = await fetch(OSV, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ package: { name, ecosystem: 'npm' }, version }), signal: AbortSignal.timeout(20_000) });
  return ((await r.json()) as { vulns?: OsvVuln[] }).vulns ?? [];
}
// Fixed releases after the installed one, from the advisories' semver ranges.
const fixes = (vs: OsvVuln[], name: string, installed: string) => [...new Set(vs.flatMap((v) => (v.affected ?? []).filter((a) => a.package?.name === name)
  .flatMap((a) => (a.ranges ?? []).filter((r) => r.type === 'SEMVER').flatMap((r) => r.events.map((e) => e.fixed).filter((f): f is string => Boolean(f))))))]
  .filter((f) => !f.includes('-') && cmp(f, installed) > 0).sort(cmp);
// A package's own advisory for a flaw first published elsewhere (Next.js's for the React Server Components RCE) names it
// in related or in its text rather than as an alias.
const concerns = (v: OsvVuln, cve: string) => v.id === cve || Boolean(v.aliases?.includes(cve) || v.related?.includes(cve) || v.details?.includes(cve));
// The first release OSV lists no advisories for: fixing one CVE by moving to its fixed release can leave others open.
const clean = new Map<string, Promise<string | null>>();
const cleanRelease = (name: string, installed: string, vs: OsvVuln[]) => {
  const key = `${name}@${installed}`;
  if (!clean.has(key)) clean.set(key, (async () => { for (const f of fixes(vs, name, installed)) if (!(await osv(name, f)).length) return f; return null; })());
  return clean.get(key)!;
};

function inventory(systems: System[]): { name: string; packages: Record<string, string> }[] {
  const require = createRequire(join(ROOT, 'apps/web/package.json'));
  // Read from node_modules directly: packages whose exports map leaves out package.json can't be resolved to it.
  const version = (pkg: string) => { for (const from of ['apps/web', 'apps/mcp', 'packages/intel']) { try { return (require(join(ROOT, from, 'node_modules', pkg, 'package.json')) as { version: string }).version; } catch { /* next place */ } } return null; };
  return systems.map((s) => ({ name: s.name, packages: s.packages ?? Object.fromEntries((s.installed ?? []).flatMap((p) => { const v = version(p); return v ? [[p, v]] : []; })) }));
}

const RISKY: DomainRelation[] = ['lookalike', 'brand_in_other_domain'];
async function domainAlert(a: Extract<Alert, { kind: 'domain' }>, desk: Desk): Promise<Finding> {
  const answers = await Promise.all([
    ask('DNS_RECORD_LOOKUP_GENERAL', { name: a.domain, record_type: 'MX' }), ask('URL_SAFE_GENERAL', { url: `https://${a.domain}` }), ask('SSL_VERIFICATION_CERT', { host: a.domain }),
  ]);
  const [mx, url, tls] = answers as [Answer, Answer, Answer];
  const matches = desk.suppliers.map((s) => ({ s, c: compareDomains(a.domain, s.domain) }));
  const imitated = matches.filter((m) => RISKY.includes(m.c.relation));
  const own = matches.find((m) => m.c.relation === 'same' || m.c.relation === 'subdomain');
  const verdict = typeof url.fields.verdict === 'string' ? url.fields.verdict : null;
  const why = [
    ...imitated.map((m) => `${m.c.reason}: ${m.s.legalName}'s domain on record.`),
    ...(own ? [`${a.domain} is ${own.s.legalName}'s domain on record.`] : []),
    mx.fields.has_record === true ? `${a.domain} has mail (MX) records, so it can send and receive mail (${mx.miner}).` : mx.fields.has_record === false ? `${a.domain} has no mail (MX) records (${mx.miner}).` : `Mail records unknown: ${mx.reason ?? 'no usable answer'}.`,
    verdict ? `URL verdict: ${verdict}${typeof url.fields.detections === 'number' ? `, ${url.fields.detections} detections` : ''} (${url.miner}).` : `URL verdict unknown: ${url.reason ?? 'no usable answer'}.`,
    tls.fields.certificate_valid === true ? `It serves a valid TLS certificate (${tls.miner}).` : tls.fields.certificate_valid === false ? `It has no valid TLS certificate (${tls.miner}).` : `Certificate unknown: ${tls.reason ?? 'no usable answer'}.`,
  ];
  const pending = desk.pending.filter((p) => imitated.some((m) => m.s.legalName === p.supplier));
  const malicious = verdict === 'Malicious' || verdict === 'Suspicious';
  const priority: Priority = imitated.length ? (malicious ? 'CRITICAL' : 'HIGH') : own ? (malicious ? 'HIGH' : 'NONE') : malicious ? 'HIGH' : 'LOW';
  const response = imitated.length ? [
    `Block ${a.domain} at the mail gateway and search the mailboxes for anything else from it.`,
    ...pending.map((p) => `Hold ${p.reference} ($${p.amountUsd.toLocaleString('en-US')} to ${p.supplier}, due ${p.due}) until ${p.supplier}'s contact on record confirms the bank details by phone (${desk.suppliers.find((s) => s.legalName === p.supplier)!.phone}), never a number from the mail.`),
    `Tell ${imitated.map((m) => m.s.legalName).join(' and ')} their name is being used.`,
  ] : own ? [malicious ? `Treat the supplier's own domain as compromised: hold its payments and call the contact on record.` : `Release the held mail after checking the attachment: ${a.domain} is ${own.s.legalName}'s own domain on record and no source flags it.`]
    : ['Monitor; no supplier is imitated.'];
  return { alert: a, priority, why, affected: pending.map((p) => `${p.reference}: $${p.amountUsd.toLocaleString('en-US')} to ${p.supplier}`), response, answers, official: { comparisons: matches.map((m) => ({ supplier: m.s.legalName, ...m.c })) } };
}

async function cveAlert(a: Extract<Alert, { kind: 'cve' }>, systems: { name: string; packages: Record<string, string> }[], kev: { cveID: string; dateAdded: string; requiredAction: string; knownRansomwareCampaignUse: string }[]): Promise<Finding> {
  const answers = await Promise.all([ask('CVE_LOOKUP_CVSS', { cve_id: a.cve }), ask('VULNERABILITY_TRIAGE_GENERAL', { cve_id: a.cve })]);
  const [lookup, triage] = answers as [Answer, Answer];
  const hits: { system: string; pkg: string; version: string; advisory: string; fixed: string | null; open: number; clean: string | null }[] = [];
  for (const s of systems) for (const [pkg, version] of Object.entries(s.packages)) {
    const vs = await osv(pkg, version);
    for (const v of vs.filter((v) => concerns(v, a.cve))) {
      const fixed = fixes([v], pkg, version)[0] ?? null;
      hits.push({ system: s.name, pkg, version, advisory: v.id, fixed, open: fixed ? (await osv(pkg, fixed)).length : vs.length, clean: await cleanRelease(pkg, version, vs) });
    }
  }
  const exploited = kev.find((k) => k.cveID === a.cve);
  const score = typeof lookup.fields.cvss_score === 'number' ? lookup.fields.cvss_score : typeof triage.fields.cvss_base_score === 'number' ? triage.fields.cvss_base_score : null;
  const checked = systems.map((s) => `${s.name} (${Object.entries(s.packages).map(([p, v]) => `${p} ${v}`).join(', ')})`);
  const why = [
    `CVSS ${lookup.fields.cvss_score ?? '?'}${typeof lookup.fields.severity === 'string' ? ` ${lookup.fields.severity}` : ''} (${lookup.miner ?? lookup.reason ?? 'no answer'}); base score ${triage.fields.cvss_base_score ?? '?'} (${triage.miner ?? triage.reason ?? 'no answer'}).`,
    exploited ? `On CISA's Known Exploited Vulnerabilities list since ${exploited.dateAdded}${exploited.knownRansomwareCampaignUse === 'Known' ? ', used in ransomware' : ''}.` : 'Not on CISA\'s Known Exploited Vulnerabilities list.',
    hits.length ? `OSV lists it for ${hits.map((h) => `${h.pkg} ${h.version} in ${h.system} (${h.advisory})`).join('; ')}.` : `OSV lists it for none of the versions installed: ${checked.join('; ')}.`,
  ];
  const priority: Priority = !hits.length ? 'NONE' : exploited || (score !== null && score >= 9) ? 'CRITICAL' : 'HIGH';
  const response = hits.length ? [
    ...hits.map((h) => `${priority === 'CRITICAL' ? 'Patch now' : 'Patch this week'}: ${h.system}, ${h.pkg} ${h.version} → ${h.clean ?? h.fixed ?? 'the fixed release in the advisory'}${
      h.clean && h.fixed && h.clean !== h.fixed ? ` (${h.fixed} fixes ${a.cve}, but OSV still lists ${h.open} advisories for it; ${h.clean} is the first release it lists none for)` : ''}.`),
    ...(exploited ? [`CISA's required action: ${exploited.requiredAction}`] : []),
    'Until patched, keep the affected system off the payment path and watch its logs for exploitation.',
  ] : ['No action: no installed version is affected. Keep the record for the audit trail.'];
  return { alert: a, priority, why, affected: hits.map((h) => `${h.system}: ${h.pkg} ${h.version}`), response, answers, official: { osv: hits, kev: exploited ?? null } };
}

interface Report { summary: string; incidents: { alert: string; whatHappened: string; doNow: string[] }[]; watch: string[] }
const REPORT = { name: 'incident_report', schema: {
  type: 'object', additionalProperties: false, required: ['summary', 'incidents', 'watch'],
  properties: {
    summary: { type: 'string', description: 'Two or three sentences for the head of treasury: what needs action today and why.' },
    incidents: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['alert', 'whatHappened', 'doNow'], properties: {
      alert: { type: 'string', description: 'The alert id, exactly as given' },
      whatHappened: { type: 'string', description: 'One or two sentences in plain English, starting from what was seen and naming the sources.' },
      doNow: list('The response, in order, as given, in plain words. Do not add actions.'),
    } } },
    watch: list('At most three things to keep an eye on that the findings point to. Empty if nothing.'),
  },
} };
const WRITE = `You write the security incident report for a trade-payments team. Each alert has already been prioritised by fixed rules,
with its findings, the systems or payments it affects and the response. Explain them plainly, most urgent first; never change a priority or add an action.
Use only the facts given and name sources exactly as given.`;

const desk = JSON.parse(await readFile(process.argv[2] ?? resolve(import.meta.dirname, '../examples/security.json'), 'utf8')) as Desk;
const systems = inventory(desk.systems);
const kev = ((await (await fetch(KEV, { signal: AbortSignal.timeout(30_000) })).json()) as { catalogVersion: string; vulnerabilities: { cveID: string; dateAdded: string; requiredAction: string; knownRansomwareCampaignUse: string }[] });
const findings: Finding[] = [];
for (const a of desk.alerts) {
  const f = a.kind === 'domain' ? await domainAlert(a, desk) : await cveAlert(a, systems, kev.vulnerabilities);
  findings.push(f);
  console.log(`${f.priority.padEnd(9)} ${a.id}: ${f.response[0]}`);
}
const ORDER: Priority[] = ['CRITICAL', 'HIGH', 'LOW', 'NONE'];
findings.sort((x, y) => ORDER.indexOf(x.priority) - ORDER.indexOf(y.priority));
const report = await askHunyuan<Report>(WRITE, JSON.stringify(findings.map((f) => ({ alert: f.alert.id, seen: f.alert.seen, priority: f.priority, findings: f.why, affected: f.affected, response: f.response })), null, 2), REPORT,
  (r) => r.incidents.length !== findings.length ? 'one incident per alert is required' : r.summary.trim().length < 40 ? 'the summary is too short' : null);

const spent = findings.flatMap((f) => f.answers).reduce((n, a) => n + BigInt(a.amountUusdc), 0n);
const stamp = new Date().toISOString().slice(0, 16).replace(/:/g, '');
const out = resolve(ROOT, 'docs/results/security');
await mkdir(out, { recursive: true });
await writeFile(join(out, `${stamp}Z.json`), JSON.stringify({ ranAt: new Date().toISOString(), note: desk.note, systems, kevCatalog: kev.catalogVersion, findings, report }, null, 2) + '\n');
const text = (id: string) => report.value.incidents.find((i) => i.alert === id);
await writeFile(join(out, `${stamp}Z.md`), `# Security desk, ${stamp.slice(0, 10)} ${stamp.slice(11, 13)}:${stamp.slice(13, 15)} UTC

${report.value.summary}

> ${desk.note}

| Priority | Alert | Affected |
| --- | --- | --- |
${findings.map((f) => `| ${f.priority} | ${f.alert.id}: ${f.alert.kind === 'domain' ? f.alert.domain : f.alert.cve} | ${f.affected.join('; ') || 'nothing'} |`).join('\n')}

${findings.map((f) => `## ${f.priority}: ${f.alert.id}

${text(f.alert.id)?.whatHappened ?? f.alert.seen}

**Findings**
${bullets(f.why)}

**Response**
${bullets(f.response)}

**Telegraph answers**
${bullets(f.answers.map((a) => `${a.intent} ${Object.values(a.params).join(' ')}: ${a.miner ?? 'no answer'}${a.reason ? ` (${a.reason})` : ''}, ${usdc(Number(a.amountUusdc))}${a.receipt ? `, ${a.receipt.slice(0, 14)}…` : ''}.`))}`).join('\n\n')}
${report.value.watch.length ? `\n## To watch\n${bullets(report.value.watch)}\n` : ''}
## Record
- Telegraph intelligence: ${findings.flatMap((f) => f.answers).filter((a) => a.miner).length} answers, ${usdc(Number(spent))}, paid over x402 on Solana devnet.
- Official sources: OSV.dev for affected versions, CISA KEV catalog ${kev.catalogVersion} for exploitation, Triad's supplier record for imitated domains.
- Inventory: ${systems.map((s) => `${s.name}: ${Object.entries(s.packages).map(([p, v]) => `${p} ${v}`).join(', ')}`).join('; ')}.
- Report written by ${report.model}, served by ${report.provider}; it never sets a priority.
`);
console.log(`\nTelegraph ${usdc(Number(spent))}\n${join(out, `${stamp}Z.md`)}`);
