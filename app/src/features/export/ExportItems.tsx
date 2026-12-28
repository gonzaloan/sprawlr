import { useState } from "react";
import type { ExportScope, Snapshot } from "../../domain";
import { LINKS, useBackend } from "../../platform";

interface Props {
  snapshot: Snapshot;
  demo: boolean;
  /** What code can be written for: the whole account or an app. Not a flow. */
  code: ExportScope | null;
  onCode: () => void;
}

/** What sprawlr can write to a folder: documentation from the scan, or code read from the account. */
export function ExportItems({ snapshot, demo, code, onCode }: Props) {
  const backend = useBackend();
  const [msg, setMsg] = useState<string | null>(null);

  const saveDocs = async () => {
    try {
      const dir = await backend.saveDocs(snapshot);
      if (dir) setMsg(`Saved to ${dir}`);
    } catch (e) {
      setMsg(`Could not save: ${e}`);
    }
  };

  return (
    <div className="exportitems">
      {backend.can.saveDocsToFolder ? (
        <button className="exportitems__opt" onClick={saveDocs}>
          <strong>Documentation</strong>
          <span className="muted small">Markdown pages with diagrams, written from this scan. Reads nothing from AWS.</span>
        </button>
      ) : (
        <a className="exportitems__opt" href={LINKS.demoDocs} target="_blank" rel="noreferrer">
          <strong>Documentation ↗</strong>
          <span className="muted small">What the desktop app writes for the demo account. Opens on GitHub.</span>
        </a>
      )}
      {!backend.can.exportCode ? (
        // Code is read from the account by the desktop app; here, what it writes for the demo account.
        <a className="exportitems__opt" href={LINKS.demoExport} target="_blank" rel="noreferrer">
          <strong>Code ↗</strong>
          <span className="muted small">The Terraform and CloudFormation the desktop app reads from the demo account. Opens on GitHub.</span>
        </a>
      ) : code ? (
        <button className="exportitems__opt" data-closes onClick={onCode}>
          <strong>Code for {code.title}</strong>
          <span className="muted small">
            Terraform and CloudFormation from each resource's live configuration, with the documentation.{demo ? " For the demo, from fictional configurations." : ""}
          </span>
        </button>
      ) : (
        <p className="exportitems__opt is-off">
          <strong>Code</strong>
          <span className="muted small">Choose the whole account or an app to export its code.</span>
        </p>
      )}
      {msg && (
        <p className="small" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
