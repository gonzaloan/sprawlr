// Lays the diagram out with ELK: layered top to bottom by who calls whom (the internet on top, a
// VPC's public subnets above its private ones, data below), containers as compound nodes,
// orthogonal routes. Top to bottom keeps a whole account about half as wide as left to right,
// so it reads at a larger zoom. Deterministic for the same model (model order is kept).
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { CanvasItem, CanvasLine, CanvasModel } from "../../domain";
import { climbStraight, type Rect } from "./route";

const elk = new ELK();

export const TILE = { w: 176, h: 54 };

export interface Point {
  x: number;
  y: number;
}

export interface Placed {
  item: CanvasItem;
  parent?: string;
  depth: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  placed: Placed[];
  /** Orthogonal routes, in diagram coordinates. */
  routes: Map<string, Point[]>;
}

/**
 * Rows far enough apart that a step's number (as big as the readable scale makes it far out) and the
 * arrow under it fit between two components stacked in a flow. ELK reads it per box, not from the root.
 */
const ROWS = { "elk.layered.spacing.nodeNodeBetweenLayers": "48", "elk.layered.spacing.edgeNodeBetweenLayers": "18" };
/** Every line labelled (a drawing): rows far enough apart that a label and the arrow under it both read. */
const LABELLED = { "elk.layered.spacing.nodeNodeBetweenLayers": "80", "elk.layered.spacing.edgeNodeBetweenLayers": "42" };

const ROOT = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.spacing.nodeNode": "16",
  "elk.spacing.componentComponent": "32",
  // Lines side by side far enough apart that a label or a number reads with its own line.
  "elk.spacing.edgeEdge": "16",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "16",
  "elk.spacing.portPort": "16",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.json.edgeCoords": "ROOT",
};
/** On top, a band for the box's name and, under it, the arrows that arrive at its first row. */
const BOX = { "elk.padding": "[top=48,left=14,bottom=18,right=14]" };
/** Every line leaves its own port at the bottom of a tile and arrives at its own at the top, so lines never share a stretch. */
const PORTED = { "elk.portConstraints": "FIXED_SIDE" };
const port = (id: string, side: "NORTH" | "SOUTH") => ({ id, width: 1, height: 1, layoutOptions: { "elk.port.side": side } });

function toElk(item: CanvasItem, ports: Map<string, ElkNode["ports"]>, spacing: Record<string, string>): ElkNode {
  if (item.kind === "box") {
    const own = ports.get(item.id);
    return { id: item.id, layoutOptions: { ...BOX, ...spacing, ...(own ? PORTED : {}) }, ...(own ? { ports: own } : {}), children: item.children.map((c) => toElk(c, ports, spacing)) };
  }
  return { id: item.id, width: TILE.w, height: TILE.h, layoutOptions: PORTED, ports: ports.get(item.id) ?? [] };
}

export interface LayoutOptions {
  /** Components no line joins, in rows of this many under each other instead of one long row (a drawing being started). */
  looseRows?: number;
  /** Every line carries its label, not only the lit ones. */
  labelled?: boolean;
}

/** Edges ELK lays out but nobody draws: they only stack components no line joins. */
const UNSEEN = "unseen:";

/** Between components no line joins, one each to the one a row below: they lay out in rows of `cols`. */
function stacking(m: CanvasModel, cols: number): { from: string; to: string }[] {
  const joined = new Set(m.lines.flatMap((l) => [l.from, l.to]));
  const out: { from: string; to: string }[] = [];
  const inRows = (siblings: CanvasItem[]) => {
    const loose = siblings.filter((i) => i.kind === "tile" && !joined.has(i.id));
    for (let i = 0; i + cols < loose.length; i++) out.push({ from: loose[i].id, to: loose[i + cols].id });
    siblings.forEach((i) => i.kind === "box" && inRows(i.children));
  };
  inRows(m.roots);
  return out;
}

/** A line between a box laid out by itself and something outside: it comes in or leaves by the box's edge. */
export interface Gate {
  line: CanvasLine;
  box: string;
  way: "in" | "out";
}

/** The model as ELK draws it; with `gates`, their lines go as far as the edge of their box. */
export async function elkLayout(m: CanvasModel, opts: LayoutOptions = {}, gates: Gate[] = []): Promise<Layout> {
  const items = new Map<string, CanvasItem>();
  const index = (i: CanvasItem) => {
    items.set(i.id, i);
    if (i.kind === "box") i.children.forEach(index);
  };
  m.roots.forEach(index);
  const unseen = opts.looseRows ? stacking(m, opts.looseRows).map((e, i) => ({ ...e, id: `${UNSEEN}${i}` })) : [];

  const ports = new Map<string, NonNullable<ElkNode["ports"]>>();
  const add = (node: string, p: ReturnType<typeof port>) => ports.set(node, [...(ports.get(node) ?? []), p]);
  for (const l of [...m.lines, ...unseen]) {
    add(l.from, port(`${l.id}#out`, "SOUTH"));
    add(l.to, port(`${l.id}#in`, "NORTH"));
  }
  for (const { line, box, way } of gates) {
    add(way === "in" ? line.to : line.from, port(`${line.id}#${way}`, way === "in" ? "NORTH" : "SOUTH"));
    add(box, port(`${line.id}#edge`, way === "in" ? "NORTH" : "SOUTH"));
  }

  const spacing = opts.labelled ? LABELLED : ROWS;
  const res = await elk.layout({
    id: "root",
    layoutOptions: { ...ROOT, ...spacing },
    children: m.roots.map((c) => toElk(c, ports, spacing)),
    // Work handed on (a queue, a notification, an event) reads top to bottom: when a loop forces a line
    // to climb back up, it is the one reading data back, not the one that starts the work.
    edges: m.lines.map((l) => ({
      id: l.id,
      sources: [`${l.id}#out`],
      targets: [`${l.id}#in`],
      ...(l.later ? { layoutOptions: { "elk.layered.priority.direction": "10" } } : {}),
    })).concat(unseen.map((e) => ({ id: e.id, sources: [`${e.id}#out`], targets: [`${e.id}#in`] })))
      .concat(gates.map(({ line, way }) => ({ id: line.id, sources: [`${line.id}#${way === "in" ? "edge" : "out"}`], targets: [`${line.id}#${way === "in" ? "in" : "edge"}`] }))),
  });

  const placed: Placed[] = [];
  const walk = (n: ElkNode, parent: string | undefined, depth: number) => {
    for (const c of n.children ?? []) {
      placed.push({ item: items.get(c.id)!, parent, depth, x: c.x ?? 0, y: c.y ?? 0, w: c.width ?? 0, h: c.height ?? 0 });
      walk(c, c.id, depth + 1);
    }
  };
  walk(res, undefined, 0);

  const routes = new Map<string, Point[]>();
  const collect = (n: ElkNode) => {
    for (const e of (n.edges ?? []) as ElkExtendedEdge[]) {
      const s = e.sections?.[0];
      if (s && !e.id.startsWith(UNSEEN)) routes.set(e.id, orthogonal([s.startPoint, ...(s.bendPoints ?? []), s.endPoint]));
    }
    (n.children ?? []).forEach(collect);
  };
  collect(res);
  straighten(m, placed, routes);
  return { placed, routes };
}

/**
 * ELK's routes can be half a pixel off straight between two bends; drawn with rounded corners, that
 * turns toward the side it leans and reads as a kink. Each piece is made exactly across or down.
 */
function orthogonal(pts: Point[]): Point[] {
  const out = [{ x: pts[0].x, y: pts[0].y }];
  for (const p of pts.slice(1)) {
    const prev = out[out.length - 1];
    out.push({ x: Math.abs(p.x - prev.x) < 1 ? prev.x : p.x, y: Math.abs(p.y - prev.y) < 1 ? prev.y : p.y });
  }
  return out;
}

/**
 * A line a loop makes climb back up leaves the bottom of its component and wraps around everything
 * between to reach the top of the other, reading as the edge of a box. ELK can't route it out of the
 * top across a box's edge, so it goes straight up here instead, where a clean way exists.
 */
function straighten(m: CanvasModel, placed: Placed[], routes: Map<string, Point[]>) {
  const byId = new Map(placed.map((p) => [p.item.id, p]));
  const abs = new Map<string, Rect>();
  const rectOf = (id: string): Rect => {
    const known = abs.get(id);
    if (known) return known;
    const p = byId.get(id)!;
    const parent = p.parent ? rectOf(p.parent) : { x: 0, y: 0, w: 0, h: 0 };
    const r = { x: parent.x + p.x, y: parent.y + p.y, w: p.w, h: p.h };
    abs.set(id, r);
    return r;
  };
  const tiles = placed.filter((p) => p.item.kind !== "box").map((p) => rectOf(p.item.id));
  // A box's name sits in its top-left corner: a line passing over it hides it.
  const names = placed.flatMap((p) => (p.item.kind === "box" ? [{ ...rectOf(p.item.id), w: Math.min(p.w, p.item.label.length * 8 + 28), h: 28 }] : []));
  const climbing = m.lines.filter((l) => {
    const pts = routes.get(l.id);
    return pts && pts[pts.length - 1].y < pts[0].y && byId.has(l.from) && byId.has(l.to);
  });
  // A route about to be replaced is in nobody's way.
  const pending = new Set(climbing.map((l) => l.id));
  for (const l of climbing) {
    pending.delete(l.id);
    const others = [...routes].filter(([id]) => id !== l.id && !pending.has(id)).map(([, r]) => r);
    const up = climbStraight(rectOf(l.from), rectOf(l.to), [...tiles, ...names], others);
    if (up) routes.set(l.id, up);
  }
}
