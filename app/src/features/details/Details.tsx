import { useEffect, useState } from "react";
import {
  METHOD_LABEL,
  alarmsOf,
  allowedIn,
  changesAbout,
  displayName,
  doesHere,
  envName,
  setupOf,
  flowSteps,
  fmtCount,
  fmtValue,
  fmtX,
  kindInfo,
  logErrorsOf,
  metricsOf,
  purposeOf,
  runsAs,
  vpcOf,
  zonesOf,
  type Index,
  rawAttrs,
  settingsOf,
} from "../../domain";
import type { ArchEdge, Capacity, Finding, Flow, Lifecycle } from "../../domain";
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
  blastCount: number | null;
  onBlast: () => void;
  onSelect: (id: string) => void;
  /** Open how sprawlr knows one of its connections. */
  onWhy: (e: ArchEdge) => void;
  onClose: () => void;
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
export function Details({ ix, id, findings, blastCount, onBlast, onSelect, onWhy, onClose, capacity, lifecycle, flows, onFlow }: Props) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  const n = ix.byId.get(id);
  if (!n) return null;
  const k = kindInfo(n);
  const vpc = vpcOf(ix, n);
  const isRole = n.kind.type === "iam_role";
  const external = k.layer === "external";
  const zones = zonesOf(ix, n);
  const mine = findings.filter((f) => f.node === id);
  const changes = changesAbout(ix.snap, id);
  const tight = capacity && capacity.headroom !== null && capacity.headroom < 1.5;
  const metrics = metricsOf(n);
  const logs = logErrorsOf(n);
  const topError = logs?.patterns[0];
  const alarms = alarmsOf(n);
  const roles = runsAs(ix, id);
  const tags = Object.entries(n.tags);

  const where = external
    ? n.kind.type === "internet"
      ? "Anyone on the internet"
      : "Outside your AWS account"
    : [vpc ? vpc.name : isRole ? null : "No VPC", n.region, zones.length > 1 ? `${zones.length} AZs` : zones[0]].filter(Boolean).join(", ");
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
          <p className="muted">{displayName(n) === n.name ? k.label : `${k.label}, deployed as ${n.name}`}</p>
        </div>
        <button className="panel__close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      <p className="details__does">{doesHere(ix, id) ?? purposeOf(n) ?? "The scan shows nothing talking to it."}</p>

      <dl className="details__meta">
        {owner && (
          <div>
            <dt>App</dt>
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
                const n = flowSteps(ix, f).find((x) => x.to === id)?.n;
                return (
                  <span key={f.id}>
                    {i > 0 && ", "}
                    <button className="linkish" onClick={() => onFlow(f.id)}>
                      {f.name}
                    </button>
                    <span className="muted"> ({n ? `step ${n}` : "starts here"})</span>
                  </span>
                );
              })}
            </dd>
          </div>
        )}
      </dl>

      <div className="details__actions">
        {!external && (
          <button className="btn btn--small btn--quiet" onClick={onBlast} aria-pressed={blastCount !== null}>
            {blastCount === null ? "Show what breaks if this fails" : blastCount === 0 ? "Nothing depends on this" : `${blastCount} depend on this · hide`}
          </button>
        )}
        {n.id.startsWith("arn:") && (
          <button className="btn btn--small btn--quiet" onClick={copy} title={n.id}>
            {copied ? "Copied" : "Copy ARN"}
          </button>
        )}
      </div>

      {(mine.length > 0 || lifecycle || tight || changes.length > 0) && (
        <section className="details__attention">
          <h3>Needs attention</h3>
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
                {lifecycle.monthly_cost !== null ? `, about $${lifecycle.monthly_cost.toFixed(2)} a month` : ""}
              </strong>
              <p>{lifecycle.reason}</p>
            </div>
          )}
          {tight && (
            <div className="finding finding--high">
              <strong>Reaches its limit at {fmtX(capacity.headroom!)} today's traffic</strong>
              <p>
                {capacity.basis}. Limit: {capacity.limit}.
              </p>
            </div>
          )}
          <SinceLastScan rows={changes} />
        </section>
      )}

      {(metrics.length > 0 || alarms.length > 0 || logs || (capacity && !tight)) && (
        <section>
          <h3>Last 24 hours</h3>
          {alarms.map((al) => (
            <div key={al.name} className={`alarm alarm--${al.state.toLowerCase()}`} title={al.reason ?? undefined}>
              <Dot tone={al.state === "ALARM" ? "alarm" : al.state === "OK" ? "ok" : "unknown"} />
              <span className="alarm__name">{al.name}</span>
              <span className="muted">{al.state === "ALARM" ? "firing" : al.state === "OK" ? "OK" : "no data"}</span>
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
          {capacity && !tight && (
            <p className="muted small">
              {capacity.basis}. {capacity.headroom !== null ? `Reaches its limit at ${fmtX(capacity.headroom)} today's traffic.` : "No limit in sight."}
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
          <Settings node={n} />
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
