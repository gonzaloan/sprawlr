import { fmtCount, type AppSummary, type Attention, type Flow } from "../../domain";
import { Dot } from "../../ui/Dot";

interface Props {
  app: AppSummary;
  env: string | null;
  flows: Flow[];
  /** Red when a flow's caller sees errors, amber when they stay in the background: as in the rail. */
  flowHealth: Map<string, "alarm" | "warning">;
  attention: Attention;
  /** Code can be written for an app; absent when this build can't. */
  onCode?: () => void;
  onFlow: (id: string) => void;
  onItem: (open: { flow: string } | { node: string }) => void;
  onHover: (nodes: string[] | null) => void;
  /** Open What needs attention for the app. */
  onAttention: () => void;
  onClose: () => void;
}

const SHOWN = 4;

/** An app: what it is made of, the flows it serves, and what needs attention in it. Its components are lit. */
export function AppPanel({ app, env, flows, flowHealth, attention, onCode, onFlow, onItem, onHover, onAttention, onClose }: Props) {
  const urgent = attention.items.filter((x) => x.priority !== "low");
  return (
    <aside className="panel apppanel" aria-label={`App ${app.name}`}>
      <header className="panel__head">
        <div>
          <h2>{app.name}</h2>
          <p className="muted">
            {app.count} {app.count === 1 ? "component" : "components"}
            {env ? ` in ${env}` : app.envs.length ? ` in ${app.envs.join(" and ")}` : ""}.
          </p>
        </div>
        <button className="panel__close" aria-label="Close" onClick={onClose}>
          ×
        </button>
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
                        tone={flowHealth.get(f.id)!}
                        label={`${fmtCount(f.errors_24h)} errors a day${flowHealth.get(f.id) === "alarm" ? ", the caller sees some" : ", in the background"}`}
                      />
                    )}{" "}
                    {f.name}
                  </span>
                  {f.runs_24h !== null && <span className="muted">{fmtCount(f.runs_24h)}/day</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3>Needs attention</h3>
        {urgent.length === 0 ? (
          <p className="muted small">Nothing to act on or plan for.</p>
        ) : (
          <ul className="insights">
            {urgent.slice(0, SHOWN).map((x) => (
              <li key={x.key}>
                <button
                  className={`insight insight--${x.priority}`}
                  onClick={() => onItem(x.open)}
                  onMouseEnter={() => onHover(x.nodes)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => onHover(x.nodes)}
                  onBlur={() => onHover(null)}
                >
                  <span className="insight__about">{x.about}</span>
                  <strong>{x.title}</strong>
                </button>
              </li>
            ))}
          </ul>
        )}
        {urgent.length > SHOWN && (
          <button className="linkish small" onClick={onAttention}>
            And {urgent.length - SHOWN} more in What needs attention
          </button>
        )}
      </section>

      {onCode && (
        <button className="btn btn--small btn--quiet apppanel__code" onClick={onCode}>
          Export {app.name} as code
        </button>
      )}
    </aside>
  );
}
