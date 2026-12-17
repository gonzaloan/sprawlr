import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ControlButton, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { displayName, type CanvasModel, type Lighting } from "../../domain";
import { Container } from "./Container";
import { Framer, type Framing } from "./Framer";
import { Readable, readable } from "./Readable";
import { Group } from "./Group";
import { layout, type Layout } from "./layout";
import { Arrows, Line } from "./Line";
import { chipsOn, marksOn, type Hung } from "./placement";
import { Tile, type Signal } from "./Tile";

const nodeTypes = { container: Container, tile: Tile, group: Group };
const READ_ONLY = {
  "node.a11yDescription.default": "A component. Click it for what it does and what it talks to.",
  "node.a11yDescription.keyboardDisabled": "A component. Click it for what it does and what it talks to.",
  "edge.a11yDescription.default": "A connection. Click it for how sprawlr knows it.",
};
const edgeTypes = { line: Line };

export type Lit = Lighting & {
  /** Say what each lit line does, next to it. */
  labels?: boolean;
  /** Lit while the pointer is on something (an item of a list): the diagram doesn't move for it. */
  transient?: boolean;
};

export type { Framing, Signal };

interface Props {
  model: CanvasModel;
  lit: Lit | null;
  /** A flow is lit: its lines carry step numbers. */
  flow: boolean;
  badges: Map<string, number[]>;
  /** Lines whose step has errors. */
  failing: Set<string>;
  hotLine: string | null;
  selected: string | null;
  selectedLine: string | null;
  /** What breaks if the selected component fails. */
  blast: Set<string> | null;
  signals: Map<string, Signal>;
  framing: Framing;
  /** The side panel covers this much of the canvas's right edge. */
  coveredRight: number;
  /** In a narrow window the panel is a sheet covering this much of the canvas's bottom edge. */
  coveredBottom?: number;
  onPick: (id: string | null) => void;
  onPickLine: (id: string) => void;
  onOpenGroup: (id: string) => void;
  /** Say what every line does while nothing is lit: a design being drawn. */
  labelled?: boolean;
  /** Components no line joins go in rows of this many, not one long row: a design being drawn. */
  looseRows?: number;
  /** Frame again what the person is looking at (the place, beside the panel and above the legend). */
  onReframe: () => void;
  children?: ReactNode;
}

export function CanvasView(p: Props) {
  const { model, lit, flow, badges, failing, hotLine, selected, selectedLine, blast, signals, framing, coveredRight, coveredBottom, onPick, onPickLine, onOpenGroup, labelled, looseRows, onReframe, children } = p;
  const userMoved = useRef(false);
  const [laid, setLaid] = useState<{ model: CanvasModel; layout: Layout } | null>(null);
  const [failed, setFailed] = useState(false);
  // The size numbers and labels have on the diagram at the zoom shown, rounded so a small zoom step
  // doesn't move them: they are placed for it.
  const [markScale, setMarkScale] = useState(1.5);
  const scaleAt = (zoom: number) => setMarkScale(Math.ceil(readable(zoom) * 4) / 4);

  useEffect(() => {
    let live = true;
    layout(model, { looseRows, labelled })
      .then((l) => live && (setLaid({ model, layout: l }), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [model, looseRows, labelled]);

  // The layout of the model on screen is done. Until a new one is, the last one stays drawn: the
  // diagram never unmounts, so it keeps its place and zoom while a group opens or a filter changes.
  const current = laid?.model === model;
  const hotTiles = useMemo(() => {
    const l = model.lines.find((x) => x.id === (hotLine ?? selectedLine));
    return l ? new Set([l.from, l.to]) : null;
  }, [model, hotLine, selectedLine]);

  // Lines are announced by what they join, not by ids.
  const nameOf = useMemo(() => new Map((laid?.layout.placed ?? []).map((pl) => [pl.item.id, pl.item.kind === "tile" ? displayName(pl.item.node) : pl.item.label])), [laid]);

  // A tile's chips hang on corners no line reaches, so an arrowhead or a step number never sits on one.
  const chips = useMemo(() => (laid ? chipsOn(laid.layout, markScale, signals) : new Map<string, { zones?: Hung; change?: Hung }>()), [laid, markScale, signals]);

  const nodes: Node[] = useMemo(() => {
    if (!laid) return [];
    return laid.layout.placed.map((pl): Node => {
      const base = { id: pl.item.id, position: { x: pl.x, y: pl.y }, parentId: pl.parent, width: pl.w, height: pl.h, draggable: false, selectable: false };
      const i = pl.item;
      if (i.kind === "box") return { ...base, type: "container", zIndex: pl.depth - 20, data: { box: i.box, label: i.label, detail: i.detail } };
      // What breaks if a component fails is the answer while it is shown: only it decides what dims.
      const dim = blast ? !blast.has(i.id) && i.id !== selected : !!lit && !lit.tiles.has(i.id);
      if (i.kind === "group") return { ...base, type: "group", className: "clickable", zIndex: 5, data: { id: i.id, label: i.label, members: i.members, dim, level: signals.get(i.id)?.level, onOpen: onOpenGroup } };
      return {
        ...base,
        type: "tile",
        className: "clickable",
        zIndex: 5,
        data: {
          node: i.node,
          zones: i.zones,
          zonesAt: chips.get(i.id)?.zones?.at,
          changeAt: chips.get(i.id)?.change?.at,
          shared: i.shared,
          signal: signals.get(i.id),
          dim,
          soft: !!lit?.soft?.has(i.id),
          picked: i.id === selected,
          hot: !!hotTiles?.has(i.id) || (!!blast && blast.has(i.id)),
          onPick,
        },
      };
    });
  }, [laid, lit, blast, selected, signals, hotTiles, onPick, onOpenGroup, chips]);

  const edges: Edge[] = useMemo(() => {
    if (!laid) return [];
    // Each line says what it does by its own arrow; the internet reaching an API needs no words.
    const shown = laid.model.lines.map((l) => {
      const on = !!lit?.lines.has(l.id);
      const label = (lit ? on && !!lit.labels : !!labelled) && l.from !== "internet";
      return { l, on, label, badges: flow ? (badges.get(l.id) ?? []) : [] };
    });
    const at = marksOn(laid.layout, shown, markScale, signals, chips);
    return shown.map(({ l, on, label, badges: steps }): Edge => ({
      id: l.id,
      source: l.from,
      target: l.to,
      type: "line",
      className: "clickable",
      zIndex: on ? 4 : 2,
      selectable: false,
      ariaLabel: `${nameOf.get(l.from) ?? "?"} ${l.verbs.join(", ")} ${nameOf.get(l.to) ?? "?"}`,
      data: {
        line: l,
        points: laid.layout.routes.get(l.id) ?? [],
        badges: steps,
        markAt: at.get(l.id),
        failing: failing.has(l.id),
        dim: (!!lit && !on) || !!blast,
        lit: on,
        hot: l.id === hotLine,
        flow,
        picked: l.id === selectedLine,
        label,
        drawing: !!labelled,
        onPick: onPickLine,
      },
    }));
  }, [laid, lit, flow, badges, failing, hotLine, selectedLine, blast, onPickLine, labelled, nameOf, markScale, signals, chips]);

  // What is lit stays in view beside the panel: a line opened, both its ends; what an item of a list is
  // about too, once the pointer rests on it.
  // A component open keeps itself in view, not its neighbours: closing a line of it then moves nothing.
  const keepVisible = useMemo(() => {
    const open = selectedLine ? model.lines.find((l) => l.id === selectedLine) : undefined;
    if (open) return [open.from, open.to];
    if (selected && !lit?.transient) return [model.drawnAs.get(selected) ?? selected];
    // Pointing at an item of a list lights what it is about; it never moves the diagram.
    if (lit?.transient) return [];
    return lit ? [...lit.tiles].filter((id) => !lit.soft?.has(id)) : [];
  }, [lit, selected, selectedLine, model]);

  return (
    <div className="canvas" role="region" aria-label="Architecture diagram" aria-busy={!current && !failed}>
      <Arrows />
      {failed ? (
        <p className="canvas__loading" role="alert">
          The diagram could not be laid out. Reload the page, or open the snapshot again.
        </p>
      ) : !laid ? (
        <p className="canvas__loading">Drawing the account…</p>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.12}
          maxZoom={2}
          // A wheel or two fingers move the diagram, as in a document; a pinch, Ctrl or Cmd with the wheel, and the buttons zoom.
          panOnScroll
          zoomOnScroll={false}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onPaneClick={() => onPick(null)}
          // Only a real pan or zoom by the person (a click also starts a move, without moving).
          onMove={(e) => {
            if (e) userMoved.current = true;
          }}
          onMoveEnd={(_, v) => scaleAt(v.zoom)}
          onInit={(rf) => scaleAt(rf.getViewport().zoom)}
          proOptions={{ hideAttribution: true }}
          // A diagram to read, not to edit: no "move the node, press delete" for screen readers.
          ariaLabelConfig={READ_ONLY}
        >
          {/* Beside the panel, not under it: framing again is always a click away. */}
          <Controls showInteractive={false} showFitView={false} position="bottom-right" style={{ right: coveredRight }}>
            <ControlButton onClick={onReframe} title="Frame what you are looking at" aria-label="Frame what you are looking at">
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </ControlButton>
          </Controls>
          <Framer
            framing={framing}
            coveredRight={coveredRight}
            coveredBottom={coveredBottom ?? 0}
            keepVisible={keepVisible}
            laidOut={current}
            userMoved={userMoved}
          />
          <Readable />
        </ReactFlow>
      )}
      {children}
    </div>
  );
}

