import { useState } from "react";
import {
  connect,
  connectsTo,
  DESIGN_KINDS,
  DESIGN_VERB,
  targetsFor,
  verbsFor,
  type Design,
  type DesignVerb,
} from "../../domain";
import { nameIn, type Change } from "./shared";

export function ConnectTo({ design, from, onChange }: { design: Design; from: string; onChange: Change }) {
  const targets = targetsFor(design, from);
  const [to, setTo] = useState("");
  const [verb, setVerb] = useState<DesignVerb | "">("");
  const target = targets.find((t) => t.id === to);
  // Reads or writes: a choice the code depends on, so it is asked, never guessed.
  const chosen = target?.verbs.length === 1 ? target.verbs[0] : target?.verbs.includes(verb as DesignVerb) ? (verb as DesignVerb) : null;
  const kind = design.components.find((c) => c.id === from)!.kind;

  if (!targets.length) {
    const startsSomething = DESIGN_KINDS.some((k) => verbsFor(kind, k.kind).length > 0);
    return <p className="muted small">{startsSomething ? `Nothing else in the drawing it can connect to. ${connectsTo(kind)}` : connectsTo(kind)}</p>;
  }
  return (
    <form
      className="design__connect"
      onSubmit={(e) => {
        e.preventDefault();
        if (!target || !chosen) return;
        onChange(connect(design, from, target.id, chosen));
        setTo("");
        setVerb("");
      }}
    >
      <select aria-label="Connect to" value={target?.id ?? ""} onChange={(e) => (setTo(e.target.value), setVerb(""))}>
        <option value="" disabled>
          Connect to…
        </option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>
            {t.verbs.map((v) => DESIGN_VERB[v]).join(" or ")} {nameIn(design, t.id)}
          </option>
        ))}
      </select>
      {target && target.verbs.length > 1 && (
        <select aria-label="Reads or writes" value={chosen ?? ""} onChange={(e) => setVerb(e.target.value as DesignVerb)}>
          <option value="" disabled>
            Reads or writes?
          </option>
          {target.verbs.map((v) => (
            <option key={v} value={v}>
              {DESIGN_VERB[v]}
            </option>
          ))}
        </select>
      )}
      <button className="btn btn--small" disabled={!chosen}>
        Connect
      </button>
    </form>
  );
}
