import { flowLabel, runsSaid, type AppSummary, type Flow, type Place } from "../../domain";
import { Dot } from "../../ui/Dot";
import { Icon } from "../../ui/Icon";
import type { UiIcon } from "../../ui/icons";

interface Props {
  place: Place;
  flows: Flow[];
  /** Each flow's mark: as the most urgent item about it, said by their titles. */
  flowHealth: Map<string, { tone: "alarm" | "warning"; said: string }>;
  apps: AppSummary[];
  /** Red when something in the app is to act on now, amber when only to plan for. */
  appTones: Map<string, "alarm" | "warning" | null>;
  onPlace: (p: Place) => void;
  /** The environment shown: a flow's name doesn't repeat it. */
  env: string | null;
  /** How many resources of the account look unused; none while drawing. */
  unused: number;
}

/** How a flow starts: someone asks, something arrives, or the clock. */
const STARTS: Record<Flow["trigger"], UiIcon> = { internet: "request", event: "arrival", self_started: "clock" };

/** What a row is, with its mark on the corner when something in it needs a look. */
function Lead({ icon, tone, said }: { icon: UiIcon; tone?: "alarm" | "warning" | null; said?: string }) {
  return (
    <span className="rail__lead">
      <Icon name={icon} size={18} />
      {tone && <Dot tone={tone} label={said} />}
    </span>
  );
}

/** Where to look: the whole account, a flow drawn as numbered steps, or an app lit up; or a service to draw. Picking one
 *  frames it, even the one on screen; × and Escape close it. */
export function Rail({ place, flows, flowHealth, apps, appTones, onPlace, env, unused }: Props) {
  const on = (p: Place) => JSON.stringify(p) === JSON.stringify(place);
  return (
    <nav className="rail" aria-label="Flows and apps">
      <button className={`rail__item${place.kind === "overview" ? " is-on" : ""}`} aria-current={place.kind === "overview" || undefined} onClick={() => onPlace({ kind: "overview" })}>
        <Lead icon="account" />
        <span className="rail__name">Whole account</span>
      </button>
      {unused > 0 && (
        <button className={`rail__item${place.kind === "cleanup" ? " is-on" : ""}`} aria-current={place.kind === "cleanup" || undefined} onClick={() => onPlace({ kind: "cleanup" })}>
          <Lead icon="unused" />
          <span className="rail__name">Probably not needed</span>
          <span className="rail__meta">{unused}</span>
        </button>
      )}
      <button
        className={`rail__item${place.kind === "design" ? " is-on" : ""}`}
        aria-current={place.kind === "design" || undefined}
        onClick={() => onPlace({ kind: "design" })}
      >
        <Lead icon="design" />
        <span className="rail__name">Design a service</span>
      </button>

      {flows.length > 0 && (
        <>
          <h2 className="rail__h" title="How a request or an event moves through the system">
            Flows
          </h2>
          {flows.map((f) => {
            const p: Place = { kind: "flow", id: f.id };
            return (
              <button key={f.id} className={`rail__item${on(p) ? " is-on" : ""}`} aria-current={on(p) || undefined} onClick={() => onPlace(p)}>
                <Lead icon={STARTS[f.trigger]} tone={flowHealth.get(f.id)?.tone} said={flowHealth.get(f.id)?.said} />
                <span className="rail__name">{flowLabel(f, env)}</span>
                {f.runs_24h !== null && <span className="rail__meta">{runsSaid(f)}</span>}
              </button>
            );
          })}
        </>
      )}

      {apps.length > 0 && (
        <>
          <h2 className="rail__h" title="Resources grouped by tags, stacks and names">
            Apps
          </h2>
          {apps.map((a) => {
            const p: Place = { kind: "app", name: a.name };
            return (
              <button key={a.name} className={`rail__item${on(p) ? " is-on" : ""}`} aria-current={on(p) || undefined} onClick={() => onPlace(p)}>
                <Lead icon="app" tone={appTones.get(a.name)} said={appTones.get(a.name) === "alarm" ? "Something to act on now" : "Something to plan for"} />
                <span className="rail__name">{a.name}</span>
              </button>
            );
          })}
        </>
      )}

    </nav>
  );
}
