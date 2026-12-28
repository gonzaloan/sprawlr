import { Fragment, useEffect, useState, type ReactNode } from "react";
import {
  METHOD_LABEL,
  alarmsOf,
  adminsOver,
  allowedIn,
  changesAbout,
  DAY_TOTAL,
  dayReadSaid,
  displayName,
  flowLabel,
  byUrgency,
  alreadyTold,
  findingSaid,
  saysUnused,
  URGENCY,
  saidHere,
  insightsOn,
  namedLine,
  newSaid,
  nothingHappened,
  subjectOf,
  whereItRuns,
  envName,
  setupOf,
  permissionsSaid,
  placeInFlow,
  takenOnBy,
  fmtCount,
  fmtValue,
  kindInfo,
  pluralOf,
  consoleUrl,
  loadSaid,
  logErrorsOf,
  logGroupsOf,
  metricsOf,
  monthlyCost,
  purposeOf,
  runsAs,
  type Index,
  goesUnfed,
  settingsBeside,
  settingsOf,
  differsSaid,
} from "../../domain";
import type { ArchEdge, ArchNode, AttentionItem, Capacity, ChangeRow, Finding, Flow, Lifecycle, Priority } from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { Dot } from "../../ui/Dot";
import { Icon } from "../../ui/Icon";
import { KindMark } from "../../ui/KindMark";
import { Spark } from "../../ui/Spark";
import { AllowedIn } from "./AllowedIn";
import { Changed } from "../changes/Changed";
import { Breaks, type Broken } from "./Breaks";
import { Logs } from "./Logs";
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
  /** What stops working if this fails, and the flows that stop or go on in part, once asked for. */
  breaks: Broken | null;
  /** Whether anything depends on it: with nothing, there is nothing to ask. */
  dependedOn: boolean;
  /** What needs attention about it, as the list says it (the same title, the same priority). */
  insights: AttentionItem[];
  /** The tile it shares with others on the diagram, when it has none of its own. */
  group?: { label: string; onOpen: () => void };
  /** Opens a page of the AWS console; left out where there is no account behind the diagram. */
  onAws?: (url: string) => void;
  /** Reads one component's error lines, and answers what could not be read. */
  onReadErrors?: (id: string) => Promise<string[]>;
  /** It has a tile (or a group) on the diagram shown. */
  drawn: boolean;
  /** The environment shown: its own is said only when it is another. */
  env: string | null;
  /** Show every environment, where one not drawn here may be. */
  onShowAll?: () => void;
  onBlast: () => void;
  /** Another component's name, as the diagram gives it. */
  called: (n: ArchNode) => string;
  onSelect: (id: string) => void;
  /** Opens how sprawlr knows one of its connections; null when it has no line on the diagram. */
  whyOf: (e: ArchEdge) => (() => void) | null;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
  capacity?: Capacity;
  lifecycle?: Lifecycle;
  flows: Flow[];
  onFlow: (id: string) => void;
  /** Opens its app; left out when that is what is shown, or there is nothing of it to show. */
  onApp?: () => void;
}

/** One thing the panel says of the component: what, why, and what to do about it. */
interface Note {
  key: string;
  priority: Priority;
  title: string;
  detail?: string;
  why?: ReactNode;
  action?: string | null;
  /** Said in full on another component: opens it. */
  open?: () => void;
  /** The scan before didn't have it. */
  fresh?: boolean;
  /** Settings that changed on the other components it is about. */
  changed?: ChangeRow[];
}

/**
 * One component, in the order someone asks: what it is and does here, what needs attention, how
 * it behaved in the last 24 hours, the secrets and keys it uses, then (folded) how it is set up,
 * what it talks to, and what it may do.
 */
export function Details({ ix, id, findings, breaks, dependedOn, insights, group, onAws, onReadErrors, drawn, env, onShowAll, onBlast, called, onSelect, whyOf, onClose, capacity, lifecycle, flows, onFlow, onApp }: Props) {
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
  // Its alarms and metrics stay in the figures of the last 24 hours, where they are read.
  const mine = findings.filter((f) => f.node === id && !alreadyTold(f, insights));
  // That it is new goes with its name; what changed in it has its own list.
  const about = changesAbout(ix.snap, id);
  const isNew = about.some((r) => r.tag === "new");
  const changes = about.filter((r) => r.tag !== "new");
  // Where it reaches its limit first, Needs attention already says its limit: the line under its metrics would repeat it.
  const saturates = own.some((x) => x.key.endsWith(":bottleneck"));
  const metrics = metricsOf(n);
  const quiet = nothingHappened(metrics);
  const logs = logErrorsOf(n);
  const topError = logs?.patterns[0];
  const alarms = alarmsOf(n);
  const notes = byUrgency<Note>(
    [
      ...own.map((x) => ({ key: x.key, priority: x.priority, title: x.title, detail: x.detail, action: x.action, fresh: x.fresh, changed: x.changed.filter((r) => r.id !== id) })),
      ...named.map((x) => ({ key: x.key, priority: x.priority, title: namedLine(x), detail: x.key.startsWith("finding:") ? x.detail : undefined, open: () => onSelect(subjectOf(x)) })),
      ...mine.map((f, i) => ({
        key: `${f.rule}:${i}`,
        priority: f.severity,
        ...findingSaid(f),
        why: f.rule === "metric_alert" && topError && (
          <p className="finding__why">
            Most common: <code>{topError.message}</code> ({fmtCount(topError.count)} times)
          </p>
        ),
      })),
      ...(lifecycle && !mine.some(saysUnused)
        ? [
            {
              key: "unused",
              priority: "low" as const,
              title: `Probably not needed${lifecycle.monthly_cost !== null ? `, about ${monthlyCost(lifecycle.monthly_cost)} a month` : ""}`,
              detail: lifecycle.reason,
            },
          ]
        : []),
    ],
    (x) => x.priority,
  );
  const page = onAws ? consoleUrl(n) : null;
  // With several log groups, the Logs section names each.
  const groups = logGroupsOf(n);
  const logsPage = onAws && groups.length === 1 ? groups[0].url : null;
  const roles = runsAs(ix, id);
  const tags = Object.entries(n.tags);

  const where = whereItRuns(ix, n);
  // Its environment is the one shown over the diagram, unless it is another or every one is shown.
  const itsEnv = n.env && envName(n.env.value) !== env ? envName(n.env.value) : null;
  const owner = [n.app?.value, itsEnv].filter(Boolean).join(" · ");
  const ownerHow = [n.app && `app ${METHOD_LABEL[n.app.method]}`, n.env && `environment ${METHOD_LABEL[n.env.method]}`].filter(Boolean).join(", ");
  const allowed = allowedIn(ix, id);
  const admins = adminsOver(ix, id);
  const setup = setupOf(ix, id);
  const settings = settingsOf(n, (id) => (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : undefined));
  const beside = settingsBeside(ix, n);
  const configured = settings.length > 0 || tags.length > 0;
  const does = saidHere(ix, id, called);

  const copy = () => {
    navigator.clipboard?.writeText(n.id).then(() => setCopied(true), () => {});
  };

  const noted = (which: Priority[]) =>
    URGENCY.filter((u) => which.includes(u.priority)).map(({ priority, said }) => {
      const here = notes.filter((x) => x.priority === priority);
      return here.length ? (
        <section key={priority} className="details__attention">
          <h3 className={`prio prio--${priority}`}>{said}</h3>
          {here.map((x) => (
            <div key={x.key} className={`finding finding--${priority}`}>
              {x.fresh && ix.snap.changes && <span className="changes__tag changes__tag--new">{newSaid(ix.snap.changes)}</span>}
              {x.open ? (
                <button className="linkish" onClick={x.open}>
                  <strong>{x.title}</strong>
                </button>
              ) : (
                <strong>{x.title}</strong>
              )}
              {x.detail && <p>{x.detail}</p>}
              {ix.snap.changes && <Changed rows={x.changed ?? []} since={ix.snap.changes} />}
              {x.why}
              {x.action && <p className="insight__action">{x.action}</p>}
            </div>
          ))}
        </section>
      ) : null;
    });
  // What fails and what it logged come first: what is only good to know waits below them, unless it is all there is.
  const pressing = notes.some((x) => x.priority !== "low") || !!topError;
  const toAct = noted(["high", "medium"]);
  const toKnow = noted(["low"]);

  return (
    <aside className="panel details" aria-label={`${called(n)}, ${k.label}`}>
      <header className="details__head">
        <KindMark of={n} />
        <div className="details__title">
          <h2>{called(n)}</h2>
          <p className="muted">
            {n.kind.type === "internet" ? "Whoever calls from outside your account" : called(n) === n.name ? k.label : `${k.label}, deployed as ${n.name}`}
            {isNew && ix.snap.changes && ` · ${newSaid(ix.snap.changes)}`}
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
          <CloseButton onClick={onClose} label="Close" />
        )}
      </header>

      {/* What assumes a role is its first section, each with its panel a click away. */}
      {!(isRole && takenOnBy(ix, id).length > 0) && (
        <p className="details__does">
          {does?.map((p, i) =>
            typeof p === "string" ? (
              p
            ) : (
              <button key={i} className="linkish" onClick={() => onSelect(p.id)}>
                {p.text}
              </button>
            ),
          ) ??
            purposeOf(n) ??
            "The scan shows nothing talking to it."}
        </p>
      )}
      {group && (
        <p className="muted small">
          On the diagram, one of{" "}
          <button className="linkish" onClick={group.onOpen}>
            {group.label}
          </button>
          .
        </p>
      )}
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
            <dd title={`How sprawlr knows: ${ownerHow}`}>
              {n.app && onApp ? (
                <>
                  <button className="linkish" onClick={onApp}>
                    {n.app.value}
                  </button>
                  {itsEnv && ` · ${itsEnv}`}
                </>
              ) : (
                owner
              )}
            </dd>
          </div>
        )}
        {/* A role runs nowhere: what assumes it does. */}
        {where && !isRole && (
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
        {logsPage && (
          <button className="btn btn--small btn--quiet" onClick={() => onAws!(logsPage)} title="Its last 24 hours in CloudWatch">
            Logs <Icon name="out" size={14} />
          </button>
        )}
        {page && (
          <button className="btn btn--small btn--quiet" onClick={() => onAws!(page)}>
            Open in AWS <Icon name="out" size={14} />
          </button>
        )}
        {/* A role, a key or a secret doesn't fail on its own: what breaks is asked of what uses it. */}
        {n.kind.type !== "internet" && k.layer !== "identity" && dependedOn && (
          <button className="btn btn--small btn--quiet" onClick={onBlast} aria-pressed={breaks !== null}>
            {breaks === null ? "Show what breaks if this fails" : "Hide what breaks"}
          </button>
        )}
      </div>
      {breaks && <Breaks ix={ix} breaks={breaks} unfed={goesUnfed(ix, id)} env={env} onSelect={onSelect} onFlow={onFlow} />}

      {!pressing && toKnow}
      {toAct}
      {changes.length > 0 && (
        <section className="details__attention">
          <SinceLastScan rows={changes} />
        </section>
      )}

      <Logs key={id} node={n} onAws={onAws} onRead={onReadErrors && (() => onReadErrors(id))} />

      {(metrics.length > 0 || alarms.length > 0 || (capacity && !saturates)) && (
        <section>
          <h3>{dayReadSaid(ix.snap.taken_at, new Date())}</h3>
          {alarms.map((al) => (
            <div key={al.name} className={`alarm alarm--${al.state.toLowerCase()}`} title={al.reason ?? undefined}>
              <Dot tone={al.state === "ALARM" ? "alarm" : al.state === "OK" ? "ok" : "unknown"} />
              <span className="alarm__name">{al.name}</span>
              {/* "OK" read as "fine" beside the errors it lets through: it only says the alarm isn't firing. */}
              <span className="muted">{al.state === "ALARM" ? "alarm firing" : al.state === "OK" ? "alarm not firing" : "alarm without data"}</span>
            </div>
          ))}
          {quiet && <p className="muted small">{quiet}</p>}
          {metrics.length > 0 && !quiet && (
            <ul className="metrics">
              {metrics.map((m) => (
                <li key={m.key} className={m.alert ? "is-bad" : undefined}>
                  <span className="metrics__label">{m.label}</span>
                  <Spark values={m.values} width={96} height={22} tone={m.alert ? "alarm" : "ink"} label={`${m.label}, last 24 hours`} />
                  <span className="metrics__value">
                    {fmtValue(m.summary, m.unit)}
                    {/* A total is of the day the heading names; "latest" is not. */}
                    {m.summary_label !== DAY_TOTAL && <small>{m.summary_label}</small>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {capacity && !saturates && (
            <p className="muted small">
              {loadSaid(capacity)}
            </p>
          )}
        </section>
      )}

      {pressing && toKnow}

      {isRole && <Trust ix={ix} role={n} onSelect={onSelect} />}

      {!external && (setup.secrets.length > 0 || setup.keys.length > 0) && (
        <section>
            <dl className="facts facts--settings details__setup">
              {([["Reads secrets", setup.secrets], ["Encrypted with", setup.keys]] as const).map(
                ([label, of]) =>
                  of.length > 0 && (
                    <Fragment key={label}>
                      <dt>{label}</dt>
                      <dd>
                        {of.map((x, i) => (
                          <span key={x.id}>
                            {i > 0 && ", "}
                            <button className="linkish" onClick={() => onSelect(x.id)}>
                              {displayName(x)}
                            </button>
                            {setup.byIam.has(x.id) && " (allowed by IAM)"}
                          </span>
                        ))}
                      </dd>
                    </Fragment>
                  ),
              )}
            </dl>
        </section>
      )}

      {!external && configured && (
        <details className="details__more details__config">
          <summary>
            Configuration
            {beside.size > 0 && <span className="muted"> · {differsSaid(beside)}</span>}
          </summary>
          <Settings settings={settings} beside={beside} />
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

      <Talks ix={ix} id={id} onSelect={onSelect} whyOf={whyOf} />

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
              <span className="muted"> · {permissionsSaid(roles, allowed, admins.length)}</span>
            </summary>
            {roles.length > 0 && <RunsAs ix={ix} roles={roles} onSelect={onSelect} />}
            <AllowedIn allowed={allowed} admins={admins} onSelect={onSelect} />
          </details>
        )
      )}
    </aside>
  );
}
