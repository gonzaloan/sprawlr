import {
  ACT_NOW_HEADROOM,
  chargedElsewhere,
  displayName,
  flowErrors,
  flowLabel,
  fmtCount,
  fmtValue,
  fmtX,
  handsWorkOn,
  hasErrors,
  LEAST_ERRORS,
  limitsIn,
  nameList,
  pressure,
  stageLabel,
  type Capacity,
  type Flow,
  type FlowStep,
  type AttentionItem,
  type Index,
} from "../../domain";

interface Props {
  ix: Index;
  flow: Flow;
  steps: FlowStep[];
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
export function StepsPanel({ ix, flow, steps, capacity, hot, onHot, onNode, onClose, flows, also }: Props) {
  const name = (id: string) => {
    const n = ix.byId.get(id);
    return n ? displayName(n) : id;
  };
  const stages = [...new Set(steps.map((s) => s.stage))];
  const weakest = limitsIn(capacity.values(), new Set(flow.nodes)).order[0];
  const errors = flowErrors(flow, steps);
  const { at: errorsAt, callerSees: callerErrors, seen, seenAt, unexplained, behind } = errors;
  const why = weakest ? pressure(ix, errors, weakest.node) : null;
  // The caller's errors already say which component reaches its limit first: no second line for it.
  // A request has a caller waiting; a schedule or an event doesn't, and all its errors are said as one.
  const asked = flow.trigger === "internet";
  const toldWhy = asked && callerErrors.length > 0 && !!why;
  const link = (id: string) => (
    <button className="linkish" onClick={() => onNode(id)}>
      {name(id)}
    </button>
  );
  const said = (id: string) => {
    const t = errors.top.get(id);
    return t ? (
      <>
        : <code className="steps__msg" title="Numbers (N), ids and addresses in log lines are masked; the raw lines are never stored.">{t.message}</code>.
      </>
    ) : (
      "."
    );
  };
  const elsewhere = chargedElsewhere(flow, flows);
  const partOf = (id: string) => (seenAt && id !== seenAt && callerErrors.some(([c]) => c === id) ? `${fmtCount(errorsAt.get(id))} of those ${fmtCount(seen)}` : null);

  return (
    <aside className="panel steps" aria-label={`Flow: ${flow.name}`}>
      <header className="panel__head">
        <div>
          <h2>{flowLabel(flow, flow.env)}</h2>
          <p className="muted">
            {flow.trigger === "internet"
              ? "Starts with a request from the internet"
              : flow.trigger === "event"
                ? "Starts when data arrives"
                : "Starts on its own: a schedule, a manual run or a caller outside the scan"}
            {flow.env ? `, in ${flow.env}` : ""}.
          </p>
        </div>
        {onClose && (
          <button className="panel__close" aria-label="Close the flow" onClick={onClose}>
            ×
          </button>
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
              <dt>Caller errors a day</dt>
              <dd className={seen >= LEAST_ERRORS ? "is-bad" : undefined}>
                {seen < LEAST_ERRORS && errors.unmeasured.caller.length ? "Not measured" : fmtCount(seen)}
              </dd>
            </div>
            {/* Only a flow that hands work on has a background to count. */}
            {handsWorkOn(steps) && (
              <div>
                <dt>Background errors a day</dt>
                <dd className={errors.background >= LEAST_ERRORS ? "is-bad" : undefined}>
                  {errors.background < LEAST_ERRORS && errors.unmeasured.background.length ? "Not measured" : fmtCount(errors.background)}
                </dd>
              </div>
            )}
          </>
        ) : (
          <div>
            <dt>Errors a day</dt>
            <dd className={hasErrors(flow) ? "is-bad" : undefined}>
              {!hasErrors(flow) && errors.unmeasured.background.length ? "Not measured" : fmtCount(flow.errors_24h)}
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
      {/* A zero where nothing counts errors isn't "none": say where they aren't counted. */}
      {(flow.unmeasured ?? []).length > 0 && (
        <p className="muted small">
          Errors aren't counted at {nameList(flow.unmeasured!.map(name))}: no error metric there, and no error logs read. A scan with error logs on counts
          them where they write to CloudWatch Logs.
        </p>
      )}
      {(errors.worst || (weakest && weakest.headroom < 10)) && (
        <ul className="steps__facts">
          {/* A request's caller first: what people notice. Then what fails where nobody waits. */}
          {/* One fact a line: what the caller sees, where it starts, and the limit behind it. */}
          {asked && callerErrors.length > 0 && (
            <li className="is-bad">
              The caller sees {fmtCount(seen)} errors a day, at {link(seenAt!)}
              {said(seenAt!)}
            </li>
          )}
          {asked &&
            callerErrors
              .filter(([id]) => id !== seenAt)
              .map(([id, n]) => (
                <li key={id} className="is-bad">
                  {fmtCount(n)} of them start at {link(id)}
                  {said(id)}
                </li>
              ))}
          {asked && callerErrors.length > 0 && unexplained >= LEAST_ERRORS && <li className="is-bad">sprawlr sees no cause for the other {fmtCount(unexplained)}.</li>}
          {asked && callerErrors.length > 0 && why && (
            <li className={weakest!.headroom < ACT_NOW_HEADROOM ? "is-bad" : undefined}>
              {name(why.node)} {why.verb} {link(weakest!.node)}, the first component to reach its limit: at {fmtX(weakest!.headroom)} today's traffic ({weakest!.basis}).
            </li>
          )}
          {behind && (
            <li className="is-bad">
              {asked ? "In the background" : "Most errors are at"}
              {asked ? `, ${fmtCount(errors.background)} a day, most at ` : " "}
              {link(behind[0])}
              {asked ? "" : ` (${fmtCount(behind[1])} a day)`}
              {said(behind[0])}
              {asked && callerErrors.length === 0 && " The caller doesn't see them."}
            </li>
          )}
          {/* A far-off limit isn't something to look at: only one within ten times today's traffic is said. */}
          {weakest && !toldWhy && weakest.headroom < 10 && (
            <li className={weakest.headroom < ACT_NOW_HEADROOM ? "is-bad" : undefined}>
              {link(weakest.node)} reaches its limit first, at {fmtX(weakest.headroom)} today's traffic ({weakest.basis}).
            </li>
          )}
        </ul>
      )}

      {/* The rest of what marks this flow in the rail, so its dot is never unexplained. */}
      {also.length > 0 && (
        <ul className="steps__facts" aria-label="Also in What needs attention">
          {also.map((x) => (
            <li key={x.key} className={x.priority === "high" ? "is-bad" : x.priority === "medium" ? "is-warn" : undefined}>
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
                    onFocus={() => onHot(x.n)}
                    onBlur={() => onHot(null)}
                    onClick={() => onNode(x.to)}
                  >
                    <span className="steps__n" aria-hidden>
                      {x.n}
                    </span>
                    <span>
                      <span className="sr-only">Step {x.n}: </span>
                      {name(x.from)} <span className="muted">{x.verb}</span> <strong>{name(x.to)}</strong>
                      {x.evidence === "permitted" && <span className="steps__iam"> Allowed by IAM</span>}
                      {errorsAt.has(x.to) && <span className="steps__errors"> {partOf(x.to) ?? `${fmtCount(errorsAt.get(x.to))} errors a day`}</span>}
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
