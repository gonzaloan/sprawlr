import { Fragment, useLayoutEffect, useRef, type FocusEvent } from "react";
import { monthlyCost, overTitle, sinceLabel, timeAgo, type Attention, type AttentionItem, type Changes, type Index, type Priority } from "../../domain";
import { ChangesCard } from "../changes/ChangesCard";
import { leaveList, listLeftAt } from "./listPlace";

interface Props {
  ix: Index;
  attention: Attention;
  /** "prod", "checkout in prod", "the whole account"… */
  scope: string;
  /** Set when the list is an app's: what is unused belongs to no app, so it is counted here instead. */
  cleanupIn?: string;
  /** What changed since the previous scan, when known. */
  changes?: Changes | null;
  onNode: (id: string) => void;
  /** A flow, with the component to select in it, if any. */
  onFlow: (id: string, node?: string) => void;
  onCleanup: () => void;
  onClose: () => void;
  /** The components an item is about, while the pointer is on it. */
  onHover: (nodes: string[] | null) => void;
}

const HEADING: Record<Priority, string> = { high: "Act now", medium: "Plan for it", low: "Good to know" };

/** What deserves attention here, most urgent first; each item opens what it is about. */
export function Briefing({ ix, attention, scope, cleanupIn, changes, onNode, onFlow, onCleanup, onClose, onHover }: Props) {
  const list = useRef<HTMLElement>(null);
  const back = listLeftAt(ix, scope);
  const leave = (key: string) => leaveList(ix, scope, { top: list.current?.scrollTop ?? 0, key });
  // Only on arriving: open, the list keeps its own place, and switching environment leaves the focus where it is.
  useLayoutEffect(() => {
    if (!back || !list.current) return;
    list.current.scrollTop = back.top;
    list.current.querySelector<HTMLElement>(`[data-key="${CSS.escape(back.key)}"]`)?.focus({ preventScroll: true });
  }, []);
  const open = (x: AttentionItem) => {
    leave(x.key);
    return "flow" in x.open ? onFlow(x.open.flow, x.open.node) : onNode(x.open.node);
  };
  const group = (p: Priority) => attention.items.filter((x) => x.priority === p);
  // A click focuses too; only a keyboard's focus lights what an item is about, as the pointer does.
  const focused = (x: AttentionItem) => (e: FocusEvent<HTMLElement>) => e.currentTarget.matches(":focus-visible") && onHover(x.nodes);
  const item = (x: AttentionItem) => (
    <li key={x.key}>
      <button
        className={`insight insight--${x.priority}`}
        data-key={x.key}
        onClick={() => open(x)}
        onMouseEnter={() => onHover(x.nodes)}
        onMouseLeave={() => onHover(null)}
        onFocus={focused(x)}
        onBlur={() => onHover(null)}
      >
        {overTitle(x) && <span className="insight__about">{overTitle(x)}</span>}
        <strong>{x.title}</strong>
        <span className="insight__detail">{x.detail}</span>
        {x.action && <span className="insight__action">{x.action}</span>}
      </button>
    </li>
  );

  const cleanup = attention.cleanup.count > 0 && (
    <button
      className="brief-card"
      data-key="cleanup"
      onClick={() => {
        leave("cleanup");
        onCleanup();
      }}
    >
      <span className="brief-card__eyebrow">Probably not needed{cleanupIn ? ` in ${cleanupIn}` : ""}</span>
      <strong>
        {attention.cleanup.count} {attention.cleanup.count === 1 ? "resource" : "resources"}
        {attention.cleanup.monthly > 0 ? `, about ${monthlyCost(attention.cleanup.monthly)} a month` : ""}
      </strong>
      <span className="muted">Idle, orphaned or left behind: money to save. Review the evidence before removing anything.</span>
    </button>
  );

  return (
    <aside className="panel briefing" aria-label="What needs attention" ref={list}>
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
          {/* What to act on and plan for comes first; then the money to save. */}
          {p === "medium" && cleanup}
        </Fragment>
      ))}

      {group("low").length > 0 && (
        <details className="briefing__more" open={group("low").some((x) => x.key === back?.key) || undefined}>
          <summary>
            {HEADING.low} ({group("low").length})
          </summary>
          <ul className="insights">{group("low").map(item)}</ul>
        </details>
      )}

      {changes && (
        <details className="briefing__more">
          <summary>
            Since {sinceLabel(changes)} <span className="muted small">({timeAgo(changes.since, new Date())})</span>
          </summary>
          <ChangesCard changes={changes} ix={ix} onNode={onNode} />
        </details>
      )}
    </aside>
  );
}
