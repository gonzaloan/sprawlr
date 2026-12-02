import { type Design } from "../../domain";
import { LINKS, useBackend } from "../../platform";
import { type Change } from "./shared";
import { AddComponent } from "./AddComponent";
import { Code } from "./Code";
import { ComponentCard } from "./ComponentCard";
import { LineCard } from "./LineCard";
import { StartFrom } from "./StartFrom";

export type { Change } from "./shared";

interface Props {
  design: Design;
  onChange: Change;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** The line picked on the canvas. */
  line: { from: string; to: string } | null;
  onLineDone: () => void;
  apps: string[];
  onStartFrom: (app: string) => void;
  /** After starting from an app: what it has that a design can't hold. */
  started: { app: string; leftOut: string[] } | null;
  onStartedSeen: () => void;
  undo: string | null;
  onUndo: () => void;
  onClose: () => void;
}

/**
 * Draw a serverless service and get the Terraform and CloudFormation that deploy it (spec 0008).
 * What is picked on the diagram is what the panel edits; the code is always below.
 */
export function DesignPanel(p: Props) {
  const { design, onChange, selected, onSelect, line, onLineDone, apps, onStartFrom, started, onStartedSeen, undo, onUndo, onClose } = p;
  const writes = useBackend().can.designCode;
  const empty = design.components.length === 0;
  const component = selected ? design.components.find((c) => c.id === selected) : undefined;
  const picked = line ? design.connections.flatMap((l, i) => (l.from === line.from && l.to === line.to ? [i] : [])) : [];
  // Starting from an app says so once, in its note, with the way back.
  const undoInNote = !!started && !!undo?.startsWith("Started from");

  return (
    <aside className="panel design" aria-label="Design a service">
      <header className="panel__head">
        <div>
          <h2>Design a service</h2>
          <p className="muted">
            {writes ? (
              "Draw it, and get the Terraform and CloudFormation that deploy it."
            ) : (
              <>
                Draw it here; the desktop app and <code>sprawlr design</code> write the Terraform and CloudFormation that deploy it.{" "}
                <a href={LINKS.demoDesign} target="_blank" rel="noreferrer">
                  See what they write
                </a>
                .
              </>
            )}
          </p>
        </div>
        <button className="panel__close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      {undo && !undoInNote && (
        <p className="design__undo small" role="status">
          {undo}.{" "}
          <button className="linkish" onClick={onUndo}>
            Undo
          </button>
        </p>
      )}

      {started && (
        <div className="design__note small">
          <p>
            Started from {started.app}.
            {started.leftOut.length > 0 && ` Left out, as they need a network or can't be drawn yet: ${started.leftOut.join(", ")}.`} Its names are the ones running
            now: change them before deploying to the same account and region.
            {undoInNote && (
              <>
                {" "}
                <button className="linkish" onClick={onUndo}>
                  Undo
                </button>
              </>
            )}
          </p>
          <button className="panel__close" aria-label="Dismiss" onClick={onStartedSeen}>
            ×
          </button>
        </div>
      )}

      {/* Always here: what is added shows up at once in the picked component's "Connect to". */}
      <AddComponent design={design} onChange={onChange} />
      {component ? (
        <ComponentCard key={component.id} design={design} id={component.id} onChange={onChange} onDone={() => onSelect(null)} />
      ) : picked.length > 0 ? (
        <LineCard design={design} at={picked} onChange={onChange} onDone={onLineDone} />
      ) : empty ? (
        apps.length > 0 && <StartFrom apps={apps} onStartFrom={onStartFrom} lead="Or redraw an app of this account, its serverless parts and how they talk, in one click." primary />
      ) : (
        <p className="muted small">Click a component on the diagram to connect it to another, rename it or remove it.</p>
      )}

      {!empty && <Code design={design} onChange={onChange} />}

      {!empty && (
        <details className="design__again">
          <summary>Start again</summary>
          {apps.length > 0 && <StartFrom apps={apps} onStartFrom={onStartFrom} lead="Replace the drawing with an app's serverless parts." />}
          <button className="btn btn--small btn--quiet" onClick={() => onChange({ ...design, components: [], connections: [] }, "Cleared the drawing")}>
            Clear the drawing
          </button>
        </details>
      )}
    </aside>
  );
}
