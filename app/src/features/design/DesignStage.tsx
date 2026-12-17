import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildIndex,
  canvasModel,
  designFrom,
  designSnapshot,
  emptyDesign,
  startingFrom,
  type StartNote,
  startableApps,
  litBy,
  parseDesign,
  type Design,
  type Index,
} from "../../domain";
import {
  CanvasView,
  type Framing,
  type Lit,
  type Signal,
} from "../canvas/CanvasView";
import { useBackend } from "../../platform";
import { DesignPanel, type Change } from "./DesignPanel";
import {
  record,
  redo,
  startHistory,
  undo,
  wouldRedo,
  wouldUndo,
} from "./history";

const NO_BADGES = new Map<string, number[]>();
const NO_SIGNALS = new Map<string, Signal>();
const NO_LINES = new Set<string>();

function usualRegion(ix: Index): string {
  const count = new Map<string, number>();
  for (const n of ix.snap.nodes)
    if (n.region) count.set(n.region, (count.get(n.region) ?? 0) + 1);
  return (
    [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "us-east-1"
  );
}

interface Props {
  /** The account on screen: a design can start from one of its apps. */
  account: Index;
  apps: string[];
  env: string | null;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** The side panel covers this much of the canvas. */
  coveredRight: number;
  coveredBottom: number;
  onClose: () => void;
}

/** A service being drawn, on the same diagram as an account, with the panel to draw it. */
export function DesignStage({
  account,
  apps,
  env,
  selected,
  onSelect,
  coveredRight,
  coveredBottom,
  onClose,
}: Props) {
  const backend = useBackend();
  // The drawing stays on this device until it is cleared.
  // Every change can be undone, several steps back; one that loses work (a removal, clearing,
  // starting over) offers the way back at once, instead of asking first.
  const [history, setHistory] = useState(() =>
    startHistory<Design>(
      parseDesign(backend.keptDesign() ?? "") ??
        emptyDesign(usualRegion(account)),
    ),
  );
  const design = history.present;
  useEffect(
    () => backend.keepDesign(JSON.stringify(design)),
    [design, backend],
  );
  const [started, setStarted] = useState<({ app: string } & StartNote) | null>(
    null,
  );
  const change: Change = (d, loss, merge) => {
    setHistory((h) => record(h, d, { loss, merge }));
    // A drawing replaced (cleared, opened, another app) is no longer the app it started from.
    if (loss && loss.kind !== "remove") setStarted(null);
  };
  const stepBack = useCallback(() => {
    if (wouldUndo(history)?.kind === "start") setStarted(null);
    setHistory(undo);
  }, [history]);
  const stepForward = useCallback(() => {
    const again = wouldRedo(history);
    if (again?.kind === "start" && again.app)
      setStarted({ app: again.app, ...startingFrom(account, again.app, env) });
    else if (again && again.kind !== "remove") setStarted(null);
    setHistory(redo);
  }, [history, account, env]);
  // Cmd+Z and Shift+Cmd+Z (Ctrl+Z, Ctrl+Y) step through the drawing; in a field they undo the typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
          t.isContentEditable)
      )
        return;
      const key = e.key.toLowerCase();
      const back = key === "z" && !e.shiftKey;
      const forward =
        (key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey && !e.metaKey);
      if (!back && !forward) return;
      e.preventDefault();
      if (back) stepBack();
      else stepForward();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stepBack, stepForward]);

  const ix = useMemo(() => buildIndex(designSnapshot(design)), [design]);
  // Every component drawn gets its own tile: nothing of a design is folded into a group.
  const model = useMemo(
    () =>
      canvasModel(ix, { env: null, flows: [], open: new Set(ix.byId.keys()) }),
    [ix],
  );
  // Only the apps a drawing can redraw mostly and connected, the best first.
  const startable = useMemo(
    () => startableApps(account, apps, env),
    [apps, account, env],
  );
  const [line, setLine] = useState<string | null>(null);
  const [framing, setFraming] = useState<Framing>({ ids: null, key: 0 });

  // The drawing changes shape (a component or a connection added or removed, another start): it is
  // framed again. A rename keeps the view.
  const count = design.components.length;
  const shape = `${design.components.map((c) => `${c.id}:${c.kind}`).join(",")}|${design.connections.map((c) => `${c.from}>${c.to}`).join(",")}`;
  useEffect(() => setFraming((f) => ({ ids: null, key: f.key + 1 })), [shape]);
  useEffect(() => {
    if (selected) setLine(null);
  }, [selected]);
  // A step back can take away the component picked.
  useEffect(() => {
    if (selected && !design.components.some((c) => c.id === selected))
      onSelect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the drawing changes
  }, [design]);
  // Escape closes the picked line before anything else (the shell would leave the design).
  useEffect(() => {
    if (!line) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setLine(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [line]);

  // A component picked lights what it talks to, and what the connection offered would join it to;
  // otherwise every line says what it does.
  const [proposed, setProposed] = useState<string | null>(null);
  const lit: Lit | null = useMemo(() => {
    const l =
      selected && ix.byId.has(selected)
        ? litBy(model, ix, { node: selected })
        : null;
    const offered = proposed ? (model.drawnAs.get(proposed) ?? proposed) : null;
    return l
      ? {
          ...l,
          tiles: offered ? new Set([...l.tiles, offered]) : l.tiles,
          labels: true,
        }
      : null;
  }, [selected, proposed, model, ix]);
  const picked = line ? model.lines.find((l) => l.id === line) : undefined;
  // Stable, so the diagram's tiles aren't rebuilt on every render.
  const pickLine = useCallback(
    (id: string) => {
      setLine(id);
      onSelect(null);
    },
    [onSelect],
  );
  const pickComponent = useCallback(
    (id: string | null) =>
      onSelect(id && ix.byId.has(id) && id !== "internet" ? id : null),
    [onSelect, ix],
  );

  return (
    <>
      {count === 0 ? (
        <div className="empty empty--design">
          <p>
            Add a component in the panel to start: an API, a function, a queue,
            a table…
          </p>
        </div>
      ) : (
        <CanvasView
          model={model}
          lit={lit}
          flow={false}
          badges={NO_BADGES}
          hotLine={null}
          selected={selected}
          blast={null}
          failing={NO_LINES}
          selectedLine={line}
          signals={NO_SIGNALS}
          onPickLine={pickLine}
          framing={framing}
          coveredRight={coveredRight}
          coveredBottom={coveredBottom}
          onPick={pickComponent}
          onOpenGroup={() => {}}
          labelled
          looseRows={3}
          onReframe={() => setFraming((f) => ({ ids: null, key: f.key + 1 }))}
        />
      )}
      <div className="sidepanel sidepanel--wide">
        <DesignPanel
          design={design}
          onChange={change}
          selected={selected}
          onSelect={onSelect}
          line={picked ? { from: picked.from, to: picked.to } : null}
          onLineDone={() => setLine(null)}
          apps={startable}
          onStartFrom={(app) => {
            change(designFrom(account, app, env), {
              said: `Started from ${app}`,
              kind: "start",
              app,
            });
            setStarted({ app, ...startingFrom(account, app, env) });
            onSelect(null);
          }}
          started={started}
          onStartedSeen={() => setStarted(null)}
          undo={history.loss}
          onUndo={stepBack}
          onRedo={stepForward}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onClose={onClose}
          onPropose={setProposed}
        />
      </div>
    </>
  );
}
