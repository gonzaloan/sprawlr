import { useState } from "react";
import type { Changes, Index } from "../../domain";

const SHOWN = 6;

interface Props {
  changes: Changes;
  /** The items of what needs attention listed over it, marked as new there. */
  listed: Set<string>;
  ix: Index;
  onNode: (id: string) => void;
}

/** What else changed since the previous scan, most telling first, under a heading that says since when. Rows about a resource open it. */
export function ChangesCard({ changes, listed, ix, onNode }: Props) {
  const [all, setAll] = useState(false);
  const rows = (changes.rows ?? []).filter((r) => !r.key || !listed.has(r.key));
  if (!rows.length) {
    return (
      <section className="changes">
        <p className="muted small">Nothing else changed.</p>
      </section>
    );
  }
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <section className="changes" aria-label="What changed since the previous scan">
      <ul className="changes__list">
        {shown.map((r, i) => {
          const body = (
            <>
              <span className={`changes__tag changes__tag--${r.tag}`}>{r.label}</span>
              <span className="changes__text">{r.text}</span>
            </>
          );
          return (
            <li key={i}>
              {r.id && ix.byId.has(r.id) ? (
                <button className="changes__row" onClick={() => onNode(r.id!)}>
                  {body}
                </button>
              ) : (
                <div className="changes__row changes__row--static">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN && (
        <button className="btn--link small" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
