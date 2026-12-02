import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  buildIndex,
  canvasModel,
  designFrom,
  designSnapshot,
  emptyDesign,
  leftOutOf,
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

const NO_BADGES = new Map<string, number[]>();
const NO_SIGNALS = new Map<string, Signal>();
const NO_LINES = new Set<string>();

function usualRegion(ix: Index): string {
  const count = new Map<string, number>();
  for (const n of ix.snap.nodes) if (n.region) count.set(n.region, (count.get(n.region) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "us-east-1";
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
  onClose: () => void;
}

/** A service being drawn, on the same diagram as an account, with the panel to draw it. */
export function DesignStage({ account, apps, env, selected, onSelect, coveredRight, onClose }: Props) {
  const backend = useBackend();
  // The drawing stays on this device until it is cleared.
  const [design, setDesign] = useState<Design>(() => parseDesign(backend.keptDesign() ?? "") ?? emptyDesign(usualRegion(account)));
  useEffect(() => backend.keepDesign(JSON.stringify(design)), [design, backend]);
  // One step back for a change that loses work (a removal, clearing, starting over), instead of asking first.
  const [undo, setUndo] = useState<{ label: string; design: Design } | null>(null);
  const [started, setStarted] = useState<{ app: string; leftOut: string[] } | null>(null);
  const change: Change = (d, undoable) => {
    setUndo(undoable ? { label: undoable, design } : null);
    if (undoable && d.components.length === 0) setStarted(null);
    setDesign(d);
  };

  const ix = useMemo(() => buildIndex(designSnapshot(design)), [design]);
  // Every component drawn gets its own tile: nothing of a design is folded into a group.
  const model = useMemo(() => canvasModel(ix, { env: null, flows: [], open: new Set(ix.byId.keys()) }), [ix]);
  const startable = useMemo(() => apps.filter((a) => designFrom(account, a, env).components.length > 0), [apps, account, env]);
  const [line, setLine] = useState<string | null>(null);
  const [framing, setFraming] = useState<Framing>({ ids: null, key: 0 });

  // A component added or removed: the whole drawing is framed again.
  const count = design.components.length;
  useEffect(() => setFraming((f) => ({ ids: null, key: f.key + 1 })), [count]);
  useEffect(() => {
    if (selected) setLine(null);
  }, [selected]);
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

  // A component picked lights what it talks to; otherwise every line says what it does.
  const lit: Lit | null = useMemo(() => {
    const l = selected && ix.byId.has(selected) ? litBy(model, ix, { node: selected }) : null;
    return l ? { ...l, labels: true } : null;
  }, [selected, model, ix]);
  const picked = line ? model.lines.find((l) => l.id === line) : undefined;
  // Stable, so the diagram's tiles aren't rebuilt on every render.
  const pickLine = useCallback(
    (id: string) => {
      setLine(id);
      onSelect(null);
    },
    [onSelect],
  );
  const pickComponent = useCallback((id: string | null) => onSelect(id && ix.byId.has(id) && id !== "internet" ? id : null), [onSelect, ix]);

  return (
    <>
      {count === 0 ? (
        <div className="empty empty--design">
          <p>Add a component in the panel to start: an API, a function, a queue, a table…</p>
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
          onPick={pickComponent}
          onOpenGroup={() => {}}
          labelled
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
            change(designFrom(account, app, env), design.components.length ? `Started from ${app}` : undefined);
            setStarted({ app, leftOut: leftOutOf(account, app, env) });
            onSelect(null);
          }}
          started={started}
          onStartedSeen={() => setStarted(null)}
          undo={undo?.label ?? null}
          onUndo={() => {
            if (!undo) return;
            setDesign(undo.design);
            if (undo.label.startsWith("Started from")) setStarted(null);
            setUndo(null);
          }}
          onClose={onClose}
        />
      </div>
    </>
  );
}
