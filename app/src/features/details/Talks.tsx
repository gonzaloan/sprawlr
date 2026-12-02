import { EDGE_VERB, SETUP_KINDS, displayName, evidenceSource, strength, type ArchEdge, type Index } from "../../domain";

interface Props {
  ix: Index;
  id: string;
  onSelect: (id: string) => void;
  /** Open how sprawlr knows a connection: the same panel a click on its line opens, reachable by keyboard. */
  onWhy: (e: ArchEdge) => void;
}

/** What uses it and what it uses, folded. Only a connection known just from IAM says so: the rest is configured or seen. */
export function Talks({ ix, id, onSelect, onWhy }: Props) {
  const name = (x: string) => (ix.byId.get(x) ? displayName(ix.byId.get(x)!) : x);
  const list = (title: string, edges: ArchEdge[], incoming: boolean) =>
    edges.length > 0 && (
      <section>
        <h3>{title}</h3>
        <ul className="conns">
          {edges.map((e) => {
            const other = incoming ? e.from : e.to;
            return (
              <li key={`${e.from}${e.kind}${e.to}`}>
                <button className="conn" onClick={() => ix.byId.has(other) && onSelect(other)} title={e.evidence.map((v) => evidenceSource(v.source)).join(", ")}>
                  <span className="conn__text">
                    {incoming ? (
                      <>
                        <strong>{name(other)}</strong> <span className="muted">{EDGE_VERB[e.kind]} it</span>
                      </>
                    ) : (
                      <>
                        <span className="muted">{EDGE_VERB[e.kind]}</span> <strong>{name(other)}</strong>
                      </>
                    )}
                  </span>
                  {strength(e) === "permitted" && <span className="chip chip--permitted">Allowed by IAM</span>}
                </button>
                <button className="linkish small conn__why" onClick={() => onWhy(e)}>
                  How sprawlr knows
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  const ins = (ix.inc.get(id) ?? []).filter((e) => !SETUP_KINDS.has(e.kind));
  const outs = (ix.out.get(id) ?? []).filter((e) => !SETUP_KINDS.has(e.kind));
  if (!ins.length && !outs.length) return null;
  // The sentence at the top and the diagram already say how it talks: the list is one click away.
  return (
    <details className="details__more details__talks">
      <summary>Connections ({ins.length + outs.length})</summary>
      {ix.iamMapped.has(id) && <p className="note">sprawlr can't see what this runs, so its connections come from what its role allows: allowed, not seen in use.</p>}
      {list("Used by", ins, true)}
      {list("Uses", outs, false)}
    </details>
  );
}
