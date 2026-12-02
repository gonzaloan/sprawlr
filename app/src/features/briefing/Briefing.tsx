import { Fragment } from "react";
import { monthlyCost, sinceLabel, type Attention, type AttentionItem, type Changes, type Index, type Priority } from "../../domain";
import { ChangesCard } from "../changes/ChangesCard";

interface Props {
  ix: Index;
  attention: Attention;
  /** "prod", "checkout in prod", "the whole account"… */
  scope: string;
  /** What changed since the previous scan, when known. */
  changes?: Changes | null;
  onNode: (id: string) => void;
  onFlow: (id: string) => void;
  onCleanup: () => void;
  onClose: () => void;
  /** The components an item is about, while the pointer is on it. */
  onHover: (nodes: string[] | null) => void;
}

const HEADING: Record<Priority, string> = { high: "Act now", medium: "Plan for it", low: "Good to know" };

/** What deserves attention here, most urgent first; each item opens what it is about. */
export function Briefing({ ix, attention, scope, changes, onNode, onFlow, onCleanup, onClose, onHover }: Props) {
  const open = (x: AttentionItem) => ("flow" in x.open ? onFlow(x.open.flow) : onNode(x.open.node));
  const group = (p: Priority) => attention.items.filter((x) => x.priority === p);
  const item = (x: AttentionItem) => (
    <li key={x.key}>
      <button
        className={`insight insight--${x.priority}`}
        onClick={() => open(x)}
        onMouseEnter={() => onHover(x.nodes)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(x.nodes)}
        onBlur={() => onHover(null)}
      >
        <span className="insight__about">{x.about}</span>
        <strong>{x.title}</strong>
        <span className="insight__detail">{x.detail}</span>
        {x.action && <span className="insight__action">{x.action}</span>}
      </button>
    </li>
  );

  const cleanup = attention.cleanup.count > 0 && (
    <button className="brief-card" onClick={onCleanup}>
      <span className="brief-card__eyebrow">Probably not needed</span>
      <strong>
        {attention.cleanup.count} {attention.cleanup.count === 1 ? "resource" : "resources"}
        {attention.cleanup.monthly > 0 ? `, about ${monthlyCost(attention.cleanup.monthly)} a month` : ""}
      </strong>
      <span className="muted">Idle, orphaned or left behind: money to save. Review the evidence before removing anything.</span>
    </button>
  );

  return (
    <aside className="panel briefing" aria-label="What needs attention">
      <header className="panel__head">
        <div>
          <h2>What needs attention</h2>
          <p className="muted">In {scope}.</p>
        </div>
        <button className="panel__close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      {attention.items.length === 0 && <p className="muted">Nothing stands out here. To see load and errors, scan with alarms, metrics and traces included.</p>}

      {(["high", "medium"] as const).map((p) => (
        <Fragment key={p}>
          {group(p).length > 0 && (
            <section>
              <h3>{HEADING[p]}</h3>
              <ul className="insights">{group(p).map(item)}</ul>
            </section>
          )}
          {/* What to act on comes first; then the money to save, where it can be found. */}
          {p === "high" && cleanup}
        </Fragment>
      ))}

      {group("low").length > 0 && (
        <details className="briefing__more">
          <summary>
            {HEADING.low} ({group("low").length})
          </summary>
          <ul className="insights">{group("low").map(item)}</ul>
        </details>
      )}

      {changes && (
        <details className="briefing__more">
          <summary>Since {sinceLabel(changes)}</summary>
          <ChangesCard changes={changes} ix={ix} onNode={onNode} />
        </details>
      )}
    </aside>
  );
}
