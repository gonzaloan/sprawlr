import { Fragment } from "react";
import { type Beside, type Setting } from "../../domain";

/** How a resource is set up, in words, each setting with what another environment has instead. The panel folds it under Configuration. */
export function Settings({ settings, beside }: { settings: Setting[]; beside: Beside }) {
  // What only the other environment has is a difference too.
  const missing = [...beside.keys()].filter((label) => !settings.some((s) => s.label === label));
  const rows: Setting[] = [...settings, ...missing.map((label) => ({ label, value: "Not set" }))];
  if (!rows.length) return null;
  return (
    <dl className="facts facts--settings">
      {rows.map((s) => (
        <Fragment key={s.label}>
          <dt>{s.label}</dt>
          <dd className={s.tone === "bad" ? "is-bad" : undefined}>
            {s.value}
            {beside.get(s.label)?.map((o) => (
              <span key={o.env} className="facts__beside">
                {o.env}: {o.value}
              </span>
            ))}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}
