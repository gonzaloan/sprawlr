import { Fragment, useState } from "react";
import { displayName, rawAttrs, settingsOf, type ArchNode, type Index } from "../../domain";

/** How a resource is set up, in words, with the attributes as read one click away. The panel folds it under Configuration. */
export function Settings({ ix, node }: { ix: Index; node: ArchNode }) {
  const [raw, setRaw] = useState(false);
  const settings = settingsOf(node, (id) => (ix.byId.get(id) ? displayName(ix.byId.get(id)!) : undefined));
  const attrs = Object.entries(rawAttrs(node));
  if (!settings.length && !attrs.length) return null;
  return (
    <>
      {settings.length > 0 && (
        <dl className="facts facts--settings">
          {settings.map((s) => (
            <Fragment key={s.label}>
              <dt>{s.label}</dt>
              <dd className={s.tone === "bad" ? "is-bad" : undefined}>{s.value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {attrs.length > 0 && (
        <p>
          <button className="linkish small" onClick={() => setRaw(!raw)} aria-expanded={raw}>
            {raw ? "Hide the JSON" : "Show as JSON"}
          </button>
        </p>
      )}
      {raw && <pre className="raw">{JSON.stringify(Object.fromEntries(attrs), null, 2)}</pre>}
    </>
  );
}
