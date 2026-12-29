import { useEffect, useRef, useState } from "react";
import {
  looseSaid,
  startNoteSaid,
  type Design,
  type StartableApp,
  type StartNote,
} from "../../domain";
import { EXAMPLE_DESIGN, isExample } from "../../demo/exampleDesign";
import { CloseButton } from "../../ui/CloseButton";
import { Icon } from "../../ui/Icon";
import { type Change } from "./shared";
import type { Loss } from "./history";
import { AddComponent } from "./AddComponent";
import { Code } from "./Code";
import { ComponentCard } from "./ComponentCard";
import { LineCard } from "./LineCard";
import { openedDesign } from "./opened";
import { SaveBar } from "./SaveBar";
import { StartFrom } from "./StartFrom";
import { useDesignCode } from "./useDesignCode";

export type { Change } from "./shared";

interface Props {
  design: Design;
  onChange: Change;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** The line picked on the canvas. */
  line: { from: string; to: string } | null;
  onLineDone: () => void;
  /** The apps worth starting from, with how many of their parts a drawing keeps. */
  apps: StartableApp[];
  onStartFrom: (app: string) => void;
  /** After starting from an app: what it has that a design can't hold. */
  started: ({ app: string } & StartNote) | null;
  /** The component a connection offered would join the picked one to, to light it. */
  onPropose: (id: string | null) => void;
  onStartedSeen: () => void;
  /** The last change, if it lost work: offered back at once. */
  undo: Loss | null;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onClose: () => void;
}

/**
 * Draw a serverless service and get the Terraform and CloudFormation that deploy it (spec 0008).
 * What is picked on the diagram is what the panel edits; the code is always below.
 */
export function DesignPanel(p: Props) {
  const {
    design,
    onChange,
    selected,
    onSelect,
    line,
    onLineDone,
    apps,
    onStartFrom,
    started,
    onStartedSeen,
    undo,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    onClose,
    onPropose,
  } = p;
  // The component dropped on the diagram last: it is still to be named.
  const [unnamed, setUnnamed] = useState<string | null>(null);
  const empty = design.components.length === 0;
  const { code, problem } = useDesignCode(design);
  const component = selected
    ? design.components.find((c) => c.id === selected)
    : undefined;
  const picked = line
    ? design.connections.flatMap((l, i) =>
        l.from === line.from && l.to === line.to ? [i] : [],
      )
    : [];
  // A design.json downloaded earlier is drawn again; a file that isn't one says so where it was opened.
  const file = useRef<HTMLInputElement>(null);
  const [openProblem, setOpenProblem] = useState<string | null>(null);
  useEffect(() => setOpenProblem(null), [design]);
  const open = async (f: File) => {
    const text = await f.text().catch(() => null);
    if (text === null) return setOpenProblem(`${f.name} could not be read.`);
    const opened = openedDesign(text, f.name);
    if ("problem" in opened) return setOpenProblem(opened.problem);
    onChange(opened.design, { said: `Opened ${f.name}`, kind: "replace" });
    onSelect(null);
  };
  const openProblemSaid = openProblem && (
    <p className="design__problem small" role="alert">
      {openProblem}
    </p>
  );
  // Starting from an app is said at the top of the panel: it scrolls back there to show it.
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (started) panel.current?.parentElement?.scrollTo({ top: 0 });
    panel.current?.scrollTo({ top: 0 });
  }, [started]);
  // What is picked on the diagram is set up here: scrolled down to the code, the panel goes back up to its card.
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [at, top] = [card.current, panel.current].map(
      (e) => e?.getBoundingClientRect().top,
    );
    if (at !== undefined && top !== undefined && at < top)
      card.current!.scrollIntoView({ block: "start" });
  }, [selected, line?.from, line?.to]);

  return (
    <aside ref={panel} className="panel design" aria-label="Design a service">
      <header className="panel__head">
        <div>
          <h2>Design a service</h2>
          {empty && (
            <p className="muted">
              Draw it, and get the Terraform and CloudFormation that deploy it.
            </p>
          )}
          {(canUndo || canRedo) && (
            <div className="design__history">
              <button
                className="toolbtn"
                disabled={!canUndo}
                onClick={onUndo}
                aria-keyshortcuts="Meta+Z Control+Z"
              >
                <Icon name="undo" /> Undo
              </button>
              <button
                className="toolbtn"
                disabled={!canRedo}
                onClick={onRedo}
                aria-keyshortcuts="Meta+Shift+Z Control+Y"
              >
                <Icon name="redo" /> Redo
              </button>
              {/* What Undo takes back, when the last change lost work. */}
              <span className="small" role="status">
                {undo?.said && `${undo.said}.`}
              </span>
            </div>
          )}
        </div>
        <CloseButton label="Close" onClick={onClose} />
      </header>

      {started && (
        <div className="design__note small">
          <div>
            <p>
              Started from {started.app}. AWS names what this code creates, so
              it deploys beside what runs now
              {design.components.some((c) => c.kind === "event_bus")
                ? "; an event bus keeps its name: rename it before deploying to the same account and region."
                : "."}
            </p>
            {startNoteSaid(started).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          <CloseButton label="Dismiss" onClick={onStartedSeen} />
        </div>
      )}

      {/* Always here: what is added shows up at once in the picked component's connections. */}
      <AddComponent
        design={design}
        onChange={onChange}
        onAdded={(id, dropped) => {
          setUnnamed(dropped ? id : null);
          onSelect(id);
        }}
      />
      {component || picked.length > 0 ? (
        <div ref={card} className="design__picked">
          {component ? (
            <ComponentCard
              key={component.id}
              design={design}
              id={component.id}
              onChange={onChange}
              onDone={() => onSelect(null)}
              onPropose={onPropose}
              unnamed={component.id === unnamed}
            />
          ) : (
            <LineCard
              design={design}
              at={picked}
              onChange={onChange}
              onDone={onLineDone}
            />
          )}
        </div>
      ) : empty ? (
        <>
          {apps.length > 0 && (
            <StartFrom
              apps={apps}
              onStartFrom={onStartFrom}
              lead="Or redraw an app of this account, its serverless parts and how they talk, in one click."
              primary
            />
          )}
          <p className="muted small">
            Or{" "}
            <button
              className="linkish"
              onClick={() =>
                onChange(EXAMPLE_DESIGN, {
                  said: "Drew the example",
                  kind: "replace",
                })
              }
            >
              draw the example design
            </button>
            , or{" "}
            <button className="linkish" onClick={() => file.current?.click()}>
              open a design.json
            </button>{" "}
            you downloaded.
          </p>
          {openProblemSaid}
        </>
      ) : (
        <p className="muted small">
          <span className="with-mouse">
            Drag from one component to another to connect them.{" "}
          </span>
          Click one to connect it, rename it or remove it.
        </p>
      )}

      {component && looseSaid(design) && (
        <p className="muted small with-mouse">
          You can also drag from one component to another on the diagram.
        </p>
      )}

      {!empty && <Code design={design} open={selected} code={code} onChange={onChange} />}

      {!empty && (
        <details className="design__again">
          <summary>Start again</summary>
          {apps.length > 0 && (
            <StartFrom
              apps={apps}
              onStartFrom={onStartFrom}
              lead="Replace the drawing with an app's serverless parts."
            />
          )}
          <p className="design__again-actions">
            {!isExample(design) && (
              <button
                className="btn btn--small btn--quiet"
                onClick={() =>
                  onChange(EXAMPLE_DESIGN, {
                    said: "Drew the example",
                    kind: "replace",
                  })
                }
              >
                Draw the example design
              </button>
            )}
            <button
              className="btn btn--small btn--quiet"
              onClick={() =>
                onChange(
                  { ...design, components: [], connections: [] },
                  { said: "Cleared the drawing", kind: "replace" },
                )
              }
            >
              Clear the drawing
            </button>
            <button
              className="btn btn--small btn--quiet"
              onClick={() => file.current?.click()}
            >
              Open a design.json
            </button>
          </p>
          {openProblemSaid}
        </details>
      )}
      <input
        ref={file}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void open(f);
        }}
      />
      {!empty && <SaveBar design={design} code={code} problem={problem} />}
    </aside>
  );
}
