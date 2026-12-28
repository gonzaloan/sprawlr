import { useState } from "react";
import { noticesOf, typedName, type Design } from "../../domain";
import type { DesignCode } from "../../platform";
import { fileGroups, firstShown } from "./files";
import { highlight } from "./highlight";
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

/** The code of the design as it stands, to read and copy, and what it is called and where it deploys. */
export function Code({
  design,
  open,
  code,
  onChange,
}: {
  design: Design;
  /** The component being set up, whose card is open. */
  open: string | null;
  code: DesignCode | null;
  onChange: Change;
}) {
  const [path, setPath] = useState<string | null>(null);
  // The file copied: the button says so until another is shown.
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (f: { path: string; content: string }) => {
    navigator.clipboard?.writeText(f.content).then(() => setCopied(f.path), () => {});
  };

  const files = code?.files ?? [];
  const shown = files.find((f) => f.path === path) ?? firstShown(files);
  const groups = fileGroups(files);
  const group = groups.find((g) => g.files.some((f) => f.path === shown?.path));
  const viewer = (
    <div className="codeview">
      <div className="codeview__groups" role="group" aria-label="What to read">
        {groups.map((g) => (
          <button
            key={g.label}
            aria-pressed={g === group}
            className={g === group ? "is-on" : undefined}
            onClick={() =>
              g !== group &&
              setPath(
                (firstShown(files.filter((f) => g.files.some((x) => x.path === f.path))) ?? g.files[0]).path,
              )
            }
          >
            {g.label}
          </button>
        ))}
      </div>
      {group && shown && (
        <div className="codeview__bar">
          <div className="codeview__files" role="group" aria-label="Files">
            {group.files.map((f) => (
              <button
                key={f.path}
                title={f.path}
                aria-pressed={f.path === shown.path}
                className={f.path === shown.path ? "is-on" : undefined}
                onClick={() => setPath(f.path)}
              >
                {f.name}
              </button>
            ))}
          </div>
          <button className="codeview__copy" onClick={() => copy(shown)} title={`Copy ${shown.path}`}>
            {copied === shown.path ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      {/* Its own per file: each opens at its top. */}
      {shown && (
        <pre
          key={shown.path}
          className={`codeview__code${shown.path.endsWith(".md") ? " codeview__code--prose" : ""}`}
          tabIndex={0}
          aria-label={shown.path}
        >
          {highlight(shown.content, shown.path).map((t, i) =>
            t.kind ? (
              <span key={i} className={`tok tok--${t.kind}`}>
                {t.text}
              </span>
            ) : (
              t.text
            ),
          )}
        </pre>
      )}
    </div>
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
      {noticesOf(design, open).map((said) => (
        <p key={said} className="design__loose small">
          {said}
        </p>
      ))}
      {code && viewer}
    </section>
  );
}
