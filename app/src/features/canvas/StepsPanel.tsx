import { displayName, flowErrors, fmtCount, pressure, fmtValue, fmtX, limitsIn, stageLabel, type Capacity, type Flow, type FlowStep, type Index } from "../../domain";

interface Props {
  ix: Index;
  flow: Flow;
  steps: FlowStep[];
  capacity: Map<string, Capacity>;
  hot: number | null;
  onHot: (n: number | null) => void;
  onNode: (id: string) => void;
  onClose: () => void;
}

/** A flow told as the numbered steps drawn on the diagram: what answers the caller, then what follows. */
export function StepsPanel({ ix, flow, steps, capacity, hot, onHot, onNode, onClose }: Props) {
  const name = (id: string) => {
    const n = ix.byId.get(id);
    return n ? displayName(n) : id;
  };
  const stages = [...new Set(steps.map((s) => s.stage))];
  const weakest = limitsIn(capacity.values(), new Set(flow.nodes)).order[0];
  const errors = flowErrors(flow, steps);
  const { at: errorsAt, worst, worstAnswers, callerSees: callerErrors } = errors;
  const why = weakest ? pressure(ix, errors, weakest.node) : null;
  // The caller's errors already say which component reaches its limit first: no second line for it.
  const toldWhy = !!worst && !worstAnswers && callerErrors.length > 0 && !!why;
  const link = (id: string) => (
    <button className="linkish" onClick={() => onNode(id)}>
      {name(id)}
    </button>
  );
  const said = (id: string) => {
    const t = errors.top.get(id);
    return t ? (
      <>
        : <code className="steps__msg">{t.message}</code>.
      </>
    ) : (
      "."
    );
  };

  return (
    <aside className="panel steps" aria-label={`Flow: ${flow.name}`}>
      <header className="panel__head">
        <div>
          <h2>{flow.name}</h2>
          <p className="muted">
            {flow.trigger === "internet"
              ? "Starts with a request from the internet"
              : flow.trigger === "event"
                ? "Starts when data arrives"
                : "Starts on its own: a schedule, a manual run or a caller outside the scan"}
            {flow.env ? `, in ${flow.env}` : ""}.
          </p>
        </div>
        <button className="panel__close" aria-label="Close the flow" onClick={onClose}>
          ×
        </button>
      </header>

      <dl className="stats">
        <div>
          <dt>Runs a day</dt>
          <dd>{fmtCount(flow.runs_24h)}</dd>
        </div>
        <div>
          <dt>Errors a day</dt>
          <dd className={flow.errors_24h > 0 ? "is-bad" : undefined}>{fmtCount(flow.errors_24h)}</dd>
        </div>
        {flow.sync_latency_ms !== null && (
          <div>
            <dt>Caller waits</dt>
            <dd>{fmtValue(flow.sync_latency_ms, "ms")}</dd>
          </div>
        )}
      </dl>
      {(worst || weakest) && (
        <ul className="steps__facts">
          {worst && (
            <li>
              Most errors are at {link(worst[0])} ({fmtCount(worst[1])} a day), {worstAnswers ? "while the caller waits" : "in the background"}
              {said(worst[0])}
            </li>
          )}
          {worst && !worstAnswers && (
            <li>
              {callerErrors.length ? (
                <>
                  The caller sees {fmtCount(callerErrors.reduce((n, [, c]) => n + c, 0))} a day, at{" "}
                  {callerErrors.map(([id], i) => (
                    <span key={id}>
                      {i > 0 && ", "}
                      {link(id)}
                      {said(id)}
                    </span>
                  ))}
                  {why && (
                    <>
                      {" "}
                      {name(why.node)} {why.verb} {link(weakest!.node)}, the first component to reach its limit: at {fmtX(weakest!.headroom)} today's traffic ({weakest!.basis}).
                    </>
                  )}
                </>
              ) : (
                "The caller doesn't see them."
              )}
            </li>
          )}
          {weakest && !toldWhy && (
            <li className={weakest.headroom < 1.5 ? "is-bad" : undefined}>
              {link(weakest.node)} reaches its limit first, at {fmtX(weakest.headroom)} today's traffic ({weakest.basis}).
            </li>
          )}
        </ul>
      )}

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
                      {errorsAt.has(x.to) && <span className="steps__errors"> {fmtCount(errorsAt.get(x.to))} errors a day</span>}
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
