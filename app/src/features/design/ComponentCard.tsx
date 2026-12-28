import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  disconnect,
  nameProblem,
  removeComponent,
  renameComponent,
  SNAPSHOT_KIND,
  typedName,
  verbPhrase,
  type Design,
} from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { KindMark } from "../../ui/KindMark";
import { AWS_NAME, kindIn, label, nameIn, type Change } from "./shared";
import { ConnectTo } from "./ConnectTo";
import { Setup } from "./Setup";

/** The component picked on the diagram: its name, its connections, and what it can connect to. */
export function ComponentCard({
  design,
  id,
  onChange,
  onDone,
  onPropose,
  unnamed = false,
}: {
  design: Design;
  id: string;
  onChange: Change;
  onDone: () => void;
  onPropose: (id: string | null) => void;
  /** Just dropped on the diagram: what is typed next is its name. */
  unnamed?: boolean;
}) {
  const c = design.components.find((x) => x.id === id)!;
  // What is being typed, until it is its name: with Enter, or on leaving the field.
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? c.name;
  const problem =
    name === c.name ? null : nameProblem(design, c.kind, name, id);
  const rename = () => {
    if (problem) return;
    setTyped(null);
    if (name !== c.name)
      onChange(renameComponent(design, id, name), undefined, `rename:${id}`);
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    rename();
  };
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (unnamed) field.current?.select();
  }, [unnamed]);
  const mine = design.connections.flatMap((l, i) =>
    l.from === id || l.to === id ? [{ l, i }] : [],
  );

  return (
    <section
      className="design__card"
      aria-label={`${c.name}, ${label(c.kind)}`}
    >
      <div className="design__cardhead">
        <span className="design__kind small">
          <KindMark of={{ kind: { type: SNAPSHOT_KIND[c.kind] } }} />
          {label(c.kind)}
        </span>
        <button className="linkish small" onClick={onDone}>
          Done
        </button>
      </div>
      <form className="design__row" onSubmit={onSubmit}>
        <input
          ref={field}
          {...AWS_NAME}
          aria-label="Name"
          className="design__grow"
          value={name}
          onChange={(e) => setTyped(typedName(e.target.value))}
          onBlur={rename}
          aria-invalid={!!problem || undefined}
        />
        <button
          type="button"
          className="btn btn--small btn--quiet"
          onClick={() => (
            onChange(removeComponent(design, id), {
              said: `Removed ${c.name}`,
              kind: "remove",
            }),
            onDone()
          )}
        >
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
                {nameIn(design, l.from)}{" "}
                <span className="muted">
                  {verbPhrase(l.verb, kindIn(design, l.to))}
                </span>{" "}
                {nameIn(design, l.to)}
              </span>
              <CloseButton label={`Remove ${nameIn(design, l.from)} ${verbPhrase(l.verb, kindIn(design, l.to))} ${nameIn(design, l.to)}`}
                onClick={() =>
                  onChange(disconnect(design, i), {
                    said: "Removed a connection",
                    kind: "remove",
                  })
                } />
            </li>
          ))}
        </ul>
      )}
      <ConnectTo
        design={design}
        from={id}
        onChange={onChange}
        onPropose={onPropose}
      />
      <Setup design={design} of={c} onChange={onChange} />
    </section>
  );
}
