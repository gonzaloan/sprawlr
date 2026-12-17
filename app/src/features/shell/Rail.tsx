import { flowLabel, runsSaid, type AppSummary, type Flow, type Place } from "../../domain";
import { Dot } from "../../ui/Dot";

interface Props {
  place: Place;
  flows: Flow[];
  /** "alarm" when a flow's caller sees errors, "warning" when they stay in the background. */
  /** Each flow's mark: as the most urgent item about it, said by their titles. */
  flowHealth: Map<string, { tone: "alarm" | "warning"; said: string }>;
  apps: AppSummary[];
  /** Red when something in the app is to act on now, amber when only to plan for. */
  appTones: Map<string, "alarm" | "warning" | null>;
  onPlace: (p: Place) => void;
  /** The environment shown: a flow's name doesn't repeat it. */
  env: string | null;
}

/** Where to look: the whole account, a flow drawn as numbered steps, or an app lit up; or a service to draw. Picking one
 *  frames it, even the one on screen; × and Escape close it. */
export function Rail({ place, flows, flowHealth, apps, appTones, onPlace, env }: Props) {
  const on = (p: Place) => JSON.stringify(p) === JSON.stringify(place);
  return (
    <nav className="rail" aria-label="Flows and apps">
      <button className={`rail__item rail__item--home${place.kind === "overview" ? " is-on" : ""}`} aria-current={place.kind === "overview" || undefined} onClick={() => onPlace({ kind: "overview" })}>
        Whole account
      </button>
      <button
        className={`rail__item${place.kind === "design" ? " is-on" : ""}`}
        aria-current={place.kind === "design" || undefined}
        onClick={() => onPlace({ kind: "design" })}
      >
        Design a service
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
                <span className="rail__name">
                  {flowHealth.has(f.id) && (
                    <Dot
                      tone={flowHealth.get(f.id)!.tone}
                      label={flowHealth.get(f.id)!.said}
                    />
                  )}
                  {flowLabel(f, env)}
                </span>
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
                <span className="rail__name">
                  {appTones.get(a.name) && <Dot tone={appTones.get(a.name)!} label={appTones.get(a.name) === "alarm" ? "Something to act on now" : "Something to plan for"} />}
                  {a.name}
                </span>
              </button>
            );
          })}
        </>
      )}

    </nav>
  );
}
