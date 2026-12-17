import { disconnect, verbPhrase, type Design } from "../../domain";
import { kindIn, nameIn, type Change } from "./shared";

/** The line picked on the diagram: what it stands for, to remove. */
export function LineCard({
  design,
  at,
  onChange,
  onDone,
}: {
  design: Design;
  at: number[];
  onChange: Change;
  onDone: () => void;
}) {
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
                {nameIn(design, l.from)}{" "}
                <span className="muted">
                  {verbPhrase(l.verb, kindIn(design, l.to))}
                </span>{" "}
                {nameIn(design, l.to)}
              </span>
              <button
                className="btn btn--small btn--quiet"
                onClick={() => (
                  onChange(disconnect(design, i), {
                    said: "Removed a connection",
                    kind: "remove",
                  }),
                  onDone()
                )}
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
