import { connectionsCounted, displayName, evidenceSource, strength, talksOf, withEnv, type ArchEdge, type Index, type Talk } from "../../domain";

interface Props {
  ix: Index;
  id: string;
  onSelect: (id: string) => void;
  /** Opens how sprawlr knows a connection: the same panel a click on its line opens, reachable by keyboard. Null when it has no line. */
  whyOf: (e: ArchEdge) => (() => void) | null;
}

/**
 * Its lines, folded, each as the diagram says it and in the direction it is drawn. What only IAM
 * allows, and the diagram leaves out, is listed and counted apart: allowed is not used.
 */
export function Talks({ ix, id, onSelect, whyOf }: Props) {
  const name = (t: Talk) => withEnv(ix.byId.get(t.other) ? displayName(ix.byId.get(t.other)!) : t.other, t.env);
  const { into, out, allowed } = talksOf(ix, id);
  const list = (title: string, talks: Talk[], apart = false) =>
    talks.length > 0 && (
      <section>
        <h3>{title}</h3>
        <ul className="conns">
          {talks.map((t) => (
            <li key={`${t.edge.from}${t.edge.kind}${t.edge.to}`}>
              <button className="conn" onClick={() => ix.byId.has(t.other) && onSelect(t.other)} title={t.edge.evidence.map((v) => evidenceSource(v.source)).join(", ")}>
                <span className="conn__text">
                  {t.way === "in" ? (
                    <>
                      <strong>{name(t)}</strong> <span className="muted">{t.verb} it</span>
                    </>
                  ) : (
                    <>
                      <span className="muted">{t.verb}</span> <strong>{name(t)}</strong>
                    </>
                  )}
                </span>
                {!apart && strength(t.edge) === "permitted" && <span className="chip chip--permitted">Allowed by IAM</span>}
              </button>
              {whyOf(t.edge) && (
                <button
                  className="linkish small conn__why"
                  onClick={whyOf(t.edge)!}
                  aria-label={`How sprawlr knows ${t.way === "in" ? `${name(t)} ${t.verb} it` : `it ${t.verb} ${name(t)}`}`}
                  title="How sprawlr knows"
                >
                  Evidence
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  if (!into.length && !out.length && !allowed.length) return null;
  // The sentence at the top and the diagram already say how it talks: the list is one click away.
  return (
    <details className="details__more details__talks">
      <summary>Connections ({connectionsCounted(into.length + out.length, allowed.length)})</summary>
      {ix.iamMapped.has(id) && <p className="note">sprawlr can't see what this runs, so its connections come from what its role allows: allowed, not seen in use.</p>}
      {list("Into it", into)}
      {list("From it", out)}
      {list("Allowed by IAM, not seen in use", allowed, true)}
    </details>
  );
}
