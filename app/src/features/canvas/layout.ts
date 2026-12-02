// Lays the diagram out with ELK: layered top to bottom by who calls whom (the internet on top, a
// VPC's public subnets above its private ones, data below), containers as compound nodes,
// orthogonal routes. Top to bottom keeps a whole account about half as wide as left to right,
// so it reads at a larger zoom. Deterministic for the same model (model order is kept).
import ELK, { type ElkExtendedEdge, type ElkNode } from "elkjs/lib/elk.bundled.js";
import type { CanvasItem, CanvasModel } from "../../domain";

const elk = new ELK();

export const TILE = { w: 176, h: 50 };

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

const ROOT = {
  "elk.algorithm": "layered",
  "elk.direction": "DOWN",
  "elk.hierarchyHandling": "INCLUDE_CHILDREN",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.spacing.nodeNodeBetweenLayers": "36",
  "elk.layered.spacing.edgeNodeBetweenLayers": "14",
  "elk.spacing.nodeNode": "16",
  "elk.spacing.componentComponent": "32",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.json.edgeCoords": "ROOT",
};
const BOX = { "elk.padding": "[top=36,left=14,bottom=14,right=14]" };

/** Every line leaves its own port at the bottom of a tile and arrives at its own at the top, so lines never share a stretch. */
const PORTED = { "elk.portConstraints": "FIXED_SIDE" };
const port = (id: string, side: "NORTH" | "SOUTH") => ({ id, width: 1, height: 1, layoutOptions: { "elk.port.side": side } });

function toElk(item: CanvasItem, ports: Map<string, ElkNode["ports"]>): ElkNode {
  if (item.kind === "box") return { id: item.id, layoutOptions: BOX, children: item.children.map((c) => toElk(c, ports)) };
  return { id: item.id, width: TILE.w, height: TILE.h, layoutOptions: PORTED, ports: ports.get(item.id) ?? [] };
}

export async function layout(m: CanvasModel): Promise<Layout> {
  const items = new Map<string, CanvasItem>();
  const index = (i: CanvasItem) => {
    items.set(i.id, i);
    if (i.kind === "box") i.children.forEach(index);
  };
  m.roots.forEach(index);

  const ports = new Map<string, NonNullable<ElkNode["ports"]>>();
  const add = (node: string, p: ReturnType<typeof port>) => ports.set(node, [...(ports.get(node) ?? []), p]);
  for (const l of m.lines) {
    add(l.from, port(`${l.id}#out`, "SOUTH"));
    add(l.to, port(`${l.id}#in`, "NORTH"));
  }

  const res = await elk.layout({
    id: "root",
    layoutOptions: ROOT,
    children: m.roots.map((c) => toElk(c, ports)),
    edges: m.lines.map((l) => ({ id: l.id, sources: [`${l.id}#out`], targets: [`${l.id}#in`] })),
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
      if (s) routes.set(e.id, [s.startPoint, ...(s.bendPoints ?? []), s.endPoint]);
    }
    (n.children ?? []).forEach(collect);
  };
  collect(res);
  return { placed, routes };
}
