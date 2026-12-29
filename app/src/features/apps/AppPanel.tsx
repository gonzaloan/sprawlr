import { envName, flowLabel, kindInfo, overTitle, runsSaid, URGENCY, withEnv, type AppSummary, type ArchNode, type Attention, type AttentionItem, type Flag, type Flow, type Neighbour } from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { Dot } from "../../ui/Dot";
import { Icon } from "../../ui/Icon";
import { Member } from "../../ui/Member";

/** An app of more components than this folds their list: it is long, and the diagram has them lit. */
const LISTED = 8;

interface Props {
  app: AppSummary;
  /** What it is made of, as `partsOf` orders it, and what the diagram calls each. */
  parts: ArchNode[];
  /** Who else it talks to. */
  neighbours: Neighbour[];
  flags: ReadonlyMap<string, Flag>;
  called: (n: ArchNode) => string;
  onNode: (id: string) => void;
  env: string | null;
  flows: Flow[];
  /** Each flow's mark: as the most urgent item about it, said by their titles. */
  flowHealth: Map<string, { tone: "alarm" | "warning"; said: string }>;
  attention: Attention;
  onFlow: (id: string) => void;
  onItem: (open: AttentionItem["open"]) => void;
  onHover: (nodes: string[] | null) => void;
  /** Starts a drawing from it, to change it there; left out where too little of it can be drawn. */
  onDesign?: () => void;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
}

/** An app: what it is made of, the flows it serves, and what needs attention in it. Its components are lit. */
export function AppPanel({ app, parts, neighbours, flags, called, onNode, env, flows, flowHealth, attention, onFlow, onItem, onHover, onDesign, onClose }: Props) {
  // Its environment is said when more than one is shown, or when it isn't the one shown.
  const named = (n: ArchNode) => {
    const its = n.env ? envName(n.env.value) : undefined;
    return withEnv(called(n), app.envs.length > 1 || (env !== null && its !== env) ? its : undefined);
  };
  const urgent = attention.items.filter((x) => x.priority !== "low");
  return (
    <aside className="panel apppanel" aria-label={`App ${app.name}`}>
      <header className="panel__head">
        <div>
          <h2>{app.name}</h2>
          {!env && app.envs.length > 0 && <p className="muted">Runs in {app.envs.join(" and ")}.</p>}
        </div>
        {onClose && <CloseButton label="Close" onClick={onClose} />}
      </header>

      {flows.length > 0 && (
        <section>
          <h3>Flows</h3>
          <ul className="conns">
            {flows.map((f) => (
              <li key={f.id}>
                <button className="conn conn--flow" onClick={() => onFlow(f.id)}>
                  <span className="conn__name">
                    {flowHealth.has(f.id) && (
                      <Dot
                        tone={flowHealth.get(f.id)!.tone}
                        label={flowHealth.get(f.id)!.said}
                      />
                    )}{" "}
                    {flowLabel(f, env)}
                  </span>
                  {f.runs_24h !== null && <span className="muted">{runsSaid(f)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {urgent.length === 0 && <p className="muted small">Nothing to act on or plan for.</p>}
      {URGENCY.map(({ priority, said }) => {
        const items = urgent.filter((x) => x.priority === priority);
        return items.length ? (
          <section key={priority}>
            <h3 className={`prio prio--${priority}`}>{said}</h3>
            <ul className="insights">
              {items.map((x) => (
                <li key={x.key}>
                  <button
                    className="insight"
                    onClick={() => onItem(x.open)}
                    onMouseEnter={() => onHover(x.nodes)}
                    onMouseLeave={() => onHover(null)}
                    onFocus={() => onHover(x.nodes)}
                    onBlur={() => onHover(null)}
                  >
                    {overTitle(x) && <span className="insight__about">{overTitle(x)}</span>}
                    <strong>{x.title}</strong>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}

      <details className="details__more" open={parts.length <= LISTED}>
        <summary>Components ({parts.length})</summary>
        <ul className="members">
          {parts.map((n) => (
            <Member key={n.id} node={n} name={named(n)} says={kindInfo(n).label} flag={flags.get(n.id)} onOpen={() => onNode(n.id)} onHover={(on) => onHover(on ? [n.id] : null)} />
          ))}
        </ul>
      </details>

      {neighbours.length > 0 && (
        <details className="details__more" open={neighbours.length <= LISTED}>
          <summary>Talks to ({neighbours.length})</summary>
          <ul className="members">
            {neighbours.map(({ node: n, said }) => (
              <Member key={n.id} node={n} name={named(n)} says={[n.app?.value, said.join(", ")].filter(Boolean).join(" · ")} flag={flags.get(n.id)} onOpen={() => onNode(n.id)} onHover={(on) => onHover(on ? [n.id] : null)} />
            ))}
          </ul>
        </details>
      )}

      {onDesign && (
        <section>
          <button className="btn btn--small btn--quiet" onClick={onDesign}>
            <Icon name="design" size={14} /> Design from {app.name}
          </button>
          <p className="muted small">Draws a new version of it. Nothing changes in your account.</p>
        </section>
      )}
    </aside>
  );
}
