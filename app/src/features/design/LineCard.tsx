import { DESIGN_VERB, disconnect, type Design } from "../../domain";
import { nameIn, type Change } from "./shared";

/** The line picked on the diagram: what it stands for, to remove. */
export function LineCard({ design, at, onChange, onDone }: { design: Design; at: number[]; onChange: Change; onDone: () => void }) {
  return (
    <section className="design__card" aria-label="Connection">
      <div className="design__cardhead">
        <span className="muted small">Connection</span>
        <button className="linkish small" onClick={onDone}>
          Done
        </button>
      </div>
      <ul className="conns">
        {at.map((i) => {
          const l = design.connections[i];
          return (
            <li key={i} className="design__line">
              <span>
                {nameIn(design, l.from)} <span className="muted">{DESIGN_VERB[l.verb]}</span> {nameIn(design, l.to)}
              </span>
              <button className="btn btn--small btn--quiet" onClick={() => (onChange(disconnect(design, i), "Removed a connection"), onDone())}>
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
