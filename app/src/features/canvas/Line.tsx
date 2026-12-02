import { useStore, type Edge, type EdgeProps } from "@xyflow/react";
import { readable } from "./Readable";
import { EVIDENCE_LABEL, type CanvasLine } from "../../domain";
import type { Point } from "./layout";
import { badgePoint, curvePath, curvePoint, detour, routePath, stepPoint } from "./route";

export type LineData = {
  line: CanvasLine;
  points: Point[];
  badges: number[];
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


/** A connection: solid when the caller waits, dashed when it happens later, dotted when only IAM allows it. */
export function Line({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<Edge<LineData>>) {
  // The scale badges keep, not the raw zoom: it changes rarely, so lines don't redraw on every zoom step.
  const k = useStore((s) => readable(s.transform[2]));
  if (!data) return null;
  const routed = data.points.length ? data.points : [{ x: sourceX, y: sourceY }, { x: targetX, y: targetY }];
  const curved = detour(routed);
  const pts = curved ? [routed[0], routed[routed.length - 1]] : routed;
  const d = curved ? curvePath(routed) : routePath(pts);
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
  const at = curved ? curvePoint(routed, 0.5) : badgePoint(pts);
  // A step's number sits halfway down its line's first stretch: lines leaving one component part
  // there, so their numbers don't pile up on it.
  const firstStretch = pts.length > 1 ? Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) : 0;
  const first = curved ? curvePoint(routed, 0.12) : stepPoint(pts, Math.max(14 + 12 * k, firstStretch / 2));
  const text = data.badges.join(", ");
  const label = l.verbs.join(", ");
  const marker = data.hot || data.picked ? "url(#arrow-hot)" : data.lit && data.flow ? "url(#arrow-flow)" : data.lit ? "url(#arrow-lit)" : "url(#arrow)";
  return (
    <g className={cls}>
      <path className="cline__path" d={d} markerEnd={marker} />
      <path className="cline__hit" d={d} onClick={() => data.onPick(id)}>
        <title>
          {data.drawing
            ? `${label}. Click to remove it.`
            : `${label} · ${EVIDENCE_LABEL[l.evidence]}${l.later ? " · later, through a queue or event" : ""}. Click for how sprawlr knows.`}
        </title>
      </path>
      {data.badges.length > 0 ? (
        <g className={`cline__badge${data.failing ? " is-failing" : ""}`} transform={`translate(${first.x} ${first.y}) scale(${k})`} onClick={() => data.onPick(id)}>
          <rect x={-(9 + text.length * 3.5)} y={-11} width={18 + text.length * 7} height={22} rx={11} />
          <text textAnchor="middle" dy="4.5">
            {text}
          </text>
        </g>
      ) : (
        data.label && (
          <g className="cline__label" transform={`translate(${at.x} ${at.y}) scale(${k})`}>
            <rect x={-(6 + label.length * 3.1)} y={-9} width={12 + label.length * 6.2} height={18} rx={4} />
            <text textAnchor="middle" dy="4">
              {label}
            </text>
          </g>
        )
      )}
    </g>
  );
}

/** Arrowheads for the line states, defined once. */
export function Arrows() {
  const head = (id: string, cls: string) => (
    <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" className={cls} />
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
