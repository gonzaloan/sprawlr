import { useState } from "react";


export function StartFrom({ apps, onStartFrom, lead, primary = false }: { apps: string[]; onStartFrom: (app: string) => void; lead: string; primary?: boolean }) {
  const [app, setApp] = useState(apps[0]);
  return (
    <section>
      <p className="muted small">{lead}</p>
      <div className="design__row">
        <select aria-label="App" className="design__grow" value={app} onChange={(e) => setApp(e.target.value)}>
          {apps.map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <button className={`btn btn--small${primary ? "" : " btn--quiet"}`} onClick={() => onStartFrom(app)}>
          Start from {app}
        </button>
      </div>
    </section>
  );
}
