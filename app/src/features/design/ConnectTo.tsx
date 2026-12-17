import { useEffect, useState } from "react";
import {
  connect,
  connectionChoices,
  connectsTo,
  DESIGN_KINDS,
  refusedSources,
  refusedTargets,
  verbsFor,
  type Design,
} from "../../domain";
import { kindIn, nameIn, type Change } from "./shared";

/**
 * What can connect into a component and what it can connect to, one sentence each ("orders-api routes
 * to create-order", "create-order reads orders"): which way and reads or writes are choices the code
 * depends on, so they are offered, never guessed. The likeliest is shown first (`connectionChoices`)
 * and connecting is a press of its own: reading through the list never draws a line. Once connected, the
 * next one waits behind "Connect another…", so a second press never draws a line nobody chose.
 */
export function ConnectTo({
  design,
  from,
  onChange,
  onPropose,
}: {
  design: Design;
  from: string;
  onChange: Change;
  onPropose: (id: string | null) => void;
}) {
  const [picked, setPicked] = useState("");
  const [resting, setResting] = useState(false);
  const choices = connectionChoices(design, from);
  const chosen = choices.find((c) => c.key === picked) ?? choices[0];
  // The diagram lights the other end of the connection offered, so it is seen before it is drawn.
  const proposed =
    resting || !chosen ? null : chosen.way === "in" ? chosen.from : chosen.to;
  useEffect(() => {
    onPropose(proposed);
    return () => onPropose(null);
  }, [proposed, onPropose]);
  const kind = kindIn(design, from);
  // Both ways at once read as two short lists, the one holding the likeliest first.
  const groups = [...new Set(choices.map((c) => c.way))].map((way) => ({
    way,
    choices: choices.filter((c) => c.way === way),
  }));
  const option = (c: (typeof choices)[number]) => (
    <option key={c.key} value={c.key}>
      {c.text}
    </option>
  );

  // What a rule keeps out is said, not just left out of the list, whichever way it would go.
  const refused = [
    ...refusedSources(design, from).map((r) => ({
      key: `in:${r.id}`,
      who: `from ${nameIn(design, r.id)}`,
      why: r.why,
    })),
    ...refusedTargets(design, from).map((r) => ({
      key: `out:${r.id}`,
      who: `to ${nameIn(design, r.id)}`,
      why: r.why,
    })),
  ];

  if (!chosen) {
    // A rule keeping a component of the right kind out is the answer itself, not a fold under a general one.
    if (refused.length)
      return (
        <ul className="design__refused muted small">
          {refused.map((r) => (
            <li key={r.key}>
              Not {r.who}: {r.why}
            </li>
          ))}
        </ul>
      );
    const startsSomething = DESIGN_KINDS.some(
      (k) => verbsFor(kind, k.kind).length > 0,
    );
    return (
      <p className="muted small">
        {startsSomething
          ? `Nothing else in the drawing it can connect to. ${connectsTo(kind)}`
          : connectsTo(kind)}
      </p>
    );
  }
  if (resting)
    return (
      <button
        type="button"
        className="linkish small"
        onClick={() => setResting(false)}
      >
        Connect another…
      </button>
    );
  return (
    <div className="design__connect">
      {choices.length > 1 ? (
        <select
          aria-label="Connection"
          value={chosen.key}
          onChange={(e) => setPicked(e.target.value)}
        >
          {groups.length > 1
            ? groups.map((g) => (
                <optgroup
                  key={g.way}
                  label={`${g.way === "in" ? "Into" : "From"} ${nameIn(design, from)}`}
                >
                  {g.choices.map(option)}
                </optgroup>
              ))
            : choices.map(option)}
        </select>
      ) : (
        <span className="design__choice">{chosen.text}</span>
      )}
      <button
        type="button"
        className="btn btn--small"
        onClick={() => {
          onChange(connect(design, chosen.from, chosen.to, chosen.verb));
          setPicked("");
          setResting(true);
        }}
      >
        Connect
      </button>
      {refused.length > 0 && (
        <details className="design__refused muted small">
          <summary>Why not {whoNot(refused.map((r) => r.who))}</summary>
          <ul>
            {refused.map((r) => (
              <li key={r.key}>
                Not {r.who}: {r.why}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** "from create-order", "from create-order or to send-email", "from a, to b or 2 more". */
const whoNot = (who: string[]) =>
  who.length === 1
    ? who[0]
    : who.length <= 3
      ? `${who.slice(0, -1).join(", ")} or ${who[who.length - 1]}`
      : `${who.slice(0, 2).join(", ")} or ${who.length - 2} more`;
