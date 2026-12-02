import { EDGE_VERB, EVIDENCE_LABEL, displayName, evidenceSource, strength, type ArchEdge, type Flow, type Index } from "../../domain";

interface Props {
  ix: Index;
  from: string;
  to: string;
  edges: ArchEdge[];
  flows: Flow[];
  onNode: (id: string) => void;
  onFlow: (id: string) => void;
  onClose: () => void;
  /** The name a collapsed group shows, when an end of the line is one. */
  groupName: (id: string) => string | undefined;
}

/** One line of the diagram: what it stands for, how sprawlr knows, and the flows that travel it. */
export function ConnectionPanel({ ix, from, to, edges, flows, onNode, onFlow, onClose, groupName }: Props) {
  const name = (id: string) => groupName(id) ?? (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : id);
  return (
    <aside className="panel connection" aria-label={`From ${name(from)} to ${name(to)}`}>
      <header className="panel__head">
        <div>
          <h2>
            {ix.byId.has(from) ? (
              <button className="linkish" onClick={() => onNode(from)}>
                {name(from)}
              </button>
            ) : (
              name(from)
            )}{" "}
            →{" "}
            {ix.byId.has(to) ? (
              <button className="linkish" onClick={() => onNode(to)}>
                {name(to)}
              </button>
            ) : (
              name(to)
            )}
          </h2>
        </div>
        <button className="panel__close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      <section>
        <h3>How sprawlr knows</h3>
        <ul className="evidence">
          {edges.map((e) => {
            const s = strength(e);
            return (
              <li key={`${e.from}${e.kind}${e.to}`}>
                <p>
                  {name(e.from)} <strong>{EDGE_VERB[e.kind]}</strong> {name(e.to)}
                </p>
                <ul className="evidence__how">
                  {e.evidence.map((v, i) => (
                    <li key={i} className={v.kind === s ? "is-strongest" : undefined}>
                      <span className={`chip chip--${v.kind}`}>{EVIDENCE_LABEL[v.kind]}</span> {evidenceSource(v.source)}
                      {v.detail ? <span className="muted"> ({v.detail})</span> : null}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
        {edges.every((e) => strength(e) === "permitted") && (
          <p className="note">Only an IAM policy allows this. sprawlr sees nothing that configures it, and it wasn't seen in traffic: it may never happen.</p>
        )}
      </section>

      {flows.length > 0 && (
        <section>
          <h3>Part of</h3>
          <ul className="conns">
            {flows.map((f) => (
              <li key={f.id}>
                <button className="conn conn--flow" onClick={() => onFlow(f.id)}>
                  <span className="conn__name">{f.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
