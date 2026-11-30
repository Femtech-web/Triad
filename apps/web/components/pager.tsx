import Link from 'next/link';

// The page asked for in ?page=, as a whole number from 1; each list clamps it to the pages it has.
export function pageParam(value: string | string[] | undefined): number {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 1 ? n : 1;
}

// Newer and older links for a list sorted newest first, back to the list's own section. Left out on a single page.
export function Pager({ path, anchor, page, pages }: { path: string; anchor: string; page: number; pages: number }) {
  if (pages <= 1) return null;
  const href = (n: number) => `${path}${n > 1 ? `?page=${n}` : ''}#${anchor}`;
  return (
    <nav className="pager" aria-label="Pages">
      {page > 1 ? <Link className="btn secondary sm" href={href(page - 1)} rel="prev">← Newer</Link> : <span className="btn secondary sm" aria-disabled="true">← Newer</span>}
      <span className="muted">Page {page} of {pages}</span>
      {page < pages ? <Link className="btn secondary sm" href={href(page + 1)} rel="next">Older →</Link> : <span className="btn secondary sm" aria-disabled="true">Older →</span>}
    </nav>
  );
}
