import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Background, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { nameOn, type CanvasModel, type Lighting } from "../../domain";
import { Container, ContainerName } from "./Container";
import { Framer, MIN_ZOOM, type Framing } from "./Framer";
import { Readable, readable } from "./Readable";
import { Group } from "./Group";
import { laidOut, layout, type Layout } from "./layout";
import { Legend, LEGEND_ROOM } from "./Legend";
import { Arrows, Line } from "./Line";
import { boxesHolding, chipsOn, marksOn, nameOffsets, type Hung } from "./placement";
import { PanLimits } from "./PanLimits";
import { Tile, type Signal } from "./Tile";
import { ViewButtons } from "./ViewButtons";

// Not "group": React Flow draws its own grey box behind a node of that type.
const nodeTypes = { container: Container, name: ContainerName, tile: Tile, several: Group };
/** The band of a box its name sits in, above its components (`BOX` in layout.ts). */
const NAME_BAND = 46;
/** Above every line, lit ones included, and above the tiles' own layer. */
const NAMES_ON_TOP = 40;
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
  /** The components it goes through: a group says how many of its own. */
  inFlow?: ReadonlySet<string>;
  /** Lines whose step has errors. */
  failing: Set<string>;
  hotLine: string | null;
  /** The component, or the group of them, whose panel is open. */
  selected: string | null;
  selectedLine: string | null;
  /** What stops if the selected component fails, ringed, and what might, only lit. */
  blast: { stops: Set<string>; might: Set<string> } | null;
  signals: Map<string, Signal>;
  framing: Framing;
  /** Keeps the view on screen under a name, to come back to it. */
  keeper?: MutableRefObject<(name: string) => void>;
  /** The side panel covers this much of the canvas's right edge. */
  coveredRight: number;
  /** In a narrow window the panel is a sheet covering this much of the canvas's bottom edge. */
  coveredBottom?: number;
  onPick: (id: string) => void;
  /** Nothing of the diagram was clicked: what is open closes. */
  onLetGo: () => void;
  onPickLine: (id: string) => void;
  onOpenGroup: (id: string) => void;
  /** Open an app by its box's name. */
  onOpenApp?: (app: string) => void;
  /** Say what every line does while nothing is lit: a design being drawn. */
  labelled?: boolean;
  /** Components no line joins go in rows of this many, not one long row: a design being drawn. */
  looseRows?: number;
  /** Show all of the place on screen, beside the panel and above the legend. */
  onFit: () => void;
  /** Say what the lines and marks mean: an account, not a design, whose lines say it themselves. */
  legend?: boolean;
}

export function CanvasView(p: Props) {
  const { model, lit, flow, badges, inFlow, failing, hotLine, selected, selectedLine, blast, signals, framing, keeper, coveredRight, coveredBottom, onPick, onLetGo, onPickLine, onOpenGroup, onOpenApp, labelled, looseRows, onFit, legend } = p;
  const userMoved = useRef(false);
  const [laid, setLaid] = useState<{ model: CanvasModel; layout: Layout } | null>(() => {
    const kept = laidOut(model, { looseRows, labelled });
    return kept && { model, layout: kept };
  });
  const [failed, setFailed] = useState(false);
  // The size numbers and labels have on the diagram at the zoom shown, rounded so a small zoom step
  // doesn't move them: they are placed for it.
  const [markScale, setMarkScale] = useState(1.5);
  const scaleAt = (zoom: number) => setMarkScale(Math.ceil(readable(zoom) * 4) / 4);
  // While the camera travels they are already placed for where it is going: a move ending meanwhile
  // (the click that started it) says a zoom it is leaving.
  const travelUntil = useRef(0);
  const movedByHand = () => {
    userMoved.current = true;
    travelUntil.current = 0;
  };
  const aim = (zoom: number, duration: number) => {
    travelUntil.current = Date.now() + duration;
    scaleAt(zoom);
  };
  // The diagram opens where it is framed, not in a corner first. Then, how much is free on its left.
  const [freeLeft, setFreeLeft] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    layout(model, { looseRows, labelled })
      .then((l) => live && (setLaid((was) => (was?.layout === l ? was : { model, layout: l })), setFailed(false)))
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

  const step = useMemo(() => {
    const l = hotLine ? model.lines.find((x) => x.id === hotLine) : undefined;
    return l ? { from: l.from, to: l.to } : null;
  }, [model, hotLine]);

  // Lines are announced by what they join, not by ids.
  const nameOf = useMemo(() => new Map((laid?.layout.placed ?? []).map((pl) => [pl.item.id, pl.item.kind === "tile" ? nameOn(laid!.model, pl.item.node) : pl.item.label])), [laid]);

  // A tile's chips hang on corners no line reaches, so an arrowhead or a step number never sits on one.
  const chips = useMemo(() => (laid ? chipsOn(laid.layout, markScale, signals) : new Map<string, { zones?: Hung; change?: Hung }>()), [laid, markScale, signals]);

  const nameAt = useMemo(() => (laid ? nameOffsets(laid.layout) : new Map<string, number>()), [laid]);

  // A component of a group is on the group's tile.
  const pickedTile = selected && (model.drawnAs.get(selected) ?? selected);
  const nodes: Node[] = useMemo(() => {
    if (!laid) return [];
    // What breaks if a component fails is the answer while it is shown: only it decides what dims.
    const on = blast ? new Set([...blast.stops, ...blast.might, ...(pickedTile ? [pickedTile] : [])]) : (lit?.tiles ?? null);
    const holding = on && boxesHolding(laid.layout.placed, on);
    return laid.layout.placed.flatMap((pl): Node | Node[] => {
      // Already measured: React Flow then keeps where the lines hold on, instead of drawing them all again on each change.
      const size = { width: pl.w, height: pl.h };
      const base = { id: pl.item.id, position: { x: pl.x, y: pl.y }, parentId: pl.parent, ...size, measured: size, draggable: false, selectable: false };
      const i = pl.item;
      if (i.kind === "box") {
        const { app } = i;
        const onOpen = app && onOpenApp ? () => onOpenApp(app) : undefined;
        const data = { box: i.box, label: i.label, detail: i.detail, nameAt: nameAt.get(i.id) ?? 0, dim: !!holding && !holding.has(i.id), onOpen };
        return [
          { ...base, type: "container", zIndex: pl.depth - 20, data },
          { ...base, id: `${pl.item.id}#name`, type: "name", className: "cname", zIndex: NAMES_ON_TOP, height: NAME_BAND, measured: { ...size, height: NAME_BAND }, data },
        ];
      }
      const dim = !!on && !on.has(i.id);
      const hot = !!hotTiles?.has(i.id);
      const breaks = !!blast?.stops.has(i.id) && i.id !== pickedTile;
      if (i.kind === "group") {
        const data = {
          group: i,
          names: i.members.map((m) => nameOn(laid.model, m)),
          inFlow: i.members.filter((m) => inFlow?.has(m.id)).length,
          dim,
          picked: i.id === pickedTile,
          hot,
          breaks,
          level: signals.get(i.id)?.level,
          why: signals.get(i.id)?.why,
          onOpen: onOpenGroup,
        };
        return { ...base, type: "several", className: "clickable", zIndex: 5, data };
      }
      return {
        ...base,
        type: "tile",
        className: "clickable",
        zIndex: 5,
        data: {
          node: i.node,
          name: nameOn(laid.model, i.node),
          zones: i.zones,
          zonesAt: chips.get(i.id)?.zones?.at,
          changeAt: chips.get(i.id)?.change?.at,
          shared: i.shared,
          signal: signals.get(i.id),
          dim,
          soft: !!lit?.soft?.has(i.id),
          picked: i.id === pickedTile,
          hot,
          breaks,
          onPick,
        },
      };
    });
  }, [laid, lit, blast, pickedTile, inFlow, signals, hotTiles, onPick, onOpenGroup, onOpenApp, chips, nameAt]);

  const edges: Edge[] = useMemo(() => {
    if (!laid) return [];
    // Each line says what it does by its own arrow; the internet reaching an API needs no words.
    const shown = laid.model.lines.map((l) => {
      const on = !!lit?.lines.has(l.id);
      const label = (lit ? on && !!lit.labels : !!labelled) && l.from !== "internet";
      // A step's number goes with its line: a component open outside the flow dims both.
      return { l, on, label, badges: flow && on ? (badges.get(l.id) ?? []) : [] };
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
    if (pickedTile && !lit?.transient) return [pickedTile];
    // Pointing at an item of a list lights what it is about; it never moves the diagram.
    if (lit?.transient) return [];
    return lit ? [...lit.tiles].filter((id) => !lit.soft?.has(id)) : [];
  }, [lit, pickedTile, selectedLine, model]);

  return (
    <div className={`canvas${freeLeft !== null ? " is-framed" : ""}`} role="region" aria-label="Architecture diagram" aria-busy={!current && !failed}>
      <Arrows />
      {failed ? (
        <p className="canvas__loading" role="alert">
          The diagram could not be laid out. Reload the page, or open the snapshot again.
        </p>
      ) : !laid ? (
        <p className="canvas__loading">Drawing…</p>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={MIN_ZOOM}
          maxZoom={2}
          // A wheel or two fingers move the diagram, as in a document; a pinch, Ctrl or Cmd with the wheel, and the buttons zoom.
          panOnScroll
          zoomOnScroll={false}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          onPaneClick={onLetGo}
          // Only a real pan or zoom by the person: a click starts a move without moving, a wheel's first turn already moves.
          onMoveStart={(e) => e?.type === "wheel" && movedByHand()}
          onMove={(e) => e && movedByHand()}
          onMoveEnd={(_, v) => Date.now() >= travelUntil.current && scaleAt(v.zoom)}
          onInit={(rf) => scaleAt(rf.getViewport().zoom)}
          proOptions={{ hideAttribution: true }}
          // A diagram to read, not to edit: no "move the node, press delete" for screen readers.
          ariaLabelConfig={READ_ONLY}
        >
          <ViewButtons coveredRight={coveredRight} coveredBottom={coveredBottom ?? 0} userMoved={userMoved} onFit={onFit} />
          <Background gap={24} size={1.4} color="var(--grid)" />
          <Framer
            framing={framing}
            keeper={keeper}
            coveredRight={coveredRight}
            coveredBottom={coveredBottom ?? 0}
            keepVisible={keepVisible}
            step={step}
            laidOut={current}
            userMoved={userMoved}
            onAim={aim}
            onFramed={setFreeLeft}
          />
          <PanLimits layout={laid.layout} coveredRight={coveredRight} coveredBottom={coveredBottom ?? 0} />
          <Readable />
          <div className="canvas__fade" />
        </ReactFlow>
      )}
      {legend && freeLeft !== null && <Legend lines={model.lines} signals={signals} roomy={!coveredRight && freeLeft >= LEGEND_ROOM} />}
    </div>
  );
}

