import { useState } from "react";
import { partsKept, type StartableApp } from "../../domain";

/** Start the drawing from an app, saying how much of it the drawing keeps. */
export function StartFrom({
  apps,
  onStartFrom,
  lead,
  primary = false,
}: {
  apps: StartableApp[];
  onStartFrom: (app: string) => void;
  lead: string;
  primary?: boolean;
}) {
  const [app, setApp] = useState(apps[0].app);
  const shown = apps.find((a) => a.app === app) ?? apps[0];
  return (
    <section className="startfrom">
      <p className="muted small">{lead}</p>
      <div className="design__row">
        {apps.length > 1 ? (
          <select
            aria-label="App"
            className="design__grow"
            value={shown.app}
            onChange={(e) => setApp(e.target.value)}
          >
            {apps.map((a) => (
              <option key={a.app} value={a.app}>
                {partsKept(a)}
              </option>
            ))}
          </select>
        ) : (
          <span className="design__grow design__choice">
            {partsKept(shown)}
          </span>
        )}
        <button
          className={`btn btn--small${primary ? "" : " btn--quiet"}`}
          onClick={() => onStartFrom(shown.app)}
        >
          Start from {shown.app}
        </button>
      </div>
    </section>
  );
}
