import { useState } from "react";
import { fmtCount, logErrorsOf, logGroupsOf, type ArchNode, type LogErrors } from "../../domain";
import { whileBusy } from "../../ui/busy";
import { Icon } from "../../ui/Icon";

interface Props {
  node: ArchNode;
  /** Opens a page of the AWS console; left out where there is no account behind the diagram. */
  onAws?: (url: string) => void;
  /** Reads this component's error lines again, and answers what could not be read. */
  onRead?: () => Promise<string[]>;
}

type Reading = { is: "idle" } | { is: "busy" } | { is: "done"; warnings: string[] } | { is: "failed"; why: string };

/** Where a component's logs are, and the errors in them: read here when asked, masked. */
export function Logs({ node, onAws, onRead }: Props) {
  const [reading, setReading] = useState<Reading>({ is: "idle" });
  const errors = logErrorsOf(node);
  const groups = logGroupsOf(node);
  // One group opens from the top of the panel; several are named here.
  const links = onAws && groups.length > 1 ? groups.filter((g) => g.url) : [];
  const canRead = onRead && groups.length > 0;
  // With no account behind it, the panel can't open them: it says where they would.
  const elsewhere = !onAws && groups.length > 0;
  if (!errors && !links.length && !canRead && !elsewhere) return null;

  const read = async () => {
    setReading({ is: "busy" });
    try {
      setReading({ is: "done", warnings: await onRead!() });
    } catch (e) {
      setReading({ is: "failed", why: String(e) });
    }
  };

  return (
    <section className="logs">
      <h3>{errors ? "Errors in logs" : "Logs"}</h3>
      {errors && <Patterns errors={errors} />}
      {(links.length > 0 || canRead) && (
        <div className="logs__actions">
          {canRead && (
            <button className="btn btn--small btn--quiet" {...whileBusy(reading.is === "busy", read)}>
              {reading.is === "busy" ? "Reading its logs…" : errors ? "Read them again" : "Read its errors"}
            </button>
          )}
          {links.map((g) => (
            <button key={g.name} className="btn btn--small btn--quiet" onClick={() => onAws!(g.url!)} title={g.name}>
              {g.name} <Icon name="out" size={14} />
            </button>
          ))}
        </div>
      )}
      <div role="status">
        {reading.is === "failed" && <p className="logs__failed small">{reading.why}</p>}
        {reading.is === "done" && reading.warnings.length > 0 && <p className="logs__failed small">{reading.warnings.join(" ")}</p>}
        {reading.is === "done" && !reading.warnings.length && !errors && <p className="muted small">{noGroup(groups.map((g) => g.name), node.region)}</p>}
      </div>
      {elsewhere && <p className="muted small">In your own account, its logs open in CloudWatch from here.</p>}
      {canRead && (
        <p className="muted small">
          {errors ? "Logs Insights bills per GB scanned, each time." : "Error lines of the last 24 hours. Logs Insights bills per GB scanned; only masked patterns are kept, never the lines."}
        </p>
      )}
    </section>
  );
}

/** Nothing was read because there was nothing to read: a function that never ran has no log group. */
const noGroup = (names: string[], region: string | null) => `${names.length === 1 ? `There is no log group ${names[0]}` : `None of its log groups exists`} in ${region ?? "its region"}.`;

function Patterns({ errors }: { errors: LogErrors }) {
  return (
    <>
      {errors.total === 0 ? (
        <p className="muted small">No error lines in the last {errors.hours} hours.</p>
      ) : (
        <ul className="errs">
          {errors.patterns.map((p) => (
            <li key={p.message}>
              <code className="errs__msg">{p.message}</code>
              <span className="errs__meta">
                <strong>{fmtCount(p.count)}</strong> {p.count === 1 ? "time" : "times"}
                {p.last_seen ? <>, last at {when(p.last_seen)}</> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        From {errors.log_groups.join(", ")}, last {errors.hours} hours{errors.read_at ? `, read ${when(errors.read_at)}` : ""}. Numbers, ids and values are masked; raw lines are never stored.
      </p>
    </>
  );
}

/** "2026-11-24 11:52:03.120" (UTC) or an ISO time → "11:52" today, "Nov 23, 11:52" before. */
function when(t: string): string {
  const d = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(t) ? t : t.replace(" ", "T") + "Z");
  if (Number.isNaN(d.getTime())) return "";
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${time}`;
}
