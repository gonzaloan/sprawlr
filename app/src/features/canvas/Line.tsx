import { EdgeLabelRenderer, useStore, type Edge, type EdgeProps } from "@xyflow/react";
import { readable } from "./Readable";
import { EVIDENCE_LABEL, stepsSaid, type CanvasLine } from "../../domain";
import type { Point } from "./layout";
import { badgePoint, detour, DETOUR_CORNER, routePath, stepPoint } from "./route";

export type LineData = {
  line: CanvasLine;
  points: Point[];
  badges: number[];
  /** Where its step number or label sits, clear of the components and of other marks. */
  markAt?: Point;
  /** A step of this line has errors. */
  failing: boolean;
  dim: boolean;
  lit: boolean;
  hot: boolean;
  flow: boolean;
  picked: boolean;
  /** Say what it does next to it. */
  label: boolean;
  /** A design being drawn: its lines have no evidence yet. */
  drawing: boolean;
  onPick: (id: string) => void;
};

const CORNER = 12;

/** A connection: solid when the caller waits, dashed when it happens later, dotted when only IAM allows it. */
export function Line({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<Edge<LineData>>) {
  // The scale badges keep, not the raw zoom: it changes rarely, so lines don't redraw on every zoom step.
  const k = useStore((s) => readable(s.transform[2]));
  if (!data) return null;
  const routed = data.points.length ? data.points : [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }];
  // A long way round still goes around the boxes, with wide corners so it reads as a line.
  const curved = detour(routed);
  const pts = routed;
  const d = routePath(pts, curved ? DETOUR_CORNER : CORNER);
  const l = data.line;
  const cls = [
    "cline",
    l.later && "cline--later",
    l.iamOnly && "cline--iam",
    curved && "cline--curve",
    data.dim && "is-dim",
    data.lit && "is-lit",
    data.lit && data.flow && "is-flow",
    data.hot && "is-hot",
    data.picked && "is-picked",
  ]
    .filter(Boolean)
    .join(" ");
  const at = data.markAt ?? badgePoint(pts);
  // A step's number sits halfway down its line's first stretch: lines leaving one component part
  // there, so their numbers don't pile up on it.
  const firstStretch = pts.length > 1 ? Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) : 0;
  const first = data.markAt ?? stepPoint(pts, Math.max(14 + 12 * k, firstStretch / 2));
  const text = stepsSaid(data.badges);
  const label = l.verbs.join(", ");
  const marker = data.hot || data.picked ? "url(#arrow-hot)" : data.lit && data.flow ? "url(#arrow-flow)" : data.lit ? "url(#arrow-lit)" : "url(#arrow)";
  return (
    <g className={cls}>
      <path className="cline__path" d={d} markerEnd={marker} />
      {/* A flow lit moves the way its requests and events do. */}
      {data.lit && data.flow && <path className="cline__pulse" d={d} />}
      <path className="cline__hit" d={d} onClick={() => data.onPick(id)}>
        <title>
          {data.drawing
            ? `${label}. Click to remove it.`
            : `${label} · ${EVIDENCE_LABEL[l.evidence]}${l.later ? " · later, through a queue or event" : ""}. Click for how sprawlr knows.`}
        </title>
      </path>
      {/* Numbers and labels go in the layer above every line, so another line's hit area never takes their click. */}
      {(data.badges.length > 0 || data.label) && (
        <EdgeLabelRenderer>
          {data.badges.length > 0 ? (
            <div
              className={`cmark cmark--badge nodrag nopan${data.failing ? " is-failing" : ""}${data.hot ? " is-hot" : ""}`}
              style={{ translate: `${first.x}px ${first.y}px`, scale: String(k) }}
              onClick={() => data.onPick(id)}
              aria-hidden
            >
              {text}
            </div>
          ) : (
            <div
              className="cmark cmark--label nodrag nopan"
              style={{ translate: `${at.x}px ${at.y}px`, scale: String(k) }}
              onClick={() => data.onPick(id)}
              aria-hidden
            >
              {label}
            </div>
          )}
        </EdgeLabelRenderer>
      )}
    </g>
  );
}

/** Arrowheads for the line states, defined once. */
export function Arrows() {
  const head = (id: string, cls: string) => (
    <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M1.2,1.4 L9,5 L1.2,8.6 L3,5 z" className={cls} />
    </marker>
  );
  return (
    <svg className="arrows" aria-hidden>
      <defs>
        {head("arrow", "arrow")}
        {head("arrow-lit", "arrow arrow--lit")}
        {head("arrow-flow", "arrow arrow--flow")}
        {head("arrow-hot", "arrow arrow--hot")}
      </defs>
    </svg>
  );
}
