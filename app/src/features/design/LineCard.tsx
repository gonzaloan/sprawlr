import { connect, disconnect, targetsFor, verbPhrase, type Design } from "../../domain";
import { kindIn, nameIn, type Change } from "./shared";

/** The line picked on the diagram: what it stands for, to remove, and the other way it could join the two (reads, writes). */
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
  const { from, to } = design.connections[at[0]];
  const others = targetsFor(design, from).find((t) => t.id === to)?.verbs ?? [];
  const said = (verb: (typeof others)[number]) => verbPhrase(verb, kindIn(design, to));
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
      {others.map((verb) => (
        <p key={verb} className="design__other">
          <button
            className="btn btn--small btn--quiet"
            onClick={() => onChange(connect(design, from, to, verb))}
          >
            It also {said(verb)} it
          </button>
          {at.length === 1 && (
            <button
              className="linkish small"
              onClick={() =>
                onChange(connect(disconnect(design, at[0]), from, to, verb))
              }
            >
              It only {said(verb)} it
            </button>
          )}
        </p>
      ))}
    </section>
  );
}
