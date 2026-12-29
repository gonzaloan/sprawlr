import { useEffect, useRef, useState } from "react";
import { logErrorsOf, refreshCostSaid, type Snapshot } from "../../domain";
import { useBackend } from "../../platform";
import { whileBusy } from "../../ui/busy";

interface Props {
  current: Snapshot;
  fromScan: boolean;
  onLoad: (snap: Snapshot, source: string, fromScan: boolean) => void;
  /** Back to the demo; absent while the demo is on screen. */
  onDemo?: () => void;
}

export function ScanPanel({ current, fromScan, onLoad, onDemo }: Props) {
  const backend = useBackend();
  const desktop = backend.can.scan;
  const [profiles, setProfiles] = useState<string[]>([]);
  const [profile, setProfile] = useState("");
  const [regions, setRegions] = useState("us-east-1");
  const [telemetry, setTelemetry] = useState(true);
  const [logs, setLogs] = useState(false);
  const [busy, setBusy] = useState<null | "scan" | "health">(null);
  const [step, setStep] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!desktop) return;
    backend
      .listProfiles()
      .then((p) => {
        setProfiles(p);
        setProfile(p.includes("default") ? "default" : p[0] ?? "");
      })
      .catch((e) => setMsg(String(e)));
  }, [backend, desktop]);

  // Progress messages streamed from Rust while a scan runs.
  useEffect(() => {
    if (!desktop || !busy) return;
    let stop: (() => void) | undefined;
    backend.onProgress(setStep).then((u) => (stop = u));
    return () => stop?.();
  }, [backend, desktop, busy]);

  const run = async (kind: "scan" | "health") => {
    setBusy(kind);
    setMsg(null);
    setStep(null);
    setWarnings([]);
    try {
      const list = regions.split(/[\s,]+/).filter(Boolean);
      const r =
        kind === "scan"
          ? await backend.scan({ profile: profile || null, regions: list, health: telemetry, errorLogs: logs })
          : await backend.refreshHealth(profile || null, current);
      setWarnings(r.warnings);
      onLoad(r.snapshot, `${profile || "default credentials"}, ${kind === "scan" ? list.join(", ") : "health refreshed"}`, true);
    } catch (e) {
      setMsg(`${kind === "scan" ? "Scan" : "Refresh"} failed: ${e}. Check that the profile is signed in (aws sso login).`);
    } finally {
      setBusy(null);
      setStep(null);
    }
  };

  const open = async (f: File) => {
    try {
      const snap = JSON.parse(await f.text()) as Snapshot;
      if (!Array.isArray(snap.nodes) || !Array.isArray(snap.edges)) throw new Error("not an sprawlr snapshot");
      onLoad(snap, f.name, false);
      setMsg(null);
    } catch (e) {
      setMsg(`Could not open ${f.name}: ${e instanceof Error ? e.message : e}`);
    }
  };

  return (
    <div className="scan">
      {desktop ? (
        <>
          <label className="field">
            <span>AWS profile</span>
            <select value={profile} onChange={(e) => setProfile(e.target.value)} disabled={!!busy}>
              {profiles.length === 0 && <option value="">Default credentials</option>}
              {profiles.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Regions</span>
            <input value={regions} onChange={(e) => setRegions(e.target.value)} spellCheck={false} disabled={!!busy} />
          </label>
          <label className="check">
            <input type="checkbox" checked={telemetry} onChange={(e) => setTelemetry(e.target.checked)} disabled={!!busy} />
            <span>Include alarms, metrics and traces (a few cents of CloudWatch per scan)</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={logs} onChange={(e) => setLogs(e.target.checked)} disabled={!!busy} />
            <span>Read error lines from the last 24 hours of logs. Logs Insights bills per GB scanned; only masked patterns are kept, never the lines.</span>
          </label>
          <button className="btn" {...whileBusy(!!busy, () => run("scan"))}>
            {busy === "scan" ? "Scanning…" : "Scan account"}
          </button>
          {busy && step && (
            <p className="scan__progress" aria-live="polite">
              {step}
            </p>
          )}
          {!busy && <p className="muted small">Read-only. Secret values are never read.</p>}
        </>
      ) : (
        <p className="muted small">You are viewing a fictional demo account. Install the desktop app to map your own.</p>
      )}
      {warnings.length > 0 && (
        <details className="scan__warn">
          <summary>{warnings.length === 1 ? "1 part could not be read" : `${warnings.length} parts could not be read`}</summary>
          <ul>
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}
      <div className="scan__row">
        {desktop && fromScan && (
          <button className="btn btn--link" {...whileBusy(!!busy, () => run("health"))}>
            {busy === "health" ? "Refreshing…" : "Refresh health"}
          </button>
        )}
        <button className="btn btn--link" onClick={() => file.current?.click()}>
          Open snapshot
        </button>
        {onDemo && (
          <button className="btn btn--link" onClick={onDemo}>
            Back to the demo
          </button>
        )}
      </div>
      {desktop && fromScan && <p className="muted small">{refreshCostSaid(current.nodes.some((n) => logErrorsOf(n)))}</p>}
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
      {msg && (
        <p className="scan__msg" role="alert">
          {msg}
        </p>
      )}
    </div>
  );
}
