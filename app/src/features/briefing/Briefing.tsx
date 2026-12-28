import { Fragment, type FocusEvent } from "react";
import { foldRepeats, foldsGoodToKnow, newSaid, overTitle, sinceLabel, timeAgo, URGENCY, type Attention, type AttentionItem, type Changes, type Index, type Priority } from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { Changed } from "../changes/Changed";
import { ChangesCard } from "../changes/ChangesCard";

interface Props {
  ix: Index;
  attention: Attention;
  /** "prod", "checkout in prod", "the whole account"… */
  scope: string;
  /** The scan read alarms, metrics or traces: without them, nothing urgent here means little. */
  measured: boolean;
  /** What changed since the previous scan, when known. */
  changes?: Changes | null;
  onNode: (id: string) => void;
  /** A flow, with the component to select in it, if any. */
  onFlow: (id: string, node?: string) => void;
  onClose: () => void;
  /** The components an item is about, while the pointer is on it. */
  onHover: (nodes: string[] | null) => void;
}

/** What deserves attention here, most urgent first; each item opens what it is about. */
export function Briefing({ ix, attention, scope, measured, changes, onNode, onFlow, onClose, onHover }: Props) {
  const open = (x: AttentionItem) => ("flow" in x.open ? onFlow(x.open.flow, x.open.node) : onNode(x.open.node));
  const folds = foldsGoodToKnow(attention.items);
  const group = (p: Priority) => attention.items.filter((x) => x.priority === p);
  // A click focuses too; only a keyboard's focus lights what an item is about, as the pointer does.
  const focused = (x: AttentionItem) => (e: FocusEvent<HTMLElement>) => e.currentTarget.matches(":focus-visible") && onHover(x.nodes);
  const item = (x: AttentionItem) => (
    <li key={x.key}>
      <button
        className="insight"
        onClick={() => open(x)}
        onMouseEnter={() => onHover(x.nodes)}
        onMouseLeave={() => onHover(null)}
        onFocus={focused(x)}
        onBlur={() => onHover(null)}
      >
        {overTitle(x) && <span className="insight__about">{overTitle(x)}</span>}
        {x.fresh && changes && <span className="changes__tag changes__tag--new">{newSaid(changes)}</span>}
        <strong>{x.title}</strong>
        {/* What to act on now says why; the rest is a title to pick from, and its panel says the rest. */}
        {x.priority === "high" && x.detail && <span className="insight__detail">{x.detail}</span>}
        {changes && <Changed rows={x.changed} since={changes} />}
      </button>
    </li>
  );

  const list = (p: Priority) => (
    <ul className="insights">
      {foldRepeats(group(p)).map(({ item: first, more }) => (
        <Fragment key={first.key}>
          {item(first)}
          {more.length > 0 && (
            <li>
              <details className="briefing__more">
                <summary>{more.length} more like this</summary>
                <ul className="insights">{more.map(item)}</ul>
              </details>
            </li>
          )}
        </Fragment>
      ))}
    </ul>
  );

  return (
    <aside className="panel briefing" aria-label="What needs attention">
      <header className="panel__head">
        <div>
          <h2>What needs attention</h2>
          {!folds && measured && <p className="muted">Nothing to act on or plan for in {scope}.</p>}
        </div>
        <CloseButton label="Close" onClick={onClose} />
      </header>

      {!folds && !measured && <p className="muted">To see errors and load, scan with alarms, metrics and traces on.</p>}

      {URGENCY.filter((u) => (u.priority !== "low" || !folds) && group(u.priority).length > 0).map((u) => (
        <section key={u.priority}>
          <h3 className={`prio prio--${u.priority}`}>{u.said}</h3>
          {list(u.priority)}
        </section>
      ))}

      {folds && group("low").length > 0 && (
        <details className="briefing__more">
          <summary>
            Good to know ({group("low").length})
          </summary>
          {list("low")}
        </details>
      )}

      {changes && (
        <details className="briefing__more">
          <summary>
            Since {sinceLabel(changes)} <span className="muted small">({timeAgo(changes.since, new Date())})</span>
          </summary>
          <ChangesCard changes={changes} listed={new Set(attention.items.map((x) => x.changeKey))} ix={ix} onNode={onNode} />
        </details>
      )}
    </aside>
  );
}
