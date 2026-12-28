import { displayName, kindInfo, layerOf, monthlyCost, unusedByKind, unusedSaid, vpcOf, type Index } from "../../domain";
import type { Lifecycle } from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { KindMark } from "../../ui/KindMark";

interface Props {
  ix: Index;
  items: Lifecycle[];
  onShow: (id: string) => void;
  onClose: () => void;
}

const STATES: { state: Lifecycle["state"]; label: string }[] = [
  { state: "zombie", label: "Costs money" },
  { state: "idle", label: "No activity" },
  { state: "orphaned", label: "Nothing uses them" },
];

/** More of a kind than this fold under their count. */
const FOLD_ABOVE = 3;

/** Resources that look unused, by kind, with the evidence and what they cost. Nothing is deleted from here. */
export function Cleanup({ ix, items, onShow, onClose }: Props) {
  const total = items.reduce((s, l) => s + (l.monthly_cost ?? 0), 0);
  // Tables, queues or databases bill by use or size: what they cost isn't in the total.
  const uncounted = items.some((l) => l.monthly_cost === null && !["identity", "network"].includes(layerOf(ix.byId.get(l.node)!)));
  return (
    <aside className="panel cleanup" aria-label="Probably not needed">
      <header className="panel__head">
        <div>
          <h2>Probably not needed</h2>
          <p className="muted">
            {items.length
              ? <>{items.length} {items.length === 1 ? "resource looks" : "resources look"} unused{total > 0 ? <>, about <strong>{monthlyCost(total)} a month</strong> at list price{uncounted ? ", without what bills by use or size" : ""}</> : null}.</>
              : "Nothing looks unused. To see what has no activity, scan with alarms, metrics and traces included."}
          </p>
        </div>
        <CloseButton label="Close" onClick={onClose} />
      </header>
      {STATES.map(({ state, label }) => {
        const here = items.filter((l) => l.state === state);
        if (!here.length) return null;
        const kinds = unusedByKind(ix, here);
        const { heading, note, reason } = unusedSaid(label, here);
        return (
          <section key={state}>
            <h3>{heading}</h3>
            {note && <p className="muted small">{note}</p>}
            {kinds.map((k) =>
              k.items.length > FOLD_ABOVE ? (
                <details key={k.label} className="cleanup__kind">
                  <summary>
                    <KindMark of={ix.byId.get(k.items[0].node)!} />
                    <span className="members__text">
                      <strong>{k.label}</strong>
                      {k.reason && k.reason !== reason && <span className="muted small">{k.reason}</span>}
                    </span>
                  </summary>
                  <Unused ix={ix} items={k.items} onShow={onShow} said={k.reason} folded />
                </details>
              ) : (
                <Unused key={k.label} ix={ix} items={k.items} onShow={onShow} said={reason} />
              ),
            )}
          </section>
        );
      })}
      {items.length > 0 && <p className="muted small">sprawlr never deletes anything. Check the evidence, then remove them in your infrastructure code or console.</p>}
    </aside>
  );
}

/** Each with why it looks unused, unless what is above it already `said` it of all. Folded, its kind is said there too. */
function Unused({ ix, items, onShow, said, folded = false }: { ix: Index; items: Lifecycle[]; onShow: (id: string) => void; said: string | null; folded?: boolean }) {
  return (
    <ul className="members">
      {items.map((l) => {
        const n = ix.byId.get(l.node)!;
        const vpc = vpcOf(ix, n);
        const where = vpc?.name ?? n.app?.value;
        const what = folded ? where && `In ${where}` : `${kindInfo(n).label}${where ? ` in ${where}` : ""}`;
        const why = l.reason === said ? null : l.reason;
        return (
          <li key={l.node}>
            <button className="members__item" onClick={() => onShow(l.node)}>
              {!folded && <KindMark of={n} />}
              <span className="members__text">
                <strong>{displayName(n)}</strong>
                {(what || why) && <span className="muted small">{[what, why].filter(Boolean).join(". ")}</span>}
              </span>
              {l.monthly_cost !== null && <span className="cleanup__cost">{monthlyCost(l.monthly_cost)}/mo</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
