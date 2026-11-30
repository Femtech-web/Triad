import type { Metadata } from 'next';
import Link from 'next/link';
import { Pager, pageParam } from '@/components/pager';
import { Verdict } from '@/components/verdict';
import { decisions, releases } from '@/lib/data';
import { short, usdc } from '@/lib/format';
import { issuerAddress } from '@/lib/server/runtime';
import { noteSerial } from '@/lib/gates';
import { DropVerify } from './drop-verify';
import s from './evidence.module.css';

export const metadata: Metadata = { title: 'Evidence · Triad' };
// Resolve the issuer only after production runtime secrets are available.
export const dynamic = 'force-dynamic';

const PER_PAGE = 25;

export default async function EvidenceIndex({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const all = decisions().sort((a, b) => b.evidence.generatedAt.localeCompare(a.evidence.generatedAt));
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const page = Math.min(pageParam((await searchParams).page), pages);
  const released = new Map(releases().map((r) => [r.authorization.evidenceHash.toLowerCase(), r]));
  return (
    <>
      <section className={`wrap ${s.intro}`}>
        <p className="label rise">Release notes</p>
        <h1 className={`display rise d1 ${s.headline}`}>Every decision is issued as a signed note.</h1>
        <p className="lede rise d2">A release, hold or stop note. Under it is one evidence file: the record, the instruction, every check bought with its Telegraph receipt, the OFAC snapshot it was screened against, and the rules that fired. It is canonical JSON, so its SHA-256 is the same wherever it is computed. A release signature names that hash, and the escrow stores it.</p>
      </section>

      <section className={`wrap rise d3 ${s.drop}`}>
        <DropVerify issuer={issuerAddress()} />
      </section>

      <section id="notes" className={`wrap ${s.table}`}>
        <div className={s.tableHead}>
          <h2 className="h2">On record</h2>
          <span className="muted">{all.length} notes</span>
        </div>
        {all.length ? (
          <div className={`card ${s.scroll}`}>
            <table>
              <thead><tr><th>Decided (UTC)</th><th>Case</th><th>Decision</th><th>Paid checks</th><th>Note</th><th>Released</th></tr></thead>
              <tbody>
                {all.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((d) => {
                  const release = released.get(d.evidence_sha256.toLowerCase());
                  return (
                    <tr key={d.file}>
                      <td className="mono">{d.evidence.generatedAt.slice(0, 16).replace('T', ' ')}</td>
                      <td>{d.evidence.provenance.scenario}</td>
                      <td><Verdict verdict={d.evidence.decision.decision} /></td>
                      <td>{d.evidence.cost.purchases} <span className="muted">· {usdc(d.evidence.cost.telegraphUusdc)}</span></td>
                      <td><Link className="mono" href={`/evidence/${d.evidence_sha256}`} title={d.evidence_sha256}>{noteSerial(d.evidence_sha256)}</Link></td>
                      <td>{release ? <a className="mono" href={release.explorer} target="_blank" rel="noreferrer">{short(release.transaction, 8, 4)}</a> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No decisions recorded yet.</p>}
        <Pager path="/evidence" anchor="notes" page={page} pages={pages} />
      </section>
    </>
  );
}
