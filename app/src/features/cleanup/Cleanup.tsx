import { displayName, kindInfo, monthlyCost, vpcOf, type Index } from "../../domain";
import type { Lifecycle } from "../../domain";

interface Props {
  ix: Index;
  items: Lifecycle[];
  onShow: (id: string) => void;
  /** Whether it has a tile on the diagram: an Elastic IP, a security group or a role doesn't. */
  onDiagram: (id: string) => boolean;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
}

/** Kinds AWS doesn't bill for: removing them saves no money, only clutter. */
const FREE = new Set(["security_group", "iam_role", "iam_policy"]);

const STATE: Record<Lifecycle["state"], { label: string; hint: string }> = {
  zombie: { label: "Costs money, unused", hint: "Idle or orphaned, and billed every month." },
  idle: { label: "Idle", hint: "No activity in the window sprawlr read." },
  orphaned: { label: "Orphaned", hint: "Nothing uses it and it uses nothing." },
};

/** Resources that look unused, with the evidence and what they cost. Nothing is deleted from here. */
export function Cleanup({ ix, items, onShow, onDiagram, onClose }: Props) {
  const total = items.reduce((s, l) => s + (l.monthly_cost ?? 0), 0);
  const order: Lifecycle["state"][] = ["zombie", "idle", "orphaned"];

  return (
    <aside className="panel cleanup" aria-label="Probably not needed">
      <header className="panel__head">
        <div>
          <h2>Probably not needed</h2>
          <p className="muted">
            {items.length
              ? <>{items.length} {items.length === 1 ? "resource looks" : "resources look"} unused{total > 0 ? <>, about <strong>{monthlyCost(total)} a month</strong> at list price</> : null}.</>
              : "Nothing looks unused. To detect idle resources, scan with alarms, metrics and traces included."}
          </p>
        </div>
        {onClose && (
          <button className="panel__close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        )}
      </header>
      {order.map((state) => {
        const rows = items.filter((l) => l.state === state);
        if (!rows.length) return null;
        return (
          <section key={state}>
            <h3>{STATE[state].label}</h3>
            <p className="muted small">{STATE[state].hint}</p>
            <ul className="cleanup__list">
              {rows.map((l) => {
                const n = ix.byId.get(l.node);
                const vpc = n && vpcOf(ix, n);
                const cost = l.monthly_cost !== null ? `${monthlyCost(l.monthly_cost)}/mo` : n && FREE.has(n.kind.type) ? "Free" : "Usage-based";
                return (
                  <li key={l.node}>
                    <button className="cleanup__item" onClick={() => onShow(l.node)}>
                      <span className="cleanup__top">
                        <strong>{n ? displayName(n) : l.node}</strong>
                        <span className="cleanup__cost">{cost}</span>
                      </span>
                      <span className="muted small">
                        {n ? kindInfo(n).label : ""}
                        {vpc ? ` in ${vpc.name}` : ""}
                        {!onDiagram(l.node) && " · not on the diagram"}
                      </span>
                      <span className="cleanup__why">{l.reason}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {items.length > 0 && <p className="muted small">sprawlr never deletes anything. Check the evidence, then remove them in your infrastructure code or console.</p>}
    </aside>
  );
}
