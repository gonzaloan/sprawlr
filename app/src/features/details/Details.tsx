import { Fragment, useEffect, useState } from "react";
import {
  ACT_NOW_HEADROOM,
  METHOD_LABEL,
  alarmsOf,
  allowedIn,
  changesAbout,
  displayName,
  flowLabel,
  attentionHeading,
  doesHere,
  insightsOn,
  namedLine,
  subjectOf,
  whereItRuns,
  envName,
  setupOf,
  placeInFlow,
  sentence,
  fmtCount,
  fmtValue,
  fmtX,
  kindInfo,
  pluralOf,
  logErrorsOf,
  metricsOf,
  monthlyCost,
  purposeOf,
  runsAs,
  type Index,
  rawAttrs,
  settingsOf,
} from "../../domain";
import type { ArchEdge, AttentionItem, Capacity, Finding, Flow, Lifecycle } from "../../domain";
import { Dot } from "../../ui/Dot";
import { Spark } from "../../ui/Spark";
import { AllowedIn } from "./AllowedIn";
import { LogErrors } from "./LogErrors";
import { RoleAccess } from "./RoleAccess";
import { RunsAs } from "./RunsAs";
import { Settings } from "./Settings";
import { SinceLastScan } from "./SinceLastScan";
import { Talks } from "./Talks";
import { Trust } from "./Trust";

interface Props {
  ix: Index;
  id: string;
  findings: Finding[];
  /** What stops working if this fails, once asked for. */
  breaks: string[] | null;
  /** How many components depend on it: with none, there is nothing to ask. */
  dependents: number;
  /** What needs attention about it, as the list says it (the same title, the same priority). */
  insights: AttentionItem[];
  /** It has a tile (or a group) on the diagram shown. */
  drawn: boolean;
  /** The environment shown: its own is said only when it is another. */
  env: string | null;
  /** Show every environment, where one not drawn here may be. */
  onShowAll?: () => void;
  onBlast: () => void;
  onSelect: (id: string) => void;
  /** Open how sprawlr knows one of its connections. */
  onWhy: (e: ArchEdge) => void;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
  capacity?: Capacity;
  lifecycle?: Lifecycle;
  flows: Flow[];
  onFlow: (id: string) => void;
}

const LIFE: Record<Lifecycle["state"], string> = { zombie: "Costs money, looks unused", idle: "Idle", orphaned: "Orphaned" };

/**
 * One component, in the order someone asks: what it is and does here, what needs attention, how
 * it behaved in the last 24 hours, the secrets and keys it uses, then (folded) how it is set up,
 * what it talks to, and what it may do.
 */
export function Details({ ix, id, findings, breaks, dependents, insights, drawn, env, onShowAll, onBlast, onSelect, onWhy, onClose, capacity, lifecycle, flows, onFlow }: Props) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const n = ix.byId.get(id);
  if (!n) return null;
  const k = kindInfo(n);
  const isRole = n.kind.type === "iam_role";
  const external = k.layer === "external";
  // What the list says of it comes first; an alarm or a metric it already explains isn't said again.
  const { own, named } = insightsOn(insights, id);
  // An insight about another component (errors start downstream) explains nothing of this one's own alarms.
  const explained = own.length > 0;
  const mine = findings.filter((f) => f.node === id && !(explained && (f.rule === "alarm" || f.rule === "metric_alert")));
  const changes = changesAbout(ix.snap, id);
  const tight = capacity && capacity.headroom !== null && capacity.headroom < ACT_NOW_HEADROOM;
  // Where it saturates first, Needs attention already says its limit: the line under its metrics would repeat it.
  const saturates = own.some((x) => x.key.endsWith(":bottleneck"));
  const metrics = metricsOf(n);
  const logs = logErrorsOf(n);
  const topError = logs?.patterns[0];
  const alarms = alarmsOf(n);
  const roles = runsAs(ix, id);
  const tags = Object.entries(n.tags);

  const where = whereItRuns(ix, n);
  const owner = [n.app?.value, n.env ? envName(n.env.value) : null].filter(Boolean).join(" · ");
  const ownerHow = [n.app && `app ${METHOD_LABEL[n.app.method]}`, n.env && `environment ${METHOD_LABEL[n.env.method]}`].filter(Boolean).join(", ");
  const allowed = allowedIn(ix, id);
  const setup = setupOf(ix, id);
  const configured = settingsOf(n).length > 0 || Object.keys(rawAttrs(n)).length > 0 || tags.length > 0;

  const copy = () => {
    navigator.clipboard?.writeText(n.id).then(() => setCopied(true), () => {});
  };

  return (
    <aside className="panel details" aria-label={`${displayName(n)}, ${k.label}`}>
      <header className="details__head">
        <span className="res__glyph" data-layer={k.layer} aria-hidden>
          {k.glyph}
        </span>
        <div className="details__title">
          <h2>{displayName(n)}</h2>
          <p className="muted">
            {displayName(n) === n.name ? k.label : `${k.label}, deployed as ${n.name}`}
            {n.id.startsWith("arn:") && (
              <>
                {" · "}
                <button className="linkish details__copy" onClick={copy} title={n.id}>
                  {copied ? "ARN copied" : "Copy ARN"}
                </button>
              </>
            )}
          </p>
        </div>
        {onClose && (
          <button className="panel__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        )}
      </header>

      <p className="details__does">{doesHere(ix, id) ?? purposeOf(n) ?? "The scan shows nothing talking to it."}</p>
      {/* Roles, keys and secrets are never tiles: what uses one lights up, and when nothing drawn does, that is said. */}
      {!drawn && k.layer === "identity" && <p className="muted small">{pluralOf(k.label)} aren't drawn, and nothing on the diagram shown uses this one.</p>}
      {/* Anything else not drawn here is said, so the diagram isn't searched for it. */}
      {!drawn && k.layer !== "identity" && (
        <p className="muted small">
          Not on the diagram shown{n.env && envName(n.env.value) !== env ? ` (it runs in ${envName(n.env.value)})` : ""}.{" "}
          {onShowAll && (
            <button className="linkish" onClick={onShowAll}>
              Show every environment
            </button>
          )}
        </p>
      )}

      <dl className="details__meta">
        {owner && (
          <div>
            {/* With no app, what is said is its environment, under that name. */}
            <dt>{n.app ? "App" : "Environment"}</dt>
            <dd title={`How sprawlr knows: ${ownerHow}`}>{owner}</dd>
          </div>
        )}
        {where && (
          <div>
            <dt>Runs in</dt>
            <dd>{where}</dd>
          </div>
        )}
        {flows.length > 0 && (
          <div>
            <dt>Part of</dt>
            <dd>
              {flows.map((f, i) => {
                const at = placeInFlow(ix, f, id);
                return (
                  <span key={f.id}>
                    {i > 0 && ", "}
                    <button className="linkish" onClick={() => onFlow(f.id)}>
                      {flowLabel(f, env)}
                    </button>
                    {at && <span className="muted"> ({at})</span>}
                  </span>
                );
              })}
            </dd>
          </div>
        )}
      </dl>

      <div className="details__actions">
        {/* A role, a key or a secret doesn't fail on its own: what breaks is asked of what uses it. */}
        {!external && k.layer !== "identity" && dependents > 0 && (
          <button className="btn btn--small btn--quiet" onClick={onBlast} aria-pressed={breaks !== null}>
            {breaks === null ? "Show what breaks if this fails" : breaks.length === 0 ? "Nothing depends on this" : "Hide what breaks"}
          </button>
        )}
      </div>
      {breaks && breaks.length > 0 && (
        <p className="details__breaks small">
          If it fails, {breaks.length === 1 ? "this stops working" : `these ${breaks.length} stop working`}:{" "}
          {breaks.map((b, i) => (
            <Fragment key={b}>
              {i > 0 && ", "}
              <button className="linkish" onClick={() => onSelect(b)}>
                {ix.byId.get(b) ? displayName(ix.byId.get(b)!) : b}
              </button>
            </Fragment>
          ))}
          .
        </p>
      )}

      {(own.length > 0 || named.length > 0 || mine.length > 0 || lifecycle || tight || changes.length > 0) && (
        <section className="details__attention">
          <h3>{attentionHeading([...own.map((x) => x.priority), ...named.map((x) => x.priority), ...mine.map((f) => f.severity), ...(lifecycle ? ["medium" as const] : []), ...(tight ? ["high" as const] : [])])}</h3>
          {own.map((x) => (
            <div key={x.key} className={`finding finding--${x.priority}`}>
              <strong>{x.title}</strong>
              <p>{x.detail}</p>
            </div>
          ))}
          {/* Said in full on the component it is about: here, one line that opens it. */}
          {named.map((x) => (
            <div key={x.key} className={`finding finding--${x.priority}`}>
              <button className="linkish" onClick={() => onSelect(subjectOf(x))}>
                <strong>{namedLine(x)}</strong>
              </button>
            </div>
          ))}
          {mine.map((f, i) => (
            <div key={i} className={`finding finding--${f.severity}`}>
              <strong>{f.title}</strong>
              <p>{f.detail}</p>
              {f.rule === "metric_alert" && topError && (
                <p className="finding__why">
                  Most common: <code>{topError.message}</code> ({fmtCount(topError.count)} times)
                </p>
              )}
            </div>
          ))}
          {lifecycle && (
            <div className="finding finding--medium">
              <strong>
                {LIFE[lifecycle.state]}
                {lifecycle.monthly_cost !== null ? `, about ${monthlyCost(lifecycle.monthly_cost)} a month` : ""}
              </strong>
              <p>{lifecycle.reason}</p>
            </div>
          )}
          {tight && !saturates && (
            <div className="finding finding--high">
              <strong>Reaches its limit at {fmtX(capacity.headroom!)} today's traffic</strong>
              <p>
                {sentence(capacity.basis)}. Limit: {capacity.limit}.
              </p>
            </div>
          )}
          <SinceLastScan rows={changes} />
        </section>
      )}

      {(metrics.length > 0 || alarms.length > 0 || logs || (capacity && !tight && !saturates)) && (
        <section>
          <h3>Last 24 hours</h3>
          {alarms.map((al) => (
            <div key={al.name} className={`alarm alarm--${al.state.toLowerCase()}`} title={al.reason ?? undefined}>
              <Dot tone={al.state === "ALARM" ? "alarm" : al.state === "OK" ? "ok" : "unknown"} />
              <span className="alarm__name">{al.name}</span>
              {/* "OK" read as "fine" beside the errors it lets through: it only says the alarm isn't firing. */}
              <span className="muted">{al.state === "ALARM" ? "firing" : al.state === "OK" ? "not firing" : "no data"}</span>
            </div>
          ))}
          {metrics.length > 0 && (
            <ul className="metrics">
              {metrics.map((m) => (
                <li key={m.key} className={m.alert ? "is-bad" : undefined}>
                  <span className="metrics__label">{m.label}</span>
                  <Spark values={m.values} width={96} height={22} tone={m.alert ? "alarm" : "ink"} label={`${m.label}, last 24 hours`} />
                  <span className="metrics__value">
                    {fmtValue(m.summary, m.unit)}
                    <small>{m.summary_label}</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {capacity && !tight && !saturates && (
            <p className="muted small">
              {sentence(capacity.basis)}. {capacity.headroom !== null ? `Reaches its limit at ${fmtX(capacity.headroom)} today's traffic.` : "No limit in sight."}
            </p>
          )}
          {logs && <LogErrors logs={logs} />}
        </section>
      )}

      {isRole && <Trust ix={ix} role={n} onSelect={onSelect} />}

      {!external && (setup.secrets.length > 0 || setup.keys.length > 0) && (
        <section>
            <dl className="facts facts--settings details__setup">
              {setup.secrets.length > 0 && (
                <>
                  <dt>Reads secrets</dt>
                  <dd>
                    {setup.secrets.map((x, i) => (
                      <span key={x.id}>
                        {i > 0 && ", "}
                        <button className="linkish" onClick={() => onSelect(x.id)}>
                          {displayName(x)}
                        </button>
                      </span>
                    ))}
                  </dd>
                </>
              )}
              {setup.keys.length > 0 && (
                <>
                  <dt>Encrypted with</dt>
                  <dd>
                    {setup.keys.map((x, i) => (
                      <span key={x.id}>
                        {i > 0 && ", "}
                        <button className="linkish" onClick={() => onSelect(x.id)}>
                          {displayName(x)}
                        </button>
                      </span>
                    ))}
                  </dd>
                </>
              )}
            </dl>
        </section>
      )}

      {!external && configured && (
        <details className="details__more details__config">
          <summary>Configuration</summary>
          <Settings ix={ix} node={n} />
          {tags.length > 0 && (
            <details className="details__more">
              <summary>Tags ({tags.length})</summary>
              <dl className="facts facts--tags">
                {tags.map(([key, v]) => (
                  <div key={key} className="facts__pair">
                    <dt>{key}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </details>
      )}

      <Talks ix={ix} id={id} onSelect={onSelect} onWhy={onWhy} />

      {isRole ? (
        <section>
          <h3>What it may do</h3>
          <RoleAccess ix={ix} role={n} onSelect={onSelect} />
        </section>
      ) : (
        !external &&
        (roles.length > 0 || allowed.length > 0) && (
          <details className="details__more details__perms">
            <summary>
              Permissions
              {roles.length > 0 && (
                <span className="muted">
                  {" "}
                  · runs as {roles.map(displayName).join(", ")}
                </span>
              )}
            </summary>
            {roles.length > 0 && <RunsAs ix={ix} roles={roles} onSelect={onSelect} />}
            <AllowedIn allowed={allowed} onSelect={onSelect} />
          </details>
        )
      )}
    </aside>
  );
}
