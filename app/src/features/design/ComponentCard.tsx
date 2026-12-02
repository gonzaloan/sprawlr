import { useState, type FormEvent } from "react";
import {
  DESIGN_VERB,
  disconnect,
  nameProblem,
  removeComponent,
  renameComponent,
  typedName,
  type Design,
} from "../../domain";
import {
  AWS_NAME,
  label,
  nameIn,
  type Change,
} from "./shared";
import { ConnectTo } from "./ConnectTo";

/** The component picked on the diagram: its name, its connections, and what it can connect to. */
export function ComponentCard({ design, id, onChange, onDone }: { design: Design; id: string; onChange: Change; onDone: () => void }) {
  const c = design.components.find((x) => x.id === id)!;
  const [name, setName] = useState(c.name);
  const problem = name === c.name ? null : nameProblem(design, c.kind, name, id);
  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (!problem && name !== c.name) onChange(renameComponent(design, id, name));
  };
  const mine = design.connections.flatMap((l, i) => (l.from === id || l.to === id ? [{ l, i }] : []));

  return (
    <section className="design__card" aria-label={`${c.name}, ${label(c.kind)}`}>
      <div className="design__cardhead">
        <span className="muted small">{label(c.kind)}</span>
        <button className="linkish small" onClick={onDone}>
          Done
        </button>
      </div>
      <form className="design__row" onSubmit={rename}>
        <input {...AWS_NAME} aria-label="Name" className="design__grow" value={name} onChange={(e) => setName(typedName(e.target.value))} aria-invalid={!!problem || undefined} />
        {name !== c.name && (
          <button className="btn btn--small" disabled={!!problem}>
            Rename
          </button>
        )}
        <button type="button" className="btn btn--small btn--quiet" onClick={() => (onChange(removeComponent(design, id), `Removed ${c.name}`), onDone())}>
          Remove
        </button>
      </form>
      {problem && (
        <p className="design__problem small" aria-live="polite">
          {problem}
        </p>
      )}

      {mine.length > 0 && (
        <ul className="conns">
          {mine.map(({ l, i }) => (
            <li key={`${l.from} ${l.verb} ${l.to}`} className="design__line">
              <span>
                {nameIn(design, l.from)} <span className="muted">{DESIGN_VERB[l.verb]}</span> {nameIn(design, l.to)}
              </span>
              <button
                className="panel__close"
                aria-label={`Remove ${nameIn(design, l.from)} ${DESIGN_VERB[l.verb]} ${nameIn(design, l.to)}`}
                onClick={() => onChange(disconnect(design, i), "Removed a connection")}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConnectTo design={design} from={id} onChange={onChange} />
    </section>
  );
}
