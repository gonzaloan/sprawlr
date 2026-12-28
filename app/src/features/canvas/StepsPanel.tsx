import { Fragment } from "react";
import {
  changesAbout,
  chargedElsewhere,
  FAR_HEADROOM,
  flowErrors,
  flowLabel,
  fmtCount,
  fmtValue,
  fmtX,
  handsWorkOn,
  hasErrors,
  LEAST_ERRORS,
  limitsIn,
  mostCommon,
  insightsOf,
  limitUrgency,
  nameList,
  pressure,
  scanTimeSaid,
  stageLabel,
  type Capacity,
  type Flow,
  type FlowStep,
  type Priority,
  type ArchNode,
  type AttentionItem,
  type Index,
} from "../../domain";
import { CloseButton } from "../../ui/CloseButton";
import { Changed } from "../changes/Changed";

const TONE: Record<Priority, string | undefined> = { high: "is-bad", medium: "is-warn", low: undefined };
/** In place of a number: words, so not as large as one. */
const NOT_MEASURED = <span className="stats__none">Not measured</span>;
/** The count the numbers above give, all in one place. */
const allOf = (n: number, where = "") => (Math.round(n) === 1 ? `The one${where} is` : `All ${fmtCount(n)}${where} are`);

interface Props {
  ix: Index;
  flow: Flow;
  /** The environment shown: the flow's own is said only when it is another. */
  env: string | null;
  steps: FlowStep[];
  /** A component's name, as the diagram gives it. */
  called: (n: ArchNode) => string;
  capacity: Map<string, Capacity>;
  hot: number | null;
  onHot: (n: number | null) => void;
  onNode: (id: string) => void;
  /** Its ×. Left out when the panel has a way back, named, that does the same. */
  onClose?: () => void;
  /** Every flow: a component this one goes through may have its errors charged to another. */
  flows: Flow[];
  /** What else What needs attention says of this flow, beyond its errors and its first limit. */
  also: AttentionItem[];
}

/** A flow told as the numbered steps drawn on the diagram: what answers the caller, then what follows. */
export function StepsPanel({ ix, flow, env, steps, called, capacity, hot, onHot, onNode, onClose, flows, also }: Props) {
  const name = (id: string) => {
    const n = ix.byId.get(id);
    return n ? called(n) : id;
  };
  const stages = [...new Set(steps.map((s) => s.stage))];
  const weakest = limitsIn(capacity.values(), new Set(flow.nodes)).order[0];
  const errors = flowErrors(flow, steps);
  const { at: errorsAt, callerSees: callerErrors, seen, seenAt, unexplained, behind } = errors;
  const why = weakest ? pressure(ix, errors, weakest.node) : null;
  const urgency = weakest ? limitUrgency(insightsOf(ix.snap), weakest.node) : null;
  // A request has a caller waiting; a schedule or an event doesn't, and all its errors are said as one.
  const asked = flow.trigger === "internet";
  const selfStarted = flow.trigger === "self_started";
  const elsewhereEnv = flow.env !== env ? flow.env : null;
  const slowest = insightsOf(ix.snap).insights.find((x) => x.kind === "slow_hop" && x.flow === flow.id)?.nodes[0];
  // One failure shows at each component it crosses: the caller sees it at the outermost, and it starts further in.
  const starts = callerErrors.filter(([id]) => id !== seenAt);
  const link = (id: string) => (
    <button className="linkish" onClick={() => onNode(id)}>
      {name(id)}
    </button>
  );
  const said = (id: string) => {
    const t = mostCommon(ix.byId.get(id));
    return t ? (
      <>
        {t.share ? ". Most common in its logs: " : ": "}
        <code className="steps__msg" title="Numbers (N), ids and addresses in log lines are masked; the raw lines are never stored.">{t.message}</code>
        {t.share && `, ${t.share}`}.
      </>
    ) : (
      "."
    );
  };
  const elsewhere = chargedElsewhere(flow, flows);
  // All of them in the last few hours isn't a daily trickle: when they came is said under the numbers.
  const aDay = flow.errors_within_h ? "" : " a day";
  // What was changed in a component that fails is the first thing to look at.
  const changedAt = (id: string) => ix.snap.changes && <Changed key={id} rows={changesAbout(ix.snap, id).filter((r) => r.tag === "changed")} since={ix.snap.changes} />;
  const partOf = (id: string) => (seenAt && id !== seenAt && callerErrors.some(([c]) => c === id) ? `${fmtCount(errorsAt.get(id))} of those ${fmtCount(seen)}` : null);

  return (
    <aside className="panel steps" aria-label={`Flow: ${flow.name}`}>
      <header className="panel__head">
        <div>
          <h2>{flowLabel(flow, flow.env)}</h2>
          {/* Its first step says what starts it, unless nothing drawn does. */}
          {(selfStarted || elsewhereEnv) && (
            <p className="muted">
              {selfStarted ? "Starts on its own: a schedule, a manual run or a caller outside the scan" : "Runs"}
              {elsewhereEnv && ` in ${elsewhereEnv}`}.
            </p>
          )}
        </div>
        {onClose && (
          <CloseButton label="Close the flow" onClick={onClose} />
        )}
      </header>

      <dl className="stats">
        <div>
          <dt>{flow.trigger === "self_started" ? "Runs in the last 24 h" : "Runs a day"}</dt>
          <dd>{fmtCount(flow.runs_24h)}</dd>
        </div>
        {/* What the caller sees and what fails where nobody waits are two different numbers. */}
        {flow.trigger === "internet" ? (
          <>
            <div>
              <dt>Caller errors{aDay}</dt>
              <dd className={seen >= LEAST_ERRORS ? "is-bad" : undefined}>
                {seen < LEAST_ERRORS && errors.unmeasured.caller.length ? NOT_MEASURED : fmtCount(seen)}
              </dd>
            </div>
            {/* Only a flow that hands work on has a background to count. */}
            {handsWorkOn(steps) && (
              <div>
                <dt>Background errors{aDay}</dt>
                <dd className={errors.background >= LEAST_ERRORS ? "is-bad" : undefined}>
                  {errors.background < LEAST_ERRORS && errors.unmeasured.background.length ? NOT_MEASURED : fmtCount(errors.background)}
                </dd>
              </div>
            )}
          </>
        ) : (
          <div>
            <dt>Errors{aDay}</dt>
            <dd className={hasErrors(flow) ? "is-bad" : undefined}>
              {!hasErrors(flow) && errors.unmeasured.background.length ? NOT_MEASURED : fmtCount(flow.errors_24h)}
            </dd>
          </div>
        )}
        {/* Only a request has a caller waiting for it: a schedule or an event doesn't. */}
        {flow.trigger === "internet" && flow.sync_latency_ms !== null && (
          <div>
            <dt>Caller waits</dt>
            <dd>{fmtValue(flow.sync_latency_ms, "ms")}</dd>
          </div>
        )}
      </dl>
      {flow.errors_within_h && (
        <p className="steps__since">
          All of these errors came in the {flow.errors_within_h === 1 ? "hour" : `${flow.errors_within_h} hours`} before the scan {scanTimeSaid(ix.snap.taken_at, new Date())}.
        </p>
      )}
      {/* A zero where nothing counts errors isn't "none": say where they aren't counted. */}
      {(flow.unmeasured ?? []).length > 0 && (
        <p className="muted small">
          Errors aren't counted at {nameList(flow.unmeasured!.map(name))}: no error metric there, and no error logs read. A scan with error logs on counts
          them where they write to CloudWatch Logs.
        </p>
      )}
      {/* What the numbers above don't say: where the caller's errors start, what fails where nobody waits, and the limit ahead. */}
      {(errors.worst || slowest || (weakest && weakest.headroom < FAR_HEADROOM)) && (
        <ul className="steps__facts">
          {seenAt && (
            <li className="is-bad">
              {starts.length === 0 ? (
                <>
                  {allOf(seen)} at {link(seenAt)}
                  {said(seenAt)}
                </>
              ) : (
                starts.map(([id, n], i) => (
                  <Fragment key={id}>
                    {i === 0 ? `${fmtCount(n)} of the ${fmtCount(seen)} start` : ` ${fmtCount(n)} start`} at {link(id)}
                    {said(id)}
                  </Fragment>
                ))
              )}
              {starts.length > 0 && unexplained >= LEAST_ERRORS && ` No cause seen for the other ${fmtCount(unexplained)}.`}
              {(starts.length ? starts.map(([id]) => id) : [seenAt]).map(changedAt)}
            </li>
          )}
          {behind && (
            <li className="is-bad">
              {behind[1] < errors.background ? `${fmtCount(behind[1])} of the ${fmtCount(errors.background)}${asked ? " in the background" : ""} are` : allOf(behind[1], asked ? " in the background" : "")} at{" "}
              {link(behind[0])}
              {said(behind[0])}
              {changedAt(behind[0])}
            </li>
          )}
          {slowest && <li>{link(slowest)} is most of what the caller waits.</li>}
          {/* A far-off limit isn't something to look at: only one within ten times today's traffic is said. */}
          {weakest && weakest.headroom < FAR_HEADROOM && (
            <li className={urgency ? TONE[urgency] : undefined}>
              {link(weakest.node)}
              {why && `, which ${name(why.node)} ${why.verb},`} reaches its limit first, at {fmtX(weakest.headroom)} today's traffic ({weakest.basis}).
            </li>
          )}
        </ul>
      )}

      {/* The rest of what marks this flow in the rail, so its dot is never unexplained. */}
      {also.length > 0 && (
        <ul className="steps__facts" aria-label="Also in What needs attention">
          {also.map((x) => (
            <li key={x.key} className={TONE[x.priority]}>
              <button className="linkish" onClick={() => onNode(x.nodes[0])}>
                {x.title}
              </button>
              .
            </li>
          ))}
        </ul>
      )}

      {elsewhere.map((c) => (
        <p key={c.node} className="muted small">
          {link(c.node)}'s errors are counted with “{c.flow}”{c.count + LEAST_ERRORS < c.total ? `, ${fmtCount(c.count)} of its ${fmtCount(c.total)} a day` : `, all ${fmtCount(c.total)} a day`}
          {c.oftener !== null && c.oftener >= 2 ? `: it runs ${fmtX(c.oftener)} as often as this one.` : "."}
        </p>
      ))}

      {stages.map((s) => (
        <section key={s}>
          <h3>{stageLabel(flow, s)}</h3>
          <ol className="steps__list">
            {steps
              .filter((x) => x.stage === s)
              .map((x) => (
                <li key={x.n}>
                  <button
                    className={`steps__step${hot === x.n ? " is-hot" : ""}`}
                    onMouseEnter={() => onHot(x.n)}
                    onMouseLeave={() => onHot(null)}
                    // A click focuses too, and coming back to the panel: only a keyboard's focus lights the step, as the pointer does.
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && onHot(x.n)}
                    onBlur={() => onHot(null)}
                    onClick={() => onNode(x.to)}
                  >
                    <span className={`steps__n${errors.failingSteps.has(x.n) ? " is-bad" : ""}`} aria-hidden>
                      {x.n}
                    </span>
                    <span>
                      <span className="sr-only">Step {x.n}: </span>
                      {name(x.from)} <span className="muted">{x.verb}</span> <strong>{name(x.to)}</strong>
                      {x.evidence === "permitted" && <span className="steps__iam"> Allowed by IAM</span>}
                      {errorsAt.has(x.to) && <span className="steps__errors"> {partOf(x.to) ?? `${fmtCount(errorsAt.get(x.to))} errors${aDay}`}</span>}
                    </span>
                  </button>
                </li>
              ))}
          </ol>
        </section>
      ))}

    </aside>
  );
}
