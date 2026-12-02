import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ControlButton, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import type { CanvasModel } from "../../domain";
import { Container } from "./Container";
import { Framer, type Framing } from "./Framer";
import { Readable } from "./Readable";
import { Group } from "./Group";
import { layout, type Layout } from "./layout";
import { Arrows, Line } from "./Line";
import { Tile, type Signal } from "./Tile";

const nodeTypes = { container: Container, tile: Tile, group: Group };
const edgeTypes = { line: Line };

export interface Lit {
  tiles: Set<string>;
  lines: Set<string>;
  /** Lit, but secondary: what an app's components talk to. */
  soft?: Set<string>;
  /** Say what each lit line does, next to it. */
  labels?: boolean;
  /** Lit while the pointer is on something (an item of a list): the diagram doesn't move for it. */
  transient?: boolean;
}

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
  onPick: (id: string | null) => void;
  onPickLine: (id: string) => void;
  onOpenGroup: (id: string) => void;
  /** Say what every line does while nothing is lit: a design being drawn. */
  labelled?: boolean;
  /** Frame again what the person is looking at (the place, beside the panel and above the legend). */
  onReframe: () => void;
  children?: ReactNode;
}

export function CanvasView(p: Props) {
  const { model, lit, flow, badges, failing, hotLine, selected, selectedLine, blast, signals, framing, coveredRight, onPick, onPickLine, onOpenGroup, labelled, onReframe, children } = p;
  const userMoved = useRef(false);
  const [laid, setLaid] = useState<{ model: CanvasModel; layout: Layout } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    layout(model)
      .then((l) => live && (setLaid({ model, layout: l }), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [model]);

  // The layout of the model on screen is done. Until a new one is, the last one stays drawn: the
  // diagram never unmounts, so it keeps its place and zoom while a group opens or a filter changes.
  const current = laid?.model === model;
  const hotTiles = useMemo(() => {
    const l = model.lines.find((x) => x.id === (hotLine ?? selectedLine));
    return l ? new Set([l.from, l.to]) : null;
  }, [model, hotLine, selectedLine]);

  const nodes: Node[] = useMemo(() => {
    if (!laid) return [];
    return laid.layout.placed.map((pl): Node => {
      const base = { id: pl.item.id, position: { x: pl.x, y: pl.y }, parentId: pl.parent, width: pl.w, height: pl.h, draggable: false, selectable: false };
      const i = pl.item;
      if (i.kind === "box") return { ...base, type: "container", zIndex: pl.depth - 20, data: { box: i.box, label: i.label, detail: i.detail } };
      const dim = (!!lit && !lit.tiles.has(i.id)) || (!!blast && !blast.has(i.id) && i.id !== selected);
      if (i.kind === "group") return { ...base, type: "group", className: "clickable", zIndex: 5, data: { id: i.id, label: i.label, members: i.members, dim, level: signals.get(i.id)?.level, onOpen: onOpenGroup } };
      return {
        ...base,
        type: "tile",
        className: "clickable",
        zIndex: 5,
        data: {
          node: i.node,
          zones: i.zones,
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
  }, [laid, lit, blast, selected, signals, hotTiles, onPick, onOpenGroup]);

  const edges: Edge[] = useMemo(() => {
    if (!laid) return [];
    // Three "publishes to" lines from one component say it once.
    const said = new Set<string>();
    return laid.model.lines.map((l): Edge => {
      const on = !!lit?.lines.has(l.id);
      const say = `${l.from}|${l.verbs.join(",")}`;
      const label = (lit ? on && !!lit.labels : !!labelled) && !said.has(say);
      if (label) said.add(say);
      return {
        id: l.id,
        source: l.from,
        target: l.to,
        type: "line",
        className: "clickable",
        zIndex: on ? 4 : 2,
        selectable: false,
        data: {
          line: l,
          points: laid.layout.routes.get(l.id) ?? [],
          badges: flow ? (badges.get(l.id) ?? []) : [],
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
      };
    });
  }, [laid, lit, flow, badges, failing, hotLine, selectedLine, blast, onPickLine, labelled]);

  const keepVisible = useMemo(
    () => (lit && !lit.transient ? [...lit.tiles].filter((id) => !lit.soft?.has(id)) : selected ? [selected] : []),
    [lit, selected],
  );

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
          proOptions={{ hideAttribution: true }}
        >
          {/* Beside the panel, not under it: framing again is always a click away. */}
          <Controls showInteractive={false} showFitView={false} position="bottom-right" style={{ right: coveredRight }}>
            <ControlButton onClick={onReframe} title="Frame what you are looking at" aria-label="Frame what you are looking at">
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </ControlButton>
          </Controls>
          <Framer framing={framing} coveredRight={coveredRight} keepVisible={keepVisible} laidOut={current} userMoved={userMoved} />
          <Readable />
        </ReactFlow>
      )}
      {children}
    </div>
  );
}
