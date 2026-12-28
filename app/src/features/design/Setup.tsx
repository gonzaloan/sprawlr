import { useRef } from "react";
import { configure, DESIGN_DEFAULTS, DESIGN_RUNTIMES, KEY_TYPES, typedKey, type Design, type DesignComponent, type DesignSettings, type KeyAttribute } from "../../domain";
import { AWS_NAME, type Change } from "./shared";

const MEMORY_MB = [128, 256, 512, 1024, 2048, 4096, 10240];
const TIMEOUT_S = [3, 10, 30, 60, 300, 900];

const memorySaid = (mb: number) => (mb >= 1024 && mb % 1024 === 0 ? `${mb / 1024} GB` : `${mb} MB`);
const timeSaid = (s: number) => (s >= 60 && s % 60 === 0 ? `${s / 60} min` : `${s} s`);
/** The usual choices, and the one it has. */
const withIts = (usual: number[], its: number) => [...new Set([...usual, its])].sort((a, b) => a - b);

/** How a component runs, or keeps its data: what its kind needs said beyond its name. */
export function Setup({ design, of: c, onChange }: { design: Design; of: DesignComponent; onChange: Change }) {
  const set = (change: DesignSettings) => onChange(configure(design, c.id, change), undefined, `setup:${c.id}:${Object.keys(change)[0]}`);
  const s = { ...DESIGN_DEFAULTS, ...c.settings };

  if (c.kind === "lambda_function")
    return (
      <div className="design__row">
        <label className="field design__grow">
          Runs
          <select value={s.runtime} onChange={(e) => set({ runtime: e.target.value })}>
            {!DESIGN_RUNTIMES.some((r) => r.id === s.runtime) && <option value={s.runtime}>{s.runtime}</option>}
            {DESIGN_RUNTIMES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Memory
          <select value={s.memory_mb} onChange={(e) => set({ memory_mb: Number(e.target.value) })}>
            {withIts(MEMORY_MB, s.memory_mb).map((mb) => (
              <option key={mb} value={mb}>
                {memorySaid(mb)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Timeout
          <select value={s.timeout_s} onChange={(e) => set({ timeout_s: Number(e.target.value) })}>
            {withIts(TIMEOUT_S, s.timeout_s).map((t) => (
              <option key={t} value={t}>
                {timeSaid(t)}
              </option>
            ))}
          </select>
        </label>
      </div>
    );

  const recovery = (
    <label className="check">
      <input type="checkbox" checked={!!s.recovery} onChange={(e) => set({ recovery: e.target.checked })} />
      <span>
        {c.kind === "dynamo_table" ? "Point-in-time recovery" : "Keep old versions"}
        <span className="muted">
          {c.kind === "dynamo_table" ? "Restore it as it was at any second of the last 35 days. AWS bills it by size." : "Bring back what is deleted or overwritten. AWS bills each version kept."}
        </span>
      </span>
    </label>
  );

  if (c.kind === "s3_bucket") return recovery;
  if (c.kind === "dynamo_table")
    return (
      <>
        <div className="design__keys">
          <KeyField label="Key" value={c.settings?.key} blank={DESIGN_DEFAULTS.key} onChange={(key) => set({ key })} />
          <KeyField label="Sort key" value={c.settings?.sort_key} onChange={(sort_key) => set({ sort_key })} />
        </div>
        <p className="muted small">Settle the key before the first deploy: to change it later, AWS makes the table again, empty.</p>
        {recovery}
      </>
    );
  return null;
}

/** An attribute a table finds its items by: its name and what it holds. Left blank, it is `blank`, or there is none. */
function KeyField({ label, value, blank, onChange }: { label: string; value?: KeyAttribute; blank?: KeyAttribute; onChange: (key: KeyAttribute | undefined) => void }) {
  // Its name cleared to type another, it is still a number.
  const type = useRef(value?.type);
  if (value) type.current = value.type;
  return (
    <div className="design__key">
      <label className="field design__grow">
        {label}
        <input {...AWS_NAME} value={value?.name ?? ""} placeholder={blank?.name ?? "None"} onChange={(e) => onChange(typedKey(value, { name: e.target.value, ...(type.current && { type: type.current }) }))} />
      </label>
      {(value || blank) && (
        <select aria-label={`${label} type`} value={(value ?? blank)!.type} onChange={(e) => onChange(typedKey(value ?? blank, { type: e.target.value }))}>
          {KEY_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
