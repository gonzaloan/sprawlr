import { EVIDENCE_LABEL, displayName, evidenceSource, flowLabel, strength, type ArchEdge, type Connection, type Index } from "../../domain";

interface Props {
  ix: Index;
  connection: Connection;
  /** The environment shown, which flows' names needn't repeat. */
  env: string | null;
  onNode: (id: string) => void;
  onFlow: (id: string) => void;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
  /** The name a collapsed group shows, when an end of the line is one. */
  groupName: (id: string) => string | undefined;
  /** The flow on screen: its own back link names it, so "Part of" lists only the others. */
  shownFlow?: string;
}

/** One line of the diagram: what it stands for, how sprawlr knows, and the flows that travel it. */
export function ConnectionPanel({ ix, connection, env, onNode, onFlow, onClose, groupName, shownFlow }: Props) {
  const { line, said, flows, onlyAllowedFor } = connection;
  const others = flows.filter((f) => f.id !== shownFlow);
  const name = (id: string) => groupName(id) ?? (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : id);
  const end = (id: string) =>
    ix.byId.has(id) ? (
      <button className="linkish" onClick={() => onNode(id)}>
        {name(id)}
      </button>
    ) : (
      name(id)
    );
  // One connection reads as one sentence in the title; several are each said with how sprawlr knows them.
  const one = said.length === 1 ? said[0] : null;
  return (
    <aside className="panel connection" aria-label={`From ${name(line.from)} to ${name(line.to)}`}>
      <header className="panel__head">
        <div>
          <h2>
            {one ? (
              <>
                {end(one.from)} <span className="connection__verb">{one.verb}</span> {end(one.to)}
              </>
            ) : (
              <>
                {end(line.from)} → {end(line.to)}
              </>
            )}
          </h2>
        </div>
        {onClose && (
          <button className="panel__close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        )}
      </header>

      <section>
        <h3>How sprawlr knows</h3>
        {one ? (
          <Evidence edge={one.edge} />
        ) : (
          <ul className="evidence">
            {said.map((s) => (
              <li key={`${s.edge.from}${s.edge.kind}${s.edge.to}`}>
                <p>
                  {name(s.from)} <strong>{s.verb}</strong> {name(s.to)}
                </p>
                <Evidence edge={s.edge} />
              </li>
            ))}
          </ul>
        )}
        {onlyAllowedFor &&
          (flows.length > 0 ? (
            <p className="note">
              Only an IAM policy allows this. sprawlr can't see what {name(onlyAllowedFor)} does, so the flows it is part of follow what its policy lets it do.
            </p>
          ) : (
            <p className="note">Only an IAM policy allows this. sprawlr sees nothing that configures it, and it wasn't seen in traffic: it may never happen.</p>
          ))}
      </section>

      {others.length > 0 && (
        <section>
          <h3>{others.length < flows.length ? "Also part of" : "Part of"}</h3>
          <ul className="plain">
            {others.map((f) => (
              <li key={f.id}>
                <button className="linkish" onClick={() => onFlow(f.id)}>
                  {flowLabel(f, env)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

function Evidence({ edge }: { edge: ArchEdge }) {
  const s = strength(edge);
  return (
    <ul className="evidence__how">
      {edge.evidence.map((v, i) => (
        <li key={i} className={v.kind === s ? "is-strongest" : undefined}>
          <span className={`chip chip--${v.kind}`}>{EVIDENCE_LABEL[v.kind]}</span> {evidenceSource(v.source)}
          {v.detail ? <span className="muted"> ({v.detail})</span> : null}
        </li>
      ))}
    </ul>
  );
}
