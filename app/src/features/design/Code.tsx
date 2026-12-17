import { useEffect, useState } from "react";
import { checkDesign, typedName, type Design } from "../../domain";
import { useBackend, type DesignCode } from "../../platform";
import { AWS_NAME, type Change } from "./shared";

const REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-2",
  "ca-central-1",
  "sa-east-1",
  "eu-west-1",
  "eu-central-1",
  "eu-west-2",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ap-south-1",
];

/** The code as the design stands, written as it is drawn, to save (a folder on the desktop, a .zip on the web). */
export function Code({
  design,
  onChange,
}: {
  design: Design;
  onChange: Change;
}) {
  const backend = useBackend();
  const problem = checkDesign(design);
  const [code, setCode] = useState<DesignCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The code opens on the resources, not on the README: that is what the drawing became.
  const [path, setPath] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSaved(null);
    setSaveError(null);
    setError(null);
    if (problem) return setCode(null);
    let live = true;
    backend
      .designCode(design)
      .then((c) => live && setCode(c))
      // What the generator says wins over the panel's own checks; no code is shown that isn't this design's.
      .catch((e) => live && (setCode(null), setError(String(e))));
    return () => {
      live = false;
    };
  }, [design, problem, backend]);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const r = await backend.saveDesignCode(design);
      if (r) setSaved(r.dir);
    } catch (e) {
      setSaveError(String(e));
    } finally {
      setSaving(false);
    }
  };

  const files = code?.files ?? [];
  const folders = backend.can.designToFolder;
  const shown =
    files.find((f) => f.path === path) ??
    files.find(
      (f) =>
        f.path.startsWith("terraform/") && !f.path.endsWith("providers.tf"),
    ) ??
    files[0];
  const tabs = (
    <>
      <div className="design__files" role="group" aria-label="Files">
        {files.map((f) => (
          <button
            key={f.path}
            aria-pressed={f === shown}
            className={f === shown ? "is-on" : ""}
            onClick={() => setPath(f.path)}
          >
            {f.path}
          </button>
        ))}
      </div>
      <pre className="design__file" tabIndex={0}>
        {shown?.content}
      </pre>
    </>
  );
  // What the code is called and where it deploys.
  const fields = (
    <div className="design__row">
      <label className="field design__grow">
        Service name
        <input
          {...AWS_NAME}
          value={design.name}
          onChange={(e) =>
            onChange(
              { ...design, name: typedName(e.target.value) },
              undefined,
              "service-name",
            )
          }
        />
      </label>
      <label className="field">
        Region
        <select
          value={design.region}
          onChange={(e) =>
            onChange({ ...design, region: e.target.value }, undefined, "region")
          }
        >
          {[...new Set([design.region, ...REGIONS])].map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
    </div>
  );
  return (
    <section className="design__code">
      <h3>Code</h3>
      {fields}
      {problem ? (
        <p className="design__problem small">{problem}</p>
      ) : (
        <>
          {error && (
            <p className="design__problem small" aria-live="polite">
              {error}
            </p>
          )}
          {code && (
            <>
              <p className="muted small">
                {code.summary.resources}{" "}
                {code.summary.resources === 1 ? "resource" : "resources"}: what
                you drew, a role per function allowed only what its connections
                need, and what makes each connection work.
              </p>
              {tabs}
              <button
                className="btn btn--small"
                disabled={saving}
                onClick={save}
              >
                {saving
                  ? "Saving…"
                  : folders
                    ? "Save to a folder"
                    : "Download the code (.zip)"}
              </button>
              {saved && (
                <p className="small">
                  {folders ? `Written to ${saved}.` : `Downloaded ${saved}.`}{" "}
                  Its README.md says how to deploy it.
                </p>
              )}
              {saveError && (
                <p className="design__problem small" aria-live="polite">
                  {saveError}
                </p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
